// 지도 종류 — 일반 · 위성 · 항공도(국토교통부 공역 VWorld WMS) · 해도(Esri Ocean + OpenSeaMap)(30-mapkind.js)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mjs';
export const name = '지도 종류(항공도 · 해도)';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  const r = await page.evaluate(async () => {
    navGo('map'); await new Promise(r => setTimeout(r, 200));
    const urls = () => { const o = []; leafMap.eachLayer(l => { if (l._url) o.push(l._url + (l.wmsParams ? '?' + new URLSearchParams(l.wmsParams).toString() : '')); }); return o; };
    const credit = () => (document.querySelector('#map .leaflet-control-attribution') || {}).textContent || '';
    const btn = document.getElementById('layer-btn');
    const out = { start: mapKind, btn0: btn.textContent, act: btn.getAttribute('data-act') };
    // 시트
    mapKindOpen(); await new Promise(r => setTimeout(r, 120));
    out.sheet = document.querySelector('.mk-wrap').innerText;
    uiSheetClose('mapkind');
    // 항공도
    mapKindSet('aero', true);
    out.aero = { urls: urls(), credit: credit(), btn: btn.textContent, cls: btn.className, sat: leafMap.hasLayer(satLayer), osm: leafMap.hasLayer(osmLayer) };
    const wms = leafMap._layers && Object.values(leafMap._layers).filter(l => l.wmsParams);
    out.wms = wms.map(l => ({ layers: l.wmsParams.layers, styles: l.wmsParams.styles, crs: l.wmsParams.crs || (l._crs && l._crs.code), key: !!l.wmsParams.key, transparent: l.wmsParams.transparent }));
    // 한 장의 WMS 타일 주소
    if (wms[0]) { const p = L.point(873, 396); p.z = 10; const u = wms[0].getTileUrl(p); out.wmsUrl = u; }
    // 미리 받기는 막는다
    const keepA = uiAlert; let msg = ''; uiAlert = async m => { msg = m; };
    const keepF = window.fetch; let n = 0; window.fetch = async () => { n++; return {}; };
    S.wps = [{ ident: 'A', lat: 37.5, lon: 126.8 }, { ident: 'B', lat: 37.3, lon: 127.0 }];
    await routePrefetch();
    out.block = { msg, n };
    uiAlert = keepA; window.fetch = keepF;
    // 해도
    mapKindSet('sea', true);
    out.sea = { urls: urls(), credit: credit(), btn: btn.textContent, sat: leafMap.hasLayer(satLayer), osm: leafMap.hasLayer(osmLayer), mk: MK.layers.length };
    // 직접 추가 겹침
    const keepT = localStorage.getItem('tileSrc');
    const c = tileCfg(); c.custom.sea = { url: 'https://charts.example.test/enc/{z}/{x}/{y}.png?key=k', attr: '© 예시 해도' }; tileCfgSave(c);
    mapKindSet('sea', true);
    out.cust = { urls: urls(), credit: credit() };
    if (keepT == null) localStorage.removeItem('tileSrc'); else localStorage.setItem('tileSrc', keepT);
    // 키가 없으면 항공도는 옅은 일반 지도
    const keepVw = localStorage.getItem('vworldKey'); localStorage.setItem('vworldKey', 'off');
    mapKindSet('aero', true);
    out.noKey = { osm: leafMap.hasLayer(osmLayer), dim: osmLayer.getContainer().classList.contains('mk-dim'), wms: Object.values(leafMap._layers).some(l => l.wmsParams) };
    if (keepVw == null) localStorage.removeItem('vworldKey'); else localStorage.setItem('vworldKey', keepVw);
    // 일반 ↔ 위성(예전 단추)
    mapKindSet('map', true);
    out.map = { osm: leafMap.hasLayer(osmLayer), sat: leafMap.hasLayer(satLayer), dim: osmLayer.getContainer().classList.contains('mk-dim'), mk: MK.layers.length, saved: localStorage.getItem('mapKind') };
    mapKindSet(mapKind === 'sat' ? 'map' : 'sat', true);   // 일반 ↔ 위성 맞바꾸기
    out.back = { kind: mapKind, sat: leafMap.hasLayer(satLayer), osm: leafMap.hasLayer(osmLayer), btn: btn.textContent, cls: btn.classList.contains('sat'), credit: credit() };
    return out;
  });
  t.ok(r.start === 'sat' && r.btn0 === '위성' && r.act === 'mapKindOpen', '지도 단추 — 지금 종류를 보이고 누르면 지도 종류');
  t.ok(['일반 지도', '위성 지도', '항공도', '해도', '공공누리', 'OpenSeaMap', '직접 추가'].every(k => r.sheet.includes(k)), '지도 종류 시트 — 네 종류 · 출처 · 직접 추가');
  t.ok(r.aero.urls.some(u => /api\.vworld\.kr\/req\/wmts\/1\.0\.0\/[^/]+\/gray\//.test(u)) && !r.aero.sat && !r.aero.osm && r.aero.btn === '항공' && /mk-chart/.test(r.aero.cls), '항공도 — VWorld 회색 바탕');
  t.ok(r.wms.length === 2 && r.wms[0].layers === 'lt_c_aisprhc,lt_c_aisresc,lt_c_aisdngc,lt_c_aisctrc' && r.wms[0].styles === r.wms[0].layers && r.wms[1].layers === 'lt_c_aisuac' && r.wms.every(w => w.key && w.transparent),
    `국토교통부 공역 WMS — 비행금지 · 제한 · 위험 · 관제권 + 초경량 (${r.wms.map(w => w.layers).join(' | ')})`);
  t.ok(/^https:\/\/api\.vworld\.kr\/req\/wms\?/.test(r.wmsUrl) && /request=GetMap/.test(r.wmsUrl) && /crs=EPSG%3A900913/i.test(r.wmsUrl) && /bbox=1412\d+/.test(r.wmsUrl) && /width=256/.test(r.wmsUrl) && /key=/.test(r.wmsUrl) && /domain=/.test(r.wmsUrl), `WMS 타일 요청 주소 — ${r.wmsUrl.slice(0, 140)}…`);
  t.ok(/국토교통부/.test(r.aero.credit) && /VWorld/.test(r.aero.credit) && /OpenStreetMap/.test(r.aero.credit), `항공도 출처 — ${r.aero.credit}`);
  t.ok(r.block.n === 0 && /미리 받을 수 없습니다/.test(r.block.msg), '항공도 · 해도에서는 미리 받기를 막는다');
  t.ok(r.sea.urls.some(u => /World_Ocean_Base/.test(u)) && r.sea.urls.some(u => /tiles\.openseamap\.org\/seamark\/\{z\}\/\{x\}\/\{y\}\.png/.test(u)) && !r.sea.sat && !r.sea.osm && r.sea.mk === 2 && r.sea.btn === '해도', '해도 — 해저 지형 바탕 + OpenSeaMap 항로표지');
  t.ok(/OpenSeaMap/.test(r.sea.credit) && /Esri/.test(r.sea.credit) && !/국토교통부/.test(r.sea.credit), `해도 출처(항공도 출처는 걷힌다) — ${r.sea.credit}`);
  t.ok(r.cust.urls.includes('https://charts.example.test/enc/{z}/{x}/{y}.png?key=k') && /예시 해도/.test(r.cust.credit), '직접 추가한 겹침 층(예: 전자해도) · 출처');
  t.ok(r.noKey.osm && r.noKey.dim && !r.noKey.wms, 'VWorld 키가 없으면 항공도는 옅은 일반 지도(공역 층 없이)');
  t.ok(r.map.osm && !r.map.sat && !r.map.dim && r.map.mk === 0 && r.map.saved === 'map', '일반 지도로 — 겹침 층을 모두 치운다 · 고른 종류를 기억');
  t.ok(r.back.kind === 'sat' && r.back.sat && !r.back.osm && r.back.btn === '위성' && r.back.cls && /Esri/.test(r.back.credit), '예전 MAP↔SAT 단추(toggleLayer)는 일반 ↔ 위성');
  const doc = fs.readFileSync(path.join(ROOT, 'docs/legal-review.md'), 'utf8');
  t.ok(/OpenSeaMap/.test(doc) && /공역/.test(doc) && /openAIP/.test(doc) && /국립해양조사원/.test(doc), '법 검토 메모에 항공도 · 해도 자료의 조건');
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
