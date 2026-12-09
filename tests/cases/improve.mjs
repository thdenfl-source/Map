// 개선 묶음 — 이벤트 · 주기 작업 · PLAN 가볍게 · GPS 고도 · 휘는 길 내다보기 · 통과형 지점 ·
// 통합 검색 · 저장 한도 · 자료 갱신 · 단위 · 새 기능 안내 · 색 말고도 · 바깥 차단
export const name = '개선(이벤트·고도·검색·자료·안내)';
import { openFresh } from '../lib/env.mjs';

const MOCK = `(() => {
  const v = 100 + 32768; const R = Math.floor(v / 256), G = Math.floor(v - R * 256);
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d'); x.fillStyle = 'rgb(' + R + ',' + G + ',0)'; x.fillRect(0, 0, 256, 256);
  const blobP = new Promise(res => c.toBlob(res, 'image/png'));
  window.fetch = (u, o) => {
    if (String(u).includes('terrarium')) return blobP.then(b => ({ ok: true, blob: async () => b }));
    if (String(u).includes('interpreter')) return Promise.resolve({ ok: true, json: async () => ({ elements: [
      { type: 'node', id: 11, lat: 37.52, lon: 127.02, tags: { man_made: 'mast', height: '150' } } ] }) });
    if (String(u).includes('updates.json')) return Promise.resolve({ ok: true, json: async () => window.__upd });
    return Promise.reject(new Error('blocked'));
  };
  hzReset();
})()`;

export async function run(page, t) {
  // ── 바깥 서버는 막혀 있다(검사 환경) ───────────────────────────────
  const ext = await page.evaluate(async () => {
    const t0 = performance.now();
    try { await fetch('https://example.com/x'); return 'ok'; } catch (e) { return Math.round(performance.now() - t0); }
  });
  t.ok(typeof ext === 'number' && ext < 2000, `검사 중 바깥 요청은 곧장 끊긴다 (${ext}ms)`);
  await page.evaluate(m => eval(m), MOCK);

  // ── 이벤트 · 덮어쓰기 없음 ─────────────────────────────────────────
  const ev = await page.evaluate(() => {
    const got = [];
    const f = x => got.push(x);
    appOn('t:x', f); appEmit('t:x', 1); appOff('t:x', f); appEmit('t:x', 2);
    appOn('t:c', () => 'a'); appOn('t:c', () => ''); appOn('t:c', () => { throw new Error('boom'); }); appOn('t:c', () => 'b');
    const col = appCollect('t:c');
    const src = [updateWpMarkers, fpRenderList, mapStatusHtml, _lyPanelRows, updateTerrainCut, selectWP, metarParse, fpConfirmIdent, _rulerRender]
      .map(fn => String(fn)).join('\n');
    return { got: got.join(','), col: col.join(','), wrapped: /orig\.apply/.test(src),
             names: ['route:changed', 'plan:list', 'cdu:screen', 'status:chips', 'layers:rows', 'tcut:draw', 'wp:select'].map(n => (_evtMap[n] || []).length) };
  });
  t.eq(ev.got, '1', 'appOn · appEmit · appOff');
  t.eq(ev.col, 'a,b', '모으기 — 빈 값은 빼고, 한 쪽의 오류가 다른 쪽을 막지 않는다');
  t.eq(ev.wrapped, false, '핵심 함수가 더는 덮어써지지 않는다(orig.apply 없음)');
  t.ok(ev.names.every(n => n >= 1), `기능들이 이벤트로 이어져 있다 (${ev.names.join('/')})`);

  // ── 주기 작업 하나로 ───────────────────────────────────────────────
  const sc = await page.evaluate(async () => {
    const names = appJobs().map(j => j.name);
    let v = 0, f = 0;
    appEvery('t-visual', 200, () => v++, { visual: true });
    appEvery('t-flying', 200, () => f++, { flying: true });
    gpsMode = false; S.running = false;
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true });
    await new Promise(r => setTimeout(r, 900));
    const hiddenV = v;
    delete document.visibilityState;
    await new Promise(r => setTimeout(r, 900));
    const slowF = f;
    // 박자는 0.5초 — 200ms 일도 0.5초마다 돈다. 바쁜 기계(전체 검사)에서는 늦을 수 있어 세 번 돌 때까지 3초까지 기다린다
    for (let t0 = Date.now(); v - hiddenV < 3 && Date.now() - t0 < 3000;) await new Promise(r => setTimeout(r, 100));
    const shownV = v;
    gpsMode = true; lastGpsMs = Date.now();
    const f0 = f;
    // 날 때는 박자마다(0.5초) — 바쁜 기계(전체 검사)에서 한 번 늦어 모자랄 수 있다. 3초까지 기다린다
    for (let t0 = Date.now(); f - f0 < 3 && Date.now() - t0 < 3000;) { lastGpsMs = Date.now(); await new Promise(r => setTimeout(r, 100)); }
    gpsMode = false;
    return { n: names.length, names, hiddenV, shownV, slowF, fastF: f - f0 };
  });
  t.ok(sc.n >= 25 && ['taws', 'gpsSeq', 'obstAlert', 'turnAlert', 'mapStatus', 'clock'].every(n => sc.names.includes(n)), `흩어진 주기 작업이 한 박자로 (${sc.n}개)`);
  t.ok(sc.hiddenV === 0 && sc.shownV >= 3, `화면 그리기는 앱이 화면 뒤에 있으면 쉰다 (${sc.hiddenV} → ${sc.shownV})`);
  t.ok(sc.slowF <= 1 && sc.fastF >= 3, `날 때 일은 날지 않으면 느리게 (${sc.slowF} → 날 때 ${sc.fastF})`);

  // ── 지도 보기 신호 하나(map:view) · 북쪽 화살표는 돌 때만 ───────────────
  const mv = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    let n = 0; const fn = () => n++; appOn('map:view', fn);
    const fm = followMode; followMode = false;
    leafMap.setView([36.0, 128.0], 9, { animate: false }); await wait(80);
    n = 0;
    leafMap.setView([36.2, 128.0], 9, { animate: false }); const hand = n;          // 손으로 옮기면 곧장
    await wait(80); n = 0;
    leafMap.setView([36.2, 128.0], 10, { animate: false }); const zoom = n;         // 확대는 zoomend · moveend 짝이어도 한 번
    await wait(80);
    followMode = true; n = 0;
    // 따라가기 — 화면마다(30번/초) 움직여도 0.5초에 한 번 · 멈추면 마지막 자리로 한 번 더
    const c = leafMap.project(leafMap.getCenter(), 10);
    for (let i = 1; i <= 30; i++) { leafMap.setView(leafMap.unproject(c.add([i * 3, 0]), 10), 10, { animate: false }); await wait(33); }
    const fol = n; await wait(600);
    for (let t0 = Date.now(); _mvTimer && Date.now() - t0 < 4000;) await wait(50);   // 늦게 오는 마지막 한 번까지(부하가 걸리면 늦다 — 다음 '제자리' 셈에 끼지 않게)
    // 그래도 늦게 오는 한 번이 있으면(동시 시험으로 느릴 때) 셈이 0.7초 동안 그대로일 때까지 기다린다
    for (let t0 = Date.now(), last = -1, since = Date.now(); Date.now() - t0 < 4000; await wait(50)) {
      if (n !== last) { last = n; since = Date.now(); } else if (!_mvTimer && Date.now() - since >= 700) break;
    }
    const tail = n - fol;
    n = 0;
    const c2 = leafMap.project(leafMap.getCenter(), 10);
    for (let i = 1; i <= 10; i++) { leafMap.setView(leafMap.unproject(c2.add([i * 0.3, 0]), 10), 10, { animate: false }); await wait(60); }
    const hover = n;
    followMode = fm; appOff('map:view', fn);
    // 북쪽 화살표
    const job = appJobs().some(j => j.name === 'mapNorth');
    S.hdg = 45; toggleMapOrient(); updateAcOnMap();
    const rot1 = document.querySelector('#map-north .nr-rose').style.transform, deg1 = mapRotationDeg();
    _hdgUpRotate(270); const rot2 = document.querySelector('#map-north .nr-rose').style.transform;
    toggleMapOrient(); S.hdg = 0; updateAcOnMap();
    const off = document.getElementById('map-north').classList.contains('on');
    return { hand, zoom, fol, tail, hover, job, rot1, deg1, rot2, off, deg0: mapRotationDeg(), tick: SCHED_TICK_MS };
  });
  t.ok(mv.hand === 1 && mv.zoom === 1, `손으로 옮기면 곧장 한 번 · 확대도 한 번 (${mv.hand} · ${mv.zoom})`);
  t.ok(mv.fol >= 1 && mv.fol <= 3 && mv.tail <= 1, `따라가기 1초에 30번 움직여도 지도 층은 ${mv.fol}+${mv.tail}번만 다시 그린다`);
  t.eq(mv.hover, 0, '제자리 비행(거의 안 움직임)이면 다시 그리지 않는다');
  t.ok(!mv.job && /rotate\(-45/.test(mv.rot1) && mv.deg1 === -45 && /rotate\(90/.test(mv.rot2), `북쪽 화살표는 지도가 돌 때만 고친다 (${mv.rot1} → ${mv.rot2})`);
  t.ok(!mv.off && mv.deg0 === 0 && mv.tick === 500, 'N↑ 로 돌아오면 화살표를 감추고 · 주기 작업 박자는 0.5초');

  // ── 화면 일(움직임) 고리 하나 — 30번/초만 깨고, 화면을 끄면 그리지 않는다 ───────────
  const fr = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    let a = 0, b = 0, raf = 0; const raf0 = window.requestAnimationFrame;
    window.requestAnimationFrame = fn => { raf++; return raf0(fn); };
    appFrame('t-a', () => { a++; }); appFrame('t-b', () => { b++; return b < 3; });
    appFrame('t-a', () => { a++; });                       // 같은 이름은 하나만
    await wait(1000);
    const one = { a, b, raf, bOff: !appFrameOn('t-b') };
    const od = appDark; appDark = () => true; a = 0; await wait(600); const dark = a; appDark = od;
    appFrameStop('t-a'); await wait(100); a = 0; await wait(200);
    window.requestAnimationFrame = raf0;
    return { ...one, dark, stopped: a, left: appFrameOn('t-a') };
  });
  t.ok(fr.a >= 15 && fr.a <= 34 && fr.raf <= 45, `화면 일은 고리 하나로 1초에 ${fr.a}번(화면 주사율 60~120번이 아니다 · rAF ${fr.raf}번)`);
  t.ok(fr.b === 3 && fr.bOff, 'false 를 돌려주면 빠진다');
  t.ok(fr.dark === 0 && fr.stopped === 0 && !fr.left, '화면을 끄면 그리지 않는다 · 멈추면 더 깨지 않는다');

  // ── 열린 화면을 새 값으로 — 한 일(screenLive) ──────────────────────────
  const lv = await page.evaluate(() => {
    const names = appJobs().map(j => j.name);
    navGo('cdu'); switchMode('NAVRADIO');
    const before = navAutoOn; navAutoOn = !before; _cduLiveAt.NAVRADIO = 0; screenLiveTick();
    const el = document.querySelector('#mainContentArea .rd-auto'), on = el ? el.classList.contains('on') : null;
    navAutoOn = before; _cduLiveAt.NAVRADIO = 0; screenLiveTick();
    navGo('map');
    return { one: names.includes('screenLive'), gone: ['nrstRefresh', 'radioScreen', 'vnavReadout'].filter(n => names.includes(n)), on, want: !before };
  });
  t.ok(lv.one && !lv.gone.length, `열린 화면 새로고침은 한 일에서 (남은 것: ${lv.gone.join(',') || '없음'})`);
  t.eq(lv.on, lv.want, '무선 화면은 자동 튜닝이 바뀌면 맞춰 다시 그린다(같은 길)');

  // ── 비행 상태 · GPS 신선도 한 곳 · 자리로만 셈하는 일은 자리가 바뀔 때만 ─────────
  const pv = await page.evaluate(() => {
    const helpers = ['flyLive', 'gpsAgeMs', 'gpsFresh'].every(n => typeof window[n] === 'function');
    const gone = ['_opFlying', '_trFlying', '_voiceFlying', '_schedFlying', 'uxGpsState'].filter(n => typeof window[n] === 'function');
    const g0 = gpsMode, l0 = lastGpsMs;
    gpsMode = true; lastGpsMs = Date.now() - 3000;
    const fresh = gpsFresh(GPS_FRESH_MS) && flyLive() && gpsAgeMs() >= 3000 && gpsAgeMs() < 4000;
    lastGpsMs = Date.now() - 20000;
    const stale = !gpsFresh(GPS_LIVE_MS) && gpsAgeMs() > 19000;
    gpsMode = false; lastGpsMs = Date.now();
    const off = !gpsFresh(GPS_LIVE_MS);
    gpsMode = g0; lastGpsMs = l0;
    let n = 0;
    const j = appEvery('t-pos', 100000, () => { n++; }, { pos: true });
    const run = () => { j.next = 0; _schedTick(); };
    run(); run(); run();
    const same = n, skips = j.skips;
    const lat0 = S.lat; S.lat += 0.01; run(); const moved = n; S.lat = lat0;
    run(); const back = n;
    j.posAt -= POS_MAX_MS + 1; run(); const late = n;
    _jobs.splice(_jobs.indexOf(j), 1);
    const jobs = appJobs(), pos = nm => (jobs.find(x => x.name === nm) || {}).pos;
    return {
      helpers, gone, fresh, stale, off, same, skips, moved, back, late,
      gated: ['freq', 'vfrGuide', 'droneUa', 'navAuto', 'hzRequest'].filter(pos),
      kept: ['gpsSeq', 'taws', 'tcut', 'obstAlert', 'autoRec', 'flightTimes', 'turnTerrain', 'voiceWp', 'turnAlert', 'vnavAlert', 'approach'].filter(pos),
    };
  });
  t.ok(pv.helpers && !pv.gone.length, `비행 상태 · GPS 신선도는 한 곳에서(flyLive · gpsAgeMs · gpsFresh) (남은 옛 이름: ${pv.gone.join(',') || '없음'})`);
  t.ok(pv.fresh && pv.stale && pv.off, 'GPS 신선도 — 3초 전 위치는 살아 있고 · 20초 전이나 GPS 를 끄면 아니다');
  t.ok(pv.same === 1 && pv.skips === 2, `자리가 그대로면 자리로만 셈하는 일은 쉰다 (${pv.same}번 · 쉼 ${pv.skips})`);
  t.ok(pv.moved === 2 && pv.back === 3 && pv.late === 4, `자리가 바뀌면 곧장 · 그대로여도 ${5}초마다는 돈다 (${pv.moved} · ${pv.back} · ${pv.late})`);
  t.eq(pv.gated.length, 5, `주파수 · 관제권 안내 · 드론 구역 · NAV 자동 · 장애물 받기는 자리가 바뀔 때만 (${pv.gated.join(',')})`);
  t.eq(pv.kept.join(','), '', '경보 · 자동 넘김 · 기록은 같은 자리라도 그대로 돈다');

  // ── GPS 고도 보정 ─────────────────────────────────────────────────
  const ga = await page.evaluate(() => {
    localStorage.removeItem('gpsAltMode'); localStorage.removeItem('gpsAltOffsetFt');
    const auto = gpsAltMsl(100, 37.5, 127.0), out = gpsAltMsl(100, 45, 140);
    const msl = gpsAltIsMsl();
    localStorage.setItem('gpsAltMode', 'off'); const off = gpsAltMsl(100, 37.5, 127.0);
    localStorage.setItem('gpsAltMode', 'auto');
    // 땅에서 공항 표고에 맞추기 — 김포(59ft) 위, 원래 GPS 값 50m
    gpsMode = true; lastGpsMs = Date.now(); S.spd = 0; S.lat = 37.5583; S.lon = 126.7906; _gpsRawAltM = 50;
    const off2 = gpsAltCalibrate();
    const fixed = gpsAltMsl(50, 37.5583, 126.7906) * 3.28084;
    setSolo('cdu'); switchMode('GPSALT');
    const scr = document.getElementById('mainContentArea').innerText;
    switchMode('SETTINGS');
    const set = /GPS 고도 보정/.test(document.getElementById('mainContentArea').innerText);
    localStorage.removeItem('gpsAltOffsetFt'); gpsMode = false;
    return { auto, out, msl, off, off2, fixed, scr, set };
  });
  t.ok(!ga.msl && ga.auto === 74 && ga.out === 100, `안드로이드·PC 는 한국 안에서 지오이드 26m 를 뺀다 (100 → ${ga.auto}m · 한국 밖 ${ga.out})`);
  t.eq(ga.off, 100, '끄면 그대로');
  t.ok(Math.abs(ga.fixed - 59) < 1, `땅에서 '공항 표고에 맞추기' — 김포 59ft 로 (${ga.off2 >= 0 ? '+' : ''}${ga.off2}ft · ${ga.fixed.toFixed(1)}ft)`);
  t.ok(/타원체 기준/.test(ga.scr) && /쓰는 고도/.test(ga.scr) && ga.set, 'GPS 고도 보정 화면 · Setting 줄');

  // ── 휘는 길 내다보기 ──────────────────────────────────────────────
  const la = await page.evaluate(async () => {
    const st = lookaheadPath(3, 12, { lat: 37.5, lon: 127.0, trk: 0, gs: 100, rate: 0 });
    const cv = lookaheadPath(3, 12, { lat: 37.5, lon: 127.0, trk: 0, gs: 100, rate: 3 });
    const endSt = st[st.length - 1], endCv = cv[cv.length - 1];
    // 오른쪽으로 도는 길 위(직진 길에서는 벗어난 곳)의 안테나
    S.lat = 37.5; S.lon = 127.0; S.hdg = 0; S.alt = 400; gpsMode = true; lastGpsMs = Date.now(); S.spd = 100;
    hzReset();
    hzRequestTick();
    await new Promise(r => setTimeout(r, 1500));
    const q = lookaheadPath(1.5, 12, { lat: 37.5, lon: 127.0, trk: 0, gs: 100, rate: 6 });
    const tgt = q[9];
    HZ.cells.set('o:test', { key: 'o:test', t: Date.now(), lines: [], obs: [{ id: 'nT', k: 'mast', lat: tgt[0], lon: tgt[1], h: 100, hk: true, name: '' }] }); _hzVer++;
    const straight = obstThreats({ rate: 0 }).filter(x => x.o.id === 'nT').length;
    const turning = obstThreats({ rate: 6 }).filter(x => x.o.id === 'nT').length;
    gpsMode = false;
    return { stLon: endSt[1], cvLon: endCv[1], cvLat: endCv[0], d: distance(37.5, 127.0, endCv[0], endCv[1]), straight, turning };
  });
  t.ok(Math.abs(la.stLon - 127.0) < 1e-6 && la.cvLon > 127.0, '직진이면 기수 방향 직선, 우선회 중이면 오른쪽으로 휜 길');
  t.ok(la.straight === 0 && la.turning === 1, `선회 중이면 휜 길 위의 장애물을 찾는다(직진 길로는 못 찾던 것) (${la.straight} → ${la.turning})`);

  // ── 도형 한 곳(02-math) — 둘레 상자로 걸러도 판정은 같다 ─────────────────
  const gm = await page.evaluate(() => {
    const gone = ['_pip', '_aspcPointIn', '_v3Split', '_segDist', '_segSegDist', 'hzBoxOf', 'hzInBox', '_routeSamples'].filter(n => typeof window[n] === 'function');
    const ray = (poly, lat, lon) => {     // 옛 셈(상자 없이)
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const yi = poly[i][0], xi = poly[i][1], yj = poly[j][0], xj = poly[j][1];
        if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const polys = AIRSPACE_DB.filter(a => a.poly && a.poly.length > 2);
    let n = 0, pipBad = 0, nearBad = 0, boundBad = 0;
    for (let k = 0; k < 600; k++) {
      const a = polys[Math.floor(rnd() * polys.length)], b = polyBox(a.poly);
      const lat = b.s - 0.2 + rnd() * (b.n - b.s + 0.4), lon = b.w - 0.2 + rnd() * (b.e - b.w + 0.4);
      n++;
      if (pointInPoly(a.poly, lat, lon) !== ray(a.poly, lat, lon)) pipBad++;
      const full = _aspcDistNM(a, lat, lon);
      if (!(boxDistNM(b, lat, lon) <= polyEdgeNM(a.poly, lat, lon) + 1e-9)) boundBad++;
      for (const m of [0, 0.001, 1, 5]) if ((_aspcDistNM(a, lat, lon, m) <= m) !== (full <= m)) nearBad++;
    }
    const sp = legSplit([37, 127], [37, 127.5], 5), rs = routeSamples(10, [{ lat: 37, lon: 127 }, { lat: 37, lon: 127.5 }, { lat: 37.3, lon: 127.5 }]);
    return { gone, n, pipBad, nearBad, boundBad, polys: polys.length,
      split: sp.length === 6 && sp[0][1] === 127 && sp[5][1] === 127.5, rs: rs.length === 4 + 3 && rs[0].leg === 1 && rs[6].leg === 2 };
  });
  t.eq(gm.gone.join(','), '', '다각형 안 · 점-선분 · 구간 나누기는 02-math 한 곳에서(옛 사본 없음)');
  t.ok(gm.polys > 20 && gm.pipBad === 0, `다각형 안 판정 — 둘레 상자로 걸러도 옛 셈과 같다 (${gm.n}점 · 다름 ${gm.pipBad})`);
  t.ok(gm.boundBad === 0 && gm.nearBad === 0, `공역 거리 — 상자까지 거리는 테두리 거리보다 길지 않고 · '그 안쪽인가' 판정은 다 잰 것과 같다 (어긋남 ${gm.boundBad} · ${gm.nearBad})`);
  t.ok(gm.split && gm.rs, '구간 나누기 · 경로 점 찍기(끝점 그대로 · 구간마다 양 끝)');

  // ── 앞보기 함께 쓰기 — 같은 자리 · 같은 자료면 다시 셈하지 않는다 ─────────────
  const lm = await page.evaluate(() => {
    const o = { lat: 37.51, lon: 127.01, trk: 30, gs: 100, rate: 2 };
    const p1 = lookaheadPath(3, 12, o), p2 = lookaheadPath(3, 12, { ...o });
    const p3 = lookaheadPath(3, 12, { ...o, rate: 2.5 });
    const keep = { lat: S.lat, lon: S.lon, hdg: S.hdg, spd: S.spd, alt: S.alt, gps: gpsMode, at: lastGpsMs, elev: _tcElev };
    S.lat = 37.52; S.lon = 127.02; S.hdg = 45; S.spd = 0; S.alt = 3000;
    let reads = 0;
    _tcElev = () => { reads++; return 100; };
    const t1 = terrainProfile(20, 2); const r1 = reads;
    const t2 = terrainProfile(20, 2); const r2 = reads;
    _tcElev = () => { reads++; return 200; };                    // 높이 읽기가 바뀌면 다시
    const t3 = terrainProfile(20, 2);
    _tcElev = () => { reads++; return 100; }; terrainProfile(20, 2); const r4 = reads;
    _TC.seq++; terrainProfile(20, 2); const r5 = reads;          // 새 지형 칸이 들어오면 다시
    _tcElev = () => { reads++; return null; };                   // 모르는 칸이 있으면 두지 않는다
    terrainProfile(20, 2); const r6 = reads; terrainProfile(20, 2); const r7 = reads;
    _tcElev = () => 0;
    const keepObs = hzObstacles, data = { lines: [], obs: [{ id: 'mT', k: 'mast', lat: 37.53, lon: 127.03, h: 50, top: 900 }] };
    hzObstacles = () => data;
    const oa = obstThreats({ lat: 37.52, lon: 127.02, trk: 45, gs: 100, rate: 0, alt: 800 });
    const ob = obstThreats({ lat: 37.52, lon: 127.02, trk: 45, gs: 100, rate: 0, alt: 800 });
    const oc = obstThreats({ lat: 37.52, lon: 127.02, trk: 45, gs: 100, rate: 0, alt: 1200 });
    hzObstacles = keepObs;
    Object.assign(S, { lat: keep.lat, lon: keep.lon, hdg: keep.hdg, spd: keep.spd, alt: keep.alt }); gpsMode = keep.gps; lastGpsMs = keep.at; _tcElev = keep.elev;
    return {
      samePath: p1 === p2, otherPath: p1 !== p3 && p3.length === 13, memoMax: _lookMemo.size <= LOOK_MEMO,
      r1, r2, sameProf: t1 === t2, newElev: t3 !== t1 && t3.maxFt > t1.maxFt, r4, r5, r6, r7,
      sameObs: oa === ob && oa.length === 1, newAlt: oc !== oa && oc[0].clrFt === 300 && oa[0].clrFt === -100,
    };
  });
  t.ok(lm.samePath && lm.otherPath && lm.memoMax, '앞길 — 바탕이 같으면 같은 길을 함께 쓰고 · 선회율이 다르면 새로 셈한다');
  t.ok(lm.r1 === 21 && lm.r2 === 21 && lm.sameProf, `지형 단면 — 같은 길 · 같은 자료면 높이를 다시 읽지 않는다 (${lm.r1} → ${lm.r2})`);
  t.ok(lm.newElev && lm.r4 === 63 && lm.r5 === 84, `높이 읽기가 바뀌거나 새 지형 칸이 들어오면 다시 읽는다 (${lm.r4} · ${lm.r5})`);
  t.ok(lm.r6 === 105 && lm.r7 === 126, `모르는 칸이 있으면 두지 않고 다시 읽는다 — 받기를 다시 걸게 (${lm.r6} · ${lm.r7})`);
  t.ok(lm.sameObs && lm.newAlt, '장애물 — 같은 길 · 같은 고도 · 같은 자료면 앞서 셈한 것 · 고도가 바뀌면 다시');

  // ── 통과형(fly-over) 지점 ────────────────────────────────────────
  const fo = await page.evaluate(async () => {
    localStorage.setItem('fplPlanKt', '100');
    S.wps = [{ ident: 'A', lat: 37.0, lon: 127.0 }, { ident: 'B', lat: 37.5, lon: 127.0, flyover: true }, { ident: 'C', lat: 37.5, lon: 127.6 }];
    S.awp = 1; updateWpMarkers(); setSolo('map');
    const ll = routeLine.getLatLngs();
    const minB = Math.min(...ll.map(p => distance(p.lat, p.lng, 37.5, 127.0)));
    const f = flyOverTurn(1, 100);
    const tl = f.pts[f.pts.length - 1];
    const tangentErr = Math.abs(normAS(bearing(tl[0], tl[1], 37.5, 127.6) - f.outb));
    const north = Math.max(...ll.map(p => p.lat));
    // 자동 넘김은 지점 위를 지나야
    gpsMode = true; lastGpsMs = Date.now(); S.spd = 100; S.hdg = 0; S.lat = 37.5 - 0.45 / 60; S.lon = 127.0; _seqLast = { key: '', at: 0 };
    const early = gpsSeqCheck();
    // 선회 예고 — '통과 후'
    S.lat = 37.5 - (100 * 10 / 3600) / 60; _turnSaid = ''; turnAlertTick();
    const alert = document.getElementById('turn-alert').textContent;
    gpsMode = false;
    // 지점 카드의 선회 방식
    setSolo('plan'); fpWptOpen(1);
    const btns = [...document.querySelectorAll('.wpt-fly b')].map(b => b.className + ':' + b.textContent);
    document.querySelector('.wpt-fly b:not(.on)').click();
    const after = !!S.wps[1].flyover;
    return { minB, tangentErr, north, early, alert, btns, after, r: f.r };
  });
  t.ok(fo.minB < 0.001, `지점 위를 그대로 지난다 (${fo.minB.toFixed(4)}NM)`);
  t.ok(fo.north > 37.5 + fo.r * 0.9 / 60, '지난 뒤 바깥으로 돌아 나간다(지점보다 북쪽까지)');
  t.ok(fo.tangentErr < 1, `호 끝에서 다음 지점을 똑바로 향한다 (오차 ${fo.tangentErr.toFixed(2)}°)`);
  t.eq(fo.early, false, '통과형 지점은 미리 넘기지 않는다');
  t.ok(/B 통과 후 우선회/.test(fo.alert), `선회 예고: "${fo.alert}"`);
  t.ok(fo.btns.length === 2 && /on:.*fly-over/.test(fo.btns.join(' ')) && fo.after === false, '지점 카드에서 미리 돌기 · 지나서 돌기를 고른다');

  // ── 통합 검색 ───────────────────────────────────────────────────
  const se = await page.evaluate(() => {
    localStorage.setItem('tpFolders', JSON.stringify([{ name: '내 장소', pts: [{ name: 'HOMEBASE', lat: 37.3, lon: 127.3 }] }]));
    _idIdx = null;
    const r = q => { const x = identResolve(q); return x ? `${x.ident}:${x.kind}` : 'null'; };
    const out = { rkss: r('RKSS'), sel: r('SEL'), bopta: r('BOPTA'), user: r('HOMEBASE'), pbd: r('SEL270/15'), none: r('ZZZZZ'),
                  list: identSearch('RK', 6).map(x => x.ident + ':' + x.kind) };
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }]; S.awp = 0;
    setSolo('plan'); fpGo('IDENT'); fpInputBuf = 'BOP'; fpRender();
    out.sugg = [...document.querySelectorAll('.id-row')].map(x => x.innerText.replace(/\s+/g, ' '));
    [...document.querySelectorAll('.id-row')].find(x => /BOPTA/.test(x.innerText))?.click();
    out.added = S.wps[S.wps.length - 1].ident;
    fpGo('IDENT'); fpInputBuf = 'HOMEBASE';
    document.querySelector('[data-act="fpConfirmIdent"]').click();
    out.added2 = S.wps[S.wps.length - 1].ident;
    return out;
  });
  t.ok(se.rkss === 'RKSS:apt' && se.sel === 'SEL:vor' && se.bopta === 'BOPTA:fix' && se.user === 'HOMEBASE:user', `공항 · VOR · 픽스 · 내 포인트를 이름으로 (${se.rkss} ${se.sel} ${se.bopta} ${se.user})`);
  t.ok(/^SEL270\/15/.test(se.pbd) && se.none === 'null', '방위·거리 지점도 · 없는 이름은 없다');
  t.ok(se.sugg.length >= 2 && se.sugg.some(s => /BOPTA/.test(s)) && /^BOP/.test(se.sugg[0]) && /^BOP/.test(se.sugg[1]) && /픽스/.test(se.sugg[0]), `치는 동안 후보 — 이름이 그렇게 시작하는 것이 먼저, 같으면 가까운 것 (${se.sugg.slice(0, 3).join(' | ')})`);
  t.eq(se.added, 'BOPTA', '후보를 누르면 넣는다');
  t.eq(se.added2, 'HOMEBASE', 'Enter 로 내 포인트도 넣는다');

  // ── 이름 색인 하나 · 가까운 것 찾기 한 벌 ────────────────────────────────
  const ix = await page.evaluate(() => {
    _idIdx = null;
    const L = identIndex(), seen = new Map();
    let dup = 0;
    L.forEach(x => { const k = `${x.ident}@${x.lat.toFixed(3)},${x.lon.toFixed(3)}`; if (seen.has(k)) dup++; seen.set(k, x.kind); });
    const v = ENR_VORS.find(x => Number.isFinite(x.lat)), vk = seen.get(`${v.id}@${v.lat.toFixed(3)},${v.lon.toFixed(3)}`);
    const tf = Object.keys(TERMINAL_FIXES)[0];
    const f = identFind(v.id), fv = identFind(v.id, ['fix', 'vor']), none = identFind('ZZZZZ9');
    const pb = pbdBase('RKTU'), pv = pbdBase(v.id);
    const cp = coordParse(`${v.id}090/10`);
    // 가까운 것 — 줄 세운 첫째와 같다(헬기장 · 공항 · 최대 거리)
    let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let bad = 0;
    for (let k = 0; k < 50; k++) {
      const lat = 34 + rnd() * 4, lon = 126 + rnd() * 3;
      const s = AIRPORTS_KR.map(a => ({ a, d: distance(lat, lon, a.lat, a.lon) })).sort((p, q) => p.d - q.d)[0];
      const n = nearest(AIRPORTS_KR, lat, lon);
      if (!n || n.x !== s.a || Math.abs(n.d - s.d) > 1e-12) bad++;
      const m = nearest(AIRPORTS_KR, lat, lon, s.d - 1e-6);
      if (m) bad++;
    }
    return { n: L.length, dup, vk, tfOk: !!identFind(tf), f: f && f.kind, fv: fv && fv.kind, none, pb: pb && pb.lat === AIRPORTS_KR.find(a => a.icao === 'RKTU').lat,
      pv: pv && pv.lat === v.lat, cp: !!(cp && /R090/.test(cp.via || '')), bad, gone: typeof hzNearestHelis === 'function' && !/\.sort\(/.test(String(nearest)) };
  });
  t.ok(ix.n > 100 && ix.dup === 0, `이름 색인 — 같은 이름 · 같은 자리는 하나만(VOR 이 픽스로 또 들어가지 않는다) (${ix.n}개 · 겹침 ${ix.dup})`);
  t.ok(ix.vk === 'vor' && ix.f === 'vor' && ix.fv === 'vor' && ix.tfOk && ix.none === null, `VOR 은 VOR 로 한 번 · 이름이 꼭 같은 것 찾기(identFind) (${ix.vk})`);
  t.ok(ix.pb && ix.pv && ix.cp, '방위·거리 기준점 · VOR 래디얼도 같은 색인으로 찾는다');
  t.ok(ix.bad === 0 && ix.gone, `가까운 것 찾기 한 벌(nearest) — 줄 세운 첫째와 같고 · 최대 거리를 넘으면 없다 (어긋남 ${ix.bad})`);

  // ── 장애물 자료 저장 한도 ────────────────────────────────────────
  const hs = await page.evaluate(async () => {
    const ix = {}; for (let k = 0; k < HZ_MAX_CELLS + 15; k++) ix['o:9:' + k] = [k, 1000];
    _hzIndexSave(ix);
    const gone = _hzEvict();
    const st = hzStats();
    const d = await diagCollect();
    const row = d.sec.flatMap(s => s.rows).find(r => /장애물 · 헬기장 자료/.test(r[0]));
    const jobs = d.sec.find(s => /주기 작업/.test(s.t));
    const oldest = Object.keys(_hzIndex()).includes('o:9:0');
    _hzIndexSave({});
    return { gone, cells: st.cells, row: row && row[1], jobs: !!jobs, oldest };
  });
  t.ok(hs.gone === 15 && hs.cells === 600 && !hs.oldest, `한도(${600}칸)를 넘으면 오래 안 쓴 칸부터 지운다 (${hs.gone}칸)`);
  t.ok(/600칸/.test(hs.row || '') && hs.jobs, `진단 화면에 용량 · 주기 작업 (${hs.row})`);

  // ── 자료 갱신(앱 업데이트 없이) ─────────────────────────────────────
  const du = await page.evaluate(async () => {
    const ss = AIRFIELD_INFO.find(a => a.code === 'SS'), keep = ss.twr, nNdb = NAVAID_NDB.length;
    window.__upd = { format: 1, published: '2026-12-01', asOf: { 'airfield-info': '2026-12' },
      patches: { AIRFIELD_INFO: [{ match: { code: 'SS' }, set: { twr: '118.15, 240.9' } }] },
      add: { NAVAID_NDB: [{ id: 'TSTNDB', name: 'TEST', freq: '300', lat: 37.0, lon: 127.0 }] }, remove: {} };
    await dataUpdFetch(true);
    const r = { twr: ss.twr, ndb: NAVAID_NDB.length - nNdb, applied: dataUpdApplied,
                asof: dataValidity().sets.find(s => s.file === 'airfield-info'), saved: !!localStorage.getItem('dataUpd') };
    _idIdx = null; r.found = (identResolve('TSTNDB') || {}).kind;
    r.again = dataUpdApply(window.__upd);
    r.ndb2 = NAVAID_NDB.length - nNdb;
    setSolo('cdu'); switchMode('DATAV');
    r.scr = document.getElementById('mainContentArea').innerText;
    ss.twr = keep; const k = NAVAID_NDB.findIndex(n => n.id === 'TSTNDB'); if (k >= 0) NAVAID_NDB.splice(k, 1);
    localStorage.removeItem('dataUpd'); dataUpd = null;
    return r;
  });
  t.ok(du.twr === '118.15, 240.9' && du.ndb === 1 && du.applied === 2 && du.saved, '받은 갱신 파일을 내장 자료에 덧씌운다(주파수 고침 · NDB 추가)');
  t.ok(du.asof.asOf === '2026-12' && !du.asof.warn, `자료 유효기간 화면의 기준일도 바뀐다 (${du.asof.asOf})`);
  t.eq(du.found, 'ndb', '새 자료는 검색에도 바로');
  t.ok(du.ndb2 === 1, '같은 갱신을 두 번 적용해도 한 번과 같다');
  t.ok(/받은 판 2026-12-01/.test(du.scr) && /자료 새로 받기/.test(du.scr), '자료 유효기간 화면에 받은 판 · 새로 받기');

  // ── 단위(m · km) ───────────────────────────────────────────────
  const un = await page.evaluate(async () => {
    setUnit('alt', 'm'); setUnit('dist', 'km');
    const lbl = msaLabelHtml(1800, '');
    const asp = _aspcFmtFt(6000);
    const dist = uDistC(1.8);
    setUnit('alt', 'ft'); setUnit('dist', 'NM');
    return { lbl, asp, dist };
  });
  t.ok(/550/.test(un.lbl) && un.asp === '1,829m' && un.dist === '3.3km', `MSA 격자 · 공역 높이 · 거리 (${un.asp} · ${un.dist})`);

  // ── 새 기능 안내 ────────────────────────────────────────────────
  const tp = await page.evaluate(async () => {
    localStorage.removeItem('tipSeen'); tipsForce = true;
    S.wps = [{ ident: 'A', lat: 36.40, lon: 127.90 }, { ident: 'B', lat: 36.50, lon: 128.05 }]; S.awp = 1;
    setSolo('plan'); fpGo('LIST');
    // 지점 목록이 늘 보이도록 키운 뒤로 브리핑 단추는 굴려야 보인다
    document.querySelector('#fp-content-area [data-act="briefOpen"]')?.scrollIntoView({ block: 'center' });
    tipsTick();
    const el = document.querySelector('.app-tip');
    const r = { txt: el ? el.innerText : '', seen: Object.keys(JSON.parse(localStorage.getItem('tipSeen') || '{}')) };
    document.querySelector('.app-tip [data-act="tipHide"]')?.click();
    r.closed = !document.querySelector('.app-tip');
    tipsTick();
    r.next = document.querySelector('.app-tip')?.innerText || '';
    tipHide(); tipsReset(); tipsForce = false;
    r.reset = localStorage.getItem('tipSeen');
    tipsTick(); r.auto = !!document.querySelector('.app-tip');   // 자동 검사 중에는 스스로 띄우지 않는다
    return r;
  });
  t.ok(/브리핑/.test(tp.txt) && tp.seen.includes('brief'), `처음 보는 기능 곁에 말풍선 (${tp.txt.split('\n')[0]})`);
  t.ok(tp.closed && !/브리핑/.test(tp.next), `닫으면 다음 것은 그다음에, 본 것은 다시 띄우지 않는다 (${tp.next.split('\n')[0]})`);
  t.ok(tp.reset === null && !tp.auto, 'Setting 에서 다시 보기 · 자동 검사 중에는 띄우지 않는다');
  // 다 보았으면 말풍선 일을 멈춘다(1.5초마다 깨어 저장소를 읽지 않는다) · 다시 보기를 누르면 다시 건다
  const tstop = await page.evaluate(() => {
    tipsForce = true; tipHide();
    const all = {}; TIPS.forEach(x => { all[x.key] = 1; }); appStore.set('tipSeen', all);
    const had = _jobs.some(j => j.name === 'tips' && !j.done);
    tipsTick();
    const stopped = !_jobs.some(j => j.name === 'tips' && !j.done);
    tipsReset();
    const armed = _jobs.filter(j => j.name === 'tips' && !j.done).length;
    tipsReset();
    const once = _jobs.filter(j => j.name === 'tips' && !j.done).length;
    tipsForce = false; document.querySelectorAll('.ui-toast-wrap, .ui-toast').forEach(e => e.remove());
    return { had, stopped, armed, once };
  });
  t.ok(tstop.had && tstop.stopped && tstop.armed === 1 && tstop.once === 1, `다 본 뒤에는 말풍선 일이 멈추고 다시 보기로 한 번만 다시 건다 (${JSON.stringify(tstop)})`);

  // ── 색만으로 가르지 않기 ─────────────────────────────────────────
  const nc = await page.evaluate(() => {
    _fpWx.RKSS = Object.assign({ raw: 'RKSS 010000Z 32025G35KT 3000 BR BKN008', t: Date.now() }, metarParse('RKSS 010000Z 32025G35KT 3000 BR BKN008'));
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKTU', lat: 36.7166, lon: 127.499 }]; S.awp = 1;
    const mini = fpWxMini();
    setSolo('cdu'); switchMode('BRIEF');
    const cells = [...document.querySelectorAll('.br-cell i')].map(i => i.textContent).join('');
    return { mini, cells };
  });
  t.ok(/wx-MVFR/.test(nc.mini), '기상 점은 등급마다 모양이 다르다');
  t.ok(/✖/.test(nc.cells) && /[✓▲–]/.test(nc.cells), `브리핑 신호등에 기호 (${nc.cells})`);

  // ── 설정 화면 — 줄 모양은 CSS 클래스 · 켜고 꺼도 보던 자리 · 화면 묶음 이름은 지금 상태에서 ─────
  const sst = await page.evaluate(() => {
    setSolo('cdu'); switchMode('SETTINGS');
    const a = document.getElementById('mainContentArea');
    const r = { html: a.innerHTML.length, rows: a.querySelectorAll('.st-row').length, styled: a.querySelectorAll('.st-row[style], .st-row [style]').length };
    a.scrollTop = 300; r.y0 = a.scrollTop;
    const n0 = nightMode, sel = '[data-act="_setToggle"][data-arg=\'["night"]\']';
    a.querySelector(sel).click();
    r.y1 = document.getElementById('mainContentArea').scrollTop;
    r.flip = document.querySelector(sel).classList.contains('on') === !n0 && nightMode === !n0;
    document.querySelector(sel).click();
    txtPresetSet('big'); r.big = txtPresetCur(); dsDimSet(0.2); r.mine = txtPresetCur(); txtPresetSet('base'); r.base = txtPresetCur();
    r.bad = setUnit('alt', 'yard'); r.alt = unitAlt;
    document.querySelectorAll('.ui-toast-wrap, .ui-toast').forEach(e => e.remove());
    setSolo('map');
    return r;
  });
  t.ok(sst.rows >= 30 && sst.styled === 0, `설정 줄은 CSS 클래스로 그린다 (줄 ${sst.rows} · 글자 꾸밈 ${sst.styled} · ${Math.round(sst.html / 1024)}KB)`);
  t.ok(sst.y0 > 0 && sst.y1 === sst.y0 && sst.flip, `켜고 꺼도 보던 자리 그대로 (${sst.y0} → ${sst.y1})`);
  t.ok(sst.big === 'big' && sst.mine === '' && sst.base === 'base', `화면 묶음 이름은 지금 상태에서 — 따로 바꾸면 '내 설정' (${sst.big} · ${sst.mine || '내 설정'} · ${sst.base})`);
  t.ok(sst.bad === false && sst.alt !== 'yard', '맞지 않는 단위는 setUnit 이 받지 않는다');

  // ── 다시 재기 — 크기가 그대로면 계기 그림판을 새로 만들지 않는다 ─────────────
  const fit = await page.evaluate(() => {
    setSolo('pfd'); fitAppViewport();
    const d = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width');
    let sets = 0;
    Object.defineProperty(cvs, 'width', { configurable: true, get() { return d.get.call(this); }, set(v) { sets++; d.set.call(this, v); } });
    const n0 = pfdDrawN;
    fitAppViewport(); fitAppViewport(); fitAppViewport();
    const r = { sets, draws: pfdDrawN - n0, again: resizePFD() };
    delete cvs.width;
    const wrap = document.getElementById('pfd-wrap');
    r.fits = cvs.width === wrap.clientWidth && cvs.height === wrap.clientHeight;
    setSolo('map');
    return r;
  });
  t.ok(fit.sets === 0 && fit.draws === 0 && fit.again === false && fit.fits,
    `크기가 그대로면 다시 재도 그림판을 새로 만들거나 다시 그리지 않는다 (새로 ${fit.sets} · 그림 ${fit.draws})`);

  // ── 시작 — 되살린 세션이면 위치를 따로 묻지 않고 그 자리를 둔다 ─────────────
  {
    const [ctx, p] = await openFresh(page.context().browser(), page.url(), { skipIntro: true, settle: 900, init: () => {
      window.__geoAsk = 0;
      const g = navigator.geolocation, orig = g.getCurrentPosition.bind(g);
      g.getCurrentPosition = (ok, err, o) => { window.__geoAsk++; return orig(ok, err, o); };
      localStorage.setItem('flightSession', JSON.stringify({ v: 1, ts: Date.now(), gps: false,
        s: { lat: 35.1, lon: 129.05, hdg: 90, spd: 0, alt: 1000, wps: [] }, view: { screen: 'map' } }));
    } });
    try {
      const st = await p.evaluate(() => ({ ask: window.__geoAsk, lat: S.lat, lon: S.lon, errs: 0 }));
      t.ok(st.ask === 0 && st.lat === 35.1 && st.lon === 129.05,
        `되살린 세션은 시작 위치를 따로 묻지 않고 그 자리를 지킨다 (물음 ${st.ask} · ${st.lat},${st.lon})`);
      t.eq(p.errs.length, 0, `시작 시 페이지 오류 없음 (${p.errs.slice(0, 2).join(' | ')})`);
    } finally { await ctx.close(); }
  }

  t.eq((page.errors || []).length, 0, `페이지 오류 없음 (${(page.errors || []).slice(0, 2).join(' | ')})`);
  await page.evaluate(() => { S.wps = []; S.awp = -1; updateWpMarkers(); delete window.fetch; localStorage.removeItem('tpFolders'); });
}
