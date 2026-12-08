// 💡 건의사항(js/33-feedback.js) — 여는 곳 · 의견 쓰기 · 암호화해 남기기 · 관리자 보기 · 상태 서명 · 정리
//   새 문맥에 탭 둘(보낸 기기 · 관리자 기기 — 같은 localStorage)을 띄우고, 웹소켓을 가짜 MQTT 중계로 바꿔 낀다(routeWebSocket).
//   앱의 MQTT 코드(이어 보고 · 구독 · 남겨 두는 글 · 와일드카드)를 그대로 돈다. 중계 셋 가운데 하나는 막혀 있다.
//   관리자 비밀번호는 시험에 적지 않는다 — 시험이 그 자리에서 시험용 열쇠(시험 비밀번호)를 만들어 FB_KEYS 에 끼운다.
//   진짜 FB_KEYS 는 Flight Simulator 의 열쇠와 같은지 · 모양이 맞는지 · 틀린 비밀번호로는 안 풀리는지만 본다.
export const name = '💡 건의사항 — 암호화 의견 · 관리자 보기';

const TPW = 'dkssud!7', TPW_KO = '안녕!7';   // 시험 비밀번호(진짜와 무관) — 한글 자판으로 친 같은 글쇠로도 풀려야 한다
const T = 'skycompass/feedback/v1';
const FS_PUB = 'BCNOKNGm41+Ia0z6WvNH3Ua/fpBB8oRy3y2ShML3YV9/B/+bg5zP+qbVI/E+UFzGdiTb+etWroRt7N5Iupx2fCU=';   // Flight Simulator js/73-feedback.js
const FS_SIG = 'BD2hLA2nOOX8pB+U82Bjsm37Vx2TJYvs+Xee/HgnnQHS/gYQNk/b1CpzvShcjJdxoCSpXTPuKBXHCAEuO8jEeZY=';
const until = (p, f, arg, ms = 10000) => p.waitForFunction(f, arg, { timeout: ms, polling: 50 }).then(() => true).catch(() => false);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── 가짜 MQTT 중계(3.1.1) — 중계마다 남겨 둔 글 · 구독자 ──
function fakeBrokers() {
  const B = {}, pubs = [];
  const str = t => { const b = Buffer.from(t, 'utf8'); return [b.length >> 8, b.length & 255, ...b]; };
  const len = n => { const o = []; do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; o.push(d); } while (n > 0); return o; };
  const pkt = (type, body) => Buffer.from([type, ...len(body.length), ...body]);
  const match = (f, t) => { const a = f.split('/'), b = t.split('/'); if (a.length !== b.length) return false; return a.every((x, i) => x === '+' || x === b[i]); };
  const route = ws => {
    const host = new URL(ws.url()).host;
    if (/mosquitto/.test(host)) { ws.close({ code: 1006 }); return; }   // 막힌 중계
    const br = B[host] ||= { ret: {}, cl: new Set() };
    const c = { ws, subs: [] };
    br.cl.add(c);
    const send = b => { try { ws.send(b); } catch (e) { /* 닫힘 */ } };
    let buf = Buffer.alloc(0);
    ws.onMessage(m => {
      buf = Buffer.concat([buf, Buffer.isBuffer(m) ? m : Buffer.from(m)]);
      for (;;) {
        let mul = 1, n = 0, j = 1, d;
        if (buf.length < 2) return;
        do { if (j >= buf.length) return; d = buf[j++]; n += (d & 127) * mul; mul *= 128; } while (d & 128);
        if (j + n > buf.length) return;
        const type = buf[0], body = buf.subarray(j, j + n);
        buf = buf.subarray(j + n);
        if (type === 0x10) send(Buffer.from([0x20, 2, 0, 0]));
        else if (type === 0xc0) send(Buffer.from([0xd0, 0]));
        else if (type === 0x82) {
          let i = 2; const got = [];
          while (i < body.length) { const tl = (body[i] << 8) | body[i + 1]; got.push(body.subarray(i + 2, i + 2 + tl).toString('utf8')); i += 2 + tl + 1; }
          send(Buffer.from([0x90, 2 + got.length, body[0], body[1], ...got.map(() => 0)]));
          got.forEach(f => { c.subs.push(f); Object.entries(br.ret).forEach(([t, x]) => { if (match(f, t)) send(pkt(0x31, [...str(t), ...Buffer.from(x, 'utf8')])); }); });
        } else if ((type & 0xf0) === 0x30) {
          const tl = (body[0] << 8) | body[1], t = body.subarray(2, 2 + tl).toString('utf8'), x = body.subarray(2 + tl).toString('utf8'), retain = (type & 1) === 1;
          pubs.push({ host, t, x, retain });
          if (retain) { if (x) br.ret[t] = x; else delete br.ret[t]; }
          br.cl.forEach(o => { if (o.subs.some(f => match(f, t))) { try { o.ws.send(pkt(0x30, [...str(t), ...Buffer.from(x, 'utf8')])); } catch (e) { /* 닫힘 */ } } });
        }
      }
    });
    ws.onClose(() => br.cl.delete(c));
  };
  return { B, pubs, route, ret: t => Object.values(B).map(b => b.ret[t]) };
}

export async function run(page, t) {
  const url = page.url();
  const fk = fakeBrokers();
  const ctx = await page.context().browser().newContext({ viewport: { width: 1200, height: 860 } });
  await ctx.routeWebSocket(/^wss:\/\/(broker\.hivemq\.com|broker\.emqx\.io|test\.mosquitto\.org)/, fk.route);
  const open = async () => {
    const p = await ctx.newPage();
    await p.route(/^https?:\/\//, r => r.abort('internetdisconnected'));
    await p.addInitScript(() => { try { localStorage.setItem('gpsDenied', '1'); } catch (e) { /* */ } });
    p.errs = []; p.on('pageerror', e => p.errs.push(e.message));
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p.waitForFunction(() => typeof fbOpen === 'function' && typeof leafMap === 'object' && document.readyState === 'complete', null, { timeout: 45000, polling: 100 });
    return p;
  };
  const a = await open();
  try {
    // ── 1 여는 곳 — 시작 화면 · 설정 → 앱 · 사용 안내 · 창은 시작 화면 위에 뜬다 ──
    const g = await a.evaluate(() => {
      splashShow();
      const b = document.getElementById('splash-fb'), s = document.getElementById('splash');
      const o = { vis: !!b && b.offsetParent !== null && getComputedStyle(b).visibility === 'visible' && s.contains(b), txt: b ? b.textContent : '', act: b && b.dataset.act,
        help: (() => { CDU_ACT.showHelpOverlay(); const h = !!document.querySelector('#help-foot [data-act="feedbackOpen"]'); closeHelp(); return h; })() };
      switchMode('SETTINGS');
      const row = [...document.querySelectorAll('#mainContentArea [data-act="feedbackOpen"]')];
      o.set = row.length === 1 && /건의사항/.test(row[0].textContent);
      switchMode('HOME');
      return o;
    });
    t.ok(g.vis && /건의사항/.test(g.txt) && g.act === 'feedbackOpen', `시작 화면에 💡 건의사항 단추 ${JSON.stringify(g)}`);
    t.ok(g.set && g.help, '설정 → 앱 · 사용 안내 아래 줄에도 💡 건의사항');
    await a.click('#splash-fb');
    await until(a, () => !!document.activeElement && document.activeElement.dataset.fbv === 'text', null, 3000);
    const w = await a.evaluate(() => { const w = document.getElementById('fb-wrap'), cs = getComputedStyle(w); return { on: cs.display === 'flex', z: +cs.zIndex, sz: +getComputedStyle(document.getElementById('splash')).zIndex, ta: !!w.querySelector('[data-fbv="text"]'), act: document.activeElement && document.activeElement.dataset.fbv }; });
    t.ok(w.on && w.z > w.sz && w.ta && w.act === 'text', `창이 시작 화면 위에 뜨고 글칸에 초점(z ${w.z} > ${w.sz})`);

    // ── 2 창 안의 글쇠는 앱이 듣지 않는다 — 스페이스 · Enter(시작 화면 START) · 5 · 6(CRS) ──
    const crs0 = await a.evaluate(() => `${S.crs}/${vorObsCrs}`);
    await a.keyboard.type('hello 56');
    await a.keyboard.press('Enter');
    const k = await a.evaluate(() => ({ v: document.querySelector('#fb-wrap [data-fbv="text"]').value, splash: splashOn, crs: `${S.crs}/${vorObsCrs}`, cnt: document.querySelector('#fb-wrap [data-fbv="cnt"]').textContent }));
    t.ok(k.v === 'hello 56\n' && k.splash === true && k.crs === crs0 && /^9 \//.test(k.cnt), `창에 친 글쇠가 시작 화면 · CRS 를 건드리지 않는다 ${JSON.stringify(k)}`);

    // 시험 열쇠 — 진짜 열쇠는 따로 두고, 시험 비밀번호로 잠근 열쇠를 끼운다(PBKDF2 횟수는 줄여서)
    const K = await a.evaluate(async pw => {
      window.__fbReal = JSON.parse(JSON.stringify(FB_KEYS));
      const S2 = crypto.subtle, b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
      const e = await S2.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
      const g2 = await S2.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const priv = { e: b64(await S2.exportKey('pkcs8', e.privateKey)), g: b64(await S2.exportKey('pkcs8', g2.privateKey)) };
      const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
      const base = await S2.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
      const k2 = await S2.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 2000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
      const c = await S2.encrypt({ name: 'AES-GCM', iv }, k2, new TextEncoder().encode(JSON.stringify(priv)));
      const K2 = { pub: b64(await S2.exportKey('raw', e.publicKey)), sig: b64(await S2.exportKey('raw', g2.publicKey)), lock: { s: b64(salt), i: b64(iv), n: 2000, c: b64(c) } };
      Object.assign(FB_KEYS, K2);
      return K2;
    }, TPW);

    // ── 3 너무 짧으면 보내지 않는다 ──
    await a.fill('#fb-wrap [data-fbv="text"]', 'ab');
    await a.click('#fb-wrap [data-fb="send"]');
    const sh = await a.evaluate(() => document.querySelector('#fb-wrap [data-fbv="msg"]').textContent);
    t.ok(/4글자/.test(sh) && fk.pubs.length === 0, `너무 짧은 의견은 보내지 않는다(${sh})`);

    // ── 4 보내기 — 관리자 열쇠로 암호화해 중계 둘(막힌 하나는 빼고)에 남겨 둔다 ──
    await a.selectOption('#fb-wrap [data-fbv="cat"]', '오류 · 고장');
    await a.fill('#fb-wrap [data-fbv="nm"]', '시험조종사');
    await a.fill('#fb-wrap [data-fbv="text"]', '시험 의견 XYZZY — 지도 확대가 느립니다');
    await a.click('#fb-wrap [data-fb="send"]');
    await until(a, () => _fbMine().length === 1 && _fbMine()[0].pubT > 0 && /XYZZY/.test(document.querySelector('#fb-wrap [data-fbv="mine"]').textContent) && !/아직 못 보냄/.test(document.querySelector('#fb-wrap [data-fbv="mine"]').textContent));
    const s1 = await a.evaluate(() => {
      const m = _fbMine()[0];
      return { id: m.id, msg: document.querySelector('#fb-wrap [data-fbv="msg"]').textContent, mine: document.querySelector('#fb-wrap [data-fbv="mine"]').textContent,
        ta: document.querySelector('#fb-wrap [data-fbv="text"]').value, nm: appStore.get('fbName', ''), links: fb.links.length };
    });
    const id = s1.id, MT = `${T}/m/${id}`;
    const P = fk.pubs.filter(x => x.t === MT), body = P.length ? P[0].x : '';
    let j = {}; try { j = JSON.parse(body); } catch (e) { /* 그만 */ }
    const stored = fk.ret(MT).filter(x => x === body).length;
    t.ok(P.length === 2 && P.every(x => x.retain) && stored === 2 && j.v === 1 && j.id === id && !!j.e && !!j.c && !!j.i && !/XYZZY|시험조종사|오류|지도/.test(body) && s1.links === 3,
      `의견을 암호화해 이어진 중계 둘에 남겨 둔다(평문 없음 · retained · 막힌 중계 하나는 건너뜀) ${JSON.stringify({ n: P.length, stored, links: s1.links })}`);
    t.ok(/보냈습니다/.test(s1.msg) && /XYZZY/.test(s1.mine) && /보냄/.test(s1.mine) && s1.ta === '' && s1.nm === '시험조종사', `보낸 뒤 칸을 비우고 '내가 보낸 의견'에 보인다 ${JSON.stringify({ msg: s1.msg, ta: s1.ta, nm: s1.nm })}`);
    // 중계가 남겨 둔 글을 잃어도 — 보낸 기기가 다시 남긴다
    Object.values(fk.B).forEach(b => { delete b.ret[MT]; });
    const rp = await a.evaluate(async () => ({ n0: await fbRefresh(false), n1: await fbRefresh(true) }));
    t.ok(rp.n0 === 0 && rp.n1 === 1 && fk.ret(MT).filter(x => x === body).length === 2, `12시간 전에는 다시 남기지 않고, 잃은 글은 다시 남긴다 ${JSON.stringify(rp)}`);

    // ── 5 관리자 — 다른 탭에서 비밀번호로 연다 · 틀리면 안 열린다 · 한글 자판으로 쳐도 열린다 ──
    const b = await open();
    await b.evaluate(K2 => Object.assign(FB_KEYS, K2), K);
    await b.evaluate(() => fbOpen('admin'));
    await b.fill('#fb-wrap [data-fbv="apw"]', 'wrong-pass');
    await b.press('#fb-wrap [data-fbv="apw"]', 'Enter');
    await until(b, () => /다릅니다/.test(document.querySelector('#fb-wrap [data-fbv="amsg"]').textContent));
    const bad = await b.evaluate(() => ({ adm: !!fb.adm, msg: document.querySelector('#fb-wrap [data-fbv="amsg"]').textContent, pw: document.querySelector('#fb-wrap [data-fbv="apw"]').value }));
    t.ok(!bad.adm && /다릅니다/.test(bad.msg) && bad.pw === '', '틀린 비밀번호로는 열리지 않는다(칸은 비운다)');
    await b.fill('#fb-wrap [data-fbv="apw"]', TPW_KO);
    await b.click('#fb-wrap [data-fb="ago"]');
    const opened = await until(b, id2 => !!fb.adm && !!fb.list[id2] && /XYZZY/.test((document.querySelector('#fb-wrap [data-fbv="alist"]') || {}).textContent || ''), id);
    const ad = await b.evaluate(id2 => ({ q: fbQwerty('안녕!7'), txt: document.querySelector('#fb-wrap [data-fbv="alist"]').textContent, x: fb.list[id2] }), id);
    t.ok(opened && ad.q === 'dkssud!7' && /오류 · 고장/.test(ad.txt) && /시험조종사/.test(ad.txt) && /새 의견/.test(ad.txt) && ad.x && ad.x.ed === '배포판' && /^1\.\d+\.\d+/.test(ad.x.ver) && ad.x.dev,
      `한글 자판으로 친 비밀번호로 열고, 받은 의견(분류 · 이름 · 판 · 버전 · 기기)을 본다 ${JSON.stringify(ad.x)}`);

    // ── 6 상태 — 관리자 서명을 붙여 남긴다 · 보낸 기기가 본다 · 가짜 · 고친 상태는 믿지 않는다 ──
    await b.click(`#fb-wrap [data-fb="st:read:${id}"]`);
    const rd = await until(a, () => (_fbMine()[0] || {}).st === 'read' && /관리자가 읽음/.test(document.querySelector('#fb-wrap [data-fbv="mine"]').textContent));
    const SP = fk.pubs.filter(x => x.t === `${T}/s/${id}`), sm = SP.length ? JSON.parse(SP[SP.length - 1].x) : {};
    t.ok(rd && SP.every(x => x.retain) && sm.st === 'read' && typeof sm.g === 'string' && sm.g.length > 40, `👀 읽음 — 서명한 상태를 남기고, 보낸 기기에 '관리자가 읽음' ${JSON.stringify({ n: SP.length, st: sm.st })}`);
    const forge = await a.evaluate(async ([id2, real]) => {
      const T2 = `skycompass/feedback/v1/s/${id2}`;
      _fbRx(T2, JSON.stringify({ v: 1, id: id2, st: 'done', t: Date.now() + 5000, g: real.g }));   // 서명은 진짜 · 글이 다르다
      _fbRx(T2, JSON.stringify({ v: 1, id: id2, st: 'del', t: Date.now() + 6000, g: 'AAAA' }));     // 서명 없음
      await new Promise(r => setTimeout(r, 400));
      return { st: _fbMine()[0].st };
    }, [id, sm]);
    t.ok(forge.st === 'read', `가짜 · 고친 상태는 믿지 않는다 ${JSON.stringify(forge)}`);
    await b.click(`#fb-wrap [data-fb="st:done:${id}"]`);
    t.ok(await until(a, () => (_fbMine()[0] || {}).st === 'done' && /반영함/.test(document.querySelector('#fb-wrap [data-fbv="mine"]').textContent)), "✅ 반영 — 보낸 기기에 '반영함'");

    // ── 7 분류 · 내보내기 ──
    await b.click('#fb-wrap [data-fb="f:new"]');
    const fNew = await until(b, () => /이 분류의 의견이 없습니다/.test(document.querySelector('#fb-wrap [data-fbv="alist"]').textContent));
    await b.click('#fb-wrap [data-fb="f:done"]');
    const fDone = await until(b, () => /XYZZY/.test(document.querySelector('#fb-wrap [data-fbv="alist"]').textContent));
    const ex = await b.evaluate(() => { let o = null; const d = window._trkDownload; window._trkDownload = (n, data) => { o = { n, data: String(data) }; }; document.querySelector('#fb-wrap [data-fb="aexp"]').click(); window._trkDownload = d; return o; });
    t.ok(fNew && fDone && ex && /^SkyCompass-건의사항-\d{8}\.txt$/.test(ex.n) && /XYZZY/.test(ex.data) && /오류 · 고장/.test(ex.data) && /반영함/.test(ex.data), `분류(새 의견 · 반영) · ⬇ 내보내기(글 파일) ${ex && ex.n}`);

    // ── 8 관리자 기기에 모아 둔다(암호 그대로) — 잠갔다 다시 열면 중계에 없어도 보인다 ──
    await b.click('#fb-wrap [data-fb="alock"]');
    const lk = await b.evaluate(id2 => ({ adm: !!fb.adm, n: Object.keys(fb.list).length, pwBox: !!document.querySelector('#fb-wrap [data-fbv="apw"]'), cache: localStorage.getItem('fbAdmin') || '', has: !!(appStore.get('fbAdmin', {}).m || {})[id2], dev: BACKUP_SKIP.test('fbAdmin') && BACKUP_SKIP.test('fbMine') }), id);
    t.ok(!lk.adm && lk.n === 0 && lk.pwBox && lk.has && !/XYZZY|시험조종사/.test(lk.cache) && lk.dev, '🔒 잠그면 목록을 지우고, 모아 둔 것은 암호 그대로다(백업 · 동기화에서 뺀다)');
    Object.values(fk.B).forEach(br => { delete br.ret[MT]; });
    await b.fill('#fb-wrap [data-fbv="apw"]', TPW);
    await b.click('#fb-wrap [data-fb="ago"]');
    t.ok(await until(b, () => !!fb.adm && /XYZZY/.test((document.querySelector('#fb-wrap [data-fbv="alist"]') || {}).textContent || '') && /반영함/.test(document.querySelector('#fb-wrap [data-fbv="alist"]').textContent)), '다시 열면 모아 둔 의견 · 상태가 그대로 보인다(중계에서 사라져도)');

    // ── 9 🗂 정리 — 한 번 더 눌러야 지운다 · 남긴 글을 지우고 보낸 기기는 다시 남기지 않는다 ──
    await a.evaluate(() => fbRefresh(true));   // 보낸 기기가 다시 남겨 둔다
    await b.click('#fb-wrap [data-fb="f:all"]');
    await b.click(`#fb-wrap [data-fb="st:del:${id}"]`);
    const ask = await until(b, id2 => /한 번 더/.test(document.querySelector(`#fb-wrap [data-fb="st:del:${id2}"]`).textContent) && !!fb.list[id2], id);
    await b.click(`#fb-wrap [data-fb="st:del:${id}"]`);
    const gone = await until(b, id2 => !fb.list[id2] && !/XYZZY/.test(document.querySelector('#fb-wrap [data-fbv="alist"]').textContent), id);
    const delSeen = await until(a, () => (_fbMine()[0] || {}).st === 'del' && /정리함/.test(document.querySelector('#fb-wrap [data-fbv="mine"]').textContent));
    const n0 = fk.pubs.length, r = await a.evaluate(() => fbRefresh(true));
    const again = fk.pubs.slice(n0).some(x => x.t === MT);
    const left = fk.ret(MT).filter(Boolean).length, sDel = fk.ret(`${T}/s/${id}`).filter(Boolean).map(x => JSON.parse(x).st);
    t.ok(ask && gone && delSeen && r === 0 && !again && left === 0 && sDel.length === 2 && sDel.every(x => x === 'del'),
      `🗂 정리 — 두 번 눌러 지우고, 보낸 기기는 '정리함'을 보고 다시 남기지 않는다 ${JSON.stringify({ ask, gone, delSeen, r, again, left, sDel })}`);

    // ── 10 Esc 로 닫으면 관리자는 잠긴다 · 뒤로 버튼도 창을 닫는다 · 시작 화면은 그대로 ──
    await b.press('#fb-wrap [data-fb="alock"]', 'Escape');
    const es = await b.evaluate(() => ({ hid: getComputedStyle(document.getElementById('fb-wrap')).display === 'none', adm: !!fb.adm }));
    const bk = await a.evaluate(() => { const r2 = _backStep(); return { r: r2, hid: getComputedStyle(document.getElementById('fb-wrap')).display === 'none', open: fbIsOpen(), splash: splashOn }; });
    t.ok(es.hid && !es.adm && bk.r && bk.hid && !bk.open && bk.splash, `Esc · 뒤로 버튼으로 닫고(관리자는 잠김) 시작 화면은 그대로 ${JSON.stringify({ es, bk })}`);
    await sleep(100);

    // ── 11 진짜 열쇠 — Flight Simulator 와 같은 열쇠(같은 관리자 비밀번호) · 암호화 · 서명 확인 · 틀린 비밀번호로는 안 풀린다 ──
    const real = await a.evaluate(async () => {
      Object.assign(FB_KEYS, window.__fbReal); fb.adm = null;
      const o = { pub: FB_KEYS.pub, sig: FB_KEYS.sig, n: FB_KEYS.lock.n };
      try { const m = await fbSeal({ x: 1 }); o.seal = !!(m.e && m.c); } catch (e) { o.seal = 'ERR ' + e.message; }
      o.ver = await _fbVerify({ id: 'abcdef12', st: 'read', t: 1, g: 'AAAA' });
      o.bad = await fbAdminUnlock('wrong-pass-123');
      return o;
    });
    t.ok(real.pub === FS_PUB && real.sig === FS_SIG && real.seal === true && real.ver === false && real.n >= 300000 && real.bad === false,
      `진짜 관리자 열쇠 — Flight Simulator 와 같고, 암호화 · 서명 확인이 되며, PBKDF2 ${real.n}회 · 틀린 비밀번호로는 안 풀린다 ${JSON.stringify({ seal: real.seal, ver: real.ver, bad: real.bad })}`);

    const errs = [...a.errs, ...b.errs];
    t.ok(errs.length === 0, `오류 없음 ${errs.slice(0, 3).join(' | ')}`);
  } finally {
    await ctx.close().catch(() => {});
  }
}
