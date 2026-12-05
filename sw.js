// GPS 보조 항법장치 — Service Worker
// 버전을 올리면 캐시가 갱신됩니다
// 같은 주소(thdenfl-source.github.io)에 시뮬레이터 앱(shinesong)도 산다. 캐시는 주소(출처)
// 단위로 함께 쓰므로, 이 앱의 캐시에는 이 앱만의 이름(navaid-…)을 붙이고 지울 때도
// 제 이름의 것만 지운다 — 종전 'vfr-…' 이름은 두 앱이 같이 써서 서로의 캐시를 지웠다.
// 개발판(Map)은 앱 캐시 이름을 'navaid-app-' 으로 둔다 — 같은 주소의 배포판(sky-compass, 'skycompass-app-')과
// 서로의 앱 캐시를 지우지 않게. 지도 타일 캐시(navaid-tiles 등)는 함께 써도 된다.
const CACHE = 'navaid-app-v539';
const APP_PREFIX = 'navaid-app-';
const TILE_CACHE = { osm: 'navaid-tiles', sat: 'navaid-sat-tiles', dem: 'navaid-dem-tiles' };
const CORE  = [
  './index.html',
  './manifest.json',
  './privacy.html',
  './terms.html',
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
  './vendor/maplibre-gl.js',
  './vendor/maplibre-gl.css',
  './vendor/jszip.min.js',
  './vendor/pdf.min.js',
  './vendor/qrcode.js',
  './vendor/jsQR.js',
  './vendor/pdf.worker.min.js',
  // AIP 데이터 — 코드보다 먼저 로드된다
  './js/data/terminal-fixes.js',
  './js/data/ifr-fixes.js',
  './js/data/ifr-procedures.js',
  './js/data/airfield-info.js',
  './js/data/enr-vors.js',
  './js/data/loc-stations.js',
  './js/data/enr-routes.js',
  './js/data/airspace.js',
  './js/data/ndbs.js',
  './js/data/runways.js',
  './js/data/vfr-points.js',
  // 앱 코드 — index.html 에서 분리한 조각들(로드 순서 = 실행 순서)
  './js/00-app.js',
  './js/00-splash.js',
  './js/00-storage.js',
  './js/00-ui.js',
  './js/00-consent.js',
  './js/00-icons.js',
  './js/01-state.js',
  './js/01-events.js',
  './js/02-math.js',
  './js/03-pfd.js',
  './js/04-map.js',
  './js/05-gps.js',
  './js/06-nav.js',
  './js/07-sim.js',
  './js/08-ifrdb.js',
  './js/09-session.js',
  './js/09-cdu.js',
  './js/10-tools.js',
  './js/10-mapinfo.js',
  './js/10-notam.js',
  './js/10-geo.js',
  './js/10-mappanel.js',
  './js/11-charts.js',
  './js/11-chartcal.js',
  './js/11-chartgeo.js',
  './js/11-chartview.js',
  './js/11c-charts-relay.js',
  './js/12-assist.js',
  './js/12-layers.js',
  './js/12-design.js',
  './js/12-flight.js',
  './js/13-logbook.js',
  './js/13-trackpoint.js',
  './js/13-route.js',
  './js/13-data.js',
  './js/13-turn.js',
  './js/13-hazard.js',
  './js/13-ops.js',
  './js/13-vsd.js',
  './js/13-wind.js',
  './js/13-gpsalt.js',
  './js/13-search.js',
  './js/13-dataupd.js',
  './js/13-vfr.js',
  './js/13-tips.js',
  './data/updates.json',
  './js/13-polish.js',
  './js/14-navaid.js',
  './js/15-mapui.js',
  './js/16-iconui.js',
  './js/16-navauto.js',
  './js/16-radio.js',
  './js/17-ux.js',
  './js/18-design.js',
  './js/19-ptsym.js',
  './js/20-wx.js',
  './js/20-traffic.js',
  './js/20-ops2.js',
  './js/20-offline.js',
  './js/21-power.js',
  './js/21-share.js',
  './js/22-qr.js',
  './js/23-terrain.js',
  './js/23-logpdf.js',
  './js/23-help.js',
  './js/24-route.js',
  './js/24-sync.js',
  './js/25-polish.js',
  './js/26-rx.js',
  './js/26-dark.js',
  './js/26-credit.js',
  './js/27-tiles.js',
  './js/28-check.js',
  './js/29-fcst.js',
  './js/29-team.js',
  './js/29-native.js',
  './js/30-mapkind.js',
  './js/31-view3d.js',
  './js/32-smooth.js',
  './js/33-vflight.js',
  './css/base.css',
  './css/map.css',
  './css/cdu.css',
  './css/layout.css',
  './css/mapui.css',
  './css/ui.css',
  './css/theme.css',
];

// 설치 시 핵심 파일 캐시 (HTTP 캐시 우회로 항상 최신본 저장)
// 하나라도 못 받으면 설치를 실패시킨다(거절) — 그래야 옛 워커가 그대로 남아 온전한 옛 캐시를 쓴다.
// 종전에는 실패를 삼키고 skipWaiting 까지 해, 새 워커가 반쪽짜리 캐시로 자리를 잡고 activate 가
// 온전한 옛 캐시를 지웠다(배포 중 잠깐의 404 · 약한 회선 한 번에 오프라인 앱이 깨졌다).
// 모두 받은 뒤에야 캐시를 연다 — 실패한 설치가 빈/반쪽 캐시(새 번호)를 남겨 버전 표시를 속이지 않게.
function _coreGet(u, tries) {
  return fetch(new Request(u, { cache: 'reload' })).then(res => {
    if (!res || !res.ok) throw new Error(`${u} HTTP ${res ? res.status : '?'}`);
    return res;
  }).catch(err => (tries > 1 ? _coreGet(u, tries - 1) : Promise.reject(err)));
}
self.addEventListener('install', e => {
  e.waitUntil(
    Promise.all(CORE.map(u => _coreGet(u, 2).then(res => [u, res])))
      .then(got => caches.open(CACHE).then(c => Promise.all(got.map(([u, res]) => c.put(u, res)))))
      .then(() => self.skipWaiting())
  );
});

// 오래된 캐시 정리
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      // 지울 것은 이 앱의 옛 앱 캐시뿐이다. 지도 타일 캐시는 그대로 둔다(종전에는 올릴
      // 때마다 받아 둔 지도까지 지웠다). 다른 앱의 캐시에는 손대지 않는다.
      .then(keys => Promise.all(keys.filter(k => k.startsWith(APP_PREFIX) && k !== CACHE).map(k => caches.delete(k))))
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
  if (!d || d.type !== 'tileHosts' || !Array.isArray(d.hosts)) return;
  _tileHosts = d.hosts.filter(x => x && typeof x.p === 'string' && /^https:\/\/[^/]+\//.test(x.p)).slice(0, 4);
  caches.open(META_CACHE).then(c => c.put(HOSTS_REQ, new Response(JSON.stringify(_tileHosts), { headers: { 'Content-Type': 'application/json' } }))).catch(() => null);
});

// 지도 타일 캐시 크기 제한 — 지나가며 본 타일만 넣은 차례(오래된 것부터, FIFO)로 덜어 낸다. 타일은 볼 때마다
// 다시 넣으므로(아래 '뒤에서 새로 받기') 차례가 곧 '최근에 본 순'에 가깝다. 넣을 때마다 세지 않고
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
// 넣어도 되는 타일 응답인가 — 내용을 볼 수 있는(CORS) 응답은 2xx 만. 막힘(403) · 너무 많음(429) 타일을
// 받아 둔 지도로 남기지 않는다. no-cors(opaque) 응답은 상태를 알 수 없어 그대로 둔다(뒤에서 새로 받을 때
// 바뀐다) — 지도 층이 CORS 로 부르면 이 검사가 그대로 걸린다.
function _tileCacheable(res) { return !!res && (res.type === 'opaque' ? true : res.ok); }

// 앱 파일 캐시 열쇠 — 같은 출처 요청은 뒤의 ?…(캐시 피하기 꼬리: data/updates.json?t=…, points/…?_=…)를 떼고
// 둔다. 그대로 두면 부를 때마다 새 칸이 생겨 다시는 맞지 않는 채로 쌓였다.
function _appKey(u) { const x = new URL(u); x.search = ''; x.hash = ''; return x.href; }
// 핵심 파일(설치 때 한 벌로 받는 것) 열쇠 — 이것들은 돌면서 캐시에 다시 쓰지 않는다(아래 _appPut).
const CORE_KEYS = new Set(CORE.map(u => _appKey(new URL(u, self.location.href).href)));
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
  // 지금 판의 캐시를 먼저 본다(다른 앱 캐시와 섞이지 않게), 없으면 모든 캐시
  return caches.open(CACHE).then(c => c.match(key, { ignoreSearch: true })).catch(() => undefined)
    .then(r => r || caches.match(key, { ignoreSearch: true })).catch(() => undefined);
}
// 핵심 밖의 같은 출처 파일(points/… 등)만 돌면서 캐시에 넣는다 — 핵심 파일은 설치(install)가 한 벌로 넣은 것을
// 그대로 둔다. 뒤에서 하나씩 새로 쓰면 캐시가 반은 새것 · 반은 옛것이 된다. 새 판은 sw.js 의 CACHE 번호를
// 올려 새 워커가 한 벌을 통째로 받아 들인다.
function _appPut(e, key, isNav, res) {
  if (isNav || CORE_KEYS.has(key) || !res || !res.ok || res.type !== 'basic') return;
  const copy = res.clone();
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
      caches.open(TILE_CACHE[tileKind]).then(c =>
        c.match(e.request).then(own => own || caches.match(e.request)).then(cached => {
          const fresh = fetch(e.request).then(res => {
            if (_tileCacheable(res)) {
              const copy = res.clone();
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
    const cid = e.resultingClientId || '';
    const navKey = key.endsWith('/') ? key + 'index.html' : key;      // './' 로 열면 index.html
    e.respondWith(
      _appCached(navKey).then(cached => {
        const fb = () => (cached ? Promise.resolve(cached) : caches.match('./index.html').catch(() => undefined));
        const net = netGet();
        const viaNet = net.then(res => {
          if (res && res.ok) return ['net', res];
          if (cached) return ['cache', cached];
          return fb().then(r => (r ? ['cache', r] : ['net', res]));
        }, () => fb().then(r => (r ? ['cache', r] : ['net', Response.error()])));
        const race = cached
          ? Promise.race([viaNet, new Promise(r => setTimeout(() => r(['cache', cached]), APP_NET_TIMEOUT_MS))])
          : viaNet;
        return race.then(([src, res]) => {
          _navMark(cid, src);
          if (src === 'cache') _keep(e, net.catch(() => null));     // 늦게 온 응답은 쓰지 않는다(캐시에도 넣지 않는다)
          return res;
        });
      })
    );
    return;
  }
  const src = _navSrc.get(e.clientId || '');
  e.respondWith(
    _appCached(key).then(cached => {
      // 캐시에서 연 화면 — 받아 둔 것을 그대로(없는 것만 네트워크)
      if (src === 'cache' && cached) return cached;
      const fallback = () => cached || Response.error();
      return netGet().then(res => (res && (res.ok || !cached)) ? res : fallback(), fallback);
    })
  );
});
