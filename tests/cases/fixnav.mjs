// 개선30 항법·연료 — 점검에서 찾은 문제를 고친 것을 지킨다
//
//   1. 실린 연료가 날아도 줄지 않았다           7. 홀딩 진입 그림이 계획의 첫 홀딩만 그렸다
//   2. 지나온 지점으로 건 D→ 가 1초 만에 풀렸다   8. 연료 단위 — 오가며 어긋남 · kg/갤런
//   3. 활성 지점을 지우면 길이 0 인 구간          9. 레인지 링 — 0/360 넘김
//   4. 도로·강 따라가기가 fwp 를 밀지 않았다     10. 지점 이름을 HTML 로 그대로 넣었다
//   5. 내 기체 단위를 바꾸면 양은 그대로였다     11. HDG↑ 손으로 끌기 — 손가락 · 취소
//   6. 나침반에 자편차가 두 번 들어갔다
export const name = '개선30 항법·연료';

export async function run(page, t) {
  // ── 1. 실린 연료 — 날면서 줄어든다 ──────────────────────────────
  const f1 = await page.evaluate(async () => {
    const keep = uiPrompt;
    const t0 = Date.now() + 3600e3 * 10;   // 실제 스케줄러 시각과 섞이지 않게 먼 뒤의 시각을 쓴다
    S.running = false; gpsMode = true; lastGpsMs = Date.now();
    localStorage.setItem('fplPlanKt', '100'); localStorage.removeItem('fplWind');
    localStorage.setItem('fplFuel', JSON.stringify({ fob: 200, burn: 120, reserveMin: 30, unit: 'L', at: Date.now() }));
    // 남은 길 50NM(100kt 로 30분) — 처음엔 도착 시 140L(예비 60L 위)
    S.wps = [{ ident: 'P0', lat: 37.0, lon: 127.0 }, { ident: 'P1', lat: 37.0 + 50 / 60, lon: 127.0 }];
    S.awp = 1; S.fwp = 0; S.lat = 37.0; S.lon = 127.0;
    localStorage.removeItem('ftCur');
    // 땅에서 30분(이륙 전) — 세지 않는다
    S.spd = 5;
    fuelBurnTick(t0); fuelBurnTick(t0 + 30 * 60e3);
    const ground = fpFuel();
    S.spd = 0;   // 남은 시간은 계획 TAS 로 — 지상속도가 30kt 밑이면 계획 값을 쓴다
    const LT0 = fpLegTimes();
    // 31분에 이륙(이·착륙 감지 ftCur) — 날면서 1시간(5분마다 12번) 120L 를 쓴다
    S.spd = 100;
    localStorage.setItem('ftCur', JSON.stringify({ off: t0 + 31 * 60e3, from: 'TEST' }));
    for (let k = 0; k <= 12; k++) fuelBurnTick(t0 + 31 * 60e3 + k * 5 * 60e3);
    const air = fpFuel();
    const stored = JSON.parse(localStorage.getItem('fplFuel'));
    // 앱이 오래 멈춰 있던 틈(15분)도 비행이 이어졌으면 통째로 센다(120L/h × 15분 = 30L)
    fuelBurnTick(t0 + 31 * 60e3 + 12 * 5 * 60e3 + 15 * 60e3);
    const gap = fpFuel();
    localStorage.removeItem('ftCur');
    S.spd = 0;
    const LT1 = fpLegTimes();
    setSolo('plan'); fpGo('LIST');
    const sum = (document.querySelector('#fp-content-area .fp-sum2') || {}).innerText || '';
    // 다시 넣으면 처음부터
    uiPrompt = async () => '300/120/30/L';
    try { await fpSetFuel(); } finally { uiPrompt = keep; }
    const re = fpFuel();
    gpsMode = false;
    return { ground, air, storedUsed: stored.used, gap, re,
             low0: LT0.fuelLow, end0: LT0.fuelEnd, low1: LT1.fuelLow, end1: LT1.fuelEnd,
             sum: sum.replace(/\s+/g, ' ') };
  });
  t.ok(f1.ground.fob === 200 && f1.ground.used === 0, `이륙 전 땅에 서 있는 동안은 줄지 않는다 (${f1.ground.fob}L)`);
  t.ok(Math.abs(f1.air.fob - 80) < 0.01 && f1.air.fob0 === 200 && Math.abs(f1.air.used - 120) < 0.01,
    `이륙해서 1시간 날면 120L/h 만큼 준다 (200 → ${f1.air.fob.toFixed(1)}L)`);
  t.ok(Math.abs(f1.storedUsed - 120) < 0.01, `쓴 양을 저장해 다시 켜도 이어진다 (fplFuel.used ${f1.storedUsed.toFixed(1)})`);
  t.ok(Math.abs(f1.air.fob - f1.gap.fob - 30) < 0.01, `비행 중 앱이 오래 멈췄던 틈(15분)도 센다 (${f1.air.fob.toFixed(1)} → ${f1.gap.fob.toFixed(1)}L)`);
  t.ok(!f1.low0 && f1.low1, `비행 중 연료가 줄면 예비 부족 경고가 날 수 있다 (도착 ${Math.round(f1.end0)} → ${Math.round(f1.end1)}L)`);
  t.ok(/지금 50/.test(f1.sum), `PLAN 요약에 지금 실린 양을 보인다 (${f1.sum})`);
  t.ok(f1.re.fob === 300 && f1.re.used === 0, `연료를 다시 넣으면 쓴 양은 0 부터 (${f1.re.fob}L)`);

  // 회항 도착 연료도 지금 실린 양으로 셈한다
  const dv = await page.evaluate(async () => {
    localStorage.setItem('fplFuel', JSON.stringify({ fob: 300, burn: 120, reserveMin: 30, unit: 'L', used: 250 }));
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKPC', lat: 33.51, lon: 126.49 }]; S.awp = 1; S.fwp = 0;
    S.lat = 37.0; S.lon = 127.0; S.spd = 0;
    divertTo('RKTU', 36.7166, 127.499);
    await new Promise(r => setTimeout(r, 50));
    const toast = [...document.querySelectorAll('.ui-toast')].map(x => x.innerText).find(x => /회항/.test(x)) || '';
    localStorage.removeItem('fplFuel');
    return toast;
  });
  t.ok(/도착 연료 \d+ L\s*\S*\s*예비 부족/.test(dv), `회항 도착 연료도 쓴 만큼 뺀 값이다 (${dv.split('\n')[0]})`);

  // ── 2. 지나온 지점으로 D→ ─────────────────────────────────────
  const dto = await page.evaluate(() => {
    S.wps = [{ ident: 'AAA', lat: 37.0, lon: 127.0 },
             { ident: 'BBB', lat: 37.2, lon: 127.0 },
             { ident: 'CCC', lat: 37.4, lon: 127.3 }];
    // BBB 를 1.5NM 지나 CCC 로 가는 중
    S.awp = 2; S.fwp = 1; S.dtoLive = false;
    obsOn = false; navSrc = 'FMS'; suspOn = false; try { updateSuspBtn(); } catch (e) {}
    S.lat = 37.225; S.lon = 127.0; S.hdg = 360; S.spd = 120;
    _seqLast = { key: '', at: 0 };
    selectPanel('right', 'plan', true);
    fpWptIdx = 1; fpGo('WPT');
    fpWptDirect();               // 지나온 BBB 로 D→
    gpsMode = true; lastGpsMs = Date.now();
    updateNav();
    const r = { start: S.wps[S.awp].ident, fwp: S.fwp };
    r.moved1 = gpsSeqCheck();
    r.after1 = S.wps[S.awp].ident;
    // 1초 뒤에도, 몇 초 뒤에도 그대로
    _seqLast = { key: '', at: 0 };
    r.moved2 = gpsSeqCheck();
    // 되돌아 BBB 를 지나 남쪽으로 0.6NM — 이제 지나쳤다
    S.lat = 37.19; S.hdg = 180; updateNav();
    r.moved3 = gpsSeqCheck();
    r.after3 = S.wps[S.awp].ident;
    // 다른 곳(지도 D→ 등)에서 상태만 바꿔 걸어도 — 건 자리를 여기서 잡는다
    S.awp = 1; S.fwp = -1; S.dtoLive = true; _dtoOrigin = null;
    S.lat = 37.225; updateNav(); _seqLast = { key: '', at: 0 };
    r.moved4 = gpsSeqCheck();
    r.after4 = S.wps[S.awp].ident;
    gpsMode = false;
    return r;
  });
  t.ok(dto.start === 'BBB' && dto.fwp === -1, 'D→ 를 걸면 BBB 가 활성이다');
  t.ok(!dto.moved1 && !dto.moved2 && dto.after1 === 'BBB',
    `이미 지나온 지점으로 건 D→ 가 바로 풀리지 않는다 (${dto.after1})`);
  t.ok(dto.moved3 && dto.after3 === 'CCC', `D→ 로 가서 지나치면 다음 지점으로 넘어간다 (${dto.after3})`);
  t.ok(!dto.moved4 && dto.after4 === 'BBB', `D→ 를 다른 곳에서 걸어도 풀리지 않는다 (${dto.after4})`);

  // ── 3. 활성 지점 지우기 ──────────────────────────────────────
  const rm = await page.evaluate(() => {
    const W = () => [{ ident: 'A', lat: 37.0, lon: 127.0 }, { ident: 'B', lat: 37.2, lon: 127.0 },
                     { ident: 'C', lat: 37.4, lon: 127.0 }, { ident: 'D', lat: 37.4, lon: 127.4 }];
    obsOn = false; navSrc = 'FMS'; S.dtoLive = false;
    S.lat = 37.25; S.lon = 127.0;
    S.wps = W(); S.awp = 2; S.fwp = 1;
    removeWP(2);                       // 활성 C 를 지운다
    const L = activeCourseLine();
    const mid = { awp: S.wps[S.awp].ident, fwp: S.fwp >= 0 ? S.wps[S.fwp].ident : null,
                  crsM: Math.round(toMag(S.crs)), wantM: Math.round(toMag(bearing(37.2, 127.0, 37.4, 127.4))),
                  len: L ? distance(L.from[0], L.from[1], L.to[0], L.to[1]) : 0 };
    S.wps = W(); S.awp = 3; S.fwp = 2;
    removeWP(3);                       // 마지막(활성) D 를 지운다
    const last = { awp: S.wps[S.awp].ident, fwp: S.fwp, dto: S.dtoLive,
                   crsM: Math.round(toMag(S.crs)), wantM: Math.round(toMag(bearing(S.lat, S.lon, 37.4, 127.0))) };
    S.wps = W(); S.awp = 2; S.fwp = 1;
    removeWP(0);                       // 활성이 아닌 앞 지점
    const other = { awp: S.wps[S.awp].ident, fwp: S.wps[S.fwp].ident };
    return { mid, last, other };
  });
  t.ok(rm.mid.awp === 'D' && rm.mid.fwp === 'B', `활성 지점을 지우면 다음 지점이 활성, 앞 지점은 그대로 (${rm.mid.fwp}→${rm.mid.awp})`);
  t.ok(rm.mid.len > 1 && rm.mid.crsM === rm.mid.wantM, `구간 길이가 0 이 아니고 코스가 다시 셈된다 (${rm.mid.crsM}°M, ${rm.mid.len.toFixed(1)}NM)`);
  t.ok(rm.last.awp === 'C' && rm.last.fwp === -1 && rm.last.dto && rm.last.crsM === rm.last.wantM,
    `마지막 지점을 지우면 앞 지점으로 지금 자리에서 곧장 (${rm.last.awp}, ${rm.last.crsM}°M)`);
  t.ok(rm.other.awp === 'C' && rm.other.fwp === 'B', '다른 지점을 지우면 활성 구간이 그대로다');

  // ── 4. 도로·강 따라가기 — fwp 도 민다 ─────────────────────────
  const fol = await page.evaluate(() => {
    const keep = folWps;
    folWps = () => [{ ident: 'R1', lat: 37.25, lon: 127.0 }, { ident: 'R2', lat: 37.3, lon: 127.0 }];
    S.wps = [{ ident: 'A', lat: 37.0, lon: 127.0 }, { ident: 'B', lat: 37.2, lon: 127.0 },
             { ident: 'C', lat: 37.4, lon: 127.0 }, { ident: 'D', lat: 37.4, lon: 127.4 }];
    S.awp = 3; S.fwp = 2;
    _folCands = [{ name: '시험 도로', kind: 'road', path: [] }]; _folLeg = 2; _folPrev = null;
    try { folApply(0); } finally { folWps = keep; }
    return { list: S.wps.map(w => w.ident).join('>'), awp: S.wps[S.awp].ident, fwp: S.wps[S.fwp].ident };
  });
  t.ok(fol.awp === 'D' && fol.fwp === 'C', `경유지를 넣어도 활성 구간(C→D)이 그대로다 (${fol.list} · ${fol.fwp}→${fol.awp})`);

  // ── 5 · 8. 연료 단위 ─────────────────────────────────────────
  const fu = await page.evaluate(async () => {
    const keep = uiPrompt;
    // 5. 내 기체에서 단위를 바꾸면 실린 양도 같은 양으로
    localStorage.setItem('dsAircraft', JSON.stringify({ name: 'AW139', tas: 140, burn: 500, reserve: 30, unit: 'L' }));
    localStorage.setItem('fplFuel', JSON.stringify({ fob: 1000, burn: 500, reserveMin: 30, unit: 'L', used: 100 }));
    uiPrompt = async () => 'AW139 / 140 / 882 / 30 / lb';
    try { await dsAircraftEdit(); } finally { uiPrompt = keep; }
    const edit = fpFuel();
    // 8a. lb → L → lb 를 오가도 어긋나지 않는다
    localStorage.setItem('dsAircraft', JSON.stringify({ name: 'X', tas: 100, burn: 500, reserve: 30, unit: 'lb' }));
    localStorage.setItem('fplFuel', JSON.stringify({ fob: 500, burn: 500, reserveMin: 30, unit: 'lb' }));
    dsFuelUnitSet('L'); const midL = fpFuel(); dsFuelUnitSet('lb');
    const trip = { ac: dsAircraft().burn, fob: fpFuel().fob, midL: Math.round(midL.fob) };
    // 8b. kg · 갤런으로 넣으면 lb · L 로 바꿔 넣고 알린다
    localStorage.removeItem('dsAircraft');
    uiPrompt = async () => '100/50/30/kg';
    try { await fpSetFuel(); } finally { uiPrompt = keep; }
    const kg = fpFuel();
    await new Promise(r => setTimeout(r, 30));
    const kgToast = [...document.querySelectorAll('.ui-toast')].map(x => x.innerText).find(x => /kg 을/.test(x)) || '';
    uiPrompt = async () => '50/10/30/gal';
    try { await fpSetFuel(); } finally { uiPrompt = keep; }
    const gal = fpFuel();
    localStorage.removeItem('fplFuel'); localStorage.removeItem('dsAircraft'); localStorage.removeItem('fplPlanKt');
    return { edit, trip, kg, gal, kgToast };
  });
  t.ok(fu.edit.unit === 'lb' && Math.abs(fu.edit.fob0 - 1000 * 0.8 * 2.20462) < 0.01 && Math.abs(fu.edit.used - 100 * 0.8 * 2.20462) < 0.01 && fu.edit.burn === 882,
    `내 기체 단위를 L → lb 로 바꾸면 실린 양도 바꾼다 (1000L → ${Math.round(fu.edit.fob0)}lb)`);
  t.ok(Math.abs(fu.trip.ac - 500) < 1e-6 && Math.abs(fu.trip.fob - 500) < 1e-6 && fu.trip.midL === 283,
    `lb → L → lb 를 오가도 500lb 그대로 (${fu.trip.midL}L 거쳐 ${fu.trip.fob}lb)`);
  t.ok(fu.kg.unit === 'lb' && Math.abs(fu.kg.fob - 220.462) < 0.01 && Math.abs(fu.kg.burn - 110.231) < 0.01,
    `kg 으로 넣으면 lb 로 바꿔 넣는다 (100kg → ${fu.kg.fob.toFixed(1)}lb)`);
  t.ok(/바꿔 넣었습니다/.test(fu.kgToast), `바꿔 넣었다고 알린다 (${fu.kgToast})`);
  t.ok(fu.gal.unit === 'L' && Math.abs(fu.gal.fob - 189.27) < 0.01, `갤런으로 넣으면 L 로 바꿔 넣는다 (50gal → ${fu.gal.fob.toFixed(1)}L)`);

  // ── 6. 나침반은 자북 — 진북으로 바꿔 S.hdg 에 ──────────────────
  const cp = await page.evaluate(() => {
    const reset = () => { gpsMode = true; ahrsOn = false; _gpsPrev = null; _hdgBias = 0; _hdgBiasSet = false; _hdgSrc = null;
      _devHdgHasAbs = false; _devHdgRel = null; S.hdg = 0; _devHdg = null; _devHdgAt = 0; _devHdgLastApply = 0; };
    const feed = (ev, abs) => { for (let i = 0; i < 40; i++) { _devHdgLastApply = 0; abs ? _onDevOrientationAbs(ev) : _onDevOrientation(ev); } };
    reset();
    feed({ webkitCompassHeading: 100, beta: null, gamma: null, alpha: null, absolute: false });
    const ios = { hdg: S.hdg, shown: toMag(S.hdg) };
    reset();
    feed({ alpha: 260, beta: 0, gamma: 0, absolute: true }, true);
    const andr = { hdg: S.hdg, shown: toMag(S.hdg) };
    // 상대값으로 맞춘 보정이 있다가 절대값이 오면 보정을 새로 잡는다
    reset();
    _onDevOrientation({ alpha: 300, beta: 0, gamma: 0, absolute: false });
    applyGPS({ coords: { latitude: 37.5, longitude: 127.0, speed: 30, heading: 90, altitude: 300, accuracy: 8 }, timestamp: Date.now() });
    const relBias = _hdgBias;
    _devHdgLastApply = 0; _onDevOrientationAbs({ alpha: 260, beta: 0, gamma: 0, absolute: true });
    const absBias = _hdgBias;
    const want = toTrue(100);
    reset(); gpsMode = false; _gpsPrev = null; try { stopDevOrientation(); } catch (e) {}
    return { ios, andr, relBias, absBias, want };
  });
  t.ok(Math.abs(cp.ios.hdg - cp.want) < 0.5 && Math.abs(cp.ios.shown - 100) < 0.5,
    `아이폰 나침반 자북 100° → 진북 ${cp.ios.hdg.toFixed(1)}° · 계기에는 100°M (${cp.ios.shown.toFixed(1)})`);
  t.ok(Math.abs(cp.andr.hdg - cp.want) < 0.5 && Math.abs(cp.andr.shown - 100) < 0.5,
    `안드로이드 절대 방향도 자북 → 진북 (${cp.andr.hdg.toFixed(1)}° · 계기 ${cp.andr.shown.toFixed(1)}°M)`);
  t.ok(Math.abs(cp.relBias - 30) < 0.5 && cp.absBias === 0, `상대값용 보정(${cp.relBias.toFixed(0)}°)은 절대 방위가 오면 버린다`);

  // ── 7. 홀딩 진입 그림 — 활성 · 앞쪽 홀딩 ─────────────────────
  const hd = await page.evaluate(() => {
    S.wps = [{ ident: 'H1', lat: 37.0, lon: 127.0, hold: { dir: 'R', crs: 90, legType: 'TIME', legVal: 60 } },
             { ident: 'B', lat: 37.2, lon: 127.0 },
             { ident: 'H3', lat: 37.4, lon: 127.0, hold: { dir: 'L', crs: 270, legType: 'TIME', legVal: 60 } },
             { ident: 'D', lat: 37.6, lon: 127.0 }];
    const at = a => { S.awp = a; const T = _holdEntryTarget(); return T ? T.fix.ident : null; };
    const r = { a0: at(0), a1: at(1), a2: at(2), a3: at(3) };
    S.wps = []; S.awp = -1; S.fwp = -1;
    return r;
  });
  t.ok(hd.a0 === 'H1' && hd.a1 === 'H3' && hd.a2 === 'H3',
    `활성 지점의 홀딩, 없으면 앞쪽 첫 홀딩 (${hd.a0} · ${hd.a1} · ${hd.a2})`);
  t.eq(hd.a3, 'H1', '앞쪽에 홀딩이 없으면 계획의 첫 홀딩을 보인다');

  // ── 9. 레인지 링 — 359° ↔ 1° 는 2° 차이 ────────────────────
  const rg = await page.evaluate(() => {
    const keep = { f: _updateRangeRings, on: rangeRingsOn, up: mapHdgUp, layer: _ringLayer };
    let n = 0; _updateRangeRings = () => { n++; };
    rangeRingsOn = true; mapHdgUp = true; _ringLayer = keep.layer || { dummy: true };
    const at = (last, now) => { _ringLastLat = S.lat; _ringLastLon = S.lon; _ringLastHdg = last; S.hdg = now; n = 0; _maybeUpdateRings(); return n; };
    const r = { wrapSmall: at(359.6, 0.3), wrapBig: at(358, 3), plain: at(100, 100.5) };
    _updateRangeRings = keep.f; rangeRingsOn = keep.on; mapHdgUp = keep.up; _ringLayer = keep.layer; _ringLastLat = null;
    return r;
  });
  t.ok(rg.wrapSmall === 0 && rg.plain === 0, `0/360 을 넘는 0.7° 회전에는 다시 그리지 않는다 (${rg.wrapSmall})`);
  t.eq(rg.wrapBig, 1, '0/360 을 넘어 5° 돌면 다시 그린다');

  // ── 10. 지점 이름은 글자로만 ─────────────────────────────────
  const xs = await page.evaluate(() => {
    window.__xss = 0;
    S.wps = [{ ident: '<img src=x id=xssA>', lat: 37.0, lon: 127.0, phase: 'SID" x="<b id=xssB>' },
             { ident: 'B', lat: 37.2, lon: 127.0 }];
    S.awp = 1; S.fwp = 0;
    setSolo('plan'); fpGo('LIST'); updateWpMarkers();
    const found = !!document.querySelector('#xssA, #xssB');
    const txt = document.querySelector('#fp-content-area .fp-wp-ident')?.textContent || '';
    const badge = document.querySelector('#fp-content-area .fp-phase-badge')?.className || '';
    S.wps = []; S.awp = -1; S.fwp = -1; updateWpMarkers(); fpGo('LIST');
    return { found, txt, badge };
  });
  t.ok(!xs.found && /<img/.test(xs.txt), `공유받은 지점 이름이 HTML 로 풀리지 않는다 (${xs.txt})`);
  t.ok(/^fp-phase-badge badge-[a-z0-9-]*$/.test(xs.badge), `단계 배지 클래스는 영문·숫자·- 만 (${xs.badge})`);

  // ── 11. HDG↑ 손으로 끌기 — 첫 손가락만 · 취소되면 정리 ────────
  const pan = await page.evaluate(() => {
    const keep = { up: mapHdgUp, panBy: leafMap.panBy, add: document.addEventListener, rem: document.removeEventListener };
    // HDG↑ 끌기의 듣기만 센다(길게 누르기 등 다른 기능도 같은 이벤트를 듣는다)
    const live = new Set(), mine = fn => /_hdgPanState/.test(String(fn));
    document.addEventListener = function (type, fn, o) { if (type === 'pointermove' && mine(fn)) live.add(fn); return keep.add.call(this, type, fn, o); };
    document.removeEventListener = function (type, fn, o) { if (type === 'pointermove') live.delete(fn); return keep.rem.call(this, type, fn, o); };
    let pans = 0; leafMap.panBy = function () { pans++; return this; };
    mapHdgUp = true; S.hdg = 0; _hdgPanState = null; _hdgPanEnd = null;
    const el = leafMap.getContainer();
    const ev = (type, id, x, y, tgt) => (tgt || el).dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true, isPrimary: id === 1 }));
    const r = {};
    try {
      // 한 손가락으로 끌면 지도가 따라온다 · 다른 손가락의 움직임은 무시
      ev('pointerdown', 1, 100, 100);
      ev('pointermove', 1, 120, 100, document);
      ev('pointermove', 2, 300, 300, document);
      r.onePan = pans; r.liveDuring = live.size;
      ev('pointerup', 1, 120, 100, document);
      r.liveAfterUp = live.size;
      // 둘째 손가락이 닿으면(핀치) 끌기를 멈춘다
      pans = 0;
      ev('pointerdown', 1, 100, 100);
      ev('pointerdown', 2, 200, 200);
      ev('pointermove', 1, 150, 150, document);
      r.pinchPan = pans; r.liveAfterPinch = live.size;
      ev('pointerup', 2, 200, 200, document); ev('pointerup', 1, 150, 150, document);
      // 취소(pointercancel)되어도 듣기가 쌓이지 않는다
      for (let k = 0; k < 5; k++) { ev('pointerdown', 1, 100, 100); ev('pointercancel', 1, 100, 100, document); }
      r.liveAfterCancel = live.size;
      r.state = _hdgPanState;
    } finally {
      document.addEventListener = keep.add; document.removeEventListener = keep.rem;
      leafMap.panBy = keep.panBy; mapHdgUp = keep.up; _hdgPanState = null; _hdgPanMoved = false;
    }
    return r;
  });
  t.ok(pan.onePan === 1 && pan.liveDuring === 1 && pan.liveAfterUp === 0, `한 손가락만 따라가고 떼면 정리한다 (끌기 ${pan.onePan}번)`);
  t.ok(pan.pinchPan === 0 && pan.liveAfterPinch === 0, '두 손가락(핀치)이면 지도를 끌지 않는다');
  t.ok(pan.liveAfterCancel === 0 && pan.state === null, `터치가 취소되어도 듣기가 쌓이지 않는다 (남은 ${pan.liveAfterCancel})`);
}
