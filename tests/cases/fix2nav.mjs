// 개선2 연료·경보 — 두 번째 점검에서 찾은 문제를 고친 것을 지킨다
//
//   1. 연료를 창(탭)마다 한 번씩 셌다            9. 해돋이 · 해넘이를 UTC 날짜로 셈했다
//   2. 호버링 · 긴 틈의 연료를 세지 않았다        10. 지형을 모르면 AGL 공역 바닥을 2,000ft 올렸다
//   3. 시뮬레이터가 실제 연료를 썼다              11. 이·착륙 때 지형 경보가 울렸다
//   4. GPS 고도가 없어도 옛 고도로 셈했다          12. 교통 높이 기준(기압 · GPS)이 달랐다
//   5. 받지 못한 지형을 해면으로 보았다            13. 지형을 성기게 보았다(TAWS 0.4NM · MSA 두 칸마다)
//   6. 송전선 높이를 구간 앞 철탑의 땅으로 셈했다   14. NRST · 비상 화면이 2초마다 다시 그려져 탭을 잃었다
//   7. ADS-B 항공기가 사라지지 않았다              16. '이·착륙 시각 기록' 단추가 길게 늘어났다
//   8. GPS 가 끊기면 가짜 착륙을 적었다            17. 기본값 되돌리기를 되돌릴 수 없었다
export const name = '개선2 연료·경보';

export async function run(page, t) {
  // ── 1 · 2 · 3. 연료 ───────────────────────────────────────────────
  const fu = await page.evaluate(() => {
    const keepCur = localStorage.getItem('ftCur'), keepFuel = localStorage.getItem('fplFuel');
    const T0 = Date.now() + 3600e3 * 20;        // 실제 스케줄러와 섞이지 않게 먼 뒤
    const r = {};
    S.running = false; gpsMode = true; lastGpsMs = Date.now();
    const setFuel = o => localStorage.setItem('fplFuel', JSON.stringify(Object.assign({ fob: 500, burn: 360, reserveMin: 30, unit: 'L', at: T0 - 3600e3 }, o || {})));
    const used = () => JSON.parse(localStorage.getItem('fplFuel')).used || 0;
    // 1. 창 둘이 번갈아(2.5초 어긋나게) 5초마다 센다 — 1시간에 360L 한 번만
    setFuel(); localStorage.setItem('ftCur', JSON.stringify({ off: T0, from: 'TEST' }));
    for (let k = 1; k <= 1440; k++) fuelBurnTick(T0 + k * 2500);
    r.two = used();
    r.dup = fuelBurnTick(T0 + 3600e3) + fuelBurnTick(T0 + 3599e3);    // 같은 때 · 앞선 때 — 더하지 않는다
    // 두 창이 같은 값을 읽고 차례로 쓴다(잠금 없이) — 뒤에 쓴 쪽이 같은 기준에서 셈해 두 번 더해지지 않는다
    const stale = localStorage.getItem('fplFuel');
    fuelBurnTick(T0 + 3610e3);
    localStorage.setItem('fplFuel', stale);
    fuelBurnTick(T0 + 3620e3);
    r.race = used();
    // 2. 이륙부터 — 호버링(0kt)도 센다 · 비행 중의 긴 틈(20분)도 센다
    setFuel(); S.spd = 0;
    fuelBurnTick(T0 + 15 * 60e3);
    r.hover = used();
    fuelBurnTick(T0 + 35 * 60e3);
    r.gap = used();
    // 비행 중에 넣은 연료는 넣은 때부터
    setFuel({ at: T0 + 10 * 60e3 });
    fuelBurnTick(T0 + 20 * 60e3);
    r.lateFill = used();
    // 땅(이륙 전 · 착륙 뒤 — ftCur 없음)은 세지 않는다
    localStorage.removeItem('ftCur'); setFuel();
    r.ground = fuelBurnTick(T0 + 3600e3);
    // 3. 시뮬레이터는 실제 연료를 쓰지 않는다
    localStorage.setItem('ftCur', JSON.stringify({ off: T0, from: 'TEST' })); setFuel({ used: 7 });
    S.running = true;
    r.sim = fuelBurnTick(T0 + 3600e3); r.simUsed = used();
    S.running = false;
    // 헬기 이륙 — 30kt 아래로 떠 있어도(땅에서 200ft 넘게 15초) 비행 시작
    localStorage.removeItem('ftCur'); _ft.fastSince = _ft.slowSince = 0;
    const keepElev = _tcElev; _tcElev = () => 0;
    S.lat = 37.0; S.lon = 126.0; S.spd = 0; S.alt = 400; _gpsAltOk = true; _gpsAltAt = Date.now();
    ftTick(T0); ftTick(T0 + 16000);
    const c = ftCurrent(); r.hoverOff = c && c.off === T0;
    _tcElev = keepElev;
    gpsMode = false; _ft.fastSince = _ft.slowSince = 0;
    if (keepCur == null) localStorage.removeItem('ftCur'); else localStorage.setItem('ftCur', keepCur);
    if (keepFuel == null) localStorage.removeItem('fplFuel'); else localStorage.setItem('fplFuel', keepFuel);
    return r;
  });
  t.ok(Math.abs(fu.two - 360) < 0.01, `창 둘이 번갈아 세도 한 번만 센다 (1시간 ${fu.two.toFixed(2)}L, 360L/h)`);
  t.ok(fu.dup === 0, '같은 때 · 지난 때로 또 불러도 더하지 않는다');
  t.ok(Math.abs(fu.race - 362) < 0.01, `두 창이 같은 값을 읽고 써도 두 번 더해지지 않는다 (${fu.race.toFixed(2)}L)`);
  t.ok(Math.abs(fu.hover - 90) < 0.01, `호버링(0kt) 15분도 센다 (${fu.hover.toFixed(1)}L)`);
  t.ok(Math.abs(fu.gap - 210) < 0.01, `비행 중 20분 틈도 통째로 센다 (${fu.gap.toFixed(1)}L)`);
  t.ok(Math.abs(fu.lateFill - 60) < 0.01, `비행 중에 넣은 연료는 넣은 때부터 (${fu.lateFill.toFixed(1)}L)`);
  t.ok(fu.ground === 0, '이륙 전 · 착륙 뒤에는 세지 않는다');
  t.ok(fu.sim === 0 && fu.simUsed === 7, '시뮬레이터는 실제 연료(fplFuel.used)를 바꾸지 않는다');
  t.ok(fu.hoverOff, '헬기가 30kt 아래로 떠 있어도(AGL 200ft 넘게 15초) 비행 시작으로 본다');

  // ── 4. 고도가 없으면 셈하지 않는다 ──────────────────────────────────
  const al = await page.evaluate(() => {
    const r = {};
    const keepElev = _tcElev, keepObs = hzObstacles, keepWarn = obstWarnOn;
    S.running = false; gpsMode = true; lastGpsMs = Date.now(); inhibTaws = false;
    _gpsAltOk = false; _gpsAltAt = 0;                 // startGPS 직후 — 고도 모름
    S.alt = 9000;                                      // 지난 세션에서 남은 높은 고도
    const pos = alt => ({ coords: { latitude: 37.3, longitude: 127.3, altitude: alt, accuracy: 5, speed: 50, heading: 90 }, timestamp: Date.now() });
    applyGPS(pos(null)); lastGpsMs = Date.now();
    r.noAlt = altValid();
    _tcElev = () => 300;                              // 300m(984ft) 땅 — 옛 9,000ft 로는 '안전'
    S.spd = 90; S.hdg = 90;
    r.taws = tawsCheck();
    const na = document.getElementById('taws-na');
    r.naTxt = na && getComputedStyle(na).display !== 'none' ? na.textContent : '';
    hzObstacles = () => ({ lines: [], obs: [{ id: 'o1', k: 'tower', lat: S.lat, lon: S.lon + 0.5 / 60 / Math.cos(S.lat * D2R), h: 50, hk: true }] });
    const th = obstThreats();
    r.obst = th[0] && { clr: th[0].clrFt, why: th[0].why };
    obstWarnOn = true; obstAlertTick();
    r.obstTxt = document.getElementById('obst-alert').textContent;
    r.aspc = aspcVertical({ alt: '1,000~3,000ft AGL' }, 9000);
    applyGPS(pos(1000)); lastGpsMs = Date.now();     // 고도가 든 위치
    r.withAlt = altValid() && Math.round(S.alt) > 3000;
    r.aspc2 = aspcVertical({ alt: 'SFC~1,500ft' }, S.alt);
    r.taws2 = tawsCheck();
    r.naTxt2 = na ? (getComputedStyle(na).display !== 'none' ? na.textContent : '') : '';
    _gpsAltAt = Date.now() - 11000;                   // 10초 넘게 고도가 안 들어왔다
    r.old = altValid();
    // 시뮬레이터는 늘 고도가 있다
    gpsMode = false; S.running = true; r.sim = altValid(); S.running = false;
    _tcElev = keepElev; hzObstacles = keepObs; obstWarnOn = keepWarn; obstAlertTick();
    _gpsAltOk = true; _gpsAltAt = 0; tawsCheck();
    return r;
  });
  t.ok(al.noAlt === false, 'GPS 위치에 고도가 없으면 고도를 믿지 않는다(ALT N/A)');
  t.ok(al.taws === false && /고도 없음 \(ALT N\/A\)/.test(al.naTxt), `지형 경보는 옛 고도로 '안전' 이라 하지 않고 주의를 띄운다 (${al.naTxt})`);
  t.ok(al.obst && al.obst.clr == null && al.obst.why === 'alt' && /고도 없음/.test(al.obstTxt), `장애물 — 여유를 셈하지 않고 높이 확인 (${al.obstTxt})`);
  t.eq(al.aspc, 'unknown', '공역 — 고도를 모르면 높이로 비켜 간다고 하지 않는다');
  t.ok(al.withAlt && al.aspc2 === 'above' && al.taws2 === false && !al.naTxt2, '고도가 들어오면 다시 셈한다');
  t.ok(al.old === false, '고도가 10초 넘게 안 들어오면 다시 모름');
  t.ok(al.sim === true, '시뮬레이터 고도는 쓴다');

  // ── 5 · 13. 지형 자료 없음 · 촘촘히 보기 ──────────────────────────────
  const tr = await page.evaluate(async () => {
    const r = {};
    const keepElev = _tcElev, keepFetch = window.fetch;
    S.running = false; gpsMode = true; lastGpsMs = Date.now(); _gpsAltOk = true; _gpsAltAt = Date.now();
    inhibTaws = false; S.lat = 37.0; S.lon = 127.5; S.hdg = 90; S.spd = 90; S.alt = 2000;
    // 앞 5NM 뒤는 표고를 모른다(타일을 받지 못함) — 아는 땅은 낮다
    _tcElev = (la, lo) => distance(37.0, 127.5, la, lo) > 5 ? null : 0;
    r.taws = tawsCheck();
    const na = document.getElementById('taws-na');
    r.naTxt = na && getComputedStyle(na).display !== 'none' ? na.textContent : '';
    r.lv = tawsStatus.lv;
    const p = terrainProfile(100, 10);
    r.gap = p.miss > 0 && p.gap.some(Boolean);
    // 좁은 봉우리(폭 0.14NM, 5.2~5.36NM 앞) — 0.4NM 간격이면 사이에 빠진다
    _tcElev = (la, lo) => { const d = distance(37.0, 127.5, la, lo); return d > 5.22 && d < 5.36 ? 700 : 0; };
    r.coarse = terrainProfile(25, 10).maxFt;
    r.peak = tawsCheck();
    _tcElev = keepElev;
    // 받지 못한 타일 — 실패를 적고 1분 뒤에 다시 받는다
    let calls = 0;
    window.fetch = async (u, o) => { if (/\/9999\/1\.png/.test(String(u))) { calls++; throw new Error('끊김'); } return keepFetch(u, o); };
    const key = '11/9999/1';
    delete _TC.tiles[key]; delete _TC.fail[key];
    _tcTile(key, 9999, 1); await new Promise(res => setTimeout(res, 30));
    const f1 = _TC.fail[key];
    r.fail1 = f1 && f1.fail > 0 && f1.n === 1 && f1.retry - Date.now() > 50e3 && f1.retry - Date.now() <= 60e3 && _TC.tiles[key] === null;
    _tcTile(key, 9999, 1); await new Promise(res => setTimeout(res, 30));
    r.noEarly = calls === 1;
    _TC.fail[key].retry = Date.now() - 1;               // 1분이 지났다
    _tcTile(key, 9999, 1); await new Promise(res => setTimeout(res, 30));
    const f2 = _TC.fail[key];
    r.retry = calls === 2 && f2.n === 2 && f2.retry - Date.now() > 110e3;   // 다음은 2분 뒤
    window.fetch = keepFetch;
    delete _TC.tiles[key]; delete _TC.fail[key];
    // 높이 칸 한도 — DEM_KEEP 을 넘으면 오래 넣은 것부터 90% 까지 덜어 낸다
    const keepTiles = Object.assign({}, _TC.tiles), keepN = _TC.n;
    for (let i = 0; i < DEM_KEEP + 20; i++) _TC.tiles['9/' + i + '/0'] = null;
    _demTrim();
    r.trim = Object.keys(_TC.tiles).length === Math.floor(DEM_KEEP * 0.9) && _TC.n === Math.floor(DEM_KEEP * 0.9) && !('9/0/0' in _TC.tiles) && (('9/' + (DEM_KEEP + 19) + '/0') in _TC.tiles);
    for (const k in _TC.tiles) delete _TC.tiles[k];
    Object.assign(_TC.tiles, keepTiles); _TC.n = keepN;
    // MSA — 화소를 하나도 건너뛰지 않는다(두 칸마다 읽으면 빠지는 자리에 봉우리 하나)
    const i = 375, j = 1270, s = i * MSA_CELL, w = j * MSA_CELL;
    const R = _msaTileKeys(s, w, s + MSA_CELL, w + MSA_CELL), keys = [];
    for (let tx = Math.floor(R.x0); tx <= Math.floor(R.x1 - 1e-9); tx++) for (let ty = Math.floor(R.y0); ty <= Math.floor(R.y1 - 1e-9); ty++) {
      const kk = _TC.z + '/' + tx + '/' + ty; keys.push([kk, _TC.tiles[kk]]); _TC.tiles[kk] = new Int16Array(256 * 256);   // 0m
    }
    const tx0 = Math.floor(R.x0), ty0 = Math.floor(R.y0);
    const px = Math.max(0, Math.floor((R.x0 - tx0) * 256)) + 1, py = Math.max(0, Math.floor((R.y0 - ty0) * 256)) + 1;
    _TC.tiles[_TC.z + '/' + tx0 + '/' + ty0][py * 256 + px] = 1000;   // 화소 하나만 1000m
    _msa.delete(i + ':' + j);
    r.msaTerr = msaTerrainFt(i, j);
    // MSA 칩 — 고도를 모르면 '고도 없음'
    const keepMsa = msaGridOn; msaGridOn = true;
    S.lat = s + 0.05; S.lon = w + 0.05;
    _gpsAltOk = false;
    r.chipNa = appCollect('status:chips').join('').match(/MSA[^<]*/);
    _gpsAltOk = true; _gpsAltAt = Date.now(); S.alt = 500;
    r.chipLow = /st-chip warn[^>]*>MSA [\d,]+</.test(appCollect('status:chips').join(''));
    msaGridOn = keepMsa;
    keys.forEach(([kk, v]) => { if (v === undefined) delete _TC.tiles[kk]; else _TC.tiles[kk] = v; });
    _msa.delete(i + ':' + j);
    gpsMode = false; _gpsAltAt = 0; tawsCheck();
    return r;
  });
  t.ok(tr.taws === false && tr.lv === 'terr' && /지형 자료 없음 \(TERR N\/A\)/.test(tr.naTxt), `표고를 모르는 땅을 해면으로 보지 않고 주의 (${tr.naTxt})`);
  t.ok(tr.gap, '단면이 모르는 칸을 알린다(gap · miss)');
  t.ok(tr.coarse === 0 && tr.peak === true, `좁은 봉우리 — 0.4NM 간격은 놓치고(최고 ${Math.round(tr.coarse)}ft) TAWS 는 0.1NM 으로 잡는다`);
  t.ok(tr.fail1 && tr.noEarly, '받지 못한 타일은 실패 시각을 적고 1분 동안은 다시 두드리지 않는다');
  t.ok(tr.retry, '1분 뒤 다시 받는다(또 실패하면 2분 뒤)');
  t.ok(tr.trim, '높이 칸은 한도(DEM_KEEP)를 넘으면 오래 넣은 것부터 덜어 낸다');
  t.ok(Math.abs(tr.msaTerr - 1000 * 3.28084) < 1, `MSA 는 화소를 모두 본다 (${Math.round(tr.msaTerr)}ft)`);
  t.ok(tr.chipNa && /고도 없음/.test(tr.chipNa[0]) && tr.chipLow, `MSA 칩 — 고도를 모르면 '고도 없음', 알면 견준다 (${tr.chipNa && tr.chipNa[0]})`);

  // ── 6. 송전선 — 높은 쪽 철탑의 땅 ──────────────────────────────────
  const pl = await page.evaluate(() => {
    const keepElev = _tcElev, keepObs = hzObstacles;
    S.running = false; gpsMode = true; lastGpsMs = Date.now(); _gpsAltOk = true; _gpsAltAt = Date.now();
    S.lat = 37.0; S.lon = 127.0; S.hdg = 90; S.spd = 90;
    const x = 127.0 + 0.6 / 60 / Math.cos(37 * D2R);
    // 남쪽 철탑은 골짜기(0m), 북쪽 철탑은 산(200m) — 길은 그 사이를 지난다
    const line = { id: 'L1', k: 'power_line', h: 40, hk: true, pts: [[36.99, x], [37.02, x]] };
    hzObstacles = () => ({ lines: [line], obs: [] });
    _tcElev = (la) => la > 37.01 ? 200 : 0;
    S.alt = 900;     // 골짜기 철탑(131ft) 보다는 한참 위, 산 철탑 꼭대기(787ft)보다 113ft 위
    const a = obstThreats()[0];
    S.alt = 700;
    const b = obstThreats()[0];
    // 한쪽 철탑의 땅을 모르면 '여유 있음' 이라 하지 않는다
    _tcElev = (la) => la > 37.01 ? null : 0; S.alt = 900;
    const c = obstThreats()[0];
    _tcElev = keepElev; hzObstacles = keepObs; gpsMode = false; _gpsAltAt = 0;
    return { a: a && Math.round(a.topFt), aClr: a && Math.round(a.clrFt), bClr: b && Math.round(b.clrFt), c: c && c.clrFt };
  });
  t.ok(pl.a === 787 && pl.aClr === 113, `송전선 꼭대기를 높은 쪽 철탑의 땅으로 셈한다 (꼭대기 ${pl.a}ft · 여유 ${pl.aClr}ft)`);
  t.ok(pl.bClr < 0, `산 쪽 철탑보다 낮으면 여유가 음수(경고) (${pl.bClr}ft)`);
  t.ok(pl.c == null, '한쪽 철탑의 땅을 모르면 여유 있음이라 하지 않는다(높이 확인)');

  // ── 7 · 12. ADS-B — 묵은 항공기 · 높이 기준 ─────────────────────────────
  const ad = await page.evaluate(async () => {
    const r = {}, now = Date.now();
    const keep = { on: adsbOn, adsb: _adsb, extra: adsbExtra, relay: _metarRelay.map };
    adsbOn = true;
    // 40초 전에 받았고, 그때 나이가 5초 · 30초 — 30초짜리는 이제 70초 묵었다
    _adsb = { list: [{ hex: 'aaa001', cs: 'NEW', lat: 37.6, lon: 127.0, alt: 3000, gs: 100, trk: 0, vs: 0, gnd: false, age: 5, at: now - 45e3 },
                     { hex: 'aaa002', cs: 'OLD', lat: 37.7, lon: 127.0, alt: 3000, gs: 100, trk: 0, vs: 0, gnd: false, age: 30, at: now - 70e3 }],
              t: now - 40e3, err: '', src: 'adsb.lol' };
    r.fresh = adsbList().map(a => a.cs).join(',');
    // 오프라인이 되고 2분 — 모두 사라지고 표에 알린다
    _adsb.t = now - 120e3; _adsb.list.forEach(a => { a.at -= 80e3; });
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    S.lat = 37.5; S.lon = 127.0; S.alt = 3000;
    trafficTick();
    r.offList = adsbList().length;
    r.tag = (document.getElementById('tfc-tag') || {}).textContent || '';
    delete navigator.onLine;
    // 수신기(GDL90) 것과 섞을 때도 묵은 인터넷 것은 뺀다
    adsbExtra = () => [{ hex: 'bbb001', cs: 'RX', lat: 37.55, lon: 127.0, alt: 3000, gs: 90, trk: 0, vs: 0, gnd: false, age: 1, src: '수신기' }];
    r.merged = adsbList().map(a => a.cs).join(',');
    adsbExtra = keep.extra;
    // 12. 높이 — QNH 1003(가까운 공항 METAR)으로 기압고도를 고친다
    const obs = new Date(now - 10 * 60e3), dd = String(obs.getUTCDate()).padStart(2, '0'), hh = String(obs.getUTCHours()).padStart(2, '0'), mm = String(obs.getUTCMinutes()).padStart(2, '0');
    _metarRelay.map = { RKSS: { raw: `RKSS ${dd}${hh}${mm}Z 27010KT 9999 FEW030 20/10 Q1003 NOSIG`, obs: now - 10 * 60e3 } };
    S.lat = 37.55; S.lon = 126.8; _tfcQnhC = null;
    const p1 = adsbParse({ ac: [{ hex: 'ccc001', lat: 37.6, lon: 126.9, alt_baro: 3000, alt_geom: 3200, seen_pos: 1 }] }, now)[0];
    r.qnh = { alt: p1.alt, src: p1.altSrc };
    r.popup = _tfcPopup(p1, trafficRel(p1, S.lat, S.lon, 2700));
    // GDL90(수신기)도 기압고도 — 같이 고친다
    const m = new Uint8Array(28); m[0] = 20; m[2] = 0x71; m[3] = 0xc1; m[4] = 0x23;
    const enc = v => { const x = Math.round(v / 180 * 0x800000) & 0xffffff; return [x >> 16, (x >> 8) & 255, x & 255]; };
    [m[5], m[6], m[7]] = enc(37.6); [m[8], m[9], m[10]] = enc(126.9);
    const raw = (3000 + 1000) / 25; m[11] = raw >> 4; m[12] = ((raw & 15) << 4) | 0x08;
    'HL9999  '.split('').forEach((c, k) => { m[19 + k] = c.charCodeAt(0); });
    const g = gdl90Traffic(m);
    r.gdl = { alt: g.alt, src: g.altSrc };
    // QNH 를 모르면 GPS 높이 − 지오이드(85ft), 그것도 없으면 기압고도 그대로
    _metarRelay.map = {}; _tfcQnhC = null;
    const p2 = adsbParse({ ac: [{ hex: 'ccc002', lat: 37.6, lon: 126.9, alt_baro: 3000, alt_geom: 3200, seen_pos: 1 }] }, now)[0];
    const p3 = adsbParse({ ac: [{ hex: 'ccc003', lat: 37.6, lon: 126.9, alt_baro: 3000, seen_pos: 1 }] }, now)[0];
    r.geom = { alt: p2.alt, src: p2.altSrc }; r.baro = { alt: p3.alt, src: p3.altSrc };
    r.popup3 = _tfcPopup(p3, trafficRel(p3, S.lat, S.lon, 2700));
    _metarRelay.map = keep.relay; _tfcQnhC = null;
    _adsb = keep.adsb; adsbOn = keep.on; _adsbDraw();
    return r;
  });
  t.eq(ad.fresh, 'NEW', '항공기마다 제 나이로 사라진다(받은 지 · 그때의 나이 합이 60초 넘으면 뺀다)');
  t.ok(ad.offList === 0 && /ADS-B 오프라인 · \d+초 전 자료/.test(ad.tag), `오프라인이 길어지면 지도에서 지우고 표에 알린다 (${ad.tag.trim()})`);
  t.eq(ad.merged, 'RX', '수신기와 섞을 때도 묵은 인터넷 항공기는 뺀다');
  t.ok(ad.qnh.alt === 2723 && ad.qnh.src === 'qnh', `기압고도를 QNH 로 고친다 (3,000 → ${ad.qnh.alt}ft · QNH 1003)`);
  t.ok(/기압고도 보정/.test(ad.popup) && /±/.test(ad.popup), '팝업에 높이 기준 · ± 를 적는다');
  t.ok(ad.gdl.alt === 2723 && ad.gdl.src === 'qnh', `GDL90 수신기 높이도 같이 고친다 (${ad.gdl.alt}ft)`);
  t.ok(ad.geom.alt === 3115 && ad.geom.src === 'geom' && ad.baro.alt === 3000 && ad.baro.src === 'baro', `QNH 를 모르면 GPS 높이 − 85ft(${ad.geom.alt}) · 그것도 없으면 기압고도(${ad.baro.alt})`);
  t.ok(/보정 없음/.test(ad.popup3), '보정하지 못한 높이는 그렇다고 적는다');

  // ── 8. 가짜 착륙 ─────────────────────────────────────────────────
  const ld = await page.evaluate(() => {
    const keepLog = localStorage.getItem('ftLog'), keepCur = localStorage.getItem('ftCur'), keepElev = _tcElev, keepAuto = ftAutoOn;
    const T0 = Date.now() + 3600e3 * 30, r = {};
    ftAutoOn = true; S.running = false; gpsMode = true; _tcElev = () => 0;
    S.lat = 37.0; S.lon = 126.0;   // 바다 위 — 1NM 안에 비행장 없음
    const begin = () => { localStorage.setItem('ftCur', JSON.stringify({ off: T0 - 3600e3, from: 'TEST' })); localStorage.setItem('ftLog', '[]'); _ft.fastSince = _ft.slowSince = 0; };
    const run = (sec, fresh) => { for (let s = 0; s <= sec; s++) { if (fresh) lastGpsMs = Date.now(); ftTick(T0 + s * 1000); } return !ftCurrent(); };
    // GPS 가 끊겼다(마지막 위치 20초 전) — 1분이 지나도 착륙이 아니다
    begin(); S.spd = 0; S.alt = 20; _gpsAltOk = true; _gpsAltAt = Date.now();
    lastGpsMs = Date.now() - 20000;
    r.dropout = run(60, false);
    // 떠서 멈춤(호버링, AGL 300ft) — 착륙이 아니다
    begin(); S.alt = 300;
    r.hover = run(60, true);
    // 땅 가까이(30ft) 30초 — 착륙
    begin(); S.alt = 30;
    r.land = run(31, true);
    r.log = ftLog().length;
    // 고도를 모르면 10분은 머물러야 착륙
    begin(); _gpsAltOk = false;
    r.unk60 = run(60, true);
    begin(); r.unk601 = run(601, true);
    _gpsAltOk = true; _gpsAltAt = 0;
    _tcElev = keepElev; ftAutoOn = keepAuto; gpsMode = false; _ft.fastSince = _ft.slowSince = 0;
    if (keepLog == null) localStorage.removeItem('ftLog'); else localStorage.setItem('ftLog', keepLog);
    if (keepCur == null) localStorage.removeItem('ftCur'); else localStorage.setItem('ftCur', keepCur);
    return r;
  });
  t.ok(ld.dropout === false, 'GPS 가 끊긴 동안은 0kt 로 보지 않는다 — 가짜 착륙 없음');
  t.ok(ld.hover === false, '공중에서 멈춘 호버링(AGL 300ft)은 착륙이 아니다');
  t.ok(ld.land === true && ld.log === 1, '땅 가까이(AGL 100ft 아래) 30초 머물면 착륙');
  t.ok(ld.unk60 === false && ld.unk601 === true, '고도를 모르면 10분 머물러야 착륙으로 본다');

  // ── 9. 해돋이 · 해넘이는 그 자리의 날짜로 ─────────────────────────────
  const sun = await page.evaluate(() => {
    const at = Date.parse('2026-06-21T07:00:00+09:00');
    const st = _sunTimes(37.56, 126.97, new Date(at));
    const kst = d => new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
    const keep = [S.lat, S.lon]; S.lat = 37.56; S.lon = 126.97;
    const ss = sunState(at), late = sunState(Date.parse('2026-06-21T23:30:00+09:00')), early = sunState(Date.parse('2026-06-22T01:00:00+09:00'));
    const nm = nightMinutes(Date.parse('2026-06-21T04:00:00+09:00'), Date.parse('2026-06-21T06:00:00+09:00'), 37.56, 126.97, 'sun');
    [S.lat, S.lon] = keep;
    const min = d => (d.getTime() + 9 * 3600e3) % 86400e3 / 60000;
    return { rise: kst(st.rise), set: kst(st.set), riseM: min(st.rise), setM: min(st.set), phase: ss && ss.phase, late: late && late.phase, early: early && early.phase, nm };
  });
  t.ok(sun.rise.startsWith('2026-06-21') && Math.abs(sun.riseM - (5 * 60 + 11)) <= 2, `07:00 KST 서울 해돋이 ${sun.rise} (≈05:11)`);
  t.ok(sun.set.startsWith('2026-06-21') && Math.abs(sun.setM - (19 * 60 + 57)) <= 2, `해넘이 ${sun.set} (≈19:57)`);
  t.ok(sun.phase === 'day' && sun.late === 'night' && sun.early === 'night', `아침 7시는 낮 · 밤 11시 반 · 새벽 1시는 밤 (${sun.phase}/${sun.late}/${sun.early})`);
  t.ok(Math.abs(sun.nm - 71) <= 3, `비행 기록의 야간 시간도 그날로 (04:00~06:00 중 ${sun.nm}분)`);

  // ── 10. AGL 공역 바닥 · 천장 ──────────────────────────────────────────
  const as = await page.evaluate(() => {
    const R = (s, terr) => { const x = aspcAltRange(s, terr); return x ? [x.lo, x.hi].map(v => v === Infinity ? 'UNL' : v === -Infinity ? 'GND' : v).join('~') : null; };
    const r = {
      both500: R('1,000~3,000ft AGL', 500), bothUnk: R('1,000~3,000ft AGL', null),
      gndUnk: R('3 000 ft AGL/GND', null), aglAgl: R('2 000 ft AGL / 500 ft AGL', null),
      note: R('1 000 ft AGL1) ~ FL 600', null), cls: R('SFC~3,000ft AGL · D', 300), mixed: R('1 000 ft AGL ~ 9 500 ft AMSL', null),
    };
    // 자료의 높이 글자 모두 — 지형을 모를 때 바닥은 낮게, 천장은 높게(아는 때와 견줘)
    let n = 0, bad = [];
    const all = [].concat(typeof AIRSPACE_DB !== 'undefined' ? AIRSPACE_DB : [], typeof UA_AREAS !== 'undefined' ? UA_AREAS : []);
    all.forEach(a => {
      if (!a || !a.alt) return;
      let u, k;
      try { u = aspcAltRange(a.alt, null); k = aspcAltRange(a.alt, 800); } catch (e) { bad.push(a.alt + ' 예외'); return; }
      if (!u) return;
      n++;
      if (!(u.lo < u.hi) || !k || u.lo > k.lo || u.hi < k.hi) bad.push(a.alt);
    });
    // 지형을 모를 때 바닥 1,000ft AGL · 1,200ft 로 날면 '안' (종전 '아래로 통과')
    const keepElev = _tcElev; _tcElev = () => null;
    gpsMode = true; lastGpsMs = Date.now(); _gpsAltOk = true; _gpsAltAt = Date.now();
    r.v = aspcVertical({ alt: '1,000~3,000ft AGL' }, 1200);
    _tcElev = keepElev; gpsMode = false; _gpsAltAt = 0;
    return Object.assign(r, { n, bad: [...new Set(bad)] });
  });
  t.eq(as.both500, '1500~3500', "끝에 붙은 AGL 은 두 값 모두에 ('1,000~3,000ft AGL', 지형 500ft)");
  t.eq(as.bothUnk, '1000~5000', '지형을 모르면 바닥은 지형 0 · 천장은 +2,000ft');
  t.ok(as.gndUnk === 'GND~5000' && as.aglAgl === '500~4000' && as.note === '1000~60000' && as.cls === 'GND~3300' && as.mixed === '1000~9500',
    `여러 꼴 (${as.gndUnk} · ${as.aglAgl} · ${as.note} · ${as.cls} · ${as.mixed})`);
  t.ok(as.n > 100 && !as.bad.length, `자료의 높이 글자 ${as.n}개 — 모를 때 바닥 ≤ 알 때 바닥 · 천장 ≥ 알 때 천장 (${as.bad.slice(0, 3).join(' | ')})`);
  t.eq(as.v, 'in', '지형을 모를 때 AGL 바닥 위로 날면 안에 있을 수 있다(경보)');

  // ── 11. 이·착륙 억제 ─────────────────────────────────────────────────
  const tc = await page.evaluate(() => {
    const keepElev = _tcElev, r = {};
    S.running = false; gpsMode = true; lastGpsMs = Date.now(); _gpsAltOk = true; _gpsAltAt = Date.now(); inhibTaws = false;
    S.spd = 60; S.hdg = 140; S.alt = 120;
    _tcElev = () => 15;                                   // 49ft 평지
    S.lat = 37.0; S.lon = 127.5; r.away = tawsCheck();     // 비행장에서 먼 곳 — 여유 71ft 면 경고
    S.lat = 37.5581; S.lon = 126.7911; r.field = tawsCheck(); r.fieldId = tawsStatus.field;   // 김포(표고 59ft) 위 — 이·착륙
    // 활주로 끝 너머로 비행장보다 크게 솟은 땅(100m) — 그대로 경고
    _tcElev = (la, lo) => { const d = distance(37.5581, 126.7911, la, lo); return d > 2 && d < 3 ? 100 : 15; };
    r.hill = tawsCheck();
    // 비행장 표고 +500ft 넘게 날면 억제하지 않는다(평지 49ft · 600ft 에서는 여유 있음)
    _tcElev = () => 15; S.alt = 600; r.high = tawsCheck();
    _tcElev = keepElev; gpsMode = false; _gpsAltAt = 0; tawsCheck();
    return r;
  });
  t.ok(tc.away === true, '비행장에서 먼 곳에서는 여유 100ft 아래면 경고한다');
  t.ok(tc.field === false && tc.fieldId === 'RKSS', `비행장 1.5NM 안 · 표고 +500ft 아래에서는 비행장 높이 언저리 땅으로 울리지 않는다 (${tc.fieldId})`);
  t.ok(tc.hill === true, '비행장보다 크게 솟은 땅이 앞에 있으면 그래도 경고한다');
  t.ok(tc.high === false, '여유가 있으면 조용하다');

  // ── 14. NRST · 비상 — 글자만 고친다 ─────────────────────────────────
  const nr = await page.evaluate(() => {
    const r = {};
    S.lat = 37.40; S.lon = 126.70; gpsMode = false;
    setSolo('cdu'); switchMode('NRST');
    const box = document.getElementById('mainContentArea');
    const row = box.querySelector('.nrst-row'), nav = row.querySelector('.nrst-nav');
    const before = nav.textContent;
    S.lat = 37.41;                                       // 조금 움직였다 — 순서는 같다
    r.mode1 = cduLiveRefresh('NRST');
    r.same = row.isConnected && box.querySelector('.nrst-row') === row;
    r.changed = nav.textContent !== before;
    S.lat = 35.18; S.lon = 128.94;                       // 부산으로 — 목록이 바뀐다
    row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    r.mode2 = cduLiveRefresh('NRST');
    r.kept = row.isConnected;
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    r.mode3 = cduLiveRefresh('NRST');
    r.first = box.querySelector('.nrst-row .nrst-id').textContent;
    // 비상 화면도
    switchMode('EMERG');
    const pos = document.getElementById('em-pos');
    S.lat = 35.19;
    r.em = cduLiveRefresh('EMERG');
    r.emSame = pos.isConnected && /35°11/.test(pos.textContent);
    switchMode('HOME');
    return r;
  });
  t.ok(nr.mode1 === 'text' && nr.same && nr.changed, '목록이 같으면 방위 · 거리 글자만 그 자리에서 고친다(누르던 단추가 그대로)');
  t.ok(nr.mode2 === 'wait' && nr.kept, '손가락이 닿아 있는 동안은 다시 그리지 않는다');
  t.ok(nr.mode3 === 'rebuild' && /RKPK/.test(nr.first), `목록이 바뀌면 다시 그린다 (${nr.first})`);
  t.ok(nr.em === 'text' && nr.emSame, '비상 화면도 글자만 고친다');

  // ── 16. 이·착륙 시각 기록 단추 높이 ────────────────────────────────
  const fb = await page.evaluate(async () => {
    setSolo('cdu'); switchMode('FLIGHTLOG');
    await new Promise(r => setTimeout(r, 100));
    const b = document.querySelector('#mainContentArea [data-act="switchMode"][data-arg*="FTIMES"]');
    const h = b ? b.getBoundingClientRect().height : -1;
    switchMode('HOME');
    return h;
  });
  t.ok(fb > 0 && fb < 60, `'이·착륙 시각 기록' 단추가 늘어나지 않는다 (${Math.round(fb)}px)`);

  // ── 17. 개인 최저 기상 — 되돌리기 ────────────────────────────────────
  const wm = await page.evaluate(async () => {
    const keep = localStorage.getItem('wxMins');
    localStorage.setItem('wxMins', JSON.stringify({ vis: 8000, ceil: 2000, wind: 20, xwind: 10 }));
    setSolo('cdu'); switchMode('MINS');
    wxMinsReset();
    const gone = localStorage.getItem('wxMins') == null;
    const btn = [...document.querySelectorAll('.ui-toast .ui-toast-act')].pop();
    const toast = btn && btn.parentElement.textContent;
    btn && btn.click();
    const back = JSON.parse(localStorage.getItem('wxMins') || 'null');
    if (keep == null) localStorage.removeItem('wxMins'); else localStorage.setItem('wxMins', keep);
    switchMode('HOME');
    return { gone, toast, back: back && back.vis };
  });
  t.ok(wm.gone && /기본값/.test(wm.toast || ''), `기본값으로 되돌리면 되돌리기 알림 (${wm.toast})`);
  t.eq(wm.back, 8000, '되돌리기를 누르면 앞의 값으로');

  // 선회 지형 예측 — GPS 에서 고도가 없으면 옛 고도로 예측하지 않는다
  const ttAlt = await page.evaluate(() => {
    const keep = { gm: gpsMode, ok: _gpsAltOk, at: _gpsAltAt };
    try {
      gpsMode = true; _gpsAltOk = false; _gpsAltAt = 0;
      const none = turnTerrainPredict({ rate: 3, gs: 100, lat: 37.5, lon: 127.0, trk: 0 });
      return { none };
    } finally { gpsMode = keep.gm; _gpsAltOk = keep.ok; _gpsAltAt = keep.at; }
  }).catch(e => ({ err: e.message }));
  t.ok(ttAlt.none === null, `GPS 고도가 없으면 선회 지형 예측을 하지 않는다 (${JSON.stringify(ttAlt)})`);
}
