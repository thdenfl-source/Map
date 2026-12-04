// ══════════════════════════════════════════════════════════════════
//  31-view3d — 3D 시점(조종석 · 외부)과 항공 입체(경로 · 공역 · 체크포인트)
// ══════════════════════════════════════════════════════════════════
// 3D 지도(04-map.js 의 MapLibre · 위성 · 지형) 위에
//   · 시점 — 비행 시뮬레이터의 조종석 보기(Cockpit)와 외부 보기(External · 항공기 뒤 상공에서 따라감).
//     따라가기가 켜져 있을 때 고른 시점으로 잡고, 손으로 지도를 옮기면(따라가기 꺼짐) 그대로 둔다.
//   · 항공 입체 — 계획 경로(리본 + 땅까지 내린 커튼) · 켜 둔 공역의 벽(하한~상한) ·
//     체크포인트 기둥(계획 지점 · VFR 보고지점) · 외부 보기의 내 항공기와 수직선
// 을 더한다.
//
// 높이는 해면 기준(MSL)으로 맞춘다. MapLibre 는 입체 도형을 '도형 가운데의 지형 높이' 위에
// 세우므로(지면 기준), 도형을 잘게 나눠 조각마다 '고도 − 그 자리 지형 높이' 로 세운다.
// 지형 높이는 TAWS 와 같은 Terrarium DEM(05-gps.js _tcElev, 약 70m 칸)을 쓴다 — 참고용이다.
// 지형 과장(exaggeration)은 1 배(실제 높이)로 둔다. 과장된 산 위에
// 실제 고도의 경로를 그리면 여유가 실제보다 작아 보인다.

const V3_M = 0.3048;                 // ft → m
const V3_RANGE_NM = 40;              // 이 거리 안의 공역만 세운다(보고지점은 그 절반)
const V3_WALL_NM = 30;               // 넓은 공역은 이 거리 안의 벽 조각만(지형 타일을 너무 많이 받지 않게)
const V3_CAP_FT = 25000;             // UNL · 아주 높은 상한은 여기까지만 그린다
const V3_ROUTE_PIECE_NM = 0.25;      // 경로 조각 길이
const V3_WALL_PIECE_NM = 0.5;        // 공역 벽 조각 길이
const V3_MAX_LABELS = 60;

const V3 = {
  cam: 'chase',                      // 'cockpit' | 'chase' — 따라가기가 켜져 있을 때 잡는 시점
  sig: '', builtAt: 0, pend: 0, tiles: 0,   // 다시 세울지 가늠하는 서명 · 지형 높이를 아직 못 받은 조각 수 · 그때 가진 지형 타일 수
  ref: null,                         // 세운 기준 자리(멀리 옮기면 다시 세운다)
  labels: [],                        // 체크포인트 이름표(maplibregl.Marker)
};
// 외부 보기 카메라 손잡이 — 거리 배율(k) · 올려다/내려다보는 각(el, 도) · 항공기 둘레 방위(az, 도 · 0 = 바로 뒤)
const V3_CHASE_DEF = { k: 1, el: 10, az: 0 };
V3.chase = Object.assign({}, V3_CHASE_DEF);
try {
  const ch = JSON.parse(localStorage.getItem('v3Chase') || 'null');
  if (ch && [ch.k, ch.el, ch.az].every(Number.isFinite)) V3.chase = { k: ch.k, el: ch.el, az: ch.az };
} catch (e) { _swallow(e); }
try {
  const c = localStorage.getItem('v3Cam'); if (c === 'cockpit' || c === 'chase') V3.cam = c;
  localStorage.removeItem('v3Objs');       // 예전 '입체' 켜기/끄기 단추의 값(입체는 늘 보인다)
} catch (e) { _swallow(e); }

// ── 지형 높이(m) — 모르면 null(받기를 걸어 둔다) ─────────────────────
// 받지 못한 타일(통신 끊김 등)은 0m 로 본다 — 그때는 3D 지도의 지형도 평평하게(해면) 그려져 서로 맞는다.
function _v3Elev(lat, lon) {
  try {
    const e = _tcElev(lat, lon);
    if (e != null) return Math.max(0, e);
    return _v3TileFailed(lat, lon) ? 0 : null;
  } catch (e) { return null; }
}
function _v3TileFailed(lat, lon) {
  if (typeof _TC === 'undefined') return true;
  const n = 1 << _TC.z, latR = lat * Math.PI / 180;
  const x = Math.floor((lon + 180) / 360 * n);
  const y = Math.floor((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2 * n);
  return _TC.tiles[_TC.z + '/' + x + '/' + y] === null;
}
const _v3TilesHave = () => (typeof _TC === 'undefined' ? 0 : Object.keys(_TC.tiles).length);
// 해면 기준 높이(ft) → 그 자리 지면 기준(m). 지형을 모르면 null.
function _v3Agl(mslFt, lat, lon) {
  const e = _v3Elev(lat, lon);
  if (e == null) { V3.pend++; return null; }
  return mslFt * V3_M - e;
}

// ── 도형 조각 ────────────────────────────────────────────────────────
// a → b 를 maxNM 이하 조각으로 나눈 점들(끝점 포함)
function _v3Split(a, b, maxNM) {
  const d = distance(a[0], a[1], b[0], b[1]);
  const n = Math.max(1, Math.ceil(d / maxNM - 1e-9)), crs = bearing(a[0], a[1], b[0], b[1]);
  const out = [a];
  for (let k = 1; k < n; k++) out.push(destPoint(a[0], a[1], crs, d * k / n));
  out.push(b);
  return out;
}
// a → b 를 따라 폭 wM(m)의 가느다란 네모(GeoJSON 고리, [lon, lat])
function _v3Quad(a, b, wM) {
  const crs = bearing(a[0], a[1], b[0], b[1]), h = wM / 2 / 1852;
  const p1 = destPoint(a[0], a[1], crs - 90, h), p2 = destPoint(b[0], b[1], crs - 90, h);
  const p3 = destPoint(b[0], b[1], crs + 90, h), p4 = destPoint(a[0], a[1], crs + 90, h);
  return [[p1[1], p1[0]], [p2[1], p2[0]], [p3[1], p3[0]], [p4[1], p4[0]], [p1[1], p1[0]]];
}
// 한 점 둘레 sM(m) 네모
function _v3Box(lat, lon, sM) {
  const h = sM / 2 / 1852, n = destPoint(lat, lon, 0, h)[0], s = destPoint(lat, lon, 180, h)[0];
  const e = destPoint(lat, lon, 90, h)[1], w = destPoint(lat, lon, 270, h)[1];
  return [[w, s], [e, s], [e, n], [w, n], [w, s]];
}
const _v3Mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const _v3Ext = (ring, b, h, c, extra) => ({ type: 'Feature', properties: Object.assign({ b: Math.max(0, b), h: Math.max(0, h), c }, extra || {}),
  geometry: { type: 'Polygon', coordinates: [ring] } });

// ── 공역 ─────────────────────────────────────────────────────────────
function _v3AspcRing(a) {
  if (a.poly && a.poly.length > 2) { const r = a.poly.slice(); const f = r[0], l = r[r.length - 1]; if (f[0] !== l[0] || f[1] !== l[1]) r.push(f); return r; }
  if (a.circle) { const r = []; for (let k = 0; k <= 48; k++) r.push(destPoint(a.circle.c[0], a.circle.c[1], k * 7.5, a.circle.r)); return r; }
  return null;
}
// 켜 둔 공역 중 ref 에서 가까운 것 — 벽(하한~상한) 조각 · 높이를 모르면 바닥 테두리
function _v3Airspaces(ref) {
  const walls = [], flat = [];
  if (typeof AIRSPACE_DB === 'undefined' || typeof aspcOn === 'undefined') return { walls, flat };
  const col = typeof _aspcColors === 'object' ? _aspcColors : {};
  for (const a of AIRSPACE_DB) {
    if (!aspcOn[a.id]) continue;
    let d = 0; try { d = _aspcDistNM(a, ref[0], ref[1]); } catch (e) { d = 0; }
    if (d > V3_RANGE_NM) continue;
    const ring = _v3AspcRing(a); if (!ring) continue;
    const c = col[a.grp] || '#8ac6ff';
    const known = typeof aspcAltRange === 'function' && aspcAltRange(a.alt, 0);
    if (!known) { flat.push({ type: 'Feature', properties: { c }, geometry: { type: 'LineString', coordinates: ring.map(p => [p[1], p[0]]) } }); continue; }
    for (let i = 1; i < ring.length; i++) {
      const pts = _v3Split(ring[i - 1], ring[i], V3_WALL_PIECE_NM);
      for (let k = 1; k < pts.length; k++) {
        const m = _v3Mid(pts[k - 1], pts[k]);
        if (distance(ref[0], ref[1], m[0], m[1]) > V3_WALL_NM) continue;   // 넓은 공역은 가까운 벽만
        const e = _v3Elev(m[0], m[1]);
        if (e == null) { V3.pend++; continue; }
        const r = aspcAltRange(a.alt, e / V3_M);           // AGL 한계는 이 자리 지형을 더해 MSL 로
        if (!r) continue;
        const lo = r.lo === -Infinity ? 0 : r.lo * V3_M - e;
        const hi = Math.min(r.hi === Infinity ? V3_CAP_FT : r.hi, V3_CAP_FT) * V3_M - e;
        if (!(hi > lo + 5) || hi <= 0) continue;            // 땅속에 묻힌 조각
        walls.push(_v3Ext(_v3Quad(pts[k - 1], pts[k], 60), lo, hi, c));
      }
    }
  }
  return { walls, flat };
}

// ── 경로 ─────────────────────────────────────────────────────────────
// 다리마다 계획 고도(24-route.js legAltFt: 지점의 VNAV 고도, 없으면 PLAN 계획 고도)로 리본 · 커튼
function _v3Route() {
  const ribbon = [], curtain = [];
  V3.ribMid = [];                                         // 리본 조각 가운데(경위도 · 높이 m MSL) — 가까운 조각을 흐리게(_v3RibbonNear)
  const W = S.wps || [];
  for (let i = 1; i < W.length; i++) {
    const a = [W[i - 1].lat, W[i - 1].lon], b = [W[i].lat, W[i].lon];
    const altFt = typeof legAltFt === 'function' ? legAltFt(i) : (typeof planAltFt === 'number' ? planAltFt : 1500);
    const active = i === S.awp;
    const c = active ? '#ff3df0' : '#d9dcff';
    const pts = _v3Split(a, b, V3_ROUTE_PIECE_NM);
    for (let k = 1; k < pts.length; k++) {
      const m = _v3Mid(pts[k - 1], pts[k]);
      const agl = _v3Agl(altFt, m[0], m[1]);
      if (agl == null) continue;
      const low = agl < 500 * V3_M;                       // 지형 여유 500ft 미만 — 빨갛게
      const f = _v3Ext(_v3Quad(pts[k - 1], pts[k], 160), agl - 25, agl, low ? '#ff3b30' : c);
      f.properties.n = V3.ribMid.length;
      V3.ribMid.push([m[0], m[1], altFt * V3_M]);
      ribbon.push(f);
      curtain.push(_v3Ext(_v3Quad(pts[k - 1], pts[k], 30), 0, agl - 25, active ? '#ff3df0' : '#9aa7ff'));
    }
  }
  return { ribbon, curtain };
}
function _v3VfrAltFt(p) {
  const m = String(p.alt || '').match(/(\d[\d ,]*)\s*ft\s*(AGL|AMSL)?/i);
  if (!m) return null;
  return { ft: +m[1].replace(/[ ,]/g, ''), agl: /AGL/i.test(m[2] || '') };
}
// 체크포인트 — 계획 지점은 그 다리 고도까지, VFR 보고지점은 자료의 고도(없으면 1,000ft AGL)까지
function _v3Points(ref) {
  const poles = [], labels = [];
  const W = S.wps || [];
  W.forEach((w, i) => {
    const altFt = typeof legAltFt === 'function' ? legAltFt(Math.max(1, i)) : 1500;
    const agl = _v3Agl(altFt, w.lat, w.lon); if (agl == null) return;
    const c = i === S.awp ? '#ff3df0' : '#ffffff';
    poles.push(_v3Ext(_v3Box(w.lat, w.lon, 50), 0, agl, c));
    poles.push(_v3Ext(_v3Box(w.lat, w.lon, 250), agl - 15, agl + 15, c));
    labels.push({ lat: w.lat, lon: w.lon, t: w.ident || `WP${i + 1}`, k: i === S.awp ? 'act' : 'wp' });
  });
  if (typeof VFR_POINTS !== 'undefined' && (typeof vfrLayerOn === 'undefined' || vfrLayerOn)) {
    for (const p of VFR_POINTS) {
      if (distance(ref[0], ref[1], p.lat, p.lon) > V3_RANGE_NM / 2) continue;
      const v = _v3VfrAltFt(p);
      let agl;
      if (v && !v.agl) { agl = _v3Agl(v.ft, p.lat, p.lon); if (agl == null) continue; }
      else agl = (v ? v.ft : 1000) * V3_M;
      if (!(agl > 0)) continue;
      poles.push(_v3Ext(_v3Box(p.lat, p.lon, 40), 0, agl, '#ffd54f'));
      poles.push(_v3Ext(_v3Box(p.lat, p.lon, 180), agl - 12, agl + 12, '#ffd54f'));
      labels.push({ lat: p.lat, lon: p.lon, t: p.ident, k: 'vfr' });
    }
  }
  return { poles, labels: labels.slice(0, V3_MAX_LABELS) };
}

// ── 지도에 올리기 ───────────────────────────────────────────────────
const V3_EMPTY = { type: 'FeatureCollection', features: [] };
const _v3Fc = f => ({ type: 'FeatureCollection', features: f });
function _v3Ensure(m) {
  if (m.getSource('v3-walls')) return;
  // tolerance 0 — 멀리 보이는 곳은 낮은 줌 타일로 그리는데, 기본값(0.375)이면 가느다란 벽 · 리본이
  // 단순화되어 사라진다(수평선 쪽 경로가 끊겨 보인다).
  for (const id of ['v3-walls', 'v3-flat', 'v3-curtain', 'v3-ribbon', 'v3-poles', 'v3-ac']) m.addSource(id, { type: 'geojson', data: V3_EMPTY, tolerance: 0 });
  const ext = (id, op) => ({ id, type: 'fill-extrusion', source: id, paint: {
    'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': op } });
  m.addLayer({ id: 'v3-flat', type: 'line', source: 'v3-flat', paint: { 'line-color': ['get', 'c'], 'line-width': 2, 'line-dasharray': [3, 2], 'line-opacity': 0.8 } });
  // 공역 벽은 맨 나중에 — 입체 층은 깊이를 남겨서, 반투명 벽을 먼저 그리면 그 뒤의 경로 · 기둥이
  // 통째로 가려진다. 나중에 그리면 벽 너머의 것이 벽 빛깔을 입고 비쳐 보인다.
  m.addLayer(ext('v3-curtain', 0.35));
  m.addLayer(ext('v3-ribbon', 0.9));
  // 카메라 가까이의 리본 조각은 흐리게 — 같은 소스를 둘로 나눠 그린다(조각 번호로 거른다)
  m.addLayer(Object.assign(ext('v3-ribbon', V3_NEAR_OP), { id: 'v3-ribbon-near', filter: ['in', ['get', 'n'], ['literal', []]] }));
  m.addLayer(ext('v3-poles', 0.9));
  m.addLayer(ext('v3-ac', 1));
  m.addLayer(ext('v3-walls', 0.25));
}
// 리본이 눈앞을 덮지 않게 — 카메라에서 V3_NEAR_M 안의 조각은 흐리게(조종석에서 계획 고도로 날면 리본이 눈높이 바로 아래다)
const V3_NEAR_M = 1500, V3_NEAR_OP = 0.15;
function _v3RibbonNear(cam) {
  const m = _ml3d;
  if (!m || !m.getLayer('v3-ribbon-near')) return;
  const ids = [];
  if (cam && V3.ribMid) {
    const lim = V3_NEAR_M / 1852;
    V3.ribMid.forEach((p, n) => {
      const h = distance(cam[0], cam[1], p[0], p[1]);
      if (h > lim) return;
      const v = (cam[2] - p[2]) / 1852;
      if (h * h + v * v < lim * lim) ids.push(n);
    });
  }
  const key = ids.join(',');
  if (key === V3.nearKey) return;
  V3.nearKey = key;
  try {
    m.setFilter('v3-ribbon', ids.length ? ['!', ['in', ['get', 'n'], ['literal', ids]]] : null);
    m.setFilter('v3-ribbon-near', ['in', ['get', 'n'], ['literal', ids]]);
  } catch (e) { _swallow(e); }
}
function _v3Labels(m, list) {
  V3.labels.forEach(l => { try { l.remove(); } catch (e) { _swallow(e); } });
  V3.labels = list.map(p => {
    const el = document.createElement('div');
    el.className = 'v3-lbl v3-' + p.k;
    el.textContent = p.t;
    return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lon, p.lat]).addTo(m);
  });
}
// 다시 세울지 — 경로 · 활성 다리 · 계획 고도 · 켠 공역 · 보고지점 층 · 기준 자리(20NM 넘게 옮겼나)
function _v3Sig(ref) {
  const w = (S.wps || []).map(p => `${p.lat.toFixed(4)},${p.lon.toFixed(4)},${p.vnavAlt || ''}`).join(';');
  const on = typeof aspcOn === 'object' ? Object.keys(aspcOn).filter(k => aspcOn[k]).sort().join(',') : '';
  const cell = ref ? `${Math.round(ref[0] * 3)}:${Math.round(ref[1] * 3)}` : '';   // 약 20NM 칸
  return [w, S.awp, typeof planAltFt === 'number' ? planAltFt : '', on, typeof vfrLayerOn === 'undefined' ? 1 : +vfrLayerOn, cell].join('|');
}
function _v3Ref() {
  const v = typeof vfState === 'function' ? vfState() : null;
  if (v) return [v.lat, v.lon];                       // 가상 비행 중이면 그 자리 둘레를 세운다
  if (followMode || !_ml3d) return [S.lat, S.lon];
  try { const c = _ml3d.getCenter(); return [c.lat, c.lng]; } catch (e) { return [S.lat, S.lon]; }
}
function v3Build(force) {
  const m = _ml3d;
  if (!m || !_view3dOn) return false;
  // isStyleLoaded() 는 타일까지 다 받아야 true 라 비행 중(특히 통신이 끊긴 때) 늘 false 일 수 있다.
  // 스타일만 읽혔으면 소스를 더할 수 있다 — 아직이면 addSource 가 던지므로 다음 틱에 다시.
  if (!m.getSource('ac-trail')) return false;              // 04-map.js 의 load 처리가 끝났다는 표시
  try { _v3Ensure(m); } catch (e) { _swallow(e); return false; }
  // 지형은 실제 높이로(과장 없이) — 입체 경로 · 공역과 맞게
  try { const t = m.getTerrain && m.getTerrain(); if (t && t.exaggeration !== 1) m.setTerrain({ source: 'terrain', exaggeration: 1 }); } catch (e) { _swallow(e); }
  const ref = _v3Ref(), sig = _v3Sig(ref);
  // 기다리던 지형 타일이 새로 들어왔을 때만 다시 세운다(안 들어왔는데 매번 세우지 않게)
  const tiles = _v3TilesHave();
  if (!force && sig === V3.sig && !(V3.pend && tiles !== V3.tiles)) return true;
  V3.pend = 0; V3.tiles = tiles;
  const A = _v3Airspaces(ref), R = _v3Route(), P = _v3Points(ref);
  try {
    m.getSource('v3-walls').setData(_v3Fc(A.walls));
    m.getSource('v3-flat').setData(_v3Fc(A.flat));
    m.getSource('v3-ribbon').setData(_v3Fc(R.ribbon));
    V3.nearKey = null;                                    // 조각 번호가 바뀌었다 — 가까운 조각을 다시 고른다
    m.getSource('v3-curtain').setData(_v3Fc(R.curtain));
    m.getSource('v3-poles').setData(_v3Fc(P.poles));
  } catch (e) { _swallow(e); }
  const lk = P.labels.map(l => l.t + '@' + l.lat.toFixed(4) + ',' + l.lon.toFixed(4) + l.k).join(';');
  if (lk !== V3.lk) { V3.lk = lk; _v3Labels(m, P.labels); }
  V3.sig = sig; V3.ref = ref; V3.builtAt = Date.now();
  V3.count = { walls: A.walls.length, flat: A.flat.length, ribbon: R.ribbon.length, poles: P.poles.length, labels: P.labels.length };
  return true;
}

// ── 시점(카메라) ─────────────────────────────────────────────────────
// 내 항공기의 높이(m, MSL)와 지면 위 높이(m)
function _v3AcAlt(lat, lon, altFt) {
  if (lat == null) { lat = S.lat; lon = S.lon; altFt = S.alt; }
  const e = _v3Elev(lat, lon);
  const g = e == null ? 0 : e;
  const alt = Math.max((altFt || 0) * V3_M, g + 5);
  return { alt, agl: alt - g, g };
}

// 보일 항공기 자리 — 가상 비행(33-vflight) 중이면 그 자리, 아니면 GPS 측정 사이를 이어 준 자리(32-smooth)
function _v3Shown() {
  const v = typeof vfState === 'function' ? vfState() : null;
  return v || acSmooth();
}
// 조종석 · 외부 보기인 동안 화면마다(초당 30번 · 절전이면 15번) 카메라를 옮긴다
// (고리는 하나만 — 도는 동안 V3.raf 를 비우지 않는다. 비우면 v3CamApply → _v3Run 이 고리를 하나 더 건다)
function _v3Frame(ts) {
  if (!v3CamActive()) { V3.raf = 0; return; }       // 다시 잡으면 _v3Run 이 건다
  const gap = typeof batSaverOn === 'function' && batSaverOn() ? 66 : 33;
  const dark = typeof appDark === 'function' && appDark();
  if (ts - V3.last >= gap - 4 && !dark) {
    if (typeof vfStep === 'function') vfStep(V3.last ? (ts - V3.last) / 1000 : 0);   // 가상 비행 한 걸음
    V3.last = ts; v3CamApply();
  }
  V3.raf = requestAnimationFrame(_v3Frame);
}
function _v3Run() { if (!V3.raf && v3CamActive()) { V3.last = 0; V3.raf = requestAnimationFrame(_v3Frame); } }
// 카메라 자리와 바라볼 곳(MSL m · 지면)
//   조종석: 항공기 자리 · 눈높이에서 기수 쪽 땅을 본다(기울기 85° 안쪽 — 수평선이 화면 위쪽에 보인다)
//   외부:   항공기 뒤 · 위에서 항공기를 지나 그 너머 땅을 본다 → 항공기가 화면 가운데
function v3CamPose(mode, st) {
  const s = st || { lat: S.lat, lon: S.lon, hdg: S.hdg || 0 };
  const A = st && st.alt != null ? { alt: st.alt, agl: st.agl } : _v3AcAlt();
  const agl = Math.max(5, A.agl);
  if (mode === 'cockpit') {
    const D = Math.max(800, Math.min(20000, agl * 11));
    return { from: [s.lat, s.lon], fromAlt: A.alt + 2, to: destPoint(s.lat, s.lon, s.hdg, D / 1852) };
  }
  // 외부 — 항공기에서 R 만큼 떨어진 자리. 기본은 바로 뒤(az 0) · 10° 위(수평선이 화면 위쪽에 들어온다).
  // 시선은 카메라 → 항공기를 지나 땅에 닿는 곳을 겨눈다 → 항공기가 늘 화면 가운데.
  const c = (st && st.chase) || V3.chase;
  const B = Math.max(300, Math.min(1500, 250 + agl * 0.25)), R = B * c.k;
  const el = c.el * Math.PI / 180, brg = normA(s.hdg + c.az);          // 시선 방향(카메라 → 항공기)
  const H = R * Math.cos(el), U = R * Math.sin(el);
  const ext = Math.min(40000, agl / Math.tan(el));                        // 항공기 너머 땅까지
  return { from: destPoint(s.lat, s.lon, normA(brg + 180), H / 1852), fromAlt: A.alt + U, to: destPoint(s.lat, s.lon, brg, ext / 1852), back: R };
}
// 외부 보기 손잡이 한 걸음 — 'in' 가깝게 · 'out' 멀리 · 'up' 위에서 · 'down' 아래로 · 'left' · 'right' 둘레 · 'reset'
const V3_K = [0.25, 6], V3_EL = [3, 75];
function v3ChaseStep(dir) {
  const c = V3.chase;
  if (dir === 'in') c.k = Math.max(V3_K[0], c.k / 1.15);
  else if (dir === 'out') c.k = Math.min(V3_K[1], c.k * 1.15);
  else if (dir === 'up') c.el = Math.min(V3_EL[1], c.el + 3);
  else if (dir === 'down') c.el = Math.max(V3_EL[0], c.el - 3);
  else if (dir === 'left') c.az = normAS(c.az + 10);                    // 카메라가 왼쪽으로 돈다
  else if (dir === 'right') c.az = normAS(c.az - 10);
  else if (dir === 'reset') Object.assign(c, V3_CHASE_DEF);
  else return;
  c.k = +c.k.toFixed(3);
  try { localStorage.setItem('v3Chase', JSON.stringify(c)); } catch (e) { _swallow(e); }
  if (V3.cam === 'chase') v3CamApply();
  _v3PadSync();
}
function v3CamActive() { return !!followMode && _view3dOn && !!_ml3d && _ml3dReady; }
// 04/05 의 따라가기(_applyFollow)가 매 화면마다 부른다. 시점을 잡았으면 true.
function v3CamApply() {
  if (!v3CamActive()) { _v3Marker(true); return false; }
  const s = _v3Shown(), A = _v3AcAlt(s.lat, s.lon, s.alt);
  const st = { lat: s.lat, lon: s.lon, hdg: s.hdg, alt: A.alt, agl: A.agl };
  const p = v3CamPose(V3.cam, st);
  try {
    const o = _ml3d.calculateCameraOptionsFromTo(new maplibregl.LngLat(p.from[1], p.from[0]), p.fromAlt, new maplibregl.LngLat(p.to[1], p.to[0]));
    _ml3d.jumpTo(o);
  } catch (e) { _swallow(e); return false; }
  _v3Marker(false);
  _v3Aircraft(p, st);
  _v3RibbonNear([p.from[0], p.from[1], p.fromAlt]);
  _v3Run();
  return true;
}
// 지면에 붙는 원래 표식(04-map.js)은 조종석 · 외부 보기에서 숨긴다 — 항공기는 제 높이에 그린다
function _v3Marker(show) {
  if (typeof _ml3dMarker === 'undefined' || !_ml3dMarker) return;
  try {
    const el = _ml3dMarker.getElement(), want = show ? '' : 'none';   // 표식은 지도가 다 읽힌 뒤에 새로 생길 수 있다
    if (el.style.display !== want) el.style.display = want;
  } catch (e) { _swallow(e); }
}
// 외부 보기의 내 항공기 — 제 고도의 화살 모양 + 땅까지 내린 수직선
function _v3Aircraft(p, st) {
  const src = _ml3d && _ml3d.getSource && _ml3d.getSource('v3-ac');
  if (!src) return;
  if (V3.cam !== 'chase') { if (V3.acOn) { src.setData(V3_EMPTY); V3.acOn = false; } return; }
  const s = st || { lat: S.lat, lon: S.lon, hdg: S.hdg || 0, agl: _v3AcAlt().agl };
  const L = Math.max(25, (p.back || 600) / 14), h = s.hdg || 0;
  const nose = destPoint(s.lat, s.lon, h, L * 0.6 / 1852);
  const tail = destPoint(s.lat, s.lon, normA(h + 180), L * 0.4 / 1852);
  const lw = destPoint(tail[0], tail[1], normA(h - 90), L * 0.45 / 1852), rw = destPoint(tail[0], tail[1], normA(h + 90), L * 0.45 / 1852);
  const ring = [[nose[1], nose[0]], [rw[1], rw[0]], [s.lon, s.lat], [lw[1], lw[0]], [nose[1], nose[0]]];
  src.setData(_v3Fc([
    _v3Ext(ring, s.agl - L * 0.12, s.agl, '#00ff88'),
    _v3Ext(_v3Box(s.lat, s.lon, Math.max(2, L / 40)), 0, s.agl - L * 0.12, '#00ff88'),
  ]));
  V3.acOn = true;
}

// ── 단추 ─────────────────────────────────────────────────────────────
function v3SetCam(mode) {
  if (!['cockpit', 'chase'].includes(mode)) return;
  if (!_view3dOn) toggle3dMap();
  V3.cam = mode;
  try { localStorage.setItem('v3Cam', mode); } catch (e) { _swallow(e); }
  // 따라가기를 켠다(항공기를 놓치지 않게) — 손으로 지도를 옮겨 꺼졌어도 다시 잡는다
  if (!followMode) { try { toggleFollow(); } catch (e) { _swallow(e); } }
  try { _applyFollow(); } catch (e) { _swallow(e); }
  v3UiSync();
}
// 맵창의 2D / 3D 전환(버튼 줄). 3D 로 들어가면 고른 시점을 다시 잡는다.
function v3Toggle2d3d() {
  toggle3dMap();
  if (_view3dOn) setTimeout(() => { v3Build(true); v3SetCam(V3.cam); }, 0);
  v3UiSync();
}
function v3UiSync() {
  const b = document.getElementById('dim-btn');
  if (b) { b.textContent = _view3dOn ? '3D' : '2D'; b.classList.toggle('active', !!_view3dOn); b.setAttribute('aria-pressed', _view3dOn ? 'true' : 'false'); }
  // 시점은 따라가기가 켜져 있을 때만 잡는다 — 손으로 지도를 옮기는 동안은 어느 단추도 켜지 않는다
  const live = !!_view3dOn && !!followMode;
  V3.live = live;
  if (!live) try { const s = _ml3d && _ml3d.getSource('v3-ac'); if (s) s.setData(V3_EMPTY); V3.acOn = false; _v3RibbonNear(null); } catch (e) { _swallow(e); }   // 제 높이의 항공기는 시점을 잡을 때만
  const bar = document.getElementById('v3-bar');
  if (bar) {
    bar.classList.toggle('active', !!_view3dOn);
    bar.querySelectorAll('[data-cam]').forEach(x => { const on = live && x.dataset.cam === V3.cam; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  const tilt = document.getElementById('tilt-ctrl');
  if (tilt) tilt.style.visibility = live ? 'hidden' : '';   // 조종석 · 외부는 기울기를 스스로 잡는다
  // 지도 ＋/− (18-design) — 조종석 · 외부 보기는 카메라가 줌을 잡으니 숨긴다(그 자리에 손잡이가 나온다)
  const chase = live && V3.cam === 'chase';
  const z = document.getElementById('ds-zoom');
  if (z) z.style.visibility = live ? 'hidden' : '';
  const pad = document.getElementById('v3-pad');
  v3PadShow(pad, chase);
  _v3PadSync();
  if (typeof vfUiSync === 'function') vfUiSync(live);   // 조종석의 가상 비행 손잡이 · 'GOD 모드' 표시(33-vflight)
  _v3Layout();
  _v3Run();
}
function _v3PadSync() {
  const r = document.querySelector('#v3-pad .v3-pad-read');
  if (!r) return;
  const c = V3.chase, az = Math.round(c.az);
  r.textContent = `${Math.round(c.el)}° · ${az === 0 ? '뒤' : az === 180 || az === -180 ? '앞' : (az > 0 ? '좌 ' : '우 ') + Math.abs(az) + '°'} · ×${c.k.toFixed(1)}`;
}
// 3D 단추들의 자리 — 지도 위 다른 것(위 정보 줄 · 왼쪽 버튼 줄 · GPS 칩 · 아래 다음 지점/좌표 · 출처)과
// 겹치지 않게 그때그때 잰다. 화면 크기 · 분할 · 버튼 줄 접기에 따라 자리가 달라지기 때문이다.
//   · 시점 단추 줄: 위 정보 줄 바로 아래 가운데(왼쪽 버튼 줄과 오른쪽 GPS 칩 사이). 자리가 좁으면 칩 아래로.
//   · 외부 보기 손잡이: 오른쪽, 위 칩과 아래 묶음 사이 가운데
function _v3Layout() {
  const host = document.getElementById('map3d'), bar = document.getElementById('v3-bar');
  if (!host || !bar || !_view3dOn) return;
  const H = host.getBoundingClientRect();
  if (!H.width || !H.height) return;
  const rel = id => { const e = document.getElementById(id); if (!e) return null; const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden') return null; const r = e.getBoundingClientRect();
    return r.width && r.height ? { l: r.left - H.left, t: r.top - H.top, r: r.right - H.left, b: r.bottom - H.top } : null; };
  const db = rel('map-databar'), lsk = rel('map-lsk'), st = rel('map-status'), dock = rel('map-dock');
  const top0 = (db ? Math.max(0, db.b) : 0) + 6;
  const L = (lsk ? lsk.r : 0) + 8;
  bar.classList.remove('narrow');
  let w = bar.offsetWidth;
  let R = st && st.t < top0 + 46 ? st.l - 8 : H.width - 8;
  let top = top0;
  if (w > R - L) { bar.classList.add('narrow'); w = bar.offsetWidth; }
  if (w > R - L) { top = (st ? st.b : top0) + 6; R = H.width - 8; }
  const left = Math.max(L, Math.min(R - w, (L + R) / 2 - w / 2));
  bar.style.left = Math.round(left) + 'px'; bar.style.top = Math.round(top) + 'px';
  // 가상 비행 표시(33-vflight) — 시점 단추 바로 아래 가운데. 오른쪽 손잡이는 그 아래.
  // 낮은 화면(가로 폰 · 분할)이라 손잡이가 아래 묶음(다음 지점/좌표)에 닿으면, 손잡이를 위로 올리고
  // 표시는 손잡이 왼쪽 자리로 좁힌다(줄을 바꿔 쓴다).
  const barB = top + bar.offsetHeight, cx = left + w / 2;
  const god = document.getElementById('v3-god'), godOn = !!(god && god.classList.contains('active'));
  const placeGod = maxR => {
    god.style.maxWidth = Math.max(160, maxR - L) + 'px';
    const gw = god.offsetWidth;
    god.style.left = Math.round(Math.max(L, Math.min(maxR - gw, cx - gw / 2))) + 'px';
    god.style.top = Math.round(barB + 4) + 'px';
    return god.offsetHeight;
  };
  let below = barB;
  if (godOn) below += 4 + placeGod(H.width - 8);
  // 오른쪽 손잡이 — 외부 보기 카메라(#v3-pad) 또는 조종석 가상 비행(#v3-fly)
  for (const pad of host.querySelectorAll('.v3-padbox.active')) {
    pad.classList.remove('compact');
    const z = dock && dock.l < H.width - pad.offsetWidth - 16 ? dock.t - 8 : H.height - 40;
    const fit = a => {
      if (pad.offsetHeight > z - a) pad.classList.add('compact');     // 낮은 화면 — 작게 옆으로
      const ph = pad.offsetHeight;
      pad.style.top = Math.round(Math.max(a, Math.min(z - ph, (a + z) / 2 - ph / 2))) + 'px';
      return ph <= z - a;
    };
    const a0 = st ? st.b + 8 : 0;
    if (!fit(Math.max(below + 8, a0)) && godOn) {
      pad.classList.remove('compact');
      fit(Math.max(barB + 8, a0));
      placeGod(pad.getBoundingClientRect().left - H.left - 8);
    }
  }
  // MapLibre 출처 글은 넓은 화면에서 펼쳐져 아래를 덮는다 — (i) 단추로 접어 둔다(누르면 다시 보인다)
  // (화면 크기가 바뀌면 MapLibre 가 다시 펼친다 — 사람이 (i) 를 눌러 편 게 아니면 다시 접는다)
  const at = host.querySelector('.maplibregl-ctrl-attrib.maplibregl-compact-show');
  if (at && !V3.attrUser) { at.classList.remove('maplibregl-compact-show'); at.removeAttribute('open'); }
}
// 손잡이 단추 — 누르면 한 걸음, 누르고 있으면 0.38초 뒤부터 0.09초마다 계속(once 에 든 것은 한 번만)
// 손잡이는 만지면 진하게, 손을 떼고 2초 지나면 겨우 보일 만큼 흐리게(비행 화면을 가리지 않게)
const V3_IDLE_MS = 2000;
function v3PadWake(box) {
  if (!box) return;
  box.classList.remove('idle');
  clearTimeout(box._idleT);
  box._idleT = setTimeout(() => { if (!box._held) box.classList.add('idle'); }, V3_IDLE_MS);
}
// 손잡이를 보이기 · 숨기기 — 새로 나타날 때는 진하게 보였다가 2초 뒤 흐리게
function v3PadShow(box, on) {
  if (!box) return;
  const was = box.classList.contains('active');
  box.classList.toggle('active', !!on);
  if (on && !was) v3PadWake(box);
}
function v3Hold(box, key, fn, once) {
  let rep = null;
  const stop = () => { if (rep) { clearTimeout(rep); rep = null; } if (box._held) { box._held = false; v3PadWake(box); } };
  box.addEventListener('pointerdown', ev => {
    box._held = true; v3PadWake(box);               // 흐린 손잡이도 누르면 곧장 진하게(누른 단추도 그대로 듣는다)
    const b = ev.target.closest(`[data-${key}]`); if (!b) return;
    ev.preventDefault(); if (rep) { clearTimeout(rep); rep = null; }
    const d = b.dataset[key]; fn(d);
    if (once && once.includes(d)) return;
    const again = ms => { rep = setTimeout(() => { fn(d); again(90); }, ms); };
    again(380);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => box.addEventListener(t, stop));
  // 키보드(Enter · 스페이스)로 누른 click 만 — 손가락 · 마우스는 pointerdown 이 맡는다
  box.addEventListener('click', ev => { const b = ev.target.closest(`[data-${key}]`); if (b && ev.detail === 0) { v3PadWake(box); fn(b.dataset[key]); } });
  box.addEventListener('focusin', () => v3PadWake(box));
}
(function v3Ui() {
  const host = document.getElementById('map3d');
  if (host && !document.getElementById('v3-bar')) {
    const bar = document.createElement('div');
    bar.id = 'v3-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', '3D 시점');
    bar.innerHTML =
      `<button data-cam="cockpit" ${act('v3SetCam', 'cockpit')} title="조종석 보기 — 내 자리 · 눈높이에서 기수 방향">조종석</button>` +
      `<button data-cam="chase" ${act('v3SetCam', 'chase')} title="외부 보기 — 항공기 뒤 상공에서 따라가며 봅니다">외부</button>`;
    host.appendChild(bar);
  }
  // 외부 보기 손잡이 — 시뮬레이터의 외부 카메라처럼 가깝게 · 멀리 · 위 · 아래 · 좌 · 우(누르고 있으면 계속)
  if (host && !document.getElementById('v3-pad')) {
    const pad = document.createElement('div');
    pad.id = 'v3-pad'; pad.className = 'v3-padbox';
    pad.setAttribute('role', 'group');
    pad.setAttribute('aria-label', '외부 보기 카메라');
    const B = (d, t, lbl, cls) => `<button type="button" data-v3pad="${d}" class="${cls || ''}" aria-label="${lbl}" title="${lbl}">${t}</button>`;
    pad.innerHTML =
      `<div class="v3-pad-dir">` +
        `<i></i>${B('up', '▲', '위에서 보기')}<i></i>` +
        `${B('left', '◀', '왼쪽으로 돌기')}${B('reset', '⟲', '기본 시점(바로 뒤)', 'v3-pad-c')}${B('right', '▶', '오른쪽으로 돌기')}` +
        `<i></i>${B('down', '▼', '아래로 낮추기')}<i></i>` +
      `</div>` +
      `<div class="v3-pad-zoom">${B('in', '＋', '가깝게')}${B('out', '−', '멀리')}</div>` +
      `<div class="v3-pad-read"></div>`;
    host.appendChild(pad);
    v3Hold(pad, 'v3pad', v3ChaseStep, ['reset']);
  }
  window.addEventListener('resize', () => { try { _v3Layout(); } catch (e) { _swallow(e); } });
  if (host) host.addEventListener('click', ev => { if (ev.target.closest('.maplibregl-ctrl-attrib-button')) V3.attrUser = true; }, true);
  // 맵창 버튼 줄에 2D / 3D 전환 — '⋯ 더 보기' 를 열지 않고 바로
  const rail = document.getElementById('map-sim-bar'), more = document.getElementById('more-btn');
  if (rail && !document.getElementById('dim-btn')) {
    const b = document.createElement('button');
    b.className = 'sim-btn'; b.id = 'dim-btn';
    b.setAttribute('data-act', 'v3Toggle2d3d');
    b.title = '2D / 3D 지도 전환 — 3D 에서는 조종석 · 외부 시점';
    b.textContent = '2D';
    rail.insertBefore(b, more || null);
  }
  const st = document.createElement('style');
  st.textContent = `
#v3-bar { position:absolute; left:90px; top:56px; z-index:5; display:none; align-items:center; gap:0; border-radius:10px; overflow:hidden;
  border:1px solid rgba(138,198,255,.45); background:rgba(4,12,24,.82); box-shadow:0 2px 8px rgba(0,0,0,.4); }
#v3-bar.active { display:flex; }
#v3-bar button { min-height:40px; min-width:52px; padding:0 10px; border:0; border-right:1px solid rgba(138,198,255,.25); background:transparent;
  color:#cfe3f7; font-size:13px; font-weight:600; cursor:pointer; }
#v3-bar button:last-child { border-right:0; }
#v3-bar.narrow button { min-width:44px; padding:0 8px; }
.v3-padbox { position:absolute; right:8px; top:40%; z-index:5; display:none; flex-direction:column; align-items:center; gap:6px; padding:7px;
  border-radius:14px; background:rgba(4,12,24,.78); border:1px solid rgba(138,198,255,.35); box-shadow:0 2px 10px rgba(0,0,0,.45);
  touch-action:none; user-select:none; -webkit-user-select:none; }
.v3-padbox.active { display:flex; }
.v3-padbox { transition:opacity .5s; } .v3-padbox.idle { opacity:.15; transition:opacity .8s; }
.v3-padbox .v3-pad-dir { display:grid; grid-template-columns:repeat(3, 40px); grid-auto-rows:40px; gap:4px; }
.v3-padbox .v3-pad-zoom { display:grid; grid-template-columns:repeat(2, 62px); gap:4px; }
.v3-padbox .v3-pad-zoom button { height:40px; font-size:22px; }
.v3-padbox button { border-radius:8px; border:1px solid #0b0d10; color:#eaf2fa; font-size:15px; font-weight:800; cursor:pointer; padding:0;
  background:linear-gradient(180deg,#454c54 0%,#30353b 45%,#23272c 100%);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.25), inset 0 -2px 0 rgba(0,0,0,.35), 0 3px 0 #0d0f12, 0 4px 6px rgba(0,0,0,.5);
  -webkit-tap-highlight-color:transparent; transition:transform .05s, box-shadow .05s; }
.v3-padbox button:active { transform:translateY(2px); box-shadow:inset 0 1px 0 rgba(255,255,255,.15), 0 1px 0 #0d0f12; filter:brightness(1.15); }
.v3-padbox .v3-pad-c { color:#8ac6ff; font-size:18px; }
.v3-padbox.compact { flex-direction:row; padding:5px; gap:4px; }
.v3-padbox.compact .v3-pad-dir { grid-template-columns:repeat(3, 34px); grid-auto-rows:34px; gap:3px; }
.v3-padbox.compact .v3-pad-zoom { grid-template-columns:38px; gap:3px; }
.v3-padbox.compact .v3-pad-zoom button { height:52px; }
.v3-padbox.compact .v3-pad-read { display:none; }
.v3-padbox .v3-pad-read { font:600 10px/1 -apple-system, Segoe UI, Roboto, sans-serif; color:#8fa6bd; white-space:nowrap; }
#v3-bar button.on { background:rgba(68,136,255,.35); color:#fff; }
#dim-btn.active { background:rgba(0,30,80,.92); border-color:#4488ff; color:#88ccff; }
.v3-lbl { font:700 11px/1 -apple-system, Segoe UI, Roboto, sans-serif; color:#fff; padding:3px 5px; border-radius:4px;
  background:rgba(0,0,0,.55); border:1px solid rgba(255,255,255,.35); white-space:nowrap; pointer-events:none; transform:translateY(-4px); }
.v3-lbl.v3-act { color:#ff9df6; border-color:#ff3df0; } .v3-lbl.v3-vfr { color:#ffd54f; border-color:rgba(255,213,79,.6); font-weight:600; }`;
  document.head.appendChild(st);
  v3UiSync();
})();
appRegister({ v3SetCam, v3Toggle2d3d, v3ChaseStep });

// 1.5초마다 — 3D 가 켜져 있으면 바뀐 것만 다시 세운다(지형 높이를 기다리던 조각도 이때 채운다)
function v3Tick() {
  if (!_view3dOn) return;
  if (V3.live !== !!followMode) v3UiSync();   // 손으로 지도를 옮겨 따라가기가 꺼졌다(켜졌다) — 단추 · 손잡이를 맞춘다
  _v3Marker(!v3CamActive());       // 지도가 다 읽힌 뒤 새로 생긴 표식도 맞춘다
  _v3Layout();                     // 버튼 줄 접기 · 칩 글자가 바뀌어도 겹치지 않게
  _v3Run();                        // 조종석 · 외부면 화면마다 매끄럽게
  v3Build(false);
}
appEvery('view3d', 1500, v3Tick, { visual: true });
