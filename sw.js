// GPS 보조 항법장치 — Service Worker
// 버전을 올리면 캐시가 갱신됩니다
// 같은 주소(thdenfl-source.github.io)에 시뮬레이터 앱(shinesong)도 산다. 캐시는 주소(출처)
// 단위로 함께 쓰므로, 이 앱의 캐시에는 이 앱만의 이름(navaid-…)을 붙이고 지울 때도
// 제 이름의 것만 지운다 — 종전 'vfr-…' 이름은 두 앱이 같이 써서 서로의 캐시를 지웠다.
// 개발판(Map)은 앱 캐시 이름을 'navaid-app-' 으로 둔다 — 같은 주소의 배포판(sky-compass, 'skycompass-app-')과
// 서로의 앱 캐시를 지우지 않게. 지도 타일 캐시(navaid-tiles 등)는 함께 써도 된다.
const CACHE = 'navaid-app-v527';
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
  './vendor/maplibre-gl.js',
  './vendor/maplibre-gl.css',
  './vendor/jszip.min.js',
  './vendor/pdf.min.js',
  './vendor/qrcode.js',
  './vendor/jsQR.js',            // QR 읽기 — 받기 화면에서만 불러오지만 오프라인에서도 되게 미리 둔다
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
  './css/theme.css',
];

// 설치 시 핵심 파일 캐시 (HTTP 캐시 우회로 항상 최신본 저장)
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(CORE.map(u =>
        fetch(new Request(u, { cache: 'reload' }))
          .then(res => res && res.ok ? c.put(u, res) : null)
          .catch(() => null)
      )))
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
            // DEM 은 CORS 로 받아 그림을 읽는다 — 내용을 볼 수 있는 응답만 넣는다
            if (res && (tileKind !== 'dem' || res.ok)) c.put(e.request, res.clone());
            return res;
          });
          if (cached) { fresh.catch(() => null); return cached; }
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

  // 앱 파일: 네트워크 우선 → 실패 시 캐시 (index.html 업데이트가 즉시 반영됨)
  // cache:'no-cache' — 브라우저 HTTP 캐시를 그대로 믿지 않고 서버에 한 번 묻는다
  // (바뀌지 않았으면 304 로 가볍게 끝난다). GitHub Pages 는 파일마다 10분 캐시를
  // 걸어 두어, 이것이 없으면 배포 직후 새로고침해도 옛 화면이 나오고, 심하면
  // 새 index.html 에 옛 스크립트가 섞여 들어온다.
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then(res => {
        const clone = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
        return res;
      })
      .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});
