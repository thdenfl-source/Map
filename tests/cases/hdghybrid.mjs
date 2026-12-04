// 헤딩 — 나침반으로 돌리고 GPS 항적으로 맞춘다(HYBRID)
//
// 종전에는 20km/h 를 경계로 둘 중 하나만 썼다. 그 위에서는 GPS 항적만 썼는데
// 위치는 3초에 한 번 들어오므로 나침반 카드가 3초마다 뚝뚝 끊겨 돌았다.
// (게다가 발열을 줄이려고 그 속도에서는 나침반 센서를 아예 놓아 버렸다)
//
// 이제 화면은 늘 기기 나침반이 돌리고, GPS 는 그 값을 항적 쪽으로 조금씩
// 맞추는 데만 쓴다. 여기서 그 두 갈래와, 나침반이 없을 때의 물러섬을 붙잡는다.
export const name = '헤딩(HYBRID)';

export async function run(page, t) {
  // 나침반 한 번 — 스로틀(0.1초)을 지나 바로 반영되게 해 둔다.
  // h 는 진북 기준 헤딩이다. 아이폰 나침반(webkitCompassHeading)은 자북 기준이라
  // 그 값(toMag(h))을 먹이면 앱이 진북으로 바꿔 S.hdg = h 가 되어야 한다.
  const compass = h => page.evaluate(hh => {
    _devHdgLastApply = 0;
    _onDevOrientation({ webkitCompassHeading: toMag(hh), beta: null, gamma: null,
                        alpha: null, absolute: false });
    return S.hdg;
  }, h);

  // 나침반을 여러 번 먹여 화면이 목표에 붙게 한다(_hdgGlide 가 조금씩 옮긴다)
  const settle = async (h, n = 30) => { for (let i = 0; i < n; i++) await compass(h); };

  // GPS 한 번 — spdMs 는 m/s, trk 는 항적(°)
  const fix = (trk, spdMs, lat = 37.5, lon = 127.0) => page.evaluate(([trk, spdMs, lat, lon]) => {
    applyGPS({ coords: { latitude: lat, longitude: lon, speed: spdMs, heading: trk,
                         altitude: 300, accuracy: 8 }, timestamp: Date.now() });
    return { hdg: S.hdg, bias: _hdgBias, src: _hdgSrc, spd: S.spd };
  }, [trk, spdMs, lat, lon]);

  // 검사 사이에 상태를 처음으로 되돌린다
  const reset = () => page.evaluate(() => {
    gpsMode = true; ahrsOn = false; _gpsPrev = null;
    _hdgBias = 0; _hdgBiasSet = false; _hdgSrc = null;
    _devHdgHasAbs = false; _devHdgRel = null;
    S.hdg = 0; S.bnk = 0;
    _devHdg = null;
    _devHdgAt = 0;
    _devHdgLastApply = 0;
  });

  // ── ① 나침반이 화면을 돌린다 — GPS 와 상관없이 ────────────────
  // 종전에는 20km/h 를 넘으면 나침반을 놓았고, 그래서 GPS 가 오기 전까지
  // 카드가 멈춰 있었다. 지금은 GPS 를 한 번도 안 받아도 돈다.
  await reset();
  await settle(100);
  const onlyDev = await page.evaluate(() => ({ hdg: S.hdg, src: _hdgSrc }));
  t.ok(Math.abs(onlyDev.hdg - 100) < 0.5,
    `GPS 없이 나침반만으로도 헤딩이 돈다 (${onlyDev.hdg.toFixed(1)}°)`);
  t.eq(onlyDev.src, 'DEV', `그때 출처는 나침반이다 (${onlyDev.src})`);

  // ── ② 한 번에 확 튀지 않는다 ─────────────────────────────────
  // 나침반 값은 떨린다. 한 번에 다 옮기면 그 떨림이 그대로 카드의 떨림이 된다.
  const step = await page.evaluate(() => {
    S.hdg = 0; _devHdgLastApply = 0;
    _onDevOrientation({ webkitCompassHeading: toMag(90), beta: null, gamma: null, alpha: null, absolute: false });
    return S.hdg;
  });
  t.ok(step > 5 && step < 85,
    `센서 한 번에 목표까지 다 가지 않는다 (0° → ${step.toFixed(1)}°, 목표 90°)`);
  await settle(90);
  const reached = await page.evaluate(() => S.hdg);
  t.ok(Math.abs(reached - 90) < 0.5, `이어서 먹이면 목표에 붙는다 (${reached.toFixed(1)}°)`);

  // ── ③ GPS 항적이 나침반을 맞춰 준다 ──────────────────────────
  // 나침반이 거치 각도·자기 간섭으로 30° 틀어져 있다고 하자. 항적이 들어올
  // 때마다 보정값이 그쪽으로 조금씩 실려, 몇 번 만에 맞춰져야 한다.
  await reset();
  await settle(100);                      // 나침반은 100° 를 가리킨다
  const one = await fix(130, 30);         // 실제 항적은 130° (약 58kt)
  t.eq(one.src, 'HYBRID', `움직이는 중에는 항적으로 맞춘다 (${one.src})`);
  t.ok(Math.abs(one.bias - 7.5) < 0.6,
    `한 번에 오차의 1/4 만 싣는다 (오차 30° → 보정 ${one.bias.toFixed(1)}°)`);
  t.ok(one.hdg > 100 && one.hdg < 130,
    `그래서 화면도 한 번에 항적까지 가지 않는다 (${one.hdg.toFixed(1)}°)`);

  // 여러 번 받으면 항적에 수렴한다
  for (let i = 0; i < 12; i++) { await fix(130, 30); await settle(100, 12); }
  const conv = await page.evaluate(() => ({ hdg: S.hdg, bias: _hdgBias }));
  t.ok(Math.abs(((conv.hdg - 130 + 540) % 360) - 180) < 2,
    `갱신이 쌓이면 항적에 붙는다 (${conv.hdg.toFixed(1)}° / 항적 130°)`);

  // ── ④ 튀는 항적 하나에 통째로 끌려가지 않는다 ────────────────
  // 저속·다중경로에서 항적은 크게 튄다. 한 걸음의 크기를 물려 둔다.
  await reset();
  await settle(0);
  const wild = await fix(180, 30);        // 오차 180° — 있을 수 없는 값은 아니다
  t.ok(Math.abs(wild.bias) <= 20.01,
    `한 번에 20° 넘게 돌리지 않는다 (보정 ${wild.bias.toFixed(1)}°)`);

  // ── ⑤ 느릴 때는 항적으로 맞추지 않는다 ───────────────────────
  // 제자리에서 도는 동안에도 항적은 한 점이라 방향을 못 잡는다.
  await reset();
  await settle(100);
  const slow = await fix(200, 3);         // 약 5.8kt — 기준(20km/h) 아래
  t.eq(slow.bias, 0, `느리면 보정하지 않는다 (보정 ${slow.bias}°)`);
  t.eq(slow.src, 'DEV', `그때 출처는 나침반이다 (${slow.src})`);
  t.ok(Math.abs(slow.hdg - 100) < 1,
    `화면도 나침반 그대로다 (${slow.hdg.toFixed(1)}° / 튀는 항적 200°)`);

  // ── ⑥ 나침반이 없으면 종전처럼 항적을 그대로 쓴다 ────────────
  // 권한을 거부했거나 센서가 없는 기기(데스크톱)다. 3초마다 끊겨 보여도
  // 아무것도 안 보이는 것보다는 낫다.
  await reset();
  const noDev = await fix(250, 30);
  t.eq(noDev.src, 'GPS', `나침반이 없으면 항적으로 그린다 (${noDev.src})`);
  t.eq(Math.round(noDev.hdg), 250, `그때는 항적을 그대로 꽂는다 (${noDev.hdg}°)`);

  // ── ⑦ 나침반이 끊기면 항적으로 물러난다 ──────────────────────
  // 값이 한 번 들어온 뒤 센서가 조용해지는 일이 있다(화면 꺼짐·권한 회수).
  // 옛 값을 붙들고 있으면 카드가 멈춘 채로 남는다.
  await reset();
  await settle(100);
  const stale = await page.evaluate(() => {
    _devHdgAt = Date.now() - 5000;        // 5초 전 값 — 이미 지났다
    applyGPS({ coords: { latitude: 37.5, longitude: 127.0, speed: 30, heading: 220,
                         altitude: 300, accuracy: 8 }, timestamp: Date.now() });
    return { hdg: S.hdg, src: _hdgSrc };
  });
  t.eq(stale.src, 'GPS', `나침반이 오래 조용하면 항적으로 물러난다 (${stale.src})`);
  t.eq(Math.round(stale.hdg), 220, `그때 헤딩은 항적이다 (${stale.hdg}°)`);

  // ── ⑧ 빨라져도 나침반을 놓지 않는다 ──────────────────────────
  // 종전에는 12kt 를 넘으면 발열을 줄이려고 센서를 떼었다. 그 속도야말로
  // 나침반이 있어야 하는 구간이다 — 놓으면 다시 3초마다 끊긴다.
  const bound = await page.evaluate(() => {
    gpsMode = true;
    _devHdgAuto();                        // 느릴 때
    const slow = _devHdgBound;
    S.spd = 120;
    _devHdgAuto();                        // 빠를 때
    return { slow, fast: _devHdgBound };
  });
  t.eq(bound.slow, true, '느릴 때 나침반을 듣는다');
  t.eq(bound.fast, true, '빨라져도 계속 듣는다');

  // ── ⑨ 갤럭시(안드로이드) — 북쪽은 다른 이벤트로 온다 ────────
  // 아이폰은 deviceorientation 에 webkitCompassHeading(진북)이 실려 온다.
  // 안드로이드는 그 값이 없고, deviceorientation 의 absolute 도 false 다 —
  // 그 이벤트는 '켤 때의 자세' 기준이라 북쪽을 모른다. 북쪽을 아는 값은
  // deviceorientationabsolute 로 따로 온다.
  //
  // 종전에는 그 이벤트를 듣지 않았다. 그래서 갤럭시에서는 방위가 늘 null 이라
  // HDG 가 멈춰 있었고, 기울기는 그보다 앞에서 처리되므로 자세계만 움직였다.
  await reset();
  const andr = await page.evaluate(() => {
    // 안드로이드의 평범한 deviceorientation — 북쪽을 모른다(absolute:false)
    _devHdgLastApply = 0;
    _onDevOrientation({ alpha: 260, beta: 0, gamma: 0, absolute: false });
    const afterRel = { hdg: S.hdg, dev: _devHdg, rel: _devHdgRel };
    // 절대 이벤트가 오면 그것으로 돈다 (alpha 260 → 방위 100)
    for (let i = 0; i < 30; i++) {
      _devHdgLastApply = 0;
      _onDevOrientationAbs({ alpha: 260, beta: 0, gamma: 0, absolute: true });
    }
    return { afterRel, hdg: S.hdg, dev: _devHdg, hasAbs: _devHdgHasAbs, src: _hdgSrc, want: toTrue(100) };
  });
  t.eq(andr.afterRel.dev, null,
    '북쪽을 모르는 값(absolute:false)만으로는 방위를 정하지 않는다');
  t.ok(andr.afterRel.rel !== null,
    `그래도 버리지 않고 들고 있는다 (${andr.afterRel.rel}°)`);
  t.eq(andr.hasAbs, true, 'deviceorientationabsolute 가 오면 그것을 절대 방위로 쓴다');
  // 절대 방향은 자북 기준이다 — 자북 100° 는 진북으로 toTrue(100)
  t.ok(Math.abs(andr.hdg - andr.want) < 0.5,
    `alpha 260° 는 자북 100° = 진북 ${andr.want}° 다 (${andr.hdg.toFixed(1)}°)`);

  // 절대값을 한 번 받은 뒤에는 상대값이 섞여 들어와도 무시한다(섞이면 튄다)
  const mixed = await page.evaluate(() => {
    const before = S.hdg;
    for (let i = 0; i < 10; i++) {
      _devHdgLastApply = 0;
      _onDevOrientation({ alpha: 10, beta: 0, gamma: 0, absolute: false });
    }
    return { before, after: S.hdg };
  });
  t.ok(Math.abs(mixed.after - mixed.before) < 0.01,
    `절대값을 받은 뒤에는 상대값에 흔들리지 않는다 (${mixed.before.toFixed(1)}° → ${mixed.after.toFixed(1)}°)`);

  // ── ⑩ 절대 이벤트가 아예 없는 기기 — 항적으로 0 도를 잡아 준다 ─
  // 지자기 센서가 없거나 꺼져 있으면 절대 이벤트가 오지 않는다. 그때도
  // 상대값의 '회전' 자체는 맞으므로, 항적으로 0 도만 맞춰 주면 쓸 수 있다.
  await reset();
  const relOnly = await page.evaluate(() => {
    _devHdgLastApply = 0;
    _onDevOrientation({ alpha: 300, beta: 0, gamma: 0, absolute: false });   // 상대 60°
    const before = { dev: _devHdg, rel: _devHdgRel };
    // 항적 90° 로 움직이는 중 — 여기서 상대값의 0 도를 90° 에 맞춘다
    applyGPS({ coords: { latitude: 37.5, longitude: 127.0, speed: 30, heading: 90,
                         altitude: 300, accuracy: 8 }, timestamp: Date.now() });
    const anchored = { bias: _hdgBias, set: _hdgBiasSet };
    // 이제부터는 상대값으로 돈다 — 30° 돌면 화면도 30° 돈다
    for (let i = 0; i < 40; i++) {
      _devHdgLastApply = 0;
      _onDevOrientation({ alpha: 270, beta: 0, gamma: 0, absolute: false });  // 상대 90°
    }
    return { before, anchored, hdg: S.hdg, dev: _devHdg };
  });
  t.eq(relOnly.before.dev, null, '맞춰지기 전에는 상대값을 쓰지 않는다');
  t.eq(relOnly.anchored.set, true, '항적이 들어오면 상대값의 0 도를 거기에 맞춘다');
  t.ok(Math.abs(relOnly.anchored.bias - 30) < 0.5,
    `상대 60° 가 항적 90° 였으니 보정은 30° 다 (${relOnly.anchored.bias.toFixed(1)}°)`);
  t.ok(Math.abs(relOnly.hdg - 120) < 1,
    `그 뒤 상대값이 30° 더 돌면 화면도 30° 돈다 (${relOnly.hdg.toFixed(1)}°)`);

  // ── ⑪ 두 이벤트를 다 걸어 둔다 ───────────────────────────────
  const bind2 = await page.evaluate(() => {
    const seen = [];
    const add = window.addEventListener;
    window.addEventListener = function (type) { seen.push(type); return add.apply(this, arguments); };
    _devHdgBound = false;
    try { _bindDevOrientation(); } finally { window.addEventListener = add; }
    return { seen, bound: _devHdgBound, hasAbsEvt: 'ondeviceorientationabsolute' in window };
  });
  t.ok(bind2.seen.includes('deviceorientation'), '평범한 방향 이벤트를 듣는다');
  t.eq(bind2.seen.includes('deviceorientationabsolute'), bind2.hasAbsEvt,
    `절대 방향 이벤트도 있으면 함께 듣는다 (지원 ${bind2.hasAbsEvt})`);

  // 뒷정리 — 다음 검사가 이 상태를 물려받지 않게 한다
  await page.evaluate(() => {
    gpsMode = false; _gpsPrev = null; _devHdg = null; _devHdgAt = 0;
    _hdgBias = 0; _hdgBiasSet = false; _hdgSrc = null;
    _devHdgHasAbs = false; _devHdgRel = null;
    try { stopDevOrientation(); } catch (e) {}
  });
}
