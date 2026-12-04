// ══════════════════════════════════════════════════════════════════
//  32-smooth — 항공기를 매끄럽게: GPS 측정 사이를 지금 속도 · 항적으로 이어 그린다
// ══════════════════════════════════════════════════════════════════
// GPS 는 1~3초마다 한 번 온다. 그대로 그리면 그때마다 지도 · 카메라가 툭툭 뛴다.
//   · 측정 사이: 마지막 측정에서 항적 방향으로 '속도 × 지난 시간' 만큼 나아간 자리(추측 위치)
//     — 승강률로 고도도. 다음 측정이 늦어도 측정 간격의 1.5배(최대 5초)까지만 내다본다.
//   · 새 측정이 오면: 그 순간 보일 자리와 새 자리의 차이를 0.5초에 걸쳐 녹여 없앤다(뛰지 않게)
//   · 기수: 측정마다 바뀌는 값을 0.35초에 걸쳐 따라 돈다
//   · 1NM 넘게 뛰면(모의 비행 · 위치 고침) 녹이지 않고 기수까지 바로 옮긴다
// 화면에 보이는 것만 바꾼다 — S(항법 · 경보 · 기록)는 그대로 측정값이다.
//
// 쓰는 곳: 3D 조종석 · 외부 보기(31-view3d.js)와 2D 지도의 항공기 · 따라가기 · HDG↑(05-gps.js)
const ACS_TAU = 0.5, ACS_HDG_TAU = 0.35, ACS_MAX_S = 5, ACS_MIN_KT = 5;
const ACS = { fix: null, off: [0, 0, 0], offT: 0, hdg: null, t: 0, shown: null };

function _acsPred(f, now) {
  if (!f.run) return { lat: f.lat, lon: f.lon, alt: f.alt };
  const dt = Math.min((now - f.t) / 1000, f.cap);
  const p = destPoint(f.lat, f.lon, f.trk, f.gs * dt / 3600);
  return { lat: p[0], lon: p[1], alt: f.alt + f.vs * dt / 60 };
}
// 그 시각에 보일 자리(추측 위치 + 녹고 있는 어긋남)
function _acsPos(now) {
  const p = _acsPred(ACS.fix, now), k = Math.exp(-Math.max(0, now - ACS.offT) / 1000 / ACS_TAU), o = ACS.off;
  return { lat: p.lat + o[0] * k, lon: p.lon + o[1] * k, alt: p.alt + o[2] * k };
}
function _acsFix(now) {
  const f = ACS.fix;
  if (f && f.lat === S.lat && f.lon === S.lon && f.alt === S.alt) return;
  const n = { lat: S.lat, lon: S.lon, alt: S.alt || 0, t: now, trk: Number.isFinite(S.hdg) ? S.hdg : 0, gs: 0, vs: 0, cap: 0, run: false };
  if (f) {
    const dt = (now - f.t) / 1000, dNM = distance(f.lat, f.lon, n.lat, n.lon);
    const meas = dt > 0 ? dNM / dt * 3600 : 0;
    // 속도는 GPS 가 준 값(S.spd — 없으면 05-gps 가 두 측정에서 낸다). 0 이면 서 있는 것이다
    // (움직인 거리로 속도를 지어내면 위치를 고친 순간이동을 빠른 비행으로 보고 엉뚱한 쪽으로 내다본다)
    const gs = Number.isFinite(S.spd) ? S.spd : meas;
    n.trk = dNM > 0.001 ? bearing(f.lat, f.lon, n.lat, n.lon) : f.trk;
    // 측정이 꾸준히 오고(0.2~10초) · 움직임이 속도와 맞을 때만 내다본다(정지 · 제자리 비행 · 1NM 넘는 순간이동은 아님)
    n.run = dt >= 0.2 && dt <= 10 && dNM < 1 && gs >= ACS_MIN_KT && meas > gs * 0.5 && meas < gs * 2;
    if (n.run) { n.gs = gs; n.vs = Number.isFinite(S.vs) ? S.vs : 0; n.cap = Math.min(ACS_MAX_S, dt * 1.5); }
  }
  // 지금 보일 자리 → 새 자리의 차이는 녹여 없앤다(1NM · 2,000ft 넘게 뛰면 바로)
  // (마지막으로 그린 자리가 아니라 '지금' 보일 자리와 견준다 — 그리기가 잠시 쉬었어도 어긋나지 않게)
  const d = f ? _acsPos(now) : null;
  ACS.off = [0, 0, 0];
  if (d && distance(d.lat, d.lon, n.lat, n.lon) < 1 && Math.abs(d.alt - n.alt) < 2000) ACS.off = [d.lat - n.lat, d.lon - n.lon, d.alt - n.alt];
  else ACS.hdg = null;                               // 처음 · 순간이동 — 기수도 바로 맞춘다
  ACS.offT = now;
  ACS.fix = n;
}
// 지금 보일 자리 { lat, lon, alt(ft), hdg }
function acSmooth(now) {
  if (now == null) now = performance.now();
  _acsFix(now);
  const p = _acsPos(now);
  const h = Number.isFinite(S.hdg) ? S.hdg : 0;
  if (ACS.hdg == null || !ACS.t || now - ACS.t > 2000) ACS.hdg = h;
  else ACS.hdg = normA(ACS.hdg + normAS(h - ACS.hdg) * (1 - Math.exp(-Math.max(0, now - ACS.t) / 1000 / ACS_HDG_TAU)));
  ACS.t = now;
  ACS.shown = { lat: p.lat, lon: p.lon, alt: p.alt, hdg: ACS.hdg };
  return ACS.shown;
}
// 아직 움직이는 중인가(내다보는 중 · 어긋남이 녹는 중 · 기수가 도는 중) — 2D 는 그동안만 화면마다 그린다
function acSmoothBusy(now) {
  const f = ACS.fix;
  if (!f) return false;
  if (now == null) now = performance.now();
  if (f.run && (now - f.t) / 1000 < f.cap + 0.05) return true;
  if ((ACS.off[0] || ACS.off[1]) && Math.exp(-(now - ACS.offT) / 1000 / ACS_TAU) > 0.003) return true;
  return ACS.hdg != null && Number.isFinite(S.hdg) && Math.abs(normAS(S.hdg - ACS.hdg)) > 0.1;
}

// ── 2D 지도 ──────────────────────────────────────────────────────────
// GPS 가 켜져 있을 때만 매끄럽게 한다. 손으로 위치를 옮기거나(항공기 끌기 · CDU 위치 입력)
// GPS 가 꺼져 있으면 종전대로 넣은 값 그대로(그 자리로 곧장).
function acPos2d() {
  if (typeof gpsMode !== 'undefined' && gpsMode && !(typeof acDragging !== 'undefined' && acDragging)) return acSmooth();
  return { lat: S.lat, lon: S.lon, alt: S.alt, hdg: S.hdg || 0 };
}
const AC2 = { raf: 0, last: 0 };
function _ac2On() {
  if (typeof gpsMode === 'undefined' || !gpsMode || acDragging) return false;
  if (typeof _view3dOn !== 'undefined' && _view3dOn) return false;   // 3D 는 31-view3d 가 맡는다
  if (appHidden()) return false;
  const m = document.getElementById('map');
  return !!(m && m.offsetWidth);
}
// 측정 사이 동안 화면마다(초당 30번 · 절전이면 15번) 항공기 · 따라가기 · HDG↑ 를 옮긴다. 멈춰 있으면 쉰다.
function _ac2Frame(ts) {
  if (!_ac2On()) { AC2.raf = 0; return; }
  const gap = typeof batSaverOn === 'function' && batSaverOn() ? 66 : 33;
  const dark = typeof appDark === 'function' && appDark();
  if (ts - AC2.last >= gap - 4 && !dark) {
    AC2.last = ts;
    try { acDraw2d(acSmooth()); } catch (e) { _swallow(e); }
  }
  AC2.raf = acSmoothBusy() ? requestAnimationFrame(_ac2Frame) : 0;   // 고리는 하나만
}
function ac2Run() { if (!AC2.raf && _ac2On() && acSmoothBusy()) AC2.raf = requestAnimationFrame(_ac2Frame); }
