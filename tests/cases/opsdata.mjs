// 운영 — 자료 받기 · 저장 오류 모으기(01-state appErr) · 수집 상태(13-ops dataCollect) · 두 저장소 지문(scripts/fingerprint.mjs)
//
// 자료를 받거나 저장하다 생긴 문제는 '어디'를 붙여 모으고 기기에 남긴다(진단 화면 · 오류 보고).
// 연결이 끊긴 것은 표시만 하고 보내지 않는다. 수집기(eAIP · NOTAM · METAR …)가 멈췄으면 자료 화면에 알린다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const name = '운영 — 오류 모으기 · 수집 상태 · 두 저장소 지문';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function run(page, t) {
  // ── 오류 모으기 ───────────────────────────────────────────────────
  const e = await page.evaluate(async () => {
    appErrClear(); _SWALLOW_LOG.length = 0;
    const sent = []; const keepR = errReport; errReport = (k, m, a) => { sent.push([k, m]); return true; };
    const keepF = window.fetch;
    let relayThrew = false;
    try {
      // ① 형식 오류 — 모으고 보낸다(켰을 때 — errReport 가 거른다)
      const bad = new SyntaxError('Unexpected token < in JSON');
      appErr('METAR 중계', bad); appErr('METAR 중계', bad);              // 같은 오류는 한 번만
      appErr('METAR 중계', new SyntaxError('Unexpected token < in JSON'));  // 같은 곳 · 같은 문장 — 횟수만
      // ② 연결 끊김 — 표시만, 보내지 않는다
      window.fetch = async () => { throw new TypeError('Failed to fetch'); };
      try { await relayFetch('wx-data', 'metar.json'); } catch (er) { relayThrew = true; appErr('METAR 중계', er); }   // 부른 쪽이 다시 넘겨도 한 번
      // ③ 저장 칸이 꽉 참
      const keepSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (/zzQuota$/.test(k)) { const x = new Error('The quota has been exceeded.'); x.name = 'QuotaExceededError'; throw x; } return keepSet.call(this, k, v); };
      const okSet = appStore.set('zzQuota', { big: 1 });
      Storage.prototype.setItem = keepSet;
      const log = appErrLog(), mem = _swallowed();
      return { relayThrew, okSet, sent, log, mem: mem.map(r => [r.kind, r.area, r.msg]),
               dev: BACKUP_SKIP.test('appErrLog') && SYNC_SKIP.test('appErrLog') };
    } finally { window.fetch = keepF; errReport = keepR; }
  });
  const metar = e.log.find(r => r.area === 'METAR 중계'), relay = e.log.find(r => r.area === '받기 wx-data/metar.json'), store = e.log.find(r => r.area === '저장');
  t.ok(metar && metar.n === 2 && !metar.net, `같은 곳 · 같은 문장은 횟수만 (×${metar && metar.n}) · 같은 오류 객체는 한 번`);
  t.ok(e.relayThrew && relay && relay.net && !e.log.some(r => r.area === 'METAR 중계' && r.net), `relayFetch 가 못 받으면 '받기 가지/파일' 로 — 연결 끊김(net) 표시 · 부른 쪽이 다시 넘겨도 한 번`);
  t.ok(!e.okSet && store && /quota/i.test(store.msg) && !store.net, `저장 칸이 꽉 차면 '저장' 으로 모은다 (${store && store.msg})`);
  t.ok(e.sent.length === 3 && e.sent.every(([k]) => k === 'data') && !e.sent.some(([, m]) => /Failed to fetch/.test(m)) && /^\[METAR 중계\]/.test(e.sent[0][1]),
    `오류 보고로는 형식 · 저장 오류만 — 연결 끊김은 보내지 않는다 (${e.sent.map(x => x[1]).join(' / ')})`);
  t.ok(e.mem.some(([k, a]) => k === 'net' && a === '받기 wx-data/metar.json') && e.mem.some(([k, a]) => k === 'data' && a === '저장'), '진단 기록(메모리)에도 어디 · 종류를 붙인다');
  t.ok(e.dev, '기기에만 남긴다(백업 · 동기화 빼기)');

  // 다시 켜도 남는다 · 30가지까지 · 진단 화면 · 지우기(되돌리기)
  const d = await page.evaluate(async () => {
    for (let i = 0; i < 40; i++) appErr('시험 ' + i, new Error('형식 ' + i));
    const n = appErrLog().length, first = appErrLog()[0].area;
    appErrClear(); appErr('NOTAM 중계', new Error('자료 형식이 다릅니다'));
    appErr('받기 notam-data/notam.json', new TypeError('Failed to fetch'));
    switchMode('DIAG');
    await new Promise(r => setTimeout(r, 300));
    const html = document.getElementById('diag-body').innerHTML;
    const txt = diagText(await diagCollect());
    const pv = (errRepPreview(), document.querySelector('#ui-sheet') ? document.querySelector('#ui-sheet').innerText : '');
    try { uiSheetClose(); } catch (er) { /* 없음 */ }
    diagClear();
    const after = appErrLog().length;
    switchMode('HOME');
    return { n, first, html, txt, pv, after };
  });
  t.ok(d.n === 30 && d.first === '시험 10', `기기에는 최근 30가지만 (${d.n} · 가장 옛것 ${d.first})`);
  t.ok(/자료 받기 · 저장 오류 2가지/.test(d.html) && /dg-err net/.test(d.html) && /NOTAM 중계/.test(d.html) && /\(연결\)/.test(d.html), '진단 화면 — 자료 받기 · 저장 오류(연결 끊김은 흐리게)');
  t.ok(/■ 자료 받기 · 저장 오류 2가지/.test(d.txt) && /\[NOTAM 중계\] 자료 형식이 다릅니다/.test(d.txt), '진단 복사 글에도');
  t.ok(/\[NOTAM 중계\] 자료 형식이 다릅니다/.test(d.pv) && !/Failed to fetch/.test(d.pv), `오류 보고 미리 보기에 형식 오류(연결 끊김은 빼고)`);
  t.eq(d.after, 0, '진단 화면 [오류 지우기] — 기기 기록도 지운다');

  // ── 수집 상태 ─────────────────────────────────────────────────────
  const c = await page.evaluate(() => {
    const H = 3600e3, now = Date.now();
    const keep = { aip: aipUpd, err: window._aipUpdErr, rec: localStorage.getItem('aipUpd'), chk: localStorage.getItem('aipUpdChk'), nd: _notamData, mg: _metarRelay.gen, tg: _tafRelay.gen, at: _atisRelayCache };
    localStorage.removeItem('aipUpdChk');   // 확인한 때가 따로 있으면 그쪽이 늦은 때가 된다
    try {
      // eAIP — 새 AIRAC(2026-11-25)이 11일째 안 들어옴 · ENR 5.1 실패 · AD 2 한 곳 못 읽음 · 이 기기가 5일째 못 받음
      aipUpd = { format: 1, published: '2026-10-28', generated: new Date(now - 12 * 24 * H).toISOString(),
                 status: { ad: 'ok 18/19 (RKPC:HTTPError)', enr12: 'ok 47', enr51: 'fail HTTPError', enr54: 'ok 3 — 적어서 쓰지 않음' }, patches: {} };
      const T = Date.parse('2026-12-06T09:00:00Z');                 // AIRAC 2612(2026-11-26 발효) 열흘째
      localStorage.setItem('aipUpd', JSON.stringify({ at: T - 5 * 24 * H, u: aipUpd }));
      window._aipUpdErr = 'HTTP 404';
      const row = aipCollectRow(T);
      localStorage.setItem('aipUpd', JSON.stringify({ at: now - 5 * 24 * H, u: aipUpd }));
      _notamData = { generated: new Date(now - 20 * H).toISOString(), notams: [] };
      _metarRelay.gen = now - 1 * H; _tafRelay.gen = 0; _atisRelayCache = null;
      const V = dataValidity();
      switchMode('DATAV');
      const scr = (document.getElementById('mainContentArea') || document.body).textContent;
      // 멀쩡하면 조용하다 — 판은 지금 AIRAC 것(날짜를 박아 두면 새 AIRAC 이 시작되는 날부터 시험이 틀렸다 — 2026-12-24 AIRAC 2613)
      const curPub = new Date(_airacNow(now).start).toISOString().slice(0, 10);
      aipUpd = { format: 1, published: curPub, generated: new Date(now - 2 * 24 * H).toISOString(), status: { ad: 'ok 19/19', enr51: 'ok 120' }, patches: {} };
      localStorage.setItem('aipUpd', JSON.stringify({ at: now - H, u: aipUpd })); window._aipUpdErr = '';
      _notamData = { generated: new Date(now - 2 * H).toISOString(), notams: [] };
      const ok = aipCollectRow(Date.parse('2026-12-06T09:00:00Z')), V2 = dataValidity();
      return { row, rows: V.collect.map(r => ({ name: r.name, warn: r.warn, when: r.when, note: r.note })), warnN: V.warnN, scr, ok, ok2: V2.collect.filter(r => r.warn).map(r => r.name) };
    } finally {
      aipUpd = keep.aip; window._aipUpdErr = keep.err; if (keep.rec) localStorage.setItem('aipUpd', keep.rec); else localStorage.removeItem('aipUpd');
      if (keep.chk) localStorage.setItem('aipUpdChk', keep.chk);
      _notamData = keep.nd; _metarRelay.gen = keep.mg; _tafRelay.gen = keep.tg; _atisRelayCache = keep.at; switchMode('HOME');
    }
  });
  t.ok(c.row.warn && /새 AIRAC 2612\(2026-11-26 발효\)가 10일째 들어오지 않았습니다 — 아직 2026-10-28 판/.test(c.row.note), `새 AIRAC 이 들어오지 않으면 (${c.row.note.split(' · ')[0]})`);
  t.ok(/ENR 5\.1 공역 수집 실패\(HTTPError\)/.test(c.row.note) && /AD 2 비행장 1곳을 읽지 못함/.test(c.row.note) && /ENR 5\.4 장애물 수집 실패/.test(c.row.note), '부분 실패 — 공역 · 비행장 · 장애물');
  t.ok(/이 기기가 5일째 받지 못했습니다 — HTTP 404/.test(c.row.note), '이 기기가 받지 못한 까닭');
  const eaip = c.rows.find(r => /eAIP/.test(r.name)), notam = c.rows.find(r => r.name === 'NOTAM 중계'), metarR = c.rows.find(r => r.name === 'METAR 중계'), taf = c.rows.find(r => r.name === 'TAF 중계');
  t.ok(eaip && eaip.warn && /수집이 멈춘 것 같습니다 — 10일 넘게/.test(eaip.note) && /12일 전에 만듦/.test(eaip.when), `eAIP 가 10일 넘게 그대로면 멈춘 것 (${eaip && eaip.when})`);
  t.ok(notam && notam.warn && /12시간 넘게/.test(notam.note) && metarR && !metarR.warn && /1시간 전에 만듦/.test(metarR.when), `NOTAM 20시간 전 → 멈춤 · METAR 1시간 전 → 괜찮음`);
  t.ok(taf && !taf.warn && /아직 받지 않음/.test(taf.when), '받아 보지 않은 것은 알리지 않는다');
  t.ok(c.rows.some(r => /해상특보/.test(r.name)) && c.rows.some(r => r.name === 'ATIS 중계'), '해상특보 · ATIS 도 함께');
  t.ok(c.warnN >= 2 && /수집 상태 ⚠/.test(c.scr) && /수집이 멈춘 것 같습니다/.test(c.scr), `자료 화면에 '수집 상태 ⚠' (경고 ${c.warnN}) ${/수집 상태/.test(c.scr) ? '' : c.scr.slice(0, 300)}`);
  t.ok(!c.ok.warn && c.ok.note === '' && c.ok2.length === 0, `멀쩡하면 조용하다 (${c.ok2.join(', ')})`);

  // ── 중계 JSON 받기 한 곳(relayJson) — 같은 파일 동시에 한 번 · 부른 쪽 중단 · 받은 때만 읽기 ──
  const rj = await page.evaluate(async () => {
    const keepF = window.fetch, hits = [];
    let release;
    window.fetch = u => { hits.push(String(u)); return new Promise(r => { release = () => r(new Response('{"list":[]}', { status: 200 })); }); };
    try {
      const ac = new AbortController();
      const a = relayJson('wx-data', 'x-test.json'), b = relayJson('wx-data', 'x-test.json'), c = relayJson('wx-data', 'x-test.json', { sig: ac.signal });
      ac.abort();
      let cErr = ''; await c.catch(e => { cErr = e.name; });
      await new Promise(r => setTimeout(r, 0)); release();
      const [ra, rb] = await Promise.all([a, b]);
      // 형식이 틀리면 SyntaxError
      window.fetch = async () => new Response('<html>', { status: 200 });
      let bad = ''; await relayJson('wx-data', 'y-test.json').catch(e => { bad = e.name; });
      // 받은 때만 읽기 — 앞머리 "at"
      const keepRec = localStorage.getItem('aipUpd'), keepChk = localStorage.getItem('aipUpdChk');
      localStorage.removeItem('aipUpdChk');
      localStorage.setItem('aipUpd', JSON.stringify({ at: 1234567, u: { big: 'x'.repeat(1000) } }));
      const at1 = updRecAt('aipUpd');
      localStorage.setItem('aipUpd', JSON.stringify({ u: 1, at: 7654321 }));
      const at2 = updRecAt('aipUpd');
      if (keepRec) localStorage.setItem('aipUpd', keepRec); else localStorage.removeItem('aipUpd');
      if (keepChk) localStorage.setItem('aipUpdChk', keepChk);
      return { n: hits.length, same: ra === rb && Array.isArray(ra.j.list), cErr, bad, at1, at2, gone: !_relayInflight.size };
    } finally { window.fetch = keepF; }
  });
  t.ok(rj.n === 1 && rj.same && rj.gone, `같은 중계 파일을 동시에 부르면 한 번만 받는다 (요청 ${rj.n}번)`);
  t.eq(rj.cErr, 'AbortError', '부른 쪽이 그만두면 그쪽만 그만둔다(다른 쪽은 받는다)');
  t.eq(rj.bad, 'SyntaxError', '형식이 틀린 중계 파일은 SyntaxError');
  t.ok(rj.at1 === 1234567 && rj.at2 === 7654321, `기기 갱신 기록의 받은 때는 앞머리만 읽는다 · 꼴이 달라도 읽는다 (${rj.at1} · ${rj.at2})`);
  const relaySrc = ['js/09-session.js', 'js/10-notam.js', 'js/20-wx.js', 'js/13-dataupd.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  t.ok(!/relayFetch\('/.test(relaySrc) && !/aip\.json[^\n]*\?t=/.test(relaySrc), '중계 JSON 은 모두 relayJson 으로 받는다(주소 꼬리 ?t= 없이)');

  // ── 두 저장소 지문 ─────────────────────────────────────────────────
  const fp = await import(path.join(ROOT, 'scripts', 'fingerprint.mjs'));
  const mk = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-'));
    fs.mkdirSync(path.join(d, 'js')); fs.mkdirSync(path.join(d, 'tests', 'cases'), { recursive: true });
    fs.writeFileSync(path.join(d, 'index.html'), '<html></html>');
    fs.writeFileSync(path.join(d, 'js', 'a.js'), 'let x = 1;\n');
    return d;
  };
  const A = mk(), B = mk();
  fs.writeFileSync(path.join(A, 'js', '00-app.js'), "// 머리\nconst APP_CACHE_PREFIX = 'skycompass-app-';\nconst DATA_RELAY_REPOS = ['a/sky', 'a/Map'];\nconst APP_VERSION = '1';\n");
  fs.writeFileSync(path.join(B, 'js', '00-app.js'), "// 머리\nconst APP_CACHE_PREFIX = 'navaid-app-';\nconst DATA_RELAY_REPOS = ['a/Map', 'a/sky'];\nconst APP_VERSION = '1';\n");
  fs.writeFileSync(path.join(A, 'tests', 'cases', 'native.mjs'), '// 배포판에만');
  const same = fp.diff(fp.fingerprint(A), fp.fingerprint(B));
  fs.writeFileSync(path.join(B, 'js', 'a.js'), 'let x = 2;\n');
  fs.writeFileSync(path.join(B, 'js', 'b.js'), '');
  fs.writeFileSync(path.join(A, 'js', '00-app.js'), "// 머리\nconst APP_CACHE_PREFIX = 'skycompass-app-';\nconst DATA_RELAY_REPOS = ['a/sky', 'a/Map'];\nconst APP_VERSION = '2';\n");
  const diff = fp.diff(fp.fingerprint(A), fp.fingerprint(B)).map(x => x.join(' '));
  [A, B].forEach(d => fs.rmSync(d, { recursive: true, force: true }));
  t.ok(same.length === 0, `저장소마다 다른 두 줄(캐시 이름 · 중계 차례)과 배포판 전용 시험은 빼고 견준다 (${JSON.stringify(same)})`);
  t.eq(diff.join(', '), '≠ js/00-app.js, ≠ js/a.js, + js/b.js', '그 밖의 차이는 모두 잡는다');
  const saved = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fingerprint.json'), 'utf8'));
  t.ok(saved.files && saved.files['js/01-state.js'] && !saved.files['tests/cases/native.mjs'] && saved.n === Object.keys(saved.files).length, `지문 목록(tests/fingerprint.json) — ${saved.n}개 파일`);
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' / ')}`);
}
