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
// ── 통과형(fly-over) 지점 ─────────────────────────────────────────
// 지점 바로 위를 지난 뒤 반경 r 로 돌아, 다음 지점을 향해 똑바로 나간다.
// 반환: { pts: 지점 → 호 → 접선점, right, dlt, outb(접선점에서 다음 지점 방위) } | null
function flyOverTurn(i, kt) {
  const a = S.wps[i - 1], b = S.wps[i], c = S.wps[i + 1];
  if (!a || !b || !c || !b.flyover || b.hold || b.arc || c.arc) return null;
  const inb = normA(bearing(b.lat, b.lon, a.lat, a.lon) + 180);
  const dlt = normAS(bearing(b.lat, b.lon, c.lat, c.lon) - inb);
  if (Math.abs(dlt) < TURN_MIN_DEG) return null;
  const r = turnRadiusNm(kt == null ? turnSpeedKt() : kt);
  if (!(r > 0)) return null;
  const right = dlt > 0;
  const o = { lat: b.lat, lon: b.lon };
  const xy = (la, lo) => [(lo - o.lon) * 60 * Math.cos(o.lat * D2R), (la - o.lat) * 60];
  const ctr = destPoint(b.lat, b.lon, normA(inb + (right ? 90 : -90)), r);
  const O = xy(ctr[0], ctr[1]), P = xy(c.lat, c.lon);
  const dx = P[0] - O[0], dy = P[1] - O[1], dd = Math.hypot(dx, dy);
  if (dd <= r * 1.01) return null;                       // 다음 지점이 선회원 안 — 그 모양으로는 못 간다
  // 원 위 접선점 두 개 중, 도는 방향으로 가다 다음 지점을 똑바로 향하게 되는 것
  const th = Math.atan2(dy, dx), al = Math.acos(r / dd);
  const cand = [th + al, th - al].map(q => [O[0] + r * Math.cos(q), O[1] + r * Math.sin(q)]);
  const vel = T => { const vx = T[0] - O[0], vy = T[1] - O[1]; return right ? [vy, -vx] : [-vy, vx]; };   // 시계/반시계 접선
  const score = T => { const v = vel(T), w = [P[0] - T[0], P[1] - T[1]]; return (v[0] * w[0] + v[1] * w[1]) / (Math.hypot(...v) * Math.hypot(...w)); };
  const T = score(cand[0]) > score(cand[1]) ? cand[0] : cand[1];
  // 지점(B)에서 접선점(T)까지 도는 각
  const ang = q => Math.atan2(q[1] - O[1], q[0] - O[0]);
  let sweep = ang(T) - ang(xy(b.lat, b.lon));
  if (right) { while (sweep > 0) sweep -= 2 * Math.PI; } else { while (sweep < 0) sweep += 2 * Math.PI; }
  const n = Math.max(4, Math.ceil(Math.abs(sweep) / (6 * D2R)));
  const a0 = ang(xy(b.lat, b.lon)), pts = [[b.lat, b.lon]];
  for (let k = 1; k <= n; k++) {
    const q = a0 + sweep * k / n;
    pts.push([o.lat + (O[1] + r * Math.sin(q)) / 60, o.lon + (O[0] + r * Math.cos(q)) / 60 / Math.cos(o.lat * D2R)]);
  }
  const tl = pts[pts.length - 1];
  return { pts, right, dlt, r, outb: bearing(tl[0], tl[1], c.lat, c.lon) };
}
function wpFlyToggle(i) {
  const w = S.wps[i]; if (!w) return;
  if (w.flyover) delete w.flyover; else w.flyover = true;
  try { _fplPersist(); } catch (e) { _swallow(e); }
  updateWpMarkers(); fpRender();
}
// 지점 카드에 '선회 방식' — 미리 돈다(fly-by, 기본) / 지점 위를 지나서 돈다(fly-over)
appOn('plan:wpt', (area, i) => {
  const w = S.wps[i]; if (!w || i === 0 || i === S.wps.length - 1) return;
  const box = area.querySelector('.fp-panel-border') || area;
  box.insertAdjacentHTML('beforeend',
    `<div class="wpt-fly"><span>선회 방식</span>` +
    `<b data-act="wpFlyToggle" data-arg='[${i}]' class="${w.flyover ? '' : 'on'}">↪ 미리 돌기 (fly-by)</b>` +
    `<b data-act="wpFlyToggle" data-arg='[${i}]' class="${w.flyover ? 'on' : ''}">⊙ 지나서 돌기 (fly-over)</b></div>`);
});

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
    const f = routeTurnsOn && !t ? flyOverTurn(i, kt) : null;
    if (t) turnArcPoints(t).forEach(p => out.push(p));
    else if (f) f.pts.forEach(p => out.push(p));        // 지점 위를 지난 뒤 돌아 다음 지점으로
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
appOn('route:changed', routeTurnsRedraw);
function routeTurnsToggle() {
  routeTurnsOn = !routeTurnsOn;
  appStore.setFlag('routeTurns', routeTurnsOn);
  routeTurnsRedraw();
}
// 속도가 바뀌면 호도 바뀐다 — 10% 넘게 달라졌을 때만 다시 그린다
appEvery('routeTurns', 2000, () => {
  if (!S.wps || S.wps.length < 3) return;
  const kt = turnSpeedKt();
  if (_turnKtDrawn == null || Math.abs(kt - _turnKtDrawn) > Math.max(5, _turnKtDrawn * 0.1)) routeTurnsRedraw();
}, { visual: true });

// ── 선회 예고 ────────────────────────────────────────────────────
// 활성 지점의 꺾기 시작점까지 TURN_WARN_S 초 남으면 띠를 띄우고 한 번 말한다.
const TURN_WARN_S = 15, TURN_WARN_MIN_DEG = 15;
let _turnSaid = '';
function turnAdvice() {
  if (!S.wps || S.awp < 1 || S.awp + 1 >= S.wps.length) return null;
  const gs = _flGsKt();
  if (gs < TURN_MIN_KT) return null;
  const w0 = S.wps[S.awp];
  if (w0.flyover) {                                       // 통과형 — 지점 위에 닿는 순간 돈다
    const f = flyOverTurn(S.awp, gs);
    if (!f || Math.abs(f.dlt) < TURN_WARN_MIN_DEG) return null;
    const d = distance(S.lat, S.lon, w0.lat, w0.lon);
    return { t: { right: f.right, dlt: f.dlt, lead: 0 }, toTurnS: d / gs * 3600, ident: w0.ident, next: S.wps[S.awp + 1].ident, crsM: toMag(f.outb), gs, over: true };
  }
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
  const flying = flyLive();
  const a = flying ? turnAdvice() : null;
  if (a && a.toTurnS <= TURN_WARN_S && a.toTurnS > -20) {
    const dir = a.t.right ? '우' : '좌';
    const crs = brg3(a.crsM);
    cls = 'on';
    const over = a.over ? `${a.ident} 통과 후 ` : '';
    txt = a.toTurnS > 1 ? `${a.t.right ? '↱' : '↰'} ${Math.round(a.toTurnS)}초 후 ${over}${dir}선회 → ${crs}° (${a.next})`
                        : `${a.t.right ? '↱' : '↰'} 지금 ${dir}선회 → ${crs}° (${a.next})`;
    const key = `${S.awp}:${a.ident}`;
    if (_turnSaid !== key) {
      _turnSaid = key;
      try { if (voiceEnabled()) voiceSay(`곧 ${dir}선회. 방위 ${voiceBearing(a.crsM)}`, 'turn:' + key, 30000); } catch (e) { _swallow(e); }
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
appEvery('turnAlert', 1000, turnAlertTick, { flying: true });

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
// ── 앞 내다보기 — 지형·장애물 경보가 쓰는 '실제로 갈 길' ──────────────
// 선회 중이면 지금 선회율 그대로(최대 180°까지) 휘어 간다고 보고, distNM 까지 N 칸으로 나눈 점들.
// 직진이면 기수 방향 직선과 같다. 반환 [[lat,lon], …] (첫 점 = 지금 자리)
// 같은 바탕(자리 · 진로 · 속도 · 선회율 · 거리 · 칸 수)이면 같은 길이다 — 지형 경보 · 지형 단면 · 장애물 ·
// 선회 예측이 GPS 위치 사이(3초)에 같은 길을 거듭 셈하던 것을 한 번만(최근 LOOK_MEMO 개를 둔다).
// 자료를 읽지 않는 셈이라 바탕만 같으면 늘 같다. 돌려받은 길은 함께 쓰니 고치지 않는다.
const LOOK_MAX_TURN = 180, LOOK_MEMO = 8, _lookMemo = new Map();
function lookaheadPath(distNM, N, opts) {
  opts = opts || {};
  const lat0 = opts.lat != null ? opts.lat : S.lat, lon0 = opts.lon != null ? opts.lon : S.lon;
  const trk = opts.trk != null ? opts.trk : (S.hdg || 0);
  let rate = opts.rate != null ? opts.rate : _trendTurnRate();
  let gs = opts.gs != null ? opts.gs : _flGsKt();
  if (!(gs > 20)) { gs = 60; rate = 0; }                  // 거의 멈춰 있으면 직선으로
  const key = lat0 + ',' + lon0 + ',' + trk + ',' + rate + ',' + gs + ',' + distNM + ',' + N;
  const hit = _lookMemo.get(key);
  if (hit) return hit;
  const pts = [[lat0, lon0]];
  let lat = lat0, lon = lon0, h = trk, turned = 0;
  const step = distNM / N, dtS = step / gs * 3600;
  for (let k = 0; k < N; k++) {
    // 칸의 가운데 방향으로 한 칸 — 휘는 길을 고르게 따른다
    const dh = rate * dtS, room = LOOK_MAX_TURN - Math.abs(turned);
    const turnNow = Math.abs(dh) <= room ? dh : Math.sign(dh) * Math.max(0, room);
    const p = destPoint(lat, lon, normA(h + turnNow / 2), step);
    lat = p[0]; lon = p[1]; h = normA(h + turnNow); turned += turnNow;
    pts.push([lat, lon]);
  }
  if (_lookMemo.size >= LOOK_MEMO) _lookMemo.delete(_lookMemo.keys().next().value);
  _lookMemo.set(key, pts);
  return pts;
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
// 매초 다시 그리던 것을 — 자리 · 속도 · 진로 · 선회율이 그대로면 건너뛰고, 눈금은 한 번 만들어 옮기기만 한다
let _trendKey = '', _trendTickMk = null;
function trendRedraw() {
  if (typeof leafMap === 'undefined') return;
  if (!_trendLine) {
    _trendLine = L.polyline([], { color: '#ff6e6e', weight: 1.5, dashArray: '3 5', opacity: 0.85, interactive: false }).addTo(leafMap);
    _trendTicks = L.layerGroup().addTo(leafMap);
  }
  const gs = _flGsKt();
  const flying = flyLive();
  const on = trendOn && flying && gs >= 5;
  const trk = S.hdg || 0, rate = on ? _trendTurnRate() : 0;
  const key = on ? [(+S.lat).toFixed(5), (+S.lon).toFixed(5), gs.toFixed(1), trk.toFixed(1), rate.toFixed(2)].join() : '';
  if (key === _trendKey) return;
  _trendKey = key;
  if (!on) { _trendLine.setLatLngs([]); _trendTicks.clearLayers(); _trendTickMk = null; return; }
  const tp = trendPath(gs, trk, rate);
  _trendLine.setLatLngs(tp.pts);
  if (_trendTickMk && _trendTickMk.length === tp.ticks.length) {
    tp.ticks.forEach((k, i) => _trendTickMk[i].forEach(m => m.setLatLng([k.lat, k.lon])));
    return;
  }
  _trendTicks.clearLayers();
  _trendTickMk = tp.ticks.map(k => [
    L.circleMarker([k.lat, k.lon], { radius: 3, color: '#000', weight: 1, fillColor: '#ff6e6e', fillOpacity: 1, interactive: false }),
    L.marker([k.lat, k.lon], { interactive: false, keyboard: false,
      icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="trend-lbl">${k.min}′</div>` }) }),
  ]);
  _trendTickMk.forEach(ms => ms.forEach(m => _trendTicks.addLayer(m)));
}
function trendToggle() {
  trendOn = !trendOn;
  appStore.setFlag('trendVec', trendOn);
  trendRedraw();
}
// 선회율 재기(진로 기록)는 화면 뒤에서도 — 앞 내다보기(경보)가 쓴다. 그리기는 화면이 보일 때만
appEvery('trendHist', 1000, () => {
  _trendHist.push({ t: Date.now(), h: S.hdg || 0 });
  while (_trendHist.length && Date.now() - _trendHist[0].t > 4500) _trendHist.shift();
}, { flying: true });
appEvery('trendDraw', 1000, trendRedraw, { visual: true });

appRegister({ routeTurnsToggle, trendToggle, wpFlyToggle });
