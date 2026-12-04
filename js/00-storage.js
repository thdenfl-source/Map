// ══════════════════════════════════════════════════════════════════
//  00-storage — 이 앱만의 저장 칸(localStorage 이름 앞에 'navaid:')
// ══════════════════════════════════════════════════════════════════
// 같은 주소(thdenfl-source.github.io)에 시뮬레이터 앱(shinesong)도 산다. localStorage 는
// 주소(출처) 단위로 함께 쓰므로, 두 앱이 같은 이름(fplSave · flightSession · trkRecBackup
// 등 22개)을 쓰면 한쪽이 다른 쪽의 비행계획·세션·녹화 백업을 덮어썼다.
//
// 그래서 이 앱의 모든 localStorage 읽기·쓰기 앞에 'navaid:' 를 붙인다. 코드 곳곳을 고치는
// 대신 전역 localStorage 를 이름표를 붙이는 대리인으로 바꿔 끼운다 — 이 파일이 다른 어떤
// 앱 코드보다 먼저 실행된다(index.html 의 맨 앞 앱 스크립트).
//
// 옮겨 오기: 이름표 없는 예전 값이 있고 이름표 붙은 값이 아직 없으면 그대로 복사한다.
// 예전 값은 지우지 않는다 — 다른 앱의 것일 수 있다.
(function navaidStorage() {
  const P = 'navaid:';
  let raw = null;
  try { raw = window.localStorage; } catch (e) { return; }      // 저장소를 못 쓰는 창
  if (!raw || raw.__navaidNs) return;
  // 이 앱이 쓰는 이름 — 예전(이름표 없던) 값을 옮겨 올 대상
  const KEYS = ['appFixOn', 'aptInfoDB2', 'aspcOn', 'autoMetarOn', 'autoRec', 'awyCat', 'chartCalib', 'customSids', 'debug',
    'fixLayerOn', 'fplFuel', 'fplPlanKt', 'fplSave', 'fplWind', 'gpsDenied', 'inhibAspc', 'inhibTaws', 'kbdShortcuts',
    'lyrGroupOpen', 'mapRailOpen', 'nightMode', 'phoneScreen', 'rangeRingsOn', 'savedCharts', 'simPanel', 'splitView',
    'tpTrkFolders', 'trkColor', 'unitAlt', 'unitDist', 'unitSpd', 'unitTemp', 'verifyFix_v1', 'voiceOn',
    'flightSession', 'fplLib', 'flightLogLS', 'trkRecBackup', 'vworldKey', 'ndbOn', 'rwyOn',
    'tpFolders', 'tpPoints', 'tpTracks'];
  try {
    KEYS.forEach(k => {
      const v = raw.getItem(k);
      if (v !== null && raw.getItem(P + k) === null) raw.setItem(P + k, v);
    });
  } catch (e) { /* 꽉 찬 저장소 — 옮기지 못해도 앱은 돈다 */ }
  const own = () => {
    const out = [];
    for (let i = 0; i < raw.length; i++) { const k = raw.key(i); if (k && k.startsWith(P)) out.push(k.slice(P.length)); }
    return out;
  };
  const ns = {
    __navaidNs: true,
    __raw: raw,
    __prefix: P,
    getItem: k => raw.getItem(P + k),
    setItem: (k, v) => raw.setItem(P + k, String(v)),
    removeItem: k => raw.removeItem(P + k),
    key: i => { const a = own(); return i >= 0 && i < a.length ? a[i] : null; },
    get length() { return own().length; },
    clear: () => own().forEach(k => raw.removeItem(P + k)),
  };
  try { Object.defineProperty(window, 'localStorage', { configurable: true, enumerable: true, get: () => ns }); }
  catch (e) { /* 바꿔 끼우지 못하는 브라우저 — 예전처럼 이름표 없이 쓴다 */ }
})();
