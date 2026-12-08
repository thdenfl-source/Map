// QR 로 주고받기 — 인터넷 · 같은 와이파이 없이(자료를 QR 그림 자체에 싣는다)
export const name = 'QR 주고받기';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.__toasts = []; const o = uiToast;
    uiToast = (m, ...a) => { window.__toasts.push(String(m)); return o(m, ...a); };
    uiConfirm = async () => true;
    localStorage.removeItem('tpFolders'); localStorage.removeItem('tpTrkFolders'); localStorage.removeItem('fplLib');
  });

  // ── 줄이기 · 풀기 ────────────────────────────────────────────────
  const pk = await page.evaluate(async () => {
    const o = { k: 'pt', n: '착륙장', p: [...Array(200)].map((_, i) => [`H${i}`, 37 + i * 0.001, 127 + i * 0.001, 0]) };
    const s = await nxPack(o), back = await nxUnpack(s);
    return { z: s[0], len: s.length, json: JSON.stringify(o).length, same: JSON.stringify(back) === JSON.stringify(o) };
  });
  t.ok(pk.same && pk.z === 'z' && pk.len < pk.json * 0.7, `줄여 싣고 그대로 푼다 (${pk.json} → ${pk.len}자)`);

  // ── 작은 비행계획 — QR 한 장(앱 주소) ─────────────────────────────
  const one = await page.evaluate(async () => {
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'SEL', lat: 37.41, lon: 126.93 }, { ident: 'RKTU', lat: 36.7186, lon: 127.4989 }];
    navGo('plan'); fpGo('LIST');
    const recv = !!document.querySelector('#fp-content-area [data-act="qrReceiveOpen"]');
    fplShareOpen();
    const row = [...document.querySelectorAll('#ui-sheet[data-id="share"] .sh-row')].find(r => /QR/.test(r.textContent));
    await shareDo('qr');
    const dlg = document.getElementById('qr-share');
    const r = { recv, row: row && row.textContent, frames: QR.frames.length, url: QR.frames[0], svg: !!(dlg && dlg.querySelector('#qrx-img svg')), imgBtn: !!(dlg && dlg.querySelector('[data-qr="img"]')) };
    qrShareClose();
    // 받는 쪽 — 휴대폰 카메라로 비추면 그 주소로 앱이 열린다
    location.hash = r.url.split('#')[1];
    S.wps = [];
    const got = await nxCheckHash();
    r.got = got && got.n; r.loaded = S.wps.map(w => w.ident).join(','); r.lib = fplLib()[0] && fplLib()[0].name; r.hash = location.hash;
    return r;
  });
  t.ok(one.recv, 'PLAN 에 "QR · 링크로 받기"');
  t.ok(/인터넷/.test(one.row || '') && one.frames === 1 && /#nx=z/.test(one.url) && one.svg && one.imgBtn, `작은 비행계획은 QR 한 장(${(one.url || '').length}자) · 그림으로도 보낼 수 있다`);
  t.ok(one.got === 3 && one.loaded === 'RKSS,SEL,RKTU' && one.lib && !/nx=/.test(one.hash), '카메라로 비춰 열리면 보관함에 넣고 불러온다');

  // ── 큰 폴더 — 여러 장이 차례로, 받는 쪽은 순서와 상관없이 모은다 ─────────
  const many = await page.evaluate(async () => {
    const pts = [...Array(400)].map((_, i) => ({ name: `PT-${i}-${Math.random().toString(36).slice(2, 8)}`, lat: 35 + Math.random() * 3, lon: 126 + Math.random() * 3, show: true }));
    localStorage.setItem('tpFolders', JSON.stringify([{ name: '큰 폴더', mk: { shape: 'square', color: '#ffd54f', size: 'M', label: 'on' }, pts }]));
    navGo('cdu'); switchMode('TRACKPOINT'); tpSetTab('POINT');
    const recvBtn = !!document.querySelector('#mainContentArea [data-act="qrReceiveOpen"]');
    folderShareOpen('pt', 0);
    const hasQr = [...document.querySelectorAll('#ui-sheet[data-id="share"] .sh-row')].some(r => /QR/.test(r.textContent));
    await shareDo('qr');
    const frames = QR.frames.slice(), nav = !!document.querySelector('#qr-share .qrx-nav');
    const i0 = QR.i; await new Promise(r => setTimeout(r, 1000)); const flipped = QR.i !== i0;
    qrShareClose();
    // 뒤섞어 읽기 — 같은 장을 두 번 읽어도 된다
    const order = frames.map((f, i) => i).sort(() => Math.random() - 0.5);
    let prog = [], last = null;
    for (const i of [order[0], ...order]) last = await qrHandleText(frames[i], (h, n) => prog.push(`${h}/${n}`));
    const f = tpFolders();
    return { recvBtn, hasQr, n: frames.length, nav, flipped, head: frames[0].slice(0, 4), last: last && last.kind, made: f[1] && f[1].name, cnt: f[1] && f[1].pts.length, col: f[1] && f[1].mk && f[1].mk.color, prog: prog.slice(-1)[0] };
  });
  t.ok(many.recvBtn && many.hasQr, '포인트·트랙 화면에 받기 · 폴더 공유에 QR');
  t.ok(many.n >= 3 && many.nav && many.flipped && many.head === 'NXQ:', `큰 폴더는 QR ${many.n}장이 차례로 넘어간다`);
  t.ok(many.last === 'done' && many.made === '큰 폴더 (2)' && many.cnt === 400 && many.col === '#ffd54f', `뒤섞어 읽어도 다 모이면 폴더가 생긴다 (${many.prog})`);

  // ── 진짜 그림으로 — QR 을 그려서 다시 읽는다(카메라 · 사진 읽기와 같은 길) ────
  const img = await page.evaluate(async () => {
    const txt = 'NXQ:abcde:1:2:' + 'x'.repeat(300);
    const blob = await qrImageBlob(txt, 600);
    const bmp = await createImageBitmap(blob);
    const list = await qrDecodeSource(bmp, bmp.width, bmp.height);
    return { ok: list[0] === txt, lib: typeof BarcodeDetector !== 'undefined' ? 'BarcodeDetector' : (typeof jsQR === 'function' ? 'jsQR' : '?') };
  });
  t.ok(img.ok, `QR 그림을 다시 읽는다 (${img.lib})`);

  // ── 받은 링크 붙여 넣기(카톡 안 브라우저 대신 이 앱에) ─────────────────
  const paste = await page.evaluate(async () => {
    localStorage.setItem('tpTrkFolders', JSON.stringify([{ name: '경로', st: { color: '#00e07a' }, trks: [{ name: 'A', show: true, pts: [{ ident: 'A', lat: 37, lon: 127 }, { ident: 'B', lat: 37.2, lon: 127.1 }] }] }]));
    const url = folderShareUrl('trk', tpTrkFolders()[0]);
    const kp = uiPrompt; uiPrompt = async () => url;
    qrReceiveOpen();
    const rows = document.querySelectorAll('#ui-sheet[data-id="qrrecv"] .sh-row').length;
    const r = await qrPasteLink();
    uiPrompt = kp;
    const f = tpTrkFolders();
    const bad = await qrHandleText('https://example.com/');
    return { rows, kind: r && r.kind, made: f[1] && f[1].name, col: f[1] && f[1].st && f[1].st.color, bad: bad.kind };
  });
  t.ok(paste.rows === 3 && paste.kind === 'done' && paste.made === '경로 (2)' && paste.col === '#00e07a', '받기 — 카메라 · 사진 · 링크 붙여 넣기 · 붙여 넣은 링크로 폴더가 생긴다');
  t.eq(paste.bad, 'unknown', '이 앱의 QR 이 아니면 넣지 않는다');

  const xt = await page.evaluate(() => { navGo('cdu'); switchMode('XTRA'); return !!document.querySelector('#mainContentArea [data-act="qrReceiveOpen"]'); });
  t.ok(xt, '비행 도우미에도 QR · 링크로 받기');

  // base64 한 벌(b64Enc · b64Dec) · 동기화 열쇠는 한 번 만들어 다시 쓴다
  const b = await page.evaluate(async () => {
    const bytes = new Uint8Array(70000); for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) & 255;
    const u = b64Enc(bytes, true), p = b64Enc(bytes), same = (a, c) => a.length === c.length && a.every((v, i) => v === c[i]);
    const k = b64Enc(crypto.getRandomValues(new Uint8Array(32)), true);
    const k1 = _syKey(k), k2 = _syKey(k);
    const o = await syncOpen(await syncSeal({ a: 1 }, k), k);
    return { url: !/[+/=]/.test(u), pad: /=$/.test(b64Enc(new Uint8Array([1]))), r1: same(b64Dec(u), bytes), r2: same(b64Dec(p), bytes), r3: same(b64Dec(' AQ\n'), new Uint8Array([1])), keySame: k1 === k2, o: o.a };
  });
  t.ok(b.url && b.pad && b.r1 && b.r2 && b.r3, 'base64 — 주소 꼴 · 보통 꼴 모두 되읽는다(빈칸 무시 · 큰 자료)');
  t.ok(b.keySame && b.o === 1, '동기화 · 팀 열쇠는 한 번 만들어 다시 쓴다');
  const gone = await page.evaluate(() => ['_b64u', '_unb64u', '_fbB64', '_fbU8', '_natB64'].filter(n => typeof window[n] !== 'undefined'));
  t.ok(!gone.length, 'base64 겹친 함수가 남지 않았다' + (gone.length ? ' — ' + gone : ''));
}
