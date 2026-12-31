// ─────────────────────────────────────────────────────────────
// 07-loop.js — CRS 조작 · 화면 루프(PFD 그리기 · 스톱워치) · 초기화 · 솔로모드
// index.html 에서 분리한 조각. 클래식 스크립트라 전역 스코프를 공유하므로
// 로드 순서가 곧 실행 순서다. 순서를 바꾸면 동작이 달라진다.
//
// 예전에는 이 파일이 비행 시뮬레이터(비행 물리 · AFCS 자동비행 · GSPD/호버 · 트림 ·
// 배속 · 바람 · FLY)였다. 조작부는 진작 화면에서 걷어 냈고 코드도 이제 걷어 냈다 —
// 위치 · 속도 · 고도 · 헤딩은 GPS(05-gps.js)와 추측항법이 정한다.
// 남은 조작은 CRS(코스 선택)뿐이다. 루프는 PFD 를 그리고 스톱워치를 흘린다.
// 이름도 시뮬 시절 것(07-sim · simStep · simWake · simWatchdog)을 화면 루프 이름(07-loop · frameStep · frameWake ·
// frameWatchdog)으로 바꿨다.
// ─────────────────────────────────────────────────────────────
// ══════════════════════════════════════════════════════
// CRS 조작
// ══════════════════════════════════════════════════════
function applyDelta(field, d){
  if (field !== 'crs') return;
  if (navSrc !== 'FMS') {
    vorObsCrs = normA(vorObsCrs + d); updateNav();
  } else if (obsOn) {
    S.crs = normA(S.crs + d); updateNav();
  }
}

// CRS 라벨 누름: 현재 위치에서 NAV 소스(VOR/LOC 국 · FMS 활성 웨이포인트)로의 코스 세팅(Direct-To)
function fcpSync(which) {
  if (which !== 'crs') return;
  S.dtoLive = false;   // 코스를 손으로 정하는 순간 '현 위치 기준' 은 끝난다
  // 코스선은 '그 지점을 지나고, 그 지점에서의 방위가 CRS 인 대권' 이다.
  // 그래서 지금 자리를 지나게 하려면 '지점에서 본 항공기 방위의 반대' 를 넣어야
  // 한다. 항공기에서 본 지점 방위를 그대로 넣으면 대권의 방위가 양 끝에서
  // 다른 만큼(수렴각) 어긋나, 먼 거리에서는 코스선이 항공기를 비켜 간다
  // (82NM 에서 1° ≈ 1.4NM — 지도에서 눈에 띄게 벌어진다).
  // 반올림도 하지 않는다. 1° 를 버리면 그 거리에서 0.7NM 이 다시 벌어진다.
  if ((navSrc !== 'FMS') && navLat !== null) {
    vorObsCrs = normA(bearing(navLat, navLon, S.lat, S.lon) + 180);
    updateNav();
  } else if (navSrc === 'FMS' && S.awp >= 0) {
    const _w = S.wps[S.awp];
    S.crs = normA(bearing(_w.lat, _w.lon, S.lat, S.lon) + 180);
    S.fwp = -1;   // 이전 leg 대신 활성 WP 를 지나는 S.crs 선을 추적
    updateNav();
  } else {
    return;   // 세팅할 NAV 소스 없음 → 피드백 없이 무시
  }
  // 시각 피드백(짧은 초록 플래시)
  const el = document.getElementById('crs-lbl-btn');
  if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 350); }
}

// ── 키보드 — 5/6: CRS 좌/우 1° ──
// 키를 누르고 있으면 OS 키 반복으로 연속 조작. 입력창 포커스 중에는 무시.
const _keyMap = { '5': ['crs', -1], '6': ['crs', 1] };
// (설정의 '키보드 단축키' 켜고 끄기는 없앴다 — 전에 꺼 두었던 기기는 그대로 꺼져 있다)
let kbdShortcuts = true;
try { kbdShortcuts = appStore.str('kbdShortcuts') !== '0'; } catch(e) { _swallow(e); }
document.addEventListener('keydown', e => {
  if (!kbdShortcuts) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  const m = _keyMap[e.key];
  if (!m) return;
  e.preventDefault();
  applyDelta(m[0], m[1]);
});

const btnMap = { 'crs-dn': ['crs', -1], 'crs-up': ['crs', 1] };
// CRS 숫자로 넣기 — ◄ ► 를 길게 누르면. 지금 값에서 목표까지 applyDelta 로 한 번에 옮긴다(OBS · VOR 래디얼 모두 같은 길)
async function crsAsk() {
  const cur = Math.round(toMag(activeCrs())) % 360;   // PFD 에 보이는 값(°M) — 차이만큼 돌리므로 참 · 자북은 같다
  const v = await uiPrompt('CRS — 넣을 코스(°M, 0~360)', String(cur || 360).padStart(3, '0'), { numeric: true });
  if (v == null) return null;
  const n = Math.round(+String(v).trim());
  if (!Number.isFinite(n) || n < 0 || n > 360 || !/^\s*\d{1,3}\s*$/.test(v)) { uiToast('0~360 사이 숫자로 넣어 주세요', 'warn'); return null; }
  let d = ((n % 360) - cur) % 360; if (d > 180) d -= 360; if (d < -180) d += 360;
  if (d) applyDelta('crs', d);
  return n % 360 || 360;
}
// Per-button independent hold state using PointerEvent.
// ── 홀드(연속 조작) 안전 장치 ──
// DeX·데스크톱처럼 창 포커스가 바뀌는 환경에서는 pointerup 을 놓칠 수 있고,
// 그러면 반복 타이머가 살아남아 값이 계속 돈다. 활성 홀드만 등록해 두고
// 전역 이벤트에서 일괄 해제한다.
const _holdStops = new Set();
const HOLD_MAX_MS = 20000;      // 어떤 홀드도 20초를 넘기지 않음(런어웨이 방지)
function stopAllHolds() {
  Array.from(_holdStops).forEach(fn => { try { fn(); } catch(e) { _swallow(e); } });
}
window.addEventListener('blur', stopAllHolds);
document.addEventListener('visibilitychange', () => { if (document.hidden) stopAllHolds(); });
document.addEventListener('pointerup', stopAllHolds);
document.addEventListener('pointercancel', stopAllHolds);

Object.entries(btnMap).forEach(([id,[f,d]])=>{
  const el=document.getElementById(id);
  if(!el) return;
  let timer=null, interval=null, guard=null;
  function start(e){
    e.preventDefault();
    if(timer||interval) return;
    if (el.classList.contains('dis')) {          // FMS 소스 · OBS 꺼짐 — 코스는 비행계획이 정한다
      if (Date.now() - (start._hintAt || 0) > 3000) { start._hintAt = Date.now(); try { uiToast('FMS 코스는 비행계획이 정합니다 — OBS 를 켜면 CRS 를 돌릴 수 있습니다'); } catch (er) { _swallow(er); } }
      return;
    }
    applyDelta(f,d);
    _holdStops.add(stop);
    guard = setTimeout(stop, HOLD_MAX_MS);          // 런어웨이 방지
    timer=setTimeout(()=>{interval=setInterval(()=>applyDelta(f,d),80);},350);
  }
  function stop(){
    clearTimeout(timer); timer=null;
    clearInterval(interval); interval=null;
    clearTimeout(guard); guard=null;
    _holdStops.delete(stop);
  }
  el.addEventListener('pointerdown',start);
  // 길게(0.7초) 누르고 있으면 숫자로 넣는 창 — 1°씩 돌리면 반 바퀴에 15초가 걸린다
  el.addEventListener('pointerdown', () => { clearTimeout(el._crsAskT); if (!el.classList.contains('dis')) el._crsAskT = setTimeout(() => { stop(); crsAsk(); }, 700); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => el.addEventListener(n, () => clearTimeout(el._crsAskT)));
  el.addEventListener('pointerup',stop);
  el.addEventListener('pointercancel',stop);
  el.addEventListener('pointerleave',stop);
});

// CRS button initial state (OBS off, FMS mode → disabled)
updateCrsButtons();

// ══════════════════════════════════════════════════════
// 화면 루프 — PFD 그리기 · 스톱워치 · SUSP 단추
// ══════════════════════════════════════════════════════
let _frameLastTick = 0;   // 렌더 루프 생존 감시용
let _pfdDrawLast = 0;   // PFD 10fps 제한용
const PFD_FRAME_MS = 100;
// 배터리 — 루프는 '그릴 때' 만 깬다. 종전에는 PFD 가 보이면 화면 주사율(60번/초)로 돌며
// 그리기만 10fps 로 걸렀다 — 그리지 않는 55번도 스톱워치 글자를 고쳐 쓰며 화면을 다시 칠했다.
//   · 자세(AHRS) · 나침반 센서가 들어오면 10fps — 바늘이 부드럽게
//   · 센서가 없으면 4fps — 값은 GPS(3초) · 추측항법(1초)으로만 바뀐다
//   · 절전 모드(배터리가 적을 때 저절로)면 각각 5fps · 2fps
//   · PFD 가 화면에 없으면 1초에 1번(스톱워치 · 단추 상태만)
const SIM_IDLE_MS = 1000;
function pfdLive() { return (typeof ahrsOn !== 'undefined' && ahrsOn) || (typeof _devHdgBound !== 'undefined' && _devHdgBound && _devHdg != null); }
function pfdFrameMs() {
  const live = pfdLive();
  const saver = typeof batSaverOn === 'function' && batSaverOn();
  return live ? (saver ? 200 : PFD_FRAME_MS) : (saver ? 500 : 250);
}
// 센서가 없으면 4fps 로 깨도 그림이 대개 그대로다(12번 중 11번) — 값이 바뀌었을 때만 그린다:
// 비행 값(S) · 캔버스 크기가 바뀌었거나, 화면을 만졌거나(누르기 · 키 — 손잡이 · 단추), PFD_SAME_MAX_MS 가
// 지났으면(시계 · 그 밖의 값). 센서(자세 · 나침반)가 있으면 종전처럼 늘 그린다.
const PFD_SAME_MAX_MS = 1000;
let _pfdSig = '', _pfdPaintLast = 0, _pfdTouch = 0;
function _pfdSigNow() {
  return [S.lat, S.lon, S.alt, S.hdg, S.spd, S.vs, S.pit, S.bnk, S.crs, S.brg, S.xtk, S.dtw, S.awp, (S.wps || []).length,
    cvs.width, cvs.height, _pfdTouch].join();
}
['pointerdown', 'pointerup', 'keydown', 'wheel'].forEach(ev => document.addEventListener(ev, () => { _pfdTouch++; }, { capture: true, passive: true }));
let _frameRaf = 0, _frameSlowTimer = 0;
let _frameSlow = false;           // 지금 느린 걸음인가(검사·진단용)
// 다음 걸음은 언제나 하나만 걸어 둔다. 어디서든 frameStep 을 직접 불러도(시험 등)
// 루프가 늘어나지 않는다.
let _framePending = false;
function _frameFromRaf(ts) { _framePending = false; frameStep(ts); }
// 창을 바꾸면 곧바로 한 걸음 — 느린 걸음(1초)을 기다리지 않고 PFD 를 그린다
function frameWake() {
  if (_frameSlowTimer) { clearTimeout(_frameSlowTimer); _frameSlowTimer = 0; }
  if (_frameRaf) { cancelAnimationFrame(_frameRaf); _frameRaf = 0; }
  _framePending = false; _pfdDrawLast = 0; _pfdSig = '';
  _frameSchedule(false);
}
function _frameSchedule(slow) {
  _frameSlow = !!slow;
  if (_framePending) return;
  _framePending = true;
  // 다음 그릴 때까지 쉬었다가, 화면 주사에 맞춰 한 번 깬다
  const wait = slow ? SIM_IDLE_MS : Math.max(0, pfdFrameMs() - (performance.now() - _pfdDrawLast) - 4);
  _frameSlowTimer = setTimeout(() => { _frameSlowTimer = 0; _frameRaf = requestAnimationFrame(_frameFromRaf); }, wait);
}
function frameStep(ts){
  _frameLastTick = performance.now();
  let _slow = false;
  try {
  try { updateSuspBtn(); } catch(e) { _swallow(e); }
  swRender();   // 스톱워치 — 시작한 때로 셈한다(01-state)
  // 발열 저감: PFD 는 10fps 로 그린다(위치는 3초, 나침반·자세는 센서 주기로 들어온다).
  // 지도만 보고 있으면 PFD 는 그리지 않는다 — 보이지 않는 그림에 전지를 쓰지 않는다.
  // 다시 보이면 바로 다음 프레임에 그린다.
  const _pw = document.getElementById('pfd-wrap');
  const _pfdShown = (!_pw || _pw.clientHeight > 0) && !(typeof appDark === 'function' && appDark());   // 화면 끄기 중에는 그리지 않는다
  if (_pfdShown && performance.now() - _pfdDrawLast >= pfdFrameMs() - 8) {
    const now = performance.now();
    _pfdDrawLast = now;   // 깨어 본 때(다음 걸음 셈) — 그린 때는 _pfdPaintLast
    // 자가치유: PFD가 보이는데 캔버스 크기가 표시영역과 어긋나면 재조정.
    // (풀스크린→분할 복귀 시 레이아웃이 늦게 잡혀 캔버스가 0크기로 남아
    //  PFD가 검게 되는 경우를 감지해 자동 복구)
    if (_pw && (cvs.width !== _pw.clientWidth || cvs.height !== _pw.clientHeight)) resizePFD();
    const sig = _pfdSigNow();
    if (pfdLive() || sig !== _pfdSig || now - _pfdPaintLast >= PFD_SAME_MAX_MS - 8) {
      _pfdSig = sig; _pfdPaintLast = now;
      drawPFD();
    }
  }
  _slow = !_pfdShown;
  } catch(e) {
    // 한 프레임의 예외로 rAF 체인이 끊겨 PFD가 검게 멈추는 것을 방지
    console.warn('frameStep error:', e);
  }
  _frameSchedule(_slow);
}
// 이중 안전장치: 루프가 어떤 이유로든 3초 이상 멈추면 재기동
// (백그라운드 탭에서는 rAF가 원래 멈추므로 visible일 때만, 중복 기동 방지 포함)
// 주기 작업 한곳(01-events appEvery)에서 돈다 — 진단(appJobs)에 함께 보인다
appEvery('frameWatchdog', 2000, () => {
  if (document.visibilityState === 'visible' && performance.now() - _frameLastTick > 3000) {
    console.warn('frameStep watchdog: 렌더 루프 재기동');
    _frameLastTick = performance.now();
    // 걸려 있던 다음 걸음은 거둔다 — 남겨 두면 루프가 둘이 되어 두 배로 돈다
    if (_frameSlowTimer) { clearTimeout(_frameSlowTimer); _frameSlowTimer = 0; }
    if (_frameRaf) cancelAnimationFrame(_frameRaf);
    _framePending = false;
    _frameSchedule(false);
  }
});

// ══════════════════════════════════════════════════════
// INIT
// ══════════════════════════════════════════════════════
// 354×567 규격의 화면(CDU · Flight Plan)을 패널 크기에 맞춰 축소·중앙정렬
// CDU 화면(354×567 규격)이 패널 안에서 실제로 차지하는 사각형.
// 폭에 맞춰 배율이 정해지면(세로로 긴 폰 — 흔한 경우) 위아래가 남는다.
// 그 자리를 빈 칸으로 두지 않고 계기 틀 자체의 높이를 그만큼 늘린다 —
// 안쪽 목록·본문은 이미 flex:1 + overflow-y:auto 라 늘어난 높이를 그대로
// 받아 낸다. 높이에 맞춰 배율이 정해지는 경우(넓은 화면)는 원래도 위아래가
// 남지 않으므로 그대로 둔다 — 그때 남는 것은 좌우이고, 요청받은 것은 위아래뿐이다.
const CDU_MIN_SCALE = 0.85;
// 가로 폰에서 쓰는 배율 — CDU 글씨가 대개 10px 라 1.1 배면 11px 가 된다(장갑 · 흔들림)
const CDU_LANDSCAPE_SCALE = 1.1;
function cduFrameRect(wrapId) {
  const wrap = document.getElementById(wrapId);
  if (!wrap) return null;
  void wrap.offsetWidth;
  const w = wrap.clientWidth, h = wrap.clientHeight;
  if (!w || !h) return null;
  let s = Math.min(w / 354, h / 567);
  let frameH = Math.max(567, h / s);
  // 가로로 눕힌 폰(낮고 넓은 칸) — 높이에 맞추면 배율이 0.55 까지 내려가 글씨가 6px 대로
  // 눌린다. 그때는 폭에 맞춰 읽을 크기를 지키고, 틀의 높이를 칸 높이에 맞춰
  // 줄인다 — 안쪽 목록·본문(flex:1 · overflow-y:auto)이 그 안에서 위아래로 넘겨진다.
  // (폭에 맞춘다는 것은 최대 1.1배 — 글씨 11px 쯤. 그 이상 키우면 한 화면에 담기는 줄이 너무 적다)
  // 세로 폰(폭에 걸림)·태블릿(배율 0.85 이상)은 종전 그대로다.
  if (h / 567 < CDU_MIN_SCALE && w / 354 > h / 567) {
    s = Math.max(s, Math.min(w / 354, CDU_LANDSCAPE_SCALE));
    frameH = h / s;
  }
  return { left: (w - 354*s)/2, top: (h - frameH*s)/2, w: 354*s, h: frameH*s, scale: s, frameH };
}
function _scaleFrame(wrapId, scalerId) {
  const scaler = document.getElementById(scalerId);
  const r = cduFrameRect(wrapId);
  if (!scaler || !r) return;
  scaler.style.height = r.frameH + 'px';
  scaler.style.transform = `translate(${r.left}px,${r.top}px) scale(${r.scale})`;
  const frame = scaler.querySelector('.cdu-frame');
  if (frame) frame.style.height = r.frameH + 'px';
}
function scaleCdu() {
  _scaleFrame('cdu-wrap', 'cdu-scaler');
  _scaleFrame('fp-wrap',  'fp-scaler');   // Flight Plan도 같은 규격
}

// ── 화면 선택 — 보통은 한 번에 한 창 ────────────────────────────────
// 이 앱은 폰·패드를 세로로 들고 쓴다. 그 폭에 창을 둘·셋 세우면 계기가
// 손바닥만 해져 읽을 수가 없다. 그래서 늘 한 창(setSolo)을 띄우고, 가로 화면 · 넓은 화면(가로로 든 폰 · 태블릿 · 펼친 폴드 · PC)에서
// '나눠 보기'를 켰을 때만 두 창을 나란히 둔다(아래 splitActive).
//
// pfd-wrap / map-wrap / cdu-wrap / fp-wrap 은 각 하나뿐이라, 고른 창을 보이는 패널로
// 옮기고 나머지는 접는다. 한 창일 때는 PFD·MAP 이 왼쪽 패널, CDU·PLAN 이 오른쪽 패널이고,
// 나눠 보기 때는 고른 두 창(_splitLeft · _splitRight — PFD · MAP · CDU(PLAN) 가운데 아무 둘)이 왼쪽 · 오른쪽 칸에 들어간다.

// 보이는 창에 맞춰 wrap 들을 제자리로 옮긴다
function applyPanels() {
  const L = document.getElementById('left-panel');
  const R = document.getElementById('right-panel');
  if (!L || !R) return;
  const cur = _soloCurrent || 'map';
  const split = splitActive();
  // 나눠 보기면 고른 두 창이 왼쪽 · 오른쪽 칸에, 한 창이면 PFD·MAP 은 왼쪽 · CDU·PLAN 은 오른쪽 패널에
  const wrapIds = { pfd: 'pfd-wrap', map: 'map-wrap', cdu: 'cdu-wrap', plan: 'fp-wrap' };
  Object.keys(wrapIds).forEach(k => {
    const el = document.getElementById(wrapIds[k]);
    if (!el) return;
    const host = split ? (k === _splitLeft ? L : k === _splitRight ? R : null) : (k === 'cdu' || k === 'plan') ? R : L;
    if (host && el.parentElement !== host) host.appendChild(el);
    el.classList.toggle('page-hidden', split ? !host : k !== cur);
  });
  if (split) document.body.style.setProperty('--split-l', _splitLeftPct() + '%');
  document.body.classList.toggle('split-drag-on', split);

  // 조작부 폭에 따라 REC 버튼을 세울지부터 정한다 — 조작부 높이가 정해져야
  // 계기 높이가 정해진다(14-navaid.js fitPfdRecBtn). 창이 바뀌어 조작부가
  // 이제야 보이는 참이라, 여기서 한 번 더 재야 제 폭으로 잡힌다.
  requestAnimationFrame(() => {
    _pfdCompactFit();
    try { if (typeof fitPfdRecBtn === 'function') fitPfdRecBtn(); } catch (e) { _swallow(e); }
    resizePFD(); drawPFD(); scaleCdu();
  });
  setTimeout(() => {
    try { leafMap.invalidateSize(); } catch(e) { _swallow(e); }
    try { _ml3dFit(); } catch(e) { _swallow(e); }   // 3D 지도 — 크기가 바뀐 때만 다시 잡는다
    scaleCdu();
  }, 60);
}

// 좁은 칸의 PFD — 나눠 보기에서 PFD 칸이 450px 보다 좁거나 420px 보다 낮으면(폴드 · 가로로 든 폰) 조작부를 작게 접어
// 계기에 높이를 돌려준다(css/layout.css body.pfd-compact). 한 창일 때는 늘 그대로다.
const PFD_COMPACT_W = 450, PFD_COMPACT_H = 420;
function _pfdCompactFit() {
  const w = document.getElementById('pfd-wrap');
  const on = !!(w && splitActive() && !w.classList.contains('page-hidden') && w.clientWidth > 0 && (w.clientWidth < PFD_COMPACT_W || w.clientHeight < PFD_COMPACT_H));
  if (document.body.classList.contains('pfd-compact') !== on) document.body.classList.toggle('pfd-compact', on);
  return on;
}

// CDU 홈의 MAP 버튼 — MAP 창으로 갈아 끼운다.
function cduOpenMap() { setSolo('map'); }


// ══════════════════════════════════════════════════════
// RULER — 지도에서 두 점 이상을 찍어 거리·방위 측정
// ══════════════════════════════════════════════════════
let _rulerOn = false, _rulerPts = [], _rulerLayer = null;
// RULER_VAR(자기편차)는 HOVER PAGE 판독에서도 쓰이므로 D2R 옆(상단)에 선언한다.

function toggleRuler() {
  _rulerOn = !_rulerOn;
  const b = document.getElementById('map-ruler-btn');
  if (b) b.classList.toggle('ruler-active', _rulerOn);
  if (_rulerOn) {
    leafMap.on('click', _rulerClick);
    try { leafMap.getContainer().style.cursor = 'crosshair'; } catch(e) { _swallow(e); }
    _rulerRender();
  } else {
    leafMap.off('click', _rulerClick);
    try { leafMap.getContainer().style.cursor = ''; } catch(e) { _swallow(e); }
    _rulerClearAll();
  }
}
function _rulerClick(e) { _rulerPts.push([e.latlng.lat, e.latlng.lng]); _rulerRender(); }
function _rulerUndo() { _rulerPts.pop(); _rulerRender(); }
function _rulerReset() { _rulerPts = []; _rulerRender(); }
function _rulerClearAll() {
  _rulerPts = [];
  if (_rulerLayer) { try { leafMap.removeLayer(_rulerLayer); } catch(e) { _swallow(e); } _rulerLayer = null; }
  const el = document.getElementById('ruler-readout');
  if (el) el.style.display = 'none';
}
function _rulerRender() {
  if (_rulerLayer) { try { leafMap.removeLayer(_rulerLayer); } catch(e) { _swallow(e); } _rulerLayer = null; }
  const g = L.layerGroup();
  const P = _rulerPts;
  // 점 표시
  P.forEach((p, i) => {
    L.circleMarker(p, { radius: 4, color: '#ffd54f', weight: 2, fillColor: '#000', fillOpacity: 1, interactive: false }).addTo(g);
    if (i === 0) L.marker(p, { interactive: false, icon: L.divIcon({ className:'', iconSize:[0,0],
      html:`<div style="transform:translate(6px,-16px);color:#ffd54f;font-size:var(--fs-xs);font-weight:bold;text-shadow:1px 1px 2px #000;">START</div>` }) }).addTo(g);
  });
  let total = 0;
  for (let i = 1; i < P.length; i++) {
    const a = P[i-1], b = P[i];
    const d = distance(a[0], a[1], b[0], b[1]);
    const brg = bearing(a[0], a[1], b[0], b[1]);
    total += d;
    L.polyline([a, b], { color: '#ffd54f', weight: 2, opacity: 0.95, dashArray: '6 4', interactive: false }).addTo(g);
    // 구간 라벨(중점)
    const mid = [(a[0]+b[0])/2, (a[1]+b[1])/2];
    L.marker(mid, { interactive: false, icon: L.divIcon({ className:'', iconSize:[0,0],
      html:`<div style="transform:translate(-50%,-50%);background:rgba(8,10,14,0.85);border:1px solid #ffd54f88;border-radius:var(--r-xs);` +
           `padding:1px 4px;color:#ffd54f;font-size:var(--fs-xs);font-weight:bold;white-space:nowrap;">` +
           `${fmtA(toMag(brg))}° · ${d.toFixed(1)}NM</div>` }) }).addTo(g);
  }
  _rulerLayer = g.addTo(leafMap);

  // 판독창
  const el = document.getElementById('ruler-readout');
  if (!el) return;
  if (!_rulerOn) { el.style.display = 'none'; return; }
  const R = (l, v) => `<div class="rr-row"><span class="rr-lbl">${l}</span><span class="rr-val">${v}</span></div>`;
  let html = '';
  if (P.length < 2) {
    html = `<div style="color:#8a9aa8;font-size:var(--fs-xs);line-height:1.5;">지도를 탭해 점을 찍으세요.<br>두 점 이상이면 거리·방위가 표시됩니다.</div>`;
  } else {
    const a = P[P.length-2], b = P[P.length-1];
    const legD = distance(a[0], a[1], b[0], b[1]);
    const legB = bearing(a[0], a[1], b[0], b[1]);
    const magB = ((Math.round(legB - RULER_VAR) % 360) + 360) % 360;
    html = R('구간 방위', `${String(Math.round(legB)).padStart(3,'0')}°T / ${String(magB).padStart(3,'0')}°M`)
         + R('구간 거리', `${legD.toFixed(2)} NM`)
         + R('합계', `${total.toFixed(2)} NM · ${(total*1.852).toFixed(2)} km`);
    if (P.length > 2) {
      const dd = distance(P[0][0], P[0][1], b[0], b[1]);
      html += R('직선(시작→끝)', `${dd.toFixed(2)} NM`);
    }
  }
  html += `<div class="rr-btns"><button data-act="_rulerUndo">⟲ 취소</button>` +
          `<button data-act="_rulerReset">↺ 초기화</button>` +
          `<button data-act="toggleRuler">✕ 닫기</button></div>`;
  el.innerHTML = html;
  el.style.display = 'block';
  appEmit('ruler:render', el, P, total);   // 소요 시간 · 기체에서(13-ops)
}

// 창 전환 뒤에 딸려 오는 일들 — 종전 updateSoloBtn 이 하던 자리다.
// 분할이 없어져 '단독 ⇄ 분할' 버튼은 사라졌지만, 창이 바뀔 때마다 해야 하는
// 일은 그대로 남는다(상단 탭 표시 갱신).
function updateSoloBtn() {
  try { if (typeof updateNavBar === 'function') updateNavBar(); } catch(e) { _swallow(e); }
}

// Flight Plan 하단 Home 버튼 — CDU 홈 화면으로 전환
function fpGoCduHome() {
  setSolo('cdu');
  try { switchMode('HOME'); } catch(e) { _swallow(e); }
}

// PLAN 버튼 — Flight Plan 화면 열기
function openFlightPlan() {
  // 직전에 PROC(IFR) 등을 열어 fpMode가 남아있으면 플랜 목록으로 되돌림
  try { fpMode = 'LIST'; fpRender(); } catch(e) { _swallow(e); }
  setSolo('plan');
}
// Flight Plan 화면의 BACK — CDU(직전 화면)로 복귀
function fpBackToCdu() { setSolo('cdu'); }
// 표준 CDU 푸터: HOME · FULL/HALF · PLAN · BACK (+ 필요 시 Enter 등 extra)
// backOnclick이 비어있으면 BACK 버튼은 생략(예: HOME 화면)
// back 인자는 두 가지를 받는다.
//   · 문자열 : 인라인 onclick 으로 그대로 넣는다(전역 함수만 가능).
//   · 함수   : data-act 위임으로 실행한다. CDU 캡슐화 IIFE 안의 함수(clBack 등)는
//             전역에 없어 인라인 onclick 으로는 "not defined" 가 나므로 이쪽을 써야 한다.
let _cduBackFn = null;
function cduFooter(back, extra) {
  // FULL/HALF 자리는 없앴다 — 화면은 늘 하나뿐이라 오갈 곳이 없다
  let h = `<div class="nav-btn" data-act="switchMode" data-arg='["HOME"]'><span>🏠</span>홈</div>`
        + `<div class="nav-btn" data-act="switchMode" data-arg='["SETTINGS"]'><span>⚙</span>설정</div>`;
  if (extra) h += extra;
  // BACK은 항상 제일 우측
  if (typeof back === 'function') {
    _cduBackFn = back;
    h += `<div class="nav-btn" data-act="cduBack"><span>↩</span>뒤로</div>`;
  } else if (back) {
    h += `<div class="nav-btn" data-onclick="${back}"><span>↩</span>뒤로</div>`;
  }
  return h;
}

// ══════════════════════════════════════════════════════
// 화면 전환 — 한 번에 한 창
// ══════════════════════════════════════════════════════
// '단독' 이라는 별도 상태는 없다. setSolo(screen) 이 보이는 창을 갈아 끼운다.
let _soloCurrent = 'map';

// ── 나눠 보기 — 넓은 화면(태블릿 · 펼친 갤럭시 폴드 · PC)에서 두 창을 나란히 ─────────────
// 폰을 세로로 들면 종전처럼 한 창이다(계기가 손바닥만 해지지 않게). 가로 화면(폭 > 높이 · 폭 600px 이상 — 폰을 눕힌 것 포함)이나
// 짧은 변이 600px 이상이고 세로로 아주 길지 않은 화면(폭 ≥ 높이 × 0.75 — 폴드를 펴면 거의 네모, 태블릿을 세로로 들면 너무 길다)에서 ◫ 를 켜면
// PFD · MAP · CDU 가운데 두 창을 골라 왼쪽 · 오른쪽에 둔다(◫ 를 누르면 고르는 창 — splitPick).
// 탭을 누르면: 이미 보이는 창이면 그대로, 아니면 둘 가운데 더 오래전에 고른 칸이 그 창으로 바뀐다(가장 최근에 고른 두 창).
// PLAN(비행계획)은 CDU 와 한 짝 — CDU 가 있는 칸에 들어간다. 화면이 좁아지면 저절로 한 창으로 돌아간다.
const SPLIT_MIN_SIDE = 600, SPLIT_MIN_RATIO = 0.75, SPLIT_LAND_MIN_W = 600;
const SPLIT_SCREENS = ['pfd', 'map', 'cdu'];
const SPLIT_NAME = { pfd: 'PFD', map: 'MAP', cdu: 'CDU', plan: 'PLAN' };
let splitOn = false;
let _splitLeft = 'map', _splitRight = 'cdu', _splitLast = 'R';
const _splitGrp = s => (s === 'plan' ? 'cdu' : s);
try {
  splitOn = appStore.flag('splitView', false);
  const p = String(appStore.str('splitPanes') || '').split('|');
  if (p.length === 2 && SPLIT_SCREENS.includes(p[0]) && SPLIT_SCREENS.includes(p[1]) && p[0] !== p[1]) { _splitLeft = p[0]; _splitRight = p[1]; }
} catch (e) { _swallow(e); }
function splitAvailable() {
  const w = window.innerWidth, h = window.innerHeight;
  if (w > h && w >= SPLIT_LAND_MIN_W) return true;                       // 가로 화면 — 폰을 눕혀도
  return Math.min(w, h) >= SPLIT_MIN_SIDE && w >= h * SPLIT_MIN_RATIO;   // 거의 네모(펼친 폴드)
}
function splitActive() { return splitOn && splitAvailable(); }
function _splitSave() { try { appStore.setStr('splitPanes', `${_splitGrp(_splitLeft)}|${_splitGrp(_splitRight)}`); } catch (e) { _swallow(e); } }
// 창 하나를 두 칸 가운데 하나에 — 같은 짝(CDU·PLAN)이 있는 칸 · 아니면 더 오래전에 고른 칸
function _splitPut(screen) {
  const g = _splitGrp(screen);
  if (_splitGrp(_splitLeft) === g) { _splitLeft = screen; _splitLast = 'L'; }
  else if (_splitGrp(_splitRight) === g) { _splitRight = screen; _splitLast = 'R'; }
  else if (_splitLast === 'L') { _splitRight = screen; _splitLast = 'R'; }
  else { _splitLeft = screen; _splitLast = 'L'; }
  _splitSave();
}
// 왼쪽 칸 폭(%) — CDU(PLAN)는 좁아도 읽히니 넓은 화면에서는 38%, 계기 둘(PFD · MAP)은 반반. 폴드처럼 900px 이 안 되면 반반
function _splitLeftPct() {
  if (_splitUserPct) return _splitUserPct;            // 경계를 끌어 정한 폭이 먼저
  const c = s => _splitGrp(s) === 'cdu';
  if (window.innerWidth < 900 || c(_splitLeft) === c(_splitRight)) return 50;
  return c(_splitRight) ? 62 : 38;
}
// 두 칸 사이 경계(#split-div) — 끌어서 폭을 바꾸고(25~75%), 두 번 누르면 제 폭(자동)으로 돌아간다
const SPLIT_PCT_MIN = 25, SPLIT_PCT_MAX = 75;
let _splitUserPct = 0;
try { const v = +appStore.str('splitPct'); if (v >= SPLIT_PCT_MIN && v <= SPLIT_PCT_MAX) _splitUserPct = v; } catch (e) { _swallow(e); }
function splitPctSet(pct) {
  const v = pct ? Math.round(Math.max(SPLIT_PCT_MIN, Math.min(SPLIT_PCT_MAX, +pct))) : 0;
  _splitUserPct = v || 0;
  try { appStore.setStr('splitPct', _splitUserPct ? String(_splitUserPct) : ''); } catch (e) { _swallow(e); }
  if (splitActive()) applyPanels();
  return _splitLeftPct();
}
function _splitDivInit() {
  const app = document.getElementById('app');
  if (!app || document.getElementById('split-div')) return;
  const d = document.createElement('div');
  d.id = 'split-div'; d.setAttribute('role', 'separator'); d.setAttribute('aria-orientation', 'vertical');
  d.setAttribute('aria-label', '두 창 경계 — 끌어서 폭 바꾸기 · 두 번 누르면 제 폭');
  d.innerHTML = '<span></span>';
  app.appendChild(d);
  let drag = null, lastTap = 0;
  d.addEventListener('pointerdown', e => {
    const now = Date.now();
    if (now - lastTap < 350) { lastTap = 0; splitPctSet(0); return; }
    lastTap = now;
    drag = { id: e.pointerId, r: app.getBoundingClientRect() };
    try { d.setPointerCapture(e.pointerId); } catch (er) { _swallow(er); }
    d.classList.add('drag'); e.preventDefault();
  });
  d.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const pct = (e.clientX - drag.r.left) / Math.max(1, drag.r.width) * 100;
    document.body.style.setProperty('--split-l', Math.max(SPLIT_PCT_MIN, Math.min(SPLIT_PCT_MAX, pct)) + '%');
  });
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const pct = (e.clientX - drag.r.left) / Math.max(1, drag.r.width) * 100;
    drag = null; d.classList.remove('drag');
    if (Math.abs(pct - _splitLeftPct()) >= 1) splitPctSet(pct);
  };
  d.addEventListener('pointerup', end); d.addEventListener('pointercancel', end);
}
function toggleSplitView(force) {
  splitOn = (typeof force === 'boolean') ? force : !splitOn;
  appStore.setFlag('splitView', splitOn);
  if (splitOn) _splitPut(_soloCurrent || 'map');      // 지금 보던 창은 그대로 한 칸에
  setSolo(_soloCurrent || 'map');
  try { if (typeof fitAppViewport === 'function') fitAppViewport(); } catch (e) { _swallow(e); }
}
// ◫ 단추 — 꺼져 있으면 켜고, 어느 두 창을 볼지 고르는 창을 띄운다
function splitPress() {
  if (!splitAvailable()) return false;
  if (!splitOn) toggleSplitView(true);
  splitPick();
  return true;
}
function splitPick() {
  const row = (side, cur, other) => `<div class="sp-pick-row"><span class="sp-pick-lb">${side === 'L' ? '왼쪽' : '오른쪽'}</span>` +
    SPLIT_SCREENS.map(k => `<span class="ui-btn sm${_splitGrp(cur) === k ? ' primary' : ''}${_splitGrp(other) === k ? ' sp-pick-other' : ''}" ${act('splitSet', side, k)}>${SPLIT_NAME[k]}</span>`).join('') + `</div>`;
  uiSheetOpen('split', '나눠 보기 — 두 창 고르기',
    `<div class="sh-sub">왼쪽 · 오른쪽에 둘 창을 고르세요. 다른 칸에 있는 창을 고르면 두 칸이 서로 바뀝니다.</div>` +
    row('L', _splitLeft, _splitRight) + row('R', _splitRight, _splitLeft) +
    `<div class="ui-btns mt8"><div class="ui-btn block" ${act('splitSwap')}>⇄ 좌우 바꾸기</div><div class="ui-btn block primary" ${act('uiSheetClose', 'split')}>완료</div></div>` +
    `<div class="ui-btns"><div class="ui-btn block sm danger" ${act('splitOff')}>나눠 보기 끄기(한 창)</div></div>` +
    `<div class="rm-note">위 탭(PFD · MAP · CDU)을 눌러도 바뀝니다 — 보이지 않던 창은 더 오래전에 고른 칸에 들어갑니다. 가로 화면 · 넓은 화면(가로로 든 폰 · 태블릿 · 펼친 폴드 · PC)에서만 씁니다.</div>`);
}
function splitSet(side, k) {
  if (!SPLIT_SCREENS.includes(k)) return;
  const keep = s => (_splitGrp(s) === k ? s : k);        // CDU 칸에 PLAN 이 떠 있으면 그대로
  if (side === 'L') {
    if (_splitGrp(_splitRight) === k) [_splitLeft, _splitRight] = [_splitRight, _splitLeft];
    else _splitLeft = keep(_splitLeft);
    _splitLast = 'L';
  } else {
    if (_splitGrp(_splitLeft) === k) [_splitLeft, _splitRight] = [_splitRight, _splitLeft];
    else _splitRight = keep(_splitRight);
    _splitLast = 'R';
  }
  _splitSave();
  _soloCurrent = side === 'L' ? _splitLeft : _splitRight;
  setSolo(_soloCurrent);
  try { updateNavBar(); } catch (e) { _swallow(e); }
  if (uiSheetIsOpen('split')) splitPick();
}
function splitSwap() {
  [_splitLeft, _splitRight] = [_splitRight, _splitLeft];
  _splitLast = _splitLast === 'L' ? 'R' : 'L';
  _splitSave();
  setSolo(_soloCurrent || _splitLeft);
  if (uiSheetIsOpen('split')) splitPick();
}
function splitOff() { uiSheetClose('split'); toggleSplitView(false); try { updateNavBar(); } catch (e) { _swallow(e); } }

function setSolo(screen) {
  _soloCurrent = screen;
  const split = splitActive();
  // 나눠 보기 — 이미 보이는 창이면 그 칸 그대로(CDU 칸 안에서 CDU ↔ PLAN 은 바뀐다), 아니면 더 오래전에 고른 칸에
  if (split) _splitPut(screen);
  const leftPanel  = document.getElementById('left-panel');
  const rightPanel = document.getElementById('right-panel');
  if (!leftPanel || !rightPanel) return;
  document.body.classList.toggle('split-mode', split);
  if (split) {
    [leftPanel, rightPanel].forEach(p => { p.style.display = ''; p.classList.add('solo-panel-visible'); });
    document.body.classList.add('solo-mode');
    applyPanels();
    void leftPanel.offsetHeight;
    try { resizePFD(); } catch (e) { _swallow(e); }
    setTimeout(() => { try { leafMap.invalidateSize(); } catch (e) { _swallow(e); } try { scaleCdu(); } catch (e) { _swallow(e); } }, 80);
    updateSoloBtn();
    _refreshCduFooters();
    try { frameWake(); } catch (e) { _swallow(e); }
    appEmit('screen:changed', screen);
    return;
  }

  // PFD·MAP 은 좌측 패널, CDU·PLAN 은 우측 패널에 들어 있다. 쓰는 쪽만 펴고
  // 나머지는 접는다(마크업이 그렇게 짜여 있을 뿐, 나란히 보이는 일은 없다).
  const useRight = (screen === 'cdu' || screen === 'plan');
  const show = useRight ? rightPanel : leftPanel;
  const hide = useRight ? leftPanel  : rightPanel;
  hide.classList.remove('solo-panel-visible');
  hide.style.display = 'none';
  show.style.display = '';
  show.classList.add('solo-panel-visible');
  document.body.classList.add('solo-mode');

  applyPanels();

  if (screen === 'pfd') {
    void leftPanel.offsetHeight;
    resizePFD();
  } else if (screen === 'map') {
    setTimeout(() => { try { leafMap.invalidateSize(); } catch (e) { _swallow(e); } }, 80);
  } else {
    setTimeout(() => { try { scaleCdu(); } catch (e) { _swallow(e); } }, 80);
  }
  updateSoloBtn();
  _refreshCduFooters();
  try { if (screen === 'pfd') frameWake(); } catch (e) { _swallow(e); }
  appEmit('screen:changed', screen);
}

// 창이 바뀌면 CDU·Flight Plan 푸터를 다시 그린다
function _refreshCduFooters() {
  try { renderCduContent(); } catch (e) { _swallow(e); }
  try { fpRender(); } catch (e) { _swallow(e); }
}

