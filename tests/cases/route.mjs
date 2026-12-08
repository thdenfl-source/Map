// 선회 예측 · 경로 위험(송전선 · 저고도) · 바람 급변 · 도로 · 강 따라가기 · 랜드마크
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const name = '경로 위험·따라가기·랜드마크';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  // Overpass — 묻는 말에 따라 따라가기(고속도로 · 강) 또는 랜드마크를 돌려준다
  const road = [], road2 = [];
  for (let i = 0; i <= 15; i++) road.push({ lat: 37.0 + i * 0.01, lon: 127.01 + (i % 2) * 0.004 });
  for (let i = 0; i <= 15; i++) road2.push({ lat: 37.152 + i * 0.0099, lon: 127.01 + (i % 2) * 0.004 });
  const fol = { elements: [
    { type: 'way', id: 1, tags: { highway: 'motorway', name: '경부고속도로', ref: '1' }, geometry: road },
    { type: 'way', id: 2, tags: { highway: 'motorway', name: '경부고속도로', ref: '1' }, geometry: road2 },
    { type: 'way', id: 3, tags: { waterway: 'river', name: '먼강' }, geometry: [{ lat: 36.0, lon: 128.0 }, { lat: 36.1, lon: 128.1 }] },
    { type: 'way', id: 4, tags: { highway: 'trunk' }, geometry: road } ] };
  const lm = { elements: [
    { type: 'node', id: 10, lat: 37.51, lon: 127.01, tags: { highway: 'motorway_junction', name: '서초IC' } },
    { type: 'way', id: 11, center: { lat: 37.52, lon: 127.02 }, tags: { waterway: 'dam', name: '잠실수중보' } },
    { type: 'relation', id: 12, center: { lat: 37.53, lon: 127.03 }, tags: { natural: 'water', water: 'reservoir', name: '석촌호수' } },
    { type: 'way', id: 13, center: { lat: 37.515, lon: 127.0 }, tags: { man_made: 'bridge', name: '반포대교' } },
    { type: 'node', id: 14, lat: 37.56, lon: 127.05, tags: { place: 'city', name: '서울', 'name:ko': '서울' } },
    { type: 'node', id: 15, lat: 37.5, lon: 127.0, tags: { place: 'village', name: '마을' } },
    { type: 'node', id: 16, lat: 37.5, lon: 127.0, tags: { highway: 'motorway_junction' } } ] };
  let overpass = 0;
  await page.route('https://overpass-api.de/api/interpreter', r => {
    overpass++;
    const q = decodeURIComponent((r.request().postData() || '').replace(/^data=/, ''));
    // 랜드마크는 칸(0.5°)마다 받는다 — 진짜 서버처럼 물은 칸 안의 것만 돌려준다(지도가 움직이면 옆 칸도 뒤에서 받으므로)
    const bb = (q.match(/\(([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\)/) || []).slice(1).map(Number);
    const inBox = e => { const la = e.lat != null ? e.lat : e.center.lat, lo = e.lon != null ? e.lon : e.center.lon; return la >= bb[0] && lo >= bb[1] && la <= bb[2] && lo <= bb[3]; };
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(/motorway_junction/.test(q) ? { elements: lm.elements.filter(inBox) } : /waterway/.test(q) ? fol : { elements: [] }) });
  });
  await page.evaluate(() => {
    window.__toasts = []; const o = uiToast; uiToast = (m, ...a) => { window.__toasts.push(String(m)); return o(m, ...a); };
    uiConfirm = async () => true;
  });

  // ── 2. 선회 예측 ─────────────────────────────────────────────────
  const tt = await page.evaluate(() => {
    S.lat = 37.5; S.lon = 127.0; S.hdg = 0; S.alt = 1500;
    // 동쪽(127.012 이후)은 400m(1312ft) 높이 — 오른쪽으로 돌면 그쪽으로 간다
    _tcElev = (lat, lon) => lon > 127.012 ? 400 : 0;
    obstThreats = () => [];
    const right = turnTerrainPredict({ rate: 3, gs: 100, lat: 37.5, lon: 127.0, trk: 0, alt: 1500 });
    const left = turnTerrainPredict({ rate: -3, gs: 100, lat: 37.5, lon: 127.0, trk: 0, alt: 1500 });
    const straight = turnTerrainPredict({ rate: 0.5, gs: 100, lat: 37.5, lon: 127.0, trk: 0, alt: 1500 });
    // 날고 있을 때 — 지도에 색 선 · 알림
    tawsFlying = () => true; _trendTurnRate = () => 3; _flGsKt = () => 100;
    __toasts.length = 0;
    const R = turnTerrainTick();
    const segs = _ttLayer.getLayers().length, cols = [...new Set(_ttLayer.getLayers().map(l => l.options.color))];
    const toast = __toasts.find(m => /선회를 계속하면/.test(m));
    _trendTurnRate = () => 0; turnTerrainTick();
    const after = _ttLayer.getLayers().length;
    tawsFlying = () => false;
    return { n: right && right.pts.length, first: right && right.first && { s: right.first.s, clr: right.first.clr }, left: left && left.first, straight, segs, cols, toast, after, ok: !!R };
  });
  t.ok(tt.n === 25 && tt.first && tt.first.s > 0 && tt.first.s < 120 && tt.first.clr < 300, `선회 예측 — 오른쪽으로 돌면 ${tt.first && tt.first.s}초 뒤 여유 ${tt.first && Math.round(tt.first.clr)}ft`);
  t.ok(!tt.left && tt.straight === null, '왼쪽으로 돌면(낮은 땅) 경고 없음 · 거의 곧게 날면 예측 안 함');
  t.ok(tt.segs === 24 && tt.cols.includes('#00e07a') && tt.cols.includes('#ffc400') && /초 뒤 지형/.test(tt.toast || '') && tt.after === 0, `지도에 초록 · 노랑 선(${tt.cols.join(',')}) · 알림 · 선회를 멈추면 지운다`);

  // ── 7 · 8. 경로 위험 ─────────────────────────────────────────────
  const rh = await page.evaluate(() => {
    S.wps = [{ ident: 'AAA', lat: 37.0, lon: 127.0 }, { ident: 'BBB', lat: 37.0, lon: 127.3 }];
    S.awp = -1;
    // 127.1 에서 남북으로 지나는 송전선(60m) · 127.2~127.25 는 400m 언덕
    hzObstacles = () => ({ lines: [{ pts: [[36.95, 127.1], [37.05, 127.1]], h: 60, hk: true, k: 'line', v: '154000', name: '' }], obs: [] });
    _tcElev = (lat, lon) => lon > 127.2 && lon < 127.25 ? 400 : 0;
    planAltFt = 1500;
    const R = routeHazards();
    S.wps[1].vnavAlt = 3000;
    const hi = routeHazards();
    delete S.wps[1].vnavAlt;
    navGo('plan'); fpGo('LIST');
    const box = document.querySelector('#fp-content-area .rh-box');
    _rhDraw();
    const pl = _rhLayer.getLayers().length, mk = document.querySelectorAll('.rh-pl').length;
    // 지도 레이어 표에 켜고 끄기
    const rows = appCollect('layers:rows').join('');
    routeHazToggle(); const off = _rhLayer.getLayers().length; routeHazToggle();
    // 브리핑
    const B = {}; appEmit('brief:data', B);
    const txt = appCollect('brief:text', B).join('');
    return { cross: R.cross.map(c => ({ at: +c.at.toFixed(2), h: c.h, clr: c.clr })), low: R.low.map(r => ({ from: +r.from.toFixed(1), to: +r.to.toFixed(1), min: Math.round(r.minClr) })), hiLow: hi.low.length, hiCross: hi.cross[0] && hi.cross[0].clr,
      box: box && box.textContent, pl, mk, rows: /경로 위험/.test(rows) && /랜드마크/.test(rows), off, txt };
  });
  t.ok(rh.cross.length === 1 && Math.abs(rh.cross[0].at - 4.79) < 0.1 && rh.cross[0].h === 60 && rh.cross[0].clr === 1303, `송전선 횡단 — ${rh.cross[0] && rh.cross[0].at}NM · 60m · 여유 ${rh.cross[0] && rh.cross[0].clr}ft`);
  t.ok(rh.low.length === 1 && rh.low[0].from > 9.4 && rh.low[0].to < 12.2 && rh.low[0].min === 188, `저고도 구간 — ${rh.low[0] && rh.low[0].from}~${rh.low[0] && rh.low[0].to}NM · 여유 ${rh.low[0] && rh.low[0].min}ft`);
  t.ok(rh.hiLow === 0 && rh.hiCross === 2803, 'VNAV 고도(3,000ft)가 있으면 그 고도로 본다');
  t.ok(/경로 위험/.test(rh.box || '') && /1곳/.test(rh.box) && /1구간/.test(rh.box) && /1,500ft/.test(rh.box), 'PLAN 에 경로 위험 상자(계획 고도 · 횡단 · 저고도)');
  t.ok(rh.pl === 2 && rh.mk === 1 && rh.rows && rh.off === 0, '지도 — 빨간 띠 · 번개 표시 · 레이어에서 끄기');
  t.ok(/송전선 횡단 1곳/.test(rh.txt) && /저고도\(500ft 미만\) 1구간/.test(rh.txt), '브리핑 글에 경로 위험');

  // ── 9. 바람 급변 ─────────────────────────────────────────────────
  const ws = await page.evaluate(() => {
    __toasts.length = 0; _wsHist.length = 0; _wsSaid = 0;
    const t0 = 1e12;
    const a = windShiftCheck({ dir: 270, kt: 10 }, t0);
    const b = windShiftCheck({ dir: 275, kt: 12 }, t0 + 150e3);
    const c = windShiftCheck({ dir: 90, kt: 10 }, t0 + 200e3);
    const d = windShiftCheck({ dir: 180, kt: 20 }, t0 + 260e3);   // 5분 안 — 다시 말하지 않는다
    return { a, b, c, dSaid: __toasts.filter(m => /바람 급변/.test(m)).length, toast: __toasts.find(m => /바람 급변/.test(m)), wrapped: /appEmit\('wind:est'/.test(String(windFeed)) && (_evtMap['wind:est'] || []).some(f => /windShiftCheck/.test(String(f))) };
  });
  t.ok(ws.a === null && ws.b && !ws.b.alert && ws.c && ws.c.alert && Math.round(ws.c.diff) === 20, `바람 급변 — 작은 변화는 조용히, 반대로 바뀌면 알림(${ws.c && Math.round(ws.c.diff)}kt)`);
  t.ok(/난류 · 윈드시어/.test(ws.toast || '') && ws.dSaid === 1 && ws.wrapped, `알림 한 번 · 바람 추정에 붙어 있다 — "${ws.toast}"`);

  // ── 23. 도로 · 강 따라가기 ───────────────────────────────────────
  const fl = await page.evaluate(async () => {
    S.wps = [{ ident: 'AAA', lat: 37.0, lon: 127.0 }, { ident: 'BBB', lat: 37.3, lon: 127.0 }, { ident: 'CCC', lat: 37.4, lon: 127.1 }];
    S.awp = 1;
    navGo('plan'); fpGo('LIST');
    const btn = !!document.querySelector('#fp-content-area [data-act="folOpen"]');
    folOpen();
    const legs = document.querySelectorAll('#ui-sheet [data-act="folFind"]').length;
    const c = await folFind(1);
    const rows = [...document.querySelectorAll('#ui-sheet [data-act="folPick"]')].map(r => r.textContent);
    folPick(0);
    const prev = !!_folPrev && localStorage.getItem('phoneScreen') === 'map';
    folPick(0);       // 같은 줄 한 번 더 → 넣기
    return { btn, legs, c: c.map(x => ({ kind: x.kind, name: x.name, len: +x.len.toFixed(1) })), rows, prev, wps: S.wps.map(w => w.ident), awp: S.awp, lib: !!_folPrev };
  });
  t.ok(fl.btn && fl.legs === 2, 'PLAN 에 "도로 · 강 따라가기" — 다리 고르기');
  t.ok(fl.c.length === 1 && fl.c[0].kind === 'motorway' && fl.c[0].name === '경부고속도로' && fl.c[0].len > 17 && fl.c[0].len < 20 && /고속도로/.test(fl.rows[0] || ''),
    `끊긴 두 조각을 이어 하나의 길로(${fl.c[0] && fl.c[0].len}NM) · 이름 없는 길 · 먼 강은 뺀다`);
  t.ok(fl.prev && fl.wps.length > 3 && fl.wps[0] === 'AAA' && fl.wps[fl.wps.length - 2] === 'BBB' && /^1\d+$/.test(fl.wps[1]) && fl.awp === fl.wps.indexOf('BBB'),
    `미리 보고 한 번 더 누르면 경유지를 넣는다(${fl.wps.join(' ')}) · 가는 지점 유지`);

  // ── 31. 랜드마크 ─────────────────────────────────────────────────
  const lmr = await page.evaluate(async () => {
    navGo('map');
    leafMap.setView([37.52, 127.01], 11, { animate: false });
    await lmLoad(Math.floor(37.52 / LM_CELL), Math.floor(127.01 / LM_CELL));
    lmDraw();
    const labels = [...document.querySelectorAll('.lm-ic span')].map(s => s.textContent);
    const kinds = [...document.querySelectorAll('.lm-ic')].map(e => [...e.classList].find(c => c.startsWith('lm-k-')));
    const cached = !!localStorage.getItem(`lm:${Math.floor(37.52 / LM_CELL)}:${Math.floor(127.01 / LM_CELL)}`);
    leafMap.setView([37.52, 127.01], 9, { animate: false }); lmDraw();
    const z9 = [...document.querySelectorAll('.lm-ic span')].map(s => s.textContent);
    lmToggle(); const off = document.querySelectorAll('.lm-ic').length; lmToggle();
    const skip = SYNC_SKIP.test('lm:74:254');
    return { labels, kinds, cached, z9, off, skip };
  });
  t.ok(lmr.labels.length === 5 && lmr.labels.includes('⇆ 서초IC') && lmr.labels.includes('≈ 석촌호수') && lmr.labels.includes('⌒ 반포대교') && lmr.labels.includes('▬ 잠실수중보') && lmr.labels.includes('서울') && lmr.kinds.includes('lm-k-ic'),
    `랜드마크 이름표 — ${lmr.labels.join(' · ')} (마을 · 이름 없는 것은 뺀다)`);
  t.ok(lmr.cached && lmr.z9.join() === '서울' && lmr.off === 0 && lmr.skip, '기기에 받아 둔다 · 줌 9 에서는 도시만 · 레이어에서 끄기 · 동기화로 보내지 않는다');
  t.ok(overpass >= 2, `OSM 을 거쳐 받았다(${overpass}번)`);

  // ── Overpass 묻기 한 곳 · 칸 캐시 덜기 ──────────────────────────────
  const ov = await page.evaluate(async () => {
    const keepF = window.fetch, hits = [], keepGood = _ovGood;
    window.fetch = async u => { u = String(u); hits.push(u); if (u.includes('overpass-api.de')) throw new TypeError('busy'); return { ok: true, json: async () => ({ elements: [] }) }; };
    try {
      _ovGood = 0;
      await overpassFetch('[out:json];out;');
      const first = hits.slice(); hits.length = 0;
      await overpassFetch('[out:json];out;');
      const second = hits.slice();
      // 칸 캐시 덜기 — 기한 지난 것 · 한도 넘는 것(오래된 것부터)
      const now = Date.now();
      for (let i = 0; i < 6; i++) appStore.set('lmT:' + i, { t: now - i * 1000, p: [] });
      appStore.set('lmT:old', { t: now - 100 * 864e5, p: [] });
      const n = appStore.prune('lmT:', 60 * 864e5, 4);
      const left = [0, 1, 2, 3, 4, 5, 'old'].filter(i => localStorage.getItem('lmT:' + i) !== null);
      left.forEach(i => localStorage.removeItem('lmT:' + i));
      return { first: first.length, second: second.length, via: second[0] || '', n, left: left.join(',') };
    } finally { window.fetch = keepF; _ovGood = keepGood; }
  });
  t.ok(ov.first === 2 && ov.second === 1 && /kumi/.test(ov.via), `Overpass 는 지난번에 답한 서버부터 묻는다 (처음 ${ov.first}번 → 다음 ${ov.second}번)`);
  t.ok(ov.n === 3 && ov.left === '0,1,2,3', `기기에 둔 칸은 기한 · 한도로 덜어 낸다 (지움 ${ov.n} · 남음 ${ov.left})`);
  const ovSrc = ['js/13-hazard.js', 'js/20-traffic.js', 'js/24-route.js'].map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  t.ok((ovSrc.match(/for \(const \w+ of HZ_SRC\)/g) || []).length === 0, 'Overpass 를 묻는 곳은 overpassFetch 하나다');
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
