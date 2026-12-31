// ─────────────────────────────────────────────────────────────
// 05-gps.js — GPS 모드 · 위치 서비스 · 헤딩 · 자세 · 속도 벡터 · 지형 단면 · VNAV
// (간이 HTAWS · 따라가기 · 가운데 좌표 · HDG↑ 모서리 · 레인지 링 · 홀딩 진입은 05-gps-map.js)
// index.html 에서 분리한 조각. 클래식 스크립트라 전역 스코프를 공유하므로
// 로드 순서가 곧 실행 순서다. 순서를 바꾸면 동작이 달라진다.
// ─────────────────────────────────────────────────────────────
// ══════════════════════════════════════════════════════
// GPS MODE
// ══════════════════════════════════════════════════════
let gpsMode = false;
let gpsWatchId = null;

let lastGpsMs = 0;
let _gpsRawAltM = null;   // 보정 전 GPS 고도(m) — 고도 보정 화면이 보여 준다
let _gpsLastAcc = null;   // 마지막 위치의 정확도(m)
// ── 고도가 살아 있는가 ──────────────────────────────────────────────
// 기기가 위치만 주고 고도(c.altitude)를 주지 않으면 S.alt 는 지난 세션 · 시뮬레이터에서 남은
// 값 그대로였고, HTAWS · 장애물 · 공역 높이 · MSA 가 그 값으로 '안전' 을 셈했다.
// 이제 고도가 든 위치를 받은 때(_gpsAltAt)를 적고, 마지막 위치에 고도가 있었고 그것이
// ALT_FRESH_MS 안일 때만 고도를 믿는다. startGPS 가 '모름' 으로 시작한다(고도가 든 위치가 와야 참).
const ALT_FRESH_MS = 10000;
let _gpsAltAt = 0;        // 고도가 든 마지막 위치를 받은 때(ms)
let _gpsAltOk = true;     // 마지막 위치에 고도가 들어 있었는가(startGPS 가 false 로 시작한다)
function altValid(now) {
  try {
    if (S.running && !gpsMode) return true;          // 시뮬레이터 고도는 늘 있다
    if (!gpsMode) return false;
    if (!_gpsAltOk) return false;
    return !_gpsAltAt || (now || Date.now()) - _gpsAltAt < ALT_FRESH_MS;
  } catch (e) { return false; }
}

// 비행 중(GPS 살아 있고 30kt 이상)에 끄면 한 번 묻는다 — 위 탭줄 단추 한 번에 GPS · 나침반이 같이 꺼졌다
async function toggleGPS() {
  if (!gpsMode) return startGPS();
  if (gpsFresh(GPS_LIVE_MS) && (S.spd || 0) >= 30) {
    const ok = await uiConfirm('비행 중입니다. GPS 를 끌까요?\n지도 · 계기의 내 위치가 더 바뀌지 않습니다.', { okText: 'GPS 끄기', cancelText: '그대로 두기' });
    if (!ok || !gpsMode) return;
  }
  stopGPS();
}

function startGPS() {
  if (!('geolocation' in navigator)) {
    showGpsError('이 기기에서 GPS를 사용할 수 없습니다');
    return;
  }
  // 보안 컨텍스트(HTTPS/localhost)가 아니면 브라우저가 위치를 차단함
  if (window.isSecureContext === false) {
    showGpsError('보안 연결(HTTPS)에서만 GPS 사용 가능');
    return;
  }
  // 이전 watch가 남아있으면 정리(중복 방지)
  if (gpsWatchId !== null) { try { navigator.geolocation.clearWatch(gpsWatchId); } catch(e){ _swallow(e); } gpsWatchId = null; }
  // 손으로 켠 것이라면 지난번 거부 기록은 지운다(권한을 다시 물을 기회를 준다)
  appStore.del('gpsDenied');
  try { if (typeof drReset === 'function') drReset(); } catch(e) { _swallow(e); }

  // 즉시 GPS 모드로 전환(시뮬레이션 물리와 충돌 방지) + '위치 확인 중' 표시
  gpsMode = true;
  lastGpsMs = 0;
  _gpsPrev = null;
  // 고도는 '모름' 에서 시작한다 — 지난 세션 · 시뮬레이터에서 남은 S.alt 를 믿지 않는다
  _gpsAltOk = false; _gpsAltAt = 0;
  // 나침반 보정은 이번 비행에서 다시 잡는다
  _hdgBias = 0; _hdgBiasSet = false; _hdgSrc = null;
  _devHdgHasAbs = false; _devHdgRel = null;
  startDevOrientation();   // 저속(10kt 미만) 헤딩용 기기 나침반(권한은 이 제스처에서 요청)
  updateGpsBtn();
  const status = document.getElementById('gps-status');
  if (status) { status.style.display = 'block'; status.innerHTML = '📡 위치 확인 중…'; }

  // maximumAge 3초: OS가 최근 위치를 재사용하게 해 GPS 칩 부하·발열 완화
  const onPos = pos => {
    if (!gpsMode) return;          // 그 사이 GPS를 껐다면 무시
    lastGpsMs = Date.now();
    applyGPS(pos);
  };

  // ① 첫 위치는 one-shot으로 빠르게 획득(watch가 늦게 뜨는 문제 완화)
  //    첫 시도는 timeout을 둬서 권한 거부 시 즉시 안내(gpsError에서 code 1만 치명적 처리)
  navigator.geolocation.getCurrentPosition(
    onPos, gpsError,
    { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
  );

  _gpsStartAt = Date.now(); _gpsRearmAt = 0;
  _gpsArm();
}

// ② 이후 연속 갱신은 watch로(3초 스로틀)
//    watch에는 timeout을 주지 않는다 — 신호가 잠깐 끊겨도 spurious TIMEOUT으로
//    GPS가 꺼지지 않도록(신호가 돌아오면 자동 재개)
function _gpsArm() {
  gpsWatchId = navigator.geolocation.watchPosition(
    pos => {
      if (!gpsMode) return;
      const now = Date.now();
      if (now - lastGpsMs >= 3000) { lastGpsMs = now; applyGPS(pos); }
    },
    gpsError,
    { enableHighAccuracy: true, maximumAge: 3000 }
  );
}

// 조용히 멈춘 GPS 다시 걸기 — 안드로이드는 앱이 뒤로 갔다 오거나 화면이 꺼졌다 켜지면 watch 가
// 오류 없이 위치를 그만 보내기도 한다. 종전에는 추측항법이 다 닳도록 조종사가 GPS 를 껐다 켜야 했다.
// 화면이 보이는 동안 GPS_REARM_MS 넘게 위치가 없으면 watch 를 새로 건다(상태 · 보정은 그대로).
const GPS_REARM_MS = 20000;
let _gpsStartAt = 0, _gpsRearmAt = 0, gpsRearms = 0;
function gpsRearm(now) {
  if (!gpsMode || !('geolocation' in navigator)) return false;
  if (gpsWatchId !== null) { try { navigator.geolocation.clearWatch(gpsWatchId); } catch (e) { _swallow(e); } gpsWatchId = null; }
  _gpsRearmAt = now || Date.now(); gpsRearms++;
  _gpsArm();
  return true;
}
function gpsRearmCheck(now, quietMs) {
  now = now || Date.now();
  if (!gpsMode || appHidden()) return false;
  const since = Math.max(lastGpsMs || 0, _gpsStartAt, _gpsRearmAt);
  return now - since > (quietMs || GPS_REARM_MS) ? gpsRearm(now) : false;
}
appEvery('gpsRearm', 5000, gpsRearmCheck);
// 앱이 다시 보이면 곧장 본다(5초 넘게 비었으면 다시 건다)
document.addEventListener('visibilitychange', () => { if (!document.hidden) gpsRearmCheck(Date.now(), 5000); });

function stopGPS() {
  if (gpsWatchId !== null) { navigator.geolocation.clearWatch(gpsWatchId); gpsWatchId = null; }
  gpsMode = false;
  _gpsPrev = null;
  stopDevOrientation();
  updateGpsBtn();
  try { if (typeof drReset === 'function') drReset(); } catch(e) { _swallow(e); }
  // 마지막으로 측정된 값을 그대로 두고 GPS 표시만 내린다 — 측정한 적 없는 숫자를 계기에 넣지 않는다.
}

let _gpsPrev = null;   // 직전 GPS 위치(속도·방위각 산출용)

// ── 기기 방향(나침반·자이로) ──────────────────────────────────────
// 헤딩은 저속에서만 나침반을 쓴다. 기준은 20km/h — 그보다 느리면 GPS 항적이
// 방향을 못 잡는다(제자리에서 도는 동안에도 항적은 한 점이다).
const HDG_DEV_KMH = 20;                          // 이보다 느리면 항적을 못 믿는다
const KMH_PER_KT  = 1.852;
const HDG_DEV_KT  = HDG_DEV_KMH / KMH_PER_KT;    // ≈ 10.8kt
let _devHdg = null, _devHdgBound = false, _devHdgLastApply = 0;
let _devHdgAt = 0;                               // 마지막 나침반 값이 들어온 시각

// ── 헤딩 — 나침반으로 돌리고 GPS 항적으로 맞춘다(HYBRID) ─────────
// 종전에는 20km/h 를 경계로 둘 중 하나만 썼다. 그 위에서는 GPS 항적만 썼는데,
// 위치는 3초에 한 번 들어오므로 나침반 카드가 3초마다 뚝뚝 끊겨 돌았다.
// (게다가 발열을 줄이려고 그 속도에서는 나침반 센서를 아예 놓아 버렸다)
//
// 이제 둘을 함께 쓴다.
//   · 화면에서 도는 것은 늘 기기 나침반이다 — 센서가 초당 수십 번 들어오므로
//     움직임이 이어진다.
//   · GPS 가 들어올 때마다 항적과 지금 표시의 차이를 재서 보정값(_hdgBias)에
//     조금씩 반영한다. 나침반이 거치 각도나 자기 간섭으로 틀어져 있어도
//     몇 번의 갱신을 거치며 항적 쪽으로 맞춰진다.
//   · 나침반이 없거나(권한 거부·미탑재·데스크톱) 값이 끊기면 종전처럼
//     항적을 그대로 쓴다 — 끊겨 보여도 없는 것보다 낫다.
//
// 한 번에 다 맞추지 않고 조금씩(GAIN) 맞추는 이유: GPS 항적은 저속·다중경로
// 에서 크게 튄다. 한 번 튄 값에 화면을 통째로 끌려가게 두면 종전보다 나쁘다.
const HDG_BIAS_GAIN     = 0.25;   // GPS 한 번에 오차의 1/4 을 반영한다
const HDG_BIAS_MAX_STEP = 20;     // 한 번에 이보다 크게는 안 돌린다(튀는 항적 방어)
const HDG_SMOOTH        = 0.35;   // 화면 헤딩이 목표를 따라가는 비율(센서 한 번당)
const HDG_DEV_STALE_MS  = 2000;   // 이만큼 나침반이 조용하면 없는 것으로 친다
let _hdgBias = 0;                 // 나침반 → 항적 보정값(°)
let _hdgBiasSet = false;          // 항적으로 한 번이라도 맞춰 봤는가
let _hdgSrc  = null;              // 'HYBRID' | 'DEV' | 'GPS' | null — 무엇으로 그리는가
let _devHdgHasAbs = false;        // 북쪽을 아는 값을 받은 적이 있는가
let _devHdgRel = null;            // 아직 못 쓰는 상대 방위(맞춰지면 쓴다)

function _devHdgFresh() {
  return _devHdg !== null && (Date.now() - _devHdgAt) < HDG_DEV_STALE_MS;
}

// 화면 헤딩을 목표로 조금씩 옮긴다. 센서는 자주 들어오므로 한 번에 다 옮기면
// 값의 떨림이 그대로 카드의 떨림이 된다.
function _hdgGlide(target) {
  const t = normA(target);
  S.hdg = (typeof S.hdg !== 'number' || isNaN(S.hdg))
    ? t : normA(S.hdg + normAS(t - S.hdg) * HDG_SMOOTH);
  if (!ahrsOn) S.bnk = 0;              // 자세를 보이는 중이면 롤을 지우지 않는다
}

// ── 자세(AHRS) — 기기 기울기로 피치·롤을 보인다 ──────────────────
// 우리에겐 자세 센서가 따로 없다. 기기 자체의 기울기를 쓰되, 거치 각도가
// 저마다 다르므로 "지금이 수평" 을 사용자가 정해 줘야 한다(AHRS 버튼).
// 그 순간의 기울기를 기준점으로 잡고, 그 뒤로는 거기서 얼마나 벗어났는지를
// 피치·롤로 보인다. 기준을 잡기 전에는 계기를 수평으로 둔다 — 근거 없는
// 자세를 그리느니 아무것도 그리지 않는다.
let ahrsOn = false;              // 자세 시현 중인가
let ahrsRef = null;              // { pitch, roll } — 수평으로 삼은 기울기
let _devTilt = null;             // 지금 기기 기울기(화면 방향 보정 후)
const AHRS_PIT_MAX = 30, AHRS_BNK_MAX = 60;

// beta/gamma 는 기기를 세로로 들었을 때 기준이다. 가로로 눕히면 두 축이
// 뒤바뀌므로 화면 회전각으로 풀어 준다.
function _tiltFromEvent(e) {
  if (e.beta === null || e.gamma === null || isNaN(e.beta) || isNaN(e.gamma)) return null;
  let a = 0;
  try {
    a = (screen.orientation && typeof screen.orientation.angle === 'number')
      ? screen.orientation.angle
      : (typeof window.orientation === 'number' ? window.orientation : 0);
  } catch (err) { _swallow(err); }
  a = ((a % 360) + 360) % 360;
  const b = e.beta, g = e.gamma;
  if (a === 90)  return { pitch: -g, roll:  b };
  if (a === 180) return { pitch: -b, roll: -g };
  if (a === 270) return { pitch:  g, roll: -b };
  return { pitch: b, roll: g };
}

// AHRS 버튼 — 누른 자세를 수평으로 삼는다. 켜져 있을 때 다시 누르면 끈다.
function toggleAhrs() {
  if (ahrsOn) { ahrsOn = false; ahrsRef = null; S.pit = 0; S.bnk = 0; updateAhrsBtn(); return; }
  startDevOrientation();                 // 권한이 없으면 이 제스처에서 받는다
  if (!_devTilt) {
    // 아직 센서 값이 한 번도 안 들어왔다. 들어오는 대로 기준을 잡는다.
    ahrsOn = true; ahrsRef = null; updateAhrsBtn();
    return;
  }
  ahrsRef = { pitch: _devTilt.pitch, roll: _devTilt.roll };
  ahrsOn = true;
  updateAhrsBtn();
}
function updateAhrsBtn() {
  // 버튼은 맨 위 탭바에 있다(#phone-ahrs-btn). 켜짐은 'on' — GPS('active')와 같은 점등이 되게 'active' 도 함께 단다
  // (종전에는 16-iconui 의 감시자가 'on' 을 보고 'active' 를 따라 달았다)
  ['phone-ahrs-btn'].forEach(id => {
    const b = document.getElementById(id);
    if (!b) return;
    b.classList.toggle('on', ahrsOn);
    b.classList.toggle('active', ahrsOn);
    b.title = ahrsOn ? '자세 시현 중 — 다시 누르면 끕니다(누른 자세가 수평 기준)'
                     : '지금 기기 자세를 수평으로 잡고 피치·롤을 보입니다';
  });
}

function _onDevOrientation(e, absoluteEvt) {
  // ── 자세 ──
  const t = _tiltFromEvent(e);
  if (t) {
    _devTilt = t;
    if (ahrsOn) {
      if (!ahrsRef) ahrsRef = { pitch: t.pitch, roll: t.roll };   // 첫 값으로 기준을 잡는다
      const cl = (v, m) => Math.max(-m, Math.min(m, v));
      S.pit = cl(t.pitch - ahrsRef.pitch, AHRS_PIT_MAX);
      S.bnk = cl(normAS(t.roll - ahrsRef.roll), AHRS_BNK_MAX);
    }
  }
  // ── 방위 ──
  // 아이폰은 deviceorientation 이 webkitCompassHeading(진북 기준)을 함께 준다.
  // 안드로이드(갤럭시)는 그 값이 없고, deviceorientation 의 absolute 도 false 다
  // — 그 이벤트는 '켤 때의 자세' 기준이라 북쪽을 모른다. 북쪽을 아는 값은
  // 별도 이벤트인 deviceorientationabsolute 로 온다.
  // 종전에는 그 이벤트를 듣지 않아, 갤럭시에서 h 가 늘 null 이었다. 기울기는
  // 위에서 이미 처리한 뒤라 자세계만 움직이고 HDG 는 멈춰 있었다.
  const hh = _headingFromEvent(e, absoluteEvt);
  if (hh === null) return;
  // 절대 방위를 한 번이라도 받았으면 상대값은 더 보지 않는다(섞이면 튄다)
  if (hh.abs) {
    // 상대값의 0 도를 맞추느라 잡아 둔 보정은 절대 방위에는 맞지 않는다 — 처음부터 다시 맞춘다
    if (!_devHdgHasAbs && _hdgBiasSet) { _hdgBias = 0; _hdgBiasSet = false; }
    _devHdgHasAbs = true;
  }
  else if (_devHdgHasAbs) return;
  // 상대값은 0 도가 '앱을 켠 그때의 방향' 이라 그대로는 방위가 아니다.
  // GPS 항적으로 한 번이라도 맞춰진 뒤에야 쓴다 — 그때부터는 보정값(_hdgBias)이
  // 그 임의의 0 도를 북쪽으로 옮겨 준다.
  else if (!_hdgBiasSet) { _devHdgRel = hh.h; return; }

  _devHdg = hh.h;
  _devHdgAt = Date.now();
  // 속도와 상관없이 나침반이 화면을 돌린다(0.1초 스로틀). GPS 는 이 값을
  // 항적 쪽으로 맞추는 데만 쓴다 — applyGPS 의 _hdgBias.
  if (gpsMode && _devHdgAt - _devHdgLastApply > 100) {
    _devHdgLastApply = _devHdgAt;
    _hdgSrc = _hdgSrc === 'HYBRID' ? 'HYBRID' : 'DEV';
    _hdgGlide(_devHdg + _hdgBias);
  }
}
// 이벤트에서 방위를 뽑는다 — { h, abs } · 없으면 null
//   abs=true  북쪽을 아는 값(아이폰의 나침반, deviceorientationabsolute)
//   abs=false 켤 때의 자세가 0 도인 상대값(안드로이드의 deviceorientation)
//   S.hdg 는 진북 기준이다. 북쪽을 아는 나침반 값은 둘 다 '자북' 기준이라(아이폰의
//   webkitCompassHeading 은 애플 문서대로 자북, 안드로이드의 절대 방향도 지자기 센서 값)
//   toTrue 로 진북으로 바꿔 넣는다. 종전에는 그대로 진북으로 써서, 화면(toMag(S.hdg))에서
//   편차가 한 번 더 빠졌다(한국 약 9°). 상대값은 0 도가 임의라 GPS 항적(진북)으로 맞추는
//   보정(_hdgBias)이 기준을 정하므로 바꾸지 않는다.
function _headingFromEvent(e, absoluteEvt) {
  if (typeof e.webkitCompassHeading === 'number' && !isNaN(e.webkitCompassHeading)) {
    return { h: toTrue(normA(e.webkitCompassHeading)), abs: true };   // iOS: 자북 기준 시계방향 → 진북
  }
  if (e.alpha === null || e.alpha === undefined || isNaN(e.alpha)) return null;
  const abs = absoluteEvt === true || e.absolute === true;
  const h = normA(360 - e.alpha);                                     // alpha(반시계) → 방위
  return { h: abs ? toTrue(h) : h, abs };
}
// 절대 방위 이벤트(안드로이드) — 같은 처리로 넘긴다
function _onDevOrientationAbs(e) { _onDevOrientation(e, true); }

function startDevOrientation() {
  if (_devHdgBound) return;
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function') {
      // iOS 13+: 사용자 제스처(GPS 버튼) 안에서 권한 요청
      DeviceOrientationEvent.requestPermission()
        .then(res => { if (res === 'granted') _bindDevOrientation(); })
        .catch(() => {});
    } else {
      _bindDevOrientation();
    }
  } catch(e) { _swallow(e); }
}
// 둘 다 듣는다. 아이폰은 deviceorientation 에 나침반이 실려 오고, 안드로이드는
// deviceorientationabsolute 에만 북쪽이 실린다 — 어느 쪽이 오든 받으려면 둘 다
// 걸어 두어야 한다. (기울기는 두 이벤트가 같은 값을 주므로 어느 쪽이든 된다)
function _bindDevOrientation() {
  if (_devHdgBound) return;
  window.addEventListener('deviceorientation', _onDevOrientation);
  if ('ondeviceorientationabsolute' in window) {
    window.addEventListener('deviceorientationabsolute', _onDevOrientationAbs);
  }
  _devHdgBound = true;
}
function stopDevOrientation() {
  if (_devHdgBound) {
    window.removeEventListener('deviceorientation', _onDevOrientation);
    window.removeEventListener('deviceorientationabsolute', _onDevOrientationAbs);
    _devHdgBound = false;
  }
  _devHdg = null; _devHdgRel = null; _devHdgHasAbs = false;
}
// 종전에는 발열을 줄이려고 12kt 를 넘으면 나침반 이벤트를 놓았다. 그런데
// 헤딩을 나침반으로 돌리게 된 지금은 그 속도야말로 센서가 있어야 하는 구간이다
// (놓으면 다시 3초마다 끊긴다). GPS 를 켠 동안에는 계속 붙들어 둔다 — 발열은
// 값을 반영하는 쪽을 0.1초로 스로틀해 던다.
function _devHdgAuto() {
  if (!gpsMode) return;
  if (!_devHdgBound) {
    window.addEventListener('deviceorientation', _onDevOrientation);
    _devHdgBound = true;
  }
}

function applyGPS(pos) {
  const c = pos.coords;
  const nowMs = pos.timestamp || Date.now();
  const lat = c.latitude, lon = c.longitude;

  // ── 속도 ── 기기 제공값 우선, 없으면 이전 위치로부터 계산
  let spdKt = null;
  if (c.speed !== null && !isNaN(c.speed) && c.speed >= 0) {
    spdKt = c.speed * 1.94384;                       // m/s → kt
  } else if (_gpsPrev) {
    const dtH = (nowMs - _gpsPrev.ms) / 3600000;
    if (dtH > 0) spdKt = distance(_gpsPrev.lat, _gpsPrev.lon, lat, lon) / dtH;
  }
  if (spdKt !== null) {
    S.spd = Math.max(0, Math.round(spdKt));
    // 자세는 AHRS(기기 자이로)가 맡는다. 꺼져 있으면 수평으로 둔다 —
    // 속도에서 피치를 지어내던 종전 방식은 없는 정보를 있는 척하는 것이다.
    if (!ahrsOn) { S.pit = 0; S.bnk = 0; }
  }
  _devHdgAuto();   // 나침반 이벤트를 붙들어 둔다(헤딩이 이 값으로 돈다)

  // ── 방위각 ──
  // 항적(track) — GPS 가 줄 때만 있는 값이다. 화면에 곧장 꽂지 않는다.
  let track = null;
  if (c.heading !== null && !isNaN(c.heading) && (c.speed == null || c.speed > 0.5)) {
    track = c.heading;                                // GPS 가 계산해 준 항적
  } else if (_gpsPrev) {
    const dNM = distance(_gpsPrev.lat, _gpsPrev.lon, lat, lon);
    if (dNM > 0.0027) track = bearing(_gpsPrev.lat, _gpsPrev.lon, lat, lon);  // ~5m 이상 이동
  }
  // 항적은 20km/h 는 넘어야 뜻이 있다. 그보다 느리면 제자리에서 도는 동안에도
  // 항적은 한 점이라 방향을 못 잡는다.
  const trackOk = track !== null && spdKt !== null && spdKt >= HDG_DEV_KT;

  if (_devHdgFresh()) {
    // 나침반이 살아 있다 — 화면은 그쪽(_onDevOrientation)이 계속 돌리고,
    // 여기서는 항적과의 차이를 보정값에 조금씩 실어 준다.
    if (trackOk) {
      const err  = normAS(track - normA(_devHdg + _hdgBias));
      const step = Math.max(-HDG_BIAS_MAX_STEP,
                            Math.min(HDG_BIAS_MAX_STEP, err * HDG_BIAS_GAIN));
      _hdgBias = normA(_hdgBias + step);
      _hdgBiasSet = true;
      _hdgSrc = 'HYBRID';
    } else if (_hdgSrc !== 'HYBRID') {
      _hdgSrc = 'DEV';
    }
    _hdgGlide(_devHdg + _hdgBias);
  } else if (track !== null) {
    // 나침반의 절대 방위가 없다 — 항적을 그대로 쓴다(3초마다 끊긴다).
    // 다만 상대 방위(안드로이드의 deviceorientation)라도 들어오고 있다면,
    // 그 임의의 0 도를 지금 항적에 맞춰 두면 다음 값부터는 그것으로 돌릴 수 있다.
    if (trackOk && _devHdgRel !== null && !_devHdgHasAbs) {
      _hdgBias = normA(track - _devHdgRel);
      _hdgBiasSet = true;
    }
    _hdgSrc = 'GPS';
    S.hdg = normA(track);
    if (!ahrsOn) S.bnk = 0;
  }

  // ── 고도 ── GPS 고도(m) → ft
  const hasAlt = c.altitude != null && !isNaN(c.altitude);
  _gpsAltOk = hasAlt;
  if (hasAlt) {
    _gpsAltAt = Date.now();
    // 브라우저가 주는 고도는 대개 타원체 기준이다 — 해면 기준으로 고친다(13-gpsalt.js)
    _gpsRawAltM = c.altitude;
    const mslM = typeof gpsAltMsl === 'function' ? gpsAltMsl(c.altitude, lat, lon) : c.altitude;
    const altFt = Math.max(0, Math.round(mslM * 3.28084));
    // 승강률 — 두 측정 사이의 고도차로 낸다. GPS 고도는 수평위치보다 훨씬 거칠어
    // 그대로 쓰면 바늘이 널뛴다. 지수평활(0.3)로 눌러 읽을 수 있게 만든다.
    if (_gpsPrev && typeof _gpsPrev.alt === 'number') {
      const dtMin = (nowMs - _gpsPrev.ms) / 60000;
      if (dtMin > 0.01) {                       // 0.6초보다 짧은 간격은 쓰지 않는다
        const raw = (altFt - _gpsPrev.alt) / dtMin;
        S.vs = Math.max(-3000, Math.min(3000, Math.round(S.vs * 0.7 + raw * 0.3)));
      }
    }
    S.alt = altFt;
  }

  S.lat = lat; S.lon = lon;
  _gpsPrev = { lat, lon, ms: nowMs, alt: hasAlt ? S.alt : null };

  trailPush(S.lat, S.lon);   // 지나온 자리(05-gps-map)
  leafMap.setView([S.lat, S.lon]);
  updateAcOnMap();
  updateNav();
  // Status overlay (좌표 + 속도/고도/방위 요약)
  const acc = c.accuracy ? c.accuracy.toFixed(0) + 'm' : '--';
  _gpsLastAcc = Number.isFinite(c.accuracy) ? c.accuracy : null;   // 진단 화면용
  // 측정값이 돌아왔으니 추측항법(DR) 경고는 걷는다
  try { if (typeof drReset === 'function') drReset(); } catch(e) { _swallow(e); }
  const _st = document.getElementById('gps-status');
  _st.style.borderColor = ''; _st.style.color = '';
  // 지도 오른쪽 아래 묶음(#map-dock)의 좌표 한 줄. 속도·고도·방위는 위 정보 줄로
  // 옮겼다(15-mapui.js) — 여기는 관제에 불러 줄 좌표와 오차만 둔다.
  // 좌표 한 벌은 가운뎃점(·) 자리에서만 접힌다(gs-part, index.html).
  const _gsH = `${_gsPart('● ' + coordFmt(S.lat, S.lon))} · ${_gsPart('±' + acc)}`;
  if (_st.innerHTML !== _gsH) _st.innerHTML = _gsH;
}

// GPS 상태줄에서 접히면 안 되는 덩이 하나. 좌표는 한 벌이 붙어 있어야 읽힌다.
function _gsPart(txt) { return `<span class="gs-part">${txt}</span>`; }

// 좌표 표기(coordFmt — 설정한 좌표 체계)는 02-math 의 '좌표' 한 곳에 있다.

function showGpsError(msg) {
  // GPS 버튼은 맨 위 탭바에 있다(#phone-gps-btn). 지도 툴바의 것(#gps-btn)은
  // 내렸지만, 시뮬 모드 마크업이 남아 있을 수 있어 있으면 함께 물들인다.
  const status = document.getElementById('gps-status');
  ['phone-gps-btn', 'gps-btn'].forEach(id => {
    const btn = document.getElementById(id);
    if (!btn) return;
    if (typeof tabLabel === 'function' && id === 'phone-gps-btn') tabLabel(btn, 'warn', 'GPS'); else btn.textContent = '⚠ GPS';
    btn.classList.remove('active');
    btn.style.borderColor = '#aa3322';
    btn.style.color = '#ff6655';
  });
  status.style.display = 'block';
  status.style.borderColor = '#aa3322';
  status.style.color = '#ff7766';
  status.innerHTML = '⚠ ' + msg;
}

function gpsError(err) {
  // 권한 거부(code 1)만 치명적 → GPS 종료 후 안내
  if (err && err.code === 1) {
    // 거부한 사실을 적어 둔다. 켤 때마다 자동으로 다시 물으면 성가시기 때문이다
    // (GPS 버튼을 직접 누르면 그 기록은 지워지고 다시 요청한다).
    appStore.setStr('gpsDenied', '1');
    // 기기에 맞는 길로 안내한다(쓰는 기기는 대개 안드로이드다 — 예전 글은 아이폰 Safari 기준이었다)
    showGpsError(uiIsIOS() ? '위치 권한이 거부되었습니다<br>설정 → Safari(브라우저) → 위치 → 허용 → GPS 단추를 다시 누르세요'
      : '위치 권한이 거부되었습니다<br>주소창 🔒(설치한 앱은 앱 정보) → 권한 → 위치 → 허용 → GPS 단추를 다시 누르세요');
    stopGPS();
    return;
  }
  // 위치 불가(2)·시간 초과(3)는 일시적일 수 있음 → 감시는 유지하고 대기 안내만
  if (!gpsMode) return;
  const status = document.getElementById('gps-status');
  if (status) {
    status.style.display = 'block';
    status.style.borderColor = '';
    status.style.color = '';
    status.innerHTML = (err && err.code === 3)
      ? '📡 위치 신호 대기 중… (하늘이 트인 곳에서 더 잘 잡힙니다)'
      : '📡 위치 확인 중… (신호 불안정, 재시도)';
  }
}

function updateGpsBtn() {
  acDragSync();
  const status = document.getElementById('gps-status');
  // 같은 스위치가 두 자리에 있다 — 지도 툴바(#gps-btn)와 맨 위 탭바
  // (#phone-gps-btn). 어느 쪽을 눌러도 둘 다 같은 모습이어야 한다.
  ['gps-btn', 'phone-gps-btn'].forEach(id => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.style.borderColor = '';
    btn.style.color = '';
    // 글자는 그대로, 색상(.active)만 바뀐다 → 높이 불변. 탭바 것은 아이콘 + 점등 표시(16-iconui.js)
    if (typeof tabLabel === 'function' && id === 'phone-gps-btn') tabLabel(btn, 'gps', 'GPS'); else btn.textContent = 'GPS';
    btn.classList.toggle('active', gpsMode);
  });
  if (status) {
    status.style.borderColor = '';
    status.style.color = '';
    status.style.display = gpsMode ? 'block' : 'none';
  }
}

// ── HDG-UP absolute-direction pan ──
// When HDG-UP is active, Leaflet dragging is disabled (toggleMapOrient).
// We handle panning manually: rotate the screen drag vector by the current heading
// so dragging right always shows content to the visual right (absolute, not heading-relative).
// 처음 닿은 손가락(pointerId) 하나만 따라간다 — 두 손가락(핀치)의 둘째 손가락이
// 끼어들면 두 자리 사이를 오가며 지도가 튀었다. 둘째 손가락이 닿으면 끌기를 멈춘다. 손을 떼거나(pointerup) 브라우저가
// 터치를 가져가면(pointercancel) 듣기를 꼭 풀어 둔다(종전에는 cancel 에서 남아 쌓였다).
let _hdgPanState = null, _hdgPanMoved = false, _hdgPanEnd = null;
leafMap.getContainer().addEventListener('pointerdown', e => {
  if (!mapHdgUp) return;
  if (_hdgPanState) {
    const second = e.pointerId !== _hdgPanState.id;
    if (_hdgPanEnd) _hdgPanEnd();   // 둘째 손가락(핀치)이면 끌기를 멈춘다 · 같은 포인터면 놓친 끝을 정리
    if (second) return;             // 핀치는 Leaflet 확대·축소의 몫 — 지도를 끌지 않는다
  }
  if (e.target.closest('.leaflet-marker-icon, .leaflet-control, .leaflet-popup')) return;
  const pid = e.pointerId;
  _hdgPanState = { x: e.clientX, y: e.clientY, id: pid };
  _hdgPanMoved = false;
  const onMove = ev => {
    if (!_hdgPanState || ev.pointerId !== pid) return;
    const dx = ev.clientX - _hdgPanState.x, dy = ev.clientY - _hdgPanState.y;
    _hdgPanState = { x: ev.clientX, y: ev.clientY, id: pid };
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    _hdgPanMoved = true;
    // 화면 드래그 벡터를 heading 각도로 회전해 Leaflet 내부 좌표로 변환.
    // CSS rotate(-heading)의 역변환(+heading 회전)만 하면 된다 — 확대가 없으므로
    // 화면 1px 이 지도 1px 이다(종전에는 scale(1.42) 를 나눠 줘야 했다).
    // panBy에 음수 부호: 손가락이 닿은 지점의 지도 내용이 손가락을 따라오게 함.
    const θ = S.hdg * D2R;
    const dxL = dx * Math.cos(θ) - dy * Math.sin(θ);
    const dyL = dx * Math.sin(θ) + dy * Math.cos(θ);
    leafMap.panBy([-dxL, -dyL], { animate: false });
  };
  const onEnd = ev => {
    if (ev && ev.pointerId !== pid) return;      // 다른 손가락이 떨어진 것은 상관없다
    _hdgPanState = null; _hdgPanEnd = null;
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', onEnd);
    document.removeEventListener('pointercancel', onEnd);
  };
  _hdgPanEnd = onEnd;
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', onEnd);
  document.addEventListener('pointercancel', onEnd);
});
// Suppress the map click event that fires after a pan drag
leafMap.getContainer().addEventListener('click', e => {
  if (_hdgPanMoved) { _hdgPanMoved = false; e.stopImmediatePropagation(); }
}, true);

let trailLine = L.polyline([],{color:'#00ff88',weight:1.5,opacity:0.65}).addTo(leafMap);
// 비행계획 경로 — 노랑. 종전의 파랑은 위성지도(바다·숲의 짙은 청록)에 묻혀 잘
// 보이지 않았다. 밝은 땅(논·모래·눈) 위에서도 묻히지 않게 아래에 옅은 검은 테를
// 깐다. 홀딩(#ffcc44)·절차 미리보기(#ffd54f)의 호박색과 갈리도록 더 맑은 노랑을 쓴다.
const ROUTE_COLOR = '#ffee00';
let routeCasing = L.polyline([],{color:'#000',weight:4.5,opacity:0.35,interactive:false}).addTo(leafMap);
let routeLine = L.polyline([],{color:ROUTE_COLOR,weight:2.5,dashArray:'8 5',opacity:0.95,interactive:false}).addTo(leafMap);
// Direct-To 구간 — 지금 자리 → 활성 지점. 계획 선은 지점끼리만 잇기 때문에, 빈 계획에 D→ 로 한 점만
// 넣으면 지도에 아무 선도 없었다(05-gps-map updateDtoLine). 계획 선과 같은 모양으로 긋는다.
let dtoCasing = L.polyline([],{color:'#000',weight:4.5,opacity:0.35,interactive:false}).addTo(leafMap);
let dtoLine   = L.polyline([],{color:ROUTE_COLOR,weight:2.5,dashArray:'8 5',opacity:0.95,interactive:false,className:'dto-leg'}).addTo(leafMap);
let holdLine  = L.polyline([],{color:'#ffcc44',weight:2,opacity:0.9}).addTo(leafMap);

// ── 속도 벡터 (헤딩 방향 붉은 화살표, 1분 예상위치 길이·최대 130kt) ──
// 화살촉은 HSI 코스/BRG 니들과 같은 '채워진 삼각형' 스타일
let spdVecLine = L.polyline([], {color:'#ff1744', weight:2.5, opacity:0.95}).addTo(leafMap);
let spdVecHead = L.polygon([],  {color:'#ff1744', weight:1, fillColor:'#ff1744', fillOpacity:1, opacity:1}).addTo(leafMap);


function updateSpeedVector(P) {
  // 1분 예상위치 — 지상속도 · 침로 그대로 직선(130kt 상한). P: 보일 자리(32-smooth) — 없으면 S
  P = P || { lat: S.lat, lon: S.lon, hdg: S.hdg };
  const gs = Math.min(Math.max(S.spd || 0, 0), 130);
  const totalNM = gs / 60;
  if (gs < 3) {   // 사실상 정지 → 숨김
    spdVecLine.setLatLngs([]);
    spdVecHead.setLatLngs([]);
    return;
  }
  const lastTrk = normA(P.hdg || 0);
  const pts = [[P.lat, P.lon], destPoint(P.lat, P.lon, lastTrk, totalNM)];

  // 화살촉(채워진 삼각형): 궤적 끝점, 마지막 진행방향 기준 (HSI 니들 스타일)
  const tip = pts[pts.length - 1];
  const headLen = Math.max(totalNM * 0.022, 0.007);
  const base = destPoint(tip[0], tip[1], normA(lastTrk + 180), headLen);
  const halfW = headLen * 0.45;
  const hb1 = destPoint(base[0], base[1], normA(lastTrk + 90), halfW);
  const hb2 = destPoint(base[0], base[1], normA(lastTrk - 90), halfW);
  spdVecHead.setLatLngs([tip, hb1, hb2]);
  pts[pts.length - 1] = base;   // 샤프트는 삼각형 밑변까지
  spdVecLine.setLatLngs(pts);
}

// ── 지형 높이(Terrarium DEM) 타일 — 한 곳에서 받고 둔다 ──
// 지형 단면(T-CUT) · TAWS · 3D 높이 · MSA(z11), 지형 색칠(z≤12), 길게 누른 자리 표고(z14)가 함께 쓴다.
// 종전에는 세 벌이 따로 받아 같은 타일을 두세 번 받았고, 지형 단면 칸은 한도 없이 RGBA 로 쌓였다.
// 칸마다 높이(m)를 Int16Array(256×256)로 풀어 둔다(elev = R*256+G+B/256-32768 → 정수 m, -500 ~ 9000).
// tiles[key] — Int16Array | null(받지 못함 — 31-view3d 가 '받지 못함' 으로 읽는다) · 없으면 아직 받지 않음.
// 받지 못하면 fail[key] = { fail: 처음 실패한 때, n: 실패 횟수, retry: 다시 받을 때 } — 1분 뒤부터(실패할수록 두 배,
// 15분까지) 다시 받는다. 다시 받는 동안에도 '모름'(null)이다. 가진 칸이 DEM_KEEP 을 넘으면 오래 넣은 것부터 버린다.
// n — 가진 칸 수 · seq — 받기가 끝난(받음 · 못 받음) 횟수(3D 가 새 칸이 들어왔는지 본다)
const _TC = { z: 11, tiles: {}, pend: {}, fail: {}, n: 0, seq: 0 };
const TC_RETRY_MS = 60000, TC_RETRY_MAX_MS = 15 * 60000, DEM_KEEP = 160, DEM_FETCH_MS = 10000;
function _tcKeyXY(lat, lon, z) {
  z = z || _TC.z;
  const t = tileXY(lat, lon, z), tx = Math.floor(t.x), ty = Math.floor(t.y);
  return { key: z + '/' + tx + '/' + ty, tx, ty, xf: t.x, yf: t.y };
}
// 칸의 높이(Int16Array) — 아직 없거나 받지 못했으면 null(받기를 걸어 둔다 · 실패했으면 때가 되면 다시)
function _tcTile(key) {
  const t = _TC.tiles[key];
  if (t) return t;
  if (t === undefined || !_TC.fail[key] || Date.now() >= _TC.fail[key].retry) demTileGet(key);
  return null;
}
// 한 점의 지형 높이(m, 칸 z11) — 모르면 null
function _tcElev(lat, lon) {
  const k = _tcKeyXY(lat, lon);
  const t = _tcTile(k.key);
  if (!t) return null;
  const px = Math.min(255, Math.floor((k.xf - k.tx) * 256));
  const py = Math.min(255, Math.floor((k.yf - k.ty) * 256));
  return t[py * 256 + px];
}
// 칸 받기 — Promise<Int16Array | null>. 받는 중이면 그 약속을, 받지 못했고 아직 다시 받을 때가 아니면 null.
function demTileGet(key) {
  const have = _TC.tiles[key];
  if (have) return Promise.resolve(have);
  if (_TC.pend[key]) return _TC.pend[key];
  const f0 = _TC.fail[key];
  if (have === null && f0 && Date.now() < f0.retry) return Promise.resolve(null);
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), DEM_FETCH_MS);
  const p = fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`, { signal: ac.signal })
    .then(async r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const bmp = await createImageBitmap(await r.blob());
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
      try { bmp.close(); } catch (e) { _swallow(e); }   // 그린 뒤 곧바로 놓는다(비트맵 메모리)
      const d = g.getImageData(0, 0, 256, 256).data, arr = new Int16Array(256 * 256);
      for (let i = 0, j = 0; i < arr.length; i++, j += 4) arr[i] = Math.max(-500, Math.min(9000, Math.round(d[j] * 256 + d[j + 1] + d[j + 2] / 256 - 32768)));
      if (!(key in _TC.tiles)) _TC.n++;
      _TC.tiles[key] = arr;
      delete _TC.fail[key];
      if (_TC.n > DEM_KEEP) _demTrim();
      return arr;
    }, e => { throw e; })
    .catch(() => {
      const f = _TC.fail[key], n = f ? (f.n || 1) + 1 : 1, now = Date.now();
      if (!(key in _TC.tiles)) _TC.n++;
      _TC.tiles[key] = null;
      _TC.fail[key] = { fail: f ? f.fail : now, n, retry: now + Math.min(TC_RETRY_MAX_MS, TC_RETRY_MS * 2 ** (n - 1)) };
      return null;
    })
    .finally(() => { clearTimeout(to); delete _TC.pend[key]; _TC.seq++; });
  _TC.pend[key] = p;
  return p;
}
// 가진 칸이 한도를 넘으면 오래 넣은 것부터 90% 까지 덜어 낸다(넣은 차례 = 객체 열쇠 차례)
function _demTrim() {
  const ks = Object.keys(_TC.tiles), drop = ks.length - Math.floor(DEM_KEEP * 0.9);
  for (let i = 0; i < drop; i++) { delete _TC.tiles[ks[i]]; delete _TC.fail[ks[i]]; }
  _TC.n = Object.keys(_TC.tiles).length;
}
// ── VNAV (수직항법) : 타깃 WP까지 거리 기준 입력 각도의 강하/상승선 ──
let vnavActive = false, vnavTgtAlt = 0, vnavAngle = -3;   // angle: 음수=강하
// FT_PER_NM 은 01-state.js 에 있다(DME 경사거리와 같은 값을 쓴다)
function vnavCalc() {
  if (!vnavActive) return null;
  if (S.awp < 0 || S.awp >= S.wps.length) return { err: '활성 웨이포인트(타깃) 없음' };
  const wp = S.wps[S.awp];
  // 경로 거리는 직선거리가 아니라 레그 방향 거리(along-track)를 쓴다.
  // 코스에서 벗어나 있으면 직선거리가 실제 남은 경로보다 길어 강하각이 어긋난다.
  const dDir = distance(S.lat, S.lon, wp.lat, wp.lon);        // NM (직선)
  let d = dDir;
  try {
    const _L = activeCourseLine();
    if (_L) {
      const _x = courseXtk(_L);
      d = Math.sqrt(Math.max(0, dDir * dDir - _x * _x));      // 레그 방향 성분
    }
  } catch(e) { _swallow(e); }
  // 웨이포인트에 VNAV 고도를 넣어 뒀으면 그것이 타깃이다(UTIL 의 전역값보다 우선).
  // 오프셋은 "지점보다 몇 NM 앞에서 그 고도에 닿는가" 이므로 남은 거리에서 뺀다.
  const tgtAlt = Number.isFinite(wp.vnavAlt) ? wp.vnavAlt : vnavTgtAlt;
  const ofs = Number.isFinite(wp.vnavOfs) ? Math.max(0, wp.vnavOfs) : 0;
  d = Math.max(0, d - ofs);
  const slope = Math.tan(Math.abs(vnavAngle) * D2R);
  const sign = vnavAngle < 0 ? 1 : -1;                        // 강하각이면 타깃보다 높은 곳이 경로
  const pathH = d * FT_PER_NM * slope * sign;                 // 타깃 대비 현재 거리에서의 경로 고도차
  const reqAlt = tgtAlt + pathH;                              // 현재 위치에서 경로상 고도
  const dev = S.alt - reqAlt;                                 // +면 경로 위(높음)
  const gs = Math.max(1, groundSpdKt());                      // 실제 지상속도
  const vs = -sign * gs * FT_PER_NM / 60 * slope;             // 유지 수직속도(ft/min)
  const todFromTgt = (S.alt - tgtAlt) / (FT_PER_NM * slope);   // 타깃에서 강하시작점까지 거리
  const todDist = d - todFromTgt;                             // 현재→강하시작(TOD)까지 남은 거리
  return { wp: wp.ident, d, reqAlt, dev, vs, todDist, tgtAlt, ang: vnavAngle, ofs };
}

// VNAV 강하 알림: TOD 10초 전 예고 + Begin Descent
let _vnavAlertState = '';   // '' | 'pre' | 'begin'
function vnavAlertCheck() {
  const el = document.getElementById('vnav-alert');
  if (!el) return;
  const vn = (vnavActive ? vnavCalc() : null);
  // 강하(각도<0)이고 비행 중일 때만
  if (!vn || vn.err || vnavAngle >= 0 || !flyLive()) {
    if (_vnavAlertState) { _vnavAlertState = ''; el.className = ''; el.textContent = ''; }
    return;
  }
  const gs = Math.max(1, groundSpdKt());
  const tToTod = vn.todDist / gs * 3600;   // TOD까지 초
  let st = '';
  if (vn.todDist <= 0.05 && vn.dev > 30) st = 'begin';        // TOD 도달·아직 경로 위 → 강하 시작
  else if (tToTod > 0 && tToTod <= 10 && vn.dev > 30) st = 'pre';   // 10초 전 예고
  if (st !== _vnavAlertState) {
    _vnavAlertState = st;
    if (st === 'pre')  { el.className = 'pre';   el.textContent = 'VNAV — 강하 시작 10초 전'; try { navigator.vibrate && navigator.vibrate(150); } catch(e) { _swallow(e); } }
    else if (st === 'begin') { el.className = 'begin'; el.textContent = 'BEGIN DESCENT — ' + Math.round(vn.vs) + ' fpm'; try { navigator.vibrate && navigator.vibrate([250,100,250]); } catch(e) { _swallow(e); } }
    else { el.className = ''; el.textContent = ''; }
    try { if (st && typeof voiceAlert === 'function') voiceAlert(st === 'pre' ? 'vnav-pre' : 'vnav-begin', { vs: vn.vs }); } catch(e) { _swallow(e); }
  }
}
appEvery('vnavAlert', 1000, vnavAlertCheck, { flying: true });

// VNAV 리드아웃 HTML(실시간 갱신용) — UTIL VNAV 화면에서 재사용
function _vnavReadoutHtml() {
  let vn = null; try { vn = vnavCalc(); } catch(e) { _swallow(e); }
  if (!vnavActive) {
    return `<div style="color:var(--c-text-3);font-size:var(--fs-xs);padding:8px 4px;">타깃 고도와 각도(강하 −, 상승 +)를 입력하고 ENT 하세요. 활성 웨이포인트가 타깃입니다.</div>`;
  }
  if (vn && vn.err) {
    return `<div style="color:#e8a;font-size:11px;padding:8px 4px;">⚠ ${vn.err} — Flight Plan에서 웨이포인트를 활성화하세요.</div>`;
  }
  if (!vn) return '';
  const R = (l, v, c) => `<div style="display:flex;justify-content:space-between;padding:2.5px 6px;border-bottom:1px solid #12212c;">` +
    `<span style="color:#6a8494;font-size:var(--fs-xs);">${l}</span><span style="color:${c||'#dfeaf2'};font-size:12px;font-weight:bold;">${v}</span></div>`;
  const devC = Math.abs(vn.dev) < 100 ? '#4ade80' : (vn.dev > 0 ? '#ffd54f' : '#ff8a65');
  const devTxt = (vn.dev>=0?'+':'') + Math.round(vn.dev) + ' ft ' + (vn.dev>0?'(경로 위)':(vn.dev<0?'(경로 아래)':''));
  return `<div style="border:1px solid #223a4a;border-radius:var(--r-s);background:#08131c;padding:2px 6px;">` +
    R('타깃 WP', vn.wp, '#00e5ff') +
    R('타깃까지 거리', uDist(vn.d)) +
    R('경로상 요구고도(현재)', uAlt(vn.reqAlt), '#9fd0ff') +
    R('편차', devTxt, devC) +
    R('요구 수직속도', Math.round(vn.vs)+' fpm', '#ffb0ea') +
    R('TOD까지', (vn.todDist>0? uDist(vn.todDist)+' 후 강하' : '지금 강하'), '#facc15') +
    `</div>`;
}
// UTIL VNAV 화면이 열려 있으면 리드아웃을 1초마다 실시간 갱신(입력 포커스는 유지) — 열린 화면 한 일(12-flight)에 붙는다
appOn('screen:live', m => {
  if (m === 'UTIL' && typeof utilTab !== 'undefined' && utilTab === 'VNAV') {
    const el = document.getElementById('vnav-readout');
    if (el) { const h = _vnavReadoutHtml(); if (h !== el._vnH) { el._vnH = h; el.innerHTML = h; } }
  }
});

// 전방 지형 단면 — 기수 방향으로 DIST NM 을 N 칸으로 나눠 표고(ft)를 잰다.
// T-CUT 그림과 HTAWS 경보가 같은 값을 쓴다. 표고를 모르는 칸은 0 으로 그리되 miss · gap[i] 로 알린다
// (모르는 땅을 해면으로 보고 '여유 있음' 이라 하지 않게 — tawsCheck 가 TERR N/A 를 띄운다).
// 같은 길 · 같은 지형 자료면 앞서 읽은 높이 — 지형 경보(2초)와 지형 단면이 GPS 위치 사이에 같은 높이를 거듭 읽었다.
// 자료가 바뀌면(받기가 끝남 _TC.seq · 높이 읽기 _tcElev) 다시 읽는다. 모르는 칸이 있으면 두지 않는다(다시 읽어야 받기를 건다).
const _tpMemo = new Map();   // 'N,DIST' → { path, seq, elev, v }
function terrainProfile(N, DIST) {
  const elevs = [], gap = []; let maxFt = 0, miss = 0;
  // 선회 중이면 휘어 갈 길을 따라 본다(13-turn.js lookaheadPath) — 기수 직선은 이미 지나칠 땅이다
  const path = typeof lookaheadPath === 'function' ? lookaheadPath(DIST, N) : null;
  const mk = N + ',' + DIST, m = _tpMemo.get(mk);
  if (path && m && m.path === path && m.seq === _TC.seq && m.elev === _tcElev) return m.v;
  for (let i = 0; i <= N; i++) {
    const p = path ? path[i] : destPoint(S.lat, S.lon, S.hdg, DIST * i / N);
    const e = _tcElev(p[0], p[1]);
    if (e == null) miss++;
    gap.push(e == null);
    const ft = e == null ? 0 : Math.max(0, e) * 3.28084;
    elevs.push(ft); if (ft > maxFt) maxFt = ft;
  }
  const v = { elevs, maxFt, miss, gap };
  if (path && !miss) _tpMemo.set(mk, { path, seq: _TC.seq, elev: _tcElev, v }); else _tpMemo.delete(mk);
  return v;
}

// 가까운 비행장 · 헬기장(maxNm 안) — { id, lat, lon, d, elevFt }. 표고를 모르면 그 자리 지형으로, 그것도 모르면 null
function nearField(lat, lon, maxNm) {
  let best = null;
  try {
    const a = nearest(AIRPORTS_KR, lat, lon, maxNm);
    if (a) best = { id: a.x.icao, lat: a.x.lat, lon: a.x.lon, d: a.d, elevFt: typeof aptElevFt === 'function' ? aptElevFt(a.x.icao) : null };
    if (typeof hzHelis === 'function') {
      const h = nearest(hzHelis(), lat, lon, maxNm);
      if (h && (!best || h.d < best.d)) best = { id: h.x.icao || h.x.name || 'Ⓗ', lat: h.x.lat, lon: h.x.lon, d: h.d, elevFt: h.x.elevFt };
    }
  } catch (e) { _swallow(e); }
  if (best && !Number.isFinite(best.elevFt)) {
    const e = _tcElev(best.lat, best.lon);
    best.elevFt = e == null ? null : Math.max(0, e) * 3.28084;
  }
  return best && Number.isFinite(best.elevFt) ? best : null;
}
