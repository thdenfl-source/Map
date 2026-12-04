// ══════════════════════════════════════════════════════════════════
//  20-offline — 받아 둔 지도 관리 · 차트 ★ 즐겨찾기와 기기 보관 · 3D 경로 미리 날기
// ══════════════════════════════════════════════════════════════════
const _ofEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const _ofGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const _ofSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { _swallow(e); } };
const _ofMB = b => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : (b / 1048576).toFixed(b >= 104857600 ? 0 : 1) + ' MB';

// ══════════════════════════════════════════════════════════════════
//  18. 받아 둔 지도
// ══════════════════════════════════════════════════════════════════
// 서비스 워커가 지도 타일을 세 캐시(일반 · 위성 · 지형)에 둔다. 몇 장인지 · 얼마쯤인지 ·
// 지우기, '경로 지도 받기'로 받은 지역 목록(지도에 네모로), 지금 계획 경로에서 빠진 타일.
const OF_CACHES = [
  { name: 'navaid-tiles', label: '일반 지도', kb: 18 },
  { name: 'navaid-sat-tiles', label: '위성 지도', kb: 28 },
  { name: 'navaid-dem-tiles', label: '지형(고도) 자료', kb: 60 },
];
const OF_AREAS_KEY = 'mapAreas', OF_AREAS_MAX = 40;
function mapAreas() { const a = _ofGet(OF_AREAS_KEY, []); return Array.isArray(a) ? a : []; }
function _bboxOf(pts) {
  const la = pts.map(p => p.lat), lo = pts.map(p => p.lon), m = RT_CORRIDOR_NM / 60;
  return [Math.min(...la) - m, Math.min(...lo) - m / Math.cos(la[0] * D2R), Math.max(...la) + m, Math.max(...lo) + m / Math.cos(la[0] * D2R)];
}
// '경로 지도 받기'가 끝나면 지역을 적는다
(function () {
  if (typeof routePrefetch !== 'function') return;
  const base = routePrefetch;
  routePrefetch = async function () {
    const pts = (S.wps || []).map(w => ({ lat: w.lat, lon: w.lon })), name = S.wps.length ? `${S.wps[0].ident} → ${S.wps[S.wps.length - 1].ident}` : '';
    const sat = !!document.getElementById('layer-btn')?.classList.contains('sat');
    const job = await base.apply(this, arguments);
    if (job && job.done > 0 && pts.length) {
      const a = mapAreas().filter(x => !(x.name === name && x.sat === sat));
      a.unshift({ id: Date.now(), name, sat, tpl: tileProv(sat ? 'sat' : 'map').url, at: Date.now(), n: job.done, pts: pts.map(p => [+p.lat.toFixed(4), +p.lon.toFixed(4)]), bbox: _bboxOf(pts).map(v => +v.toFixed(4)) });
      _ofSet(OF_AREAS_KEY, a.slice(0, OF_AREAS_MAX));
      if (window.currentMode === 'MAPS') switchMode('MAPS');
    }
    return job;
  };
})();
async function mapCacheStats() {
  const out = [];
  for (const c of OF_CACHES) {
    let n = 0;
    try { if (window.caches && (await caches.has(c.name))) n = (await (await caches.open(c.name)).keys()).length; } catch (e) { _swallow(e); }
    out.push(Object.assign({ n, bytes: n * c.kb * 1024 }, c));
  }
  let est = null, persisted = null;
  try { if (navigator.storage && navigator.storage.estimate) est = await navigator.storage.estimate(); } catch (e) { _swallow(e); }
  try { if (navigator.storage && navigator.storage.persisted) persisted = await navigator.storage.persisted(); } catch (e) { _swallow(e); }
  return { caches: out, est, persisted };
}
// 지금 비행계획 경로에서 빠진 타일 수 — 지금 지도 종류(일반/위성) 기준
async function routeMissingTiles() {
  if (!S.wps || S.wps.length < 1 || !window.caches) return null;
  const sat = !!document.getElementById('layer-btn')?.classList.contains('sat');
  const tiles = routeTiles(S.wps, RT_Z_MIN, RT_Z_MAX, RT_CORRIDOR_NM);
  if (tiles.length > RT_MAX_TILES) return { total: tiles.length, miss: null, sat, tooMany: true };
  let c = null; try { c = await caches.open(sat ? 'navaid-sat-tiles' : 'navaid-tiles'); } catch (e) { return null; }
  let miss = 0;
  for (const t of tiles) { try { if (!(await c.match(_rtUrl(t, sat)))) miss++; } catch (e) { miss++; } }
  return { total: tiles.length, miss, sat };
}
async function mapCacheClear(name) {
  const c = OF_CACHES.find(x => x.name === name);
  if (!c || !(await uiConfirm(`${c.label} 타일을 모두 지울까요?\n인터넷이 없을 때 그 지도가 안 보이게 됩니다.`, { okText: '지우기', danger: true }))) return;
  try { await caches.delete(name); } catch (e) { _swallow(e); }
  if (name !== 'navaid-dem-tiles') _ofSet(OF_AREAS_KEY, mapAreas().filter(a => a.sat !== (name === 'navaid-sat-tiles')));
  uiToast(`${c.label} 타일을 지웠습니다`);
  switchMode('MAPS');
}
// 한 지역만 지우기 — 그 경로로 받은 타일 주소를 다시 계산해 지운다(겹친 다른 지역의 타일도 함께 빠질 수 있다)
async function mapAreaDelete(id) {
  const a = mapAreas(), x = a.find(r => r.id === +id);
  if (!x) return;
  if (!(await uiConfirm(`'${x.name}' 지역 지도(${x.n}장)를 지울까요?\n겹치는 다른 지역의 타일도 함께 지워질 수 있습니다.`, { okText: '지우기', danger: true }))) return;
  try {
    const c = await caches.open(x.sat ? 'navaid-sat-tiles' : 'navaid-tiles');
    const tiles = routeTiles(x.pts.map(p => ({ lat: p[0], lon: p[1] })), RT_Z_MIN, RT_Z_MAX, RT_CORRIDOR_NM);
    await Promise.all(tiles.map(t => c.delete(_rtUrl(t, x.sat, x.tpl)).catch(() => false)));
  } catch (e) { _swallow(e); }
  _ofSet(OF_AREAS_KEY, a.filter(r => r.id !== x.id));
  uiToast(`'${x.name}' 지역 지도를 지웠습니다`);
  switchMode('MAPS');
}
let _ofAreaLayer = null;
function mapAreasShow() {
  try { navGo('map'); } catch (e) { _swallow(e); }
  if (_ofAreaLayer) { try { leafMap.removeLayer(_ofAreaLayer); } catch (e) { _swallow(e); } _ofAreaLayer = null; return; }
  const a = mapAreas();
  if (!a.length) { uiToast('받아 둔 지역이 없습니다'); return; }
  _ofAreaLayer = L.layerGroup();
  a.forEach(x => L.rectangle([[x.bbox[0], x.bbox[1]], [x.bbox[2], x.bbox[3]]], { color: x.sat ? '#ffcc44' : '#00e5ff', weight: 1.5, dashArray: '4 3', fillOpacity: 0.05 })
    .bindTooltip(`${_ofEsc(x.name)} · ${x.sat ? '위성' : '일반'} ${x.n}장`).addTo(_ofAreaLayer));
  _ofAreaLayer.addTo(leafMap);
  try { leafMap.fitBounds(_ofAreaLayer.getLayers().reduce((b, l) => b ? b.extend(l.getBounds()) : l.getBounds(), null), { padding: [20, 20] }); } catch (e) { _swallow(e); }
  uiToast(`받아 둔 지역 ${a.length}곳 — 한 번 더 누르면 감춥니다`);
}
async function storagePersistAsk() {
  let ok = false;
  try { ok = navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; } catch (e) { _swallow(e); }
  uiToast(ok ? '저장 공간을 지키도록 했습니다 — 브라우저가 공간이 모자라도 지우지 않습니다' : '브라우저가 허락하지 않았습니다 — 홈 화면에 설치하면 허락되는 경우가 많습니다', ok ? '' : 'warn', 6000);
  if (window.currentMode === 'MAPS') switchMode('MAPS');
  return ok;
}
function renderMapsScreen(container, footer, title) {
  title.innerText = '받아 둔 지도';
  container.innerHTML = `<div id="of-body" class="of-dim">살펴보는 중…</div>`;
  footer.innerHTML = cduFooter("switchMode('XTRA')");
  const d = ms => { const x = new Date(ms); return `${x.getMonth() + 1}/${x.getDate()}`; };
  mapCacheStats().then(async st => {
    const el = document.getElementById('of-body');
    if (!el) return;
    const tot = st.caches.reduce((s, c) => s + c.bytes, 0);
    const areas = mapAreas();
    el.className = '';
    el.innerHTML =
      `<div class="of-sum"><div><b>${_ofMB(tot)}</b><span>지도 타일(어림)</span></div>` +
        `<div><b>${st.est && st.est.usage != null ? _ofMB(st.est.usage) : '—'}</b><span>앱 전체 사용</span></div>` +
        `<div><b>${st.est && st.est.quota ? _ofMB(Math.max(0, st.est.quota - (st.est.usage || 0))) : '—'}</b><span>남은 공간</span></div></div>` +
      `<div class="of-persist ${st.persisted ? 'ok' : ''}">${st.persisted ? '저장 공간 지킴 켜짐 — 브라우저가 지우지 않습니다' : `브라우저가 공간이 모자라면 지울 수 있습니다 <span class="ui-btn sm" ${act('storagePersistAsk')}>지키기</span>`}</div>` +
      st.caches.map(c => `<div class="of-row"><span class="of-n"><b>${c.label}</b><small>${c.n.toLocaleString()}장 · 약 ${_ofMB(c.bytes)}</small></span>` +
        (c.n ? `<span class="ui-btn sm danger" ${act('mapCacheClear', c.name)}>지우기</span>` : '') + `</div>`).join('') +
      `<div class="of-h">받은 지역 ${areas.length}곳 ${areas.length ? `<span class="ui-btn sm" ${act('mapAreasShow')}>지도에 보기</span>` : ''}</div>` +
      (areas.length ? areas.map(x => `<div class="of-row"><span class="of-n"><b>${_ofEsc(x.name)}</b><small>${x.sat ? '위성' : '일반'} · ${x.n}장 · ${d(x.at)}</small></span>` +
        `<span class="ui-btn sm" ${act('mapAreaDelete', x.id)}>지우기</span></div>`).join('')
        : `<div class="of-dim">PLAN → '경로 지도 받기'로 받으면 여기에 남습니다.</div>`) +
      `<div class="of-h">지금 비행계획 경로</div><div id="of-miss" class="of-dim">${S.wps && S.wps.length ? '빠진 타일 세는 중…' : '비행계획이 없습니다'}</div>`;
    if (!S.wps || !S.wps.length) return;
    const m = await routeMissingTiles();
    const mel = document.getElementById('of-miss');
    if (!mel || !m) return;
    mel.className = m.miss ? 'of-warn' : 'of-ok';
    const off = tileOffline(m.sat);
    mel.innerHTML = !off.ok ? `${m.sat ? '위성' : '일반'} 지도 공급처(${escHtml(off.name)})는 미리 받기를 허락하지 않습니다 <span class="ui-btn sm" ${act('tileSrcOpen')}>공급처</span>`
      : m.tooMany ? `경로가 길어 타일이 ${m.total}장입니다 — 경로를 나눠 받으세요`
      : m.miss ? `${m.sat ? '위성' : '일반'} 지도 ${m.total}장 가운데 <b>${m.miss}장이 빠졌습니다</b> <span class="ui-btn sm primary" ${act('routePrefetch')}>받기</span>`
      : `${m.sat ? '위성' : '일반'} 지도 ${m.total}장 모두 받아 두었습니다 — 인터넷 없이도 보입니다`;
  }).catch(_swallow);
}
CDU_SCREENS.MAPS = renderMapsScreen;

// ══════════════════════════════════════════════════════════════════
//  19. 차트 ★ 즐겨찾기 · 기기 보관
// ══════════════════════════════════════════════════════════════════
// 차트는 AIRAC 묶음을 가져오면 기기(IndexedDB)에 들어가 인터넷 없이 열린다. 자주 보는 차트에
// ★ 를 달면 목록 맨 위에 모이고, 기기에 들어 있는지(오프라인 가능) 한눈에 보인다.
// 없는 것은 PDF 파일 하나만 넣거나, 브라우저가 허락하면 eAIP 에서 바로 받아 둔다.
// 저장 공간 지키기(persist)도 여기서 청한다.
const CH_FAV_KEY = 'chartFavs';
function chartFavs() { const a = _ofGet(CH_FAV_KEY, []); return Array.isArray(a) ? a : []; }
function chartFavToggle(icao, num) {
  const k = `${icao}|${num}`, a = chartFavs(), i = a.indexOf(k);
  if (i >= 0) a.splice(i, 1); else a.unshift(k);
  _ofSet(CH_FAV_KEY, a.slice(0, 60));
  uiToast(i >= 0 ? `★ 뺌 — ${icao} (${num})` : `★ 즐겨찾기 — ${icao} (${num})`);
  if (window.currentMode === 'CHARTS') switchMode('CHARTS');
}
function _chartFind(k) {
  const [icao, num] = k.split('|');
  try { return loadSavedCharts().find(c => c.icao === icao && c.chartNum === num) || { icao, chartNum: num, chartName: '', url: '' }; } catch (e) { return { icao, chartNum: num, chartName: '', url: '' }; }
}
// PDF 파일 하나를 그 차트 자리에 넣는다
function chartPdfPut(icao, num) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'application/pdf,.pdf'; inp.style.display = 'none';
  document.body.appendChild(inp);
  inp.onchange = async () => {
    const f = inp.files[0]; inp.remove();
    if (!f) return;
    try { await idbPut(`${icao}|${num}`, f); localPdfKeys.add(`${icao}|${num}`); uiToast(`${icao} (${num}) 를 기기에 넣었습니다 — 인터넷 없이 열립니다`); }
    catch (e) { uiAlert('기기에 넣지 못했습니다 — 저장 공간을 확인해 주세요.'); }
    if (window.currentMode === 'CHARTS') switchMode('CHARTS');
  };
  inp.click();
}
// eAIP 에서 곧장 받아 두기 — 그쪽이 막으면(CORS) PDF 넣기로 안내한다
async function chartFetchStore(icao, num) {
  const c = _chartFind(`${icao}|${num}`);
  if (!c.url) { chartPdfPut(icao, num); return false; }
  try {
    const r = await fetch(c.url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const b = await r.blob();
    if (b.size < 1000 || !/pdf/i.test(b.type || 'application/pdf')) throw new Error('not pdf');
    await idbPut(`${icao}|${num}`, b); localPdfKeys.add(`${icao}|${num}`);
    uiToast(`${icao} (${num}) 를 받아 기기에 두었습니다`);
    if (window.currentMode === 'CHARTS') switchMode('CHARTS');
    return true;
  } catch (e) {
    const go = await uiConfirm(`eAIP 가 앱에서 바로 받는 것을 막습니다.\n\n1) [eAIP 열기]로 PDF 를 내려받은 뒤\n2) ★ 목록의 [PDF 넣기]로 그 파일을 고르면 기기에 들어갑니다.`, { okText: 'eAIP 열기', cancelText: '닫기' });
    if (go) uiOpenExternal(c.url);
    return false;
  }
}
async function chartFavsAllCheck() {
  let keys = []; try { keys = await idbGetAllKeys(); } catch (e) { _swallow(e); }
  const have = new Set(keys), favs = chartFavs();
  return { total: favs.length, local: favs.filter(k => have.has(k)).length, missing: favs.filter(k => !have.has(k)) };
}
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'CHARTS') return;
  const scroll = container.querySelector('#charts-scroll');
  // 목록 줄마다 ★
  const favs = chartFavs();
  container.querySelectorAll('#charts-scroll [onclick^="openChart("]').forEach(row => {
    const m = row.getAttribute('onclick').match(/^openChart\('([^']*)','([^']*)'/);
    if (!m || row.querySelector('.ch-star')) return;
    const on = favs.includes(`${m[1]}|${m[2]}`);
    const s = document.createElement('div');
    s.className = 'ch-star' + (on ? ' on' : '');
    s.setAttribute('role', 'button');
    s.setAttribute('aria-label', on ? '즐겨찾기 빼기' : '즐겨찾기');
    s.textContent = on ? '★' : '☆';
    // 줄 전체가 차트를 여는 onclick 이라, 별은 거기까지 올라가지 않게 직접 처리한다
    s.addEventListener('click', e => { e.stopPropagation(); chartFavToggle(m[1], m[2]); });
    row.insertBefore(s, row.firstChild);
  });
  if (!scroll || !favs.length) return;
  const box = document.createElement('div');
  box.className = 'ch-fav';
  const rows = favs.map(k => {
    const c = _chartFind(k), local = localPdfKeys.has(k), [icao, num] = k.split('|');
    const safe = String(c.url || '').replace(/'/g, '%27');
    return `<div class="ch-fav-r"><span class="ch-star on" ${act('chartFavToggle', icao, num)} aria-label="즐겨찾기 빼기">★</span>` +
      `<span class="ch-fav-n" ${local ? `onclick="openChart('${_ofEsc(icao)}','${_ofEsc(num)}','${_ofEsc(safe)}')"` : ''}><b>${_ofEsc(icao)} (${_ofEsc(num)})</b> ${_ofEsc(c.chartName || '')}` +
      `<small class="${local ? 'ok' : 'no'}">${local ? '기기에 있음 · 인터넷 없이 열림' : '기기에 없음 — 인터넷이 있어야 열림'}</small></span>` +
      (local ? '' : `<span class="ui-btn sm" ${act('chartFetchStore', icao, num)}>받기</span><span class="ui-btn sm" ${act('chartPdfPut', icao, num)}>PDF 넣기</span>`) + `</div>`;
  }).join('');
  const nLocal = favs.filter(k => localPdfKeys.has(k)).length;
  box.innerHTML = `<div class="ch-fav-h">★ 즐겨찾는 차트 <small>${nLocal}/${favs.length} 기기에 있음</small>` +
    `<span class="ui-btn sm" ${act('storagePersistAsk')} title="브라우저가 저장한 차트를 지우지 않게">저장 지키기</span></div>` + rows;
  scroll.insertBefore(box, scroll.firstChild);
});

// ══════════════════════════════════════════════════════════════════
//  20. 3D 경로 미리 날기
// ══════════════════════════════════════════════════════════════════
// 3D 지도(MapLibre · 지형)에서 계획 경로를 그리고, 카메라가 경로를 따라 날아간다.
// 지나는 곳의 지형 높이와 MSA 를 아래 띠에 보여 준다. 출발 전 브리핑용.
const FLY3D = { on: false, raf: 0, t: 0, last: 0, speed: 1, paused: false, total: 0, durS: 60, legs: [], hadFollow: false, was3d: false };
// 경로를 거리로 편 것 — 다리마다 [시작 NM, 길이, 진방위]
function fly3dLegs(wps) {
  const legs = []; let at = 0;
  for (let i = 1; i < wps.length; i++) {
    const a = wps[i - 1], b = wps[i], d = distance(a.lat, a.lon, b.lat, b.lon);
    legs.push({ i, a, b, at, d, crs: bearing(a.lat, a.lon, b.lat, b.lon) }); at += d;
  }
  return { legs, total: at };
}
// s NM 지점의 위치 · 카메라 방위(다리 끝 1NM 에서 다음 다리 쪽으로 부드럽게 돈다)
function fly3dPos(L, s) {
  const x = Math.max(0, Math.min(L.total, s));
  let k = L.legs.findIndex(l => x <= l.at + l.d);
  if (k < 0) k = L.legs.length - 1;
  const g = L.legs[k], u = g.d ? (x - g.at) / g.d : 0;
  const p = destPoint(g.a.lat, g.a.lon, g.crs, g.d * u);
  let brg = g.crs;
  const left = g.at + g.d - x, nx = L.legs[k + 1];
  if (nx && left < 1) { let dd = ((nx.crs - g.crs + 540) % 360) - 180; brg = normA(g.crs + dd * (1 - left) / 2); }
  const pv = L.legs[k - 1], into = x - g.at;
  if (pv && into < 1) { let dd = ((g.crs - pv.crs + 540) % 360) - 180; brg = normA(pv.crs + dd * (0.5 + into / 2)); }
  return { lat: p[0], lon: p[1], brg, leg: g, nm: x };
}
function _fly3dRouteLayer() {
  const m = _ml3d;
  if (!m || !m.isStyleLoaded || !m.isStyleLoaded()) return;
  const coords = S.wps.map(w => [w.lon, w.lat]);
  const line = { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } };
  const pts = { type: 'FeatureCollection', features: S.wps.map(w => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [w.lon, w.lat] } })) };
  try {
    if (m.getSource('fly3d-route')) { m.getSource('fly3d-route').setData(line); m.getSource('fly3d-pts').setData(pts); return; }
    m.addSource('fly3d-route', { type: 'geojson', data: line });
    m.addSource('fly3d-pts', { type: 'geojson', data: pts });
    m.addLayer({ id: 'fly3d-route', type: 'line', source: 'fly3d-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ff40ff', 'line-width': 4, 'line-opacity': 0.9 } });
    m.addLayer({ id: 'fly3d-pts', type: 'circle', source: 'fly3d-pts', paint: { 'circle-radius': 6, 'circle-color': '#ffffff', 'circle-stroke-color': '#ff40ff', 'circle-stroke-width': 3 } });
  } catch (e) { _swallow(e); }
}
function _fly3dBar() {
  let b = document.getElementById('fly3d-bar');
  const wrap = document.getElementById('map-wrap');
  if (!FLY3D.on) { if (b) b.remove(); return null; }
  if (!b && wrap) {
    b = document.createElement('div'); b.id = 'fly3d-bar';
    b.innerHTML = `<div class="f3-i" id="f3-info"></div><div class="f3-b">` +
      `<button data-act="fly3dPause" id="f3-pp" aria-label="멈춤/계속">${icon('pause')}</button>` +
      `<button data-act="fly3dSpeed" id="f3-sp" aria-label="빠르기">×1</button>` +
      `<button data-act="fly3dStop" aria-label="끝내기">${icon('x')}</button></div>`;
    wrap.appendChild(b);
  }
  return b;
}
function _fly3dInfo(p) {
  const el = document.getElementById('f3-info');
  if (!el) return;
  let terr = null; try { const e = _tcElev(p.lat, p.lon); if (e != null) terr = Math.round(Math.max(0, e) * 3.28084); } catch (er) { _swallow(er); }
  let msa = null; try { const c = msaCell(p.lat, p.lon); msa = c && c.v != null ? c.v : null; } catch (er) { _swallow(er); }
  el.innerHTML = `<b>${_ofEsc(p.leg.a.ident)} → ${_ofEsc(p.leg.b.ident)}</b> · ${Math.round(toMag(p.leg.crs)).toString().padStart(3, '0')}° · ` +
    `${p.nm.toFixed(1)} / ${FLY3D.total.toFixed(1)}NM` + (terr != null ? ` · 지형 ${terr.toLocaleString()}ft` : '') + (msa ? ` · MSA ${msa.toLocaleString()}ft` : '');
}
function _fly3dFrame(ts) {
  if (!FLY3D.on) return;
  const dt = FLY3D.last ? Math.min(0.1, (ts - FLY3D.last) / 1000) : 0;
  FLY3D.last = ts;
  if (!FLY3D.paused) FLY3D.t += dt * FLY3D.speed;
  const s = FLY3D.total * Math.min(1, FLY3D.t / FLY3D.durS);
  const p = fly3dPos(FLY3D, s);
  try { if (_ml3d) _ml3d.jumpTo({ center: [p.lon, p.lat], bearing: p.brg, pitch: 70, zoom: 12.3 }); } catch (e) { _swallow(e); }
  if (!FLY3D._ui || ts - FLY3D._ui > 250) { FLY3D._ui = ts; _fly3dInfo(p); }
  if (FLY3D.t >= FLY3D.durS) { FLY3D.paused = true; const pp = document.getElementById('f3-pp'); if (pp) pp.innerHTML = icon('play'); }
  FLY3D.raf = requestAnimationFrame(_fly3dFrame);
}
async function fly3dStart() {
  if (!S.wps || S.wps.length < 2) { uiAlert('비행계획이 없습니다 — 출발 · 도착을 넣으면 3D 로 미리 날아 봅니다.'); return false; }
  if (typeof maplibregl === 'undefined') { uiAlert('3D 지도를 불러오지 못했습니다.'); return false; }
  if (FLY3D.on) fly3dStop();
  try { setSolo('map'); } catch (e) { _swallow(e); }
  try { navGo('map'); } catch (e) { _swallow(e); }
  try { mapMoreToggle(false); } catch (e) { _swallow(e); }
  FLY3D.was3d = !!_view3dOn;
  if (!_view3dOn) toggle3dMap();
  FLY3D.hadFollow = !!followMode;
  if (followMode) { try { toggleFollow(); } catch (e) { _swallow(e); } }
  const L0 = fly3dLegs(S.wps);
  Object.assign(FLY3D, L0, { on: true, t: 0, last: 0, speed: 1, paused: false, durS: Math.max(20, Math.min(120, L0.total * 1.2)) });
  _fly3dBar();
  // 지도 모양이 다 읽힐 때까지 기다린다(처음 켤 때)
  for (let k = 0; k < 50 && _ml3d && !(_ml3d.isStyleLoaded && _ml3d.isStyleLoaded()); k++) await new Promise(r => setTimeout(r, 100));
  _fly3dRouteLayer();
  cancelAnimationFrame(FLY3D.raf);
  FLY3D.raf = requestAnimationFrame(_fly3dFrame);
  uiToast(`3D 미리 날기 — ${FLY3D.total.toFixed(0)}NM 를 약 ${Math.round(FLY3D.durS)}초에`);
  return true;
}
function fly3dPause() {
  if (!FLY3D.on) return;
  if (FLY3D.paused && FLY3D.t >= FLY3D.durS) FLY3D.t = 0;
  FLY3D.paused = !FLY3D.paused;
  const pp = document.getElementById('f3-pp'); if (pp) pp.innerHTML = icon(FLY3D.paused ? 'play' : 'pause');
}
function fly3dSpeed() {
  const sp = [1, 2, 4, 0.5];
  FLY3D.speed = sp[(sp.indexOf(FLY3D.speed) + 1) % sp.length];
  const b = document.getElementById('f3-sp'); if (b) b.textContent = '×' + FLY3D.speed;
}
function fly3dStop() {
  if (!FLY3D.on) return;
  FLY3D.on = false;
  cancelAnimationFrame(FLY3D.raf);
  _fly3dBar();
  if (FLY3D.hadFollow && !followMode) { try { toggleFollow(); } catch (e) { _swallow(e); } }
  if (!FLY3D.was3d && _view3dOn) { try { toggle3dMap(); } catch (e) { _swallow(e); } }
}

(function ofCss() {
  const st = document.createElement('style');
  st.textContent = `
.of-sum { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; margin-bottom:6px; }
.of-sum div { border:1px solid #2a3a48; border-radius:6px; padding:5px; text-align:center; } .of-sum b { display:block; color:#fff; font-size:14px; } .of-sum span { color:#8a97a5; font-size:10px; }
.of-persist { color:#ffab40; font-size:11px; margin:0 2px 6px; display:flex; align-items:center; gap:6px; flex-wrap:wrap; } .of-persist.ok { color:#7fe0b0; }
.of-row { display:flex; align-items:center; gap:6px; padding:6px 2px; border-top:1px solid #1e2c3a; }
.of-n { flex:1; min-width:0; color:#cdd6df; font-size:12px; } .of-n small { display:block; color:#8a97a5; font-size:10px; }
.of-h { color:#8ac6ff; font-size:11px; font-weight:700; margin:10px 2px 2px; display:flex; align-items:center; gap:8px; }
.of-dim { color:#6b7a88; font-size:11px; padding:4px 2px; } .of-warn { color:#ffab40; font-size:12px; padding:4px 2px; } .of-ok { color:#7fe0b0; font-size:12px; padding:4px 2px; }
.ch-star { color:#6b7a88; font-size:16px; line-height:1; padding:2px 4px; cursor:pointer; flex-shrink:0; } .ch-star.on { color:#ffcc44; }
.ch-fav { border:1px solid #ffcc44; border-radius:4px; margin-bottom:6px; background:#141008; }
.ch-fav-h { display:flex; align-items:center; gap:6px; color:#ffcc44; font-size:11px; font-weight:700; padding:5px 6px; } .ch-fav-h small { flex:1; color:#8a7a50; font-weight:400; }
.ch-fav-r { display:flex; align-items:center; gap:5px; padding:6px; border-top:1px solid #2a2410; }
.ch-fav-n { flex:1; min-width:0; color:#fff; font-size:10px; cursor:pointer; } .ch-fav-n small { display:block; font-size:10px; } .ch-fav-n small.ok { color:#29b6f6; } .ch-fav-n small.no { color:#ffab40; }
#fly3d-bar { position:absolute; left:8px; right:8px; bottom:calc(env(safe-area-inset-bottom,0px) + 12px); z-index:1300; display:flex; align-items:center; gap:8px;
  background:rgba(8,14,20,.92); border:1px solid #ff40ff; border-radius:10px; padding:6px 8px; color:#fff; font:600 12px/1.3 -apple-system,Segoe UI,Roboto,sans-serif; }
#fly3d-bar .f3-i { flex:1; min-width:0; } #fly3d-bar .f3-i b { color:#ff9cff; }
#fly3d-bar .f3-b { display:flex; gap:5px; } #fly3d-bar button { min-width:40px; height:36px; background:#1c2630; color:#fff; border:1px solid #3a4653; border-radius:6px; font:700 12px sans-serif; display:inline-flex; align-items:center; justify-content:center; }
#fly3d-bar button svg { width:16px; height:16px; }`;
  document.head.appendChild(st);
})();

appRegister({ mapCacheClear, mapAreaDelete, mapAreasShow, storagePersistAsk, chartFavToggle, chartPdfPut, chartFetchStore,
  fly3dStart, fly3dPause, fly3dSpeed, fly3dStop, routePrefetch: (...a) => routePrefetch(...a) });
