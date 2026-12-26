// QR 동기화 — PC(받는 쪽)가 요청 QR 을 띄우고, 휴대폰(보내는 쪽)이 비춰 골라 보낸다
// 두 기기는 따로 띄운 두 페이지(저장소가 따로)로, 중계(앱 중계 — worker/index.js)는 검사 안에서 흉내 낸다.
import { openApp } from '../lib/env.mjs';
export const name = 'QR 동기화';

export async function run(page, t) {
  const relay = [];                     // { topic, body }
  const fake = async r => {
    const u = new URL(r.request().url()), topic = u.pathname.split('/')[2];   // /relay/<주제>
    if (r.request().method() === 'POST') { relay.push({ topic, body: r.request().postData() }); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"event":"message"}' }); }
    const lines = relay.filter(m => m.topic === topic).map(m => JSON.stringify({ event: 'message', message: m.body })).join('\n');
    return r.fulfill({ status: 200, contentType: 'application/x-ndjson', body: lines ? lines + '\n' : '' });
  };
  const pc = page;
  const phone = await openApp(page.context().browser(), {});
  try {
    for (const p of [pc, phone]) {
      await p.setViewportSize({ width: 390, height: 844 });
      await p.route('https://map.skycompass.workers.dev/relay/**', fake);
      await p.evaluate(() => {
        window.__toasts = []; const o = uiToast; uiToast = (m, ...a) => { window.__toasts.push(String(m)); return o(m, ...a); };
        uiConfirm = async () => true;
      });
    }
    // 휴대폰 자료 — 포인트 폴더 · 큰 트랙(여러 조각이 되게) · 비행계획 · 설정 하나
    await phone.evaluate(() => {
      _tpSave('tpFolders', [{ name: '폰 착륙장', pts: [{ name: 'H1', lat: 37.1, lon: 127.1 }, { name: 'H2', lat: 37.2, lon: 127.2 }] }]);
      const pts = [...Array(2500)].map((_, i) => [37 + Math.sin(i / 37) * 0.3 + i * 1e-5, 127 + Math.cos(i / 53) * 0.3, 100 + (i * 7919) % 900]);
      _tpSave('tpTrkFolders', [{ name: '폰 트랙', trks: [{ name: '긴 비행', pts }] }]);
      _fplLibSave([{ id: 4242, name: '폰 계획', saved: Date.now(), wps: [{ ident: 'RKSS', lat: 37.55, lon: 126.79 }, { ident: 'RKTU', lat: 36.72, lon: 127.5 }] }]);
      localStorage.setItem('prefSyncTest', 'phone');
      localStorage.setItem('uiScale', '1.4');          // 기기마다 다른 것 — 보내지 않는다
    });
    await pc.evaluate(() => {
      _tpSave('tpFolders', [{ name: 'PC 지점', pts: [{ name: 'P1', lat: 36, lon: 127 }] }]);
      _tpSave('tpTrkFolders', []);
      _fplLibSave([{ id: 1, name: 'PC 계획', saved: Date.now(), wps: [] }]);
      localStorage.setItem('prefSyncTest', 'pc');
    });

    // ── 설정에 두 단추 ────────────────────────────────────────────
    const rows = await pc.evaluate(() => _SETTINGS_EXTRA.filter(x => x.grp === 'app').map(x => x.fn((...a) => a.join('|'), (...a) => a.join('|'))).join('\n'));
    t.ok(/syncRequestOpen/.test(rows) && /요청\(받기\)/.test(rows) && /syncAcceptOpen/.test(rows) && /수락\(보내기\)/.test(rows), '설정 → 앱에 "QR 동기화 — 요청(받기)" · "수락(보내기)"');

    // ── 암호화 ────────────────────────────────────────────────────
    const enc = await pc.evaluate(async () => {
      const k = _syRand(32), k2 = _syRand(32), o = { a: '한글', n: [1, 2, 3] };
      const s = await syncSeal(o, k), back = await syncOpen(s, k);
      let bad = false; try { await syncOpen(s, k2); } catch (e) { bad = true; }
      return { same: JSON.stringify(back) === JSON.stringify(o), plain: s.includes('한글'), bad };
    });
    t.ok(enc.same && !enc.plain && enc.bad, '열쇠로 암호화해 풀고, 다른 열쇠로는 못 푼다');

    // ── 1. PC — 요청(설정 · 포인트 · 비행계획) ─────────────────────
    const req = await pc.evaluate(async () => {
      syncRequestOpen();
      const rows = document.querySelectorAll('#ui-sheet [data-act="syncWantToggle"]').length;
      syncWantToggle('trk');                           // 트랙은 빼고 요청
      const url = syncRequestStart();
      for (let i = 0; i < 60 && !document.querySelector('#ui-sheet .sy-qr svg'); i++) await new Promise(r => setTimeout(r, 50));   // QR 은 라이브러리를 붙인 뒤
      return { rows, url, svg: !!document.querySelector('#ui-sheet .sy-qr svg'), st: document.getElementById('sy-st').textContent, want: SYR.want.join() };
    });
    t.ok(req.rows === 4 && req.svg && /#sync=[\w-]+\.[\w-]{43}\.set-pt-fpl\.PC$/.test(req.url) && req.want === 'set,pt,fpl', `요청 QR — 열쇠 · 받을 것 · 기기 이름이 주소에 (${req.url.split('#')[1].slice(0, 22)}…)`);

    // ── 2. 휴대폰 — 요청 QR 을 비춘다(앱 안 카메라로 읽은 글) ──────
    const acc = await phone.evaluate(async url => {
      const r = await qrHandleText(url);
      const rows = [...document.querySelectorAll('#ui-sheet [data-act="syncSendToggle"]')].map(e => ({ on: !!e.querySelector('.rm-chk.on'), t: e.textContent }));
      return { r, title: document.querySelector('#ui-sheet .sh-title').textContent, rows, send: _sySend.join() };
    }, req.url);
    t.ok(acc.r.kind === 'done' && /PC 로 보내기/.test(acc.title) && acc.rows.length === 4 && acc.rows.filter(r => r.on).length === 3 && acc.send === 'set,pt,fpl' && /폴더 1 · 포인트 2/.test(acc.rows[1].t),
      '휴대폰 — 요청한 것(설정 · 포인트 · 비행계획)이 골라진 채로 보낼 목록');

    const sent = await phone.evaluate(async () => syncSend());
    const bodies = relay.map(m => m.body).join('');
    t.ok(sent.ok && sent.n >= 1 && relay.length === sent.n && relay.every(m => /^navaid-sync-/.test(m.topic) && /^NXSYNC\|/.test(m.body)) && !/폰 착륙장|RKSS|prefSyncTest/.test(bodies),
      `중계로 ${sent.n}조각 — 내용은 암호화되어 중계가 읽을 수 없다`);
    const noScale = await phone.evaluate(() => !('uiScale' in syncCollect(['set']).parts.set) && !('tpFolders' in syncCollect(['set']).parts.set) && 'prefSyncTest' in syncCollect(['set']).parts.set);
    t.ok(noScale, '설정에는 기기마다 다른 것(글자 크기 등) · 포인트 · 계획을 넣지 않는다');

    // ── 3. PC — 받아서 미리 보고 골라 넣기 ───────────────────────
    await pc.evaluate(() => syncPoll());
    await pc.waitForFunction(() => SYR.state === 'got', null, { timeout: 8000 });
    const pv = await pc.evaluate(() => ({
      title: document.querySelector('#ui-sheet .sh-title').textContent,
      rows: [...document.querySelectorAll('#ui-sheet [data-act="syncPickToggle"]')].map(e => e.textContent), timer: SYR.timer }));
    t.ok(/받음 — 휴대폰|받음 — PC/.test(pv.title) && pv.rows.length === 3 && pv.rows.some(r => /계획 1/.test(r)) && !pv.rows.some(r => /트랙/.test(r)) && !pv.timer,
      `PC — 받은 것 미리 보기(${pv.rows.length}가지) · 기다림 멈춤`);
    const ap = await pc.evaluate(async () => {
      syncPickToggle('set');                         // 설정은 빼고 넣기
      const r = await syncApplyNow();
      return { r, pt: tpFolders().map(f => f.name), lib: fplLib().map(p => p.name), pref: localStorage.getItem('prefSyncTest'), toast: __toasts.slice(-1)[0] };
    });
    t.ok(ap.r && ap.r.pt === 1 && ap.r.fpl === 1 && !ap.r.set && ap.pt.join() === 'PC 지점,폰 착륙장' && ap.lib.includes('폰 계획') && ap.lib.includes('PC 계획') && ap.pref === 'pc',
      `합치기 — 포인트 ${ap.pt.join(' + ')} · 계획 ${ap.lib.length}개 · 고르지 않은 설정은 그대로`);

    // 바꾸기 + 설정
    const data = await phone.evaluate(() => syncCollect(['set', 'pt']));
    const rp = await pc.evaluate(d => { const r = syncApply(d, ['set', 'pt'], 'replace'); return { r, pt: tpFolders().map(f => f.name).join(), pref: localStorage.getItem('prefSyncTest'), scale: localStorage.getItem('uiScale') }; }, data);
    t.ok(rp.pt === '폰 착륙장' && rp.pref === 'phone' && rp.scale !== '1.4', '바꾸기 — 이 기기 것을 지우고 받은 것으로 · 설정도 넣는다(글자 크기는 빼고)');

    // ── 중계가 안 될 때 — 여러 장 QR 을 PC 웹캠으로 ───────────────
    relay.length = 0;
    await phone.unroute('https://map.skycompass.workers.dev/relay/**');
    await phone.route('https://map.skycompass.workers.dev/relay/**', r => r.abort('internetdisconnected'));
    const url2 = await pc.evaluate(() => { _syWant = ['trk']; return syncRequestStart(); });
    const fail = await phone.evaluate(async url => {
      await qrHandleText(url);
      const _st = setTimeout; window.setTimeout = (f, ms, ...a) => _st(f, Math.min(ms, 5), ...a);
      const r = await syncSend(); window.setTimeout = _st;
      return { r, st: document.getElementById('sy-st2').textContent };
    }, url2);
    t.ok(fail.r && !fail.r.ok && /QR 로 보내기/.test(fail.st), '중계에 닿지 못하면 QR · 파일로 보내라고 알린다');
    const frames = await phone.evaluate(async () => { await syncSendQr(); const f = QR.frames.slice(); qrShareClose(); return f; });
    const viaQr = await pc.evaluate(async frames => {
      let last = null; for (const f of frames) last = await qrHandleText(f);
      await new Promise(r => setTimeout(r, 50));
      return { last: last && last.kind, state: SYR.state, rows: [...document.querySelectorAll('#ui-sheet [data-act="syncPickToggle"]')].map(e => e.textContent) };
    }, frames);
    t.ok(frames.length > 1 && frames.every(f => /^NXQ:/.test(f)) && viaQr.last === 'done' && viaQr.state === 'got' && viaQr.rows.length === 1 && /트랙 1/.test(viaQr.rows[0]),
      `QR ${frames.length}장을 PC 카메라로 — 같은 열쇠로 풀어 트랙만 미리 보기`);
    const trk = await pc.evaluate(async () => { await syncApplyNow(); return tpTrkFolders().map(f => f.name + ':' + f.trks[0].pts.length).join(); });
    t.ok(trk === '폰 트랙:2500', `트랙 폴더를 받았다(${trk})`);

    // ── 파일로 · 맞지 않는 요청 ───────────────────────────────────
    const file = await phone.evaluate(async () => { let txt = null; shareFile = async (n, text) => { txt = { n, text }; }; await syncSendFile(); return txt; });
    const ff = await pc.evaluate(async f => {
      const al = []; uiAlert = async m => { al.push(m); };
      pickTextFile = cb => cb(f.text, f.n);
      syncRequestStart();                              // 새 요청 — 앞 요청으로 보낸 파일은 거절
      syncFileImport();
      await new Promise(r => setTimeout(r, 30));
      return { al, name: f.n };
    }, file);
    t.ok(/\.navsync\.json$/.test(ff.name) && /맞지 않습니다/.test(ff.al[0] || ''), '파일로도 보낼 수 있고 · 다른 요청의 자료는 받지 않는다');

    // 주소로 열기(기본 카메라로 비춘 경우)
    const hash = await phone.evaluate(async url => { location.hash = url.split('#')[1]; return { ok: syncCheckHash(), hash: location.hash, title: document.querySelector('#ui-sheet .sh-title').textContent }; }, url2);
    t.ok(hash.ok && hash.hash === '' && /로 보내기/.test(hash.title), '기본 카메라로 비춰 열린 주소(#sync=)도 보내기 화면으로');

    t.ok(pc.errors.length === 0 && phone.errors.length === 0, '페이지 오류 없음' + (pc.errors.concat(phone.errors).length ? ': ' + pc.errors.concat(phone.errors).join(' | ') : ''));
  } finally {
    await phone.close();
  }
}
