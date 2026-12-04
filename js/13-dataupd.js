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
//     "remove":  { "NAVAID_NDB": [ { "id": "OLD" } ] },
//     "replace": { "UA_AREAS": [ … ] } }                                 ← 표를 통째로 바꾼다(빈 목록이면 그대로 둔다)
// 고칠 수 있는 표: AIRFIELD_INFO · RUNWAYS · NAVAID_NDB · ENR_VORS · AIRSPACE_DB · VFR_POINTS · VFR_CORRIDORS · UA_AREAS
//
// eAIP 자동 갱신(aip.json) — scripts/aip_scrape.py 가 하루 한 번 eAIP(AD 2 · ENR 1.2 · ENR 5.5)를
// 받아 같은 형식으로 'aip-data' 가지에 올린다(.github/workflows/aip.yml). 앱은 그것도 받아
// 먼저 적용하고, 그 위에 data/updates.json(사람이 고친 것)을 다시 얹는다 — 손으로 고친 것이 이긴다.
// 못 받거나 이상한 파일이면 기기에 받아 둔 앞 자료를 그대로 쓴다(덮지 않는다).

const DATA_UPD_URL = 'data/updates.json', DATA_UPD_EVERY_MS = 12 * 3600e3;
// 받기를 이만큼만 기다린다 — 약한 회선에서 '자료 새로 받기'가 끝없이 돌며 화면을 붙잡지 않게(NOTAM · 기상과 같은 꼴)
const DATA_UPD_TIMEOUT_MS = 15000;
// 'aip-data' 가지의 aip.json — 주소는 relayFetch(00-app.js)가 고른다
const DATA_TABLES = () => ({
  AIRFIELD_INFO: typeof AIRFIELD_INFO !== 'undefined' ? AIRFIELD_INFO : null,
  RUNWAYS: typeof RUNWAYS !== 'undefined' ? RUNWAYS : null,
  NAVAID_NDB: typeof NAVAID_NDB !== 'undefined' ? NAVAID_NDB : null,
  ENR_VORS: typeof ENR_VORS !== 'undefined' ? ENR_VORS : null,
  AIRSPACE_DB: typeof AIRSPACE_DB !== 'undefined' ? AIRSPACE_DB : null,
  VFR_POINTS: typeof VFR_POINTS !== 'undefined' ? VFR_POINTS : null,
  VFR_CORRIDORS: typeof VFR_CORRIDORS !== 'undefined' ? VFR_CORRIDORS : null,
  UA_AREAS: typeof UA_AREAS !== 'undefined' ? UA_AREAS : null,
});
let dataUpd = null, dataUpdApplied = 0;
let aipUpd = null, aipUpdApplied = 0;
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
  // 통째로 바꾸기 — 받은 것을 복사해 넣는다(받은 자료와 표가 서로를 건드리지 않게)
  Object.entries(u.replace || {}).forEach(([t, list]) => {
    const tab = T[t]; if (!tab || !Array.isArray(list) || !list.length) return;
    tab.splice(0, tab.length, ...JSON.parse(JSON.stringify(list)));
    n += list.length;
  });
  if (n) appEmit('data:updated', u);
  return n;
}
// 기준일 — 두 갱신 중 새것(날짜 글자는 YYYY-MM[-DD] 라 글자 비교로 앞뒤를 안다)
function dataUpdAsOf(file) {
  const a = dataUpd && dataUpd.asOf && dataUpd.asOf[file] || null;
  const b = aipUpd && aipUpd.asOf && aipUpd.asOf[file] || null;
  return a && b ? (a > b ? a : b) : (a || b);
}
// 받기 — 성공하면 기기에 두고 적용
async function dataUpdFetch(manual) {
  if (navigator.onLine === false) { if (manual) uiToast('오프라인입니다 — 기기에 받아 둔 자료를 씁니다'); return null; }
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), DATA_UPD_TIMEOUT_MS);
  try {
    const r = await fetch(DATA_UPD_URL + '?t=' + Date.now(), { cache: 'no-cache', signal: ctl.signal });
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
  } finally { clearTimeout(tm); }
}
// eAIP 자동 갱신 받기 — 쓸 만한 파일이면 기기에 두고 적용, 아니면 앞 자료를 그대로
function aipUpdValid(u) {
  return !!(u && u.format === 1 && /^\d{4}-\d{2}-\d{2}$/.test(u.published || '') && u.patches && typeof u.patches === 'object' &&
    (u.patches.AIRFIELD_INFO || []).length > 0);
}
function aipUpdApply(u) {
  aipUpdApplied = dataUpdApply(u);
  if (dataUpd) dataUpdApplied = dataUpdApply(dataUpd);   // 손으로 고친 것을 위에 다시
  return aipUpdApplied;
}
async function aipUpdFetch(manual) {
  if (navigator.onLine === false) return null;
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), DATA_UPD_TIMEOUT_MS);
  try {
    const r = await relayFetch('aip-data', 'aip.json', { cache: 'no-cache', signal: ctl.signal }, '?t=' + Date.now());
    const u = await r.json();
    if (!aipUpdValid(u)) throw new Error('format');
    // 기기에 있는 것보다 옛 판이면 받지 않는다(올리는 쪽이 잘못 돌아도 새 자료를 지킨다)
    if (aipUpd && aipUpd.published && u.published < aipUpd.published) throw new Error('older');
    try { localStorage.setItem('aipUpd', JSON.stringify({ at: Date.now(), u })); } catch (e) { _swallow(e); }
    const changed = JSON.stringify(u) !== JSON.stringify(aipUpd);
    aipUpd = u;
    if (changed) aipUpdApply(u);
    if (manual) uiToast(`eAIP AIRAC ${u.published} 판을 받았습니다 · ${aipUpdApplied}건 적용`);
    return u;
  } catch (e) {
    if (manual) uiToast('eAIP 자동 갱신을 받지 못했습니다 — 기기에 있는 것을 씁니다', 'warn');
    try { (window._aipUpdErr = e && e.name === 'AbortError' ? '응답 없음(시간 초과)' : String(e && e.message || e)); } catch (e2) { _swallow(e2); }
    return null;
  } finally { clearTimeout(tm); }
}
function dataUpdRefresh() {
  Promise.all([dataUpdFetch(true), aipUpdFetch(true)]).then(() => { if (window.currentMode === 'DATAV') switchMode('DATAV'); });
}
// 켜질 때 — 기기에 받아 둔 것을 먼저 적용하고, 오래됐으면 새로 받는다
(function dataUpdBoot() {
  let rec = null;
  try { rec = JSON.parse(localStorage.getItem('dataUpd') || 'null'); } catch (e) { _swallow(e); }
  let arec = null;
  try { arec = JSON.parse(localStorage.getItem('aipUpd') || 'null'); } catch (e) { _swallow(e); }
  if (arec && aipUpdValid(arec.u)) { aipUpd = arec.u; aipUpdApplied = dataUpdApply(arec.u); }   // eAIP 먼저
  if (rec && rec.u) { dataUpd = rec.u; dataUpdApplied = dataUpdApply(rec.u); }                    // 손으로 고친 것을 위에
  if (!rec || Date.now() - rec.at > DATA_UPD_EVERY_MS) setTimeout(() => dataUpdFetch(false), 5000);
  if (!arec || Date.now() - arec.at > DATA_UPD_EVERY_MS) setTimeout(() => aipUpdFetch(false), 7000);
})();
appEvery('dataUpd', 3600e3, () => {
  let rec = null; try { rec = JSON.parse(localStorage.getItem('dataUpd') || 'null'); } catch (e) { _swallow(e); }
  if (!rec || Date.now() - rec.at > DATA_UPD_EVERY_MS) dataUpdFetch(false);
  let arec = null; try { arec = JSON.parse(localStorage.getItem('aipUpd') || 'null'); } catch (e) { _swallow(e); }
  if (!arec || Date.now() - arec.at > DATA_UPD_EVERY_MS) aipUpdFetch(false);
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
  let aat = null; try { aat = (JSON.parse(localStorage.getItem('aipUpd') || 'null') || {}).at; } catch (e) { _swallow(e); }
  const u = dataUpd, a = aipUpd;
  container.insertAdjacentHTML('afterbegin',
    `<div class="br-sec"><div class="br-h">자료 갱신 (앱 업데이트 없이)</div>` +
    `<div class="br-li">${u && u.published ? `받은 판 <b>${u.published}</b> · ${dataUpdApplied}건 적용` : '받은 갱신 없음 — 내장 자료를 씁니다'}</div>` +
    `<div class="br-li dim">${at ? `마지막으로 확인 ${new Date(at).toLocaleString()}` : '아직 확인하지 않았습니다'} · 온라인이면 12시간마다 확인</div>` +
    `<div class="br-li">${a ? `eAIP 자동 갱신 <b>AIRAC ${a.published}</b> 판 · ${aipUpdApplied}건 적용${a.airac && a.airac.next ? ` · 다음 판 ${a.airac.next}` : ''}` : 'eAIP 자동 갱신 아직 없음 — 내장 자료를 씁니다'}</div>` +
    `<div class="br-li dim">${aat ? `eAIP 마지막으로 받음 ${new Date(aat).toLocaleString()}` : 'eAIP 자료를 아직 받지 않았습니다'} · 주파수 · 활주로 · 표고 · VFR 보고지점 · 초경량 비행구역</div>` +
    `<div class="ui-btns" style="margin-top:5px;"><div ${act('dataUpdRefresh')} class="ui-btn block sm primary">↻ 자료 새로 받기</div></div></div>`);
});

appRegister({ dataUpdRefresh });
