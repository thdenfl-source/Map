// ══════════════════════════════════════════════════════════════════
//  12-layers — 지도 레이어: NDB · 활주로(+ 진입 연장선)
// ══════════════════════════════════════════════════════════════════
// 켜고 끄기는 지도 AWY 패널(항로 표시 목록 아래)과 CDU ⚙ Setting 두 곳에서 한다.
// 상태는 기기에 남는다(ndbOn · rwyOn).

const _lyGet = (k, def) => { try { const v = localStorage.getItem(k); return v === null ? def : v === '1'; } catch (e) { return def; } };
const _lySet = (k, on) => { try { localStorage.setItem(k, on ? '1' : '0'); } catch (e) { _swallow(e); } };

// 지도 위 지점으로 곧장(Direct-To) — 비행계획 끝에 넣고 지금 자리에서 그리로.
// 이미 같은 이름·자리의 지점이 계획에 있으면 새로 넣지 않고 그 지점으로 간다.
function mapDirectToPoint(ident, lat, lon) {
  let i = S.wps.findIndex(w => w.ident === ident && Math.abs(w.lat - lat) < 1e-5 && Math.abs(w.lon - lon) < 1e-5);
  if (i < 0) { pushWP({ ident, lat, lon }); i = S.wps.length - 1; }
  const wp = S.wps[i];
  delete wp.inCrs;
  S.awp = i;
  S.fwp = -1;
  S.dtoLive = true;
  try { if (!obsOn) S.crs = bearing(S.lat, S.lon, wp.lat, wp.lon); } catch (e) { _swallow(e); }
  updateWpMarkers(); updateNav();
  try { _fplPersist(); } catch (e) { _swallow(e); }
  try { fpRender(); } catch (e) { _swallow(e); }
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
  uiToast(`D→ ${ident}`);
}

// 현재 위치에서 그 지점까지 — "045°M · 12.3NM"
function _lyFromAc(lat, lon) {
  try {
    if (!Number.isFinite(S.lat) || !Number.isFinite(S.lon)) return '';
    const d = distance(S.lat, S.lon, lat, lon);
    const b = Math.round(toMag(bearing(S.lat, S.lon, lat, lon))) % 360;
    return `현재 위치에서 ${String(b || 360).padStart(3, '0')}°M · ${uDist(d)}`;
  } catch (e) { return ''; }
}

// ──────────────────────────────────────────────────────────────────
//  NDB
// ──────────────────────────────────────────────────────────────────
// 기호는 차트처럼 점으로 된 동그라미 + 가운데 점. 멀리서(줌 8 미만)는 그리지 않고,
// 줌 9 부터 식별부호·주파수를 붙인다.
const NDB_COL = '#c77dff', NDB_LBL = '#f0e0ff';
const NDB_MIN_Z = 8, NDB_LBL_Z = 10;
let ndbLayerOn = _lyGet('ndbOn', true);
let _ndbGroup = null, _ndbLbl = null;

// 이름표 — 식별부호에 주파수가 이미 붙은 것(NEUNGG900 · 900)은 한 번만: 'NEUNGG 900'
function ndbLabel(n) {
  const id = String(n.id || ''), f = String(n.freq || '');
  return f && id.length > f.length && id.endsWith(f) ? `${id.slice(0, -f.length)} ${f}` : `${id} ${f}`.trim();
}
function _ndbIcon(n, withLbl) {
  const dots = [];
  for (let k = 0; k < 10; k++) {
    const a = k / 10 * Math.PI * 2;
    dots.push(`<circle cx="${(8 + 6 * Math.cos(a)).toFixed(2)}" cy="${(8 + 6 * Math.sin(a)).toFixed(2)}" r="1.1" fill="${NDB_COL}"/>`);
  }
  const svg = `<svg width="16" height="16" viewBox="0 0 16 16" style="display:block;filter:drop-shadow(0 0 1.2px #000);">` +
    `${dots.join('')}<circle cx="8" cy="8" r="3.2" fill="none" stroke="${NDB_COL}" stroke-width="1"/>` +
    `<circle cx="8" cy="8" r="1.4" fill="${NDB_COL}"/></svg>`;
  const lbl = withLbl
    ? `<div class="ndb-lbl" style="position:absolute;left:17px;top:0;color:${NDB_LBL};font-size:10px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;` +
      `font-weight:bold;white-space:nowrap;background:rgba(30,0,45,.62);padding:0 3px;border-radius:3px;text-shadow:0 0 2px #000;">${ndbLabel(n)}</div>` : '';
  return L.divIcon({ html: `<div class="ndb-sym" style="position:relative;">${svg}${lbl}</div>`,
                     iconSize: [16, 16], iconAnchor: [8, 8], className: '' });
}
function ndbPopupHtml(n) {
  const from = _lyFromAc(n.lat, n.lon);
  return _mapSymPopup({
    title: `◎ ${n.id}`, color: '#8e44ad', name: n.id, lat: n.lat, lon: n.lon,
    sub: `NDB ${n.name !== n.id ? n.name + ' · ' : ''}${n.freq} kHz`,
    note: from,
    extra: [{ label: 'D→ Direct-To', onclick: `mapDirectToPoint('${n.id}',${n.lat},${n.lon})`, fg: '#8e44ad', bg: '#f5ecfb' }],
  });
}
function _ndbDraw() {
  if (_ndbGroup) { try { leafMap.removeLayer(_ndbGroup); } catch (e) { _swallow(e); } _ndbGroup = null; }
  if (!ndbLayerOn || typeof NAVAID_NDB === 'undefined') return;
  const z = leafMap.getZoom();
  if (z < NDB_MIN_Z) { _ndbLbl = null; return; }
  _ndbLbl = z >= NDB_LBL_Z;
  _ndbGroup = L.layerGroup();
  NAVAID_NDB.forEach(n => {
    const mk = L.marker([n.lat, n.lon], { icon: _ndbIcon(n, _ndbLbl), keyboard: false });
    mk.bindTooltip(`${n.name} (${n.id}) NDB<br>${n.freq} kHz`, { sticky: true });
    mk.bindPopup(() => ndbPopupHtml(n), { maxWidth: 280 });
    mk._ndb = n;
    _ndbGroup.addLayer(mk);
  });
  _ndbGroup.addTo(leafMap);
}
function ndbToggle(on) {
  ndbLayerOn = typeof on === 'boolean' ? on : !ndbLayerOn;
  _lySet('ndbOn', ndbLayerOn);
  _ndbDraw();
  _lyPanelSync();
}

// ──────────────────────────────────────────────────────────────────
//  활주로 + 진입 연장선
// ──────────────────────────────────────────────────────────────────
// 위성 지도에서도 활주로 방향이 한눈에 보이게, 확대하면 활주로 면(실제 폭)과
// 양끝 번호, 시단에서 바깥으로 3NM 뻗은 연장선(1NM 마다 눈금)을 그린다.
//   · 연장선: 줌 10 이상   · 활주로 면: 줌 11 이상   · 끝 번호: 줌 12 이상
const RWY_EXT_NM = 3;
const RWY_EXT_Z = 10, RWY_BODY_Z = 11, RWY_NUM_Z = 12;
let rwyLayerOn = _lyGet('rwyOn', true);
let _rwyGroup = null, _rwyZoomKey = '';

// 위경도 점에서 방위(진북) brg 로 dNM 만큼 — 짧은 거리라 평면 근사로 충분하다
function _rwyOffset(lat, lon, brgDeg, dNM) {
  const b = brgDeg * Math.PI / 180, dLat = dNM / 60 * Math.cos(b);
  const dLon = dNM / 60 * Math.sin(b) / Math.cos(lat * Math.PI / 180);
  return [lat + dLat, lon + dLon];
}
// 번호를 착륙 방향(land)의 왼쪽/오른쪽으로 비킨다 — L · R 만, C 와 홑 활주로는 그대로
const RWY_NUM_SIDE_NM = 0.1;
function _rwySide(p, land, id) {
  const s = /L$/.test(id || '') ? -1 : /R$/.test(id || '') ? 1 : 0;
  return s ? _rwyOffset(p[0], p[1], land + 90 * s, RWY_NUM_SIDE_NM) : p;
}
// 한 활주로의 그릴거리 — 테스트도 이 값을 본다
function rwyGeometry(r) {
  const [aLat, aLon] = r.a, [bLat, bLon] = r.b;
  const ab = bearing(aLat, aLon, bLat, bLon);          // a → b (진북)
  const halfNM = (r.w || 45) / 2 / 1852;
  const L1 = _rwyOffset(aLat, aLon, ab - 90, halfNM), R1 = _rwyOffset(aLat, aLon, ab + 90, halfNM);
  const L2 = _rwyOffset(bLat, bLon, ab - 90, halfNM), R2 = _rwyOffset(bLat, bLon, ab + 90, halfNM);
  const ids = String(r.id || '').split('/');
  return {
    body: [L1, L2, R2, R1],
    // a 쪽 연장선은 b→a 방향으로 a 바깥에, b 쪽은 그 반대
    extA: [[aLat, aLon], _rwyOffset(aLat, aLon, ab + 180, RWY_EXT_NM)],
    extB: [[bLat, bLon], _rwyOffset(bLat, bLon, ab, RWY_EXT_NM)],
    ticksA: [1, 2, 3].map(k => _rwyOffset(aLat, aLon, ab + 180, k)),
    ticksB: [1, 2, 3].map(k => _rwyOffset(bLat, bLon, ab, k)),
    // a 시단으로 내리는 활주로 번호는 앞쪽(15L/33R 의 15L) — 착륙 방향이 a→b
    // 평행 활주로(14L/14R)는 번호가 한 자리에 겹쳐 '14L14R' 로 읽혔다 — L 은 내리는 쪽에서 왼쪽, R 은 오른쪽으로 비켜 쓴다
    numA: { id: ids[0] || '', at: _rwySide(_rwyOffset(aLat, aLon, ab + 180, 0.12), ab, ids[0]) },
    numB: { id: ids[1] || '', at: _rwySide(_rwyOffset(bLat, bLon, ab, 0.12), ab + 180, ids[1]) },
    brg: ab,
  };
}
function _rwyNumIcon(id) {
  return L.divIcon({ className: '', iconSize: [0, 0], html:
    `<div class="rwy-num" style="transform:translate(-50%,-50%);color:#fff;font:bold 10px -apple-system,Segoe UI,Roboto,Arial,sans-serif;` +
    `text-shadow:0 0 2px #000,0 0 2px #000;white-space:nowrap;">${id}</div>` });
}
function _rwyDraw() {
  if (_rwyGroup) { try { leafMap.removeLayer(_rwyGroup); } catch (e) { _swallow(e); } _rwyGroup = null; }
  if (!rwyLayerOn || typeof RUNWAYS === 'undefined') { _rwyZoomKey = ''; return; }
  const z = leafMap.getZoom();
  const ext = z >= RWY_EXT_Z, body = z >= RWY_BODY_Z, num = z >= RWY_NUM_Z;
  _rwyZoomKey = `${ext}${body}${num}`;
  if (!ext) return;
  const g = L.layerGroup();
  // 연장선·눈금은 모두 한 선 묶음(경로 하나)으로 그린다 — 수백 개 따로 두면 지도가 무거워진다
  const segs = [], ticks = [];
  RUNWAYS.forEach(ap => (ap.rwys || []).forEach(r => {
    const G = rwyGeometry(r);
    segs.push(G.extA, G.extB);
    // 1NM 눈금 — 연장선에 가로로 짧게
    G.ticksA.concat(G.ticksB).forEach(p => ticks.push([_rwyOffset(p[0], p[1], G.brg - 90, 0.08), _rwyOffset(p[0], p[1], G.brg + 90, 0.08)]));
  }));
  g.addLayer(L.polyline(segs, { color: '#ffffff', weight: 1.4, opacity: 0.75, dashArray: '6 5', interactive: false, className: 'rwy-ext' }));
  g.addLayer(L.polyline(ticks, { color: '#ffffff', weight: 1.4, opacity: 0.75, interactive: false, className: 'rwy-tick' }));
  RUNWAYS.forEach(ap => (ap.rwys || []).forEach(r => {
    const G = rwyGeometry(r);
    if (body) {
      g.addLayer(L.polygon(G.body, { color: '#111', weight: 1, fillColor: '#d8dde3', fillOpacity: 0.9,
        interactive: true, className: 'rwy-body' })
        .bindTooltip(`${ap.apt} RWY ${r.id} · 폭 ${r.w || '?'}m · 표고 ${ap.elev}ft`, { sticky: true }));
    }
    if (num) {
      // 번호는 돌리지 않고 바로 세워 쓴다(지도가 어느 쪽을 위로 두든 읽히게)
      [G.numA, G.numB].forEach(n => { if (n.id) g.addLayer(L.marker(n.at, { icon: _rwyNumIcon(n.id), interactive: false, keyboard: false })); });
    }
  }));
  g.addTo(leafMap);
  _rwyGroup = g;
}
function rwyToggle(on) {
  rwyLayerOn = typeof on === 'boolean' ? on : !rwyLayerOn;
  _lySet('rwyOn', rwyLayerOn);
  _rwyDraw();
  _lyPanelSync();
}

// 줌이 문턱을 넘을 때만 다시 그린다(같은 단계 안에서의 줌은 그대로 둔다)
leafMap.on('zoomend', () => {
  try {
    const z = leafMap.getZoom();
    const nd = ndbLayerOn ? (z < NDB_MIN_Z ? null : z >= NDB_LBL_Z) : undefined;
    if (ndbLayerOn && (nd !== _ndbLbl || (nd !== null) !== !!_ndbGroup)) _ndbDraw();
    const rk = rwyLayerOn ? `${z >= RWY_EXT_Z}${z >= RWY_BODY_Z}${z >= RWY_NUM_Z}` : '';
    if (rk !== _rwyZoomKey) _rwyDraw();
  } catch (e) { _swallow(e); }
});

// AWY 패널 아래에 붙는 두 줄
// NDB 줄 — INFO 창의 항로(AWY) 칸에 VOR · LOC 와 함께 둔다(10-mapinfo)
function _ndbRow() {
  const n = typeof NAVAID_NDB !== 'undefined' ? NAVAID_NDB.length : 0;
  return `<label class="aspc-item"><input type="checkbox" ${ndbLayerOn ? 'checked' : ''} data-onchange="ndbToggle()">` +
    `<span style="color:${NDB_COL};">■</span> NDB <span style="color:#666;font-size:11px;">${n}개소 · 줌 ${NDB_MIN_Z}+</span></label>`;
}
function _lyPanelRows() {
  const r = typeof RUNWAYS !== 'undefined' ? RUNWAYS.reduce((s, a) => s + (a.rwys || []).length, 0) : 0;
  return `<div class="aspc-grp" style="color:#c77dff;">기타</div>` +
    `<label class="aspc-item"><input type="checkbox" ${rwyLayerOn ? 'checked' : ''} data-onchange="rwyToggle()">` +
      `<span style="color:#d8dde3;">■</span> 활주로 · 연장선 <span style="color:#8a97a5;font-size:11px;">${r}본 · 줌 ${RWY_EXT_Z}+</span></label>` +
    appCollect('layers:rows').join('');   // 장애물 · 헬기장 · MSA · 기호 보기(13-*)
}
function _lyPanelSync() {
  try { if (typeof dsObstSync === 'function') dsObstSync(); } catch (e) { _swallow(e); }   // Obstacle 켜짐 표시(18-design)
  try { const p = document.getElementById('awy-panel'); if (p && p.classList.contains('open')) _awyRenderPanel(); } catch (e) { _swallow(e); }
}

try { _ndbDraw(); _rwyDraw(); } catch (e) { _swallow(e); }
