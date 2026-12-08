// ══════════════════════════════════════════════════════════════════
//  00-app — 앱 버전 · 자료 중계 주소(다른 어떤 앱 코드보다 먼저 읽힌다)
//  파일 차례 · 파일 사이 규칙(갈고리 · 주기 작업 · 저장 · 늦게 붙이기)은 docs/js-structure.md
// ══════════════════════════════════════════════════════════════════

// ── 배포판 · 개발판이 다른 곳 ─────────────────────────────────────────
// 두 저장소(배포판 sky-compass · 개발판 Map)의 js/ 는 이 덩어리만 다르다 — 나머지는 글자 하나까지 같다.
// 한쪽에서 고친 것을 다른 쪽에 옮길 때(git apply) 이 덩어리는 건드리지 않는다.
//   · APP_CACHE_PREFIX — 서비스 워커 앱 캐시 이름 앞부분. sw.js 의 APP_PREFIX 와 같아야 한다
//     (같은 주소에 두 앱이 있어, 이름이 같으면 서로의 오프라인 캐시를 지운다).
//   · DATA_RELAY_REPOS — 자료 중계(아래 relayFetch)가 차례로 볼 저장소. 이 저장소가 먼저다.
const APP_CACHE_PREFIX = 'navaid-app-';
const DATA_RELAY_REPOS = ['thdenfl-source/Map', 'thdenfl-source/sky-compass'];

// ── 앱 버전 ──────────────────────────────────────────────────────────
// 스토어 버전(사람이 읽는 번호). 출시할 때마다 올린다.
//   · 안드로이드 versionName 이 이 값을 따른다(.github/workflows/android-release.yml).
//   · versionCode 는 sw.js 의 캐시 번호(APP_CACHE_PREFIX + 'vNNN')를 쓴다 — 앱 파일을 바꿀 때마다
//     이미 올리는 번호라 늘 커진다.
const APP_VERSION = '1.0.0';

// 지금 쓰는 앱 캐시 번호(예: 'v505'). 서비스 워커가 없으면 ''.
// 이름을 글자 순으로 늘어놓으면 v999 가 v1000 보다 뒤에 오므로 숫자로 견준다.
async function appCacheVer() {
  try {
    if (!window.caches || !caches.keys) return '';
    const P = APP_CACHE_PREFIX + 'v';
    const ns = (await caches.keys()).filter(k => k.startsWith(P) && /^\d+$/.test(k.slice(P.length))).map(k => +k.slice(P.length));
    return ns.length ? 'v' + Math.max(...ns) : '';
  } catch (e) { return ''; }
}
// 사람에게 보이는 버전 — '1.0.0 (v505)'
async function appVersionLabel() {
  const c = await appCacheVer();
  return c ? `${APP_VERSION} (${c})` : APP_VERSION;
}

// ── 자료 중계(ATIS · NOTAM · AIP · 기상) ───────────────────────────────
// 수집 작업(.github/workflows/aip · atis · notam · wx)이 저장소의 '…-data' 가지에 올린
// JSON 을 raw.githubusercontent.com 에서 읽는다(CORS 허용).
// 이 저장소의 가지를 먼저 보고(DATA_RELAY_REPOS — 맨 위), 없거나 안 받아지면 다른 저장소의 것을 본다 —
// 한쪽 수집 작업이 처음 돌기 전이나, 잠시 멈췄을 때도 자료가 끊기지 않게.
// 가지/파일 → { i: 마지막으로 받아진 저장소 번호, at: 그때 } — 다음엔 그것부터 본다. 다만 RELAY_GOOD_MS 가
// 지나면 잊고 다시 이 저장소부터 본다(종전에는 가지마다 한 번 404 가 나면 그 뒤 내내 다른 저장소만 봤다).
// 가지(branch)마다도 함께 적는다 — 한 파일이 다른 저장소에서 받아졌으면 같은 가지의 다른 파일도 그곳부터 본다
// (차트 PDF 수백 개가 파일마다 이 저장소 404 를 한 번씩 먼저 내지 않게). 파일 기억이 가지 기억보다 앞선다.
const _relayGood = {};
const RELAY_GOOD_MS = 10 * 60e3;

function relayUrls(branch, file) {
  return DATA_RELAY_REPOS.map(r => `https://raw.githubusercontent.com/${r}/${branch}/${file}`);
}
function _relayRecall(k, n) {
  const g = _relayGood[k];
  return g && Date.now() - g.at < RELAY_GOOD_MS && g.i < n ? g.i : -1;
}
// 차례로 받아 보고 처음으로 성공(2xx)한 응답을 돌려준다. 모두 실패면 마지막 오류를 던진다.
// 중단 신호(AbortSignal)로 멈추면 다음 저장소로 넘어가지 않고 곧바로 던진다.
// 돌려주는 응답에는 받아진 저장소 번호(relayRepo)를 붙인다.
// pin — 저장소 번호를 주면 그 저장소만 본다(차트 목록을 준 저장소에서 그 PDF 를 받을 때 — 두 저장소의 판이 섞이지 않게).
async function relayFetch(branch, file, init, query, pin) {
  const urls = relayUrls(branch, file);
  const fk = branch + '/' + file, bk = branch + '/';
  let order;
  if (Number.isInteger(pin) && pin >= 0 && pin < urls.length) order = [pin];
  else {
    let first = _relayRecall(fk, urls.length);
    if (first < 0) first = _relayRecall(bk, urls.length);
    if (first < 0) first = 0;
    order = [first, ...urls.map((_, i) => i).filter(i => i !== first)];
  }
  let err = null;
  for (const i of order) {
    try {
      const r = await fetch(urls[i] + (query || ''), init);
      if (r.ok) {
        _relayGood[fk] = _relayGood[bk] = { i, at: Date.now() };
        try { r.relayRepo = i; } catch (e) { /* 붙일 수 없는 응답 */ }
        return r;
      }
      err = new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      if (init && init.signal && init.signal.aborted) throw e;
      err = e;
    }
  }
  err = err || new Error('relay');
  appErr(`받기 ${fk}`, err);   // 01-state — 자료 받기 실패를 모은다(연결 끊김은 표시만)
  throw err;
}

// ── base64 — QR · 동기화 · 팀 공유 · 건의사항 · 수신기가 함께 쓴다 ─────────────────
// b64Enc(bytes, url) — url 이면 주소에 넣을 수 있는 꼴(+/ → -_ · 끝의 = 없이). b64Dec 는 두 꼴 다 읽는다(빈칸은 무시).
function b64Enc(bytes, url) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const b = btoa(s);
  return url ? b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b;
}
function b64Dec(str) {
  const s = String(str || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const bin = atob(s + '==='.slice((s.length + 3) % 4)), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

// 부른 쪽의 중단 신호(sig)로 그 쪽만 그만둔다 — 함께 기다리는 다른 쪽과 받기 자체는 그대로 둔다
function sigWrap(p, sig) {
  if (!sig) return p;
  if (sig.aborted) return Promise.reject(new DOMException('aborted', 'AbortError'));
  return new Promise((res, rej) => {
    const stop = () => rej(new DOMException('aborted', 'AbortError'));
    sig.addEventListener('abort', stop, { once: true });
    p.then(res, rej).finally(() => sig.removeEventListener('abort', stop));
  });
}

// ── 중계 JSON 받기(METAR · TAF · ATIS · NOTAM · 기상 층 · 해상 · eAIP) ─────────────
// 한도 시간 · 부른 쪽 중단 · 같은 파일을 동시에 부르면 한 번만 받기를 여기서 한다. 다시 받는 간격은 부르는 쪽이
// 정한다(수집 주기와 화면마다 다르다). 돌려주는 값 { j, text, repo } — 못 받으면 던진다(형식이 틀리면 SyntaxError,
// 한도를 넘기면 AbortError). opt.ms — 한도(기본 6초) · opt.sig — 부른 쪽 중단 신호.
const _relayInflight = new Map();
function relayJson(branch, file, opt = {}) {
  const k = branch + '/' + file;
  let p = _relayInflight.get(k);
  if (!p) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), opt.ms || 6000);
    p = relayFetch(branch, file, { signal: ctl.signal, cache: 'no-cache' })
      .then(async r => { const text = await r.text(); return { j: JSON.parse(text), text, repo: r.relayRepo }; })
      .finally(() => { clearTimeout(tm); _relayInflight.delete(k); });
    _relayInflight.set(k, p);
  }
  return sigWrap(p, opt.sig);
}

// ── Open-Meteo 받기(바람 층 · 공항 바람 · 경로 예보 · 표류 · 바깥 기온) ───────────────
// 여러 지점은 latitude=a,b&longitude=x,y 로 묶어 한 번에 부른다(지점 차례대로 배열이 온다 — omLatLon).
// 같은 주소는 opt.ttl(기본 OM_TTL_MS) 동안 다시 받지 않고, 동시에 부르면 한 번만 받는다. 실패는 기억하지 않는다.
// opt.ttl 0 — 기억하지 않는다(부르는 쪽이 다시 받는 때를 스스로 정할 때). opt.ms — 기다리는 한도(기본 10초).
const OM_TTL_MS = 10 * 60e3, OM_KEEP = 30;
const _omCache = new Map();
function omGet(url, opt = {}) {
  const ttl = opt.ttl == null ? OM_TTL_MS : opt.ttl;
  const c = _omCache.get(url);
  if (c && Date.now() - c.at < ttl) return c.p;
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), opt.ms || 10000);
  const p = fetch(url, { signal: ac.signal })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .finally(() => clearTimeout(to));
  if (ttl > 0) {
    _omCache.delete(url); _omCache.set(url, { at: Date.now(), p });
    while (_omCache.size > OM_KEEP) _omCache.delete(_omCache.keys().next().value);
    p.catch(() => { const k = _omCache.get(url); if (k && k.p === p) _omCache.delete(url); });
  }
  return p;
}
// [{lat, lon}, …] → 'latitude=…&longitude=…'(소수 셋째 자리 — 약 100m)
function omLatLon(pts) {
  const f = n => (+n).toFixed(3);
  return 'latitude=' + pts.map(p => f(p.lat)).join(',') + '&longitude=' + pts.map(p => f(p.lon)).join(',');
}

// ── 큰 라이브러리는 처음 쓸 때 불러온다 ───────────────────────────────
// 3D 지도(maplibre 870KB) · PDF 차트(pdf.js 320KB) · ZIP 폴백(JSZip) · QR 읽기(jsQR) · QR 만들기(qrcode 56KB) ·
// 바람 흐름(leaflet-velocity)은
// 그 화면을 열 때만 쓴다. 앱을 켤 때마다 읽고 해석하지 않도록 필요할 때 붙인다.
// 파일은 오프라인 캐시(sw.js CORE)에 미리 있으므로 비행 중에도 읽힌다.
const VENDOR_LIBS = {
  maplibre: { js: 'vendor/maplibre-gl.js', css: 'vendor/maplibre-gl.css', ok: () => typeof maplibregl !== 'undefined' },
  pdf: { js: 'vendor/pdf.min.js', ok: () => typeof pdfjsLib !== 'undefined',
         init: () => { pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js'; } },   // 앱 안의 사본 — 오프라인에서도
  jszip: { js: 'vendor/jszip.min.js', ok: () => typeof JSZip !== 'undefined' },
  jsqr: { js: 'vendor/jsQR.js', ok: () => typeof jsQR === 'function' },
  qrcode: { js: 'vendor/qrcode.js', ok: () => typeof qrcode === 'function' },
  velocity: { js: 'vendor/leaflet-velocity.min.js', css: 'vendor/leaflet-velocity.min.css', ok: () => !!(window.L && L.velocityLayer) },
};
const _vendorP = {};
function appVendor(name) {
  const v = VENDOR_LIBS[name];
  if (v.ok()) return Promise.resolve();
  if (_vendorP[name]) return _vendorP[name];
  return (_vendorP[name] = new Promise((res, rej) => {
    // 꾸미기 파일은 예전 자리(앱 css/ 앞)에 — 앱 규칙이 라이브러리 규칙을 덮는 차례를 지킨다
    if (v.css && !document.querySelector(`link[href="${v.css}"]`)) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = v.css;
      document.head.insertBefore(l, document.querySelector('link[href^="css/"]'));
    }
    const s = document.createElement('script'); s.src = v.js;
    const fail = () => { delete _vendorP[name]; s.remove(); rej(new Error(name + ' 라이브러리를 불러오지 못했습니다')); };
    s.onload = () => { if (!v.ok()) return fail(); if (v.init) v.init(); res(); };
    s.onerror = fail;
    document.head.appendChild(s);
  }));
}

// ── 화면 글 속 호출(data-onclick · data-onchange) ─────────────────────
// 보안 정책(index.html 의 Content-Security-Policy)은 HTML 에 적힌 onclick 속성 같은 인라인 스크립트를
// 막는다 — 바깥에서 들어온 글(NOTAM · ATIS 등)에 스크립트가 섞여도 돌지 않게. 그래서 화면 글에는
// onclick 대신 data-onclick="함수(인자…)" 를 적고, 여기서 그 글을 '읽어서' 부른다(eval 을 쓰지 않는다).
//   · 알아듣는 모양: 이름(인자, …) 을 ; 로 이은 것. 인자는 '글' · 숫자 · true/false/null · this ·
//     this.files[0] · this.checked · this.value · event. 그 밖에 event.stopPropagation() · this.value=''.
//   · 부르는 함수: APP_ACT · CDU_ACT 에 등록한 것, 아니면 아래 INLINE_FNS 에 적은 전역 함수(브라우저 내장 함수는 안 부른다).
//   · window 의 캡처 단계에서 먼저 돈다 — 원래 인라인 처리기처럼 event.stopPropagation() 이 부모 쪽
//     처리(data-act 위임 등)를 막을 수 있게.
const _ihCache = new Map();
function _ihParseArgs(src) {
  const out = []; let i = 0;
  const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
  ws();
  if (i >= src.length) return out;
  for (;;) {
    ws();
    const c = src[i];
    if (c === "'" || c === '"') {
      let s = ''; i++;
      while (i < src.length && src[i] !== c) { if (src[i] === '\\' && i + 1 < src.length) i++; s += src[i++]; }
      if (src[i] !== c) throw new Error('따옴표가 닫히지 않았습니다');
      i++; out.push({ v: s });
    } else {
      const m = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|true|false|null|undefined|this\.files\[0\]|this\.checked|this\.value|this|event)/.exec(src.slice(i));
      if (!m) throw new Error('알 수 없는 인자: ' + src.slice(i, i + 20));
      i += m[0].length;
      const t = m[0];
      out.push(t === 'true' ? { v: true } : t === 'false' ? { v: false } : t === 'null' ? { v: null } : t === 'undefined' ? { v: undefined }
        : /^[-\d.]/.test(t) ? { v: Number(t) } : { ref: t });
    }
    ws();
    if (i >= src.length) return out;
    if (src[i] !== ',') throw new Error('쉼표가 필요합니다: ' + src.slice(i, i + 20));
    i++;
  }
}
function _ihParse(code) {
  if (_ihCache.has(code)) return _ihCache.get(code);
  const stmts = []; let cur = '', q = '';
  for (let i = 0; i < code.length; i++) {      // 따옴표 밖의 ; 로 나눈다
    const ch = code[i];
    if (q) { cur += ch; if (ch === '\\' && i + 1 < code.length) cur += code[++i]; else if (ch === q) q = ''; }
    else if (ch === "'" || ch === '"') { q = ch; cur += ch; }
    else if (ch === ';') { stmts.push(cur); cur = ''; }
    else cur += ch;
  }
  stmts.push(cur);
  const prog = stmts.map(s => s.trim()).filter(Boolean).map(s => {
    if (/^event\.stopPropagation\(\s*\)$/.test(s)) return { stop: true };
    if (/^this\.value\s*=\s*(''|"")$/.test(s)) return { clear: true };
    const m = /^([A-Za-z_$][\w$]*)\s*\(([\s\S]*)\)$/.exec(s);
    if (!m) throw new Error('알 수 없는 문장: ' + s);
    return { fn: m[1], args: _ihParseArgs(m[2]) };
  });
  _ihCache.set(code, prog);
  return prog;
}
// 화면 글 속 호출로 부를 수 있는 전역 함수 — APP_ACT · CDU_ACT 에 등록하지 않은 것만 적는다.
// 바깥 자료(링크 · QR · 파일 · NOTAM 등)가 화면 글에 data-onclick 을 끼워 넣어도 아무 전역 함수나
// 부르지 못하게, 앱이 실제로 쓰는 이름만 받는다. 새 data-onclick/data-onchange 를 만들면
// 그 함수를 appRegister 로 등록하거나 여기에 더한다(tests/cases/fixsec.mjs 가 빠진 이름을 찾는다).
const INLINE_FNS = new Set([
  // index.html
  'ppAddWaypoint', 'chAddWaypoint', 'openGeoSearch', 'togglePpMenu', 'loadNotamFile', 'handleZipFile',
  // 06-nav(참조점 · 숫자판 · IFR 절차)
  'fpGo', 'fpType', 'fpConfirmCoord', 'fpSetIfrPhase', 'fpHoldOpen', 'fpRefPick', 'fpRefChoose', 'fpRefSetCat', 'fpRefType',
  'loadSids', 'loadStars', 'loadApproaches', 'loadAirwayFixes', 'onSidSelect', 'sidNewDelFix',
  // CDU 화면 아래 '뒤로'(cduFooter 의 글)
  'switchMode', 'utilOpen',
  // 지도 설명창 단추(10-tools · 05-gps · 08-ifrdb · 10-mapinfo · 12-layers · 13-hazard · 13-trackpoint)
  'mapDirectToPoint', 'fixCopyCoord', 'fixAddToPlan', 'mapTuneNav', 'mapAptWx', 'mapAptAtis', 'divertTo',
  '_mapOpenAirfield', '_mapOpenWpt', '_mapSaveWptPt', 'tpMapHide', 'tpMapAddFpl', 'tpMapDirect',
  // 층 패널 · 공역 · 항로
  'toggleFixLayer', 'toggleAwyCat', '_awySetAll', '_aspcToggleGrp', '_aspcGroupSet', '_aspcTmaSet', 'toggleAspcItem',
  'ndbToggle', 'rwyToggle', 'heliToggle', 'vfrToggle', 'ringsToggle', 'adsbToggle', 'droneToggle', 'elcLayerToggle',
  'radarToggle', 'lightningToggle', 'sigmetToggle', 'lmToggle', 'routeHazToggle', 'aisToggle',
  // NOTAM
  '_notamShowFlat', 'loadNotamRelay', 'openNotamFile', 'toggleNotamLayer', 'closeNotamPanel',
  // 차트
  'triggerZipImport', 'triggerFolderImport', 'toggleExpand', 'deleteAirportCharts', 'deleteSavedChart', 'openChart', 'uiOpenExternal',
]);
let _ihWarned = null;
// 이름 → 함수(등록 · 허용 목록에 없거나 브라우저 내장이면 null)
function inlineResolve(name) {
  const reg = [typeof APP_ACT === 'object' ? APP_ACT : null, typeof CDU_ACT === 'object' ? CDU_ACT : null];
  for (const r of reg) if (r && Object.prototype.hasOwnProperty.call(r, name) && typeof r[name] === 'function') return r[name];
  if (!INLINE_FNS.has(name)) {
    if (!_ihWarned) _ihWarned = new Set();
    if (!_ihWarned.has(name)) { _ihWarned.add(name); console.warn('[inline] 허용 목록에 없는 함수:', name); }
    return null;
  }
  const f = window[name];
  if (typeof f !== 'function') return null;
  try { if (/\{\s*\[native code\]\s*\}\s*$/.test(Function.prototype.toString.call(f))) return null; } catch (e) { return null; }
  return f;
}
// 글에 적힌 호출을 차례로 부른다. event.stopPropagation() 을 만나면 true 를 돌려준다.
function inlineRun(code, el, ev) {
  let stop = false;
  for (const st of _ihParse(code)) {
    if (st.stop) { stop = true; continue; }
    if (st.clear) { try { el.value = ''; } catch (e) { /* 파일 칸 등 */ } continue; }
    const fn = inlineResolve(st.fn);
    if (!fn) { console.warn('[inline] 부를 수 없는 함수:', st.fn); continue; }
    const args = st.args.map(a => !a.ref ? a.v : a.ref === 'this' ? el : a.ref === 'event' ? ev
      : a.ref === 'this.files[0]' ? (el.files && el.files[0]) : a.ref === 'this.checked' ? el.checked : el.value);
    fn(...args);
  }
  return stop;
}
(function inlineDelegation() {
  const on = (type, attr) => window.addEventListener(type, ev => {
    // 원래 인라인 처리기처럼 안쪽 → 바깥쪽 차례로, 디스패치가 시작될 때의 경로를 따른다
    const path = [];
    for (let n = ev.target; n && n.nodeType === 1; n = n.parentElement) if (n.hasAttribute(attr)) path.push(n);
    for (const el of path) {
      let stop = false;
      try { stop = inlineRun(el.getAttribute(attr), el, ev); }
      catch (e) { console.warn('[inline]', e && e.message, el.getAttribute(attr)); if (typeof _swallow === 'function') _swallow(e); }
      if (stop) { ev.stopPropagation(); break; }
    }
  }, true);
  on('click', 'data-onclick');
  on('change', 'data-onchange');
})();
