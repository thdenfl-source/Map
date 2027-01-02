// GPS 보조 항법장치 — Service Worker
// 버전을 올리면 캐시가 갱신됩니다
// 같은 주소(thdenfl-source.github.io)에 시뮬레이터 앱(shinesong)도 산다. 캐시는 주소(출처)
// 단위로 함께 쓰므로, 이 앱의 캐시에는 이 앱만의 이름(navaid-…)을 붙이고 지울 때도
// 제 이름의 것만 지운다 — 종전 'vfr-…' 이름은 두 앱이 같이 써서 서로의 캐시를 지웠다.
// 앱 캐시 이름은 'navaid-app-' 이다 — 옛 배포판(sky-compass, 'skycompass-app-')이 같은 주소에 있던 때부터의 이름이다.
// 제 이름의 것만 지우므로 남의 캐시는 건드리지 않는다. 지도 타일 캐시(navaid-tiles 등)는 함께 써도 된다.
const CACHE = 'navaid-app-v576';
const APP_PREFIX = 'navaid-app-';
const TILE_CACHE = { osm: 'navaid-tiles', sat: 'navaid-sat-tiles', dem: 'navaid-dem-tiles' };
const CORE  = [
  './index.html',
  './manifest.json',
  './privacy.html',
  './terms.html',
  // 앱 코드(AIP 데이터 js/data 포함)는 한 파일로 묶어 읽는다(scripts/bundle.mjs · index.html 의 app:split 목록)
  './js/app.bundle.js',
  './data/updates.json',
  './css/base.css',
  './css/map.css',
  './css/cdu.css',
  './css/layout.css',
  './css/mapui.css',
  './css/ui.css',
  './css/features.css',
  './css/theme.css',
];
// 앱을 고쳐도 바뀌지 않는 파일(외부 라이브러리 사본 · 아이콘) — 앱 판(CACHE)과 따로 둔다.
// 종전에는 앱을 한 번 고칠 때마다 이것들(약 2.9MB)까지 통째로 다시 받았다. 이제는 내용이 바뀔 때만 받는다:
// STATIC_VER 는 이 파일들 내용의 지문이다 — 하나라도 바뀌면 tests/check-swver.mjs 가 알아채고
// (node scripts/verify.mjs 가 저절로 고쳐 쓴다) 새 이름의 캐시를 한 벌 받는다. 그대로면 설치 때 받은 것을 그대로 쓴다.
const STATIC_VER = 'bbdc00ab55';
const STATIC_PREFIX = APP_PREFIX.replace(/-app-$/, '-static-');
const STATIC_CACHE = STATIC_PREFIX + STATIC_VER;
const STATIC = [
  './icon.png',
  './icon-512.png',
  './icon.svg',
  './icon-maskable-192.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './shortcut-map.png',
  './shortcut-nrst.png',
  './shortcut-plan.png',
  // 외부 라이브러리 사본 — CDN 이 안 받아지면 앱이 통째로 죽으므로 직접 들고 있다
  './vendor/leaflet.js',
  './vendor/leaflet.css',
  './vendor/leaflet-velocity.min.js',
  './vendor/leaflet-velocity.min.css',
  // 3D 지도 · ZIP · PDF · QR 읽기는 처음 쓸 때 붙인다(js/00-app.js appVendor) — 오프라인에서도 되게 미리 둔다
  './vendor/maplibre-gl.mjs',
  './vendor/maplibre-gl-worker.mjs',
  './vendor/maplibre-gl.css',
  './vendor/jszip.min.js',
  './vendor/pdf.min.js',
  './vendor/qrcode.js',
  './vendor/jsQR.js',
  './vendor/pdf.worker.min.js',
];

// 설치 시 핵심 파일 캐시 (HTTP 캐시 우회로 항상 최신본 저장)
// 하나라도 못 받으면 설치를 실패시킨다(거절) — 그래야 옛 워커가 그대로 남아 온전한 옛 캐시를 쓴다.
// 종전에는 실패를 삼키고 skipWaiting 까지 해, 새 워커가 반쪽짜리 캐시로 자리를 잡고 activate 가
// 온전한 옛 캐시를 지웠다(배포 중 잠깐의 404 · 약한 회선 한 번에 오프라인 앱이 깨졌다).
// 모두 받은 뒤에야 캐시를 연다 — 실패한 설치가 빈/반쪽 캐시(새 번호)를 남겨 버전 표시를 속이지 않게.
// 돌려보낸(리디렉트) 끝에 받은 응답은 깨끗한 새 응답으로 바꿔 둔다.
//   Cloudflare(workers.dev)는 /index.html 을 / 로 돌려보낸다(307). 따라가 받은 응답(redirected)을 화면 열기(navigate)에
//   내놓으면 크롬이 거절해(ERR_FAILED · '사이트에 연결할 수 없음') 설치한 앱(start_url ./index.html)이 켜지지 않았다.
function _plain(res) {
  if (!res || !res.redirected) return res;
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers });
}
function _coreGet(u, tries) {
  return fetch(new Request(u, { cache: 'reload' })).then(res => {
    if (!res || !res.ok) throw new Error(`${u} HTTP ${res ? res.status : '?'}`);
    return _plain(res);
  }).catch(err => (tries > 1 ? _coreGet(u, tries - 1) : Promise.reject(err)));
}
// 바뀌지 않는 파일(STATIC)은 이미 같은 이름의 캐시에 있으면 받지 않는다 — 없는 것만 받는다.
// 그 캐시는 내용이 같을 때만 이름이 같으므로, 옛 워커가 쓰는 중에 채워도 옛 워커가 보는 것과 다르지 않다.
// withCore=false — 바뀌지 않는 파일(STATIC) 가운데 없는 것만 받는다(앱 판 한 벌은 그대로 둔다)
function _fill(withCore = true) {
  return caches.open(STATIC_CACHE).then(sc => Promise.all([
    Promise.all((withCore ? CORE : []).map(u => _coreGet(u, 2).then(res => [u, res]))),
    Promise.all(STATIC.map(u => sc.match(u).then(hit => (hit ? null : _coreGet(u, 2).then(res => [u, res]))))),
  ]).then(([core, stat]) => Promise.all([
    core.length ? caches.open(CACHE).then(c => Promise.all(core.map(([u, res]) => c.put(u, res)))) : null,
    Promise.all(stat.filter(Boolean).map(([u, res]) => sc.put(u, res))),
  ])));
}
// 날고 있는 화면이 있으면 새 판으로 바로 바꾸지 않는다(기다림) — 바꾸면 옛 캐시를 지워(activate) 비행 중에 늦게
// 불러오는 파일이 새 판 것으로 섞이고, 바다 위(오프라인)에서는 옛 화면이 쓸 파일이 없어진다.
// 화면마다 '날고 있나'를 물어(20-ops2 가 답한다 — 1.5초 안에 답이 없으면 날지 않는 것으로) 모두 아니면 곧장 바꾼다.
// 기다리는 새 판은 착륙한 뒤 화면이 'skip' 을 보내거나, 화면을 모두 닫았다 다시 열면 자리를 잡는다.
// 처음 설치(옛 워커 없음)는 묻지 않는다.
function _anyFlying() {
  if (!self.registration || !self.registration.active || typeof MessageChannel === 'undefined') return Promise.resolve(false);
  return self.clients.matchAll({ type: 'window' }).then(cs => Promise.all(cs.map(c => new Promise(res => {
    const ch = new MessageChannel(), tm = setTimeout(() => res(false), 1500);
    ch.port1.onmessage = ev => { clearTimeout(tm); res(!!(ev.data && ev.data.flying)); };
    try { c.postMessage({ type: 'flying?' }, [ch.port2]); } catch (err) { clearTimeout(tm); res(false); }
  })))).then(a => a.some(Boolean), () => false);
}
self.addEventListener('install', e => {
  e.waitUntil(_fill().then(_anyFlying).then(f => (f ? null : self.skipWaiting())));
});

// ── 남이 지운 캐시 다시 채우기 ────────────────────────────────────────
// 같은 주소(thdenfl-source.github.io)의 다른 앱 — 시뮬레이터(shinesong)의 워커는 새 판으로 올릴 때
// 제 것이 아닌 캐시를 모두 지운다(이 앱의 앱 파일 · 라이브러리 캐시까지). 이 워커는 그대로 남아 화면을
// 맡지만 받아 둔 것이 없어, 다음에 오프라인으로 켜면 브라우저의 '인터넷 없음' 화면이 뜬다
// (안드로이드 홈 화면 앱에서 실제로 그랬다 — 온라인에서는 멀쩡해 보여 알아채기 어렵다).
// 그래서 화면을 열 때와 앱이 알릴 때(앞으로 돌아올 때 — 20-ops2) 한 벌이 온전한지 보고(_need), 비었으면
// 설치 때처럼 다시 받는다(_fill — 하나라도 못 받으면 넣지 않고 다음 차례에 다시).
// 보기는 매번 한다(파일 34개를 캐시에서 찾아보는 일이라 가볍다 — 지워지는 때를 알 수 없다).
// 다시 받기가 실패했으면(오프라인 · 약한 회선) HEAL_EVERY_MS 동안은 다시 받지 않는다(앱이 force 로 부르면 곧장).
// 답이 오지 않는 회선(신호 약한 비행 중)에서 끝없이 붙들지 않게 — 이만큼 지나면 이번 차례는 접는다
// (받던 것은 넣지 않는다 — _fill 은 모두 받은 뒤에야 넣는다). 다음 차례에 다시 본다.
const HEAL_EVERY_MS = 30 * 1000, HEAL_LIMIT_MS = 90 * 1000;
let _healP = null, _healFailAt = 0;
// 무엇이 비었나 — 앱 판 한 벌은 index.html 이 없으면(캐시째 지워졌으면) 통째로, 바뀌지 않는 파일은 없는 것만.
// (앱 판 한 벌은 설치가 통째로 넣고 돌면서는 고쳐 쓰지 않는다 — 몇 개만 빈 채로 섞어 채우지 않는다)
function _need() {
  return Promise.all([caches.open(CACHE), caches.open(STATIC_CACHE)]).then(([c, sc]) => Promise.all([
    c.match('./index.html'), Promise.all(STATIC.map(u => sc.match(u))),
  ])).then(([idx, st]) => ({ core: !idx, stat: !st.every(Boolean) }));
}
function _heal(force) {
  if (_healP) return _healP;
  const retry = force || Date.now() - _healFailAt >= HEAL_EVERY_MS;
  let tm = null;
  const limit = new Promise(r => { tm = setTimeout(() => { _healFailAt = Date.now(); r(false); }, HEAL_LIMIT_MS); });
  const fill = n => _fill(n.core).then(() => true, () => { _healFailAt = Date.now(); return false; });
  _healP = Promise.race([_need().then(n => (!(n.core || n.stat) || !retry ? false : fill(n))).catch(() => false), limit])
    .then(r => { clearTimeout(tm); _healP = null; return r; });
  return _healP;
}

// 오래된 캐시 정리
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      // 지울 것은 이 앱의 옛 앱 캐시 · 옛 바뀌지 않는 파일 캐시뿐이다. 지도 타일 캐시는 그대로 둔다(종전에는 올릴
      // 때마다 받아 둔 지도까지 지웠다). 다른 앱의 캐시에는 손대지 않는다.
      .then(keys => Promise.all(keys.filter(k => (k.startsWith(APP_PREFIX) && k !== CACHE) || (k.startsWith(STATIC_PREFIX) && k !== STATIC_CACHE)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 사용자가 직접 입력한 지도 공급처(27-tiles) — 앱이 주소 앞부분을 알려 준다. 워커가 다시 떠도
// 잊지 않게 작은 캐시에 적어 둔다(앱 파일 캐시와 이름이 달라 버전을 올려도 지워지지 않는다).
const META_CACHE = 'navaid-meta', HOSTS_REQ = './__tile_hosts';
let _tileHosts = [];
caches.open(META_CACHE).then(c => c.match(HOSTS_REQ)).then(r => r && r.json()).then(h => { if (Array.isArray(h)) _tileHosts = h; }).catch(() => null);
function _tileHostKind(url) {
  const h = _tileHosts.find(x => x && x.p && url.startsWith(x.p));
  return h ? (h.k === 'sat' ? 'sat' : 'osm') : null;
}
self.addEventListener('message', e => {
  const d = e.data;
  if (d && d.type === 'skip') { self.skipWaiting(); return; }     // 착륙한 화면이 기다리던 새 판을 들인다
  if (d && d.type === 'heal') { const p = _heal(!!d.force); try { e.waitUntil(p); } catch (err) { /* 끝난 이벤트 */ } return; }
  if (!d || d.type !== 'tileHosts' || !Array.isArray(d.hosts)) return;
  _tileHosts = d.hosts.filter(x => x && typeof x.p === 'string' && /^https:\/\/[^/]+\//.test(x.p)).slice(0, 4);
  caches.open(META_CACHE).then(c => c.put(HOSTS_REQ, new Response(JSON.stringify(_tileHosts), { headers: { 'Content-Type': 'application/json' } }))).catch(() => null);
});

// 지도 타일 캐시 크기 제한 — 지나가며 본 타일만 넣은 차례(오래된 것부터, FIFO)로 덜어 낸다. 타일은 새로 받을 때
// 다시 넣으므로(아래 TILE_FRESH_MS) 차례가 곧 '마지막으로 받은 순'이다. 넣을 때마다 세지 않고
// TILE_TRIM_EVERY 장마다 한 번(워커가 새로 뜬 뒤 첫 장에도 한 번) 센다.
// '경로 지도 받기'로 받은 지역의 타일은 덜어 내지 않는다 — 앱(13-data.js tilePinsSync)이 받아 둔 지역들의 타일
// 목록을 META_CACHE 의 '…/__tile_pins' 에 적어 두고, 여기서는 그 목록에 없는 타일만 센다 · 지운다.
// (종전에는 받아 둔 지역도 함께 세어, 경로 두 개쯤 받으면 먼저 받은 지역이 지워졌다 — 지역은 40곳까지 둔다.)
// 지역을 지우면 앱이 목록에서 빼므로, 그 타일은 다시 지나가며 본 타일처럼 덜어 낼 수 있게 된다.
const TILE_MAX = { osm: 6000, sat: 4000, dem: 2000 };
const TILE_TRIM_EVERY = 100;
const _tilePuts = {}, _tileTrimming = {};
// 받아 둔 지역의 타일 주소 모음 — { areas: [{ k: 'osm'|'sat', tpl: 'https://…/{z}/{x}/{y}.png', t: 'z/x/y,z/x/y,…' }] }
// tpl 을 바꾸는 법은 앱의 tileUrlFrom(27-tiles.js)과 같다.
function _tilePinUrl(tpl, z, x, y) {
  return tpl.replace('{z}', z).replace('{x}', x).replace('{-y}', (1 << z) - 1 - y).replace('{y}', y);
}
// 타일 캐시는 같은 주소의 개발판(Map)과 함께 쓰므로, 두 앱이 각자 적은 목록(…/__tile_pins)을 모두 합쳐 지킨다.
function _tilePins(kind) {
  const set = new Set();
  const add = j => (j && Array.isArray(j.areas) ? j.areas : []).forEach(a => {
    if (!a || a.k !== kind || typeof a.tpl !== 'string' || typeof a.t !== 'string') return;
    a.t.split(',').forEach(s => { const p = s.split('/'); if (p.length === 3) set.add(_tilePinUrl(a.tpl, +p[0], +p[1], +p[2])); });
  });
  return caches.open(META_CACHE).then(c => c.keys().then(ks => Promise.all(
    ks.filter(k => /\/__tile_pins$/.test(k.url)).map(k => c.match(k).then(r => (r ? r.json() : null)).then(add).catch(() => null))
  ))).catch(() => null).then(() => set);
}
function _tileTrim(kind) {
  const n = _tilePuts[kind];
  _tilePuts[kind] = (n == null ? TILE_TRIM_EVERY : n) + 1;
  if (_tilePuts[kind] <= TILE_TRIM_EVERY || _tileTrimming[kind]) return Promise.resolve();
  _tilePuts[kind] = 0; _tileTrimming[kind] = true;
  const max = TILE_MAX[kind];
  return caches.open(TILE_CACHE[kind])
    .then(c => c.keys().then(ks => {
      if (ks.length <= max) return null;           // 모두 합쳐도 한도 아래면 목록을 읽을 것도 없다
      return _tilePins(kind).then(pins => {
        const loose = ks.filter(k => !pins.has(k.url));
        // 넘치면 한도의 90% 까지 덜어 다음 몇 장마다 또 지우지 않게 한다
        if (loose.length <= max) return null;
        return Promise.all(loose.slice(0, loose.length - Math.floor(max * 0.9)).map(k => c.delete(k)));
      });
    }))
    .catch(() => null)
    .then(() => { _tileTrimming[kind] = false; });
}
// 받아 둔 타일을 다시 받는 주기 — 받아 둔 타일은 캐시에서 바로 내고, 마지막으로 받은 지 이만큼 지난 것만 뒤에서
// 한 번 새로 받는다(종전에는 볼 때마다 뒤에서 새로 받아, 같은 타일을 하루에도 수십 번 받았다).
// 높이(dem) 타일은 바뀌지 않으므로 다시 받지 않는다.
const TILE_FRESH_MS = { osm: 7 * 864e5, sat: 30 * 864e5, dem: Infinity };
// 타일마다 마지막으로 받은 날(1970-01-01 부터 센 날수) — 워커가 다시 떠도 잊지 않게 META_CACHE 에 묶어 적는다.
// 적힌 것이 없는 타일(이 기능 전에 받은 것 · 적기 전에 워커가 멈춘 것)은 한 번 새로 받고 적는다.
// 같은 주소의 개발판(Map)과 타일 캐시는 함께 쓰지만 이 목록은 앱마다 따로 둔다(주소가 './' 기준이다).
// 쓰기는 1분에 한 번까지 — 목록이 커지면(최대 12,000개 · 약 0.8MB) 비행 중 타일이 들어오는 동안 5초마다 통째로 쓰던 것을 줄였다.
const TILE_AGE_REQ = './__tile_age', TILE_AGE_MAX = 12000, TILE_AGE_SAVE_MS = 60000;
const _tileAt = new Map();
let _tileAtSaveT = 0;
const _tileAtReady = caches.open(META_CACHE).then(c => c.match(TILE_AGE_REQ)).then(r => r && r.json()).then(j => {
  (j && Array.isArray(j.t) ? j.t : []).forEach(a => { if (Array.isArray(a) && typeof a[0] === 'string' && !_tileAt.has(a[0])) _tileAt.set(a[0], +a[1] || 0); });
}).catch(() => null);
const _tileDay = () => Math.floor(Date.now() / 864e5);
function _tileStale(kind, url) {
  const ms = TILE_FRESH_MS[kind];
  if (!(ms < Infinity)) return false;
  const d = _tileAt.get(url);
  return d == null || (_tileDay() - d) * 864e5 >= ms;
}
// 받은 날을 적는다 — 적을 때마다 쓰지 않고 TILE_AGE_SAVE_MS 동안 모아 한 번 쓴다(지도를 끄는 사이 워커가
// 멈춰 못 쓰면 그 타일은 다음에 한 번 더 받을 뿐이다). 날이 그대로인 타일은 다시 적지 않는다.
function _tileMark(url) {
  const day = _tileDay();
  if (_tileAt.get(url) === day) return;                 // 오늘 이미 적었다 — 쓸 것이 없다
  _tileAt.delete(url); _tileAt.set(url, day);
  while (_tileAt.size > TILE_AGE_MAX) _tileAt.delete(_tileAt.keys().next().value);
  if (_tileAtSaveT) return;
  _tileAtSaveT = setTimeout(() => {
    _tileAtSaveT = 0;
    const body = JSON.stringify({ v: 1, t: [..._tileAt] });
    caches.open(META_CACHE).then(c => c.put(TILE_AGE_REQ, new Response(body, { headers: { 'Content-Type': 'application/json' } }))).catch(() => null);
  }, TILE_AGE_SAVE_MS);
}
// 넣어도 되는 타일 응답인가 — 내용을 볼 수 있는(CORS) 응답은 2xx 만. 막힘(403) · 너무 많음(429) 타일을
// 받아 둔 지도로 남기지 않는다. no-cors(opaque) 응답은 상태를 알 수 없어 그대로 둔다(뒤에서 새로 받을 때
// 바뀐다) — 지도 층이 CORS 로 부르면 이 검사가 그대로 걸린다.
function _tileCacheable(res) { return !!res && (res.type === 'opaque' ? true : res.ok); }

// 앱 파일 캐시 열쇠 — 같은 출처 요청은 뒤의 ?…(캐시 피하기 꼬리: data/updates.json?t=…, points/…?_=…)를 떼고
// 둔다. 그대로 두면 부를 때마다 새 칸이 생겨 다시는 맞지 않는 채로 쌓였다.
function _appKey(u) { const x = new URL(u); x.search = ''; x.hash = ''; return x.href; }
// 핵심 파일(설치 때 한 벌로 받는 것) 열쇠 — 이것들은 돌면서 캐시에 다시 쓰지 않는다(아래 _appPut).
const CORE_KEYS = new Set(CORE.concat(STATIC).map(u => _appKey(new URL(u, self.location.href).href)));
const STATIC_KEYS = new Set(STATIC.map(u => _appKey(new URL(u, self.location.href).href)));
// 약한 회선에서 앱이 켜지다 멈추지 않게 — 화면 열기(index.html)만 이만큼 기다리고, 답이 없으면 받아 둔 것을 내놓는다.
const APP_NET_TIMEOUT_MS = 3000;
// 응답을 내준 뒤에도 캐시 쓰기를 마칠 때까지 워커를 붙잡아 둔다(이미 끝난 이벤트면 조용히 넘어간다)
function _keep(e, p) { try { e.waitUntil(p); } catch (err) { /* 이벤트가 끝났다 */ } return p; }

// 한 번 화면을 열 때(한 클라이언트) 받는 앱 파일은 한 벌이어야 한다 — 새 index.html 에 옛 스크립트가,
// 또는 옛 index.html 에 새 스크립트가 섞이면 엉뚱한 오류로 죽는다(종전에는 3초 경주를 파일마다 해서
// 느린 파일 하나만 옛것으로 나왔다). 그래서
//   · 화면 열기(navigate)가 캐시에서 나갔으면 그 화면의 앱 파일은 모두 캐시에서(없을 때만 네트워크)
//   · 네트워크에서 나갔으면 그 화면의 앱 파일은 모두 네트워크에서(기다림 한도 없이), 못 받을 때만 캐시
// 클라이언트(화면) 번호 → 'cache' | 'net'. 워커가 다시 뜨면 잊는다 — 모르는 화면은 네트워크 먼저(못 받으면 캐시).
const _navSrc = new Map();
const NAV_SRC_MAX = 30;
function _navMark(id, src) {
  if (!id) return;
  _navSrc.delete(id); _navSrc.set(id, src);
  while (_navSrc.size > NAV_SRC_MAX) _navSrc.delete(_navSrc.keys().next().value);
}
function _appCached(key) {
  // 지금 판의 캐시 · 바뀌지 않는 파일 캐시를 먼저 본다(다른 앱 캐시와 섞이지 않게), 없으면 모든 캐시
  return caches.open(CACHE).then(c => c.match(key, { ignoreSearch: true })).catch(() => undefined)
    .then(r => r || caches.open(STATIC_CACHE).then(c => c.match(key, { ignoreSearch: true }))).catch(() => undefined)
    .then(r => r || caches.match(key, { ignoreSearch: true })).catch(() => undefined);
}
// 핵심 밖의 같은 출처 파일(points/… 등)만 돌면서 캐시에 넣는다 — 핵심 파일은 설치(install)가 한 벌로 넣은 것을
// 그대로 둔다. 뒤에서 하나씩 새로 쓰면 캐시가 반은 새것 · 반은 옛것이 된다. 새 판은 sw.js 의 CACHE 번호를
// 올려 새 워커가 한 벌을 통째로 받아 들인다.
function _appPut(e, key, isNav, res) {
  if (isNav || CORE_KEYS.has(key) || !res || !res.ok || res.type !== 'basic') return;
  const copy = _plain(res.clone());
  _keep(e, caches.open(CACHE).then(c => c.put(key, copy)).catch(() => null));
}

// 네트워크 우선 → 실패 시 캐시 (Leaflet 타일은 네트워크 필요)
self.addEventListener('fetch', e => {
  // GET 외(POST 등)는 SW가 관여하지 않음
  if (e.request.method !== 'GET') return;
  const url = e.request.url;

  // 지도 타일: 캐시 우선. 이 앱 캐시에 없으면 예전 이름('vfr-…')으로 받아 둔 것도
  // 찾아 쓴다(caches.match 는 모든 캐시를 본다) — 이름을 바꿨다고 받아 둔 지도를 잃지 않게.
  const tileKind = url.includes('tile.openstreetmap.org') ? 'osm'
                 : url.includes('arcgisonline.com') ? 'sat'
                 : url.includes('api.vworld.kr/req/wmts/') ? (/\/(Satellite|Hybrid)\//.test(url) ? 'sat' : 'osm')
                 : url.includes('elevation-tiles-prod') ? 'dem' : _tileHostKind(url);
  if (tileKind) {
    e.respondWith(
      Promise.all([caches.open(TILE_CACHE[tileKind]), _tileAtReady]).then(([c]) =>
        c.match(e.request).then(own => own || caches.match(e.request)).then(cached => {
          // 받아 둔 지 오래지 않으면 캐시만 쓴다 — 네트워크에 묻지 않는다
          if (cached && !_tileStale(tileKind, url)) return cached;
          const fresh = fetch(e.request).then(res => {
            if (_tileCacheable(res)) {
              const copy = res.clone();
              _tileMark(url);
              _keep(e, c.put(e.request, copy).then(() => _tileTrim(tileKind)).catch(() => null));
            }
            // 받아 둔 것이 있는데 새로 받은 것이 오류면 받아 둔 것을 쓴다
            return (!res.ok && res.type !== 'opaque' && cached) ? cached : res;
          });
          if (cached) { _keep(e, fresh.catch(() => null)); return cached; }
          return fresh;
        })
      )
    );
    return;
  }

  // 여기부터는 우리 앱 파일 이야기다. 남의 출처(eAIP 차트 등)는 손대지 않는다.
  // 종전에는 모든 GET 을 가로챘는데 그 탓에 두 가지가 망가졌다.
  //   · 교차 출처 응답을 앱 캐시에 넣어, no-cors 로 받은 opaque 응답이 뒤이은
  //     cors 요청에 그대로 나갔다 ("Response served by service worker is opaque")
  //   · 실패하면 index.html 을 돌려줘, 차트 PDF 자리에 앱 HTML 이 들어갔다
  if (new URL(url).origin !== self.location.origin) return;
  // 앱 중계(worker/index.js — 같은 출처의 /relay/…)는 늘 네트워크로 — 받아 두지 않는다
  if (new URL(url).pathname.startsWith('/relay/')) return;

  // 앱 파일
  // cache:'no-cache' — 브라우저 HTTP 캐시를 그대로 믿지 않고 서버에 한 번 묻는다
  // (바뀌지 않았으면 304 로 가볍게 끝난다). GitHub Pages 는 파일마다 10분 캐시를
  // 걸어 두어, 이것이 없으면 배포 직후 새로고침해도 옛 화면이 나온다.
  //   · 정상(2xx) 응답만 쓴다 — 배포 중 잠깐의 404 · 503 이면 받아 둔 사본을 내놓는다.
  //   · 화면 열기만 APP_NET_TIMEOUT_MS 를 기다리고, 그 화면이 어디서 왔는지(캐시 · 네트워크)를 적어
  //     그 화면의 다른 앱 파일도 같은 곳에서 준다(위 _navSrc).
  //   · 없을 때 index.html 로 대신하는 것은 화면 열기(navigate)뿐이다 — 스크립트 · JSON 자리에
  //     HTML 이 들어가면 엉뚱한 구문 오류로 죽는다.
  const key = _appKey(url);
  const isNav = e.request.mode === 'navigate';
  const netGet = () => fetch(e.request, { cache: 'no-cache' }).then(res => { _appPut(e, key, isNav, res); return res; });
  if (isNav) {
    _keep(e, _heal());   // 다른 앱이 지웠으면 다시 받아 둔다(위 '남이 지운 캐시 다시 채우기')
    const cid = e.resultingClientId || '';
    const navKey = key.endsWith('/') ? key + 'index.html' : key;      // './' 로 열면 index.html
    e.respondWith(
      _appCached(navKey).then(cached => {
        const fb = () => (cached ? Promise.resolve(cached) : caches.match('./index.html').catch(() => undefined));
        const net = netGet();
        const viaNet = net.then(res => {
          // 서버가 돌려보냈다(/index.html → /) — 그대로 내주면 브라우저가 새 주소로 다시 연다
          if (res && (res.ok || res.type === 'opaqueredirect')) return ['net', res];
          if (cached) return ['cache', cached];
          return fb().then(r => (r ? ['cache', r] : ['net', res]));
        }, () => fb().then(r => (r ? ['cache', r] : ['net', Response.error()])));
        const race = cached
          ? Promise.race([viaNet, new Promise(r => setTimeout(() => r(['cache', cached]), APP_NET_TIMEOUT_MS))])
          : viaNet;
        return race.then(([src, res]) => {
          _navMark(cid, src);
          if (src === 'cache') _keep(e, net.catch(() => null));     // 늦게 온 응답은 쓰지 않는다(캐시에도 넣지 않는다)
          return _plain(res);                                        // 예전 판이 넣어 둔 돌려보낸 응답도 깨끗하게
        });
      })
    );
    return;
  }
  const src = _navSrc.get(e.clientId || '');
  // 라이브러리 · 아이콘(STATIC)은 내용이 같을 때만 캐시 이름이 같다 — 받아 둔 것이 곧 지금 판이라 늘 캐시 먼저.
  // 종전에는 워커가 다시 떠 '이 화면이 어디서 왔나'(_navSrc · 메모리)를 잊으면 받아 둔 PDF · 3D 라이브러리도
  // 네트워크를 한없이 기다려, 약한 회선에서 차트 · 3D 가 열리지 않았다.
  if (STATIC_KEYS.has(key)) {
    e.respondWith(caches.open(STATIC_CACHE).then(c => c.match(key, { ignoreSearch: true })).catch(() => undefined)
      .then(hit => hit || _appCached(key).then(cached => netGet().then(res => (res && (res.ok || !cached)) ? res : (cached || res), () => cached || Response.error()))));
    return;
  }
  e.respondWith(
    _appCached(key).then(cached => {
      // 캐시에서 연 화면 — 받아 둔 것을 그대로(없는 것만 네트워크)
      if (src === 'cache' && cached) return cached;
      const fallback = () => cached || Response.error();
      const net = netGet().then(res => (res && (res.ok || !cached)) ? res : fallback(), fallback);
      // 화면이 어디서 왔는지 모르면(워커가 다시 떴다) — 받아 둔 것이 있을 때 화면 열기와 같은 시간만 기다린다
      if (!cached || src === 'net') return net;
      return Promise.race([net, new Promise(r => setTimeout(() => r(cached), APP_NET_TIMEOUT_MS))]);
    })
  );
});
