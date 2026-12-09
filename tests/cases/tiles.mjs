// 지도 공급처 — OSM 공개 서버 · Esri 는 보기만, 미리 받기는 허락한 공급처에서만(27-tiles.js)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mjs';
export const name = '지도 공급처';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  const r = await page.evaluate(async () => {
    navGo('map'); await new Promise(r => setTimeout(r, 200));
    // 기본값 그대로면 층을 내렸다 올리지 않는다
    let removed = 0; satLayer.on('remove', () => removed++);
    _tileApplied = { map: '', sat: '' }; localStorage.removeItem('tileSrc'); tileApply();
    const out = { churn: removed };
    out.defMap = tileProv('map').id; out.defSat = tileProv('sat').id;
    out.osmUrl = osmLayer._url; out.satUrl = satLayer._url;
    out.offOsm = tileOffline(false).ok; out.offSat = tileOffline(true).ok;
    // 막힌 공급처에서 미리 받기 — 받지 않고 까닭을 알린다
    const keepF = window.fetch, keepC = uiConfirm;
    let n = 0, msg = ''; window.fetch = async () => { n++; return {}; };
    uiConfirm = async m => { msg = m; return false; };
    S.wps = [{ ident: 'A', lat: 37.5, lon: 126.8 }, { ident: 'B', lat: 37.3, lon: 127.0 }];
    const isSat = (document.getElementById('layer-btn')?.classList.contains('sat') ? 'sat' : 'map') === 'sat';
    const job = await routePrefetch();
    out.blocked = { job: job === undefined, n, msg };
    msg = ''; await prefetchTiles(); out.near = { n, msg };
    window.fetch = keepF; uiConfirm = keepC;
    out.isSat = isSat;
    // VWorld — 키가 없으면 기본 공급처로, 키가 있으면 VWorld 주소 · 출처
    const keepVw = localStorage.getItem('vworldKey');
    localStorage.setItem('vworldKey', 'off');
    localStorage.setItem('tileSrc', JSON.stringify({ map: 'vworld', sat: 'vworld', vwKey: '' }));
    out.vwNoKey = tileProv('map');
    if (keepVw == null) localStorage.removeItem('vworldKey'); else localStorage.setItem('vworldKey', keepVw);
    out.vwDefKey = /\/wmts\/1\.0\.0\/[0-9A-F-]{20,}\/Base\//.test(tileProv('map').url);
    localStorage.setItem('tileSrc', JSON.stringify({ map: 'vworld', sat: 'vworld', vwKey: 'ABC-123', vwOffline: false }));
    tileApply();
    out.vw = { map: osmLayer._url, sat: satLayer._url, min: osmLayer.options.minZoom, url: tileUrl({ z: 10, x: 873, y: 396 }, true), off: tileOffline(true).ok };
    const box = () => document.querySelector('#map .leaflet-control-attribution');
    out.vwCredit = box().textContent;
    // 직접 입력 — {-y}(TMS) · 약관 허락 표시
    localStorage.setItem('tileSrc', JSON.stringify({ map: 'custom', sat: 'esri', custom: { map: { url: 'https://t.example.test/{z}/{x}/{-y}.png?key=k', attr: '© 예시 지도', offline: true } } }));
    tileApply();
    out.cu = { url: tileUrl({ z: 3, x: 1, y: 2 }, false), off: tileOffline(false).ok, offSat: tileOffline(true).ok, bad: null };
    if ((document.getElementById('layer-btn')?.classList.contains('sat') ? 'sat' : 'map') === 'sat') mapKindSet('map', true);
    out.cuCredit = box().textContent;
    mapKindSet('sat', true); out.cuSatCredit = box().textContent;
    localStorage.setItem('tileSrc', JSON.stringify({ map: 'custom', custom: { map: { url: 'http://insecure/{z}/{x}/{y}.png' } } }));
    out.cu.bad = tileProv('map');
    // 설정 화면
    localStorage.removeItem('tileSrc'); tileApply();
    tileSrcOpen(); await new Promise(r => setTimeout(r, 150));
    const sh = document.querySelector('.ts-wrap');
    out.sheet = sh ? sh.innerText : '';
    document.querySelector('input[name="ts-sat"][value="custom"]').checked = true;
    document.getElementById('ts-sat-url').value = 'https://s.example.test/{z}/{y}/{x}.jpg';
    document.getElementById('ts-sat-attr').value = '© 위성 예시';
    document.getElementById('ts-sat-off').checked = true;
    await tileSrcSave();
    out.saved = JSON.parse(localStorage.getItem('tileSrc'));
    out.satAfter = satLayer._url; out.sheetClosed = !uiSheetIsOpen('tile-src');
    localStorage.removeItem('tileSrc'); tileApply();
    out.restored = satLayer._url;
    return out;
  });
  t.ok(r.defMap === 'osm' && r.defSat === 'esri' && /^https:\/\/tile\.openstreetmap\.org\//.test(r.osmUrl) && /arcgisonline/.test(r.satUrl), '기본은 OSM 공개 서버(하위 도메인 없이) · Esri 위성');
  t.ok(!r.offOsm && !r.offSat, '기본 공급처는 미리 받기 불가');
  t.eq(r.churn, 0, '처음 켤 때 기본 공급처면 지도 층을 다시 올리지 않는다');
  t.ok(r.blocked.job && r.blocked.n === 0 && /금지|허용하지 않습니다/.test(r.blocked.msg) && /공급처/.test(r.blocked.msg), `막힌 공급처면 경로 지도를 받지 않고 까닭을 알린다 (${r.isSat ? '위성' : '일반'})`);
  t.ok(r.near.n === 0 && /공급처/.test(r.near.msg), '주변 지도 캐시도 같은 규칙');
  t.ok(r.vwNoKey.id === 'osm' && /인증키/.test(r.vwNoKey.fallback), 'VWorld 인증키가 없으면 기본 공급처로 보인다');
  t.ok(r.vwDefKey, '키 칸을 비우면 주소 검색의 VWorld 키를 쓴다');
  t.ok(/api\.vworld\.kr\/req\/wmts\/1\.0\.0\/ABC-123\/Base\/\{z\}\/\{y\}\/\{x\}\.png$/.test(r.vw.map) && /\/Satellite\/\{z\}\/\{y\}\/\{x\}\.jpeg$/.test(r.vw.sat) && r.vw.min === 6, 'VWorld — Base(png) · Satellite(jpeg) · 줌 6부터');
  t.ok(/\/Satellite\/10\/396\/873\.jpeg$/.test(r.vw.url) && !r.vw.off, 'VWorld 타일 주소(z/y/x) · 미리 받기는 약관 확인 표시 전엔 불가');
  t.ok(/VWorld/.test(r.vwCredit) && /OpenStreetMap/.test(r.vwCredit) && !/Esri/.test(r.vwCredit), `공급처를 바꾸면 출처 표기도 바뀐다 — "${r.vwCredit}"`);
  t.eq(r.cu.url, 'https://t.example.test/3/1/5.png?key=k', '직접 입력 주소 — {-y}(TMS) 뒤집기');
  t.ok(r.cu.off && !r.cu.offSat, '약관 허락을 표시한 칸만 미리 받기 가능');
  t.ok(/© 예시 지도/.test(r.cuCredit) && /Esri/.test(r.cuSatCredit) && !/예시 지도/.test(r.cuSatCredit), '일반 ↔ 위성을 오가면 각 공급처 출처');
  t.ok(r.cu.bad.id === 'osm' && r.cu.bad.fallback, 'https 가 아니거나 {z}/{x}/{y} 가 없는 주소는 쓰지 않는다');
  t.ok(/미리 받기/.test(r.sheet) && /OpenStreetMap 공개 서버/.test(r.sheet) && /VWorld/.test(r.sheet) && /직접 입력/.test(r.sheet), '설정 화면 — 공급처 · 미리 받기 안내');
  t.ok(r.saved.sat === 'custom' && r.saved.custom.sat.offline && r.satAfter === 'https://s.example.test/{z}/{y}/{x}.jpg' && r.sheetClosed, '저장하면 위성 층이 새 공급처로');
  t.ok(/arcgisonline/.test(r.restored), '설정을 지우면 기본으로 돌아온다');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  t.ok(/api\.vworld\.kr\/req\/wmts\//.test(sw) && /_tileHostKind\(url\)/.test(sw) && /type !== 'tileHosts'/.test(sw), '서비스 워커가 VWorld · 직접 입력 공급처 타일도 캐시에 둔다');
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
