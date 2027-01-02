// 2D 지도도 매끄럽게(32-smooth) · 3D 조종석 가상 비행 GOD 모드(33-vflight)
//
//   · GPS 가 켜져 있으면 2D 의 항공기 표식 · 따라가기도 측정 사이를 속도 · 항적으로 이어 그린다
//     (GPS 가 꺼져 있거나 손으로 옮긴 위치는 그 자리로 곧장)
//   · 3D 조종석 보기의 손잡이로 가상 비행 — 시작/멈춤 · 고도 · 방향 · 속도 · 경로 따라
//     실제 위치(S)는 건드리지 않고, 'GOD 모드 — 실제 위치 아님' 표시가 늘 뜬다
import { installCamPos } from '../lib/env.mjs';
export const name = '2D 매끄럽게 · 가상 비행(GOD)';

const LAT = 37.40, LON = 126.40;

export async function run(page, t) {
  await installCamPos(page);   // 3D 카메라 자리(maplibre 6 — 공개 값으로 셈)
  // ── ① 2D 매끄럽게 ──────────────────────────────────────────────────
  const d2 = await page.evaluate(async ([lat, lon]) => {
    const w = ms => new Promise(r => setTimeout(r, ms));
    setSolo('map'); navGo('map');
    if (_view3dOn) toggle3dMap();
    // GPS 꺼짐 — 넣은 자리 그대로
    gpsMode = false;
    S.lat = lat; S.lon = lon; S.hdg = 90; S.spd = 120; S.vs = 0; S.alt = 3000;
    updateAcOnMap();
    const raw = acMarker.getLatLng();
    S.lon += 0.001; updateAcOnMap();
    const rawNow = acMarker.getLatLng().lng === S.lon;
    // GPS 켜짐 — 1초마다 측정이 오는 것처럼
    gpsMode = true;
    if (!followMode) toggleFollow();
    const fix = () => { const p = destPoint(S.lat, S.lon, 90, 120 / 3600); S.lat = p[0]; S.lon = p[1]; updateAcOnMap(); };
    S.lat = lat; S.lon = lon + 0.2; updateAcOnMap();          // 1NM 넘게 — 곧장
    const snap = acMarker.getLatLng().lng === S.lon;
    // 속도 0 인 채 위치만 크게 바꿔도(위치 고침) 그 자리에 머문다 — 움직인 거리로 속도를 지어내지 않는다
    const sp0 = S.spd; S.spd = 0; await w(600); S.lon = lon + 0.3; updateAcOnMap(); await w(500);
    const jumpDrift = Math.abs(acSmooth().lon - S.lon) * 88000, jumpStill = jumpDrift < 1;
    S.spd = sp0; S.lon = lon + 0.2; updateAcOnMap();
    await w(1000); fix(); await w(1000); fix();
    const xs = [], cs = [], t0 = performance.now();
    while (performance.now() - t0 < 800) { await w(70); xs.push(acMarker.getLatLng().lng); cs.push(leafMap.getCenter().lng); }
    // 바로 앞에 보일 자리와 견준다(마지막으로 그린 화면은 바쁠 때 수십 ms 전 것이라 그동안 나아간 거리가 섞인다)
    const sLon = S.lon, before = acSmooth().lon; fix(); const after = acMarker.getLatLng().lng;
    const fwd = xs.slice(1).filter((x, i) => x > xs[i]).length, back = xs.slice(1).some((x, i) => x < xs[i]);
    const cmove = cs[cs.length - 1] > cs[0];
    // 서 있으면(속도 0 · 움직임 없음) 화면 고리를 쉰다
    S.spd = 0; updateAcOnMap(); await w(3600);
    const idle = !appFrameOn('ac2') && !acSmoothBusy();
    if (followMode) toggleFollow();
    gpsMode = false;
    return { rawNow, snap, jumpStill, jumpDrift, n: xs.length, fwd, back, cmove, ahead: xs[xs.length - 1] > sLon, jump: Math.abs(after - before) * 88000, idle };
  }, [LAT, LON]);
  t.ok(d2.rawNow, 'GPS 가 꺼져 있으면 2D 항공기는 넣은 자리로 곧장');
  t.ok(d2.snap, '1NM 넘게 뛰면 바로 옮긴다');
  t.ok(d2.jumpStill, `순간이동을 빠른 비행으로 보고 내다보지 않는다 (${d2.jumpDrift.toFixed(0)}m 밀림)`);
  t.ok(d2.fwd >= Math.min(2, d2.n - 1) && !d2.back && d2.ahead,
    `GPS 측정 사이에도 2D 항공기가 속도대로 앞으로 나아간다 (${d2.fwd}/${d2.n - 1}번 · 마지막 측정보다 앞 ${d2.ahead ? 'O' : 'X'})`);
  t.ok(d2.cmove, '따라가기 중이면 2D 지도도 함께 미끄러진다');
  t.ok(d2.jump < 3, `새 측정이 와도 2D 항공기가 툭 뛰지 않는다 (${d2.jump.toFixed(2)}m)`);
  t.ok(d2.idle, '멈춰 있으면 화면마다 그리는 고리를 쉰다(배터리)');

  // ── ② 가상 비행 — 3D 조종석 ────────────────────────────────────────
  const on = await page.evaluate(async ([lat, lon]) => {
    const w = ms => new Promise(r => setTimeout(r, ms));
    S.lat = lat; S.lon = lon; S.hdg = 90; S.spd = 0; S.vs = 0; S.alt = 2000;
    clearFP();
    pushWP({ ident: 'AAA', lat: 37.40, lon: 126.40 }); pushWP({ ident: 'BBB', lat: 37.40, lon: 126.50, vnavAlt: 3500 }); pushWP({ ident: 'CCC', lat: 37.50, lon: 126.50, vnavAlt: 4500 });
    S.awp = 1;
    await appVendor('maplibre');   // 3D 라이브러리는 처음 쓸 때 붙는다 — 여기서는 미리 읽어 둔다(늦게 붙이기는 '최적화 정리'가 본다)
    document.getElementById('dim-btn').click();
    for (let n = 0; n < 60 && !(_ml3d && _ml3d.getSource('ac-trail')); n++) await w(50);
    v3SetCam('cockpit'); await w(100);
    const vis = id => document.getElementById(id).classList.contains('active');
    const r = { fly: vis('v3-fly'), god: vis('v3-god'), pad: vis('v3-pad'), keys: [...document.querySelectorAll('#v3-fly [data-vf]')].map(b => b.dataset.vf).join(',') };
    v3SetCam('chase'); await w(50); r.flyChase = vis('v3-fly');
    v3SetCam('cockpit'); await w(1500);   // 고도 어긋남이 다 녹도록
    return r;
  }, [LAT, LON]);
  t.ok(on.fly && !on.god && !on.pad, '조종석 보기에는 가상 비행 손잡이가 나온다(GOD 표시는 아직 없음)');
  t.ok(on.keys === 'up,left,go,right,down,faster,slower,route', `손잡이 — 상승 · 좌 · 시작 · 우 · 하강 · 속도＋ · 속도− · 경로 (${on.keys})`);
  t.ok(!on.flyChase, '외부 보기에서는 가상 비행 손잡이 대신 카메라 손잡이');

  const fl = await page.evaluate(async () => {
    const w = ms => new Promise(r => setTimeout(r, ms));
    const S0 = JSON.stringify([S.lat, S.lon, S.alt, S.hdg]);
    const camLon = () => camPos3d().lngLat.lng;
    const press = d => document.querySelector(`#v3-fly [data-vf="${d}"]`).click();
    const kb = d => document.querySelector(`#v3-fly [data-vf="${d}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    // 화면 고리는 늘 하나 — 겹쳐 걸리면 초마다 늘어나 배터리를 먹는다
    const raf0 = window.requestAnimationFrame; let pend = 0, maxPend = 0;
    window.requestAnimationFrame = fn => { if (fn === _frRun) { pend++; maxPend = Math.max(maxPend, pend); return raf0(ts => { pend--; fn(ts); }); } return raf0(fn); };
    kb('go'); await w(50);
    const r = { on: VF.on, kt: VF.kt, god: document.getElementById('v3-god').classList.contains('active'),
                txt: document.getElementById('v3-god').innerText.replace(/\s+/g, ' ') };
    // 빠르기는 한 걸음(vfStep 0.5초 — 한 걸음 상한)으로 정확히 잰다 — 느린 CI(2코어 · 소프트웨어 3D)는 그림 한 장이 0.5초를 넘겨
    //   앱이 한 걸음을 0.5초로 자르므로(튀지 않게) 벽시계로 재면 절반쯤으로 흔들렸다. 화면 고리에서는 나아가며 카메라가 따라오는지만 본다
    const c0 = camLon(), v0 = VF.lon, t0 = performance.now(); await w(1200); const c1 = camLon(), v1 = VF.lon, dt = (performance.now() - t0) / 1000;
    r.live = (v1 - v0) * 88000 / dt;                             // m/초(동쪽으로)
    r.camMoved = (c1 - c0) * 88000 / dt;                         // 카메라도 따라 나아간다
    const a = [VF.lat, VF.lon]; vfStep(0.5); r.moved = distance(a[0], a[1], VF.lat, VF.lon) * 1852 * 2;   // 0.5초 걸음 → m/초
    window.requestAnimationFrame = raf0; r.maxPend = maxPend;
    kb('up'); kb('up'); r.alt = VF.alt;
    kb('down'); r.alt2 = VF.alt;
    kb('right'); r.hdg = VF.hdg; kb('left'); kb('left'); r.hdg2 = VF.hdg;
    kb('faster'); r.kt2 = VF.kt; kb('slower'); kb('slower'); r.kt3 = VF.kt;
    kb('go'); r.paused = VF.paused; const p0 = [VF.lat, VF.lon]; await w(400); r.still = VF.lat === p0[0] && VF.lon === p0[1];
    r.S = JSON.stringify([S.lat, S.lon, S.alt, S.hdg]) === S0;
    return r;
  });
  t.ok(fl.on && fl.god && fl.kt === 120 && /GOD/.test(fl.txt) && /실제 위치 아님/.test(fl.txt),
    `시작하면 'GOD 모드 — 실제 위치 아님' 표시와 함께 날기 시작(서 있으면 120kt) (${fl.txt})`);
  t.ok(Math.abs(fl.moved - 120 * 1852 / 3600) < 2 && fl.live > 120 * 1852 / 3600 * 0.2 && fl.live < 120 * 1852 / 3600 * 1.6 && fl.camMoved > 120 * 1852 / 3600 * 0.2,
    `가상 속도로 나아가고 카메라가 따라간다 (한 걸음 ${fl.moved.toFixed(1)}m/초 · 화면 ${fl.live.toFixed(0)}m/초 · 카메라 ${fl.camMoved.toFixed(0)}m/초 · 120kt = 61.7m/초)`);
  t.ok(fl.maxPend === 1, `3D 화면 고리는 하나만 돈다 (겹친 고리 ${fl.maxPend}개)`);
  t.ok(fl.alt === 2200 && fl.alt2 === 2100, `▲▼ 고도 100ft 씩 (${fl.alt} → ${fl.alt2})`);
  t.ok(fl.hdg === 95 && fl.hdg2 === 85, `◀▶ 방향 5° 씩 (${fl.hdg} → ${fl.hdg2})`);
  t.ok(fl.kt2 === 150 && fl.kt3 === 100, `속도＋− 한 단계씩 (120 → ${fl.kt2} → ${fl.kt3})`);
  t.ok(fl.paused && fl.still, '가운데 단추로 멈춘다');
  t.ok(fl.S, '가상 비행은 실제 위치 · 고도 · 기수(S)를 건드리지 않는다');

  // ── ③ 경로 따라 ─────────────────────────────────────────────────────
  const rt = await page.evaluate(async () => {
    const toasts = [], keep = uiToast; uiToast = (m, k, ms) => { toasts.push(m); return keep(m, k, ms); };
    document.querySelector('#v3-fly [data-vf="route"]').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    const r = { start: [VF.lat, VF.lon], hdg: Math.round(VF.hdg), alt: VF.alt, kt: VF.kt, i: VF.route && VF.route.i, on: document.getElementById('v3-fly-rt').classList.contains('on') };
    // 리본은 카메라 가까이(1.5km 안)만 흐리게
    v3Build(true); v3CamApply();
    const ids = ((_ml3d.getFilter('v3-ribbon-near') || [])[2] || [])[1] || [];
    const cam = camPos3d().lngLat;
    const dd = V3.ribMid.map(p => distance(cam.lat, cam.lng, p[0], p[1]) * 1852);
    r.near = { n: ids.length, all: V3.ribMid.length, maxIn: Math.max(...ids.map(n => dd[n])), minOut: Math.min(...dd.filter((d, n) => !ids.includes(n))),
               main: JSON.stringify(_ml3d.getFilter('v3-ribbon')).includes('"!"'), op: _ml3d.getPaintProperty('v3-ribbon-near', 'fill-extrusion-opacity') };
    // 화면 고리 대신 걸음을 직접(0.1초씩) — 빠르게 해서 끝까지
    VF.kt = 1200; let n = 0, legs = [];
    while (VF.route && n < 20000) { vfStep(0.1); if (VF.route && legs[legs.length - 1] !== VF.route.i) legs.push(VF.route.i); n++; }
    Object.assign(r, { legs: legs.join(','), endPaused: VF.paused, endAlt: Math.round(VF.alt), endD: distance(VF.lat, VF.lon, 37.50, 126.50), toasts: toasts.join(' / ') });
    // 손으로 돌리면 경로 따라가기가 풀린다
    document.querySelector('#v3-fly [data-vf="route"]').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    document.querySelector('#v3-fly [data-vf="left"]').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    r.off = VF.route === null;
    uiToast = keep;
    return r;
  });
  t.ok(rt.start[0] === 37.40 && rt.start[1] === 126.40 && rt.hdg === 90 && rt.alt === 3500 && rt.kt === 100 && rt.i === 1 && rt.on,
    `경로 — 지금 다리 출발점(AAA)에서 다음 지점 쪽 · 계획 고도로, 고른 속도는 그대로 (${rt.hdg}° · ${rt.alt}ft · ${rt.kt}kt)`);
  t.ok(rt.near.n > 0 && rt.near.n < rt.near.all && rt.near.maxIn <= 1500 && rt.near.minOut > 1400 && rt.near.main && rt.near.op <= 0.2,
    `카메라 가까이(1.5km 안)의 리본만 흐리게 (${rt.near.n}/${rt.near.all}조각 · 흐린 것 중 가장 먼 ${rt.near.maxIn.toFixed(0)}m · 진한 것 중 가장 가까운 ${rt.near.minOut.toFixed(0)}m · 불투명도 ${rt.near.op})`);
  t.ok(rt.legs === '1,2' && rt.endPaused && rt.endD < 0.7 && Math.abs(rt.endAlt - 4500) < 50,
    `다리마다 지점을 지나 끝 지점에서 멈춘다 (다리 ${rt.legs} · 끝 ${rt.endD.toFixed(2)}NM · ${rt.endAlt}ft)`);
  t.ok(/경로 끝/.test(rt.toasts), `끝나면 알려 준다 (${rt.toasts})`);
  t.ok(rt.off, '◀▶ 를 누르면 경로 따라가기가 풀리고 손으로');

  // ── 손잡이는 손을 떼고 2초 뒤 흐리게 · 만지면 곧장 진하게 ───────────────
  const idle = await page.evaluate(async () => {
    const w = ms => new Promise(r => setTimeout(r, ms));
    const fly = document.getElementById('v3-fly'), op = () => +getComputedStyle(fly).opacity;
    v3SetCam('chase'); v3SetCam('cockpit'); await w(300);
    const fresh = !fly.classList.contains('idle');
    await w(2600);
    for (let i = 0; i < 20 && op() >= 0.3; i++) await w(100);   // 흐려지는 전이(0.8초)가 끝나기를 — 느린 기계에서도
    const r = { fresh, idle: fly.classList.contains('idle'), op: op() };
    const b = fly.querySelector('[data-vf="up"]'), a0 = VF.alt;
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    r.woke = !fly.classList.contains('idle'); r.acted = VF.alt === Math.round(a0 / 100) * 100 + 100;
    await w(2600); r.heldAwake = !fly.classList.contains('idle');            // 누르고 있는 동안은 흐려지지 않는다
    b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    await w(1000); r.stillAwake = !fly.classList.contains('idle');
    await w(1700); r.idle2 = fly.classList.contains('idle');
    // 외부 보기의 카메라 손잡이도 같다
    v3SetCam('chase'); await w(2600);
    const pad = document.getElementById('v3-pad');
    r.chaseIdle = pad.classList.contains('idle');
    VF.paused = true;
    return r;
  });
  t.ok(idle.fresh && idle.idle && idle.op < 0.3, `손잡이는 나타나면 진하게, 손을 떼고 2초 뒤 겨우 보일 만큼 흐리게 (불투명도 ${idle.op})`);
  t.ok(idle.woke && idle.acted, '흐린 손잡이를 누르면 곧장 진해지고 누른 단추도 듣는다');
  t.ok(idle.heldAwake && idle.stillAwake && idle.idle2, '누르고 있는 동안은 진하게 — 손을 떼고 2초 뒤 다시 흐리게');
  t.ok(idle.chaseIdle, '외부 보기의 카메라 손잡이도 2초 뒤 흐리게');
  await page.evaluate(() => v3SetCam('cockpit'));

  // ── ④ 겹치지 않게 · 끝내기 ───────────────────────────────────────────
  const vp0 = page.viewportSize(), lay = [];
  for (const [w, h] of [[1400, 900], [844, 390], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    lay.push(await page.evaluate(([w, h]) => {
      _v3Layout();
      const R = id => { const e = document.getElementById(id); if (!e) return null; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return r.width ? r : null; };
      const hit = (a, b) => a && b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      const mine = ['v3-bar', 'v3-god', 'v3-fly'].map(id => [id, R(id)]), host = R('map3d');
      const others = ['map-databar', 'map-lsk', 'map-status', 'map-dock', 'map-scale'].map(id => [id, R(id)]);
      const bad = [];
      for (const [a, ra] of mine) {
        if (!ra) bad.push(a + ' 없음');
        for (const [b, rb] of others) if (hit(ra, rb)) bad.push(a + '×' + b);
        for (const [b, rb] of mine) if (a < b && hit(ra, rb)) bad.push(a + '×' + b);
        if (ra && !(ra.left >= host.left - 1 && ra.right <= host.right + 1 && ra.top >= host.top - 1 && ra.bottom <= host.bottom + 1)) bad.push(a + ' 밖');
      }
      return { vp: `${w}x${h}`, bad };
    }, [w, h]));
  }
  await page.setViewportSize(vp0);
  t.ok(lay.every(l => !l.bad.length), `GOD 표시 · 가상 비행 손잡이는 다른 것과 겹치지 않는다 (${lay.map(l => l.vp + (l.bad.length ? '✗' + l.bad.join('/') : '')).join(' · ')})`);

  const end = await page.evaluate(async () => {
    const w = ms => new Promise(r => setTimeout(r, ms));
    document.querySelector('#v3-god [data-act="vfEnd"]').click(); await w(100);
    const p = camPos3d().lngLat;
    const r = { on: VF.on, god: document.getElementById('v3-god').classList.contains('active'), back: distance(p.lat, p.lng, S.lat, S.lon) };
    // 다시 시작해 두고 2D 로 바꾸면 끝난다
    vfCtl('go'); document.getElementById('dim-btn').click(); await w(80);
    r.off2d = !VF.on && !_view3dOn;
    clearFP();
    return r;
  });
  t.ok(!end.on && !end.god && end.back < 0.05, `✕ 로 끝내면 실제 위치로 돌아온다 (${(end.back * 1852).toFixed(0)}m)`);
  t.ok(end.off2d, '2D 로 바꾸면 가상 비행이 끝난다');
}
