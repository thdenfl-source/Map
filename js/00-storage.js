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
// 열어 둔 연결을 브라우저가 닫거나(저장 공간 정리 · 기기 메모리) 새 판이 열려고 하면 — 붙들고 있던 연결을
// 버리게 알린다(gone). 종전에는 닫힌 연결을 끝까지 붙들어, 그 뒤 비행 기록 · 차트 · 사본 쓰기가 다시 켤 때까지 모두 실패했다.
function idbWatch(db, gone) {
  try {
    db.onclose = () => { try { gone(); } catch (e) { _swallow(e); } };
    db.onversionchange = () => { try { db.close(); } catch (e) { _swallow(e); } try { gone(); } catch (e) { _swallow(e); } };
  } catch (e) { _swallow(e); }
  return db;
}
// localStorage 쓰기를 지켜보는 곳(아래 '기기 자료 지키기') — 대리인이 적고 · 지우고 · 비울 때 부른다
let _lsHook = null;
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
    'lyrGroupOpen', 'mapRailOpen', 'nightMode', 'phoneScreen', 'rangeRingsOn', 'savedCharts', 'splitView',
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
    // 새 이름이면 전체 개수가 늘어 목록을 다시 만든다.
    // 꽉 차서 못 적으면 다시 받을 수 있는 캐시를 비우고 한 번 더 적는다(기기 자료 지키기 · _keepRoom)
    setItem: (k, v) => {
      v = String(v);
      try { raw.setItem(P + k, v); }
      catch (e) {
        if (!_lsHook || !_lsHook.room(k)) { if (_lsHook) _lsHook.set(k, v, false); throw e; }
        try { raw.setItem(P + k, v); } catch (e2) { _lsHook.set(k, v, false); throw e2; }
      }
      if (_lsHook) _lsHook.set(k, v, true);
    },
    removeItem: k => { forget(); raw.removeItem(P + k); if (_lsHook) _lsHook.del(k); },
    key: i => { const a = own(); return i >= 0 && i < a.length ? a[i] : null; },
    get length() { return own().length; },
    clear: () => { own().slice().forEach(k => raw.removeItem(P + k)); forget(); if (_lsHook) _lsHook.clear(); },
  };
  try { Object.defineProperty(window, 'localStorage', { configurable: true, enumerable: true, get: () => ns }); }
  catch (e) { /* 바꿔 끼우지 못하는 브라우저 — 예전처럼 이름표 없이 쓴다 */ }
})();

// ── 저장값 도우미 — 곳곳의 try · JSON.parse 되풀이를 한곳으로 ───────────
//   appStore.get(키, 기본값)     JSON 으로 읽는다(없거나 깨졌으면 기본값)
//   appStore.set(키, 값)         JSON 으로 적는다(꽉 차서 못 적으면 false)
//   appStore.flag(키, 기본값)    '1' · '0' 켜짐 값(없으면 기본값)
//   appStore.setFlag(키, 켬)
//   appStore.str(키, 기본값)     글 그대로 읽는다(없으면 기본값 · 기본은 null)
//   appStore.setStr(키, 글)      글 그대로 적는다(꽉 차서 못 적으면 false)
//   (앱 코드는 localStorage 를 직접 부르지 않고 이것을 쓴다 — 못 읽고 못 쓸 때 한곳에서 다루고 진단에 남긴다)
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
  str(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },   // 글 그대로 읽기(JSON 아님)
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
  'errRepDay', 'debug', 'vwKeyCheck', 'fbMine', 'fbAdmin', 'fbName', 'admKey', 'teamEsc',
  'hzIndex', 'dataUpd', 'aipUpd', 'aipUpdChk', 'appErrLog',   // 기기 안 캐시 목록(자료는 다시 받는다)
  'keepStamp', 'keepBackupAt', 'swState',                  // 기기 자료 지키기 — 이 기기의 사본 · 백업 파일 기록
  'migStep',                                      // 한 번만 하는 정리(이사표)를 어디까지 했나
  'addrNoticeAt', 'airacSoonSeen', 'preflightAt', 'tmOpsecSeen'];   // 35-manage · 29-team — 이 기기에서 본 안내
const STORE_NO_SYNC = ['tpFolders', 'tpTrkFolders', 'tpPoints', 'tpTracks', 'fplLib', 'fplSave', 'ftLog', 'ftCur', 'flightLogLS',
  'savedCharts', 'chartCalib', 'chartFavs', 'chartSkipApt', 'mapAreas', 'rmRun', 'uxFlightOn', 'chgSeen', 'curNoticed',
  'phoneScreen', 'uiScale', 'uiState', 'setShut', 'lyrGroupOpen', 'dsTabsBottom', 'verifyFix_v1', 'aptInfoDB2',
  'lm:*', 'elc:*', 'sync*'];
function _storeKeyRe(list) {
  const esc = k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('^(' + list.map(k => k.endsWith('*') ? esc(k.slice(0, -1)) + '.*' : esc(k)).join('|') + ')$');
}
const BACKUP_SKIP = _storeKeyRe(STORE_DEVICE);                         // 13-data 백업 · 복원
const SYNC_SKIP = _storeKeyRe(STORE_DEVICE.concat(STORE_NO_SYNC));     // 24-sync 설정 보내기 · 받기

// ══════════════════════════════════════════════════════════════════
//  기기 자료 지키기 — 직접 만든 자료(포인트 · 트랙 · 계획 보관함 · 이착륙 기록 · 사용자 절차)
// ══════════════════════════════════════════════════════════════════
// 이 자료는 localStorage 에 둔다. 앱을 새로 받아도(업데이트) localStorage 는 그대로지만, 그것만 비거나
// 적지 못하는 때가 있다:
//   · 꽉 찼다 — 같은 주소(thdenfl-source.github.io)의 배포판 · 개발판 · 시뮬레이터가 5MB 남짓을 함께 쓴다.
//     못 적은 채로 앱을 다시 열면(업데이트) 그동안 넣은 것이 사라진 것처럼 보인다.
//   · 웹뷰 · 브라우저가 localStorage 만 비웠다 · 이름표가 바뀌었다.
// 그래서 —
//   1) 적을 때마다 같은 기기의 IndexedDB(navaid-keep)에 사본을 하나 더 둔다. 켤 때 localStorage 에 없거나
//      사본이 더 새것이면(적지 못한 것) 사본으로 되살리고 알린다.
//      지운 것은 되살리지 않는다 — 적거나 지운 때를 keepStamp 에 남겨, 사본이 그보다 새것일 때만 되살린다
//      (localStorage 가 통째로 비면 keepStamp 도 없다).
//   2) 꽉 차서 못 적으면 다시 받을 수 있는 캐시(지명 · 비상 착륙지 · 공항 정보 · NOTAM)를 비우고 한 번 더 적는다.
//   3) 기기 공간이 모자랄 때 브라우저가 이 주소의 자료를 통째로 지우지 않도록 '지워지지 않게 보호'(storage.persist)를 청한다.
// 앱을 지우거나 브라우저의 '사이트 데이터 삭제'는 사본까지 지운다 — 그때를 위해 Track & Point 화면에 백업 파일 안내를 둔다.
// 사본에 두는 것 — 자료(KEEP_KEYS) · 녹화 중이던 항적(KEEP_EXTRA: 앱이 꺼져도 이어 간다) · 설정값
// (백업 파일에 담는 것 = BACKUP_SKIP 밖은 모두. 다시 받는 캐시 KEEP_CACHE_RE 는 뺀다).
// 설정을 되살렸으면 한 번 다시 연다 — 앱은 켤 때 설정을 읽어 두므로 그래야 화면에 맞게 든다.
const KEEP_KEYS = ['tpFolders', 'tpTrkFolders', 'fplLib', 'ftLog', 'customSids'];
const KEEP_EXTRA = ['trkRecBackup'];
const KEEP_RELOAD = 'navaid-keepRestored';   // sessionStorage — 되살린 뒤 다시 열었다는 표시(한 번만) · 알릴 목록
const KEEP_STAMP = 'keepStamp';      // { 키: 마지막으로 localStorage 에 적거나 지운 때(ms) }
// 꽉 찼을 때 비워도 되는 것(다시 받는다). 오류 기록(appErrLog)은 작고 '왜 못 적었나'를 볼 자리라 남긴다
const KEEP_CACHE_RE = /^(lm:|elc:|aptInfoDB2$|notamRelayCache$)/;
const KEEP_FLUSH_MS = 400, KEEP_OPEN_MS = 5000;
// hold: 켤 때 사본을 읽기 전에는 사본에 쓰지 않는다 — localStorage 가 비어 앱이 적은 빈 기본값([])이
//       되살릴 사본을 덮지 않게. off: 사본을 쓸 수 없다(IndexedDB 없음 · 열지 못함).
const KEEP = { db: null, pend: new Map(), t: 0, hold: true, off: false, ready: null, restored: [], room: 0, persisted: null, asked: false };
const _keepEmpty = v => v == null || v === '' || v === '[]' || v === '{}' || v === 'null';
function _keepWatch(k) {
  return KEEP_KEYS.includes(k) || KEEP_EXTRA.includes(k) || (!BACKUP_SKIP.test(k) && !KEEP_CACHE_RE.test(k));
}
function _keepDb() {
  if (!KEEP.db) {
    KEEP.db = new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error('IndexedDB 없음')); return; }
      const q = indexedDB.open(appDbName('navaid-keep'), 1);
      q.onupgradeneeded = () => { q.result.createObjectStore('kv'); };
      q.onsuccess = () => res(idbWatch(q.result, () => { KEEP.db = null; }));
      q.onerror = () => rej(q.error);
      q.onblocked = () => rej(new Error('사본 저장소가 막혔습니다'));
    });
    KEEP.db.catch(() => { KEEP.off = true; });
  }
  return KEEP.db;
}
function _keepTx(mode, fn) {
  return _keepDb().then(db => new Promise((res, rej) => {
    const tx = db.transaction('kv', mode), q = fn(tx.objectStore('kv'));
    tx.oncomplete = () => res(q ? q.result : undefined);
    tx.onerror = tx.onabort = () => rej(tx.error);
  }));
}
function _keepStampGet() {
  try { const s = JSON.parse(localStorage.getItem(KEEP_STAMP) || '{}'); return s && typeof s === 'object' ? s : {}; } catch (e) { return {}; }
}
function _keepStampSet(k, t) {
  const s = _keepStampGet(); s[k] = t;
  try { localStorage.setItem(KEEP_STAMP, JSON.stringify(s)); } catch (e) { /* 꽉 참 — 사본이 더 새것이 되어 다음에 켤 때 되살린다 */ }
}
function _keepQueue(k, e) {
  if (KEEP.off) return;
  KEEP.pend.set(k, e);
  if (!KEEP.t && !KEEP.hold) KEEP.t = setTimeout(_keepFlush, KEEP_FLUSH_MS);
}
// 모아 둔 것을 사본에 쓴다(끝나면 풀리는 약속)
function _keepFlush() {
  clearTimeout(KEEP.t); KEEP.t = 0;
  if (KEEP.hold || KEEP.off || !KEEP.pend.size) return Promise.resolve();
  const batch = [...KEEP.pend]; KEEP.pend.clear();
  return _keepTx('readwrite', st => { batch.forEach(([k, e]) => { if (e) st.put(e, k); else st.delete(k); }); return null; })
    .catch(e => { if (typeof _storeErr === 'function') _storeErr(e); });
}
// 꽉 찼을 때 — 이 앱(배포판 · 개발판)의 캐시를 비운다. 비운 개수(캐시를 적다 꽉 찼으면 0: 그 캐시를 포기한다)
function _keepRoom(k) {
  if (KEEP_CACHE_RE.test(k)) return 0;
  const raw = localStorage.__raw;
  if (!raw) return 0;
  const drop = [];
  try {
    for (let i = 0; i < raw.length; i++) {
      const m = /^navaid(?:-dev)?:(.*)$/.exec(raw.key(i) || '');
      if (m && KEEP_CACHE_RE.test(m[1])) drop.push(raw.key(i));
    }
    drop.forEach(rk => raw.removeItem(rk));
  } catch (e) { /* 못 비우면 그대로 */ }
  KEEP.room += drop.length;
  return drop.length;
}
_lsHook = {
  set(k, v, ok) {
    if (!_keepWatch(k)) return;
    const t = Date.now();
    if (ok) _keepStampSet(k, t);
    _keepQueue(k, { k, v, t });                  // 못 적었어도 사본에는 남긴다
    if (ok && !KEEP.asked && KEEP_KEYS.includes(k)) { KEEP.asked = true; setTimeout(appKeepPersist, 1500); }
  },
  del(k) { if (_keepWatch(k)) { _keepStampSet(k, Date.now()); _keepQueue(k, null); } },
  clear() {
    KEEP.pend.clear();
    if (!KEEP.off) _keepTx('readwrite', st => st.clear()).catch(() => null);
  },
  room: k => _keepRoom(k) > 0,
};
// 켤 때 — localStorage 와 사본을 견주어 되살리거나 사본을 맞춘다
async function _keepStart() {
  // 앱 코드가 무엇을 적기 전에(이 파일은 맨 앞 앱 스크립트) 그대로의 모습을 잡아 둔다
  const stamp0 = _keepStampGet(), cur0 = {};
  KEEP_KEYS.forEach(k => { try { cur0[k] = localStorage.getItem(k); } catch (e) { cur0[k] = null; } });
  try {   // 설정값 · 녹화분 — 지금 있는 이 앱의 키 모두
    const raw = localStorage.__raw, P = APP_LS_PREFIX;
    for (let i = 0; raw && i < raw.length; i++) {
      const rk = raw.key(i) || '';
      if (!rk.startsWith(P)) continue;
      const k = rk.slice(P.length);
      if (!(k in cur0) && _keepWatch(k)) cur0[k] = raw.getItem(rk);
    }
  } catch (e) { /* 못 읽으면 자료(KEEP_KEYS)만 견준다 */ }
  let rows = null;
  try {
    rows = await Promise.race([_keepTx('readonly', st => st.getAll()),
      new Promise((res, rej) => setTimeout(() => rej(new Error('사본을 열지 못했습니다')), KEEP_OPEN_MS))]);
  } catch (e) { KEEP.off = true; KEEP.pend.clear(); return []; }
  const mir = new Map((rows || []).filter(r => r && typeof r.k === 'string' && _keepWatch(r.k)).map(r => [r.k, r]));
  const got = [];
  KEEP.hold = false;
  for (const k of new Set([...Object.keys(cur0), ...mir.keys()])) {
    const m = mir.get(k), s = +stamp0[k] || 0, c = k in cur0 ? cur0[k] : null;
    if (m && typeof m.v === 'string' && m.t > s && m.v !== c && !_keepEmpty(m.v)) {
      // 그사이 앱이 빈 기본값을 적었을 뿐이면 덮는다 — 사람이 새로 넣은 것은 건드리지 않는다.
      // 설정은 켤 때 없던 키면(c == null) 그사이 앱이 적은 것은 기본값이다 — 사본으로 덮는다.
      const now = localStorage.getItem(k);
      if (now === c || _keepEmpty(now) || (c == null && !KEEP_KEYS.includes(k))) {
        try { localStorage.setItem(k, m.v); got.push(k); continue; } catch (e) { /* 아직 꽉 참 — 사본은 그대로 둔다 */ }
      }
    }
    if (c == null && m && s >= m.t) { KEEP.pend.set(k, null); continue; }   // 지운 것 — 사본도 지운다
    const cur = localStorage.getItem(k);
    if (cur != null && (!m || m.v !== cur) && !KEEP.pend.has(k)) KEEP.pend.set(k, { k, v: cur, t: +_keepStampGet()[k] || Date.now() });
  }
  KEEP.restored = got;
  await _keepFlush();
  // 설정 · 녹화분을 되살렸으면 한 번 다시 연다(앱이 켤 때 읽어 둔 값이 바뀌었다). 알림은 다시 연 뒤에
  if (got.some(k => !KEEP_KEYS.includes(k)) && _keepReloadOnce(got)) return got;
  if (got.length) _keepAfterLoad(() => _keepRestoredUi(got));
  return got;
}
function _keepReloadOnce(got) {
  try {
    // 파일로 연 창(file://, 시험 환경)은 다시 열지 않는다 — 크롬이 새로 열 때 앞 문서의 쓰기를 가끔 잃어
    // 그때마다 되살리고 다시 열면 시험이 흔들린다. 값은 그대로 되살린다(실제 앱은 https · 앱 안 https://localhost).
    if (location.protocol === 'file:') return false;
    if (sessionStorage.getItem(KEEP_RELOAD)) return false;   // 이미 한 번 다시 열었다 — 되풀이하지 않는다
    sessionStorage.setItem(KEEP_RELOAD, JSON.stringify(got));
    location.reload();
    return true;
  } catch (e) { return false; }
}
// 다시 연 뒤 — 무엇을 되살렸는지 알린다
try {
  const r = sessionStorage.getItem(KEEP_RELOAD);
  if (r && r !== '1') { sessionStorage.setItem(KEEP_RELOAD, '1'); _keepAfterLoad(() => _keepRestoredUi(JSON.parse(r))); }
} catch (e) { /* 알림만 못 한다 */ }
function _keepAfterLoad(fn) {
  if (document.readyState === 'complete') setTimeout(fn, 0);
  else window.addEventListener('load', () => setTimeout(fn, 0), { once: true });
}
// 되살린 것 — 다시 그리고 알린다
function _keepRestoredUi(keys) {
  const n = (k, f) => { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) ? f(v) : 0; } catch (e) { return 0; } };
  const sum = (a, g) => a.reduce((x, y) => x + ((y && Array.isArray(y[g])) ? y[g].length : 0), 0);
  const parts = [];
  if (keys.includes('tpFolders')) parts.push(`포인트 ${n('tpFolders', a => sum(a, 'pts'))}개`);
  if (keys.includes('tpTrkFolders')) parts.push(`트랙 ${n('tpTrkFolders', a => sum(a, 'trks'))}개`);
  if (keys.includes('fplLib')) parts.push(`저장한 계획 ${n('fplLib', a => a.length)}개`);
  if (keys.includes('ftLog')) parts.push(`이착륙 기록 ${n('ftLog', a => a.length)}개`);
  if (keys.includes('customSids')) parts.push('사용자 절차');
  if (keys.includes('trkRecBackup')) parts.push('녹화 중이던 항적');
  const nSet = keys.filter(k => !KEEP_KEYS.includes(k) && !KEEP_EXTRA.includes(k)).length;
  if (nSet) parts.push(`설정 ${nSet}개`);
  try { if (typeof _tpRenderMapPoints === 'function') { _tpRenderMapPoints(); tpRenderTracks(); _tpRefresh(); } } catch (e) { /* 다음에 열 때 그린다 */ }
  if (typeof uiToast === 'function') uiToast(`기기 안 사본에서 되살렸습니다 — ${parts.join(' · ')}`, 'warn', 8000);
}
// 지워지지 않게 보호 — 지킬 자료가 있을 때만 청한다(파이어폭스는 묻는 창을 띄운다). 결과: true · false · null(알 수 없음)
// 지킬 자료 = 직접 만든 자료(KEEP_KEYS) 또는 받아 둔 차트(savedCharts — 가장 크고, 다시 받으려면 인터넷 · 시간이 든다).
// 차트를 받은 뒤에도 한 번 청한다(11-charts _saveChartEntries).
// 결과가 바뀌면 'keep:persist' 로 알린다(Track & Point 안내 줄)
async function appKeepPersist() {
  let r = null;
  try {
    const st = navigator.storage;
    if (st && st.persisted && st.persist) {
      if (await st.persisted()) r = true;
      else if (typeof consentOk === 'function' && !consentOk()) r = false;
      else if (!KEEP_KEYS.concat('savedCharts').some(k => !_keepEmpty(localStorage.getItem(k)))) r = false;
      else r = !!(await st.persist());
    }
  } catch (e) { r = null; }
  if (r !== KEEP.persisted) { KEEP.persisted = r; if (typeof appEmit === 'function') appEmit('keep:persist', r); }
  return r;
}
KEEP.ready = _keepStart();
try {
  // 앱을 닫거나 뒤로 보내는 순간 곧바로 적는다 — 휴대폰은 뒤로 보낸 앱을 알림 없이 끝내기도 한다(pagehide 가 안 온다)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') _keepFlush(); });
  window.addEventListener('pagehide', () => { _keepFlush(); });
  document.addEventListener('freeze', () => { _keepFlush(); });
} catch (e) { /* 알림을 못 받는 창 — 모아 둔 것은 잠시 뒤 쓴다 */ }
_keepAfterLoad(() => setTimeout(appKeepPersist, 3000));

// ── 한 번만 하는 정리(이사표) ───────────────────────────────────────────
// 없어진 기능이 남긴 값 지우기 같은 일은 켤 때마다 하지 않고, 차례 번호(migStep)를 적어 한 번만 한다.
// 새 정리는 맨 끝에 더한다(앞 것의 차례를 바꾸지 않는다). 사용자 자료를 바꾸는 정리는 넣지 않는다 —
// 옛 형식 자료(옛 백업 파일 · 공유받은 파일)는 읽는 곳에서 그때그때 새 형식으로 읽는다.
const APP_MIGRATIONS = [
  // 1 — 걷어 낸 기능의 켜짐 기록: 시뮬 조작부(simPanel) · 접근절차 픽스 층(appFixOn)
  () => { appStore.del('simPanel'); appStore.del('appFixOn'); },
];
(function appMigrate() {
  let done = 0;
  done = +appStore.str('migStep', '0') || 0;
  if (done >= APP_MIGRATIONS.length) return;
  for (let i = done; i < APP_MIGRATIONS.length; i++) {
    try { APP_MIGRATIONS[i](); } catch (e) { /* 정리 하나가 실패해도 다음으로 — 앱은 돈다 */ }
  }
  appStore.setStr('migStep', String(APP_MIGRATIONS.length));
})();
