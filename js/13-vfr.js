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
// ③ P73 · 한강 회랑 — 1~10분 앞에 P73(금지구역)이 있고 회랑 위가 아니면 가는 쪽의 가까운 회랑 지점 ·
//    고도 · 교신을 같은 칩 · 토스트로 알린다. 회랑 선을 누르면 PLAN 에 그 회랑 지점을 붙일 수 있다.
// ④ 근처만 — 켜면 기체(날지 않으면 지도 가운데) 40 NM 안의 보고지점 · 회랑만 그린다(다닐수록 바꿔 그린다).
// ⑤ 브리핑 — 출발 · 도착 비행장의 보고지점 · 관제탑 · ATIS · 관제권, 지나는 회랑.

const VFR_COL = '#ff4fd8', VFR_LBL = '#ffe0f7', VFR_COR_COL = '#ff4fd8';
const VFR_MIN_Z = 8, VFR_LBL_Z = 10;
const VFR_AHEAD_MIN = [1, 2, 3, 4, 5];     // 몇 분 앞까지 내다보는가
const VFR_NEAR_NM = 8;                     // 비행장 이름이 붙은 지점이 없을 때 관제권 밖 몇 NM 까지 찾는가
const VFR_NEAR_AUTO_NM = 40, VFR_NEAR_MOVE_NM = 5;   // 근처만 — 반경 · 이만큼 움직이면 다시 그린다
let vfrLayerOn = appStore.flag('vfrOn', true);
let vfrNearOn = appStore.flag('vfrNear', false), _vfrNearAt = null;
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
// 근처만의 기준 — 날고 있으면(또는 GPS) 기체, 아니면 지도 가운데
function _vfrNearRef() {
  let fly = false; try { fly = flyLive() || (typeof gpsMode !== 'undefined' && gpsMode); } catch (e) { _swallow(e); }
  if (fly && Number.isFinite(S.lat) && Number.isFinite(S.lon)) return [S.lat, S.lon];
  try { const c = leafMap.getCenter(); return [c.lat, c.lng]; } catch (e) { return null; }
}
function _vfrNearOk(p, ref) { return !ref || distance(ref[0], ref[1], +p.lat, +p.lon) <= VFR_NEAR_AUTO_NM; }
function _vfrDrawable(shown) {
  const ref = shown && vfrNearOn ? _vfrNearRef() : null;
  const pts = VFR_POINTS.filter(p => _vfrOk(p) && (!shown || vfrGrpShown(vfrGrpKey(p))) && _vfrNearOk(p, ref));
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
    `<path d="M7 1.5 L12.5 12 L1.5 12 Z" fill="${VFR_COL}" fill-opacity="${p.approx ? '.12' : '.35'}" stroke="${VFR_COL}" stroke-width="1.6"${p.approx ? ' stroke-dasharray="2.2 1.6"' : ''}/></svg>`;
  const lbl = withLbl
    ? `<div class="vfr-lbl" style="position:absolute;left:15px;top:-1px;color:${VFR_LBL};font-size:var(--fs-xs);font-weight:bold;white-space:nowrap;` +
      `background:rgba(45,0,35,.62);padding:0 3px;border-radius:var(--r-xs);text-shadow:0 0 2px #000;">${p.approx ? '≈' : ''}${escHtml(p.ident || p.id)}</div>` : '';
  return L.divIcon({ html: `<div class="vfr-sym" style="position:relative;">${svg}${lbl}</div>`, iconSize: [14, 14], iconAnchor: [7, 8], className: '' });
}
// 기체 종류에 맞는 고도 — '고정익 2 500 ft · 헬기 1 500 ft' 에서 내 기체 쪽을, 'IN … · OUT …' 에서 들어갈 때(기본) 쪽을
//   kind: 'heli' | 'fixed'(없으면 내 기체 — 18-design dsAircraft), dir: 'in' | 'out'
//   다른 종류 고도만 적혀 있으면 '' (그 종류에는 정해진 고도가 없다)
function _vfrKind() { try { return dsAircraft().kind; } catch (e) { return 'heli'; } }
function vfrAltFor(p, kind, dir) {
  const raw = String((p && p.alt) || '').trim();
  if (!raw) return '';
  const T = raw.split(/\s*·\s*/).map(x => { const m = x.match(/^(헬기|고정익|IN|OUT)\s+/i); return m ? [m[1].toUpperCase(), x.slice(m[0].length)] : [null, x]; });
  if (!T.some(t => t[0])) return raw;
  const want = (kind || _vfrKind()) === 'fixed' ? '고정익' : '헬기';
  const kinds = T.filter(t => t[0] === '헬기' || t[0] === '고정익');
  if (kinds.length) {
    const k = kinds.find(t => t[0] === want);
    return k ? k[1] : T.filter(t => !t[0]).map(t => t[1]).join(' · ');
  }
  const io = T.find(t => t[0] === (dir === 'out' ? 'OUT' : 'IN'));
  return io ? io[1] : raw;
}
// 팝업 · 안내의 고도 글 — 고른 값, 자료와 다르면 (헬기 기준 · 자료: …) 를 덧붙인다
function _vfrAltHtml(p) {
  if (!p.alt) return '';
  const k = _vfrKind(), a = vfrAltFor(p, k), kt = k === 'fixed' ? '고정익' : '헬기';
  if (a === p.alt) return `고도 ${escHtml(a)}`;
  return `고도 <b>${a ? escHtml(a) : '정해진 값 없음'}</b> <span style="color:var(--c-text-3);">(${kt} 기준 · 자료: ${escHtml(p.alt)})</span>`;
}
function vfrPopupHtml(p) {
  const who = p.apt ? `${_vfrAptName(p.apt)} (${p.apt})` : (p.grp || '');
  // 같은 자리의 다른 이름(김포 K = 인천 K) — 그쪽 관제탑 · 고도 · 덧붙임도 함께
  const aka = VFR_POINTS.filter(q => q.same === p.id);
  const calls = [...new Set([p, ...aka].filter(q => q.unit && q.freq).map(q => `${q.unit} ${q.freq}`))];
  const akaNote = aka.filter(q => q.alt || q.note).map(q => `${q.id}: ${[q.alt ? '고도 ' + q.alt : '', q.note || ''].filter(Boolean).join(' · ')}`);
  const src = p.apt ? `AIP AD 2 ${p.apt}` : 'AIP ENR 1.2';
  return _mapSymPopup({
    title: `▲ ${p.approx ? '≈' : ''}${escHtml(p.ident || p.id)}`, color: '#c2185b', name: _vfrQ(p.id), lat: +p.lat, lon: +p.lon,
    sub: `VFR 보고지점 · ${escHtml(p.name)}${who ? ' · ' + escHtml(who) : ''}${aka.length ? ' · = ' + escHtml(aka.map(q => q.id).join(', ')) : ''}`,
    note: [p.approx ? `<b style="color:#b26a00;">≈ 근사 위치</b> <span style="color:var(--c-text-3);">— AIP 에 좌표가 없어 ${escHtml(p.pos || '방사선 · 거리')}로 셈한 자리 · 차트로 확인</span>` : '',
      p.pos && !p.approx ? `<span style="color:var(--c-text-3);">${escHtml(p.pos)}</span>` : '', _vfrAltHtml(p), calls.length ? '호출 ' + escHtml(calls.join(' · ')) : '',
      p.note ? `<span style="color:#b26a00;">${escHtml(p.note)}</span>` : '',
      ...akaNote.map(t => `<span style="color:#b26a00;">${escHtml(t)}</span>`),
      _lyFromAc(+p.lat, +p.lon), `<span style="color:var(--c-text-3);font-size:var(--fs-xs);">${src} — 비행 전 최신판 확인</span>`].filter(Boolean).join('<br>'),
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
    (c.note ? `<div style="color:#b26a00;font-size:var(--fs-xs);">${escHtml(c.note)}</div>` : '') +
    `<div class="vfr-cor-btns"><span class="vfr-cor-btn" data-onclick="vfrCorRoute('${escArg(c.id)}',0)">PLAN 에 붙이기 →</span>` +
    `<span class="vfr-cor-btn" data-onclick="vfrCorRoute('${escArg(c.id)}',1)">← 거꾸로</span></div>` +
    `<div style="color:var(--c-text-3);font-size:var(--fs-xs);margin-top:3px;">AIP ENR 1.2 — 비행 전 최신판 · 사전 승인 확인</div></div>`;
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
  const ref = vfrNearOn ? _vfrNearRef() : null;
  _vfrNearAt = ref;
  if (vfrGrpShown(VFR_ENR)) VFR_CORRIDORS.forEach(c => {
    const pts = vfrCorridorPts(c);
    if (pts.length < 2) return;
    if (ref && !pts.some(q => distance(ref[0], ref[1], q[0], q[1]) <= VFR_NEAR_AUTO_NM)) return;
    const ln = L.polyline(pts, { color: VFR_COR_COL, weight: c.widthM ? 4 : 3, opacity: 0.75, dashArray: c.widthM ? null : '7 5', interactive: true });
    ln.bindTooltip(escHtml(c.name), { sticky: true });
    ln.bindPopup(() => _vfrCorPopup(c), { maxWidth: 300 });
    ln._vfrCor = c;
    _vfrGroup.addLayer(ln);
  });
  _vfrDrawable(true).forEach(p => {
    const mk = L.marker([+p.lat, +p.lon], { icon: _vfrIcon(p, lbl), keyboard: false });
    mk.bindTooltip(`${p.approx ? '≈' : ''}${escHtml(p.ident || p.id)} · ${escHtml(p.name)}${p.approx ? ' (근사)' : ''}${p.freq ? `<br>${escHtml(p.unit || '')} ${escHtml(p.freq)}` : ''}`, { sticky: true });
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
function vfrNearToggle(on) {
  vfrNearOn = typeof on === 'boolean' ? on : !vfrNearOn;
  appStore.setFlag('vfrNear', vfrNearOn);
  _vfrDraw(); _lyPanelSync();
}
// 근처만 — 기준이 VFR_NEAR_MOVE_NM 넘게 움직였으면 다시 그린다
function _vfrNearCheck() {
  if (!vfrNearOn || !vfrLayerOn) return;
  const r = _vfrNearRef();
  if (r && (!_vfrNearAt || distance(r[0], r[1], _vfrNearAt[0], _vfrNearAt[1]) > VFR_NEAR_MOVE_NM)) _vfrDraw();
}
appEvery('vfrNear', 10000, _vfrNearCheck, { visual: true });
appOn('map:view', _vfrNearCheck);
// INFO 창 — 'VFR 보고지점 · 회랑' 묶음(접힘). 펼치면 비행장마다 한 줄 · ENR 1.2 한 줄 · 지도에 없는 비행장 알림
const VFR_PANEL_KEY = 'vfrpts';
function _vfrRowName(g) {
  return g.k === VFR_ENR ? 'ENR 1.2 — P73 · 한강 회랑 · 수색' : `${_vfrAptName(g.k)} ${g.k}`;
}
function _vfrRowSub(g) {
  if (g.k === VFR_ENR) return `${g.pts.length}곳 · 회랑 ${VFR_CORRIDORS.length}`;
  const f = g.pts.find(p => p.unit && p.freq);
  return `${g.pts.length}곳${g.pts.some(p => p.approx) ? '(≈ 근사)' : ''}${f ? ` · ${f.unit} ${f.freq}` : ''}`;
}
appOn('layers:rows', () => {
  const gs = vfrGroups(), nApt = gs.filter(g => g.k !== VFR_ENR).length;
  // 머리는 짧게(오른쪽 '모두 · 해제' 와 한 줄) — 켠 묶음 수는 (n) 으로
  const lbl = `<span style="color:${VFR_COL};">▲</span> VFR 보고지점 · 회랑`;
  let h = _aspcGrpHead(VFR_PANEL_KEY, lbl, null, gs.filter(g => vfrGrpShown(g.k)).length, 'vfrSetAll(true)', 'vfrSetAll(false)');
  if (!_infoOpen(VFR_PANEL_KEY)) return h;   // 찾기 글이 있으면 펼친다(10-mapinfo)
  h += `<div class="aspc-sub" style="padding:2px 6px 2px 24px;">AIP AD 2 비행장 ${nApt}곳 · ENR 1.2 — 줌 ${VFR_MIN_Z}+ 에서 그림</div>`;
  h += `<label class="aspc-item"><input type="checkbox" ${vfrNearOn ? 'checked' : ''} data-onchange="vfrNearToggle(this.checked)">` +
    `◎ 근처만 ${VFR_NEAR_AUTO_NM} NM <span class="aspc-sub">날 때는 기체, 아니면 지도 가운데 둘레</span></label>`;
  gs.forEach(g => {
    h += `<label class="aspc-item"><input type="checkbox" ${vfrGrpShown(g.k) ? 'checked' : ''} data-onchange="vfrGrpToggle('${escArg(g.k)}',this.checked)">` +
      `<span style="color:${VFR_COL};">▲</span> ${escHtml(_vfrRowName(g))} <span class="aspc-sub">${escHtml(_vfrRowSub(g))}</span></label>`;
  });
  const miss = VFR_APT_NOTE.filter(n => !gs.some(g => g.k === n.apt));
  if (miss.length) h += `<div class="aspc-sub" style="padding:3px 6px 5px 24px;line-height:1.5;">지도에 없는 곳<br>` +
    miss.map(n => `${escHtml(_vfrAptName(n.apt))} ${escHtml(n.apt)} — ${escHtml(n.note)}`).join('<br>') + `</div>`;
  return h + '<div class="info-end"></div>';   // 이 아래 줄은 VFR 묶음이 아니다(INFO 찾기)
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
    if (_aspcDistNM(a, lat, lon, 0.001) <= 0.001) return;                 // 이미 안 — 안내하지 않는다
    const hit = ahead.find(x => _aspcDistNM(a, x.p[0], x.p[1], 0.001) <= 0.001);
    if (!hit) return;
    const size = (_vfrCtrCenter(a) || { r: 99 }).r;
    if (!best || hit.m < best.m || (hit.m === best.m && size < best.size)) best = { a, m: hit.m, size };
  });
  if (!best) return null;
  const pts = vfrPointsForCtr(best.a);
  // 가는 쪽(±70°)에서 가장 가까운 것 — 없으면 그냥 가장 가까운 것.
  // 내 기체 종류의 고도가 없는 것(헬기에 제트기 진입점)은 그 종류 것이 하나도 없을 때만
  const kind = _vfrKind(), mine = pts.filter(p => !p.alt || vfrAltFor(p, kind));
  const cand = (mine.length ? mine : pts).map(p => {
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
    point: pick ? { id: pick.p.id, ident: pick.p.ident || pick.p.id, name: pick.p.name, alt: vfrAltFor(pick.p, kind), approx: !!pick.p.approx,
                    lat: +pick.p.lat, lon: +pick.p.lon, brg: pick.b, dist: pick.d, unit: pick.p.unit || '', freq: pick.p.freq || '' } : null,
  };
}
// ──────────────────────────────────────────────────────────────────
//  P73 · 한강 회랑 — 금지구역(P73)으로 가고 있으면 가까운 회랑 지점 · 고도 · 교신
// ──────────────────────────────────────────────────────────────────
const VFR_COR_AHEAD_MIN = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], VFR_ON_COR_NM = 0.4;
function _vfrP73() { try { return AIRSPACE_DB.filter(a => /\bP73\b/.test(a.name)); } catch (e) { return []; } }
// 그 지점(또는 같은 자리의 다른 이름)을 지나는 회랑들
function vfrCorridorsAt(p) {
  if (!p) return [];
  const ids = new Set([p.id, p.same].filter(Boolean));
  VFR_POINTS.forEach(q => { if (q.same === p.id) ids.add(q.id); });
  return VFR_CORRIDORS.filter(c => (c.via || []).some(v => ids.has(v)));
}
// 회랑 선 위(VFR_ON_COR_NM 안)인가 — 이미 회랑을 따라 날고 있으면 안내하지 않는다
function _vfrOnCorridor(lat, lon) {
  const xy = q => [(q[1] - lon) * 60 * Math.cos(lat * D2R), (q[0] - lat) * 60];
  return VFR_CORRIDORS.some(c => {
    const pts = vfrCorridorPts(c);
    for (let k = 0; k + 1 < pts.length; k++) if (segDistXY([0, 0], xy(pts[k]), xy(pts[k + 1])).d <= VFR_ON_COR_NM) return true;
    return false;
  });
}
function vfrCorGuideCalc(lat, lon, trk, gs) {
  if (!(gs > 20) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const P = _vfrP73(); if (!P.length) return null;
  if (P.some(a => _aspcDistNM(a, lat, lon, 0.001) <= 0.001)) return null;     // 이미 안 — 공역 경보가 맡는다
  trk = trk == null ? 0 : trk;
  const hit = VFR_COR_AHEAD_MIN.find(m => { const p = destPoint(lat, lon, trk, gs * m / 60); return P.some(a => _aspcDistNM(a, p[0], p[1], 0.001) <= 0.001); });
  if (hit == null || _vfrOnCorridor(lat, lon)) return null;
  const ids = new Set(VFR_CORRIDORS.flatMap(c => c.via || []));
  const cand = [...ids].map(vfrPoint).filter(p => p && _vfrOk(p)).map(p => {
    const d = distance(lat, lon, +p.lat, +p.lon), b = bearing(lat, lon, +p.lat, +p.lon);
    return { p, d, b, off: Math.abs(((b - trk + 540) % 360) - 180) };
  }).sort((x, y) => x.d - y.d);
  const pick = cand.find(x => x.off <= 70) || cand[0];
  if (!pick) return null;
  const cors = vfrCorridorsAt(pick.p), c0 = cors[0] || {};
  const unit = c0.unit || pick.p.unit || '', freq = c0.freq || pick.p.freq || '';
  return {
    kind: 'cor', ctr: 'P73', icao: 'P73', inMin: hit, unit, freq,
    cors: cors.map(c => ({ id: c.id, name: c.name, alt: c.alt })),
    point: { id: pick.p.id, ident: pick.p.ident || pick.p.id, name: pick.p.name, alt: c0.alt || '', approx: false,
             lat: +pick.p.lat, lon: +pick.p.lon, brg: pick.b, dist: pick.d, unit, freq },
  };
}
// 회랑 지점을 PLAN 끝에 붙인다(rev 면 거꾸로). PLAN 끝이 그 회랑의 첫 지점이면 겹치지 않게 건너뛴다
function vfrCorRoute(id, rev) {
  const c = VFR_CORRIDORS.find(x => x.id === id); if (!c) return;
  let pts = (c.via || []).map(vfrPoint).filter(p => p && _vfrOk(p));
  if (+rev) pts = pts.reverse();
  let n = 0;
  pts.forEach(p => {
    const last = S.wps[S.wps.length - 1];
    if (last && last.ident === (p.ident || p.id)) return;
    pushWP({ ident: p.ident || p.id, lat: +p.lat, lon: +p.lon }); n++;
  });
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
  uiToast(`${c.name} ${n}개 지점을 PLAN 에 붙였습니다 — ${c.alt}${c.unit ? ` · ${c.unit} ${c.freq || ''}` : ''}`, 'ok', 8000);
}

function vfrGuideText(g) {
  if (!g) return '';
  if (g.kind === 'cor') {
    const p = g.point, cn = g.cors.map(c => c.name).join(' · ');
    return `🧭 P73 금지구역 ${g.inMin}분 앞 — 회랑 진입점 ${p.ident}${p.name && p.name !== p.ident ? ` ${p.name}` : ''} ${brg3(toMag(p.brg))}° ${uDist(p.dist)}` +
      `${cn ? ` · ${cn}` : ''}${p.alt ? ` (${p.alt})` : ''}${g.freq ? ` · 호출 ${g.unit} ${g.freq}` : ''} · 사전 승인 확인`;
  }
  const ctr = String(g.ctr).replace(/\s*\d+\s*NM$/, '').replace(/\s+\(/, '(');
  const pt = g.point
    ? `다음 보고지점 ${g.point.approx ? '≈' : ''}${g.point.ident}${g.point.name && g.point.name !== g.point.ident ? ` ${g.point.name}` : ''} ${brg3(toMag(g.point.brg))}° ${uDist(g.point.dist)}${g.point.alt ? ` (${g.point.alt})` : ''}`
    : '보고지점 자료 없음 — 차트 확인';
  return `🧭 ${ctr} 관제권 ${g.inMin}분 앞 — ${pt}${g.freq ? ` · 호출 ${g.unit} ${g.freq}` : ''}`;
}
let vfrGuide = null, _vfrSaid = '';
let vfrGuideOn = appStore.flag('vfrGuideOn', true);
function vfrGuideTick() {
  // 관제권 · P73 둘 다면 먼저 닿는 쪽(같으면 P73 — 금지구역)
  let a = null, c = null;
  if (vfrGuideOn && flyLive()) { const gs = _flGsKt(); a = vfrGuideCalc(S.lat, S.lon, S.hdg, gs); c = vfrCorGuideCalc(S.lat, S.lon, S.hdg, gs); }
  vfrGuide = a && c ? (c.inMin <= a.inMin ? c : a) : (a || c);
  if (!vfrGuide) { _vfrSaid = ''; return; }
  const key = vfrGuide.icao || vfrGuide.ctr;
  if (_vfrSaid !== key) {
    _vfrSaid = key;
    uiToast(vfrGuideText(vfrGuide) + ' (상태줄을 누르면 주파수 메모에)', 'info', 8000);
  }
}
function vfrGuideTap() {
  const g = vfrGuide; if (!g) return;
  if (g.freq && typeof comMemoAdd === 'function') comMemoAdd(g.freq, g.kind === 'cor' ? `P73 회랑 ${g.unit}` : `${g.ctr} ${g.unit}`);
  uiToast(vfrGuideText(g), 'info', 8000);
}
function vfrGuideToggle() { vfrGuideOn = !vfrGuideOn; appStore.setFlag('vfrGuideOn', vfrGuideOn); if (!vfrGuideOn) vfrGuide = null; }
appOn('status:chips', () => vfrGuide && vfrGuide.point
  ? _stChip('warn', `🧭 ${vfrGuide.point.approx ? '≈' : ''}${escHtml(vfrGuide.point.ident)} ${brg3(toMag(vfrGuide.point.brg))}° ${uDist(vfrGuide.point.dist)}${vfrGuide.freq ? ` · ${vfrGuide.freq}` : ''}`,
      vfrGuide.kind === 'cor' ? 'P73 금지구역 앞 — VFR 회랑 진입점 · 누르면 주파수 메모에' : `${escHtml(vfrGuide.ctr)} 관제권 진입 전 — 누르면 주파수 메모에`, 'vfrGuideTap') : '');
appEvery('vfrGuide', 3000, vfrGuideTick, { flying: true, pos: true });

try { _vfrDraw(); } catch (e) { _swallow(e); }
// ──────────────────────────────────────────────────────────────────
//  브리핑 — 출발 · 도착 비행장의 보고지점 · 관제탑 · ATIS · 관제권, 경로가 지나는 VFR 회랑
// ──────────────────────────────────────────────────────────────────
const VFR_BRIEF_COR_NM = 3;
function vfrBriefData() {
  if (!S.wps || S.wps.length < 2) return null;
  const ends = [];
  [['출발', S.wps[0]], ['도착', S.wps[S.wps.length - 1]]].forEach(([role, w]) => {
    let icao = null; try { icao = _fpWxPick(w); } catch (e) { _swallow(e); }
    if (!icao) return;
    const had = ends.find(x => x.icao === icao);
    if (had) { had.role += ' · ' + role; return; }
    const info = (typeof AIRFIELD_INFO !== 'undefined' ? AIRFIELD_INFO : []).find(a => 'RK' + a.code === icao) || null;
    const ctr = AIRSPACE_DB.find(a => a.grp === '관제권' && String(a.name).includes(`(${icao})`));
    const nt = VFR_APT_NOTE.find(n => n.apt === icao);
    ends.push({ role, icao, name: _vfrAptName(icao), twr: info && info.twr || '', atis: info && info.atis || '', ctr: ctr ? ctr.alt || '' : '',
                pts: VFR_POINTS.filter(p => p.apt === icao).map(p => ({ ident: p.ident || p.id, approx: !!p.approx, alt: vfrAltFor(p) })), note: nt ? nt.note : '' });
  });
  let cor = [];
  try {
    const rp = routeSamples(1);
    cor = VFR_CORRIDORS.filter(c => vfrCorridorPts(c).some(q => rp.some(p => distance(p.lat, p.lon, q[0], q[1]) <= VFR_BRIEF_COR_NM)))
      .map(c => ({ name: c.name, alt: c.alt || '', unit: c.unit || '', freq: c.freq || '' }));
  } catch (e) { _swallow(e); }
  return { ends, cor };
}
function _vfrBriefPts(e) {
  if (!e.pts.length) return e.note ? `보고지점 — ${e.note}` : '보고지점 없음(AD 2)';
  return '보고지점 ' + e.pts.map(p => `${p.approx ? '≈' : ''}${p.ident}${p.alt ? `(${p.alt})` : ''}`).join(' · ');
}
appOn('brief:data', B => { try { B.vfr = vfrBriefData(); } catch (e) { _swallow(e); } });
appOn('brief:secs', (B, sec, li) => {
  const V = B.vfr; if (!V || (!V.ends.length && !V.cor.length)) return '';
  return sec('vfr', '출발 · 도착 VFR', V.ends.map(e =>
      li(`<b>${escHtml(e.role)} ${escHtml(e.name)} ${e.icao}</b>${e.twr ? ` · TWR ${escHtml(e.twr)}` : ''}${e.atis ? ` · ATIS ${escHtml(e.atis)}` : ''}${e.ctr ? ` · 관제권 ${escHtml(e.ctr)}` : ''}`) +
      li(escHtml(_vfrBriefPts(e)), e.pts.length ? '' : 'dim')).join('') +
    V.cor.map(c => li(`VFR 회랑 곁 — ${escHtml(c.name)} · ${escHtml(c.alt)}${c.unit ? ` · ${escHtml(c.unit)} ${escHtml(c.freq)}` : ''}`, 'warn')).join('') +
    li('AIP AD 2 · ENR 1.2 — ≈ 는 방사선 · 거리로 셈한 근사 위치', 'dim'));
});
appOn('brief:text', B => {
  const V = B.vfr; if (!V) return '';
  const L = V.ends.map(e => `${e.role} ${e.icao}${e.twr ? ` TWR ${e.twr}` : ''}${e.atis ? ` · ATIS ${e.atis}` : ''}${e.ctr ? ` · 관제권 ${e.ctr}` : ''} — ${_vfrBriefPts(e)}`);
  V.cor.forEach(c => L.push(`VFR 회랑 곁: ${c.name} · ${c.alt}${c.unit ? ` · ${c.unit} ${c.freq}` : ''}`));
  return L.length ? '\n' + L.join('\n') : '';
});

appRegister({ vfrToggle, vfrSetAll, vfrGrpToggle, vfrGuideTap, vfrGuideToggle, vfrNearToggle, vfrCorRoute });
