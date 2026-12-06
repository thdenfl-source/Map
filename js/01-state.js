// ─────────────────────────────────────────────────────────────
// 01-state.js — 앱 상태·공항/기본 DB·스톱워치
// index.html 에서 분리한 조각. 클래식 스크립트라 전역 스코프를 공유하므로
// 로드 순서가 곧 실행 순서다. 순서를 바꾸면 동작이 달라진다.
// ─────────────────────────────────────────────────────────────


// ── 무시되는 예외 집계 ───────────────────────────────────────────
// 종전에는 곳곳에서 `catch(e) {}` 로 예외를 통째로 삼켰다. 그 탓에 clBack 처럼
// 버튼이 조용히 죽어도 흔적이 남지 않아, 사용자가 화면을 보고 신고해야만 알 수 있었다.
// 이제 모든 무시 예외는 여기를 지난다. 평소 동작은 종전과 같고(아무것도 안 함),
// 디버그 모드에서만 콘솔에 남긴다. 최근 200건은 항상 메모리에 보관한다.
//   디버그 켜기: URL 에 ?debug=1 · localhost · localStorage.setItem('debug','1')
//   확인:        _swallowed()          최근 무시 예외 목록
//                _swallowSummary()     메시지별 발생 횟수(반복되는 것이 진짜 문제)
const _SWALLOW_LOG = [];
let _DEBUG = false;
// 묶음(js/app.bundle.js)의 줄 → 원본 '파일:줄' — scripts/bundle.mjs 가 묶음 맨 위에 둔 APP_BUNDLE_MAP 으로.
// 묶지 않고 띄웠으면(파일마다 <script>) 그대로 둔다.
function appSrcAt(s) {
  s = String(s || '');
  if (typeof APP_BUNDLE_MAP === 'undefined' || !Array.isArray(APP_BUNDLE_MAP) || !/app\.bundle\.js:\d/.test(s)) return s;
  return s.replace(/(?:[^\s()'"]*\/)?app\.bundle\.js:(\d+)/g, (m, n) => {
    n = +n; let hit = null;
    for (const r of APP_BUNDLE_MAP) { if (r[0] <= n) hit = r; else break; }
    return hit ? `${hit[1]}:${n - hit[0] + 1}` : m;
  });
}
function _swallow(e) {
  try {
    const at = appSrcAt((((e && e.stack) || '').split('\n')[1] || '').trim());
    _SWALLOW_LOG.push({ t: Date.now(), msg: (e && e.message) || String(e), at });
    if (_SWALLOW_LOG.length > 200) _SWALLOW_LOG.shift();
    if (_DEBUG) console.debug('[무시된 예외]', (e && e.message) || e, at);
  } catch (_) { /* 집계 자체가 실패해도 앱 동작에는 영향을 주지 않는다 */ }
}
function _swallowed() { return _SWALLOW_LOG.slice(); }
// 앱이 화면 뒤에 있는가(다른 앱·홈 화면·꺼진 화면). 보이지 않는 동안은 그리기·
// 날씨 받기처럼 화면을 위한 일은 쉬어 전지를 아낀다. 항적 기록·추측항법·공역
// 경보·세션 저장처럼 비행을 지키는 일은 쉬지 않는다.
function appHidden() { try { return document.visibilityState === 'hidden'; } catch (e) { return false; } }
// 아무도 잡지 않은 오류도 같은 기록에 남긴다(진단 화면에서 본다).
// 기록만 하고 브라우저의 기본 동작(콘솔 출력)은 막지 않는다.
try {
  window.addEventListener('error', (ev) => {
    if (!ev || !ev.message) return;       // 그림·스크립트 못 받음(자원 오류)은 뺀다
    const where = ev.filename ? appSrcAt(`${String(ev.filename).split('/').pop()}:${ev.lineno || 0}`) : '';
    _SWALLOW_LOG.push({ t: Date.now(), msg: String(ev.message).replace(/^Uncaught\s+/, '').replace(/^Error:\s*/, ''), at: where, kind: 'uncaught' });
    if (_SWALLOW_LOG.length > 200) _SWALLOW_LOG.shift();
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const r = ev && ev.reason;
    const at = appSrcAt((((r && r.stack) || '').split('\n')[1] || '').trim());
    _SWALLOW_LOG.push({ t: Date.now(), msg: (r && r.message) || String(r), at, kind: 'promise' });
    if (_SWALLOW_LOG.length > 200) _SWALLOW_LOG.shift();
  });
} catch (_) { /* 오래된 브라우저 */ }
// ── 자료 받기 · 저장 오류 모으기 ─────────────────────────────────────
// _swallow 는 기록만 하고 넘어간다. 자료를 받거나(relayFetch · 자료 형식) 저장하다(저장 칸 꽉 참) 생긴 문제는
// 현장에서 알아야 해서 '어디(area)'를 붙여 모으고, 기기에도 최근 APP_ERR_MAX 가지를 남긴다(다시 켜도 진단 화면에서 본다).
// 연결이 없거나 끊긴 것(비행 중 흔한 일)은 net 으로 표시만 하고 오류 보고(28-check, 켰을 때만)로 보내지 않는다.
// 한 오류는 한 번만 센다(relayFetch 가 센 것을 부른 쪽이 다시 넘겨도).
const APP_ERR_KEY = 'appErrLog', APP_ERR_MAX = 30;
let _appErrBusy = false;
function _appErrNet(e) {
  const m = String((e && e.message) || e || '');
  return !!(e && (e.name === 'AbortError' || e.name === 'TimeoutError')) ||
    /Failed to fetch|NetworkError|Load failed|network|^HTTP \d+|시간 초과|응답이 없/i.test(m) ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);
}
function appErrLog() {
  try { const a = JSON.parse(localStorage.getItem(APP_ERR_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function appErr(area, e) {
  try {
    if (_appErrBusy || (e && typeof e === 'object' && e._appErr)) return;
    _appErrBusy = true;
    try { if (e && typeof e === 'object') e._appErr = 1; } catch (_) { /* 얼린 객체 */ }
    const msg = String((e && e.message) || e || '?').slice(0, 300), at = appSrcAt((((e && e.stack) || '').split('\n')[1] || '').trim()).slice(0, 200);
    const net = _appErrNet(e), now = Date.now();
    area = String(area || '?');
    _SWALLOW_LOG.push({ t: now, msg, at, kind: net ? 'net' : 'data', area });
    if (_SWALLOW_LOG.length > 200) _SWALLOW_LOG.shift();
    if (_DEBUG) console.debug('[자료 오류]', area, msg);
    // 기기에 — 같은 곳 · 같은 문장은 횟수만 올린다. 연결이 끊긴 동안은 메모리 기록만(되풀이되므로)
    if (!(net && typeof navigator !== 'undefined' && navigator.onLine === false)) {
      const log = appErrLog(), k = log.find(r => r.area === area && r.msg === msg);
      if (k) { k.n = (k.n || 1) + 1; k.t = now; k.net = net; } else log.push({ t: now, t0: now, area, msg, net, n: 1 });
      log.sort((a, b) => a.t - b.t);
      while (log.length > APP_ERR_MAX) log.shift();
      try { localStorage.setItem(APP_ERR_KEY, JSON.stringify(log)); } catch (_) { /* 저장 칸이 꽉 찼으면 메모리 기록만 */ }
    }
    if (!net && typeof errReport === 'function') errReport('data', `[${area}] ${msg}`, at);   // 28-check
  } catch (_) { /* 모으기가 실패해도 앱은 그대로 */ }
  finally { try { _appErrBusy = false; } catch (_) { /* 아직 01-state 전 */ } }
}
function appErrClear() { try { localStorage.removeItem(APP_ERR_KEY); } catch (e) { _swallow(e); } }
function _swallowSummary() {
  const c = {};
  _SWALLOW_LOG.forEach(r => { c[r.msg] = (c[r.msg] || 0) + 1; });
  return Object.entries(c).sort((a, b) => b[1] - a[1]);
}
try {
  _DEBUG = /[?&]debug=1/.test(location.search)
        || location.hostname === 'localhost' || location.hostname === '127.0.0.1'
        || localStorage.getItem('debug') === '1';
} catch (e) { _swallow(e); }
// ══════════════════════════════════════════════════════
// DATABASE
// ══════════════════════════════════════════════════════
// 공항 목록은 AIRPORTS_KR 단일 소스에서 파생한다(정의는 AIRPORTS_KR 직후).

// ══════════════════════════════════════════════════════
// STATE
// ══════════════════════════════════════════════════════
const S = {
  lat: 37.3895, lon: 126.6550,
  hdg: 360,
  spd: 80,    // knots  (GPS 대지속도)
  alt: 500,   // feet   (GPS 고도)
  pit: 0,     // pitch  — AHRS(기기 자이로)가 켜져 있을 때만 0 이 아니다
  bnk: 0,     // bank   — 〃
  crs: 360,
  brg: 0,     // BRG1: bearing to active (TO) WP
  xtk: 0,
  dtw: 0,     // dist to active WP
  wps: [], awp: -1, fwp: -1,
  // Direct To 로 잡은 구간인가 — 참이면 코스를 '현재 위치 → 활성 WP' 로
  // 매 프레임 다시 잡는다. 구간(leg)을 따라가거나 코스를 손으로 정하면 꺼진다.
  dtoLive: false,
  // running — '날고 있다' 표지. 앱은 GPS(gpsMode)로 판단하고, 자동 검사가 GPS 없이
  // 비행 중 화면을 볼 때만 켠다(시뮬레이터는 걷어 냈다).
  running: false, lastT: null, trail: [],
  vs: 0,   // vertical speed ft/min
};

let _simLoopRunning = false;  // guard against double-starting the rAF loop

// BRG needle visibility
let brg1Visible = true;
let brg2Visible = true;

// ── SUSP (시퀀싱 보류) ────────────────────────────────────────────
// 켜져 있으면 활성 웨이포인트를 지나도 다음으로 넘어가지 않고, 그 구간의
// 코스를 계속 따라간다. 마지막 지점이어도 NAV 가 풀리지 않는다.
// 실제 FMS 의 SUSP 와 같은 뜻이다 — 홀딩·미스드어프로치에서 걸어 두고, 조종사가
// 눌러서 풀면 다음 절차로 넘어간다.
let suspOn = false;
function navSuspended() { return suspOn; }
function updateSuspBtn() {
  const b = document.getElementById('susp-btn');
  if (!b) return;
  b.classList.toggle('on', suspOn);
  // 글자는 늘 'SUSP' — 켜졌는지는 색으로 보인다(녹색).
  if (b.innerHTML !== 'SUSP') b.innerHTML = 'SUSP';
}
function toggleSusp() {
  suspOn = !suspOn;
  // 풀고 나면 다음 지점으로 넘긴다.
  // 시퀀싱은 '지점에 다가갈 때' 일어나므로, 지나친 자리에서는 저절로 넘어가지
  // 않는다 — 그대로 두면 옛 코스를 따라 하염없이 멀어진다.
  // 아직 지점 앞이면 그대로 두고, 지나쳤을 때만 넘긴다.
  if (!suspOn && S.awp >= 0 && S.awp + 1 < S.wps.length) {
    const wp = S.wps[S.awp];
    if (Math.abs(normAS(bearing(S.lat, S.lon, wp.lat, wp.lon) - S.hdg)) > 90) {
      try { selectWP(S.awp + 1); } catch(e) { _swallow(e); }
    }
  }
  updateSuspBtn();
  try { updateNav(); } catch(e) { _swallow(e); }
}

function toggleBrg1() {
  brg1Visible = !brg1Visible;
  const btn = document.getElementById('brg1-tog');
  btn.classList.toggle('brg1-on', brg1Visible);
}
function toggleBrg2() {
  brg2Visible = !brg2Visible;
  const btn = document.getElementById('brg2-tog');
  btn.classList.toggle('brg2-on', brg2Visible);
}

// ── OBS (Omni Bearing Selector) ──
let obsOn = false;
let vorObsCrs = 360; // VOR/LOC 전용 OBS 코스 — S.crs(FMS) 와 완전 분리

// ── 지상속도 ─────────────────────────────────────────────────────
// 위치 · 속도 · 방향이 모두 GPS 측정값(대지 기준)이라 S.spd 가 곧 지상속도다.
// 부르는 쪽(VNAV · 홀딩 · 선회 반경)이 많아 이름은 그대로 둔다.
function groundSpdKt() { return S.spd; }

// 현재 navSrc 에 맞는 활성 코스 반환
function activeCrs() {
  return (navSrc !== 'FMS') ? vorObsCrs : S.crs;
}

// CRS 버튼 활성/비활성: VOR/LOC 는 항상 활성, FMS 는 OBS ON 일 때만
function updateCrsButtons() {
  const enabled = obsOn || navSrc !== 'FMS';
  // disabled 로 막으면 눌러도 아무 일이 없어 '왜 안 되지' 가 된다 — 흐리게만 두고,
  // 누르면 이유를 알려 준다(07-sim.js 의 CRS 버튼 손잡이)
  ['crs-dn', 'crs-up'].forEach(id => {
    const el = document.getElementById(id);
    el.disabled = false;
    el.classList.toggle('dis', !enabled);
    el.setAttribute('aria-disabled', enabled ? 'false' : 'true');
    el.style.opacity = enabled ? '1' : '0.3';
  });
}

function toggleObs() {
  obsOn = !obsOn;
  document.getElementById('obs-btn').classList.toggle('on', obsOn);
  updateCrsButtons();
}



// ── 홀딩 패턴 (표준: 우선회, 1분 레그) ───────────────────────────────
// 비행계획 웨이포인트에 홀딩(wp.hold)을 정의하면 지도에 레이스트랙과 진입 방식을 그린다.
// (예전의 홀딩 자동비행 — 패턴을 따라 선회하던 AFCS — 는 시뮬레이터와 함께 걷어 냈다)
// 홀딩 인바운드 코스 기본값(자북, 표시/입력용) — 직전 웨이포인트에서의 레그 코스
function holdDefaultCrsMag(i) {
  if (i > 0 && i < S.wps.length) {
    const p = S.wps[i - 1], w = S.wps[i];
    return Math.round(toMag(normA(bearing(w.lat, w.lon, p.lat, p.lon) + 180)));
  }
  if (i >= 0 && i < S.wps.length) {
    return Math.round(toMag(bearing(S.lat, S.lon, S.wps[i].lat, S.wps[i].lon)));
  }
  return 360;
}

// 홀딩 진입 방식 판정
//
// 기준은 기수가 아니라 **픽스에서 본 항공기 방위(어느 방향에서 들어오는가)** 다.
// 인바운드 코스 C 대비 그 방위의 상대각 q — 좌선회는 q = 방위 − C,
// 우선회는 거울상이라 q = C − 방위:
//   q   0 ~  70° : 눈물방울(TEARDROP,  70° 섹터)
//   q  70 ~ 250° : 직진(DIRECT,      180° 섹터)
//   q 250 ~ 360° : 평행(PARALLEL,    110° 섹터)
// 인바운드 091°·좌선회면 픽스 기준 091~161° 에서 들어오면 눈물방울,
// 161~341° 는 직진, 341~091° 는 평행이 된다.
//
// 호출부는 기수를 넘긴다(픽스 통과 시점의 S.hdg). 픽스로 곧장 들어오는
// 상황이므로 방위는 기수의 반대편이다 — 여기서 뒤집어 쓴다.
//
// 각도는 전부 자북(°M)으로 맞춰 비교한다. 화면에 보이는 숫자가 자북이므로
// 판정도 같은 기준이어야 한다 — 경계에 여유를 두거나 기준이 어긋나면
// "인바운드 091°, 방위 090° 인데 눈물방울" 같은 그림·판정 불일치가 생긴다.
// (편차는 회전이라 값 자체는 같지만, 기준을 하나로 못박아 둔다)
function _holdEntryType(hdg, crs, right) {
  const H = (hdg === undefined || hdg === null) ? S.hdg : hdg;
  const C = crs, rgt = right !== false;
  const brgM = toMag(normA(H + 180));               // 픽스에서 본 항공기 방위(자북)
  const crsM = toMag(C);                            // 인바운드 코스(자북)
  const q = normA(rgt ? crsM - brgM : brgM - crsM);
  if (q < 70)  return 'TEARDROP';
  if (q < 250) return 'DIRECT';
  return 'PARALLEL';
}

// 홀딩 패턴 궤적(지도 표시용) — 픽스 기준 레이스트랙.
function holdPatternLatLngs(fix, cfg) {
  const F0 = fix;
  if (!F0 || !cfg) return [];
  const dir   = cfg.dir !== 'L';
  const crsT  = cfg.crs;
  const lType = cfg.legType === 'DIST' ? 'DIST' : 'TIME';
  const lVal  = cfg.legVal || (lType === 'DIST' ? 5 : 60);
  const R = navTurnRadiusNM();
  const legNM = (lType === 'DIST')
    ? Math.max(0.5, lVal)
    : Math.max(20, S.spd) / 3600 * lVal;
  const sgn = dir ? 1 : -1;
  const crsL = crsT;
  const out = normA(crsL + 180);
  const pts = [];
  const F = [F0.lat, F0.lon];
  // 픽스에서 홀딩측으로 2R 떨어진 아웃바운드 레그 시작/끝
  const A = destPoint(F[0], F[1], normA(crsL + sgn * 90), 2 * R);
  const B = destPoint(A[0], A[1], out, legNM);
  // 픽스 → 반원 → 아웃바운드 레그 → 반원 → 인바운드 레그
  const arc = (cen, from) => {
    for (let i = 0; i <= 16; i++) {
      pts.push(destPoint(cen[0], cen[1], normA(from + sgn * 180 * i / 16), R));
    }
  };
  const cen1 = destPoint(F[0], F[1], normA(crsL + sgn * 90), R);
  const cen2 = destPoint(B[0], B[1], normA(crsL - sgn * 90), R);
  pts.push(F);
  arc(cen1, normA(crsL - sgn * 90));   // F → A
  pts.push(B);
  arc(cen2, normA(crsL + sgn * 90));   // B → C
  pts.push(F);
  return pts;
}
// 표준선회(3°/s) 반경(NM) — 45° 인터셉트 판단과 롤아웃 시작점에 쓴다
function navTurnRadiusNM() {
  const v = Math.max(20, S.spd);
  return v / (2 * Math.PI * 30);   // 360°/120s 기준 원주 = v/30 NM
}


// NAV source state
let navSrc  = 'FMS';   // 'FMS' | 'NAV1' | 'NAV2'
let navIcao = '';      // 현재 소스가 튜닝한 VOR ident
let navLat  = null, navLon = null;

// ── NAV1/NAV2 무선 ↔ VOR 연동 ──
// CDU Audio & Radios의 NAV 행에서 주파수 입력 또는 VOR 명칭 선택으로 튜닝
let navRadios = {
  NAV1: { freq: '115.50', id: 'SEL', lat: null, lon: null },   // 안양 VORTAC
  NAV2: { freq: '116.10', id: 'CJU', lat: null, lon: null }    // 제주 VORTAC
};
// 주파수 또는 ident 로 항행표지 찾기(freq 매칭 오차 허용).
// VOR 목록에서 먼저 찾고, 없으면 로컬라이저 목록에서 찾는다 — ILS 주파수를
// 넣었는데 국을 못 찾아 NAV 가 조용히 아무 일도 하지 않는 일이 없도록.
// LOC 는 방향을 가진 시설이라 접근 코스(crs)를 함께 돌려준다.
function _resolveVor(freq, id) {
  const vors = () => { try { return ENR_VORS || []; } catch(e) { return []; } };   // 로드 중 TDZ 대비
  const locs = () => { try { return (LOC_STATIONS) || []; }
                       catch(e) { return []; } };
  const asLoc = L => L && { id: L.id, name: `${L.name} RWY ${L.rwy} LOC`, freq: L.freq,
                            lat: L.lat, lon: L.lon, loc: true, crs: L.crs,
                            elev: L.dme && L.dme.elev };
  const sameF = (a, b) => a && b && Math.abs(parseFloat(a) - parseFloat(b)) < 0.001;
  // 식별부호를 먼저 본다 — 이름을 대고 부른 것이므로 주파수보다 앞선다.
  // 각 단계 안에서는 VOR 이 먼저다(같은 주파수대라도 VOR 을 밀어내지 않는다).
  if (id) {
    const v = vors().find(x => x.id === id && x.freq);
    if (v) return v;
    const L = asLoc(locs().find(x => x.id === id));
    if (L) return L;
  }
  if (freq) {
    const v = vors().find(x => sameF(x.freq, freq));
    if (v) return v;
    // 로컬라이저 주파수는 공항끼리 겹친다 — 108.70 하나만 해도 김포·대구 세 곳이
    // 쓴다. 출력이 약해 가까이서만 잡히는 시설이니, 여러 곳이 걸리면 지금 자리에서
    // 가장 가까운 국을 잡는다(목록 앞쪽을 무조건 잡으면 엉뚱한 공항이 걸린다).
    const cand = locs().filter(x => sameF(x.freq, freq));
    if (cand.length === 1) return asLoc(cand[0]);
    if (cand.length > 1) {
      let best = cand[0], bd = Infinity;
      cand.forEach(x => {
        const d = distance(S.lat, S.lon, x.lat, x.lon);
        if (d < bd) { bd = d; best = x; }
      });
      return asLoc(best);
    }
  }
  return null;
}
// CDU에서 NAV1/NAV2 튜닝 시 호출 — 무선 상태 갱신 + 현재 소스면 PFD 반영
function setNavRadio(navId, freq, id) {
  const r = navRadios[navId]; if (!r) return;
  if (freq != null) r.freq = freq;
  // id === null  : 호출측이 "이 주파수에 맞는 VOR 없음"을 명시 → 이전 ident를 반드시 버린다
  // id === undefined : 지정 안 함 → 기존 ident 유지
  if (id !== undefined) r.id = id || '';
  // 주파수를 새로 넣었는데 남아있는 ident가 그 주파수와 다르면 ident를 버린다.
  // (버리지 않으면 _resolveVor가 ident를 먼저 맞춰 이전 국으로 되돌아가고 입력 주파수까지 덮어쓴다)
  if (freq != null && r.id) {
    const byId = _resolveVor(null, r.id);
    if (!byId || Math.abs(parseFloat(byId.freq) - parseFloat(r.freq)) >= 0.001) r.id = '';
  }
  const v = _resolveVor(r.freq, r.id);
  if (v) { r.lat = v.lat; r.lon = v.lon; r.id = v.id; r.freq = v.freq; r.elev = v.elev || 0;
           r.loc = !!v.loc; r.crs = v.crs; }
  else   { r.lat = null; r.lon = null; r.elev = 0; r.loc = false; r.crs = undefined; }
  if (navSrc === navId) applyNavRadioToPfd();
}
// 현재 navSrc(NAV1/NAV2)의 튜닝 VOR를 PFD 항법 상태로 반영
function applyNavRadioToPfd() {
  const r = navRadios[navSrc];
  if (!r) { navLat = navLon = null; navIcao = ''; return; }
  if (r.lat === null) { const v = _resolveVor(r.freq, r.id); if (v) { r.lat = v.lat; r.lon = v.lon; r.id = v.id; r.elev = v.elev || 0; } }
  navLat = r.lat; navLon = r.lon; navIcao = r.id || '';
  // 로컬라이저는 코스가 시설에 붙어 있다 — 조종사가 OBS 로 돌려 정하는 것이
  // 아니라 접근 코스가 정해져 있다. 튜닝하거나 그 소스로 바꾸는 순간 맞춰 준다.
  // (그 뒤 CRS 손잡이로 미세조정하는 것은 그대로 살아 있다 — 이 함수는 튜닝·
  //  소스 전환 때만 불린다)
  if (r.loc && Number.isFinite(r.crs)) {
    vorObsCrs = toTrue(r.crs);
    try { updateNav(); } catch(e) { _swallow(e); }
  }
  // 튜닝한 국의 이름은 나침반 모서리 글자판이 이미 보여 준다 —
  // 따로 두던 라벨(nav-icao-lbl)은 같은 말을 두 번 하는 자리라 걷어냈다.
}
// BRG1(파란 방위 지시침)이 가리킬 항법시설.
//
// 방위 지시침은 CDI 소스와 따로 도는 계기다. 실제 RMI 도 그렇고, 이 앱도
// 우측 3줄에는 NAV1·NAV2 방위를 소스와 무관하게 늘 띄운다. 그런데 BRG1 은
// navLat/navLon — 즉 "지금 선택된 소스의 국" — 만 보고 있었다. NAV SOURCE 를
// FMS 로 두면 그 값이 비어서, BRG1 을 켜 뒀는데도 좌측 패널·나침반 니들·지도
// BRG1 선이 통째로 사라졌다. 소스를 FMS 로 바꿨다고 꺼질 이유가 없다.
//
// 규칙: 소스가 VOR(NAV1/NAV2)이면 그 국, FMS 면 튜닝돼 있는 NAV1(없으면 NAV2).
// 어느 무선을 가리키는지는 패널의 부제(NAV1/NAV2)에 그대로 나온다.
function brg1Station() {
  if (navSrc !== 'FMS' && navLat !== null && navLon !== null)
    return { lat: navLat, lon: navLon, id: navIcao, src: navSrc,
             elev: (navRadios[navSrc] || {}).elev || 0 };
  for (const k of ['NAV1', 'NAV2']) {
    const r = navRadios[k];
    if (r && r.lat !== null && r.lat !== undefined && r.lon !== null && r.lon !== undefined)
      return { lat: r.lat, lon: r.lon, id: r.id, src: k, elev: r.elev || 0 };
  }
  return null;
}

// ── ILS 글라이드 패스 ────────────────────────────────────────────────
// 튜닝한 로컬라이저에 GP(활공각 송신기)가 있으면, 그 활주로의 강하선을 따라
// 지금 있어야 할 고도를 낸다.
//
// 강하선은 'GP 안테나 자리에서 비행장 표고, 거기서부터 접근 방향으로 강하각
// 만큼 올라가는 면' 으로 본다. GP 안테나는 접지대 옆에 서 있으므로 이 기준이
// 실제 강하선과 거의 겹친다(문턱 통과 높이 50ft 안팎의 차이).
//
// 편차는 계기와 같이 '각도' 로 잰다. ILS 규격상 최대편위가 0.7° 이므로
// 한 점(dot)이 0.35° 다.
const GS_FULL_DEG = 0.7;        // 최대편위(°)
const GS_MAX_NM   = 25;         // 이보다 멀면 신호를 잡지 못한 것으로 본다
// 지금 튜닝된 국이 GP 를 가진 로컬라이저면 그 정보를 돌려준다.
function gsStation() {
  for (const k of ['NAV1', 'NAV2']) {
    if (navSrc !== k) continue;
    const r = navRadios[k];
    if (!r || !r.loc || !r.id) return null;
    try {
      const L = LOC_STATIONS.find(x => x.id === r.id);
      if (L && L.gp) return L;
    } catch(e) { _swallow(e); }
    return null;
  }
  return null;
}
// 그 비행장의 표고(ft) — 강하선의 밑동이다.
function _gsFieldElev(L) {
  try {
    const code = (L.apt || '').slice(2);
    const a = AIRFIELD_INFO.find(x => x.code === code);
    if (a && Number.isFinite(a.elev)) return a.elev;
  } catch(e) { _swallow(e); }
  return 0;
}
// 글라이드 패스 편차. 잡히지 않으면 null.
//   dev  : 각도 편차(°). + = 강하선 위(높다)
//   dots : 계기 점(dot). + = 위. 최대편위 2점
//   path : 지금 자리에서의 강하선 고도(ft)
//   d    : GP 안테나까지 거리(NM)
function gsDeviation() {
  const L = gsStation();
  if (!L) return null;
  const g = L.gp;
  const d = distance(S.lat, S.lon, g.lat, g.lon);
  if (!(d > 0.15) || d > GS_MAX_NM) return null;          // 너무 가깝거나 멀다
  // 접근하는 쪽에 있어야 한다 — 안테나 뒤쪽(활주로 너머)에서는 잡히지 않는다.
  const brgToAc = bearing(g.lat, g.lon, S.lat, S.lon);
  if (Math.abs(normAS(brgToAc - toTrue(normA(L.crs + 180)))) > 90) return null;
  const ang = Number.isFinite(g.angle) ? g.angle : 3;
  const dFt = d * FT_PER_NM;
  const path = _gsFieldElev(L) + dFt * Math.tan(ang * D2R);
  const dev  = Math.atan2(S.alt - path, dFt) / D2R;
  return { dev, dots: dev / (GS_FULL_DEG / 2), path, d, angle: ang, id: L.id };
}

// ── DME 경사거리(slant range) ────────────────────────────────────────
// DME 는 항공기와 지상국 안테나 사이의 '직선거리' 를 잰다. 지도상의 수평거리가
// 아니다. 그래서 6,000ft 로 송신소 상공을 지나가면 0 이 아니라 약 1.0NM 에서
// 멈춘다(6,000ft ÷ 6,076.1ft = 0.99NM). 이 차이가 흔히 말하는 DME 경사거리
// 오차이고, 고도가 높고 국이 가까울수록 커진다 — 상공에서 최대, 멀어지면 0 에
// 수렴한다. GPS/FMS 가 주는 거리는 수평거리라 이 오차가 없다.
//
// 지상국 표고는 AIP 에 실린 값이 있으면 쓰고(vor.elev, ft), 없으면 0 으로 둔다.
// 국 표고를 빼먹어도 오차는 그 표고만큼(수백 ft = 0.1NM 미만)이다.
const FT_PER_NM = 6076.115;
function dmeDist(lat, lon, stnElevFt) {
  const d = distance(S.lat, S.lon, lat, lon);
  const dh = (S.alt - (stnElevFt || 0)) / FT_PER_NM;
  return Math.sqrt(d * d + dh * dh);
}

// ── 외기온도(OAT) ────────────────────────────────────────────────────
// 값을 두 곳에서 받는다.
//   ① 공개 기상자료의 격자 기온 — 지금 이 자리의 기온. 09-session.js 의 _oatTick()
//      이 위치가 바뀌거나 10분이 지나면 받아 둔다. 격자 표고도 함께 온다.
//      기상청 창구를 먼저 두드리고, 막히면 다른 모델에서라도 받아 온다(src).
//   ② 가장 가까운 공항의 METAR — 실측이지만 최대 60NM 떨어진 자리의 값이다.
// 둘 다 없으면 null 이다. 종전에는 표준대기 15°C 가 기본값으로 앉아 있어,
// 아무 자료가 없을 때도 OAT 자리에 그럴듯한 숫자가 떴다 — 측정하지 않은 것을
// 측정한 것처럼 보이게 하는 자리다. 이제 그 경우는 '---' 로 비운다.
//
// 09-session.js 가 아니라 여기서 정의한다. 거기서 정의하면 첫 drawPFD 가 그보다
// 먼저 돌아 "_oatSurfaceC is not defined" 예외가 한 번 나고 OAT 가 빈 채로 그려졌다.
window._oatSurfaceC  = window._oatSurfaceC ?? 15;   // METAR 지면 온도(°C)
window._oatSurfaceAt = window._oatSurfaceAt ?? 0;   // 그 METAR 를 받은 시각(0=없음)
window._oatKma       = window._oatKma ?? null;      // { c, elevFt, lat, lon, at, src, name }

// 표준 감률 — 1000ft 오를 때마다 2°C 내려간다.
// (ISA 의 정확한 값은 6.5°C/km = 1.98°C/1000ft 인데, 조종석에서 쓰는 어림은
//  '1000ft 당 2도' 다. 만 피트에서 0.2°C 차이라 표시 자리수 아래로 묻힌다)
const OAT_LAPSE_C_PER_1000FT = 2;
// 이보다 오래된 값은 지금 날씨라고 볼 수 없다
const OAT_MAX_AGE_MS = 3 * 60 * 60 * 1000;

// 지금 고도의 외기온도 — { c, src } · 자료가 없으면 c 는 null
function oatNow() {
  const now = Date.now();
  const k = window._oatKma;
  if (k && now - k.at < OAT_MAX_AGE_MS) {
    // 격자 표고에서 잰 기온이므로 거기서부터 지금 고도까지만 감률을 먹인다
    return { c: k.c - OAT_LAPSE_C_PER_1000FT * (S.alt - k.elevFt) / 1000,
             src: k.src || 'KMA' };
  }
  if (window._oatSurfaceAt && now - window._oatSurfaceAt < OAT_MAX_AGE_MS) {
    return { c: _oatSurfaceC - OAT_LAPSE_C_PER_1000FT * S.alt / 1000, src: 'METAR' };
  }
  return { c: null, src: null };
}

// ── 유효 코스선(단일 소스) ────────────────────────────────────────────
// CDI 편차·지도 코스선·NAV 오토파일럿이 서로 다른 기준선을 쓰면
// "ON COURSE인데 지도에서는 어긋나 보이는" 현상이 생긴다. 아래 한 곳에서만 정의한다.
//   returns { from:[lat,lon], to:[lat,lon], crs } — from→to 대권이 코스선
function activeCourseLine() {
  if (navSrc !== 'FMS') {
    if (navLat === null || navLon === null) return null;
    // VOR/LOC: 국(局)을 지나는 OBS 코스선
    const from = destPoint(navLat, navLon, normA(vorObsCrs + 180), 100);
    return { from, to: [navLat, navLon], crs: vorObsCrs };
  }
  if (S.awp < 0 || S.awp >= S.wps.length) return null;
  const wp = S.wps[S.awp];
  // 지정 진입 코스(CDU 웨이포인트 카드) — 이 지점을 그 방위로 향해 들어간다.
  // OBS 와 같은 모양의 선이지만, 코스를 지점마다 따로 들고 있는 것이 다르다.
  if (!obsOn && Number.isFinite(wp.inCrs)) {
    const cT = toTrue(wp.inCrs);
    return { from: destPoint(wp.lat, wp.lon, normA(cT + 180), 100),
             to: [wp.lat, wp.lon], crs: cT };
  }
  // 이전 경유점이 있으면 그 구간(leg)이 코스선
  if (!obsOn && S.fwp >= 0 && S.fwp < S.wps.length) {
    const f = S.wps[S.fwp];
    // DME 아크 구간(Y 절차) — 이 구간의 코스는 직선이 아니라 기준국을 중심으로
    // 한 원호다. 조종사는 "기준국에서 10NM 을 유지하며 돈다". 종전에는 두 픽스를
    // 잇는 직선으로 날아 원호 안쪽을 가로질렀다(지도에는 원호가 그려져 있는데도).
    // 반지름은 양 끝점까지의 거리 평균 — 지도에 그리는 arcPoints 와 같은 기준이다.
    if (wp.arc && Number.isFinite(wp.arc.clat) && Number.isFinite(wp.arc.clon)) {
      const c = wp.arc;
      const r = (distance(c.clat, c.clon, f.lat, f.lon) +
                 distance(c.clat, c.clon, wp.lat, wp.lon)) / 2;
      if (r > 0.5) {
        return { from: [f.lat, f.lon], to: [wp.lat, wp.lon],
                 crs: bearing(f.lat, f.lon, wp.lat, wp.lon),
                 arc: { clat: c.clat, clon: c.clon, r, dir: c.dir === 'L' ? 'L' : 'R' } };
      }
    }
    return { from: [f.lat, f.lon], to: [wp.lat, wp.lon],
             crs: bearing(f.lat, f.lon, wp.lat, wp.lon) };
  }
  // 그 외(OBS·Direct-To)는 선택 코스(S.crs)가 활성 경유점을 지나는 선
  const from = destPoint(wp.lat, wp.lon, normA(S.crs + 180), 100);
  return { from, to: [wp.lat, wp.lon], crs: S.crs };
}
// 코스선 기준 횡편차(NM, + = 코스 오른쪽)
function courseXtk(L) {
  if (!L) return 0;
  if (L.arc) {
    // 아크에서는 "기준국에서 정해진 거리" 가 코스다 — 그 거리와의 차이가 편차.
    // 우선회(시계방향)면 기준국이 오른쪽에 있으므로, 바깥으로 벗어나는 것은
    // 코스의 왼쪽으로 벗어나는 것이다(+ = 코스 오른쪽).
    const d = distance(S.lat, S.lon, L.arc.clat, L.arc.clon);
    return L.arc.dir === 'R' ? (L.arc.r - d) : (d - L.arc.r);
  }
  return crossTrack(L.from[0], L.from[1], L.to[0], L.to[1], S.lat, S.lon);
}
// 현재 위치에서 본 코스선의 방향(대권은 위치마다 방위가 달라진다)
function courseCrsHere(L) {
  if (!L) return 0;
  if (L.arc) {
    // 지금 있는 자리에서의 접선 방향 — 기준국에서 본 방위의 ±90°.
    // 원호를 도는 동안 매 순간 바뀐다(그래서 직선 코스로는 흉내 낼 수 없다).
    const th = bearing(L.arc.clat, L.arc.clon, S.lat, S.lon);
    return normA(th + (L.arc.dir === 'R' ? 90 : -90));
  }
  const d = distance(L.from[0], L.from[1], L.to[0], L.to[1]);
  if (d < 0.05) return L.crs;
  // 항공기를 코스선에 정사영한 지점에서의 진행 방위
  const alongNM = Math.max(0, Math.min(d, d - distance(S.lat, S.lon, L.to[0], L.to[1])));
  const b0 = bearing(L.from[0], L.from[1], L.to[0], L.to[1]);
  const proj = destPoint(L.from[0], L.from[1], b0, alongNM);
  return bearing(proj[0], proj[1], L.to[0], L.to[1]);
}
let rnp     = 1.0;     // RNP — CDI 최대편위(두 눈금 끝까지)가 이 거리(NM). 한 눈금은 그 절반


// ══════════════════════════════════════════════════════
// STOPWATCH
// ══════════════════════════════════════════════════════
// 경과시간을 매 프레임 더해 쌓는다(swAddMs — 화면 루프 simStep 이 실제 시간을 흘려 넣는다).
const SW = { running: false, accMs: 0 };

function swElapsedMs() {
  return SW.accMs;
}
// 프레임마다 흘려 넣는 시간(ms). 흐름의 기준은 부르는 쪽(simStep)이 정한다.
function swAddMs(ms) {
  if (SW.running && ms > 0) SW.accMs += ms;
}
function swToggle() {
  if (SW.running) {
    SW.running = false;
    document.getElementById('sw-toggle').textContent = 'GO';
    document.getElementById('sw-toggle').classList.remove('run');
  } else {
    SW.running = true;
    document.getElementById('sw-toggle').textContent = 'STP';
    document.getElementById('sw-toggle').classList.add('run');
  }
}
function swReset() {
  SW.running = false; SW.accMs = 0;
  document.getElementById('sw-toggle').textContent = 'GO';
  document.getElementById('sw-toggle').classList.remove('run');
  document.getElementById('sw-display').textContent = '00:00.0';
}

// ── NAV source / ICAO / RNP ──
function setNavSrc(src) {
  navSrc = src;
  // 선택 표시는 나침반 모서리 글자판(검은 바탕)이 낸다. 다시 그리면 반영된다.
  try { if (typeof drawPFD === 'function') drawPFD(); } catch (e) { _swallow(e); }
  if (src === 'FMS') {
    navLat = navLon = null; navIcao = '';
  } else {
    applyNavRadioToPfd();   // NAV1/NAV2 튜닝 VOR를 CDI/BRG에 반영
  }
  // NAV 전환 시 vorObsCrs는 자동으로 덮어쓰지 않음(사용자 설정 래디얼 유지)
  updateCrsButtons();
  updateNav();
}
const RNP_STEPS = [4, 2, 1, 0.3];
function setRnp(val) {
  rnp = RNP_STEPS.includes(+val) ? +val : 1;
  const el = document.getElementById('rnp-btn');
  if (el) { const b = el.querySelector('b'); if (b) b.textContent = String(rnp); el.setAttribute('aria-label', `RNP ${rnp} — CDI 두 눈금 ${rnp} NM · 누르면 다음 값`); }
}
// RNP 한 버튼 — 누를 때마다 4 → 2 → 1 → 0.3 → 4
function rnpCycle() {
  const i = RNP_STEPS.indexOf(rnp);
  setRnp(RNP_STEPS[(i + 1) % RNP_STEPS.length]);
  try { uiToast(`RNP ${rnp} — CDI 두 눈금(끝까지) ${rnp} NM · 한 눈금 ${rnp / 2} NM`); } catch (e) { _swallow(e); }
}
// 스톱워치 ↔ 현재 시각 통합 위젯 (TIME/STOP WATCH 버튼으로 전환)
let _swMode = 'clock';   // 'sw' | 'clock' — 기본은 현재 시각 표시
function swSetMode(m) {
  _swMode = m;
  document.getElementById('sw-btns-sw').style.display    = m === 'sw' ? 'flex' : 'none';
  document.getElementById('sw-btns-clock').style.display = m === 'clock' ? 'flex' : 'none';
  document.getElementById('sw-display').classList.toggle('clock-mode', m === 'clock');
  m === 'clock' ? clockRender() : swRender();
}
function swRender() {
  if (_swMode !== 'sw') return;   // 시계 모드에서는 스톱워치 표시 생략(카운트는 내부 유지)
  const ms  = swElapsedMs();
  const m   = Math.floor(ms / 60000);
  const s   = Math.floor((ms % 60000) / 1000);
  const t   = Math.floor((ms % 1000) / 100);
  const el = document.getElementById('sw-display'), v = String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0') + '.' + t;
  if (el && el.textContent !== v) el.textContent = v;      // 같은 글자를 다시 쓰지 않는다(다시 칠하지 않게)
}
// 현재 시각(로컬) — 1초 주기 갱신(시계 모드일 때만 표시)
function clockRender() {
  if (_swMode !== 'clock') return;
  const d = new Date(), p2 = n => String(n).padStart(2, '0');
  document.getElementById('sw-display').textContent =
    `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
}
// 1초마다 다시 그리기는 01-events.js 의 주기 작업('clock')이 한다
clockRender();   // 기본 모드가 시계이므로 즉시 1회 표시

