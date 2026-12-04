// ══════════════════════════════════════════════════════════════════
//  00-storage — 이 앱만의 저장 칸(localStorage 이름 앞에 'navaid:' · 개발판은 'navaid-dev:')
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
//
// 개발판과 나누기: 개발판(thdenfl-source.github.io/Map/)도 같은 코드를 같은 주소(출처)에서 돌린다.
// 이름표가 같으면 배포판(/sky-compass/)과 개발판이 서로의 계획 · 설정 · 기록을 덮어쓴다. 그래서
// 경로가 '/Map/' 으로 시작하면 localStorage 이름표를 'navaid-dev:' 로, IndexedDB 이름 끝에 '-dev' 를
// 붙인다(appDbName). 배포판은 예전 이름 그대로 — 쓰던 자료를 잃지 않는다.
// 개발판이 처음 열릴 때(navaid-dev: 값이 하나도 없을 때) 'navaid:' 값을 한 번 복사해 온다.
// IndexedDB(비행 기록 · 차트 · 위험 지점)는 옮기지 않는다 — 개발판은 새로 시작한다.
const APP_IS_DEV = (() => { try { return String(location.pathname || '').startsWith('/Map/'); } catch (e) { return false; } })();
const APP_LS_PREFIX = APP_IS_DEV ? 'navaid-dev:' : 'navaid:';
// IndexedDB 이름 — indexedDB.open 은 모두 이 이름을 거친다
function appDbName(base) { return APP_IS_DEV ? `${base}-dev` : String(base); }
(function navaidStorage() {
  const P = APP_LS_PREFIX;
  let raw = null;
  try { raw = window.localStorage; } catch (e) { return; }      // 저장소를 못 쓰는 창
  if (!raw || raw.__navaidNs) return;
  // 개발판 첫 실행 — 배포판 이름표 값을 한 번 복사(지우지 않는다)
  if (APP_IS_DEV) {
    try {
      let has = false;
      const rel = [];
      for (let i = 0; i < raw.length; i++) {
        const k = raw.key(i);
        if (!k) continue;
        if (k.startsWith(P)) { has = true; break; }
        if (k.startsWith('navaid:')) rel.push(k);
      }
      if (!has) rel.forEach(k => { const v = raw.getItem(k); if (v !== null) raw.setItem(P + k.slice('navaid:'.length), v); });
    } catch (e) { /* 꽉 찬 저장소 — 옮기지 못해도 앱은 돈다 */ }
  }
  // 이 앱이 쓰는 이름 — 예전(이름표 없던) 값을 옮겨 올 대상
  const KEYS = ['aptInfoDB2', 'aspcOn', 'autoMetarOn', 'autoRec', 'awyCat', 'chartCalib', 'customSids', 'debug',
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
