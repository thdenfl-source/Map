// 3D 시점(조종석 · 외부)과 항공 입체(경로 · 공역 · 체크포인트) — js/31-view3d.js
//
//   · 맵창 버튼 줄의 2D / 3D 단추 — '⋯ 더 보기' 를 열지 않고 바로 바꾼다
//   · 3D 화면의 시점 단추 — 조종석(내 자리 눈높이) · 외부(항공기 뒤 상공). 자유 · 입체 단추와 설명 글은 없다
//   · 입체는 해면 기준(MSL) 높이 — 조각마다 '고도 − 그 자리 지형 높이' 로 세운다
// 카메라는 눈으로 보기 어려우니 카메라 자리 · 방위 · 기울기 숫자로 잡는다.
import { installCamPos } from '../lib/env.mjs';
export const name = '3D 시점 · 항공 입체';

const LAT = 37.4602, LON = 126.4407;
const normAS = a => { a = ((a % 360) + 360) % 360; return a > 180 ? a - 360 : a; };

export async function run(page, t) {
  await installCamPos(page);   // 3D 카메라 자리(maplibre 6 — 공개 값으로 셈)
  // ── ① 버튼 ─────────────────────────────────────────────────────────
  const ui = await page.evaluate(() => {
    const b = document.getElementById('dim-btn');
    const bar = document.getElementById('v3-bar');
    const inline = [...document.querySelectorAll('#dim-btn, #v3-bar button')].some(x => x.hasAttribute('onclick'));
    return {
      inRail: !!(b && b.closest('#map-sim-bar')), label: b && b.textContent,
      beforeMore: !!(b && b.nextElementSibling && b.nextElementSibling.id === 'more-btn'),
      inMap3d: !!(bar && bar.closest('#map3d')),
      cams: bar ? [...bar.querySelectorAll('[data-cam]')].map(x => x.textContent + ':' + x.dataset.cam) : [],
      acts: bar ? [...bar.querySelectorAll('button')].map(x => x.dataset.act) : [],
      text: bar ? bar.textContent.replace(/\s+/g, ' ').trim() : '',
      objsFn: typeof v3ToggleObjs, objsKey: localStorage.getItem('v3Objs'),
      inline,
      vis: [...document.querySelectorAll('#map-lsk button')].filter(x => x.getBoundingClientRect().width).length,
    };
  });
  t.ok(ui.inRail && ui.beforeMore && ui.label === '2D', `맵창 버튼 줄에 2D/3D 단추 (${ui.label})`);
  t.ok(ui.vis <= 8, `버튼 줄은 8개 이하를 지킨다 (${ui.vis}개)`);
  t.ok(ui.inMap3d && ui.cams.join(',') === '조종석:cockpit,외부:chase', `3D 화면에 시점 단추는 조종석 · 외부 둘 (${ui.cams.join(',')})`);
  t.ok(!/자유|입체|참고용/.test(ui.text) && ui.objsFn === 'undefined' && ui.objsKey === null,
    `자유 · 입체 단추와 '지형·입체 참고용' 글은 없다 (${ui.text})`);
  t.ok(ui.acts.length === 2 && ui.acts.every(a => a === 'v3SetCam') && !ui.inline, '단추는 data-act 로 잇는다(인라인 처리기 없음)');

  // ── ② 카메라 자리 계산 ────────────────────────────────────────────
  const pose = await page.evaluate(([lat, lon]) => {
    const st = { lat, lon, hdg: 90, alt: 1000, agl: 900 };
    const c = v3CamPose('chase', st), k = v3CamPose('cockpit', st);
    return {
      chaseBehind: c.from[1] < lon && Math.abs(c.from[0] - lat) < 1e-3,
      chaseBackM: distance(lat, lon, c.from[0], c.from[1]) * 1852, chaseUp: c.fromAlt - 1000,
      chaseAhead: c.to[1] > lon,
      // 카메라에서 항공기로 내려다보는 각과 카메라에서 바라볼 곳(땅)으로 내려다보는 각이 같다 → 항공기가 화면 가운데
      angAc: Math.atan2(c.fromAlt - 1000, distance(lat, lon, c.from[0], c.from[1]) * 1852),
      angTo: Math.atan2(c.fromAlt - 100, distance(c.from[0], c.from[1], c.to[0], c.to[1]) * 1852),
      ckAt: distance(lat, lon, k.from[0], k.from[1]) * 1852, ckEye: k.fromAlt - 1000,
      ckAhead: k.to[1] > lon && Math.abs(k.to[0] - lat) < 1e-3,
    };
  }, [LAT, LON]);
  t.ok(pose.chaseBehind && pose.chaseAhead && pose.chaseBackM >= 300 && pose.chaseBackM <= 1500 && pose.chaseUp > 0,
    `외부 보기는 항공기 뒤 ${Math.round(pose.chaseBackM)}m · 위 ${Math.round(pose.chaseUp)}m 에서 기수 쪽을 본다`);
  t.ok(Math.abs(pose.angAc - pose.angTo) < 0.02, `외부 보기의 시선이 항공기를 지난다 (${(pose.angAc * 57.3).toFixed(1)}° · ${(pose.angTo * 57.3).toFixed(1)}°)`);
  t.ok(pose.ckAt < 1 && pose.ckEye > 0 && pose.ckEye < 5 && pose.ckAhead, `조종석 보기는 내 자리 눈높이에서 기수 쪽 (눈 +${pose.ckEye}m)`);

  // ── ③ 입체 높이(MSL) ──────────────────────────────────────────────
  // 지형 높이를 200m 로 고정해 '고도 − 지형' 을 확인한다
  const msl = await page.evaluate(() => {
    const realElev = _tcElev;
    window._tcElev = () => 200;
    const saved = { wps: S.wps, awp: S.awp, plan: planAltFt, on: Object.assign({}, aspcOn), vfr: vfrLayerOn };
    try {
      S.wps = [{ ident: 'AAA', lat: 37.40, lon: 126.40 }, { ident: 'BBB', lat: 37.50, lon: 126.40 }];
      S.awp = 1; planAltFt = 1500;
      const R = _v3Route(), P = _v3Points([37.45, 126.40]);
      const topFt = R.ribbon.map(f => f.properties.h);
      // 공역 — 하한 GND · 상한 FL 숫자로 읽히는 것 하나
      const a = AIRSPACE_DB.find(x => { const r = aspcAltRange(x.alt, 0); return r && r.lo === -Infinity && r.hi !== Infinity && r.hi < 25000 && (x.poly || x.circle); });
      for (const k of Object.keys(aspcOn)) delete aspcOn[k];
      let A = null, hiFt = null;
      if (a) {
        aspcOn[a.id] = true;
        const c = a.circle ? a.circle.c : a.poly[0];
        A = _v3Airspaces(c); hiFt = aspcAltRange(a.alt, 0).hi;
      }
      return {
        n: R.ribbon.length, curtain: R.curtain.length, wantN: Math.ceil(distance(37.40, 126.40, 37.50, 126.40) / 0.25 - 1e-9),
        topMin: Math.min(...topFt), topMax: Math.max(...topFt), want: 1500 * 0.3048 - 200,
        act: R.ribbon.every(f => f.properties.c === '#ff3df0'),
        curtainBase: R.curtain.every(f => f.properties.b === 0),
        wp: P.labels.filter(l => l.k !== 'vfr').map(l => l.t).join(','),
        aspc: a && a.id, walls: A ? A.walls.length : 0,
        wallLo: A && A.walls.length ? A.walls[0].properties.b : null,
        wallHi: A && A.walls.length ? A.walls[0].properties.h : null, wantHi: hiFt == null ? null : hiFt * 0.3048 - 200,
      };
    } finally {
      window._tcElev = realElev;
      S.wps = saved.wps; S.awp = saved.awp; planAltFt = saved.plan;
      for (const k of Object.keys(aspcOn)) delete aspcOn[k];
      Object.assign(aspcOn, saved.on);
    }
  });
  // 0.1° 위도 ≈ 6NM → 0.25NM 조각 24~25개
  t.ok(msl.n === msl.wantN && msl.curtain === msl.wantN && msl.n >= 24, `경로를 0.25NM 조각으로 세운다 (리본 ${msl.n} · 커튼 ${msl.curtain})`);
  t.ok(Math.abs(msl.topMin - msl.want) < 0.5 && Math.abs(msl.topMax - msl.want) < 0.5,
    `리본 윗면 = 계획 고도 1,500ft − 지형 200m = ${msl.want.toFixed(1)}m (${msl.topMin.toFixed(1)})`);
  t.ok(msl.act && msl.curtainBase, '지금 다리는 마젠타 · 커튼은 땅에서부터');
  t.eq(msl.wp, 'AAA,BBB', '계획 지점마다 기둥 · 이름표');
  t.ok(msl.aspc && msl.walls > 0 && msl.wallLo === 0 && Math.abs(msl.wallHi - msl.wantHi) < 0.5,
    `공역 벽은 하한~상한 MSL 로 (${msl.aspc} · 벽 ${msl.walls}조각 · 위 ${msl.wallHi && msl.wallHi.toFixed(0)}m)`);

  // ── ④ 3D 로 바꾸고 시점 고르기 ────────────────────────────────────
  const on = await page.evaluate(async ([lat, lon]) => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    S.lat = lat; S.lon = lon; S.hdg = 90; S.alt = 3000;
    if (followMode) toggleFollow();
    await appVendor('maplibre');   // 3D 라이브러리는 처음 쓸 때 붙는다 — 미리 읽어 둔다
    document.getElementById('dim-btn').click();
    for (let n = 0; n < 40 && !_ml3dReady; n++) await wait(50);
    for (let n = 0; n < 60 && !(_ml3d && _ml3d.getSource('ac-trail')); n++) await wait(50);   // 스타일이 읽힐 때까지(타일은 기다리지 않는다)
    v3Tick();
    const built = !!_ml3d.getLayer('v3-ribbon') && !!_ml3d.getLayer('v3-walls') && _ml3d.getTerrain().exaggeration === 1;
    return { built, on: _view3dOn, label: document.getElementById('dim-btn').textContent, bar: document.getElementById('v3-bar').classList.contains('active') };
  }, [LAT, LON]);
  t.ok(on.built, '타일을 못 받아도(통신 끊김) 입체 층을 올리고 지형은 실제 높이(과장 1배)로');
  t.ok(on.on && on.label === '3D' && on.bar, `2D/3D 단추로 3D 가 켜지고 시점 단추가 보인다 (${on.label})`);

  // 카메라 자리(경위도 · 높이 m)
  const camAt = () => page.evaluate(() => {
    const p = camPos3d(), ll = p.lngLat;
    return { lat: ll.lat, lon: ll.lng, alt: p.altitude, b: Math.round(normA(_ml3d.getBearing())), pitch: Math.round(_ml3d.getPitch()),
             follow: followMode, cam: V3.cam, mk: _ml3dMarker ? _ml3dMarker.getElement().style.display : 'none' };
  });
  const pick = async mode => {
    await page.evaluate(m => { document.querySelector(`#v3-bar [data-cam="${m}"]`).click(); updateAcOnMap(); }, mode);
    await page.waitForTimeout(150);
    return camAt();
  };
  const ch = await pick('chase');
  t.ok(ch.cam === 'chase' && ch.follow, '외부 보기를 고르면 따라가기가 켜진다');
  t.ok(ch.b === 90 && ch.lon < LON && ch.pitch >= 50 && ch.pitch <= 85,
    `외부 보기 — 기수(090°) 쪽을 항공기 뒤에서 (방위 ${ch.b}° · 기울기 ${ch.pitch}° · 카메라 경도 ${ch.lon.toFixed(4)})`);
  t.ok(ch.mk === 'none', '외부 보기에서는 지면에 붙는 표식 대신 고도에 띄운 항공기를 그린다');

  const ck = await pick('cockpit');
  const ckD = Math.hypot((ck.lat - LAT) * 111000, (ck.lon - LON) * 88000);
  t.ok(ck.cam === 'cockpit' && ck.b === 90 && ckD < 30 && ck.pitch >= 75,
    `조종석 보기 — 내 자리(${ckD.toFixed(0)}m)에서 기수 방향으로 (기울기 ${ck.pitch}°)`);
  t.ok(Math.abs(ck.alt - 3000 * 0.3048) < 400, `카메라 높이가 항공기 고도 근처 (${Math.round(ck.alt)}m)`);

  // 비행 중 — 기수가 바뀌면 시점도 따라 돈다(툭 꺾지 않고 0.35초 남짓에 걸쳐)
  const turn = await page.evaluate(async () => {
    const w = ms => new Promise(r => setTimeout(r, ms));
    // 그림 박자마다 방위를 적어 사이 값이 있었는지 본다 — 0.12초 뒤 한 번만 보면 느린 CI(2코어)에서 타이머가 늦게 깨어 이미 다 돈 뒤였다
    const seen = []; let stop = false;
    const tick = () => { seen.push(Math.round(normA(_ml3d.getBearing()))); if (!stop) requestAnimationFrame(tick); };
    S.hdg = 180; updateAcOnMap(); requestAnimationFrame(tick);
    await w(1800); stop = true;
    const mid = seen.find(b => b > 90 && b < 180);
    return { mid, n: seen.length, first: seen[0], end: Math.round(normA(_ml3d.getBearing())) };
  });
  t.ok(turn.mid != null, `기수가 바뀌면 시점이 매끄럽게 돈다 — 사이 값 ${turn.mid}° (그림 ${turn.n}번 · 처음 ${turn.first}°)`);
  t.eq(turn.end, 180, `기수를 따라 시점이 돈다 (${turn.end}°)`);

  // ── GPS 측정 사이도 매끄럽게 — 속도 · 항적으로 이어 그린다 ─────────────
  const sm = await page.evaluate(async () => {
    const w = ms => new Promise(r => setTimeout(r, ms));
    const camLon = () => camPos3d().lngLat.lng;
    const keep = { lat: S.lat, lon: S.lon, hdg: S.hdg, spd: S.spd, vs: S.vs, alt: S.alt };
    // 동쪽(090°)으로 120kt — 1초마다 GPS 가 오는 것처럼 S 를 옮긴다
    S.hdg = 90; S.spd = 120; S.vs = 0; S.lat = 37.40; S.lon = 126.40; S.alt = 3000;
    const fix = () => { const p = destPoint(S.lat, S.lon, 90, 120 / 3600); S.lat = p[0]; S.lon = p[1]; updateAcOnMap(); };
    updateAcOnMap(); await w(1000); fix(); await w(1000);
    // 다음 측정까지 1초 동안 카메라가 몇 번이나 · 얼마나 고르게 움직이나
    // (시험 브라우저는 소프트웨어로 그려 화면이 느리다 — 실제 지난 시간으로 잰다.
    //  CI 기기에서 한 화면이 1초 가까이 멈추면 값을 몇 개 못 모으므로, 그때는 다음 측정(1초 간격 그대로)에서 다시 잰다)
    let xs = [], ts = [], tFix = 0;
    // 두 점만으로는 한 화면 늦게 그린 것과 뒤로 간 것을 가르지 못한다 — 세 점 넘게 모일 때까지(CI 가 느리면 더 여러 번)
    for (let k = 0; k < 6 && xs.length < 3; k++) {
      if (k) { const left = 1000 - (performance.now() - tFix); if (left > 0) await w(left); }
      fix(); tFix = performance.now(); xs = []; ts = [];
      while (performance.now() - tFix < 900) { await w(60); xs.push(camLon()); ts.push(performance.now()); }
    }
    // 같은 순간의 두 자리를 견준다 — 직전 화면(초당 몇 번 못 그리는 시험 기기에서는 0.5초 전일 수 있다)이 아니라
    // 지금 그릴 자리(새 측정 없이) ↔ 새 측정을 받은 뒤 그릴 자리. 그 차이가 '툭 뜀'이다.
    updateAcOnMap(); const before = camLon(); fix(); const after = camLon();
    const step = (xs[xs.length - 1] - xs[0]) / (ts[ts.length - 1] - ts[0]) * 100;   // 0.1초마다 나아간 경도
    const moves = xs.slice(1).filter((x, i) => x > xs[i]).length, back = xs.slice(1).some((x, i) => x < xs[i]);
    // 제자리 비행(속도 0 · 위치가 1m 안에서 흔들림)은 내다보지 않는다
    S.spd = 0;
    const jit = d => { S.lon += d / (111320 * Math.cos(S.lat * Math.PI / 180)); updateAcOnMap(); };
    jit(0.5); await w(500); jit(-0.5); await w(500); jit(0.5);
    await w(800); const h0 = camLon(); await w(800); const h1 = camLon();
    Object.assign(S, keep); updateAcOnMap();
    return { n: xs.length, moves, back, step, jump: Math.abs(after - before), hover: Math.abs(h1 - h0), S: S.lon === keep.lon };
  });
  const per100 = 120 / 3600 * 0.1 / (60 * Math.cos(37.4 * Math.PI / 180));   // 0.1초에 나아갈 경도(°)
  // 화면을 1초에 세 번도 못 그리는 CI 기기에서는 고르기를 잴 수 없다 — 그때만 건너뛴다(로컬 · 실제 기기에서는 늘 잰다)
  const slow = sm.n < 3;
  t.ok(slow || (sm.moves >= Math.min(3, sm.n - 1) && !sm.back && sm.step > per100 * 0.6 && sm.step < per100 * 1.5),
    slow ? `측정 사이 카메라 고르기 — 화면이 너무 느려 잴 수 없어 건너뜀 (1초에 ${sm.n}번 그림)`
         : `측정 사이에도 카메라가 속도대로 계속 나아간다 (속도의 ${(sm.step / per100 * 100).toFixed(0)}% · ${sm.moves}/${sm.n - 1}번 앞으로 · 뒤로 감 ${sm.back ? '있음' : '없음'})`);
  t.ok(sm.jump < per100 * 3, `새 측정이 와도 툭 뛰지 않는다 (${(sm.jump / per100).toFixed(2)} × 0.1초 거리)`);
  t.ok(sm.hover < per100 * 0.2, '속도가 0 이면 앞으로 내다보지 않는다');

  // ── 외부 보기 카메라 손잡이(가깝게 · 멀리 · 위 · 아래 · 좌 · 우) ─────────
  const pad = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    v3ChaseStep('reset');
    v3SetCam('chase'); updateAcOnMap(); await wait(80);
    const el = document.getElementById('v3-pad');
    const shown = el.classList.contains('active') && getComputedStyle(el).display !== 'none';
    const zoomHidden = getComputedStyle(document.getElementById('ds-zoom')).visibility === 'hidden';
    const camD = () => { const c = camPos3d(); return { d: distance(S.lat, S.lon, c.lngLat.lat, c.lngLat.lng) * 1852, alt: c.altitude, pitch: _ml3d.getPitch(), b: normA(_ml3d.getBearing()) }; };
    const press = async (d, n) => { for (let i = 0; i < n; i++) { const b = el.querySelector(`[data-v3pad="${d}"]`); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); } await wait(40); return camD(); };
    const c0 = camD();
    const cin = await press('in', 3), cout = await press('out', 6);
    await press('reset', 1);
    const cup = await press('up', 5), c1 = (await press('reset', 1));
    const cdown = await press('down', 2);
    await press('reset', 1);
    const cl = await press('left', 9);            // 90° 왼쪽으로 돈다 — 시선은 기수에서 90° 틀어진다
    const read = el.querySelector('.v3-pad-read').textContent;
    await press('reset', 1);
    const back = camD(), saved = JSON.parse(localStorage.getItem('v3Chase'));
    // 누르고 있으면 계속 — 0.38초 뒤부터 되풀이
    const b = el.querySelector('[data-v3pad="up"]');
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await wait(700);
    b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    const held = V3.chase.el; await press('reset', 1);
    return { shown, zoomHidden, c0, cin, cout, cup, c1, cdown, cl, read, back, saved, held, hdg: S.hdg };
  });
  t.ok(pad.shown && pad.zoomHidden, '외부 보기에서 카메라 손잡이가 보이고 지도 ＋/− 는 숨는다');
  t.ok(pad.cin.d < pad.c0.d * 0.8 && pad.cout.d > pad.c0.d * 1.3, `가깝게 · 멀리 (${Math.round(pad.c0.d)}m → ${Math.round(pad.cin.d)} · ${Math.round(pad.cout.d)}m)`);
  t.ok(pad.cup.pitch < pad.c1.pitch - 10 && pad.cdown.pitch > pad.c1.pitch, `위에서 내려다보기 · 낮추기 (기울기 ${Math.round(pad.c1.pitch)}° → 위 ${Math.round(pad.cup.pitch)}° · 아래 ${Math.round(pad.cdown.pitch)}°)`);
  const dB = Math.abs(normAS(pad.cl.b - pad.hdg));
  t.ok(dB > 80 && dB < 100 && /좌 90°/.test(pad.read), `좌우로 항공기 둘레를 돈다 (시선 ${Math.round(pad.cl.b)}° · 기수 ${pad.hdg}° · ${pad.read})`);
  t.ok(Math.abs(pad.back.d - pad.c0.d) < 5 && Math.abs(normAS(pad.back.b - pad.hdg)) < 1 && pad.saved.az === 0 && pad.saved.k === 1, '⟲ 는 기본(바로 뒤)으로 · 손잡이 값은 기억한다');
  t.ok(pad.held > 13, `누르고 있으면 계속 움직인다 (10° → ${pad.held}°)`);

  // 겹치지 않게 — 넓은 화면 · 가로 폰 · 세로 폰에서 3D 단추가 지도 위 다른 것을 덮지 않는다
  const vp0 = page.viewportSize(), lay = [];
  for (const [w, h] of [[1400, 900], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    lay.push(await page.evaluate(([w, h]) => {
      navGo('map'); _v3Layout();
      const R = id => { const e = typeof id === 'string' ? document.getElementById(id) : id; if (!e) return null; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return r.width ? r : null; };
      const hit = (a, b) => a && b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      const bar = R('v3-bar'), pad = R('v3-pad'), host = R('map3d');
      const others = ['map-databar', 'map-lsk', 'map-status', 'map-dock', 'map-scale'].map(id => [id, R(id)]);
      const bad = [];
      for (const [id, r] of others) { if (hit(bar, r)) bad.push('bar×' + id); if (hit(pad, r)) bad.push('pad×' + id); }
      if (hit(bar, pad)) bad.push('bar×pad');
      const inside = [bar, pad].every(r => r && r.left >= host.left - 1 && r.right <= host.right + 1 && r.top >= host.top - 1 && r.bottom <= host.bottom + 1);
      const at = document.querySelector('#map3d .maplibregl-ctrl-attrib');
      return { vp: `${w}x${h}`, bad, inside, attrOpen: !!(at && at.classList.contains('maplibregl-compact-show')) };
    }, [w, h]));
  }
  await page.setViewportSize(vp0);
  t.ok(lay.every(l => !l.bad.length && l.inside), `3D 단추는 정보 줄 · 버튼 줄 · 칩 · 다음 지점과 겹치지 않는다 (${lay.map(l => l.vp + (l.bad.length ? '✗' + l.bad.join('/') : '') + (l.inside ? '' : '✗밖')).join(' · ')})`);
  t.ok(lay.every(l => !l.attrOpen), '지도 출처 글은 (i) 로 접어 둔다');

  // 손으로 지도를 옮겨 따라가기가 꺼지면 — 시점을 놓고(단추 · 손잡이 끔) 원래 표식이 돌아온다. 외부를 누르면 다시 잡는다.
  const free = await page.evaluate(async () => {
    const on = () => [...document.querySelectorAll('#v3-bar [data-cam].on')].map(x => x.dataset.cam).join(',');
    if (V3.cam !== 'chase') v3SetCam('chase');
    toggleFollow();
    v3Tick();
    const r = { cam: V3.cam, on: on(), mk: _ml3dMarker ? _ml3dMarker.getElement().style.display : '',
                pad: document.getElementById('v3-pad').classList.contains('active'),
                ac: (_ml3d.getSource('v3-ac')._data || {}).features };
    document.querySelector('#v3-bar [data-cam="chase"]').click(); updateAcOnMap();
    await new Promise(res => setTimeout(res, 100));
    Object.assign(r, { follow2: followMode, on2: on(), pad2: document.getElementById('v3-pad').classList.contains('active') });
    return r;
  });
  t.ok(free.cam === 'chase' && free.on === '' && !free.pad && free.mk === '' && (!free.ac || !free.ac.length),
    `따라가기를 끄면 시점 단추 · 손잡이가 꺼지고 원래 표식이 돌아온다 (켜진 단추 '${free.on}')`);
  t.ok(free.follow2 && free.on2 === 'chase' && free.pad2, '외부를 다시 누르면 따라가기 · 외부 보기로 돌아온다');

  // 2D 로 돌아가기
  const fin = await page.evaluate(async () => {
    document.getElementById('dim-btn').click();
    await new Promise(r => setTimeout(r, 80));
    return { off: !_view3dOn, label: document.getElementById('dim-btn').textContent,
             bar: document.getElementById('v3-bar').classList.contains('active') };
  });
  t.ok(fin.off && fin.label === '2D' && !fin.bar, '다시 누르면 2D 로');

  // ── 매끄럽게 계산만 따로(시각을 정해 넣는다 — 화면 그리기 속도와 무관) ─────
  const ds = await page.evaluate(() => {
    const keep = { lat: S.lat, lon: S.lon, hdg: S.hdg, spd: S.spd, vs: S.vs, alt: S.alt };
    ACS.fix = null; ACS.shown = null; ACS.hdg = null; ACS.t = 0;
    const T0 = 1e6, mv = (t, nm, dAlt) => { const p = destPoint(S.lat, S.lon, 90, nm); S.lat = p[0]; S.lon = p[1]; S.alt += dAlt || 0; return acSmooth(T0 + t); };
    S.lat = 37.0; S.lon = 127.0; S.hdg = 90; S.spd = 120; S.vs = 600; S.alt = 2000;
    acSmooth(T0);
    for (let k = 1; k <= 3; k++) mv(k * 1000, 120 / 3600, 10);       // 1초마다 120kt · 600fpm(10ft/초)
    const xs = []; for (let k = 0; k <= 9; k++) xs.push(acSmooth(T0 + 3000 + k * 100));
    const before = acSmooth(T0 + 4000), after = mv(4000, 120 / 3600 + 0.01, 10);   // 다음 측정은 18m 더 앞(오차)
    const settle = acSmooth(T0 + 6500), want = _acsPred(ACS.fix, T0 + 6500);
    // 3초 넘게 측정이 끊기면 거기서 멈춘다(끝없이 내다보지 않는다)
    const far1 = acSmooth(T0 + 20000), far2 = acSmooth(T0 + 30000);
    // 순간이동(1NM 넘게) — 녹이지 않고 바로
    S.lat = 37.5; S.hdg = 200; const tp = acSmooth(T0 + 30100);
    const out = { steps: xs.slice(1).map((x, i) => distance(xs[i].lat, xs[i].lon, x.lat, x.lon) * 1852),
      dAlt: xs[9].alt - xs[0].alt,
      jump: distance(before.lat, before.lon, after.lat, after.lon) * 1852,
      settle: distance(settle.lat, settle.lon, want.lat, want.lon) * 1852,
      stop: distance(far1.lat, far1.lon, far2.lat, far2.lon) * 1852,
      tp: [Math.abs(tp.lat - 37.5) < 1e-9, Math.round(tp.hdg)] };
    Object.assign(S, keep); ACS.fix = null; ACS.shown = null;
    return out;
  });
  const m01 = 120 * 1852 / 3600 * 0.1;      // 0.1초에 6.2m
  t.ok(ds.steps.every(d => Math.abs(d - m01) < m01 * 0.1), `측정 사이 0.1초마다 고르게 ${m01.toFixed(1)}m 씩 (${ds.steps.map(d => d.toFixed(1)).join(' ')})`);
  t.ok(Math.abs(ds.dAlt - 9) < 1, `고도도 승강률대로 (0.9초에 ${ds.dAlt.toFixed(1)}ft)`);
  t.ok(ds.jump < 0.01, `새 측정이 18m 어긋나도 그 순간 뛰지 않는다 (${ds.jump.toFixed(3)}m)`);
  t.ok(ds.settle < 1, `어긋남은 곧 녹아 없어진다 (2.5초 뒤 ${ds.settle.toFixed(2)}m)`);
  t.ok(ds.stop === 0, '측정이 끊기면 조금 내다본 뒤 멈춘다');
  t.ok(ds.tp[0] && ds.tp[1] === 200, `1NM 넘게 뛰면 위치 · 기수를 바로 옮긴다 (기수 ${ds.tp[1]}°)`);
}
