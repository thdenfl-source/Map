// 지도 출처 표기 — OSM 은 늘, 나머지는 켠 층이 있을 때만(26-credit.js · 04-map.js)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mjs';
export const name = '지도 출처 표기';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  const r = await page.evaluate(async () => {
    navGo('map'); await new Promise(r => setTimeout(r, 200));
    const box = () => document.querySelector('#map .leaflet-control-attribution');
    const txt = () => (box() ? box().textContent : '');
    const wasSat = leafMap.hasLayer(satLayer);
    // 지도(OSM) 바탕
    leafMap.removeLayer(satLayer); osmLayer.addTo(leafMap); creditSync();
    const base = txt(), links = [...box().querySelectorAll('a')].map(a => ({ h: a.href, tg: a.target }));
    const vis = getComputedStyle(box()).display !== 'none', rect = box().getBoundingClientRect();
    // 위성 바탕(앱의 기본) — Esri 가 붙고 OSM 은 남는다(OSM 자료 층들 때문)
    leafMap.removeLayer(osmLayer); satLayer.addTo(leafMap); creditSync();
    const sat = txt();
    satLayer.remove(); osmLayer.addTo(leafMap); creditSync();
    const back = txt();
    if (wasSat) { leafMap.removeLayer(osmLayer); satLayer.addTo(leafMap); }
    // 켠 층에 따라
    const keep = { taws: tawsMode, lgt: lgtOn, adsb: adsbOn, src: _adsb.src };
    tawsMode = 'rel'; lgtOn = true; adsbOn = true; _adsb.src = 'adsb.lol'; creditSync();
    const on = txt();
    _adsb.src = 'airplanes.live'; creditSync(); const al = txt();
    tawsMode = 'off'; lgtOn = false; adsbOn = false; creditSync();
    const off = txt();
    tawsMode = keep.taws; lgtOn = keep.lgt; adsbOn = keep.adsb; _adsb.src = keep.src; creditSync();
    return { base, links, vis, bottom: Math.round(rect.bottom), left: Math.round(rect.left), sat, back, on, al, off };
  });
  t.ok(r.vis && /© OpenStreetMap contributors/.test(r.base) && !/Esri/.test(r.base) && (r.base.match(/OpenStreetMap/g) || []).length === 1 && r.left < 120 && r.bottom > 600, `OSM 출처가 지도 왼쪽 아래에 늘 보인다 — "${r.base}"`);
  t.ok(r.links.some(l => /openstreetmap\.org\/copyright/.test(l.h) && l.tg === '_blank'), 'OSM 저작권 안내로 가는 링크(새 창)');
  t.ok(/Esri/.test(r.sat) && /OpenStreetMap/.test(r.sat) && !/Esri/.test(r.back), '위성 바탕이면 Esri 가 붙고(OSM 자료 출처는 남는다), 되돌리면 걷힌다');
  t.ok(/Terrain Tiles/.test(r.on) && /낙뢰 © 기상청/.test(r.on) && /adsb\.lol \(ODbL\)/.test(r.on) && /airplanes\.live/.test(r.al), `켠 층의 출처 — ${r.on}`);
  t.ok(!/Terrain|기상청|adsb|airplanes/.test(r.off) && /OpenStreetMap/.test(r.off), '끄면 그 출처는 걷히고 OSM 만 남는다');
  const map = fs.readFileSync(path.join(ROOT, 'js/04-map.js'), 'utf8'), tiles = fs.readFileSync(path.join(ROOT, 'js/27-tiles.js'), 'utf8');
  t.ok(/attributionControl: \{ compact: true \}/.test(map) && /attribution: tileSat3d\(\)\.attr/.test(map) && /Earthstar Geographics/.test(tiles) && /Mapzen\/Tilezen/.test(map), '3D 지도는 (i) 단추로 출처(Esri · Terrain Tiles)');
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
