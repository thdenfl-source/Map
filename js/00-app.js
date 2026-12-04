// ══════════════════════════════════════════════════════════════════
//  00-app — 앱 버전 · 자료 중계 주소(다른 어떤 앱 코드보다 먼저 읽힌다)
// ══════════════════════════════════════════════════════════════════

// ── 앱 버전 ──────────────────────────────────────────────────────────
// 스토어 버전(사람이 읽는 번호). 출시할 때마다 올린다.
//   · 안드로이드 versionName 이 이 값을 따른다(.github/workflows/android-release.yml).
//   · versionCode 는 sw.js 의 캐시 번호(개발판 navaid-app-vNNN)를 쓴다 — 앱 파일을 바꿀 때마다
//     이미 올리는 번호라 늘 커진다.
const APP_VERSION = '1.0.0';

// 지금 쓰는 앱 캐시 번호(예: 'v505'). 서비스 워커가 없으면 ''.
// 이름을 글자 순으로 늘어놓으면 v999 가 v1000 보다 뒤에 오므로 숫자로 견준다.
async function appCacheVer() {
  try {
    if (!window.caches || !caches.keys) return '';
    const ns = (await caches.keys()).map(k => /^navaid-app-v(\d+)$/.exec(k)).filter(Boolean).map(m => +m[1]);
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
// 개발판(Map)은 이 저장소(Map)의 가지를 먼저 보고, 없거나 안 받아지면 배포판(sky-compass)의 것을 본다 —
// 한쪽 수집 작업이 잠시 멈췄을 때도 자료가 끊기지 않게.
const DATA_RELAY_REPOS = ['thdenfl-source/Map', 'thdenfl-source/sky-compass'];
const _relayGood = {};   // 가지 → 마지막으로 받아진 저장소 번호(다음엔 그것부터)

function relayUrls(branch, file) {
  return DATA_RELAY_REPOS.map(r => `https://raw.githubusercontent.com/${r}/${branch}/${file}`);
}
// 차례로 받아 보고 처음으로 성공(2xx)한 응답을 돌려준다. 모두 실패면 마지막 오류를 던진다.
// 중단 신호(AbortSignal)로 멈추면 다음 저장소로 넘어가지 않고 곧바로 던진다.
async function relayFetch(branch, file, init, query) {
  const urls = relayUrls(branch, file);
  const first = _relayGood[branch] || 0;
  const order = [first, ...urls.map((_, i) => i).filter(i => i !== first)];
  let err = null;
  for (const i of order) {
    try {
      const r = await fetch(urls[i] + (query || ''), init);
      if (r.ok) { _relayGood[branch] = i; return r; }
      err = new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      if (init && init.signal && init.signal.aborted) throw e;
      err = e;
    }
  }
  throw err || new Error('relay');
}

// ── 화면 글 속 호출(data-onclick · data-onchange) ─────────────────────
// 보안 정책(index.html 의 Content-Security-Policy)은 HTML 에 적힌 onclick 속성 같은 인라인 스크립트를
// 막는다 — 바깥에서 들어온 글(NOTAM · ATIS 등)에 스크립트가 섞여도 돌지 않게. 그래서 화면 글에는
// onclick 대신 data-onclick="함수(인자…)" 를 적고, 여기서 그 글을 '읽어서' 부른다(eval 을 쓰지 않는다).
//   · 알아듣는 모양: 이름(인자, …) 을 ; 로 이은 것. 인자는 '글' · 숫자 · true/false/null · this ·
//     this.files[0] · this.checked · this.value · event. 그 밖에 event.stopPropagation() · this.value=''.
//   · 부르는 함수: APP_ACT · CDU_ACT 에 등록한 것, 아니면 앱이 만든 전역 함수(브라우저 내장 함수는 안 부른다).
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
// 이름 → 함수(없거나 브라우저 내장이면 null)
function inlineResolve(name) {
  const reg = [typeof APP_ACT === 'object' ? APP_ACT : null, typeof CDU_ACT === 'object' ? CDU_ACT : null];
  for (const r of reg) if (r && typeof r[name] === 'function') return r[name];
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
