// ─────────────────────────────────────────────────────────────
// 04-map.js — 2D 지도 · 3D 지형
// index.html 에서 분리한 조각. 클래식 스크립트라 전역 스코프를 공유하므로
// 로드 순서가 곧 실행 순서다. 순서를 바꾸면 동작이 달라진다.
// ─────────────────────────────────────────────────────────────
// ══════════════════════════════════════════════════════
// MAP
// ══════════════════════════════════════════════════════
// 출처 표기는 26-credit.js 가 지도 왼쪽 아래 한 줄로 보인다(타일 · 자료마다 사용 조건)
// 아래 두 주소는 기본값 — 지도 공급처 설정(27-tiles)이 고른 공급처로 바꿔 끼운다
const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19, attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'});
const satLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {maxZoom:19, attribution:'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'});
let currentLayer = 'sat';
const leafMap = L.map('map',{center:[37.3895,126.6550],zoom:12,zoomControl:false,attributionControl:false});
// 확대·축소 버튼과 축척 막대는 두지 않는다.
// 손가락 두 개로 벌리고 오므리는 것이 지도를 키우고 줄이는 자연스러운 길이고,
// 축척은 항법에 쓰는 값이 아니라 지도가 얼마나 확대돼 있는지를 알려 줄 뿐이다.
// 화면 네 귀퉁이는 좁다 — 늘 떠 있어야 하는 것(좌표·GPS 상태)에 내준다.
satLayer.addTo(leafMap);


// ── 단일 공항 마스터 데이터 ──
// WX_AIRPORTS, APT_LATLNG, APT_NAME 모두 여기서 파생
const AIRPORTS_KR = [
  { icao:'RKSI', name:'인천',  lat:37.4603, lon:126.4400 },
  { icao:'RKSS', name:'김포',  lat:37.5581, lon:126.7911 },
  { icao:'RKPK', name:'김해',  lat:35.1786, lon:128.9389 },
  { icao:'RKPC', name:'제주',  lat:33.5108, lon:126.4947 },
  { icao:'RKTU', name:'청주',  lat:36.7186, lon:127.4989 },
  { icao:'RKJJ', name:'광주',  lat:35.1231, lon:126.8092 },
  { icao:'RKJK', name:'군산',  lat:35.9039, lon:126.6158 },
  { icao:'RKJY', name:'여수',  lat:34.8423, lon:127.6170 },
  { icao:'RKJB', name:'무안',  lat:34.9914, lon:126.3829 },
  { icao:'RKPS', name:'사천',  lat:35.0886, lon:128.0703 },
  { icao:'RKTH', name:'포항',  lat:35.9878, lon:129.4201 },
  { icao:'RKPU', name:'울산',  lat:35.5934, lon:129.3520 },
  { icao:'RKTN', name:'대구',  lat:35.8939, lon:128.6586 },
  { icao:'RKNN', name:'강릉',  lat:37.7537, lon:128.9437 },
  { icao:'RKNY', name:'양양',  lat:38.0611, lon:128.6689 },
  { icao:'RKNS', name:'속초',  lat:38.1427, lon:128.5986 },
  { icao:'RKSM', name:'성남',  lat:37.4458, lon:127.1142 },
  { icao:'RKSW', name:'수원',  lat:37.2394, lon:127.0070 },
  { icao:'RKSO', name:'오산',  lat:37.0911, lon:127.0300 },
  { icao:'RKNW', name:'원주',  lat:37.4381, lon:127.9603 },
  { icao:'RKTY', name:'예천',  lat:36.6319, lon:128.3519 },
  { icao:'RKTI', name:'중원',  lat:37.0295, lon:127.8862 },
  { icao:'RKTL', name:'울진',  lat:36.7769, lon:129.4617 },
  // 이천의 ICAO는 RKRN이다. RKUC는 조치원 — 좌표(37.20N/127.47E)와 AIRFIELD_INFO의
  // 코드 체계(이천 'RN' / 조치원 'UC') 두 곳이 모두 이천임을 가리켜 ICAO를 바로잡았다.
  { icao:'RKRN', name:'이천',  lat:37.2011, lon:127.4719 },
  { icao:'RKPD', name:'정석',  lat:33.3983, lon:126.7131 },
  { icao:'RKSG', name:'평택',  lat:36.9600, lon:127.0333 },
  // 서산은 AIP AD 2 차트로 ARP를 아직 대조하지 못했다(공개 위치값).
  { icao:'RKTP', name:'서산',  lat:36.7039, lon:126.4861 },
  // 태안 ARP — 한서대학교 태안비행장 비행절차(2025-09-01) 제2장 제1절 7항
  //   N 36°35.63′ / E 126°17.80′
  // 검증: 활주로 시단 두 점(RWY34 N36°35.36′ E126°17.99′, RWY16 N36°35.91′ E126°17.59′)
  //       사이 거리 1180m = 문서의 활주로 길이, 진방위 329.7°+자편차 = 338° = 문서 방향.
  { icao:'RKTA', name:'태안',  lat:36.5938, lon:126.2967 },
];

// ── 공항 목록 단일 소스 ──
// 과거에 AIRPORTS(15개)와 AIRPORTS_KR(26개)이 따로 있어 6개 공항 좌표가 어긋나 있었고,
// 사천이 RKTL(실제 울진), 울산이 RKDU(존재하지 않는 코드)로 잘못 들어가 있었다.
// 이제 AIRPORTS_KR만 유지하고 나머지는 전부 여기서 파생한다.
const AIRPORTS = AIRPORTS_KR.map(a => ({ ident: a.icao, name: a.name, lat: a.lat, lon: a.lon }));
// 비행계획 화면의 빠른 추가 버튼(표시 순서) — 좌표·명칭은 위 단일 소스에서 조회
const FP_PRESET_ICAOS = ['RKSI','RKSS','RKPK','RKPC','RKTU','RKJJ','RKJK','RKJY',
                         'RKJB','RKPS','RKTH','RKPU','RKNN','RKNY','RKNS'];
const FP_PRESETS = FP_PRESET_ICAOS.map(ic => AIRPORTS.find(a => a.ident === ic)).filter(Boolean);


// 예전 MAP ↔ SAT 단추(단축키 · 다른 화면에서 부르는 것) — 일반 ↔ 위성. 지도 종류는 30-mapkind 가 다룬다.

// ══════════════════════════════════════════════════════
// 3D TERRAIN MAP  (Maplibre GL JS)
// ══════════════════════════════════════════════════════
let _ml3d = null;          // Maplibre GL map instance (lazy init)
let _ml3dMarker = null;    // aircraft marker on 3D map
let _view3dOn = false;
let _ml3dPitch = 70;       // current 3D map pitch (adjustable via tilt buttons)
// 카메라를 움직여도 되는 상태인가.
// 종전에는 _ml3d.loaded() 로 물었다. 그건 "스타일도 타일도 전부 준비됨" 이라
// 비행 중 새 타일을 받는 동안 계속 false 가 되고, 그 사이 1인칭 추종과 방위
// 맞추기가 통째로 멈췄다 — 네트워크가 느릴수록 "3D 에서 안 된다" 가 된다.
// (load 이벤트를 기다리는 것도 같은 함정이다. 타일이 안 잡히면 영영 안 온다)
// 카메라 이동(easeTo)은 타일도 스타일도 필요 없다 — 지도 객체가 만들어진
// 순간부터 허용한다. 타일이 필요한 일(항적 소스·비 레이어)만 따로 기다린다.
let _ml3dReady = false;

function tiltAdj(delta) {
  _ml3dPitch = Math.max(0, Math.min(85, _ml3dPitch + delta));
  if (_ml3d && _ml3dReady) {
    if (followMode) {
      _applyFollow(); // let follow recalculate with new pitch
    } else {
      _ml3d.easeTo({ pitch: _ml3dPitch, duration: 200 });
    }
  }
}

// 3D 지도 라이브러리(maplibre)는 처음 3D 를 켤 때 붙인다(appVendor). 아직이면 false 를
// 돌려주고, 다 읽히면 그동안 누른 것을 누른 차례대로 이어 간다(같은 단추를 두 번 눌렀으면 한 번).
let _ml3dWait = null;
// 3D 지도(maplibre 6)는 WebGL2 가 있어야 그린다 — 없으면 읽지 않고 알린다(2D 지도는 그대로)
function webgl2Ok() {
  if (window._webgl2Ok != null) return window._webgl2Ok;
  let ok = false;
  try { const c = document.createElement('canvas'), g = c.getContext('webgl2'); ok = !!g; if (g) { const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } } catch (e) { ok = false; }
  return (window._webgl2Ok = ok);
}
function need3d(again) {
  if (typeof maplibregl !== 'undefined') return true;
  if (!webgl2Ok()) { uiToast('이 기기 · 브라우저는 3D 지도(WebGL2)를 그릴 수 없습니다 — 2D 지도를 쓰십시오', 'warn', 5000); return false; }
  if (_ml3dWait) { if (!_ml3dWait.includes(again)) _ml3dWait.push(again); return false; }
  _ml3dWait = [again];
  appVendor('maplibre').then(() => {
    const q = _ml3dWait; _ml3dWait = null;
    q.forEach(f => { try { f(); } catch (e) { _swallow(e); } });
  }, e => {
    _ml3dWait = null;
    const btn = document.getElementById('layer-btn-3d');
    if (btn) { btn.textContent = '3D ✕'; setTimeout(() => btn.textContent = '3D', 1500); }
    console.error('[3D] maplibre-gl failed to load', e);
    uiToast('3D 지도를 불러오지 못했습니다', 'warn');
  });
  return false;
}

function toggle3dMap() {
  if (!need3d(toggle3dMap)) return;
  const btn = document.getElementById('layer-btn-3d');
  const div3d = document.getElementById('map3d');
  const wrap = document.getElementById('map-wrap');

  _view3dOn = !_view3dOn;
  btn.classList.toggle('active', _view3dOn);

  const tiltCtrl = document.getElementById('tilt-ctrl');
  if (_view3dOn) {
    div3d.classList.add('active');
    wrap.classList.add('map3d-on');
    if (tiltCtrl) tiltCtrl.classList.add('active');
    _init3dMap();
    // Container just became visible — force a resize once layout settles
    requestAnimationFrame(() => {
      if (_ml3d) { _ml3d.resize(); _applyFollow(); }
    });
  } else {
    div3d.classList.remove('active');
    wrap.classList.remove('map3d-on');
    if (tiltCtrl) tiltCtrl.classList.remove('active');
    // Returning to 2D — Leaflet needs to recompute its size; apply follow immediately
    setTimeout(() => {
      try { leafMap.invalidateSize(); } catch (e) { _swallow(e); }
      _applyFollow();
    }, 50);
  }
  if (typeof v3UiSync === 'function') v3UiSync();   // 맵창의 2D/3D 단추 · 시점 단추(31-view3d.js)
}

function _init3dMap() {
  if (_ml3d) {
    // Already initialised — just jump to current aircraft position
    _ml3d.resize();
    _ml3d.jumpTo({ center: [S.lon, S.lat] });
    _update3dMarker();
    return;
  }

  const SKY = {
    'sky-color': '#1a2a4a',
    'sky-horizon-blend': 0.5,
    'horizon-color': '#6699bb',
    'horizon-fog-blend': 0.3,
    'fog-color': '#aabbcc',
    'fog-ground-blend': 0.9
  };

  try {
    _ml3d = new maplibregl.Map({
      container: 'map3d',
      style: {
        version: 8,
        sources: {
          satellite: {
            type: 'raster',
            tiles: [tileSat3d().url],          // 지도 공급처 설정의 위성 바탕(27-tiles)
            tileSize: 256,
            maxzoom: tileSat3d().max,
            attribution: tileSat3d().attr
          },
          terrain: {
            type: 'raster-dem',
            encoding: 'terrarium',
            tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
            minzoom: 0, maxzoom: 15,
            tileSize: 256,
            attribution: 'Terrain Tiles © Mapzen/Tilezen (AWS Open Data)'
          }
        },
        layers: [
          { id: 'satellite', type: 'raster', source: 'satellite' }
        ]
      },
      center: [S.lon, S.lat],
      zoom: 11,
      pitch: 55,
      bearing: 0,
      maxPitch: 85,
      attributionControl: { compact: true }      // 3D — 출처는 (i) 단추로
    });
  } catch (e) {
    console.error('[3D] map init failed:', e);
    return;
  }

  _ml3dReady = true;   // 카메라는 지금부터 움직일 수 있다(타일을 기다리지 않는다)

  _ml3d.on('error', (e) => console.warn('[3D] map error:', e && e.error ? e.error.message : e));
  // 사용자가 3D 지도를 수동 회전할 때도 마커가 실제 기수를 가리키도록 갱신
  _ml3d.on('rotate', () => { try { _update3dMarker(); } catch(e) { _swallow(e); } });

  _ml3d.on('load', () => {
    _ml3dReady = true;
    // Terrain is best-effort — a DEM failure must not blank the satellite view
    try { _ml3d.setTerrain({ source: 'terrain', exaggeration: 1.5 }); }
    catch (e) { console.warn('[3D] terrain unavailable:', e); }
    try { _ml3d.setSky(SKY); } catch (e) { /* sky optional */ }

    // Aircraft marker. Maplibre controls the OUTER element's transform for
    // positioning, so heading rotation is applied to an INNER wrapper instead.
    const el = document.createElement('div');
    el.style.cssText = 'width:18px;height:18px;';
    const inner = document.createElement('div');
    inner.className = 'ac3d-inner';
    inner.style.cssText = 'width:18px;height:18px;transition:transform 0.1s linear;';
    inner.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" xmlns="http://www.w3.org/2000/svg">
      <polygon points="12,2 15,18 12,15 9,18" fill="#00ff88" stroke="#000" stroke-width="1"/>
    </svg>`;
    el.appendChild(inner);
    _ml3dMarker = new maplibregl.Marker({ element: el, pitchAlignment: 'viewport', rotationAlignment: 'viewport' })
      .setLngLat([S.lon, S.lat])
      .addTo(_ml3d);
    // Aircraft trail — draped on terrain surface (no z, terrain-following)
    _ml3d.addSource('ac-trail', {
      type: 'geojson',
      data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }
    });
    _ml3d.addLayer({
      id: 'ac-trail', type: 'line', source: 'ac-trail',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#00ff88',
        'line-width': 2.5,
        'line-opacity': 0.85
      }
    }, _firstSymbolLayerId());

    _update3dMarker();
    _update3dTrail();
    _ml3d.resize();
  });

  // 2D 와 마찬가지로 확대·축소 버튼과 축척 막대는 두지 않는다.
  // 기울기는 #tilt-ctrl 의 ▲▼ 로 잡는다.
}


function _update3dMarker() {
  if (!_ml3d || !_view3dOn || !_ml3dMarker) return;
  _ml3dMarker.setLngLat([S.lon, S.lat]);
  // Rotate the inner wrapper (outer element's transform is owned by maplibre)
  // rotationAlignment:'viewport'(화면 기준)이므로 카메라 방위를 빼야
  // 삼각형이 실제 기수방향을 가리킨다 (예: 팔로우 중에는 항상 화면 위쪽).
  const inner = _ml3dMarker.getElement().querySelector('.ac3d-inner');
  if (inner) inner.style.transform = `rotate(${S.hdg - _ml3d.getBearing()}deg)`;
}

let windLayer = null;
let windActive = false;

async function loadWindLayer() {
  const bounds = leafMap.getBounds();
  const latMin = bounds.getSouth(), latMax = bounds.getNorth();
  const lonMin = bounds.getWest(), lonMax = bounds.getEast();
  const gridN = 6;                                  // 6 × 6 = 36점(한 번에 묶어 받는다)
  const latStep = (latMax - latMin) / (gridN - 1);
  const lonStep = (lonMax - lonMin) / (gridN - 1);

  // 격자 gridN × gridN 점 — 북쪽 줄부터, 줄 안에서는 서쪽부터(velocity 자료의 차례).
  // 종전에는 위도 목록과 경도 목록을 짝지어 보내 대각선 8점만 받고, 줄마다 한 값을 깔았다.
  const pts = [];
  for (let r = 0; r < gridN; r++) for (let c = 0; c < gridN; c++) pts.push({ lat: latMax - r * latStep, lon: lonMin + c * lonStep });
  const data = await omGet(`https://api.open-meteo.com/v1/forecast?${omLatLon(pts)}&current=wind_speed_10m,wind_direction_10m&wind_speed_unit=ms&timeformat=unixtime`);
  const entries = Array.isArray(data) ? data : [data];

  const uData = [], vData = [];
  for (let k = 0; k < pts.length; k++) {
    const cur = (entries[k] || entries[0] || {}).current || {};
    const spd = +cur.wind_speed_10m || 0;
    const dir = (+cur.wind_direction_10m || 0) * Math.PI / 180;
    uData.push(-spd * Math.sin(dir));
    vData.push(-spd * Math.cos(dir));
  }

  const velocityData = [
    {
      header: {
        parameterCategory: 2, parameterNumber: 2,
        lo1: lonMin, lo2: lonMax, la1: latMax, la2: latMin,
        dx: (lonMax - lonMin) / (gridN - 1), dy: (latMax - latMin) / (gridN - 1),
        nx: gridN, ny: gridN
      },
      data: uData
    },
    {
      header: {
        parameterCategory: 2, parameterNumber: 3,
        lo1: lonMin, lo2: lonMax, la1: latMax, la2: latMin,
        dx: (lonMax - lonMin) / (gridN - 1), dy: (latMax - latMin) / (gridN - 1),
        nx: gridN, ny: gridN
      },
      data: vData
    }
  ];

  await appVendor('velocity');            // 바람 흐름 라이브러리는 처음 켤 때 붙인다(00-app)
  return L.velocityLayer({
    data: velocityData,
    maxVelocity: 20,
    velocityScale: 0.008,
    particleAge: 64,
    lineWidth: 1.5,
    particleMultiplier: 0.003,
    colorScale: ['#ffffcc','#a1dab4','#41b6c4','#2c7fb8','#253494'],
    displayValues: true,
    displayOptions: {
      velocityType: 'Wind',
      position: 'bottomleft',
      emptyString: '바람 데이터 없음',
      angleConvention: 'bearingCCW',
      speedUnit: 'm/s'
    }
  });
}

let _windAptLayer = null;

// 모든 공항의 풍향 · 풍속 — 한 번에 묶어 부른다(종전에는 공항마다 한 번씩 28번)
async function _loadAirportWinds() {
  const d = await omGet(`https://api.open-meteo.com/v1/forecast?${omLatLon(AIRPORTS_KR)}&current=wind_speed_10m,wind_direction_10m&wind_speed_unit=kn&timeformat=unixtime`)
    .catch(e => { appErr('공항 바람', e); return null; });   // 공항 바람이 없어도 바람 층은 띄운다
  if (!d) return [];
  const arr = Array.isArray(d) ? d : [d];
  return AIRPORTS_KR.map((a, i) => {
    const c = arr[i] && arr[i].current;
    if (!c || !isFinite(c.wind_speed_10m) || !isFinite(c.wind_direction_10m)) return null;
    return { icao: a.icao, name: a.name, lat: a.lat, lon: a.lon, spd: Math.round(c.wind_speed_10m), dir: Math.round(c.wind_direction_10m) };
  }).filter(Boolean);
}

function _makeWindIcon(dir, spd) {
  const color = spd < 10 ? '#88ffcc' : spd < 20 ? '#ffdd44' : '#ff6644';
  return L.divIcon({
    className: '',
    iconSize: [48, 48],
    iconAnchor: [24, 24],
    html: `<div style="width:48px;height:48px;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none;">
      <div style="font-size:18px;transform:rotate(${dir}deg);line-height:1;color:${color};">↑</div>
      <div style="font-size:var(--fs-xs);color:${color};font-weight:bold;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;line-height:1.2;">${spd}kt</div>
    </div>`,
  });
}

// 바람 단추 글 — 다른 레일 단추와 같은 꼴(아이콘 + 한국어 이름). 종전에는 켜고 끌 때
// 글자를 영어 이름으로 덮어써 아이콘과 '바람' 이 사라졌다(18-design.js 가 처음에 붙인 모양).
function _windBtnLabel(btn, busy) {
  if (!btn) return;
  btn.innerHTML = icon('wind') + `<span>${busy ? '…' : '바람'}</span>`;
}
async function toggleWind() {
  const btn = document.getElementById('wind-btn');
  if (windActive) {
    if (windLayer) { leafMap.removeLayer(windLayer); windLayer = null; }
    if (_windAptLayer) { leafMap.removeLayer(_windAptLayer); _windAptLayer = null; }
    windActive = false;
    btn.classList.remove('wind-active');
    _windBtnLabel(btn);
    return;
  }
  _windBtnLabel(btn, true);
  try {
    // 속도장 레이어 + 공항 풍향 화살표 동시 로드
    const [wl, aptWinds] = await Promise.all([loadWindLayer(), _loadAirportWinds()]);
    windLayer = wl;
    windLayer.addTo(leafMap);

    _windAptLayer = L.layerGroup(
      aptWinds.map(w => L.marker([w.lat, w.lon], { icon: _makeWindIcon(w.dir, w.spd), zIndexOffset: 600 })
        .bindTooltip(`${w.icao} ${w.name}<br>${fmtA(toMag(w.dir))}° / ${w.spd}kt`, { direction:'top', offset:[0,-24] }))
    ).addTo(leafMap);

    windActive = true;
    btn.classList.add('wind-active');
    _windBtnLabel(btn);
  } catch (e) {
    console.error('Wind layer error:', e);
    _windBtnLabel(btn);
    uiAlert('바람 데이터 로드 실패. 네트워크를 확인하세요.');
  }
}

// 내 항공기 — 흰 헬기 + 검은 테(34px). 종전의 초록 24px 는 위성 지도·숲 위에서 묻히고,
// 빨간 십자(지도 가운데)·빨간 속도 벡터와 섞여 어디가 나인지 찾아야 했다.
// 기수 쪽에 청록 점 하나 — 돌아간 방향이 한눈에 보인다. (앞으로 1·2·5분 위치는 예측선이 그린다)
const AC_ICON_PX = 34;
function makeAircraftIcon(hdg) {
  const c = AC_ICON_PX / 2;
  return L.divIcon({
    html:`<div class="ac-marker" style="transform:rotate(${hdg}deg);transform-origin:${c}px ${c}px;">
      <svg width="${AC_ICON_PX}" height="${AC_ICON_PX}" viewBox="0 0 34 34" xmlns="http://www.w3.org/2000/svg">
        <circle cx="17" cy="16" r="13" fill="rgba(0,0,0,.18)" stroke="#fff" stroke-width="1" stroke-dasharray="3 2.2" opacity="0.85"/>
        <rect x="15.9" y="19" width="2.2" height="11" rx="1" fill="#fff" stroke="#000" stroke-width="1"/>
        <line x1="12.5" y1="30" x2="21.5" y2="30" stroke="#000" stroke-width="3.6" stroke-linecap="round"/>
        <line x1="12.5" y1="30" x2="21.5" y2="30" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
        <ellipse cx="17" cy="15" rx="4.4" ry="6.6" fill="#fff" stroke="#000" stroke-width="1.4"/>
        <circle cx="17" cy="10.6" r="1.6" fill="#00b8d4"/>
        <line x1="5" y1="16" x2="29" y2="16" stroke="#000" stroke-width="2.6" stroke-linecap="round" opacity=".85"/>
        <line x1="5" y1="16" x2="29" y2="16" stroke="#fff" stroke-width="1.2" stroke-linecap="round"/>
      </svg></div>`,
    iconSize:[AC_ICON_PX,AC_ICON_PX],iconAnchor:[c,c],className:'',
  });
}

let acMarker = L.marker([S.lat,S.lon],{icon:makeAircraftIcon(S.hdg),draggable:true,zIndexOffset:1000}).addTo(leafMap);
let acDragging = false;
let _acEl = null; // track DOM element to avoid duplicate listeners

function _bindAcPointerDown() {
  const el = acMarker.getElement();
  if (!el || el === _acEl) return;
  _acEl = el;
  const onDown = () => { if (!acMarker.dragging || acMarker.dragging.enabled()) acDragging = true; };
  el.addEventListener('mousedown',  onDown);
  el.addEventListener('touchstart', onDown, {passive: true});
}
setTimeout(_bindAcPointerDown, 0);

// dragstart is too late (after Leaflet detects movement threshold), so we use DOM events above
acMarker.on('drag',    e => { const p=e.target.getLatLng(); S.lat=p.lat; S.lon=p.lng; updateNav(); });
acMarker.on('dragend', () => { acDragging=false; S.trail=[]; updateTrail(); updateNav(); });
// GPS 를 쓰는 동안에는 내 항공기 아이콘을 끌 수 없다 — 장갑 · 진동으로 아이콘에서 지도를 끌기 시작하면
// 자리가 옮겨지고 지나온 항적(S.trail)이 지워졌다. 끌어 옮기기는 GPS 를 끈 연습(시뮬레이터)에서만.
function acDragSync() {
  try { if (acMarker.dragging) (typeof gpsMode !== 'undefined' && gpsMode) ? acMarker.dragging.disable() : acMarker.dragging.enable(); } catch (e) { _swallow(e); }
}

// Fallback reset in case dragend doesn't fire
document.addEventListener('mouseup',  () => { acDragging = false; });
document.addEventListener('touchend', () => { acDragging = false; });

