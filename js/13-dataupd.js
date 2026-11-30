// ══════════════════════════════════════════════════════════════════
//  13-dataupd — 항공 자료를 앱 업데이트 없이 고치기
// ══════════════════════════════════════════════════════════════════
// 주파수 · 활주로 · NDB 같은 자료는 js/data/*.js 에 코드처럼 들어 있어, 하나를 고치려면
// 앱을 새로 배포하고(캐시 버전 올리고) 사용자가 새로 받아야 했다. 이제 data/updates.json
// 한 파일만 고쳐 올리면 된다 — 앱이 켜질 때(온라인이면 12시간마다, 또는 '자료 새로 받기')
// 받아 기기에 두고(오프라인에서도 적용), 내장 자료 위에 덧씌운다.
//
// data/updates.json 형식
//   { "format": 1, "published": "2026-12-01", "note": "…",
//     "asOf":    { "airfield-info": "2026-12" },                         ← 자료 유효기간 화면의 기준일
//     "patches": { "AIRFIELD_INFO": [ { "match": { "code": "SS" }, "set": { "twr": "118.1, 118.05" } } ] },
//     "add":     { "NAVAID_NDB": [ { "id": "XX", "name": "…", "freq": "…", "lat": 37.1, "lon": 127.1 } ] },
//     "remove":  { "NAVAID_NDB": [ { "id": "OLD" } ] } }
// 고칠 수 있는 표: AIRFIELD_INFO · RUNWAYS · NAVAID_NDB · ENR_VORS · AIRSPACE_DB

const DATA_UPD_URL = 'data/updates.json', DATA_UPD_EVERY_MS = 12 * 3600e3;
const DATA_TABLES = () => ({
  AIRFIELD_INFO: typeof AIRFIELD_INFO !== 'undefined' ? AIRFIELD_INFO : null,
  RUNWAYS: typeof RUNWAYS !== 'undefined' ? RUNWAYS : null,
  NAVAID_NDB: typeof NAVAID_NDB !== 'undefined' ? NAVAID_NDB : null,
  ENR_VORS: typeof ENR_VORS !== 'undefined' ? ENR_VORS : null,
  AIRSPACE_DB: typeof AIRSPACE_DB !== 'undefined' ? AIRSPACE_DB : null,
});
let dataUpd = null, dataUpdApplied = 0;
const _dmatch = (row, m) => m && Object.keys(m).length && Object.keys(m).every(k => row[k] === m[k]);
// 갱신 내용을 표에 적용 — 적용한 건수를 돌려준다(같은 것을 두 번 적용해도 결과는 같다)
function dataUpdApply(u) {
  if (!u || u.format !== 1) return 0;
  const T = DATA_TABLES();
  let n = 0;
  Object.entries(u.patches || {}).forEach(([t, list]) => {
    const tab = T[t]; if (!tab || !Array.isArray(list)) return;
    list.forEach(p => tab.forEach(row => { if (_dmatch(row, p.match)) { Object.assign(row, p.set || {}); n++; } }));
  });
  Object.entries(u.add || {}).forEach(([t, list]) => {
    const tab = T[t]; if (!tab || !Array.isArray(list)) return;
    list.forEach(row => {
      const key = row.id != null ? { id: row.id } : row.code != null ? { code: row.code } : row.apt != null ? { apt: row.apt } : null;
      if (key && tab.some(r => _dmatch(r, key))) return;      // 이미 있으면 다시 넣지 않는다
      tab.push(row); n++;
    });
  });
  Object.entries(u.remove || {}).forEach(([t, list]) => {
    const tab = T[t]; if (!tab || !Array.isArray(list)) return;
    list.forEach(m => { for (let k = tab.length - 1; k >= 0; k--) if (_dmatch(tab[k], m)) { tab.splice(k, 1); n++; } });
  });
  if (n) appEmit('data:updated', u);
  return n;
}
function dataUpdAsOf(file) { return dataUpd && dataUpd.asOf && dataUpd.asOf[file] || null; }
// 받기 — 성공하면 기기에 두고 적용
async function dataUpdFetch(manual) {
  if (navigator.onLine === false) { if (manual) uiToast('오프라인입니다 — 기기에 받아 둔 자료를 씁니다'); return null; }
  try {
    const r = await fetch(DATA_UPD_URL + '?t=' + Date.now(), { cache: 'no-cache' });
    if (!r.ok) throw new Error('http ' + r.status);
    const u = await r.json();
    if (!u || u.format !== 1) throw new Error('format');
    const rec = { at: Date.now(), u };
    try { localStorage.setItem('dataUpd', JSON.stringify(rec)); } catch (e) { _swallow(e); }
    const changed = JSON.stringify(u) !== JSON.stringify(dataUpd);
    dataUpd = u;
    if (changed) dataUpdApplied = dataUpdApply(u);
    if (manual) uiToast(u.published ? `자료 ${u.published} 판을 받았습니다${dataUpdApplied ? ` · ${dataUpdApplied}건 적용` : ''}` : '받은 자료 갱신이 없습니다(내장 자료 그대로)');
    return u;
  } catch (e) {
    if (manual) uiToast('자료를 받지 못했습니다 — 기기에 있는 것을 씁니다', 'warn');
    return null;
  }
}
function dataUpdRefresh() { dataUpdFetch(true).then(() => { if (window.currentMode === 'DATAV') switchMode('DATAV'); }); }
// 켜질 때 — 기기에 받아 둔 것을 먼저 적용하고, 오래됐으면 새로 받는다
(function dataUpdBoot() {
  let rec = null;
  try { rec = JSON.parse(localStorage.getItem('dataUpd') || 'null'); } catch (e) { _swallow(e); }
  if (rec && rec.u) { dataUpd = rec.u; dataUpdApplied = dataUpdApply(rec.u); }
  if (!rec || Date.now() - rec.at > DATA_UPD_EVERY_MS) setTimeout(() => dataUpdFetch(false), 5000);
})();
appEvery('dataUpd', 3600e3, () => {
  let rec = null; try { rec = JSON.parse(localStorage.getItem('dataUpd') || 'null'); } catch (e) { _swallow(e); }
  if (!rec || Date.now() - rec.at > DATA_UPD_EVERY_MS) dataUpdFetch(false);
});
// 자료가 바뀌면 그 자료를 쓰는 그림·검색을 다시
appOn('data:updated', () => {
  try { if (typeof _idIdx !== 'undefined') _idIdx = null; } catch (e) { _swallow(e); }
  try { if (typeof _aspcBox !== 'undefined') _aspcBox.clear(); } catch (e) { _swallow(e); }
  try { if (typeof _ndbDraw === 'function') _ndbDraw(); if (typeof _rwyDraw === 'function') _rwyDraw(); } catch (e) { _swallow(e); }
});
// 자료 유효기간 화면 — 받은 판 · 새로 받기
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'DATAV') return;
  let at = null; try { at = (JSON.parse(localStorage.getItem('dataUpd') || 'null') || {}).at; } catch (e) { _swallow(e); }
  const u = dataUpd;
  container.insertAdjacentHTML('afterbegin',
    `<div class="br-sec"><div class="br-h">자료 갱신 (앱 업데이트 없이)</div>` +
    `<div class="br-li">${u && u.published ? `받은 판 <b>${u.published}</b> · ${dataUpdApplied}건 적용` : '받은 갱신 없음 — 내장 자료를 씁니다'}</div>` +
    `<div class="br-li dim">${at ? `마지막으로 확인 ${new Date(at).toLocaleString()}` : '아직 확인하지 않았습니다'} · 온라인이면 12시간마다 확인</div>` +
    `<div class="ui-btns" style="margin-top:5px;"><div ${act('dataUpdRefresh')} class="ui-btn block sm primary">↻ 자료 새로 받기</div></div></div>`);
});

appRegister({ dataUpdRefresh });
