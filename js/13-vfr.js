// ══════════════════════════════════════════════════════════════════
//  13-vfr — VFR 보고지점 · VFR 회랑 지도 레이어, 관제권 진입 전 보고지점 · 호출 주파수 안내
// ══════════════════════════════════════════════════════════════════
// 자료: js/data/vfr-points.js(VFR_POINTS · VFR_CORRIDORS) — eAIP AD 2 · ENR 1.2.
// 앱이 켜지면 aip.json(eAIP 자동 수집)으로 새 판을 덧씌운다(13-dataupd.js) — 그러면 다시 그린다.
//
// ① 지도 레이어 — 보고지점(▲ + 이름표)과 회랑(P73 VFR 항로 · 한강 회랑 · 수색 구역) 선.
//    켜고 끄기는 INFO 창 '기타' 아래 'VFR 보고지점 · 회랑' 묶음 — 펼치면 비행장마다(AD 2) · ENR 1.2 를
//    따로 켜고 끈다(상태는 기기에 남는다: vfrOn 전체 · vfrHide 끈 비행장).
// ② 관제권 진입 안내 — 날고 있을 때 1~5분 앞에 관제권(AIRSPACE_DB grp '관제권')이 있으면
//    그 비행장의 VFR 보고지점 가운데 가는 쪽에서 가장 가까운 것과 호출 주파수를 알린다
//    (토스트 한 번 + 상태 칩). 칩을 누르면 주파수 메모에 남긴다.

const VFR_COL = '#ff4fd8', VFR_LBL = '#ffe0f7', VFR_COR_COL = '#ff4fd8';
const VFR_MIN_Z = 8, VFR_LBL_Z = 10;
const VFR_AHEAD_MIN = [1, 2, 3, 4, 5];     // 몇 분 앞까지 내다보는가
const VFR_NEAR_NM = 8;                     // 비행장 이름이 붙은 지점이 없을 때 관제권 밖 몇 NM 까지 찾는가
let vfrLayerOn = appStore.flag('vfrOn', true);
let _vfrGroup = null, _vfrZoomKey = '';
// 묶음 — 비행장 보고지점은 그 ICAO(apt), ENR 1.2 의 CP · YP · JP · SP 는 'ENR'. 끈 묶음의 열쇠를 기기에 남긴다.
const VFR_ENR = 'ENR';
const _vfrHide = new Set([].concat(appStore.get('vfrHide', []) || []).filter(k => typeof k === 'string'));
const vfrGrpKey = p => p.apt || VFR_ENR;
function vfrGrpShown(k) { return vfrLayerOn && !_vfrHide.has(k); }
const _vfrOk = p => Number.isFinite(+p.lat) && Number.isFinite(+p.lon);

const _vfrQ = s => String(s == null ? '' : s).replace(/['"\\<>]/g, '');
function vfrPoint(id) { return VFR_POINTS.find(p => p.id === id) || null; }
function _vfrAptName(icao) {
  try { const a = AIRPORTS_KR.find(x => x.icao === icao); return a ? a.name : icao; } catch (e) { return icao || ''; }
}
// 같은 자리의 다른 이름(YP-1 = CP-1 · 김포 F = 인천 F)은 한 번만.
// shown 이면 지도에 켠 묶음의 것만 — 짝(same)이 꺼져 있으면 이쪽 이름으로 그린다.
function _vfrDrawable(shown) {
  const pts = VFR_POINTS.filter(p => _vfrOk(p) && (!shown || vfrGrpShown(vfrGrpKey(p))));
  const ids = new Set(pts.map(p => p.id));
  return pts.filter(p => !(p.same && ids.has(p.same)));
}
// 묶음 목록 — 자료에 적힌 차례(비행장들 · 맨 끝에 ENR 1.2)
function vfrGroups() {
  const m = new Map();
  VFR_POINTS.forEach(p => { if (!_vfrOk(p)) return; const k = vfrGrpKey(p); if (!m.has(k)) m.set(k, []); m.get(k).push(p); });
  const enr = m.get(VFR_ENR);
  if (enr) { m.delete(VFR_ENR); m.set(VFR_ENR, enr); }
  return [...m].map(([k, pts]) => ({ k, pts }));
}
// 3D 지도가 다시 그릴 때를 안다(켜짐 · 끈 묶음)
function vfrShownSig() { return vfrLayerOn ? '1' + [..._vfrHide].sort().join(',') : '0'; }
function _vfrIcon(p, withLbl) {
  const svg = `<svg width="14" height="14" viewBox="0 0 14 14" style="display:block;filter:drop-shadow(0 0 1.2px #000);">` +
    `<path d="M7 1.5 L12.5 12 L1.5 12 Z" fill="${VFR_COL}" fill-opacity=".35" stroke="${VFR_COL}" stroke-width="1.6"/></svg>`;
  const lbl = withLbl
    ? `<div class="vfr-lbl" style="position:absolute;left:15px;top:-1px;color:${VFR_LBL};font-size:10px;font-weight:bold;white-space:nowrap;` +
      `background:rgba(45,0,35,.62);padding:0 3px;border-radius:3px;text-shadow:0 0 2px #000;">${escHtml(p.ident || p.id)}</div>` : '';
  return L.divIcon({ html: `<div class="vfr-sym" style="position:relative;">${svg}${lbl}</div>`, iconSize: [14, 14], iconAnchor: [7, 8], className: '' });
}
function vfrPopupHtml(p) {
  const who = p.apt ? `${_vfrAptName(p.apt)} (${p.apt})` : (p.grp || '');
  // 같은 자리의 다른 이름(김포 K = 인천 K) — 그쪽 관제탑 · 고도 · 덧붙임도 함께
  const aka = VFR_POINTS.filter(q => q.same === p.id);
  const calls = [...new Set([p, ...aka].filter(q => q.unit && q.freq).map(q => `${q.unit} ${q.freq}`))];
  const akaNote = aka.filter(q => q.alt || q.note).map(q => `${q.id}: ${[q.alt ? '고도 ' + q.alt : '', q.note || ''].filter(Boolean).join(' · ')}`);
  const src = p.apt ? `AIP AD 2 ${p.apt}` : 'AIP ENR 1.2';
  return _mapSymPopup({
    title: `▲ ${escHtml(p.ident || p.id)}`, color: '#c2185b', name: _vfrQ(p.id), lat: +p.lat, lon: +p.lon,
    sub: `VFR 보고지점 · ${escHtml(p.name)}${who ? ' · ' + escHtml(who) : ''}${aka.length ? ' · = ' + escHtml(aka.map(q => q.id).join(', ')) : ''}`,
    note: [p.pos ? `<span style="color:#555;">${escHtml(p.pos)}</span>` : '', p.alt ? `고도 ${escHtml(p.alt)}` : '', calls.length ? '호출 ' + escHtml(calls.join(' · ')) : '',
      p.note ? `<span style="color:#b26a00;">${escHtml(p.note)}</span>` : '',
      ...akaNote.map(t => `<span style="color:#b26a00;">${escHtml(t)}</span>`),
      _lyFromAc(+p.lat, +p.lon), `<span style="color:#777;font-size:10px;">${src} — 비행 전 최신판 확인</span>`].filter(Boolean).join('<br>'),
  });
}
function vfrCorridorPts(c) {
  return (c.via || []).map(vfrPoint).filter(Boolean).map(p => [+p.lat, +p.lon]);
}
function _vfrCorPopup(c) {
  return `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:11px;color:#333;line-height:1.5;min-width:200px;">` +
    `<div style="color:#c2185b;font-weight:bold;font-size:13px;">${escHtml(c.name)}</div>` +
    `<div>${escHtml((c.via || []).join(' → '))}</div>` +
    (c.alt ? `<div>고도 ${escHtml(c.alt)}</div>` : '') +
    (c.widthM ? `<div>폭 ${c.widthM}m(중심선 양쪽 ${c.widthM / 2}m)</div>` : '') +
    (c.unit ? `<div>교신 ${escHtml(c.unit)} ${escHtml(c.freq || '')}</div>` : '') +
    (c.note ? `<div style="color:#b26a00;font-size:10px;">${escHtml(c.note)}</div>` : '') +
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
  if (vfrGrpShown(VFR_ENR)) VFR_CORRIDORS.forEach(c => {
    const pts = vfrCorridorPts(c);
    if (pts.length < 2) return;
    const ln = L.polyline(pts, { color: VFR_COR_COL, weight: c.widthM ? 4 : 3, opacity: 0.75, dashArray: c.widthM ? null : '7 5', interactive: true });
    ln.bindTooltip(escHtml(c.name), { sticky: true });
    ln.bindPopup(() => _vfrCorPopup(c), { maxWidth: 300 });
    ln._vfrCor = c;
    _vfrGroup.addLayer(ln);
  });
  _vfrDrawable(true).forEach(p => {
    const mk = L.marker([+p.lat, +p.lon], { icon: _vfrIcon(p, lbl), keyboard: false });
    mk.bindTooltip(`${escHtml(p.ident || p.id)} · ${escHtml(p.name)}${p.freq ? `<br>${escHtml(p.unit || '')} ${escHtml(p.freq)}` : ''}`, { sticky: true });
    mk.bindPopup(() => vfrPopupHtml(p), { maxWidth: 290 });
    mk._vfr = p;
    _vfrGroup.addLayer(mk);
  });
  _vfrGroup.addTo(leafMap);
}
function _vfrSave() {
  appStore.setFlag('vfrOn', vfrLayerOn);
  appStore.set('vfrHide', [..._vfrHide]);
  _vfrDraw();
  _lyPanelSync();
}
// 전체 켜고 끄기 — 비행장마다 끈 것은 그대로 둔다
function vfrToggle(on) {
  vfrLayerOn = typeof on === 'boolean' ? on : !vfrLayerOn;
  _vfrSave();
}
// INFO 창 묶음 머리의 '모두' · '해제'
function vfrSetAll(on) {
  vfrLayerOn = !!on;
  if (on) _vfrHide.clear();
  _vfrSave();
}
// 한 비행장(또는 ENR 1.2)만 켜고 끄기. 전체가 꺼진 때 하나를 켜면 그것만 보이고,
// 마지막 하나를 끄면 전체를 끈다(다음에 전체를 켜면 모두 보인다).
function vfrGrpToggle(k, on) {
  const now = vfrGrpShown(k);
  on = typeof on === 'boolean' ? on : !now;
  if (on === now) return;
  const all = vfrGroups().map(g => g.k);
  if (on && !vfrLayerOn) { vfrLayerOn = true; _vfrHide.clear(); all.forEach(x => { if (x !== k) _vfrHide.add(x); }); }
  else if (on) _vfrHide.delete(k);
  else {
    _vfrHide.add(k);
    if (all.every(x => _vfrHide.has(x))) { vfrLayerOn = false; _vfrHide.clear(); }
  }
  _vfrSave();
}
leafMap.on('zoomend', () => {
  try {
    const z = leafMap.getZoom();
    const k = vfrLayerOn && z >= VFR_MIN_Z ? `on${z >= VFR_LBL_Z}` : '';
    if (k !== _vfrZoomKey) _vfrDraw();
  } catch (e) { _swallow(e); }
});
appOn('data:updated', () => { try { _vfrDraw(); } catch (e) { _swallow(e); } });
// INFO 창 — 'VFR 보고지점 · 회랑' 묶음(접힘). 펼치면 비행장마다 한 줄 · ENR 1.2 한 줄 · 지도에 없는 비행장 알림
const VFR_PANEL_KEY = 'vfrpts';
function _vfrRowName(g) {
  return g.k === VFR_ENR ? 'ENR 1.2 — P73 · 한강 회랑 · 수색' : `${_vfrAptName(g.k)} ${g.k}`;
}
function _vfrRowSub(g) {
  if (g.k === VFR_ENR) return `${g.pts.length}곳 · 회랑 ${VFR_CORRIDORS.length}`;
  const f = g.pts.find(p => p.unit && p.freq);
  return `${g.pts.length}곳${f ? ` · ${f.unit} ${f.freq}` : ''}`;
}
appOn('layers:rows', () => {
  const gs = vfrGroups(), nApt = gs.filter(g => g.k !== VFR_ENR).length;
  // 머리는 짧게(오른쪽 '모두 · 해제' 와 한 줄) — 켠 묶음 수는 (n) 으로
  const lbl = `<span style="color:${VFR_COL};">▲</span> VFR 보고지점 · 회랑`;
  let h = _aspcGrpHead(VFR_PANEL_KEY, lbl, null, gs.filter(g => vfrGrpShown(g.k)).length, 'vfrSetAll(true)', 'vfrSetAll(false)');
  if (!_aspcOpen[VFR_PANEL_KEY]) return h;
  h += `<div class="aspc-sub" style="padding:2px 6px 2px 24px;">AIP AD 2 비행장 ${nApt}곳 · ENR 1.2 — 줌 ${VFR_MIN_Z}+ 에서 그림</div>`;
  gs.forEach(g => {
    h += `<label class="aspc-item"><input type="checkbox" ${vfrGrpShown(g.k) ? 'checked' : ''} data-onchange="vfrGrpToggle('${escArg(g.k)}',this.checked)">` +
      `<span style="color:${VFR_COL};">▲</span> ${escHtml(_vfrRowName(g))} <span class="aspc-sub">${escHtml(_vfrRowSub(g))}</span></label>`;
  });
  const miss = VFR_APT_NOTE.filter(n => !gs.some(g => g.k === n.apt));
  if (miss.length) h += `<div class="aspc-sub" style="padding:3px 6px 5px 24px;line-height:1.5;">지도에 없는 곳<br>` +
    miss.map(n => `${escHtml(_vfrAptName(n.apt))} ${escHtml(n.apt)} — ${escHtml(n.note)}`).join('<br>') + `</div>`;
  return h;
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
  const icao = (String(a.name).match(/\((RK[A-Z]{2})\)/) || [])[1];
  const own = icao ? VFR_POINTS.filter(p => _vfrOk(p) && p.apt === icao) : [];
  if (own.length) return own;
  const cc = _vfrCtrCenter(a); if (!cc) return [];
  return _vfrDrawable().filter(p => distance(cc.c[0], cc.c[1], +p.lat, +p.lon) <= cc.r + VFR_NEAR_NM);
}
// lat/lon/trk/gs 로 계산(검사에서 그대로 부른다). 없으면 null.
function vfrGuideCalc(lat, lon, trk, gs) {
  if (!(gs > 20) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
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
  try { fr = aspcFreqFor(best.a); } catch (e) { _swallow(e); }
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
let vfrGuideOn = appStore.flag('vfrGuideOn', true);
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
function vfrGuideToggle() { vfrGuideOn = !vfrGuideOn; appStore.setFlag('vfrGuideOn', vfrGuideOn); if (!vfrGuideOn) vfrGuide = null; }
appOn('status:chips', () => vfrGuide && vfrGuide.point
  ? _stChip('warn', `🧭 ${escHtml(vfrGuide.point.ident)} ${_fl3(toMag(vfrGuide.point.brg))}° ${uDist(vfrGuide.point.dist)}${vfrGuide.freq ? ` · ${vfrGuide.freq}` : ''}`,
      `${escHtml(vfrGuide.ctr)} 관제권 진입 전 — 누르면 주파수 메모에`, 'vfrGuideTap') : '');
appEvery('vfrGuide', 3000, vfrGuideTick, { flying: true });

try { _vfrDraw(); } catch (e) { _swallow(e); }
appRegister({ vfrToggle, vfrSetAll, vfrGrpToggle, vfrGuideTap, vfrGuideToggle });
