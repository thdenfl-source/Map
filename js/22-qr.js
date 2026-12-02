// ══════════════════════════════════════════════════════════════════
//  22-qr — QR 로 주고받기(인터넷 · 같은 와이파이 없이)
// ══════════════════════════════════════════════════════════════════
// QR 은 자료를 그림 자체에 담는다 — 두 휴대폰이 어느 망을 쓰든, 인터넷이 없어도 된다.
//   보내기: 비행계획 · 포인트 폴더 · 트랙 폴더를 줄이고(deflate) 글자로 바꿔 QR 에 싣는다.
//     · 작으면 QR 한 장(앱 주소 #nx=…) — 받는 쪽은 휴대폰 카메라로 비추기만 해도 된다
//     · 크면 여러 장이 차례로 넘어간다(NXQ:묶음:차례:전체:조각) — 받는 쪽은 이 앱의 'QR 받기'로
//       비추고 있으면 순서와 상관없이 모인다
//     · QR 그림을 저장하거나 카톡으로 보낼 수도 있다(받는 쪽은 '사진에서 읽기')
//   받기(이 앱 안에서): 카메라로 비추기 · 사진에서 읽기 · 받은 링크 붙여 넣기.
//     카톡 안 브라우저에서 링크를 열면 그 브라우저에 들어가 버린다 — 설치한 앱에서
//     '링크 붙여 넣기'로 받으면 앱에 바로 들어간다.
// QR 읽기: 브라우저의 BarcodeDetector, 없으면(아이폰 사파리) vendor/jsQR.js 를 그때 불러온다.
const QR_SINGLE_MAX = 1100;      // 주소 한 장의 한도(글자) — 이보다 길면 휴대폰 카메라가 잘 못 읽는다
const QR_PART = 600, QR_FLIP_MS = 900;
const _qrEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ── 줄이기 · 풀기 ────────────────────────────────────────────────
// 'z' + base64url(deflate-raw(JSON)) — 줄일 수 없는 브라우저면 'j' + base64url(JSON)
const _b64u = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const _unb64u = str => { const b = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
async function _qrStream(bytes, Ctor, fmt) {
  const s = new Blob([bytes]).stream().pipeThrough(new Ctor(fmt));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function nxPack(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream !== 'undefined') {
    try { return 'z' + _b64u(await _qrStream(raw, CompressionStream, 'deflate-raw')); } catch (e) { _swallow(e); }
  }
  return 'j' + _b64u(raw);
}
async function nxUnpack(s) {
  const t = String(s || '').trim();
  let bytes = _unb64u(t.slice(1));
  if (t[0] === 'z') bytes = await _qrStream(bytes, DecompressionStream, 'deflate-raw');
  else if (t[0] !== 'j') throw new Error('형식');
  return JSON.parse(new TextDecoder().decode(bytes));
}
const nxUrl = packed => `${location.origin}${location.pathname}#nx=${packed}`;

// ── 받은 것 넣기 ─────────────────────────────────────────────────
async function nxImport(o) {
  if (!o || !o.k) { uiAlert('받은 자료를 읽지 못했습니다.'); return null; }
  if (o.k === 'pt' || o.k === 'trk') return folderImportData(o);
  if (o.k === 'fpl') {
    const wps = (o.w || []).filter(a => Number.isFinite(a[1]) && Number.isFinite(a[2]) && Math.abs(a[1]) <= 90 && Math.abs(a[2]) <= 180)
      .map((a, i) => ({ ident: String(a[0] || `WP${i + 1}`).slice(0, 12), lat: a[1], lon: a[2] }));
    if (!wps.length) { uiAlert('받은 비행계획이 비어 있습니다.'); return null; }
    const name = o.n || `${wps[0].ident} → ${wps[wps.length - 1].ident}`;
    const lib = fplLib(); lib.unshift({ id: Date.now(), name, saved: Date.now(), wps }); _fplLibSave(lib);
    const load = await uiConfirm(`받은 비행계획 '${name}'(${wps.length} WPT)을 보관함에 넣었습니다.\n지금 비행계획으로 불러올까요?`, { okText: '불러오기', cancelText: '보관만' });
    if (load) {
      S.wps = JSON.parse(JSON.stringify(wps)); S.awp = -1; S.fwp = -1;
      selectWP(0);
      try { setSolo('plan'); fpGo('LIST'); } catch (e) { _swallow(e); }
    }
    return { kind: 'fpl', n: wps.length, name };
  }
  uiAlert('이 앱이 모르는 자료입니다.'); return null;
}
// 읽은 글 하나 — 주소(#nx= · #fpl= · #tpf=) 또는 여러 장 QR 의 한 조각
const _qrParts = new Map();          // 묶음 → { n, got: Map(차례 → 조각) }
async function qrHandleText(txt, onProgress) {
  const s = String(txt || '').trim();
  let m = /^NXQ:([\w-]{2,12}):(\d+):(\d+):(.+)$/s.exec(s);
  if (m) {
    const id = m[1], i = +m[2], n = +m[3];
    if (!(n >= 1 && n <= 200 && i >= 1 && i <= n)) return { kind: 'bad' };
    let b = _qrParts.get(id);
    if (!b || b.n !== n) { b = { n, got: new Map() }; _qrParts.set(id, b); }
    b.got.set(i, m[4]);
    if (onProgress) onProgress(b.got.size, n);
    if (b.got.size < n) return { kind: 'part', have: b.got.size, n };
    const packed = [...Array(n)].map((_, k) => b.got.get(k + 1)).join('');
    _qrParts.delete(id);
    return { kind: 'done', res: await nxImport(await nxUnpack(packed)) };
  }
  if ((m = /[#&]nx=([^&\s]+)/.exec(s))) return { kind: 'done', res: await nxImport(await nxUnpack(m[1])) };
  if ((m = /[#&]fpl=([^&\s]+)/.exec(s))) {
    const p = fplShareDecode(m[1]);
    return { kind: 'done', res: p ? await nxImport({ k: 'fpl', n: p.name, w: p.wps.map(w => [w.ident, w.lat, w.lon]) }) : null };
  }
  if ((m = /[#&]tpf=([^&\s]+)/.exec(s))) {
    let d = null; try { d = JSON.parse(decodeURIComponent(m[1])); } catch (e) { _swallow(e); }
    return { kind: 'done', res: await folderImportData(d) };
  }
  return { kind: 'unknown' };
}
// 앱이 #nx= 주소로 열렸을 때(휴대폰 카메라로 QR 을 비춘 경우 · 링크)
async function nxCheckHash() {
  const m = /[#&]nx=([^&]+)/.exec(location.hash || '');
  if (!m) return null;
  try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { _swallow(e); }
  try { return await nxImport(await nxUnpack(m[1])); } catch (e) { uiAlert('받은 자료를 읽지 못했습니다.'); return null; }
}
setTimeout(() => { nxCheckHash().catch(_swallow); }, 1300);
window.addEventListener('hashchange', () => { nxCheckHash().catch(_swallow); });

// ══════════════════════════════════════════════════════════════════
//  보내기 — QR 보여 주기
// ══════════════════════════════════════════════════════════════════
const QR = { frames: [], i: 0, timer: 0, paused: false, url: '', title: '' };
async function qrShareOpen(obj, title) {
  const packed = await nxPack(obj), url = nxUrl(packed);
  qrShareClose();
  if (url.length <= QR_SINGLE_MAX) QR.frames = [url];
  else {
    const id = Math.random().toString(36).slice(2, 7), n = Math.ceil(packed.length / QR_PART);
    QR.frames = [...Array(n)].map((_, k) => `NXQ:${id}:${k + 1}:${n}:${packed.slice(k * QR_PART, (k + 1) * QR_PART)}`);
  }
  Object.assign(QR, { i: 0, paused: false, url, title: title || '' });
  const many = QR.frames.length > 1;
  const back = document.createElement('div');
  back.className = 'ui-dlg-back qr-back'; back.id = 'qr-share';
  back.innerHTML = `<div class="ui-dlg qr-dlg qrx"><div class="qr-t">${icon('qr', 's')} ${_qrEsc(QR.title)}</div>` +
    `<div class="qr-img qrx-img" id="qrx-img"></div>` +
    (many ? `<div class="qrx-nav"><button data-qr="prev" aria-label="앞 장">◀</button><b id="qrx-n">1 / ${QR.frames.length}</b><button data-qr="pp" id="qrx-pp" aria-label="멈춤/넘기기">${icon('pause', 's')}</button><button data-qr="next" aria-label="다음 장">▶</button></div>` : '') +
    `<div class="qr-d">${many
      ? `QR ${QR.frames.length}장이 차례로 넘어갑니다.<br><b>받는 쪽: 이 앱 → "QR · 링크로 받기" → 카메라로 비추기</b> — 순서와 상관없이 다 모이면 들어갑니다.`
      : `받는 쪽: 휴대폰 카메라로 비추면 이 앱이 열리며 들어갑니다. 이 앱의 "QR · 링크로 받기"로 비춰도 됩니다.`}<br><small>인터넷 · 같은 와이파이가 없어도 됩니다.</small></div>` +
    `<div class="ui-dlg-btns">${many ? '' : `<button type="button" data-qr="img">그림 보내기 · 저장</button>`}<button type="button" data-qr="link">링크 복사</button><button type="button" class="ui-dlg-ok" data-qr="close">닫기</button></div></div>`;
  back.addEventListener('click', e => {
    const b = e.target.closest('[data-qr]');
    if (e.target === back || (b && b.dataset.qr === 'close')) { qrShareClose(); return; }
    if (!b) return;
    const k = b.dataset.qr;
    if (k === 'prev') { QR.paused = true; _qrShow(QR.i - 1); }
    else if (k === 'next') { QR.paused = true; _qrShow(QR.i + 1); }
    else if (k === 'pp') { QR.paused = !QR.paused; _qrShow(QR.i); }
    else if (k === 'img') qrImageShare();
    else if (k === 'link') { (async () => { let ok = false; try { await navigator.clipboard.writeText(QR.url); ok = true; } catch (er) { _swallow(er); } b.textContent = ok ? '✓ 복사됨' : '복사 실패'; })(); }
  });
  document.body.appendChild(back);
  _qrShow(0);
  if (many) QR.timer = setInterval(() => { if (!QR.paused) _qrShow(QR.i + 1); }, QR_FLIP_MS);
  return { n: QR.frames.length, url };
}
function _qrShow(i) {
  const el = document.getElementById('qrx-img');
  if (!el || !QR.frames.length) return;
  QR.i = (i + QR.frames.length) % QR.frames.length;
  try { el.innerHTML = qrSvg(QR.frames[QR.i], 4); } catch (e) { el.textContent = 'QR 로 만들지 못했습니다'; }
  const n = document.getElementById('qrx-n'); if (n) n.textContent = `${QR.i + 1} / ${QR.frames.length}`;
  const pp = document.getElementById('qrx-pp'); if (pp) pp.innerHTML = icon(QR.paused ? 'play' : 'pause', 's');
}
function qrShareClose() {
  if (QR.timer) { clearInterval(QR.timer); QR.timer = 0; }
  const b = document.getElementById('qr-share'); if (b) b.remove();
}
// QR 그림(PNG)으로 — 카톡 사진으로 보내면 받는 쪽은 '사진에서 읽기'
async function qrImageBlob(text, px) {
  const svg = qrSvg(text, 8);
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
  const S0 = px || 720, c = document.createElement('canvas'); c.width = c.height = S0;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S0, S0); x.drawImage(img, 0, 0, S0, S0);
  return new Promise(r => c.toBlob(r, 'image/png'));
}
async function qrImageShare() {
  try {
    const blob = await qrImageBlob(QR.frames[0]);
    const f = new File([blob], `qr_${String(QR.title || 'share').replace(/[^\w가-힣]+/g, '_').slice(0, 30)}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: QR.title }); return 'shared'; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = f.name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    uiToast('QR 그림을 저장했습니다 — 받는 쪽은 "사진에서 읽기"로');
    return 'download';
  } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; _swallow(e); uiToast('QR 그림을 만들지 못했습니다', 'warn'); return 'fail'; }
}

// ══════════════════════════════════════════════════════════════════
//  받기 — 카메라 · 사진 · 링크
// ══════════════════════════════════════════════════════════════════
function qrReceiveOpen() {
  uiSheetOpen('qrrecv', 'QR · 링크로 받기', `<div class="sh-sub">비행계획 · 포인트 폴더 · 트랙 폴더를 받습니다. 인터넷이 없어도 QR 은 됩니다.</div>` +
    [['qrScanStart', 'camera', '카메라로 QR 비추기', '여러 장이 넘어가는 QR 도 비추고 있으면 다 모입니다'],
     ['qrFromImage', 'folder', '사진에서 QR 읽기', '카톡으로 받은 QR 그림 · 화면 캡처'],
     ['qrPasteLink', 'link', '받은 링크 붙여 넣기', '카톡 안에서 열면 그 브라우저에 들어갑니다 — 이 앱에 넣으려면 여기에']]
      .map(r => `<div class="sh-row" ${act(r[0])}>${icon(r[1])}<span><b>${r[2]}</b><small>${r[3]}</small></span></div>`).join(''));
}
async function _qrAfter(r) {
  if (!r) return;
  if (r.kind === 'unknown') uiToast('이 앱의 QR 이 아닙니다', 'warn');
  else if (r.kind === 'bad') uiToast('QR 을 읽지 못했습니다', 'warn');
}
async function qrPasteLink() {
  let def = '';
  try { def = await navigator.clipboard.readText(); } catch (e) { _swallow(e); }
  if (!/#(nx|fpl|tpf)=|^NXQ:/.test(def || '')) def = '';
  const v = await uiPrompt('받은 링크를 붙여 넣으세요', def);
  if (!v) return null;
  try { uiSheetClose(); } catch (e) { _swallow(e); }
  try { const r = await qrHandleText(v); _qrAfter(r); return r; } catch (e) { uiAlert('받은 자료를 읽지 못했습니다.'); return null; }
}
// QR 읽기 — BarcodeDetector 가 있으면 그것, 없으면 jsQR(그때 불러온다)
let _jsqrP = null;
function _jsqrLoad() {
  if (typeof jsQR === 'function') return Promise.resolve();
  if (_jsqrP) return _jsqrP;
  _jsqrP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/jsQR.js'; s.onload = res; s.onerror = () => { _jsqrP = null; rej(new Error('jsQR')); }; document.head.appendChild(s); });
  return _jsqrP;
}
let _qrDet = null;
async function qrDecodeSource(src, w, h) {
  if (typeof BarcodeDetector !== 'undefined') {
    try {
      if (!_qrDet) _qrDet = new BarcodeDetector({ formats: ['qr_code'] });
      const r = await _qrDet.detect(src);
      return r.map(x => x.rawValue).filter(Boolean);
    } catch (e) { _swallow(e); }
  }
  await _jsqrLoad();
  const W = Math.min(800, w), H = Math.round(h * W / w);
  const c = qrDecodeSource._c || (qrDecodeSource._c = document.createElement('canvas'));
  c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H), r = jsQR(d.data, W, H, { inversionAttempts: 'dontInvert' });
  return r && r.data ? [r.data] : [];
}
function qrFromImage() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; inp.style.display = 'none';
  document.body.appendChild(inp);
  inp.onchange = async () => {
    const f = inp.files[0]; inp.remove();
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f);
      const list = await qrDecodeSource(bmp, bmp.width, bmp.height);
      if (!list.length) { uiAlert('사진에서 QR 을 찾지 못했습니다.\nQR 이 크고 또렷하게 나온 사진을 골라 주세요.'); return; }
      try { uiSheetClose(); } catch (e) { _swallow(e); }
      for (const t of list) { const r = await qrHandleText(t); _qrAfter(r); if (r.kind === 'part') uiToast(`여러 장 QR 중 ${r.have}/${r.n} — 나머지도 읽어 주세요`, '', 5000); }
    } catch (e) { _swallow(e); uiAlert('사진을 읽지 못했습니다.'); }
  };
  inp.click();
}
// 카메라
const SCAN = { stream: null, raf: 0, busy: false, last: '', on: false };
async function qrScanStart() {
  try { uiSheetClose(); } catch (e) { _swallow(e); }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { uiAlert('이 브라우저는 카메라를 쓸 수 없습니다 — "사진에서 QR 읽기"를 써 주세요.'); return false; }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false }); }
  catch (e) { uiAlert('카메라를 열지 못했습니다 — 권한을 허락하거나 "사진에서 QR 읽기"를 써 주세요.'); return false; }
  qrScanStop();
  const ov = document.createElement('div');
  ov.id = 'qr-scan';
  ov.innerHTML = `<video playsinline muted></video><div class="qrs-box"></div>` +
    `<div class="qrs-bar"><span id="qrs-st">QR 을 네모 안에 비추세요</span><button data-qrs="close">닫기</button></div>`;
  ov.addEventListener('click', e => { if (e.target.closest('[data-qrs="close"]')) qrScanStop(); });
  document.body.appendChild(ov);
  const v = ov.querySelector('video');
  v.srcObject = stream;
  Object.assign(SCAN, { stream, on: true, last: '', busy: false });
  try { await v.play(); } catch (e) { _swallow(e); }
  const st = document.getElementById('qrs-st');
  const tick = async () => {
    if (!SCAN.on) return;
    if (!SCAN.busy && v.readyState >= 2 && v.videoWidth) {
      SCAN.busy = true;
      try {
        const list = await qrDecodeSource(v, v.videoWidth, v.videoHeight);
        for (const t of list) {
          if (t === SCAN.last) continue;
          SCAN.last = t;
          const r = await qrHandleText(t, (have, n) => { if (st) st.textContent = `여러 장 QR — ${have} / ${n} 모음`; });
          if (r.kind === 'done') { qrScanStop(); break; }
          if (r.kind === 'unknown' && st) st.textContent = '이 앱의 QR 이 아닙니다';
          try { if (r.kind === 'part' && navigator.vibrate) navigator.vibrate(30); } catch (e) { _swallow(e); }
        }
      } catch (e) { _swallow(e); }
      SCAN.busy = false;
    }
    SCAN.raf = setTimeout(tick, 120);
  };
  tick();
  return true;
}
function qrScanStop() {
  SCAN.on = false;
  clearTimeout(SCAN.raf);
  try { if (SCAN.stream) SCAN.stream.getTracks().forEach(t => t.stop()); } catch (e) { _swallow(e); }
  SCAN.stream = null;
  const o = document.getElementById('qr-scan'); if (o) o.remove();
}

// ── 들어가는 곳 — PLAN · 포인트·트랙 · 비행 도우미 · 비행계획 보관함 ─────
appOn('fp:screen', (mode, area) => {
  if (!area) return;
  if ((mode === 'LIST' || mode === 'LIB') && !area.querySelector('[data-act="qrReceiveOpen"]')) {
    const tf = area.querySelector('[data-act="trackFileToPlan"]');
    const b = document.createElement('button');
    b.className = 'ui-btn block sm'; b.setAttribute('data-act', 'qrReceiveOpen');
    b.innerHTML = `${icon('qr', 'cat-' + iconCat('qr'))} QR · 링크로 받기`;
    if (tf) tf.after(b);
    else { const d = document.createElement('div'); d.className = 'ui-btns'; d.style.marginTop = '5px'; d.appendChild(b); area.appendChild(d); }
  }
});
appOn('cdu:screen', (mode, container) => {
  if (mode === 'TRACKPOINT') {
    const imp = container.querySelector('[data-act="folderImportFile"]');
    if (imp && !container.querySelector('[data-act="qrReceiveOpen"]')) {
      const b = document.createElement('div');
      b.className = 'ui-btn block'; b.setAttribute('data-act', 'qrReceiveOpen');
      b.innerHTML = `${icon('qr', 's')} QR · 링크로 받기`;
      imp.after(b);
    }
  }
  if (mode === 'XTRA' && !container.querySelector('[data-act="qrReceiveOpen"]')) {
    const h = [...container.querySelectorAll('.xt-h')].pop();
    if (h) h.insertAdjacentHTML('beforebegin', `<div class="xt-row" data-act="qrReceiveOpen">${icon('qr')}<span><b>QR · 링크로 받기</b><small>비행계획 · 포인트 · 트랙 폴더 — 인터넷 없이도</small></span></div>`);
  }
});

(function qrCss() {
  const st = document.createElement('style');
  st.textContent = `
.qrx { max-width: 360px; }
.qrx .qrx-img { width: 280px; height: 280px; } .qrx .qrx-img svg { width: 280px; height: 280px; }
.qrx-nav { display:flex; align-items:center; justify-content:center; gap:10px; margin:0 0 6px; color:#e6edf3; }
.qrx-nav button { min-width:40px; height:34px; background:#1c2630; color:#fff; border:1px solid #3a4653; border-radius:6px; display:inline-flex; align-items:center; justify-content:center; }
.qrx-nav b { min-width:60px; }
#qr-scan { position:fixed; inset:0; z-index:5000; background:#000; display:flex; align-items:center; justify-content:center; }
#qr-scan video { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }
#qr-scan .qrs-box { position:relative; width:min(70vw,70vh); height:min(70vw,70vh); border:3px solid #00e5ff; border-radius:14px; box-shadow:0 0 0 2000px rgba(0,0,0,.45); }
#qr-scan .qrs-bar { position:absolute; left:0; right:0; bottom:calc(env(safe-area-inset-bottom,0px) + 18px); display:flex; justify-content:center; align-items:center; gap:12px; color:#fff; font:600 14px sans-serif; text-shadow:0 1px 3px #000; }
#qr-scan .qrs-bar button { background:#29b6f6; color:#001018; border:0; border-radius:8px; font:700 14px sans-serif; padding:10px 16px; }`;
  document.head.appendChild(st);
})();

appRegister({ qrShareOpen, qrShareClose, qrReceiveOpen, qrScanStart, qrScanStop, qrFromImage, qrPasteLink });
