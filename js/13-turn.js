// ══════════════════════════════════════════════════════════════════
//  13-turn — 선회를 그린 항로선 · 선회 예고 · 진행 예측선
//    · 지도의 비행계획 선이 꺾이는 곳마다 '지금 속도로 실제로 도는 길'(fly-by 호)을 그린다
//    · 다음 지점에서 꺾기 몇 초 전에 새 방위와 선회 방향을 알린다(띠 + 음성)
//    · 기체 앞에 1·2·5분 뒤 위치를 눈금으로 찍은 예측선(선회 중이면 휘어진다)
// ══════════════════════════════════════════════════════════════════

// ── 선회 반경 ─────────────────────────────────────────────────────
// 표준율 선회(3°/s). 빠르면 표준율에 필요한 경사가 커지므로 경사 25° 에서 멈춘다.
//   r = V/ω (표준율) · r = V²/(g·tan25°) (경사 제한)
const TURN_RATE_DPS = 3, TURN_MAX_BANK = 25, TURN_MIN_KT = 20;
function turnRadiusNm(kt) {
  const v = Math.max(0, kt || 0) * 0.514444;          // m/s
  if (v <= 0) return 0;
  const rStd = v / (TURN_RATE_DPS * Math.PI / 180);
  const rBank = v * v / (9.81 * Math.tan(TURN_MAX_BANK * Math.PI / 180));
  return Math.max(rStd, rBank) / 1852;
}
function turnBankDeg(kt) {
  const v = Math.max(0, kt || 0) * 0.514444;
  return Math.min(TURN_MAX_BANK, Math.atan(v * TURN_RATE_DPS * Math.PI / 180 / 9.81) * 180 / Math.PI);
}
// 지금 그릴 속도 — 날고 있으면 지상속도, 아니면 계획 속도(PLAN 의 계획 TAS)
function turnSpeedKt() {
  const gs = _flGsKt();
  if (gs >= TURN_MIN_KT) return gs;
  try { return fpPlanKt(); } catch (e) { return 90; }
}

// ── 지점 하나에서의 선회(fly-by) ─────────────────────────────────
// 들어오는 방향(a→b)과 나가는 방향(b→c), 그리고 반경으로 호를 만든다.
// 꺾기 시작점까지의 거리(lead) = r·tan(Δ/2). 앞뒤 구간의 절반을 넘으면 반경을 줄여 맞춘다.
const TURN_MIN_DEG = 3;
function turnAt(i, kt) {
  const a = S.wps[i - 1], b = S.wps[i], c = S.wps[i + 1];
  if (!a || !b || !c) return null;
  if (b.hold || b.flyover || b.arc || c.arc) return null;     // 홀딩·DME 호는 제 모양대로
  const inb = normA(bearing(b.lat, b.lon, a.lat, a.lon) + 180);
  const outb = bearing(b.lat, b.lon, c.lat, c.lon);
  const dlt = normAS(outb - inb);                             // + 우선회 · − 좌선회
  const ad = Math.abs(dlt);
  if (ad < TURN_MIN_DEG) return null;
  let r = turnRadiusNm(kt == null ? turnSpeedKt() : kt);
  if (!(r > 0)) return null;
  const half = Math.min(distance(a.lat, a.lon, b.lat, b.lon), distance(b.lat, b.lon, c.lat, c.lon)) / 2;
  const tanH = Math.tan(Math.min(ad, 170) / 2 * Math.PI / 180);
  let lead = r * tanH;
  if (lead > half) { lead = half; r = lead / tanH; }
  const p1 = destPoint(b.lat, b.lon, normA(inb + 180), lead);
  const p2 = destPoint(b.lat, b.lon, outb, lead);
  const side = dlt > 0 ? 90 : -90;
  const ctr = destPoint(p1[0], p1[1], normA(inb + side), r);
  return { i, inb, outb, dlt, right: dlt > 0, r, lead, p1, p2, ctr };
}
function turnArcPoints(t, n) {
  const b1 = bearing(t.ctr[0], t.ctr[1], t.p1[0], t.p1[1]);
  const sweep = t.dlt;                                         // 중심에서 본 방위도 같은 만큼 돈다
  const k = Math.max(4, n || Math.ceil(Math.abs(sweep) / 6));
  const pts = [];
  for (let j = 0; j <= k; j++) pts.push(destPoint(t.ctr[0], t.ctr[1], normA(b1 + sweep * j / k), t.r));
  return pts;
}
// 활성 지점에서 꺾기 시작점까지의 거리 — GPS 자동 넘김이 이 앞에서 다음 지점으로 넘긴다
function turnLeadNm(i, kt) {
  try { const t = turnAt(i, kt); return t ? t.lead : 0; } catch (e) { return 0; }
}

// ── 지도 항로선 ──────────────────────────────────────────────────
// updateWpMarkers 가 직선으로 그린 뒤, 꺾이는 지점마다 그 꼭짓점을 호로 바꾼다.
// 웨이포인트 점은 그대로 꼭짓점에 둔다(지점 위치는 바뀌지 않는다 — 그 앞에서 돌 뿐).
let routeTurnsOn = true;
try { routeTurnsOn = localStorage.getItem('routeTurns') !== '0'; } catch (e) { _swallow(e); }
let _turnKtDrawn = null;
function routeTurnCoords(kt) {
  const out = [];
  S.wps.forEach((wp, i) => {
    if (i > 0 && wp.arc) {
      const prev = S.wps[i - 1];
      arcPoints(prev.lat, prev.lon, wp.lat, wp.lon, wp.arc.clat, wp.arc.clon, wp.arc.dir, 48).forEach(p => out.push(p));
      return;
    }
    const t = routeTurnsOn ? turnAt(i, kt) : null;
    if (t) turnArcPoints(t).forEach(p => out.push(p));
    else out.push([wp.lat, wp.lon]);
  });
  return out;
}
function routeTurnsRedraw() {
  if (typeof routeLine === 'undefined') return;
  const kt = turnSpeedKt();
  _turnKtDrawn = kt;
  const c = routeTurnCoords(kt);
  routeLine.setLatLngs(c);
  routeCasing.setLatLngs(c);
}
(function hookRouteLine() {
  if (typeof updateWpMarkers !== 'function') return;
  const orig = updateWpMarkers;
  updateWpMarkers = function () {
    const r = orig.apply(this, arguments);
    try { routeTurnsRedraw(); } catch (e) { _swallow(e); }
    return r;
  };
})();
function routeTurnsToggle() {
  routeTurnsOn = !routeTurnsOn;
  try { localStorage.setItem('routeTurns', routeTurnsOn ? '1' : '0'); } catch (e) { _swallow(e); }
  routeTurnsRedraw();
}
// 속도가 바뀌면 호도 바뀐다 — 10% 넘게 달라졌을 때만 다시 그린다
setInterval(() => {
  try {
    if (!S.wps || S.wps.length < 3) return;
    const kt = turnSpeedKt();
    if (_turnKtDrawn == null || Math.abs(kt - _turnKtDrawn) > Math.max(5, _turnKtDrawn * 0.1)) routeTurnsRedraw();
  } catch (e) { _swallow(e); }
}, 2000);

// ── 선회 예고 ────────────────────────────────────────────────────
// 활성 지점의 꺾기 시작점까지 TURN_WARN_S 초 남으면 띠를 띄우고 한 번 말한다.
const TURN_WARN_S = 15, TURN_WARN_MIN_DEG = 15;
let _turnSaid = '';
function turnAdvice() {
  if (!S.wps || S.awp < 1 || S.awp + 1 >= S.wps.length) return null;
  const gs = _flGsKt();
  if (gs < TURN_MIN_KT) return null;
  const t = turnAt(S.awp, gs);
  if (!t || Math.abs(t.dlt) < TURN_WARN_MIN_DEG) return null;
  const w = S.wps[S.awp];
  const d = distance(S.lat, S.lon, w.lat, w.lon);
  const toTurnS = (d - t.lead) / gs * 3600;
  return { t, toTurnS, ident: w.ident, next: S.wps[S.awp + 1].ident, crsM: toMag(t.outb), gs };
}
function turnAlertTick() {
  const el = document.getElementById('turn-alert');
  if (!el) return;
  let cls = '', txt = '';
  const flying = (typeof gpsMode !== 'undefined' && gpsMode) || S.running;
  const a = flying ? turnAdvice() : null;
  if (a && a.toTurnS <= TURN_WARN_S && a.toTurnS > -20) {
    const dir = a.t.right ? '우' : '좌';
    const crs = String(Math.round(a.crsM) % 360 || 360).padStart(3, '0');
    cls = 'on';
    txt = a.toTurnS > 1 ? `${a.t.right ? '↱' : '↰'} ${Math.round(a.toTurnS)}초 후 ${dir}선회 → ${crs}° (${a.next})`
                        : `${a.t.right ? '↱' : '↰'} 지금 ${dir}선회 → ${crs}° (${a.next})`;
    const key = `${S.awp}:${a.ident}`;
    if (_turnSaid !== key) {
      _turnSaid = key;
      try { if (typeof voiceSay === 'function' && voiceEnabled()) voiceSay(`곧 ${dir}선회. 방위 ${voiceBearing(a.crsM)}`, 'turn:' + key, 30000); } catch (e) { _swallow(e); }
    }
  }
  if (el.className !== cls) el.className = cls;
  if (el.textContent !== txt) el.textContent = txt;
}
(function turnAlertInit() {
  const st = document.getElementById('alert-stack');
  if (!st || document.getElementById('turn-alert')) return;
  const el = document.createElement('div');
  el.id = 'turn-alert';
  st.appendChild(el);
})();
setInterval(() => { try { turnAlertTick(); } catch (e) { _swallow(e); } }, 1000);

// ── 진행 예측선 — 1·2·5분 뒤 ─────────────────────────────────────
// 지금 선회율을 그대로 두면 어디에 있을지. 선회율은 시뮬이면 경사로, GPS 면 최근 4초의
// 진로 변화로 잡는다. 1분까지는 붉은 속도 벡터가 이미 그리므로 이어서 5분까지 점선으로 잇는다.
let trendOn = true;
try { trendOn = localStorage.getItem('trendVec') !== '0'; } catch (e) { _swallow(e); }
const TREND_MIN = [1, 2, 5];
const _trendHist = [];
let _trendLine = null, _trendTicks = null;
function _trendTurnRate() {
  try {
    if (!(typeof gpsMode !== 'undefined' && gpsMode)) {
      const v = Math.max(10, S.spd || 0) * 0.514444;
      return Math.abs(S.bnk) > 2 ? 9.81 * Math.tan(S.bnk * D2R) / v / D2R : 0;
    }
  } catch (e) { _swallow(e); }
  if (_trendHist.length < 2) return 0;
  const a = _trendHist[0], b = _trendHist[_trendHist.length - 1];
  const dt = (b.t - a.t) / 1000;
  if (dt < 1.5) return 0;
  const r = normAS(b.h - a.h) / dt;
  return Math.abs(r) < 0.5 ? 0 : Math.max(-6, Math.min(6, r));
}
// 반환: [[lat,lon]...] 5분까지(10초 간격) + 눈금 위치
function trendPath(gs, trk, rate) {
  const pts = [[S.lat, S.lon]], ticks = [];
  let lat = S.lat, lon = S.lon, h = trk, turned = 0;
  const dt = 10;
  for (let s = dt; s <= TREND_MIN[TREND_MIN.length - 1] * 60; s += dt) {
    const p = destPoint(lat, lon, h, gs * dt / 3600);
    lat = p[0]; lon = p[1];
    pts.push([lat, lon]);
    if (TREND_MIN.includes(s / 60)) ticks.push({ min: s / 60, lat, lon });
    if (Math.abs(turned) < 360) { h = normA(h + rate * dt); turned += rate * dt; }
  }
  return { pts, ticks };
}
function trendRedraw() {
  if (typeof leafMap === 'undefined') return;
  if (!_trendLine) {
    _trendLine = L.polyline([], { color: '#ff6e6e', weight: 1.5, dashArray: '3 5', opacity: 0.85, interactive: false }).addTo(leafMap);
    _trendTicks = L.layerGroup().addTo(leafMap);
  }
  _trendTicks.clearLayers();
  const gs = _flGsKt();
  const flying = (typeof gpsMode !== 'undefined' && gpsMode) || S.running;
  if (!trendOn || !flying || gs < 5) { _trendLine.setLatLngs([]); return; }
  const trk = S.hdg || 0;
  const tp = trendPath(gs, trk, _trendTurnRate());
  _trendLine.setLatLngs(tp.pts);
  tp.ticks.forEach(k => {
    _trendTicks.addLayer(L.circleMarker([k.lat, k.lon], { radius: 3, color: '#000', weight: 1, fillColor: '#ff6e6e', fillOpacity: 1, interactive: false }));
    _trendTicks.addLayer(L.marker([k.lat, k.lon], { interactive: false, keyboard: false,
      icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="trend-lbl">${k.min}′</div>` }) }));
  });
}
function trendToggle() {
  trendOn = !trendOn;
  try { localStorage.setItem('trendVec', trendOn ? '1' : '0'); } catch (e) { _swallow(e); }
  trendRedraw();
}
setInterval(() => {
  try {
    _trendHist.push({ t: Date.now(), h: S.hdg || 0 });
    while (_trendHist.length && Date.now() - _trendHist[0].t > 4500) _trendHist.shift();
    trendRedraw();
  } catch (e) { _swallow(e); }
}, 1000);

appRegister({ routeTurnsToggle, trendToggle });
