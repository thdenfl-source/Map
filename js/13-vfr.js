// ══════════════════════════════════════════════════════════════════
//  13-vfr — VFR 보고지점 · VFR 회랑 지도 레이어, 관제권 진입 전 보고지점 · 호출 주파수 안내
// ══════════════════════════════════════════════════════════════════
// 자료: js/data/vfr-points.js(VFR_POINTS · VFR_CORRIDORS) — eAIP AD 2 · ENR 1.2.
// 앱이 켜지면 aip.json(eAIP 자동 수집)으로 새 판을 덧씌운다(13-dataupd.js) — 그러면 다시 그린다.
//
// ① 지도 레이어 — 보고지점(▲ + 이름표)과 회랑(P73 VFR 항로 · 한강 회랑 · 수색 구역) 선.
//    켜고 끄기는 지도 AWY 패널 '기타' 아래(상태는 기기에 남는다: vfrOn).
// ② 관제권 진입 안내 — 날고 있을 때 1~5분 앞에 관제권(AIRSPACE_DB grp '관제권')이 있으면
//    그 비행장의 VFR 보고지점 가운데 가는 쪽에서 가장 가까운 것과 호출 주파수를 알린다
//    (토스트 한 번 + 상태 칩). 칩을 누르면 주파수 메모에 남긴다.

const VFR_COL = '#ff4fd8', VFR_LBL = '#ffe0f7', VFR_COR_COL = '#ff4fd8';
const VFR_MIN_Z = 8, VFR_LBL_Z = 10;
const VFR_AHEAD_MIN = [1, 2, 3, 4, 5];     // 몇 분 앞까지 내다보는가
const VFR_NEAR_NM = 8;                     // 비행장 이름이 붙은 지점이 없을 때 관제권 밖 몇 NM 까지 찾는가
let vfrLayerOn = _lyGet('vfrOn', true);
let _vfrGroup = null, _vfrZoomKey = '';

const _vfrEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const _vfrQ = s => String(s == null ? '' : s).replace(/['"\\<>]/g, '');
function vfrPoint(id) { return typeof VFR_POINTS !== 'undefined' ? VFR_POINTS.find(p => p.id === id) || null : null; }
function _vfrAptName(icao) {
  try { const a = AIRPORTS_KR.find(x => x.icao === icao); return a ? a.name : icao; } catch (e) { return icao || ''; }
}
// 같은 자리의 다른 이름(YP-1 = CP-1)은 지도에 한 번만
function _vfrDrawable() {
  if (typeof VFR_POINTS === 'undefined') return [];
  const ids = new Set(VFR_POINTS.map(p => p.id));
  return VFR_POINTS.filter(p => Number.isFinite(+p.lat) && Number.isFinite(+p.lon) && !(p.same && ids.has(p.same)));
}
function _vfrIcon(p, withLbl) {
  const svg = `<svg width="14" height="14" viewBox="0 0 14 14" style="display:block;filter:drop-shadow(0 0 1.2px #000);">` +
    `<path d="M7 1.5 L12.5 12 L1.5 12 Z" fill="${VFR_COL}" fill-opacity=".35" stroke="${VFR_COL}" stroke-width="1.6"/></svg>`;
  const lbl = withLbl
    ? `<div class="vfr-lbl" style="position:absolute;left:15px;top:-1px;color:${VFR_LBL};font-size:10px;font-weight:bold;white-space:nowrap;` +
      `background:rgba(45,0,35,.62);padding:0 3px;border-radius:3px;text-shadow:0 0 2px #000;">${_vfrEsc(p.ident || p.id)}</div>` : '';
  return L.divIcon({ html: `<div class="vfr-sym" style="position:relative;">${svg}${lbl}</div>`, iconSize: [14, 14], iconAnchor: [7, 8], className: '' });
}
function vfrPopupHtml(p) {
  const who = p.apt ? `${_vfrAptName(p.apt)} (${p.apt})` : (p.grp || '');
  const call = p.unit && p.freq ? `호출 ${p.unit} ${p.freq}` : '';
  const aka = typeof VFR_POINTS !== 'undefined' ? VFR_POINTS.filter(q => q.same === p.id).map(q => q.id) : [];
  return _mapSymPopup({
    title: `▲ ${_vfrEsc(p.ident || p.id)}`, color: '#c2185b', name: _vfrQ(p.id), lat: +p.lat, lon: +p.lon,
    sub: `VFR 보고지점 · ${_vfrEsc(p.name)}${who ? ' · ' + _vfrEsc(who) : ''}${aka.length ? ' · = ' + aka.join(', ') : ''}`,
    note: [p.alt ? `고도 ${_vfrEsc(p.alt)}` : '', _vfrEsc(call), _lyFromAc(+p.lat, +p.lon)].filter(Boolean).join('<br>'),
  });
}
function vfrCorridorPts(c) {
  return (c.via || []).map(vfrPoint).filter(Boolean).map(p => [+p.lat, +p.lon]);
}
function _vfrCorPopup(c) {
  return `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:11px;color:#333;line-height:1.5;min-width:200px;">` +
    `<div style="color:#c2185b;font-weight:bold;font-size:13px;">${_vfrEsc(c.name)}</div>` +
    `<div>${_vfrEsc((c.via || []).join(' → '))}</div>` +
    (c.alt ? `<div>고도 ${_vfrEsc(c.alt)}</div>` : '') +
    (c.widthM ? `<div>폭 ${c.widthM}m(중심선 양쪽 ${c.widthM / 2}m)</div>` : '') +
    (c.unit ? `<div>교신 ${_vfrEsc(c.unit)} ${_vfrEsc(c.freq || '')}</div>` : '') +
    (c.note ? `<div style="color:#b26a00;font-size:10px;">${_vfrEsc(c.note)}</div>` : '') +
    `<div style="color:#777;font-size:10px;margin-top:3px;">AIP ENR 1.2 — 비행 전 최신판 · 사전 승인 확인</div></div>`;
}
function _vfrDraw() {
  if (_vfrGroup) { try { leafMap.removeLayer(_vfrGroup); } catch (e) { _swallow(e); } _vfrGroup = null; }
  _vfrZoomKey = '';
  if (!vfrLayerOn || typeof VFR_POINTS === 'undefined') return;
  const z = leafMap.getZoom();
  if (z < VFR_MIN_Z) return;
  const lbl = z >= VFR_LBL_Z;
  _vfrZoomKey = `on${lbl}`;
  _vfrGroup = L.layerGroup();
  (typeof VFR_CORRIDORS !== 'undefined' ? VFR_CORRIDORS : []).forEach(c => {
    const pts = vfrCorridorPts(c);
    if (pts.length < 2) return;
    const ln = L.polyline(pts, { color: VFR_COR_COL, weight: c.widthM ? 4 : 3, opacity: 0.75, dashArray: c.widthM ? null : '7 5', interactive: true });
    ln.bindTooltip(_vfrEsc(c.name), { sticky: true });
    ln.bindPopup(() => _vfrCorPopup(c), { maxWidth: 300 });
    ln._vfrCor = c;
    _vfrGroup.addLayer(ln);
  });
  _vfrDrawable().forEach(p => {
    const mk = L.marker([+p.lat, +p.lon], { icon: _vfrIcon(p, lbl), keyboard: false });
    mk.bindTooltip(`${_vfrEsc(p.ident || p.id)} · ${_vfrEsc(p.name)}${p.freq ? `<br>${_vfrEsc(p.unit || '')} ${_vfrEsc(p.freq)}` : ''}`, { sticky: true });
    mk.bindPopup(() => vfrPopupHtml(p), { maxWidth: 290 });
    mk._vfr = p;
    _vfrGroup.addLayer(mk);
  });
  _vfrGroup.addTo(leafMap);
}
function vfrToggle(on) {
  vfrLayerOn = typeof on === 'boolean' ? on : !vfrLayerOn;
  _lySet('vfrOn', vfrLayerOn);
  _vfrDraw();
  _lyPanelSync();
}
leafMap.on('zoomend', () => {
  try {
    const z = leafMap.getZoom();
    const k = vfrLayerOn && z >= VFR_MIN_Z ? `on${z >= VFR_LBL_Z}` : '';
    if (k !== _vfrZoomKey) _vfrDraw();
  } catch (e) { _swallow(e); }
});
appOn('data:updated', () => { try { _vfrDraw(); } catch (e) { _swallow(e); } });
appOn('layers:rows', () => {
  const n = _vfrDrawable().length, c = typeof VFR_CORRIDORS !== 'undefined' ? VFR_CORRIDORS.length : 0;
  return `<label class="aspc-item"><input type="checkbox" ${vfrLayerOn ? 'checked' : ''} onchange="vfrToggle()">` +
    `<span style="color:${VFR_COL};">▲</span> VFR 보고지점 · 회랑 <span style="color:#8a97a5;font-size:11px;">${n}곳 · 회랑 ${c} · 줌 ${VFR_MIN_Z}+</span></label>`;
});

// ──────────────────────────────────────────────────────────────────
//  관제권 진입 전 — 다음 보고지점 · 호출 주파수
// ──────────────────────────────────────────────────────────────────
function _vfrCtrCenter(a) {
  if (a.circle) return { c: a.circle.c, r: a.circle.r };
  const p = a.poly || []; if (!p.length) return null;
  const lat = p.reduce((s, q) => s + q[0], 0) / p.length, lon = p.reduce((s, q) => s + q[1], 0) / p.length;
  return { c: [lat, lon], r: Math.max(...p.map(q => distance(lat, lon, q[0], q[1]))) };
}
// 그 관제권에 딸린 보고지점 — 비행장 이름이 붙은 것, 없으면 관제권 둘레(VFR_NEAR_NM 안)의 것
function vfrPointsForCtr(a) {
  if (typeof VFR_POINTS === 'undefined') return [];
  const icao = (String(a.name).match(/\((RK[A-Z]{2})\)/) || [])[1];
  const own = icao ? _vfrDrawable().filter(p => p.apt === icao) : [];
  if (own.length) return own;
  const cc = _vfrCtrCenter(a); if (!cc) return [];
  return _vfrDrawable().filter(p => distance(cc.c[0], cc.c[1], +p.lat, +p.lon) <= cc.r + VFR_NEAR_NM);
}
// lat/lon/trk/gs 로 계산(검사에서 그대로 부른다). 없으면 null.
function vfrGuideCalc(lat, lon, trk, gs) {
  if (typeof AIRSPACE_DB === 'undefined' || !(gs > 20) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  trk = trk == null ? 0 : trk;
  const ahead = VFR_AHEAD_MIN.map(m => ({ m, p: destPoint(lat, lon, trk, gs * m / 60) }));
  let best = null;
  AIRSPACE_DB.forEach(a => {
    if (a.grp !== '관제권') return;
    if (_aspcDistNM(a, lat, lon) <= 0.001) return;                 // 이미 안 — 안내하지 않는다
    const hit = ahead.find(x => _aspcDistNM(a, x.p[0], x.p[1]) <= 0.001);
    if (!hit) return;
    const size = (_vfrCtrCenter(a) || { r: 99 }).r;
    if (!best || hit.m < best.m || (hit.m === best.m && size < best.size)) best = { a, m: hit.m, size };
  });
  if (!best) return null;
  const pts = vfrPointsForCtr(best.a);
  // 가는 쪽(±70°)에서 가장 가까운 것 — 없으면 그냥 가장 가까운 것
  const cand = pts.map(p => {
    const d = distance(lat, lon, +p.lat, +p.lon), b = bearing(lat, lon, +p.lat, +p.lon);
    const off = Math.abs(((b - trk + 540) % 360) - 180);
    return { p, d, b, off };
  }).sort((x, y) => x.d - y.d);
  const pick = cand.find(x => x.off <= 70) || cand[0] || null;
  let fr = null;
  try { fr = typeof aspcFreqFor === 'function' ? aspcFreqFor(best.a) : null; } catch (e) { _swallow(e); }
  const unit = fr ? fr.unit : pick && pick.p.unit || '', freq = fr ? fr.freqs[0] : pick && pick.p.freq || '';
  const icao = (String(best.a.name).match(/\((RK[A-Z]{2})\)/) || [])[1] || '';
  return {
    ctr: best.a.name, icao, inMin: best.m, unit, freq,
    point: pick ? { id: pick.p.id, ident: pick.p.ident || pick.p.id, name: pick.p.name, alt: pick.p.alt || '',
                    lat: +pick.p.lat, lon: +pick.p.lon, brg: pick.b, dist: pick.d, unit: pick.p.unit || '', freq: pick.p.freq || '' } : null,
  };
}
function vfrGuideText(g) {
  if (!g) return '';
  const ctr = String(g.ctr).replace(/\s*\d+\s*NM$/, '').replace(/\s+\(/, '(');
  const pt = g.point
    ? `다음 보고지점 ${g.point.ident}${g.point.name && g.point.name !== g.point.ident ? ` ${g.point.name}` : ''} ${_fl3(toMag(g.point.brg))}° ${uDist(g.point.dist)}${g.point.alt ? ` (${g.point.alt})` : ''}`
    : '보고지점 자료 없음 — 차트 확인';
  return `🧭 ${ctr} 관제권 ${g.inMin}분 앞 — ${pt}${g.freq ? ` · 호출 ${g.unit} ${g.freq}` : ''}`;
}
let vfrGuide = null, _vfrSaid = '';
let vfrGuideOn = _lyGet('vfrGuideOn', true);
function vfrGuideTick() {
  vfrGuide = vfrGuideOn && _opFlying() ? vfrGuideCalc(S.lat, S.lon, S.hdg, _flGsKt()) : null;
  if (!vfrGuide) { _vfrSaid = ''; return; }
  const key = vfrGuide.icao || vfrGuide.ctr;
  if (_vfrSaid !== key) {
    _vfrSaid = key;
    uiToast(vfrGuideText(vfrGuide) + ' (상태줄을 누르면 주파수 메모에)', 'info', 8000);
  }
}
function vfrGuideTap() {
  const g = vfrGuide; if (!g) return;
  if (g.freq && typeof comMemoAdd === 'function') comMemoAdd(g.freq, `${g.ctr} ${g.unit}`);
  uiToast(vfrGuideText(g), 'info', 8000);
}
function vfrGuideToggle() { vfrGuideOn = !vfrGuideOn; _lySet('vfrGuideOn', vfrGuideOn); if (!vfrGuideOn) vfrGuide = null; }
appOn('status:chips', () => vfrGuide && vfrGuide.point
  ? _stChip('warn', `🧭 ${_vfrEsc(vfrGuide.point.ident)} ${_fl3(toMag(vfrGuide.point.brg))}° ${uDist(vfrGuide.point.dist)}${vfrGuide.freq ? ` · ${vfrGuide.freq}` : ''}`,
      `${_vfrEsc(vfrGuide.ctr)} 관제권 진입 전 — 누르면 주파수 메모에`, 'vfrGuideTap') : '');
appEvery('vfrGuide', 3000, vfrGuideTick, { flying: true });

try { _vfrDraw(); } catch (e) { _swallow(e); }
appRegister({ vfrToggle, vfrGuideTap, vfrGuideToggle });
