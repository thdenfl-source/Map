// ─────────────────────────────────────────────────────────────
// 05-gps.js — GPS 모드 · 위치 서비스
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

function toggleGPS() {
  gpsMode ? stopGPS() : startGPS();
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
  try { localStorage.removeItem('gpsDenied'); } catch(e) { _swallow(e); }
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

  // ② 이후 연속 갱신은 watch로(3초 스로틀)
  //    watch에는 timeout을 주지 않는다 — 신호가 잠깐 끊겨도 spurious TIMEOUT으로
  //    GPS가 꺼지지 않도록(신호가 돌아오면 자동 재개)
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
  // 버튼은 맨 위 탭바에 있다(#phone-ahrs-btn). 종전 조작부 자리(#ahrs-btn)도
  // 있으면 함께 갱신한다 — 시뮬 모드 마크업이 남아 있을 수 있다.
  ['phone-ahrs-btn', 'ahrs-btn'].forEach(id => {
    const b = document.getElementById(id);
    if (!b) return;
    b.classList.toggle('on', ahrsOn);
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

  // Trail
  const last = S.trail[S.trail.length - 1];
  if (!last || distance(last[0], last[1], S.lat, S.lon) > 0.01) {
    S.trail.push([S.lat, S.lon]);
    if (S.trail.length > 600) S.trail.shift();
    updateTrail();
  }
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
  const _gsH = `${_gsPart('● ' + decToDMS(S.lat, true) + ' ' + decToDMS(S.lon, false))} · ${_gsPart('±' + acc)}`;
  if (_st.innerHTML !== _gsH) _st.innerHTML = _gsH;
}

// GPS 상태줄에서 접히면 안 되는 덩이 하나. 좌표는 한 벌이 붙어 있어야 읽힌다.
function _gsPart(txt) { return `<span class="gs-part">${txt}</span>`; }

function decToDMS(deg, isLat) {
  const abs = Math.abs(deg);
  let d = Math.floor(abs);
  const mTotal = (abs - d) * 60;
  let m = Math.floor(mTotal);
  let s = Math.round((mTotal - m) * 60);
  // 초를 반올림하면 60 이 될 수 있다. 올려 주지 않으면 126.8 이 126°47′60″ 로 나온다.
  if (s === 60) { s = 0; m++; }
  if (m === 60) { m = 0; d++; }
  const dir = isLat ? (deg >= 0 ? 'N' : 'S') : (deg >= 0 ? 'E' : 'W');
  return `${d}°${String(m).padStart(2,'0')}′${String(s).padStart(2,'0')}″${dir}`;
}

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
    try { localStorage.setItem('gpsDenied', '1'); } catch(e) { _swallow(e); }
    showGpsError('위치 권한이 거부되었습니다<br>설정 → Safari(브라우저) → 위치 → 허용');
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

// ── TERRAIN CUT: 기수 기준 전방 10NM 지형 단면 ──
// 3D 지도와 동일한 Terrarium DEM 타일 사용 (elev = R*256+G+B/256-32768, m)
const _TC = { z: 11, tiles: {}, pend: {}, fail: {} };
// 받지 못한 타일 — tiles[key] 는 null(종전과 같다 — 31-view3d 가 '받지 못함' 으로 읽는다)로 두고,
// fail[key] = { fail: 처음 실패한 때, n: 실패 횟수, retry: 다시 받을 때 } 를 적는다.
// 종전에는 null 로 영원히 남아, 통신이 잠깐 끊겼던 자리의 지형은 다시 받지 않았다.
// 이제 1분 뒤부터(실패할수록 두 배, 15분까지) 다시 받는다. 다시 받는 동안에도 '모름'(null)이다.
const TC_RETRY_MS = 60000, TC_RETRY_MAX_MS = 15 * 60000;
function _tcKeyXY(lat, lon) {
  const z = _TC.z, n = 1 << z;
  const xf = (lon + 180) / 360 * n;
  const latR = lat * Math.PI / 180;
  const yf = (1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2 * n;
  const tx = Math.floor(xf), ty = Math.floor(yf);
  return { key: z + '/' + tx + '/' + ty, tx, ty, xf, yf };
}
// 타일 화소(ImageData) — 아직 없거나 받지 못했으면 null(받기를 걸어 둔다 · 실패했으면 때가 되면 다시)
function _tcTile(key, x, y) {
  const t = _TC.tiles[key];
  if (t) return t;
  if (t === undefined) { _tcFetch(key, x, y); return null; }
  const f = _TC.fail[key];
  if (!f || Date.now() >= f.retry) _tcFetch(key, x, y);
  return null;
}
// 이 자리의 타일을 받으려다 실패했는가(다시 받기를 기다리는 중)
function _tcTileFailed(lat, lon) { return _TC.tiles[_tcKeyXY(lat, lon).key] === null; }
function _tcElev(lat, lon) {
  const k = _tcKeyXY(lat, lon);
  const t = _tcTile(k.key, k.tx, k.ty);
  if (!t) return null;
  const px = Math.min(255, Math.floor((k.xf - k.tx) * 256));
  const py = Math.min(255, Math.floor((k.yf - k.ty) * 256));
  const i = (py * 256 + px) * 4, d = t.data;
  return d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;   // m
}
async function _tcFetch(key, x, y) {
  const old = _TC.tiles[key], f0 = _TC.fail[key];
  if (_TC.pend[key] || old || (old === null && f0 && Date.now() < f0.retry)) return;
  _TC.pend[key] = 1;
  try {
    const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${_TC.z}/${x}/${y}.png`);
    if (!r.ok) throw 0;
    const bmp = await createImageBitmap(await r.blob());
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const cx = c.getContext('2d'); cx.drawImage(bmp, 0, 0);
    _TC.tiles[key] = cx.getImageData(0, 0, 256, 256);
    delete _TC.fail[key];
  } catch(e) {
    const f = _TC.fail[key], n = f ? (f.n || 1) + 1 : 1, now = Date.now();
    _TC.tiles[key] = null;
    _TC.fail[key] = { fail: f ? f.fail : now, n, retry: now + Math.min(TC_RETRY_MAX_MS, TC_RETRY_MS * 2 ** (n - 1)) };
  }
  delete _TC.pend[key];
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
  if (!vn || vn.err || vnavAngle >= 0 || !(gpsMode || S.running)) {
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
    return `<div style="color:#567;font-size:10px;padding:8px 4px;">타깃 고도와 각도(강하 −, 상승 +)를 입력하고 ENT 하세요. 활성 웨이포인트가 타깃입니다.</div>`;
  }
  if (vn && vn.err) {
    return `<div style="color:#e8a;font-size:11px;padding:8px 4px;">⚠ ${vn.err} — Flight Plan에서 웨이포인트를 활성화하세요.</div>`;
  }
  if (!vn) return '';
  const R = (l, v, c) => `<div style="display:flex;justify-content:space-between;padding:2.5px 6px;border-bottom:1px solid #12212c;">` +
    `<span style="color:#6a8494;font-size:10px;">${l}</span><span style="color:${c||'#dfeaf2'};font-size:12px;font-weight:bold;">${v}</span></div>`;
  const devC = Math.abs(vn.dev) < 100 ? '#4ade80' : (vn.dev > 0 ? '#ffd54f' : '#ff8a65');
  const devTxt = (vn.dev>=0?'+':'') + Math.round(vn.dev) + ' ft ' + (vn.dev>0?'(경로 위)':(vn.dev<0?'(경로 아래)':''));
  return `<div style="border:1px solid #223a4a;border-radius:6px;background:#08131c;padding:2px 6px;">` +
    R('타깃 WP', vn.wp, '#00e5ff') +
    R('타깃까지 거리', uDist(vn.d)) +
    R('경로상 요구고도(현재)', uAlt(vn.reqAlt), '#9fd0ff') +
    R('편차', devTxt, devC) +
    R('요구 수직속도', Math.round(vn.vs)+' fpm', '#ffb0ea') +
    R('TOD까지', (vn.todDist>0? uDist(vn.todDist)+' 후 강하' : '지금 강하'), '#facc15') +
    `</div>`;
}
// UTIL VNAV 화면이 열려 있으면 리드아웃을 1초마다 실시간 갱신(입력 포커스는 유지)
appEvery('vnavReadout', 1000, () => {
  if (typeof currentMode !== 'undefined' && currentMode === 'UTIL' && typeof utilTab !== 'undefined' && utilTab === 'VNAV') {
    const el = document.getElementById('vnav-readout');
    if (el) el.innerHTML = _vnavReadoutHtml();
  }
}, { visual: true });

// 전방 지형 단면 — 기수 방향으로 DIST NM 을 N 칸으로 나눠 표고(ft)를 잰다.
// T-CUT 그림과 HTAWS 경보가 같은 값을 쓴다. 표고를 모르는 칸은 0 으로 그리되 miss · gap[i] 로 알린다
// (모르는 땅을 해면으로 보고 '여유 있음' 이라 하지 않게 — tawsCheck 가 TERR N/A 를 띄운다).
function terrainProfile(N, DIST) {
  const elevs = [], gap = []; let maxFt = 0, miss = 0;
  // 선회 중이면 휘어 갈 길을 따라 본다(13-turn.js lookaheadPath) — 기수 직선은 이미 지나칠 땅이다
  const path = typeof lookaheadPath === 'function' ? lookaheadPath(DIST, N) : null;
  for (let i = 0; i <= N; i++) {
    const p = path ? path[i] : destPoint(S.lat, S.lon, S.hdg, DIST * i / N);
    const e = _tcElev(p[0], p[1]);
    if (e == null) miss++;
    gap.push(e == null);
    const ft = e == null ? 0 : Math.max(0, e) * 3.28084;
    elevs.push(ft); if (ft > maxFt) maxFt = ft;
  }
  return { elevs, maxFt, miss, gap };
}

// 가까운 비행장 · 헬기장(maxNm 안) — { id, lat, lon, d, elevFt }. 표고를 모르면 그 자리 지형으로, 그것도 모르면 null
function nearField(lat, lon, maxNm) {
  let best = null;
  try {
    (typeof AIRPORTS_KR !== 'undefined' ? AIRPORTS_KR : []).forEach(a => {
      const d = distance(lat, lon, a.lat, a.lon);
      if (d <= maxNm && (!best || d < best.d)) best = { id: a.icao, lat: a.lat, lon: a.lon, d, elevFt: typeof aptElevFt === 'function' ? aptElevFt(a.icao) : null };
    });
    if (typeof hzNearestHelis === 'function') {
      const h = hzNearestHelis(1, lat, lon)[0];
      if (h && h.d <= maxNm && (!best || h.d < best.d)) best = { id: h.icao || h.name || 'Ⓗ', lat: h.lat, lon: h.lon, d: h.d, elevFt: h.elevFt };
    }
  } catch (e) { _swallow(e); }
  if (best && !Number.isFinite(best.elevFt)) {
    const e = _tcElev(best.lat, best.lon);
    best.elevFt = e == null ? null : Math.max(0, e) * 3.28084;
  }
  return best && Number.isFinite(best.elevFt) ? best : null;
}

// ── 간이 HTAWS — 전방 10NM 안에 여유고도 100ft 미만 지형이 있으면 경고 ──
// 종전에는 이 판정이 T-CUT 그림을 그리는 함수 안에 있어, 지형 단면 패널을 접어 두면
// (기본값) 경보가 아예 울리지 않았다. 그림과 떼어 내 늘 돈다.
// 날고 있을 때만 본다 — 땅에 앉아 있으면 고도와 지형이 같아 늘 울린다.
//   · 0.1NM 마다 본다(종전 0.4NM — 그 사이의 봉우리를 놓쳤다).
//   · 고도를 모르면(ALT N/A) 셈하지 않고 '고도 없음' 주의를 띄운다 — 남은 옛 고도로 '안전' 이라 하지 않는다.
//   · 표고를 모르는 칸이 있으면 '지형 자료 없음' 주의를 띄운다(아는 칸의 경고는 그대로 울린다).
//   · 이·착륙 억제(TCF 와 같은 생각): 비행장 · 헬기장 1.5NM 안, 그 표고 +500ft 아래에서는
//     비행장 표고 +150ft 를 넘지 않는 땅(비행장 바닥과 그 언저리)으로는 울리지 않는다.
//     그보다 높이 솟은 땅(활주로 끝의 언덕 등)은 그대로 경고한다.
const TAWS_CLEAR_FT = 100, TAWS_AHEAD_NM = 10, TAWS_STEP_NM = 0.1;
const TCF_NM = 1.5, TCF_AGL_FT = 500, TCF_RISE_FT = 150;
let tawsStatus = { lv: '', field: null };   // lv: '' | 'warn' | 'alt' | 'terr'
function tawsFlying() {
  try {
    if (S.running && !gpsMode) return true;
    return !!(gpsMode && lastGpsMs && Date.now() - lastGpsMs < 15000 && S.spd >= 30);
  } catch (e) { return false; }
}
function tawsCheck(prof) {
  const ta = document.getElementById('terrain-alert');
  let inh = false; try { inh = inhibTaws; } catch (e) { _swallow(e); }
  let danger = false, na = '', tcf = null;
  if (!inh && tawsFlying()) {
    if (!altValid()) na = 'alt';
    else {
      const p = prof || terrainProfile(Math.round(TAWS_AHEAD_NM / TAWS_STEP_NM), TAWS_AHEAD_NM);
      const acFt = S.alt || 0, n = p.elevs.length - 1;
      try { const f = nearField(S.lat, S.lon, TCF_NM); if (f && acFt - f.elevFt < TCF_AGL_FT) tcf = f; } catch (e) { _swallow(e); }
      for (let i = 0; i < n; i++) {
        const eMax = Math.max(p.elevs[i], p.elevs[i + 1]);
        if (!(eMax > 0 && acFt - eMax < TAWS_CLEAR_FT)) continue;
        if (tcf && eMax <= tcf.elevFt + TCF_RISE_FT) continue;   // 이·착륙 — 비행장 높이 언저리 땅
        danger = true; break;
      }
      if (!danger && p.miss > 0) na = 'terr';
    }
  }
  tawsStatus = { lv: danger ? 'warn' : na, field: tcf ? tcf.id : null };
  if (ta) {
    const was = ta.classList.contains('on');
    ta.classList.toggle('on', danger);
    if (danger && !was) {
      try { navigator.vibrate && navigator.vibrate([300, 100, 300]); } catch (e) { _swallow(e); }
      try { if (typeof voiceAlert === 'function') voiceAlert('terrain'); } catch (e) { _swallow(e); }
    }
  }
  _tawsNaShow(danger ? '' : na);
  return danger;
}
// 지형 경보를 셈할 수 없을 때의 주의 띠(주황) — 경보 띠(#alert-stack) 맨 위
function _tawsNaShow(na) {
  let el = document.getElementById('taws-na');
  if (!el) {
    if (!na) return;
    const st = document.getElementById('alert-stack');
    if (!st) return;
    el = document.createElement('div'); el.id = 'taws-na'; st.appendChild(el);
  }
  const txt = na === 'alt' ? '⛰ 고도 없음 (ALT N/A) — 지형 경보를 셈하지 못합니다'
    : na === 'terr' ? '⛰ 지형 자료 없음 (TERR N/A) — 전방 지형을 다 보지 못합니다' : '';
  if (el.textContent !== txt) el.textContent = txt;
  const css = txt ? 'display:block;order:1;background:var(--c-warn-bg);border-color:var(--c-warn);color:var(--c-warn-fg);' : '';
  if (el.style.cssText !== css) el.style.cssText = css;
  el.className = na ? 'na-' + na : '';
}
appEvery('taws', 2000, () => tawsCheck(), { flying: true });

// 패널을 다시 그린다 — 누가 대신 그리겠다고 하면(경로 단면 13-vsd) 그쪽이 그리고, 아니면 전방 단면
function updateTerrainCut() {
  if (!appCollect('tcut:draw').length) _drawTerrainCutFwd();
  appEmit('tcut:drawn');
}
function _drawTerrainCutFwd() {
  const cv = document.getElementById('tcut-canvas');
  if (!cv || cv.clientWidth === 0) return;   // 맵 페이지 숨김 상태 등
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d');
  const N = 50, DIST = 20;   // 전방 20NM, 0.4NM 간격 샘플
  const { elevs, maxFt, miss } = terrainProfile(N, DIST);
  const acFt = S.alt || 0;
  // ── 항공기 고도 중심 표시: 현재고도를 화면 중앙(H/2)에 고정, 반경 VR(ft) 내 상대 표시 ──
  let _vn = null; try { _vn = vnavCalc(); } catch(e) { _swallow(e); }
  let maxDelta = 1000;
  for (let i = 0; i <= N; i++) { const dd = Math.abs(elevs[i] - acFt); if (dd > maxDelta) maxDelta = dd; }
  if (_vn && !_vn.err) maxDelta = Math.max(maxDelta, Math.min(Math.abs(_vn.tgtAlt - acFt), 6000));
  const VR = Math.min(maxDelta * 1.2, 9000);           // 화면 상/하 반경(ft)
  const Y = a => H / 2 - (a - acFt) / VR * (H / 2);    // 고도→y (acFt=중앙)
  g.fillStyle = '#06090d'; g.fillRect(0, 0, W, H);
  // 지형 세그먼트: 여유고도별 색(적: <100ft, 황: <500ft, 녹: 그 이상)
  for (let i = 0; i < N; i++) {
    const eMax = Math.max(elevs[i], elevs[i + 1]);
    const clr = acFt - eMax < 100 ? '#c62828' : (acFt - eMax < 500 ? '#c9a227' : '#4e6b3a');
    const x0 = W * i / N, x1 = W * (i + 1) / N;
    const y0 = Math.max(0, Math.min(H, Y(elevs[i])));
    const y1 = Math.max(0, Math.min(H, Y(elevs[i + 1])));
    g.fillStyle = clr;
    g.beginPath();
    g.moveTo(x0, H); g.lineTo(x0, y0); g.lineTo(x1, y1); g.lineTo(x1, H);
    g.closePath(); g.fill();
  }
  // 항공기 고도선(중앙) + 심볼(좌측)
  const ay = H / 2;
  g.strokeStyle = '#00e5ff'; g.lineWidth = 1.5; g.setLineDash([6, 4]);
  g.beginPath(); g.moveTo(0, ay); g.lineTo(W, ay); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#00e5ff';
  g.beginPath(); g.moveTo(14, ay); g.lineTo(3, ay - 5); g.lineTo(3, ay + 5); g.closePath(); g.fill();
  // 거리 눈금·라벨
  g.font = 'bold 11px -apple-system, Segoe UI, Roboto, sans-serif';
  g.fillStyle = '#a9c8e0'; g.strokeStyle = '#33475a'; g.lineWidth = 1;
  [0.25, 0.5, 0.75].forEach(f => { g.beginPath(); g.moveTo(W * f, H); g.lineTo(W * f, H - 6); g.stroke(); });
  g.textAlign = 'center';
  g.fillText('5', W * 0.25, H - 3); g.fillText('10NM', W * 0.5, H - 3); g.fillText('15', W * 0.75, H - 3);
  g.textAlign = 'right'; g.fillText('20NM', W - 3, H - 3);
  // 고도 라벨: 중앙(현재고도) + 상/하단(±VR)
  g.textAlign = 'left';
  g.fillStyle = '#00e5ff'; g.fillText(uAlt(acFt), 18, ay - 5);
  g.fillStyle = '#8aa3b8';
  g.fillText('+' + uAlt(VR), 4, 11);
  g.fillText('-' + uAlt(VR), 4, H - 16);
  g.textAlign = 'right'; g.fillStyle = '#e0c097'; g.fillText('MAX ' + uAlt(maxFt), W - 4, 11); g.textAlign = 'left';
  if (miss > N / 2) {
    g.fillStyle = '#889'; g.textAlign = 'center';
    g.fillText('지형 데이터 로딩 중…', W / 2, H / 2 + 16); g.textAlign = 'left';
  }
  // ── VNAV 강하/상승선(마젠타) : 현재→타깃 거리 기준 경로 ──
  try {
    const vn = _vn;
    if (vn && !vn.err) {
      const xt = W * Math.min(vn.d, DIST) / DIST;
      const yNow = Y(vn.reqAlt);
      const yTgt = Y(vn.tgtAlt);
      g.save();
      g.beginPath(); g.rect(0, 0, W, H); g.clip();
      g.strokeStyle = '#ff4dd2'; g.lineWidth = 2; g.setLineDash([]);
      g.beginPath(); g.moveTo(0, yNow); g.lineTo(xt, yTgt); g.stroke();
      g.restore();
      g.fillStyle = '#ff4dd2';
      g.beginPath(); g.arc(xt, Math.max(0, Math.min(H, yTgt)), 3.5, 0, Math.PI * 2); g.fill();
      if (vn.todDist > 0 && vn.todDist <= DIST) {
        const xi = W * vn.todDist / DIST, yi = ay;
        g.strokeStyle = '#ff4dd2'; g.lineWidth = 1; g.setLineDash([3, 3]);
        g.beginPath(); g.moveTo(xi, yi); g.lineTo(xi, H); g.stroke(); g.setLineDash([]);
        g.fillStyle = '#ff4dd2'; g.beginPath(); g.arc(xi, yi, 4, 0, Math.PI * 2); g.fill();
        g.font = 'bold 9px -apple-system, Segoe UI, Roboto, sans-serif';
        g.textAlign = 'center'; g.fillStyle = '#ff9de8'; g.fillText('TOD', xi, yi - 6); g.textAlign = 'left';
      }
      g.font = 'bold 11px -apple-system, Segoe UI, Roboto, sans-serif';
      g.textAlign = 'left'; g.fillStyle = '#ff9de8';
      const devTxt = (vn.dev >= 0 ? '+' : '') + Math.round(vn.dev);
      g.fillText(`VNAV ${vn.ang.toFixed(1)}°  Δ${devTxt}ft`, 4, H / 2 + 16);
    }
  } catch(e) { _swallow(e); }
}
// 발열 저감: GPS 모드에서는 지형 단면을 4초 주기로 완화(시뮬은 1초 유지)
let _tcTick = 0;
appEvery('tcut', 1000, () => {
  _tcTick++;
  if (gpsMode && _tcTick % 4 !== 0) return;
  updateTerrainCut();
}, { visual: true });

// T-CUT 버튼: vertical situation(지형 단면) 패널 표시/숨김 토글.
// 지도 높이가 80%↔100%로 바뀌므로 Leaflet/3D 리사이즈 필수 —
// 리사이즈가 끝나야 십자마크(top:40%↔50%)와 getCenter() 좌표가 정확히 일치한다.
function toggleTcut() {
  const wrap = document.getElementById('map-wrap');
  const hidden = wrap.classList.toggle('tcut-off');
  document.getElementById('map-tcut-btn').classList.toggle('active', !hidden);
  setTimeout(() => {
    // T-CUT 은 #map 의 높이를 바꾼다(80%↔100%). 감싸는 상자는 그대로라
    // ResizeObserver 가 울지 않으므로 여기서 직접 다시 잰다.
    try { hdgUpResize(); } catch(e) { _swallow(e); }
    try { leafMap.invalidateSize(); } catch(e) { _swallow(e); }
    try { if (_ml3d) _ml3d.resize(); } catch(e) { _swallow(e); }
    try { updateCenterCoord(); } catch(e) { _swallow(e); }
    if (!hidden) { try { updateTerrainCut(); } catch(e) { _swallow(e); } }
  }, 60);
}
// 지도 영역이 80%로 바뀌었으므로 Leaflet 리사이즈 강제(초기 렌더 보정)
setTimeout(() => { try { leafMap.invalidateSize(); } catch(e) { _swallow(e); } try { updateTerrainCut(); } catch(e) { _swallow(e); } }, 300);

// ── 지도 BRG 선·이름표는 내렸다 ──────────────────────────────────
// 종전에는 항공기에서 BRG1(항법시설)·BRG2(활성 웨이포인트)로 선을 긋고 그
// 가운데에 방위·거리를 적었다. 켜고 끄는 자리는 지도 툴바의 #1BDP·#2BDP
// 였는데, 기본이 꺼짐이라 대개는 아무것도 없는 채로 버튼 두 칸만 차지했다.
// 같은 값(방위·거리)은 나침반 모서리 글자판이 늘 보여 주고, 어느 쪽인지는
// 나침반의 BRG1(파랑)·BRG2(초록) 니들이 가리킨다 — 지도에 선과 글자를
// 겹쳐 그리면 지형과 항로를 가릴 뿐이었다.
// (니들과 BRG 버튼은 그대로다. 내린 것은 지도 시현뿐이다)

let vorStationMarker = null;
let wpMarkers = [];

// 비행계획에 정의된 모든 홀딩 패턴을 지도에 그린다(무장 여부와 무관).
function updateHoldLine() {
  try {
    if (typeof holdLine === 'undefined' || !holdLine) return;
    const segs = [];
    S.wps.forEach(wp => { if (wp && wp.hold) segs.push(holdPatternLatLngs(wp, wp.hold)); });
    holdLine.setLatLngs(segs);
  } catch(e) { _swallow(e); }
}

// 골라 놓은 NAV 소스(FMS·NAV1·NAV2)로 가는 코스 점선은 지도에 긋지 않는다
// — CDI(HSI)가 이미 편차를 보여 주고, 지도까지 선을 그으면 지형·항로와
// 겹쳐 오히려 어수선했다. VOR/LOC 을 튜닝했을 때 그 국의 위치만 마름모
// 아이콘으로 남긴다(어디를 잡고 있는지는 여전히 눈으로 확인할 수 있게).
function updateCrsLine() {
  updateHoldLine();
  if (navSrc !== 'FMS' && navLat !== null) {
    if (vorStationMarker) { leafMap.removeLayer(vorStationMarker); vorStationMarker = null; }
    const stIcon = L.divIcon({
      html: `<div style="position:relative;">
        <div style="width:10px;height:10px;background:#44aaff;border:2px solid #fff;box-shadow:0 0 4px rgba(0,0,0,0.7);transform:rotate(45deg);"></div>
        <div style="position:absolute;left:13px;top:-3px;color:#44aaff;font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;white-space:nowrap;text-shadow:1px 1px 2px #000;">${navSrc}${navIcao?':'+navIcao:''}</div>
      </div>`,
      iconSize:[10,10], iconAnchor:[5,5], className:''
    });
    vorStationMarker = L.marker([navLat, navLon], {icon: stIcon}).addTo(leafMap);
  } else if (vorStationMarker) {
    leafMap.removeLayer(vorStationMarker); vorStationMarker = null;
  }
}

function updateTrail(){
  trailLine.setLatLngs(S.trail.map(t=>[t[0],t[1]]));
  _update3dTrail();
}

// Returns the id of the first symbol layer (labels etc.) in the current style,
// so we can insert the trail layer just below it — rendered ON terrain tiles.
function _firstSymbolLayerId() {
  if (!_ml3d) return undefined;
  const layers = _ml3d.getStyle().layers;
  for (const l of layers) { if (l.type === 'symbol') return l.id; }
  return undefined; // insert at top if no symbols
}

function _update3dTrail() {
  if (!_ml3d || !_ml3d.loaded() || !_ml3d.getSource('ac-trail')) return;
  // Coordinates are [lon, lat] with NO altitude so maplibre drapes the
  // line flat on the terrain surface — matching the 2D Leaflet appearance.
  _ml3d.getSource('ac-trail').setData({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: S.trail.map(t => [t[1], t[0]]) }
  });
}
// ── 1인칭 Follow Mode ────────────────────────────────────────────────────
// When active: 2D map centres on aircraft every frame;
//              3D map additionally tracks heading and scales zoom with altitude.
// Dragging is disabled while following (like HDG-UP) to avoid fighting snaps.
let followMode = false;

function toggleFollow() {
  followMode = !followMode;
  const btn = document.getElementById('follow-btn');
  btn.classList.toggle('active', followMode);
  try { updateCenterCoord(); } catch(e) { _swallow(e); }   // 좌표 기준(중앙↔항공기) 즉시 전환
  // 1인칭 모드에서는 중앙 십자마크 숨김(항공기 기준 좌표 표시 중)
  const ch = document.getElementById('map-crosshair');
  if (ch) ch.style.display = followMode ? 'none' : '';
  if (followMode) {
    // Disable Leaflet dragging while following
    leafMap.dragging.disable();
    _applyFollow();
  } else {
    // Re-enable Leaflet dragging unless HDG-UP also needs it disabled
    if (!mapHdgUp) leafMap.dragging.enable();
    // Clear any 3D camera padding so manual exploration recentres normally
    if (_ml3d) { try { _ml3d.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); } catch (e) { _swallow(e); } }
  }
}

// ── 지도 중앙(1인칭: 항공기 위치) 좌표 표시 ──
// 지도를 옮겨 십자가 항공기에서 비켜 있으면 그 자리까지의 방위·거리도 붙인다 —
// GPS 좌표와 한 묶음(#map-dock)이라, 옮긴 동안에만 이 줄이 대신 보인다(15-mapui.js).
function updateCenterCoord() {
  const el = document.getElementById('center-coord');
  if (!el) return;
  let lat, lon, tag;
  // 무엇의 좌표인지 이름표로 — 따라가기면 내 위치, 지도를 옮겼으면 지도 중심(＋ 십자)
  const panned = !followMode && typeof mapPanned === 'function' && mapPanned();
  if (followMode) { lat = S.lat; lon = S.lon; tag = '✈ 내 위치'; }
  else { const c = leafMap.getCenter(); lat = c.lat; lon = c.lng; tag = panned ? '＋ 지도 중심' : '✈ 내 위치'; }
  // 추적기(29-team)로 그룹 항공기를 따라가는 중이면 — 가운데는 그 항공기다
  try { const tl = panned && typeof teamTrackLabel === 'function' ? teamTrackLabel() : ''; if (tl) tag = tl; } catch (e) { _swallow(e); }
  let h = _gsPart(`${tag} ${decToDMS(lat, true)} ${decToDMS(lon, false)}`);   // 북위·동경 한 벌은 끊지 않는다
  try {
    if (panned) {
      const d = distance(S.lat, S.lon, lat, lon), b = Math.round(toMag(bearing(S.lat, S.lon, lat, lon))) % 360;
      h += ` · ${_gsPart(`${String(b || 360).padStart(3, '0')}° ${uDistC(d)}`)}`;
    }
  } catch (e) { _swallow(e); }
  if (el.innerHTML !== h) el.innerHTML = h;
}
leafMap.on('move', updateCenterCoord);
try { updateCenterCoord(); } catch(e) { _swallow(e); }

// In 1인칭, place the aircraft a quarter of the way up from the bottom of the
// screen (vertical position ≈ 0.75 H from top) so the forward view is larger.
const FOLLOW_FWD_FRAC = 0.25; // fraction of screen height the aircraft sits above the bottom

// 3D 카메라 방위 — HDG↑ 면 기수 위로 맞춘다.
// 추종(1인칭)과는 별개다. 추종을 꺼 두고 지도를 손으로 옮겨 보는 중에도
// HDG↑ 는 살아 있어야 한다(2D 는 그렇게 동작한다). 중심·줌·틸트는 건드리지
// 않고 방위만 맞춘다 — 그래야 손으로 옮겨 둔 자리가 유지된다.
// N↑ 에서는 매 프레임 강제하지 않는다. 3D 는 손으로 돌려 볼 수 있는 화면이고,
// 매번 북쪽으로 되돌리면 그 조작을 빼앗는다. (N↑ 로 되돌리는 그 순간에만
// 한 번 북쪽으로 맞춘다 — toggleMapOrient 참고)
function _apply3dBearing() {
  if (!mapHdgUp || !_view3dOn || !_ml3d || !_ml3dReady) return;
  if (Math.abs(normAS(_ml3d.getBearing() - S.hdg)) < 0.3) return;
  _ml3d.easeTo({ bearing: S.hdg, duration: 0, easing: t => t });
}

// Called every frame from updateAcOnMap() to keep the view locked to the aircraft.
// P: 2D 에서 보일 항공기 자리(32-smooth 가 GPS 측정 사이를 이어 준 값) — 없으면 S
function _applyFollow(P) {
  if (!followMode) return;
  P = P || { lat: S.lat, lon: S.lon, hdg: S.hdg };

  if (_view3dOn && _ml3d && _ml3dReady) {
    // 조종석 · 외부 시점(31-view3d.js)이면 그쪽이 카메라를 잡는다
    if (typeof v3CamApply === 'function' && v3CamApply()) return;
    // ── 3D follow ──
    // Altitude-based zoom: camera feels proportional to S.alt each frame.
    // S.alt is in feet; 500 ft → zoom≈14, 10000 ft → zoom≈10.
    const altFt = Math.max(100, S.alt);
    const zoom  = Math.max(4, Math.min(16, 16 - Math.log2(altFt / 100)));
    // Aircraft should sit at 1/4 from the bottom (75% from top).
    // easeTo (duration:0) honours the offset param unlike jumpTo.
    // offset [x,y]: positive y shifts the focal point DOWN → aircraft moves DOWN.
    const H      = _ml3d.getContainer().clientHeight || 600;
    const offsetY = H * FOLLOW_FWD_FRAC; // 0.25 * H → aircraft at 75% from top
    const opt = {
      center:   [S.lon, S.lat],
      zoom,
      pitch:    _ml3dPitch,
      offset:   [0, offsetY],
      duration: 0,
      easing:   t => t
    };
    // 방위는 N↑/HDG↑ 버튼을 따른다 — 2D 와 같은 규칙이다. 종전에는 추종 중이면
    // N↑ 를 골라 놔도 3D 만 늘 기수 위로 돌아, 버튼이 3D 에서는 없는 것과 같았다.
    // N↑ 에서는 bearing 을 넣지 않는다(사용자가 손으로 돌려 둔 각도를 지운다).
    if (mapHdgUp) opt.bearing = S.hdg;
    _ml3d.easeTo(opt);
  } else {
    // ── 2D follow ──
    // Shift the map centre forward (along heading when HDG-UP, else north) so
    // the aircraft appears ~1/4 up from the bottom, showing more ahead.
    const z = leafMap.getZoom();
    const acP = leafMap.project([P.lat, P.lon], z);
    const ang = (mapHdgUp ? P.hdg : 0) * D2R;
    // HDG↑ 에서 지도 엘리먼트는 보이는 영역보다 크다(대각선 정사각형). 화면에서
    // 원하는 위치에 놓으려면 보이는 높이를 기준으로 계산해야 한다.
    const visH = (mapHdgUp && _hdgBox) ? _hdgBox.h : leafMap.getSize().y;
    const k = visH * FOLLOW_FWD_FRAC;
    const cP = L.point(acP.x + Math.sin(ang) * k, acP.y - Math.cos(ang) * k);
    leafMap.setView(leafMap.unproject(cP, z), z, { animate: false });
    // HDG-UP CSS rotation (rotate(-hdg)) is re-applied by updateAcOnMap below,
    // so the map already shows the aircraft heading at the top.
  }
}

let mapHdgUp = false;

// ── HDG↑ 에서 모서리를 채우는 방법 ──
// 종전에는 지도를 scale(1.42) 로 키워 덮었다. 그런데 그건 축척이 바뀌는 일이라
// 모드를 바꾸는 순간 지도가 확대돼 버렸고, 게다가 √2 배는 정사각형에서만 충분해서
// 세로로 긴 화면에서는 여전히 모서리에 검은 삼각형이 남았다.
//
// 크기로 덮는다. 보이는 영역의 대각선 길이를 한 변으로 하는 정사각형으로 #map 을
// 키우고 그 중심을 보이는 영역 중심에 맞추면, 어느 각도로 돌려도 모서리가 채워진다
// (정사각형은 회전해도 내접원이 그대로다). 축척은 그대로 — scale 을 쓰지 않는다.
let _hdgBox = null;   // { w, h } — 보이는 지도 영역(회전 전 크기)
function _hdgUpApplySize() {
  const el = document.getElementById('map');
  const wrap = document.getElementById('map-wrap');
  if (!el || !wrap) return;
  if (!mapHdgUp) {
    el.classList.remove('hdg-rot');
    el.style.width = el.style.height = el.style.left = el.style.top = '';
    _hdgBox = null;
    // 되돌릴 때도 반드시 알려야 한다. 이걸 빠뜨리면 Leaflet 은 커진 크기를
    // 그대로 기억한 채 계산해서, 1인칭(추종)이 항공기를 화면 밖에 놓는다.
    try { leafMap.invalidateSize({ animate: false }); } catch (e) { _swallow(e); }
    return;
  }
  // 보이는 크기는 회전을 걸기 전(=클래스가 없을 때)에 재야 한다
  if (!_hdgBox) {
    el.classList.remove('hdg-rot');
    el.style.width = el.style.height = el.style.left = el.style.top = '';
    _hdgBox = { w: el.clientWidth, h: el.clientHeight };
  }
  const { w, h } = _hdgBox;
  if (!w || !h) { _hdgBox = null; return; }
  const d = Math.ceil(Math.hypot(w, h));
  el.classList.add('hdg-rot');
  el.style.width = d + 'px';
  el.style.height = d + 'px';
  el.style.left = Math.round(w / 2 - d / 2) + 'px';
  el.style.top  = Math.round(h / 2 - d / 2) + 'px';
  // 줌 버튼 등은 커진 지도의 모서리로 밀려난다. 보이는 사각형 위로 되돌리고
  // 부모의 회전을 상쇄해 세워 둔다(둘의 중심이 같아 정확히 겹친다).
  const ctrl = wrap.querySelector('.leaflet-control-container');
  if (ctrl) {
    ctrl.style.position = 'absolute';
    ctrl.style.left = Math.round(d / 2 - w / 2) + 'px';
    ctrl.style.top  = Math.round(d / 2 - h / 2) + 'px';
    ctrl.style.width = w + 'px';
    ctrl.style.height = h + 'px';
    ctrl.style.transformOrigin = 'center center';
  }
  try { leafMap.invalidateSize({ animate: false }); } catch (e) { _swallow(e); }
}
// 화면이 바뀌면(분할↔전체, T-CUT 등) 다시 잰다
function hdgUpResize() {
  if (!mapHdgUp) return;
  _hdgBox = null;
  _hdgUpApplySize();
  updateAcOnMap();
}
try {
  new ResizeObserver(() => { try { hdgUpResize(); } catch (e) { _swallow(e); } })
    .observe(document.getElementById('map-wrap'));
} catch (e) { _swallow(e); }

function toggleMapOrient() {
  mapHdgUp = !mapHdgUp;
  const btn = document.getElementById('orient-btn');
  if (mapHdgUp) {
    btn.textContent = 'HDG↑'; btn.classList.add('hdg-up');
    leafMap.dragging.disable();
    _hdgUpApplySize();
    _apply3dBearing();          // 3D 도 즉시 기수 위로
  } else {
    btn.textContent = 'N↑'; btn.classList.remove('hdg-up');
    document.getElementById('map').style.transform = '';
    const ctrl = document.querySelector('.leaflet-control-container');
    if (ctrl) {
      ctrl.style.transform = '';
      ctrl.style.position = ctrl.style.left = ctrl.style.top = '';
      ctrl.style.width = ctrl.style.height = '';
    }
    _hdgUpApplySize();          // 크기·위치를 원래대로
    // 3D 는 N↑ 로 돌아오는 이 순간에만 북쪽으로 맞춘다(이후 손 조작은 그대로 둔다)
    try {
      if (_view3dOn && _ml3d && _ml3dReady)
        _ml3d.easeTo({ bearing: 0, duration: 250 });
    } catch (e) { _swallow(e); }
    // Only re-enable dragging if follow mode is also off
    if (!followMode) leafMap.dragging.enable();
  }
  updateAcOnMap();
  try { if (typeof orientBtnRender === 'function') orientBtnRender(); } catch (e) { _swallow(e); }
}
// ── 레인지 링(거리·방위 링) ──
// 반지름은 축척에 맞춰 저절로 고른다 — 바깥 링이 화면 짧은 변의 4할쯤에 오도록
// 0.5 · 1 · 2 · 5 · 10 · 20 · 50NM(km 단위면 km 로 떨어지는 값) 가운데서. 처음엔 켜 둔다.
let rangeRingsOn = true, ringRadii = [5, 10];   // NM
try { rangeRingsOn = localStorage.getItem('rangeRingsOn') !== '0'; } catch(e) { _swallow(e); }
let _ringLayer = null;
const RING_STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100];
function ringAutoRadii() {
  try {
    const sz = leafMap.getSize();
    if (!sz.x || !sz.y) return ringRadii;
    const y = sz.y / 2;
    const mpp = leafMap.distance(leafMap.containerPointToLatLng([0, y]), leafMap.containerPointToLatLng([100, y])) / 100;
    const outerNM = Math.min(sz.x, sz.y) * 0.42 * mpp / 1852;
    const km = typeof unitDist !== 'undefined' && unitDist === 'km';
    const unit = km ? 1 / 1.852 : 1;               // 한 눈금(km 또는 NM)이 몇 NM 인가
    let r = RING_STEPS[0];
    RING_STEPS.forEach(v => { if (2 * v * unit <= outerNM) r = v; });
    return [r * unit, 2 * r * unit];
  } catch (e) { return ringRadii; }
}
function _ringLbl(nm) {
  if (unitDist === 'km') return +(nm * 1.852).toFixed(1) + 'km';
  return +nm.toFixed(1) + 'NM';
}
function _updateRangeRings() {
  if (_ringLayer) { leafMap.removeLayer(_ringLayer); _ringLayer = null; }
  if (!rangeRingsOn) return;
  ringRadii = ringAutoRadii();
  const g = L.layerGroup();
  ringRadii.forEach(nm => {
    L.circle([S.lat, S.lon], { radius: nm * 1852, color: '#00e5ff', weight: 1, opacity: 0.6, fill: false, dashArray: '4 5', interactive: false }).addTo(g);
    const edge = destPoint(S.lat, S.lon, mapHdgUp ? S.hdg : 0, nm);   // 상단(기수/북) 라벨
    L.marker(edge, { interactive: false, icon: L.divIcon({ className: '', html: `<div class="ring-lbl" style="color:#00e5ff;font-size:10px;font-weight:bold;text-shadow:1px 1px 2px #000;transform:translate(-50%,-50%);white-space:nowrap;">${_ringLbl(nm)}</div>`, iconSize: [0,0] }) }).addTo(g);
  });
  // 방위 눈금(외곽 링에 30°마다)
  const rOut = ringRadii[ringRadii.length - 1];
  for (let b = 0; b < 360; b += 30) {
    const p = destPoint(S.lat, S.lon, b, rOut);
    L.circleMarker(p, { radius: 1.5, color: '#00e5ff', opacity: 0.5, fill: true, fillOpacity: 0.5, interactive: false }).addTo(g);
  }
  _ringLayer = g.addTo(leafMap);
}
function toggleRangeRings() {
  rangeRingsOn = !rangeRingsOn;
  try { localStorage.setItem('rangeRingsOn', rangeRingsOn ? '1' : '0'); } catch(e) { _swallow(e); }
  _ringLastLat = null;   // 즉시 갱신 강제
  _updateRangeRings();
}
// 확대·축소하면 링 반지름을 다시 고른다
leafMap.on('zoomend resize', () => { if (rangeRingsOn) { _ringLastLat = null; try { _updateRangeRings(); } catch (e) { _swallow(e); } } });
// 매 프레임 재생성은 부담 → 이동/회전 시에만 재구성
let _ringLastLat = null, _ringLastLon = null, _ringLastHdg = null;
function _maybeUpdateRings() {
  if (!rangeRingsOn) { if (_ringLayer) { leafMap.removeLayer(_ringLayer); _ringLayer = null; } return; }
  const moved = _ringLastLat === null || !_ringLayer ||
    distance(_ringLastLat, _ringLastLon, S.lat, S.lon) > 0.02 ||
    (mapHdgUp && Math.abs(normAS((_ringLastHdg ?? 0) - S.hdg)) > 1);   // 359°↔1° 는 2° 차이다
  if (!moved) return;
  _ringLastLat = S.lat; _ringLastLon = S.lon; _ringLastHdg = S.hdg;
  _updateRangeRings();
}

function updateAcOnMap(){
  // 2D 에 보일 자리 — GPS 가 켜져 있으면 측정 사이를 속도 · 항적으로 이어 매끄럽게(32-smooth)
  const P = typeof acPos2d === 'function' ? acPos2d() : { lat: S.lat, lon: S.lon, hdg: S.hdg };
  if (!acDragging) {
    acMarker.setLatLng([P.lat,P.lon]);
    acMarker.setIcon(makeAircraftIcon(P.hdg));
    _bindAcPointerDown(); // re-bind after setIcon creates a new DOM element
  }
  _maybeUpdateRings();   // 레인지 링 위치 갱신(이동 시에만)
  updateSpeedVector(P);  // 헤딩 방향 속도 벡터(1분 예상위치) 갱신
  if (followMode) updateCenterCoord();   // 1인칭: 항공기 기준 좌표 갱신
  _update3dMarker();
  _applyFollow(P);   // 1인칭: centre map / 3D view on aircraft every frame
  _apply3dBearing(); // HDG↑: 3D 카메라도 기수 위로(추종을 꺼도 동작)
  _hdgUpRotate(P.hdg);
  if (typeof ac2Run === 'function') ac2Run();   // 다음 측정까지 화면마다 이어 그린다
}
function _hdgUpRotate(h) {
  if (!mapHdgUp) return;
  // 확대하지 않는다 — 크기(정사각형)로 모서리를 덮으므로 축척이 그대로다
  document.getElementById('map').style.transform = `rotate(${-h}deg)`;
  const ctrl = document.querySelector('.leaflet-control-container');
  if (ctrl) { ctrl.style.transformOrigin='center center'; ctrl.style.transform=`rotate(${h}deg)`; }
}
// 측정 사이의 한 화면(32-smooth 가 부른다) — 표식 자리 · 기수, 속도 벡터, 따라가기, HDG↑ 만 가볍게
function acDraw2d(P) {
  if (!acDragging) {
    acMarker.setLatLng([P.lat, P.lon]);
    const el = acMarker.getElement && acMarker.getElement(), m = el && el.querySelector('.ac-marker');
    if (m) m.style.transform = `rotate(${P.hdg}deg)`;
  }
  updateSpeedVector(P);
  if (!_view3dOn) _applyFollow(P);
  _hdgUpRotate(P.hdg);
}
// data-onclick 의 '글' 인자로 넣을 값 — 따옴표·역빗금을 막고 HTML 로도 안전하게
// (지점 이름은 공유 링크·QR·파일에서도 온다)
function _jsArgHtml(v) { return escHtml(String(v == null ? '' : v).replace(/[\\']/g, '\\$&')); }
function updateWpMarkers(){
  wpMarkers.forEach(m=>leafMap.removeLayer(m));
  wpMarkers=[];
  const coords=[];
  S.wps.forEach((wp,i)=>{
    const isA=i===S.awp;
    // 웨이포인트 점도 경로와 같은 노랑. 활성 지점은 주홍으로 갈라 둔다(노랑과 헷갈리지 않게)
    const bg=isA?'#ff5a1f':ROUTE_COLOR;
    const icon=L.divIcon({
      html:`<div style="position:relative;">
        <div style="width:10px;height:10px;border-radius:50%;background:${bg};border:2px solid #000;box-shadow:0 0 0 1px rgba(255,255,255,0.7),0 0 4px rgba(0,0,0,0.6);"></div>
        <div class="wp-lbl" style="position:absolute;left:12px;top:-2px;color:#fff;font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;white-space:nowrap;text-shadow:1px 1px 2px #000;">${escHtml(wp.ident)}</div>
      </div>`,
      iconSize:[10,10],iconAnchor:[5,5],className:'',
    });
    const m=L.marker([wp.lat,wp.lon],{icon}).addTo(leafMap);
    // 공항·VOR 처럼 설명창을 연다. 종전에는 누르는 즉시 활성 웨이포인트가 되어
    // 좌표를 확인할 방법도, 되돌릴 방법도 없었다(비행계획 목록과 같은 문제였다).
    m.bindPopup(() => _mapSymPopup({
      title: (isA ? '◉ ' : '● ') + escHtml(wp.ident || 'WPT'),
      color: isA ? '#c47a00' : '#1f5fa9',
      sub: `비행계획 ${i + 1}번째` + (isA ? ' · 활성' : '')
           + (wp.hold ? ' · HOLD' : '')
           + (Number.isFinite(wp.vnavAlt) ? ` · VNAV ${Math.round(wp.vnavAlt).toLocaleString()}ft` : ''),
      name: _jsArgHtml(wp.ident || 'WPT'), lat: wp.lat, lon: wp.lon,
      noAdd: true,
      extra: [{ label: 'ℹ 정보', onclick: `_mapOpenWpt(${i})`, bg: '#e8eefb', fg: '#1f5fa9' },
              { label: '📍 포인트 저장', onclick: `_mapSaveWptPt(${i})`, bg: '#fff6dc', fg: '#8a6a00' }],
    }), { maxWidth: 260 });
    wpMarkers.push(m);
    if (i > 0 && wp.arc) {
      const prev = S.wps[i - 1];
      arcPoints(prev.lat, prev.lon, wp.lat, wp.lon,
                wp.arc.clat, wp.arc.clon, wp.arc.dir, 48)
        .forEach(p => coords.push(p));
    } else {
      coords.push([wp.lat, wp.lon]);
    }
  });
  routeLine.setLatLngs(coords);
  routeCasing.setLatLngs(coords);
  appEmit('route:changed');          // 선회 호(13-turn) · 지도 경로 편집(13-route) 이 듣는다
}


// ══════════════════════════════════════════════════════════════
// HOLD ENTRY — 홀딩 진입 판정 레이어
// ══════════════════════════════════════════════════════════════
// 홀딩 픽스에 다 와서 "직진이냐 평행이냐 눈물방울이냐"를 머릿속으로 그리는
// 일이 실기에서 제일 자주 틀리는 대목이다. 그 그림을 그대로 띄운다.
//
// 판정은 _holdEntryType 하나만 쓴다. 그림을 위해 규칙을
// 다시 적으면 둘이 어긋나는 순간 그림이 거짓말을 하게 된다.
//
// 구역을 어느 각도에 칠하느냐 — 화면의 각 방향 θ 는 "픽스에서 본 방위",
// 즉 항공기가 어느 방향에서 들어오는가이고, 그것이 곧 판정 기준이다.
// 그래서 항공기 기호는 언제나 자기 진입 구역 안에 놓인다.
// 나침반은 자북 위쪽(°M) — 패널의 숫자와 눈금이 같은 기준이어야 읽힌다.
let holdEntryOn = false;

const HOLD_ENTRY_COLOR = {
  DIRECT:   { fill: 'rgba(196,110,42,0.32)',  line: '#e08a3c', label: 'DIRECT',   ko: '직진' },
  PARALLEL: { fill: 'rgba(38,132,80,0.32)',   line: '#3fbf7f', label: 'PARALLEL', ko: '평행' },
  TEARDROP: { fill: 'rgba(48,110,190,0.32)',  line: '#5aa7f0', label: 'TEARDROP', ko: '눈물방울' },
};

// 그릴 홀딩을 고른다 — 활성 지점의 홀딩, 없으면 그 뒤로 처음 나오는 홀딩.
// (아직 활성 웨이포인트가 아니어도 미리 보고 준비할 수 있어야 한다)
// 종전에는 계획의 첫 홀딩을 골라, 이미 지나온 홀딩의 그림이 남았다.
// 앞에 홀딩이 없으면(모두 지나왔으면) 종전처럼 첫 홀딩을 보인다.
function _holdEntryTarget() {
  const wps = S.wps || [], a = Math.max(0, S.awp | 0);
  let wp = null;
  for (let i = a; i < wps.length && !wp; i++) if (wps[i] && wps[i].hold) wp = wps[i];
  if (!wp) wp = wps.find(w => w && w.hold);
  if (!wp) return null;
  const h = wp.hold;
  return { fix: { lat: wp.lat, lon: wp.lon, ident: wp.ident || 'WPT' },
           right: h.dir !== 'L', crs: +h.crs,
           legType: h.legType === 'DIST' ? 'DIST' : 'TIME',
           legVal: +h.legVal || (h.legType === 'DIST' ? 5 : 60) };
}

// 진입 구역의 경계를 _holdEntryType 에서 되읽는다(규칙을 베끼지 않는다).
// 반환: [{type, from, to}] — 진방위 기준, from→to 는 시계방향.
function holdEntrySectors(crs, right) {
  const at = θ => _holdEntryType(normA(θ + 180), crs, right);
  const runs = [];
  for (let θ = 0; θ < 360; θ += 0.5) {
    const t = at(θ);
    const last = runs[runs.length - 1];
    if (last && last.type === t) last.to = θ + 0.5;
    else runs.push({ type: t, from: θ, to: θ + 0.5 });
  }
  // 0° 를 걸쳐 이어지는 구역은 하나로 잇는다
  if (runs.length > 1 && runs[0].type === runs[runs.length - 1].type) {
    const first = runs.shift();
    runs[runs.length - 1].to = first.to + 360;
  }
  return runs;
}

function drawHoldEntry() {
  const wrap = document.getElementById('map-wrap');
  const cv = document.getElementById('hold-entry-canvas');
  if (!wrap || !cv || !wrap.classList.contains('hold-entry-on')) return;
  const info = document.getElementById('hold-entry-info');
  const T = _holdEntryTarget();
  const fixEl = document.getElementById('hold-entry-fix');

  const W = cv.clientWidth || 210, H = cv.clientHeight || 210;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);

  if (!T) {
    if (fixEl) fixEl.textContent = '—';
    g.fillStyle = '#4a5866';
    g.font = '10px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText('설정된 홀딩이 없습니다', W / 2, H / 2 - 6);
    g.fillText('FPL → 웨이포인트 → HOLD', W / 2, H / 2 + 10);
    if (info) info.innerHTML = '비행계획의 웨이포인트에 홀딩을 넣으면 여기에 진입 구역이 그려집니다.';
    return;
  }

  const cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 12;
  const P = m => [cx + R * Math.sin(m * D2R), cy - R * Math.cos(m * D2R)];   // 자방위 → 원둘레
  const at = (m, r) => [cx + r * Math.sin(m * D2R), cy - r * Math.cos(m * D2R)];

  // ── 진입 구역 ──
  const sectors = holdEntrySectors(T.crs, T.right);
  sectors.forEach(s => {
    const c = HOLD_ENTRY_COLOR[s.type];
    if (!c) return;
    // 캔버스 각은 3시 방향 0°·시계방향. 자방위 m 은 12시 0° 이므로 m − 90.
    const a0 = (toMag(s.from) - 90) * D2R, a1 = a0 + (s.to - s.from) * D2R;
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, a0, a1); g.closePath();
    g.fillStyle = c.fill; g.fill();
    g.strokeStyle = c.line; g.lineWidth = 1; g.stroke();
  });
  // 구역 이름 — 부채꼴 한가운데
  g.font = 'bold 9px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  sectors.forEach(s => {
    const c = HOLD_ENTRY_COLOR[s.type];
    if (!c) return;
    const [lx, ly] = at(toMag((s.from + s.to) / 2), R * 0.7);
    // 밑에 부채꼴·눈금·패턴이 깔려 있어 글자만 얹으면 읽히지 않는다
    g.lineWidth = 3; g.strokeStyle = 'rgba(6,10,14,0.85)';
    g.strokeText(c.label, lx, ly);
    g.fillStyle = c.line;
    g.fillText(c.label, lx, ly);
  });

  // ── 나침반 눈금 ──
  g.strokeStyle = '#3d4a58'; g.lineWidth = 1;
  for (let m = 0; m < 360; m += 10) {
    const long = m % 30 === 0;
    const [x0, y0] = at(m, R), [x1, y1] = at(m, R - (long ? 8 : 4));
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  }
  g.fillStyle = '#8fa6bb'; g.font = '8px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Arial, sans-serif';
  for (let m = 0; m < 360; m += 30) {
    const [lx, ly] = at(m, R - 16);
    g.fillText(m === 0 ? 'N' : String(m / 10).padStart(2, '0'), lx, ly);
  }

  // ── 홀딩 패턴 ──
  // 픽스에서 본 방위·거리로 놓는다. 부채꼴·눈금·기준선과 같은 at() 을 쓰므로
  // 인바운드 레그가 기준선 위에 정확히 얹힌다. (종전에는 좌표 오프셋을 편차만큼
  // 직접 돌렸는데 방향이 반대라 패턴만 18° 어긋나 있었다 — 각도 변환을 두 벌
  // 두면 이런 일이 난다)
  const pts = holdPatternLatLngs(T.fix, { dir: T.right ? 'R' : 'L', crs: T.crs,
                                          legType: T.legType, legVal: T.legVal });
  const pol = pts.map(p => ({ m: toMag(bearing(T.fix.lat, T.fix.lon, p[0], p[1])),
                              d: distance(T.fix.lat, T.fix.lon, p[0], p[1]) }));
  let ext = 0.5;
  pol.forEach(q => { ext = Math.max(ext, q.d); });
  const pxPerNM = (R * 0.62) / ext;
  g.beginPath();
  pol.forEach((q, i) => {
    const [x, y] = at(q.m, q.d * pxPerNM);
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  });
  g.strokeStyle = '#d0d6dd'; g.lineWidth = 1.6; g.stroke();

  // ── 인바운드 코스 기준선 ──
  // 구역은 이 선에서 각도를 재어 나눈다. 종전에는 픽스로 들어오는 쪽(반대편)
  // 반쪽만 그려서, 정작 평행·눈물방울을 가르는 연장선 쪽에는 아무 선이 없었다.
  // 눈에 띄는 선이 기준이 아닌 쪽에 있으니 거꾸로 읽기 딱 좋았다.
  // 지도의 홀딩 인바운드 연장선처럼 픽스를 지나 반대편까지 긋는다.
  const inbM = toMag(T.crs);
  const [hx, hy] = at(normA(inbM + 180), R);   // 인바운드 레그가 들어오는 쪽
  const [ex, ey] = at(inbM, R);                // 픽스 너머 — 연장선
  g.strokeStyle = '#ffd54f'; g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(hx, hy); g.lineTo(cx, cy); g.stroke();
  g.setLineDash([5, 4]);
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(ex, ey); g.stroke();
  g.setLineDash([]);
  // 픽스로 향하는 방향 화살표 — 어느 쪽이 인바운드인지 선만으로는 모른다
  const [px, py] = at(normA(inbM + 180), R * 0.45);
  g.save(); g.translate(px, py); g.rotate(inbM * D2R);
  g.fillStyle = '#ffd54f';
  g.beginPath(); g.moveTo(0, -6); g.lineTo(4, 4); g.lineTo(-4, 4); g.closePath(); g.fill();
  g.restore();
  // 기준선 각도 — 연장선 끝에 적는다(구역 경계가 이 각도다)
  g.font = 'bold 8px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // 항공기가 연장선 위로 들어오면 글자와 겹치므로 선에서 살짝 비켜 놓는다
  const [qx0, qy0] = at(inbM, R * 0.86);
  const qx = qx0 + 9 * Math.sin((inbM + 90) * D2R), qy = qy0 - 9 * Math.cos((inbM + 90) * D2R);
  g.lineWidth = 3; g.strokeStyle = 'rgba(6,10,14,0.85)';
  g.strokeText(fmtA(inbM), qx, qy);
  g.fillStyle = '#ffd54f'; g.fillText(fmtA(inbM), qx, qy);

  // ── 픽스 ──
  g.fillStyle = '#fff';
  g.beginPath(); g.arc(cx, cy, 3, 0, 2 * Math.PI); g.fill();

  // ── 항공기 — 픽스에서 본 실제 방위·거리에 놓는다 ──
  const brgT = bearing(T.fix.lat, T.fix.lon, S.lat, S.lon);   // 픽스 → 항공기
  const dist = distance(S.lat, S.lon, T.fix.lat, T.fix.lon);
  const apprT = normA(brgT + 180);                            // 픽스로 향하는 접근방향
  const entry = _holdEntryType(apprT, T.crs, T.right);
  const rAc = Math.min(R * 0.9, Math.max(6, dist * pxPerNM));
  const [ax, ay] = at(toMag(brgT), rAc);
  g.save();
  g.translate(ax, ay); g.rotate(toMag(apprT) * D2R);
  g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath();
  g.fill(); g.stroke();
  g.restore();
  // 접근방향 화살(항공기 → 픽스)
  const ec = HOLD_ENTRY_COLOR[entry];
  g.strokeStyle = ec ? ec.line : '#fff'; g.lineWidth = 2;
  g.setLineDash([4, 3]);
  g.beginPath(); g.moveTo(ax, ay); g.lineTo(cx, cy); g.stroke();
  g.setLineDash([]);

  // ── 글자 ──
  if (fixEl) fixEl.textContent = (T.fix.ident || 'WPT');
  if (info) {
    const outHdg = fmtA(toMag(normA(T.crs + 180)));
    const inHdg  = fmtA(toMag(T.crs));
    const leg = T.legType === 'DIST' ? T.legVal + ' NM'
              : (T.legVal >= 60 ? (T.legVal / 60) + ':' + String(T.legVal % 60).padStart(2, '0')
                                : T.legVal + 's');
    info.innerHTML =
      `<div style="color:${ec ? ec.line : '#fff'};font-weight:bold;font-size:12px;">` +
      `${ec ? ec.label : entry} <span style="font-size:10px;">${ec ? ec.ko : ''} 진입</span></div>` +
      `픽스 기준 <b>${fmtA(toMag(brgT))}°M</b> 에서 접근 · <b>${uDist(dist)}</b><br>` +
      `<span style="color:#67788a;">기수 ${fmtA(toMag(apprT))}°</span> · ` +
      `인바운드 <b>${fmtA(inbM)}°M</b> · ${T.right ? '우선회' : '좌선회'} · 레그 ${leg}<br>` +
      `<span style="color:#67788a;">바람 보정 기수 — 인바운드 ${inHdg}° / 아웃바운드 ${outHdg}°</span>`;
  }
}

// HOLD 버튼 — 진입 판정 레이어 표시/숨김
function toggleHoldEntry() {
  const wrap = document.getElementById('map-wrap');
  if (!wrap) return;
  if (!holdEntryOn && !_holdEntryTarget()) {
    uiToast('설정된 홀딩이 없습니다 — FPL 에서 웨이포인트를 골라 HOLD 를 넣어 주세요.', 'warn');
    return;
  }
  holdEntryOn = wrap.classList.toggle('hold-entry-on');
  const b = document.getElementById('map-hold-btn');
  if (b) b.classList.toggle('active', holdEntryOn);
  if (holdEntryOn) { try { drawHoldEntry(); } catch (e) { _swallow(e); } }
}

// 항공기가 움직이는 동안 계속 다시 그린다(꺼져 있으면 첫 줄에서 곧장 빠진다)
appEvery('holdEntry', 400, drawHoldEntry, { visual: true });
