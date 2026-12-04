// ══════════════════════════════════════════════════════════════════
//  30-mapkind — 지도 종류: 일반 · 위성 · 항공도 · 해도
// ══════════════════════════════════════════════════════════════════
// 지도 ⋯ 더보기의 지도 단추(또는 설정 → 표시 → 지도 종류)에서 고른다.
// 앱으로 배포해도 되는 자료만 쓴다(출처 표기 · 사용 조건은 docs/legal-review.md):
//   · 항공도 — 옅은 바탕(VWorld 회색 지도 · 키 없으면 일반 지도를 옅게)
//              + 국토교통부 공역(VWorld WMS: 비행금지 · 비행제한 · 위험구역 · 관제권 · 초경량비행장치공역)
//              VWorld 2D API 는 공공누리 제1유형(출처표시) — 출처를 밝히면 상업 이용 가능.
//              공항 · 항행시설 · 공역 경계는 앱 자체 층(레이어 ▾)이 그대로 위에 그린다.
//   · 해도   — 해저 지형 바탕(Esri World Ocean Base) + 항로표지 · 등부표(OpenSeaMap, CC BY-SA)
//              둘 다 보기만(미리 받기 안 함). 항해용 해도가 아니다 — 참고용.
//   · 직접 추가 — 약관을 확인한 사람이 키 · 주소를 넣는 겹침 층(예: openAIP 항공도 · 국립해양조사원 전자해도).
//              공식 주소 · 조건을 이 앱이 확인하지 못해 기본으로는 넣지 않았다.
const MAPKIND_KEY = 'mapKind';
const MAP_KINDS = {
  map: { name: '일반 지도', short: '지도', note: '도로 · 지명 — 지도 공급처 설정을 따릅니다' },
  sat: { name: '위성 지도', short: '위성', note: '위성 사진 — 지도 공급처 설정을 따릅니다' },
  aero: { name: '항공도', short: '항공', note: '옅은 바탕 + 국토교통부 공역(비행금지 · 제한 · 위험 · 관제권 · 초경량) — 공항 · 항행시설은 앱 층으로' },
  sea: { name: '해도', short: '해도', note: '해저 지형 바탕 + 항로표지 · 등부표 · 항로(OpenSeaMap) — 항해용 해도가 아닙니다' },
};
const _mkA = (href, txt) => `<a href="${href}" target="_blank" rel="noopener">${txt}</a>`;
// VWorld WMS 는 좌표계 이름으로 EPSG:900913 을 쓴다(값은 EPSG:3857 과 같다)
const _MK_CRS = L.extend({}, L.CRS.EPSG3857, { code: 'EPSG:900913' });
const MK_AERO_LAYERS = [
  ['lt_c_aisprhc', 'lt_c_aisresc', 'lt_c_aisdngc', 'lt_c_aisctrc'],   // 비행금지 · 비행제한 · 위험 · 관제권(한 번에 4개까지)
  ['lt_c_aisuac'],                                                     // 초경량비행장치공역
];
let mapKind = (() => { try { const k = localStorage.getItem(MAPKIND_KEY); return MAP_KINDS[k] ? k : 'sat'; } catch (e) { return 'sat'; } })();
const MK = { layers: [] };     // 지금 종류가 올린 층(바탕 외)

function _mkVwKey() {
  const c = typeof tileCfg === 'function' ? tileCfg() : {};
  return String(c.vwKey || '').trim() || (typeof vworldKey === 'function' ? vworldKey() : '');
}
function _mkCustom(kind) {
  const c = typeof tileCfg === 'function' ? tileCfg() : {};
  const cu = (c.custom && c.custom[kind]) || {};
  const url = String(cu.url || '').trim().replace('{s}', 'a');
  return /^https:\/\/[^\s{}]+\/.*\{z\}.*\{-?[xy]\}/.test(url) ? { url, attr: escHtml(String(cu.attr || '').trim()) || '출처를 적어 주세요' } : null;
}
// 종류마다 올릴 층 — [바탕, ...겹침]
function mapKindLayers(kind) {
  const key = _mkVwKey(), out = [];
  if (kind === 'aero') {
    out.push(key
      ? L.tileLayer(`https://api.vworld.kr/req/wmts/1.0.0/${encodeURIComponent(key)}/gray/{z}/{y}/{x}.png${typeof vworldTileQuery === 'function' ? vworldTileQuery() : ''}`, { minZoom: 6, maxNativeZoom: 18, maxZoom: 19, className: 'mk-base', attribution: `지도 © ${_mkA('https://www.vworld.kr', 'VWorld')}(국토교통부)` })
      : null);   // 키가 없으면 일반 지도를 옅게(아래)
    if (key) MK_AERO_LAYERS.forEach(ls => out.push(L.tileLayer.wms('https://api.vworld.kr/req/wms', {
      layers: ls.join(','), styles: ls.join(','), format: 'image/png', transparent: true, version: '1.3.0', crs: _MK_CRS,
      key, domain: typeof vworldDomain === 'function' ? vworldDomain() : (location.hostname || 'localhost'), exceptions: 'text/xml', opacity: 0.75, zIndex: 3, maxZoom: 19,
      attribution: `공역 © ${_mkA('https://www.vworld.kr', 'VWorld')}(국토교통부 · 공공누리 제1유형)` })));
  } else if (kind === 'sea') {
    out.push(L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}', {
      maxNativeZoom: 13, maxZoom: 19, className: 'mk-base',
      attribution: 'Tiles © Esri — Sources: GEBCO, NOAA, CHS, OSU, UNH, CSUMB, National Geographic, DeLorme, NAVTEQ, and Esri' }));
    out.push(L.tileLayer('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', {
      maxNativeZoom: 18, maxZoom: 19, zIndex: 3,
      attribution: `항로표지 © ${_mkA('https://www.openseamap.org', 'OpenSeaMap')} contributors (CC BY-SA)` }));
  }
  const cu = (kind === 'aero' || kind === 'sea') && _mkCustom(kind);
  if (cu) out.push(L.tileLayer(cu.url, { maxZoom: 19, zIndex: 4, opacity: 0.85, attribution: cu.attr }));
  return out;
}

function mapKindSet(kind, quiet) {
  if (!MAP_KINDS[kind] || typeof leafMap === 'undefined') return mapKind;
  MK.layers.forEach(l => { try { leafMap.removeLayer(l); } catch (e) { _swallow(e); } });
  MK.layers = [];
  try { osmLayer.getContainer() && osmLayer.getContainer().classList.remove('mk-dim'); } catch (e) { _swallow(e); }
  const useSat = kind === 'sat';
  const ls = kind === 'map' || kind === 'sat' ? [] : mapKindLayers(kind);
  const base = ls[0] || null;
  // 앱 바탕(일반/위성)은 일반 · 위성 · (키 없는) 항공도에서만
  const wantOsm = kind === 'map' || (kind === 'aero' && !base), wantSat = useSat;
  if (!wantOsm && leafMap.hasLayer(osmLayer)) leafMap.removeLayer(osmLayer);
  if (!wantSat && leafMap.hasLayer(satLayer)) leafMap.removeLayer(satLayer);
  if (wantOsm && !leafMap.hasLayer(osmLayer)) osmLayer.addTo(leafMap);
  if (wantSat && !leafMap.hasLayer(satLayer)) satLayer.addTo(leafMap);
  if (wantOsm) { try { osmLayer.bringToBack(); if (kind === 'aero') osmLayer.getContainer().classList.add('mk-dim'); } catch (e) { _swallow(e); } }
  ls.forEach((l, i) => { if (!l) return; l.addTo(leafMap); if (i === 0) l.bringToBack(); MK.layers.push(l); });
  currentLayer = useSat ? 'sat' : 'osm';
  mapKind = kind;
  try { localStorage.setItem(MAPKIND_KEY, kind); } catch (e) { _swallow(e); }
  _mkBtn();
  if (!quiet) {
    if (kind === 'aero' && !_mkVwKey()) uiToast('항공도 — VWorld 키가 없어 공역 층 없이 옅은 지도만 보입니다(설정 → 지도 공급처)', 'warn', 6000);
    else uiToast(`${MAP_KINDS[kind].name}${kind === 'sea' ? ' — 참고용(항해용 해도가 아닙니다)' : kind === 'aero' ? ' — 공역은 참고용(공식 항공정보로 확인)' : ''}`, '', 3000);
  }
  try { creditSync(); } catch (e) { _swallow(e); }
  return mapKind;
}
function _mkBtn() {
  const b = document.getElementById('layer-btn');
  if (!b) return;
  b.textContent = MAP_KINDS[mapKind].short;
  b.classList.toggle('sat', mapKind === 'sat');
  b.classList.toggle('mk-chart', mapKind === 'aero' || mapKind === 'sea');
  b.setAttribute('data-act', 'mapKindOpen');
  b.title = `지도 종류 — 지금 ${MAP_KINDS[mapKind].name}`;
}
// 예전 MAP ↔ SAT 단추(단축키 · 다른 화면에서 부르는 것) — 일반 ↔ 위성
toggleLayer = function () { return mapKindSet(mapKind === 'sat' ? 'map' : 'sat', true); };

function mapKindOpen() {
  const c = typeof tileCfg === 'function' ? tileCfg() : { custom: {} };
  const row = k => `<div class="mk-opt ${mapKind === k ? 'on' : ''}" ${act('mapKindPick', k)}><b>${MAP_KINDS[k].name}</b><small>${MAP_KINDS[k].note}</small></div>`;
  const cust = k => { const cu = (c.custom && c.custom[k]) || {};
    return `<input class="ui-input" id="mk-${k}-url" placeholder="https://…/{z}/{x}/{y}.png?key=…" value="${escHtml(cu.url || '')}" autocomplete="off" spellcheck="false">` +
      `<input class="ui-input" id="mk-${k}-attr" placeholder="출처 표기" value="${escHtml(cu.attr || '')}">`; };
  uiSheetOpen('mapkind', '지도 종류', `<div class="mk-wrap">${['map', 'sat', 'aero', 'sea'].map(row).join('')}
    <div class="mk-src">출처 — 항공도: 국토교통부 공역(VWorld, 공공누리 제1유형${_mkVwKey() ? '' : ' · <b>키 없음 — 설정 → 지도 공급처</b>'}) · 해도: Esri Ocean · OpenSeaMap(CC BY-SA).
      항공도 · 해도는 보기만 됩니다(미리 받기 안 함). 공식 항공정보 · 항해용 해도를 대신하지 않습니다.</div>
    <details class="mk-more"><summary>겹침 층 직접 추가(선택)</summary>
      <div class="mk-dim-note">사용 조건을 확인한 공급처의 타일 주소(XYZ)를 넣으면 그 종류 위에 겹칩니다 — 예: openAIP 항공도(키 필요 · CC BY-NC, 상용은 openAIP 와 계약), 국립해양조사원 전자해도(개방海 키). 주소는 https 이고 {z}/{x}/{y} 가 있어야 합니다.</div>
      <div class="mk-h">항공도 위에</div>${cust('aero')}
      <div class="mk-h">해도 위에</div>${cust('sea')}
      <div class="ui-btns"><div class="ui-btn block" ${act('mapKindCustomSave')}>겹침 층 저장</div></div>
    </details></div>`);
}
function mapKindPick(k) { mapKindSet(k); uiSheetClose('mapkind'); }
function mapKindCustomSave() {
  if (typeof tileCfg !== 'function') return;
  const c = tileCfg(), v = id => ((document.getElementById(id) || {}).value || '').trim();
  ['aero', 'sea'].forEach(k => { c.custom[k] = { url: v(`mk-${k}-url`), attr: v(`mk-${k}-attr`) }; });
  tileCfgSave(c);
  const bad = ['aero', 'sea'].filter(k => c.custom[k].url && !_mkCustom(k));
  if (bad.length) uiToast('주소가 올바르지 않습니다 — https · {z}/{x}/{y} 가 있어야 합니다', 'warn', 5000);
  else uiToast('겹침 층을 저장했습니다');
  if (mapKind === 'aero' || mapKind === 'sea') mapKindSet(mapKind, true);
  uiSheetClose('mapkind');
}

_SETTINGS_EXTRA.push({ grp: 'display', fn: (TOG, ACT) => ACT(act('mapKindOpen'), '지도 종류', `지금 ${MAP_KINDS[mapKind].name} — 일반 · 위성 · 항공도(국토교통부 공역) · 해도(항로표지)`) });
appRegister({ mapKindOpen, mapKindPick, mapKindCustomSave, toggleLayer: (...a) => toggleLayer(...a) });

(function mapKindInit() {
  _mkBtn();
  if (mapKind !== 'sat') mapKindSet(mapKind, true);    // 앱은 위성으로 켜진다 — 고른 종류가 다르면 바꾼다
})();

(function mkCss() {
  const st = document.createElement('style');
  st.textContent = `
#map .mk-dim { filter: grayscale(.85) brightness(1.08) contrast(.85); opacity:.8; }
#layer-btn.mk-chart { background: rgba(40,0,60,0.92); border-color: #c77dff; color: #e3b8ff; }
.mk-wrap { display:flex; flex-direction:column; gap:8px; padding-bottom:8px; }
.mk-opt { padding:10px 12px; border-radius:12px; background:rgba(255,255,255,.04); border:1px solid transparent; cursor:pointer; }
.mk-opt.on { border-color:#3fd6f2; background:rgba(63,214,242,.08); } .mk-opt b { display:block; color:#e6eef5; font-size:14px; } .mk-opt small { color:#8fa2b3; font-size:11.5px; line-height:1.4; }
.mk-src, .mk-dim-note { color:#8fa2b3; font-size:11.5px; line-height:1.5; } .mk-src b { color:#ffcc44; }
.mk-more summary { cursor:pointer; color:#c9d6e2; font-size:12.5px; padding:4px 0; } .mk-more .ui-input { margin:4px 0; }
.mk-h { color:#e6eef5; font-size:12.5px; font-weight:700; margin-top:6px; }`;
  document.head.appendChild(st);
})();
