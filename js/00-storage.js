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
  // 옮기기는 한 번만 — 끝나면 이름표 밖의 표시(MIG_FLAG)를 남겨 다음부터는 건너뛴다(켤 때마다 42번 읽지 않게).
  // 표시는 이름표(P)로 시작하지 않으므로 이 앱의 저장값 목록(key · length)에 끼지 않는다.
  const MIG_FLAG = P.slice(0, -1) + '#legacyMigrated';
  try {
    if (raw.getItem(MIG_FLAG) === null) {
      KEYS.forEach(k => {
        const v = raw.getItem(k);
        if (v !== null && raw.getItem(P + k) === null) raw.setItem(P + k, v);
      });
      raw.setItem(MIG_FLAG, '1');
    }
  } catch (e) { /* 꽉 찬 저장소 — 옮기지 못해도 앱은 돈다(표시를 못 남기면 다음에 다시 해 본다) */ }
  // 이 앱의 저장값 이름 목록. key(i) · length 를 부를 때마다 저장소 전체를 다시 훑으면
  // 'for (i < length) key(i)' 고리가 n² 이 되므로 목록을 기억해 둔다.
  // 버리는 때: 이 대리인으로 지우거나 비울 때, 저장소 전체 개수가 바뀌었을 때(새 이름 · 다른 탭 · 다른 앱),
  // 다른 탭이 바꿨다는 storage 알림이 왔을 때.
  let _own = null, _ownN = -1;
  const own = () => {
    const n = raw.length;
    if (_own && _ownN === n) return _own;
    const out = [];
    for (let i = 0; i < n; i++) { const k = raw.key(i); if (k && k.startsWith(P)) out.push(k.slice(P.length)); }
    _own = out; _ownN = n;
    return out;
  };
  const forget = () => { _own = null; };
  try { window.addEventListener('storage', forget); } catch (e) { /* 알림을 못 받는 창 — 개수 견주기로 버틴다 */ }
  const ns = {
    __navaidNs: true,
    __raw: raw,
    __prefix: P,
    getItem: k => raw.getItem(P + k),
    setItem: (k, v) => raw.setItem(P + k, String(v)),        // 새 이름이면 전체 개수가 늘어 목록을 다시 만든다
    removeItem: k => { forget(); raw.removeItem(P + k); },
    key: i => { const a = own(); return i >= 0 && i < a.length ? a[i] : null; },
    get length() { return own().length; },
    clear: () => { own().slice().forEach(k => raw.removeItem(P + k)); forget(); },
  };
  try { Object.defineProperty(window, 'localStorage', { configurable: true, enumerable: true, get: () => ns }); }
  catch (e) { /* 바꿔 끼우지 못하는 브라우저 — 예전처럼 이름표 없이 쓴다 */ }
})();

// ── 저장값 도우미 — 곳곳의 try · JSON.parse 되풀이를 한곳으로 ───────────
//   appStore.get(키, 기본값)     JSON 으로 읽는다(없거나 깨졌으면 기본값)
//   appStore.set(키, 값)         JSON 으로 적는다(꽉 차서 못 적으면 false)
//   appStore.flag(키, 기본값)    '1' · '0' 켜짐 값(없으면 기본값)
//   appStore.setFlag(키, 켬)
//   appStore.setStr(키, 글)      글 그대로 적는다(꽉 차서 못 적으면 false)
//   appStore.del(키)
//   appStore.peek(키, 기본값)    매초 읽는 값 — 글이 그대로면 지난번에 푼 값을 그대로 돌려준다(JSON.parse 를 되풀이하지 않는다).
//                                돌려받은 값은 읽기만 한다 — 고쳤으면 set 으로 적는다(적으면 글이 바뀌어 다음에 새로 푼다)
const _storePeek = new Map();
const appStore = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  peek(k, d) {
    try {
      const v = localStorage.getItem(k);
      if (v == null) return d;
      const c = _storePeek.get(k);
      if (c && c.raw === v) return c.val;
      const val = JSON.parse(v);
      _storePeek.set(k, { raw: v, val });
      return val;
    } catch (e) { return d; }
  },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { _storeErr(e); return false; } },
  flag(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch (e) { return d; } },
  setFlag(k, on) { try { localStorage.setItem(k, on ? '1' : '0'); return true; } catch (e) { _storeErr(e); return false; } },
  setStr(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { _storeErr(e); return false; } },   // 글 그대로(JSON 아님)
  del(k) { try { localStorage.removeItem(k); } catch (e) { _storeErr(e); } },
  // 칸 캐시(prefix 로 시작하는 { t, … } 값) 덜기 — ttl 이 지난 것은 지우고, max 를 넘으면 오래된 것부터 지운다
  prune(prefix, ttl, max) {
    const rows = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(prefix)) continue;
        let t = 0;
        try { t = +((JSON.parse(localStorage.getItem(k)) || {}).t) || 0; } catch (e) { t = 0; }
        rows.push([k, t]);
      }
    } catch (e) { return 0; }
    const now = Date.now();
    rows.sort((a, b) => b[1] - a[1]);
    const drop = rows.filter(([, t], i) => i >= max || now - t > ttl);
    drop.forEach(([k]) => this.del(k));
    return drop.length;
  },
};
function _storeErr(e) { if (typeof appErr === 'function') appErr('저장', e); else if (typeof _swallow === 'function') _swallow(e); }   // 01-state 가 뒤에 읽힌다

// ── 저장 키 등록표 — 백업 · 동기화에서 뺄 키를 한곳에 ───────────────────
// 새 키를 만들 때 여기만 보면 된다(종전에는 13-data BACKUP_SKIP · 24-sync SYNC_SKIP 두 곳을 따로 고쳤다).
// 여기 없는 키는 백업 파일에도 담고, 다른 기기로 설정 동기화도 한다.
//   STORE_DEVICE  — 이 기기에서만 뜻이 있다: 백업에도, 동기화에도 넣지 않는다
//   STORE_NO_SYNC — 백업에는 담되 설정 동기화로는 보내지 않는다: 큰 자료(폴더 · 계획은 따로 보낸다) · 기기마다 다른 화면 설정 · 캐시
//   끝이 '*' 이면 그 앞부분으로 시작하는 모든 키
// (위의 옮기기 목록 KEYS 는 예전 이름을 한 번 옮겨 오는 것 — 새 키를 넣지 않는다)
const STORE_DEVICE = ['trkRecBackup', 'flightSession', 'gpsDenied', 'consentV', 'consentAt', 'teamCfg', 'teamMsgs', 'teamGroups',
  'errRepDay', 'debug', 'vwKeyCheck', 'fbMine', 'fbAdmin', 'fbName',
  'hzIndex', 'dataUpd', 'aipUpd', 'appErrLog'];   // 기기 안 캐시 목록(자료는 다시 받는다)
const STORE_NO_SYNC = ['tpFolders', 'tpTrkFolders', 'tpPoints', 'tpTracks', 'fplLib', 'fplSave', 'ftLog', 'ftCur', 'flightLogLS',
  'savedCharts', 'chartCalib', 'chartFavs', 'mapAreas', 'rmRun', 'uxFlightOn', 'chgSeen', 'curNoticed',
  'phoneScreen', 'uiScale', 'uiState', 'setShut', 'lyrGroupOpen', 'dsTabsBottom', 'verifyFix_v1', 'aptInfoDB2',
  'lm:*', 'elc:*', 'sync*'];
function _storeKeyRe(list) {
  const esc = k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('^(' + list.map(k => k.endsWith('*') ? esc(k.slice(0, -1)) + '.*' : esc(k)).join('|') + ')$');
}
const BACKUP_SKIP = _storeKeyRe(STORE_DEVICE);                         // 13-data 백업 · 복원
const SYNC_SKIP = _storeKeyRe(STORE_DEVICE.concat(STORE_NO_SYNC));     // 24-sync 설정 보내기 · 받기
