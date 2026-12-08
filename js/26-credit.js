// ══════════════════════════════════════════════════════════════════
//  26-credit — 지도 출처 표기(사용 조건)
// ══════════════════════════════════════════════════════════════════
// 지도 왼쪽 아래에 작은 한 줄. 늘 보이는 것과, 켜 둔 층이 있을 때만 보이는 것:
//   · 늘    — © OpenStreetMap contributors: 바탕 지도에 더해 장애물 · 헬기장 · 랜드마크 · 도로 · 강 따라가기 ·
//             주소 찾기 · 비상 착륙 후보가 모두 OSM 자료다(위성 바탕일 때도 남긴다)
//   · 위성  — Esri(타일 층이 스스로 붙인다) · 레이더 — RainViewer(층이 스스로)
//   · TAWS 지형 색칠 · 3D — Terrain Tiles(Mapzen/Tilezen · AWS)
//   · 해상 경계(32-maritime) — Marine Regions(CC BY 4.0) · 표류 예측(32-drift) 바람 · 해류 — Open-Meteo(CC BY 4.0)
//   · 낙뢰 — 기상청 · 주변 항공기 — adsb.lol(ODbL) / airplanes.live · 주변 선박 — Open Waters 의 사건마다 붙은 표기
// 3D(MapLibre)는 지도 안의 (i) 단추로 따로 보인다(04-map).
let _creditCtl = null;
const _credits = new Map();           // 칸 → 지금 붙어 있는 글(HTML)
function mapCredit(key, html) {
  if (!_creditCtl) return;
  const old = _credits.get(key);
  if (old === html) return;
  if (old) _creditCtl.removeAttribution(old);
  if (html) { _creditCtl.addAttribution(html); _credits.set(key, html); } else _credits.delete(key);
}
const _crA = (href, txt) => `<a href="${href}" target="_blank" rel="noopener">${txt}</a>`;
const CREDIT = {
  osm: `© ${_crA('https://www.openstreetmap.org/copyright', 'OpenStreetMap')} contributors`,
  terrain: `지형 ${_crA('https://github.com/tilezen/joerd/blob/master/docs/attribution.md', 'Terrain Tiles')} © Mapzen/Tilezen`,
  lgt: '낙뢰 © 기상청',
  'adsb.lol': `항공기 ${_crA('https://adsb.lol', 'adsb.lol')} (ODbL)`,
  'airplanes.live': `항공기 ${_crA('https://airplanes.live', 'airplanes.live')}`,
  om: `바람 · 해류 ${_crA('https://open-meteo.com', 'Open-Meteo')} (CC BY 4.0)`,
  mr: `해상 경계 ${_crA('https://www.marineregions.org', 'Marine Regions')} (CC BY 4.0)`,
};
function creditSync() {
  if (!_creditCtl) return;
  mapCredit('osm', CREDIT.osm);
  const taws = typeof tawsMode !== 'undefined' && tawsMode !== 'off', v3d = typeof _view3dOn !== 'undefined' && _view3dOn;
  mapCredit('terrain', taws || v3d ? CREDIT.terrain : null);
  mapCredit('lgt', typeof lgtOn !== 'undefined' && lgtOn ? CREDIT.lgt : null);
  mapCredit('mr', typeof mtOn !== 'undefined' && mtOn ? CREDIT.mr : null);
  mapCredit('om', typeof _drRes !== 'undefined' && _drRes && /Open-Meteo/.test(_drRes.srcTxt || '') ? CREDIT.om : null);
  const adsbNet = typeof adsbOn !== 'undefined' && adsbOn && !(typeof rxLive === 'function' && rxLive()) && typeof _adsb !== 'undefined';
  mapCredit('adsb', adsbNet ? CREDIT[_adsb.src] || null : null);
  const ais = typeof aisOn !== 'undefined' && aisOn && typeof aisAttribution === 'function' ? aisAttribution() : [];
  mapCredit('ais', ais.length ? `선박 ${ais.map(escHtml).join(' · ')}` : null);
}
(function creditInit() {
  if (typeof leafMap === 'undefined' || !L.control || !L.control.attribution) return;
  try {
    // 만들 때 지도에 올라 있는 타일 층(OSM · 위성)의 표기도 거두어 간다 — 층을 바꾸면 저절로 바뀐다
    _creditCtl = L.control.attribution({ position: 'bottomleft', prefix: false }).addTo(leafMap);
    // Leaflet 1.9.4 은 만들 때 이미 올라 있던 층의 표기를 붙이기만 하고, 그 층이 내려갈 때 떼는 일은 걸지 않는다
    // (뒤에 올라오는 층에만 건다) — 위성 바탕이 기본이라 Esri 표기가 영영 남았다. 같은 일을 직접 걸어 준다.
    leafMap.eachLayer(l => {
      if (!l.getAttribution || !l.getAttribution()) return;
      l.once('remove', () => { try { _creditCtl.removeAttribution(l.getAttribution()); } catch (e) { _swallow(e); } });
    });
  } catch (e) { _swallow(e); return; }
  creditSync();
})();
appEvery('credit', 2000, creditSync, { visual: true });

(function creditCss() {
  const st = document.createElement('style');
  st.textContent = `
#map .leaflet-control-attribution { background:rgba(5,9,14,.72); color:#9fb0bf; font:500 9px/1.35 -apple-system,Segoe UI,Roboto,sans-serif;
  padding:1px 6px; margin:0 0 4px 6px !important; border-radius:6px; max-width:calc(100vw - 110px); white-space:normal; }
#map .leaflet-control-attribution a { color:#8ac6ff; text-decoration:none; }
#map .leaflet-control-attribution .leaflet-attribution-flag { display:none !important; }
body.sun-mode #map .leaflet-control-attribution { background:#000; color:#fff; }`;
  document.head.appendChild(st);
})();
