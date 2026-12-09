// 편의성 · 직관성 20가지(17-ux.js 와 각 화면)
export const name = '편의성 · 직관성 20';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.__toasts = []; const o = uiToast; window.__uiToast0 = o;
    uiToast = (m, ...a) => { window.__toasts.push(String(m)); return o(m, ...a); };
    const R = AIRPORTS_KR.find(a => a.icao === 'RKSS'), T = AIRPORTS_KR.find(a => a.icao === 'RKTU');
    S.wps = [{ ident: 'RKSS', lat: R.lat, lon: R.lon }, { ident: 'SEL', lat: 37.41, lon: 126.93 }, { ident: 'RKTU', lat: T.lat, lon: T.lon }];
    S.awp = 1; S.lat = 37.5; S.lon = 126.85; S.hdg = 120; S.spd = 95; S.alt = 2500; updateWpMarkers(); updateNav();
  });

  // ── 1. GPS 가 없으면 흐리게 ─────────────────────────────────────
  const g = await page.evaluate(async () => {
    navGo('map'); uxGpsDimForce = true; gpsMode = false; uxGpsTick();
    await new Promise(r => setTimeout(r, 50));
    const db = document.getElementById('map-databar');
    const off = { cls: document.body.classList.contains('gps-nofix'), tag: db.getAttribute('data-gps'),
                  op: +getComputedStyle(db.querySelector('.db-v')).opacity, pfd: uxGpsStaleTag() };
    gpsMode = true; lastGpsMs = Date.now(); uxGpsTick();
    const on = { cls: document.body.classList.contains('gps-nofix'), tag: db.getAttribute('data-gps'), pfd: uxGpsStaleTag() };
    lastGpsMs = Date.now() - 20000; const stale = gpsState();
    // PFD 맨 위 값 줄 — 흐린 값 + 이유 글
    gpsMode = false; navGo('pfd'); resizePFD();
    const tx = [], o = ctx.fillText;
    ctx.fillText = function (s) { tx.push({ s: String(s), a: this.globalAlpha }); return o.apply(this, arguments); };
    try { drawPFD(); } finally { ctx.fillText = o; }
    uxGpsDimForce = false; gpsMode = false; lastGpsMs = 0; uxGpsTick();
    return { off, on, stale, pfdTag: tx.some(x => /GPS 꺼짐/.test(x.s)), dimVal: tx.some(x => x.s === '95' && x.a < 0.5) };
  });
  t.ok(g.off.cls && /GPS 꺼짐/.test(g.off.tag) && g.off.op < 0.5, `GPS 가 꺼져 있으면 위 값 줄이 흐리고 이유를 적는다 (${g.off.tag} · ${g.off.op})`);
  t.ok(!g.on.cls && !g.on.tag && !g.on.pfd, 'GPS 가 들어오면 흐림이 풀린다');
  t.eq(g.stale, 'stale', '8초 넘게 끊기면 두절로 본다');
  t.ok(g.pfdTag && g.dimVal, 'PFD 맨 위 값도 흐리고 이유 글이 뜬다');

  // ── 2. 위 탭 — ⟳ 는 물어본 뒤에 · 스위치는 따로 보인다 ─────────────
  const tb = await page.evaluate(async () => {
    const r = document.getElementById('phone-reload-btn');
    let asked = '', reloaded = false;
    const kc = uiConfirm, kr = hardReload;
    uiConfirm = async m => { asked = m; return false; };
    window.hardReload = () => { reloaded = true; };
    try { await hardReloadAsk(); } finally { uiConfirm = kc; window.hardReload = kr; }
    const a = document.getElementById('phone-ahrs-btn');
    return { act: r.dataset.act, asked, reloaded, line: getComputedStyle(a).boxShadow };
  });
  t.ok(tb.act === 'hardReloadAsk' && /새로 시작/.test(tb.asked) && !tb.reloaded, '⟳ 는 묻고, 취소하면 그대로');
  t.ok(/inset/.test(tb.line), '화면 탭과 AHRS·GPS 스위치 사이에 칸막이');

  // ── 3. 좌표 줄 — 무엇의 좌표인지 · 누르면 내 위치로 ─────────────────
  const cc = await page.evaluate(async () => {
    navGo('map'); if (followMode) toggleFollow();
    leafMap.setView([S.lat + 0.2, S.lon], 11, { animate: false }); updateCenterCoord();
    const el = document.getElementById('center-coord');
    const panned = el.textContent;
    el.click(); await new Promise(r => setTimeout(r, 400));
    const c = leafMap.getCenter(); updateCenterCoord();
    return { panned, back: Math.abs(c.lat - S.lat) < 0.01, mine: el.textContent };
  });
  t.ok(/지도 중심/.test(cc.panned) && /° /.test(cc.panned), `옮긴 지도는 '지도 중심' + 방위·거리 (${cc.panned.slice(0, 30)})`);
  t.ok(cc.back && /내 위치/.test(cc.mine), '좌표 줄을 누르면 내 위치로 돌아오고 이름표도 바뀐다');

  // ── 4. 비행 단계 — 한글 · 누르면 설명 ─────────────────────────────
  const ph = await page.evaluate(() => {
    databarRender(true);
    const p = document.querySelector('#map-databar .db-ph');
    window.__toasts = []; dbPhaseInfo();
    return { ko: p.querySelector('small').textContent, toast: window.__toasts.pop() || '' };
  });
  t.ok(/지상|순항|접근/.test(ph.ko) && /넘으면|들어오면|줄면/.test(ph.toast), `단계 약어 밑에 한글 · 누르면 다음 단계 조건 (${ph.toast.slice(0, 40)})`);

  // ── 5 · 6. 지도 버튼 줄 ─────────────────────────────────────────
  const rl = await page.evaluate(() => {
    const vis = [...document.querySelectorAll('#map-lsk button')].filter(b => b.getBoundingClientRect().width);
    const more = document.getElementById('map-more');
    _trkRec = true; document.dispatchEvent(new Event('x'));
    return { n: vis.length, ids: vis.map(b => b.id), follow: document.getElementById('follow-btn').textContent,
             inMore: !document.getElementById('rec-btn') && ['pp-btn', 'flight-start-btn'].every(id => more.contains(document.getElementById(id))) };
  });
  // 1초마다 도는 일이 칠한다 — 정해진 시간만 쉬면 전체 검사처럼 바쁠 때 한 번 늦어 놓친다
  const dot = await page.waitForFunction(() => document.getElementById('more-btn').classList.contains('rec-on'), null, { timeout: 3000 })
    .then(() => true, () => false);
  await page.evaluate(() => { _trkRec = false; });
  // 2D/3D 단추(31-view3d)가 더해져 8개 — 지도 화면(mapui) 검사와 같은 상한
  t.ok(rl.n <= 8 && rl.inMore, `지도 버튼 줄 ${rl.n}개 — REC · 지점 추가 · 비행 시작은 ⋯ 안 (${rl.ids.join(',')})`);
  t.ok(/따라가기/.test(rl.follow), `'1인칭' 이 아니라 '따라가기' (${rl.follow.trim()})`);
  t.eq(dot, true, '기록 중이면 ⋯ 단추에 빨간 점');

  // ── 7 · 8. 숨은 손짓 안내 ──────────────────────────────────────
  const tips = await page.evaluate(() => TIPS.map(x => x.key));
  t.ok(['maplp', 'dbcell', 'flight'].every(k => tips.includes(k)), '지도 길게 누르기 · 정보 칸 길게 누르기 · 비행 시작 말풍선');

  // ── 9 · 10 · 11. PFD ────────────────────────────────────────────
  const pf = await page.evaluate(async () => {
    navGo('pfd');
    const b = document.getElementById('rnp-btn');
    const seq = [];
    for (let k = 0; k < 4; k++) { b.click(); seq.push(rnp + ':' + b.querySelector('b').textContent); }
    setRnp(2); window.__toasts = []; rnpCycle();          // 2 → 1
    const rnpToast = window.__toasts.join(' ');
    setRnp(1);
    // CRS — FMS · OBS 꺼짐이면 흐리고, 누르면 이유
    setNavSrc('FMS'); if (obsOn) toggleObs(); updateCrsButtons();
    const up = document.getElementById('crs-up'), c0 = S.crs;
    window.__toasts = [];
    up.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); up.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    const hint = window.__toasts.join(' ');
    // OAT — 자료 없으면 그리지 않는다
    window._oatKma = null; window._oatSurfaceAt = 0;
    const tx = [], o = ctx.fillText;
    ctx.fillText = function (s) { tx.push(String(s)); return o.apply(this, arguments); };
    try { resizePFD(); drawPFD(); } finally { ctx.fillText = o; }
    return { n: document.querySelectorAll('.rnp-btn').length, seq: seq.join(' '), dis: up.classList.contains('dis') && !up.disabled,
             same: S.crs === c0, hint, oat: tx.includes('OAT'), crs: tx.includes('CRS'), rnpToast, rnpTitle: b.title };
  });
  t.ok(pf.n === 1 && pf.seq === '0.3:0.3 4:4 2:2 1:1', `RNP 는 한 버튼 — 누를 때마다 바뀐다 (${pf.seq})`);
  t.ok(/두 눈금\(끝까지\) 1 NM/.test(pf.rnpToast) && /한 눈금 0\.5 NM/.test(pf.rnpToast) && /두 눈금/.test(pf.rnpTitle),
    `RNP 1 = CDI 두 눈금(끝까지) 1NM · 한 눈금 0.5NM (${pf.rnpToast})`);
  t.ok(pf.dis && pf.same && /OBS/.test(pf.hint), `못 쓰는 CRS ◄► 를 누르면 이유를 알려 준다 (${pf.hint.slice(0, 30)})`);
  t.ok(!pf.oat && pf.crs, '기온 자료가 없으면 OAT 줄을 적지 않는다(CRS 는 그대로)');

  // ── 12 · 13 · 14 · 15. PLAN ────────────────────────────────────
  const pl = await page.evaluate(async () => {
    navGo('plan'); fpGo('LIST');
    _fpWx.RKSS = { err: true, t: Date.now() }; _fpWx.RKTU = { err: true, t: Date.now() };
    fpRender(); await new Promise(r => setTimeout(r, 50));
    const foot = document.getElementById('fp-footer') ? document.getElementById('fp-footer').innerText : document.getElementById('fp-wrap').innerText;
    const errRows = document.querySelectorAll('.fp-wx-err').length;
    const errTxt = (document.querySelector('.fp-wx-err') || {}).innerText || '';
    const del = document.querySelectorAll('.fp-wp-row .fp-wp-del').length;
    // 목록 끝에서 찾아 넣기
    const q = document.getElementById('fp-quick-q');
    q.value = 'RKPC'; q.dispatchEvent(new Event('input'));
    const rows = document.querySelectorAll('#fp-quick-list .id-row').length;
    const n0 = S.wps.length;
    document.querySelector('#fp-quick-list .id-row').click();
    await new Promise(r => setTimeout(r, 50));
    const added = S.wps.length === n0 + 1 && S.wps[S.wps.length - 1].ident === 'RKPC';
    S.wps.pop(); fpRender();
    delete _fpWx.RKSS; delete _fpWx.RKTU;
    return { foot, errRows, errTxt, del, rows, added, start: !!document.querySelector('.flight-start-btn') };
  });
  t.ok(/지점 추가/.test(pl.foot) && /보관함/.test(pl.foot) && /비우기/.test(pl.foot) && !/Add WPT|Plans|Clr\b/.test(pl.foot), 'PLAN 아래 단추는 한국어');
  t.eq(pl.del, 0, '줄마다 붙은 ✕ 는 없다 — 지우기는 지점 카드 안');
  t.ok(pl.errRows === 1 && /RKSS · RKTU/.test(pl.errTxt) && /다시/.test(pl.errTxt), `기상 실패는 한 줄로 · 다시 받기 (${pl.errTxt})`);
  t.ok(pl.rows >= 1 && pl.added, '목록 끝 찾기 칸에서 바로 넣는다');
  t.ok(pl.start, 'PLAN 에 비행 시작 단추');

  // ── 16. 비행 시작 / 종료 ────────────────────────────────────────
  const fl = await page.evaluate(async () => {
    const k = { gps: window.startGPS, conf: uiConfirm };
    let gpsCalled = 0; window.startGPS = () => { gpsCalled++; };
    uiConfirm = async () => true;
    if (_trkRec) toggleTrackRec();
    if (followMode) toggleFollow();
    try {
      await flightStart();
      const on = { flying: uxFlightOn, rec: _trkRec, follow: followMode, gps: gpsCalled, solo: _soloCurrent,
                   label: document.getElementById('flight-start-btn').textContent };
      await flightEnd();
      const off = { flying: uxFlightOn, rec: _trkRec, follow: followMode, label: document.getElementById('flight-start-btn').textContent };
      // 브리핑에 걸리는 것이 있으면 먼저 묻는다
      let asked = ''; uiConfirm = async m => { asked = m; return false; };
      const kb = window.briefData; window.briefData = () => ({ fuelLow: true, wx: [] });
      const kOpen = window.briefOpen; let opened = false; window.briefOpen = () => { opened = true; };
      const r = await flightStart();
      window.briefData = kb; window.briefOpen = kOpen;
      return { on, off, asked, opened, r };
    } finally { window.startGPS = k.gps; uiConfirm = k.conf; localStorage.removeItem('uxFlightOn'); uxFlightOn = false; }
  });
  t.ok(fl.on.flying && fl.on.rec && fl.on.follow && fl.on.gps === 1 && fl.on.solo === 'map' && /비행 종료/.test(fl.on.label),
    '비행 시작 — GPS · 기록 · 따라가기 · 지도를 한 번에');
  t.ok(!fl.off.flying && !fl.off.rec && !fl.off.follow && /비행 시작/.test(fl.off.label), '비행 종료 — 기록을 멈추고 따라가기를 푼다');
  t.ok(/연료/.test(fl.asked) && fl.opened && fl.r === false, '브리핑에 걸리는 것이 있으면 먼저 알리고, 원하면 브리핑을 연다');

  // ── 17. 일몰 뒤 야간 모드 묻기 ──────────────────────────────────
  const nt = await page.evaluate(async () => {
    const st = sunState(Date.now());
    if (!st) return { skip: true };
    const k = uiConfirm; let asked = 0; uiConfirm = async () => { asked++; return true; };
    const wd = Object.getOwnPropertyDescriptor(Navigator.prototype, 'webdriver');
    Object.defineProperty(navigator, 'webdriver', { configurable: true, get: () => false });
    const was = nightMode; if (nightMode) toggleNightMode();
    localStorage.removeItem('uxNightAsked');
    try {
      await uxNightTick(st.set - 3600e3);     // 일몰 전 — 묻지 않는다
      const before = asked;
      await uxNightTick(st.set + 600e3);      // 일몰 뒤 — 묻고 바꾼다
      const on = nightMode;
      if (nightMode) toggleNightMode();
      await uxNightTick(st.set + 1200e3);     // 같은 날 다시는 묻지 않는다
      return { before, asked, on };
    } finally { uiConfirm = k; delete navigator.webdriver; if (wd) Object.defineProperty(Navigator.prototype, 'webdriver', wd); if (was !== nightMode) toggleNightMode(); localStorage.removeItem('uxNightAsked'); }
  });
  if (!nt.skip) t.ok(nt.before === 0 && nt.asked === 1 && nt.on, '일몰 뒤 낮 화면이면 하루 한 번 야간 모드를 묻는다');

  // ── 18. 가까운 관제 주파수 ─────────────────────────────────────
  const rd = await page.evaluate(async () => {
    S.lat = 37.56; S.lon = 126.80;
    navGo('cdu'); switchMode('NAVRADIO'); await new Promise(r => setTimeout(r, 50));
    const box = document.querySelector('.rd-atc');
    const chips = [...document.querySelectorAll('.rd-atc-f i')].map(i => i.textContent);
    comMemo = [];
    document.querySelector('.rd-atc-f i').click();
    return { icao: box && box.querySelector('b').textContent, chips, memo: comMemo[0], uhf: chips.some(c => /\b(2\d\d|3\d\d)\./.test(c)) };
  });
  t.ok(rd.icao === 'RKSS' && rd.chips.some(c => /TWR 118/.test(c)), `NAV 무선 화면에 가까운 관제(김포 TWR …) (${rd.chips.slice(0, 3).join(' · ')})`);
  t.eq(rd.uhf, false, 'UHF 주파수는 넣지 않는다');
  t.ok(rd.memo && /^118\./.test(rd.memo.f) && /TWR/.test(rd.memo.l), '누르면 주파수 메모에 이름과 함께');

  // ── 19. Setting — 찾기 · 자주 쓰는 것 · 단위 단추 ───────────────────
  const st = await page.evaluate(async () => {
    switchMode('SETTINGS'); await new Promise(r => setTimeout(r, 30));
    const q = document.getElementById('set-q');
    q.value = '백업'; q.dispatchEvent(new Event('input'));
    const vis = [...document.querySelectorAll('.set-gb > div')].filter(r => r.offsetParent && r.style.display !== 'none').map(r => r.textContent);
    q.value = ''; q.dispatchEvent(new Event('input'));
    const quick = [...document.querySelectorAll('.set-qk')].map(c => c.textContent.trim());
    // 단위 단추 — 예전에는 깨진 글자가 들어갔다
    document.querySelector('[data-act="setUnitSet"][data-arg*="\\"m\\""]').click();
    await new Promise(r => setTimeout(r, 30));
    const alt = unitAlt;
    document.querySelector('[data-act="setUnitSet"][data-arg*="\\"ft\\""]').click();
    return { vis, quick, alt, back: unitAlt, stored: localStorage.getItem('unitAlt') };
  });
  t.ok(st.vis.length >= 1 && st.vis.every(x => /백업/.test(x)), `설정 찾기 — 맞는 줄만 (${st.vis.length}줄)`);
  t.ok(['야간', '음성', '진동'].every(k => st.quick.some(q => q.includes(k))), `자주 쓰는 것 단추 (${st.quick.join(' · ')})`);
  t.ok(st.alt === 'm' && st.back === 'ft' && st.stored === 'ft', '단위 단추가 제 값(ft/m)을 넣는다');

  // ── 20. 누름 진동 ──────────────────────────────────────────────
  const hp = await page.evaluate(() => {
    const k = navigator.vibrate; let n = 0; navigator.vibrate = () => { n++; return true; };
    const c0 = uxHapticCount;
    document.getElementById('rnp-btn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const on = uxHapticCount - c0;
    uxHaptic = false;
    document.getElementById('rnp-btn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const off = uxHapticCount - c0 - on;
    uxHaptic = true; navigator.vibrate = k;
    return { on, off, n };
  });
  t.ok(hp.on === 1 && hp.off === 0, '단추를 누르면 짧게 떤다 · 설정에서 끈다');

  // ── 21. 터치음 ─────────────────────────────────────────────────
  const ts = await page.evaluate(async () => {
    const r = { def: uxTapSnd, freqs: [], peaks: [] };
    // 소리 장치를 흉내 — 낸 음 높이를 적는다
    const K = window.AudioContext;
    window.AudioContext = function () {
      const node = () => ({ connect() {}, gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime: v => r.peaks.push(v) } });
      return { state: 'running', currentTime: 0, sampleRate: 48000, destination: {},
        createOscillator: () => Object.assign(node(), { type: '', frequency: { setValueAtTime: v => r.freqs.push(v) }, start() {}, stop() {} }),
        createGain: node, createBuffer: (ch, n) => ({ getChannelData: () => new Float32Array(n) }),
        createBufferSource: () => Object.assign(node(), { start() {} }) };
    };
    _tapCtx = null; _tapNoise = null;
    const btn = document.getElementById('rnp-btn'), press = el => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const c0 = uxTapCount;
    press(btn); r.offN = uxTapCount - c0;                                  // 꺼져 있으면 소리 없음
    switchMode('SETTINGS');
    const row = () => document.querySelector('[data-act="_setToggle"][data-arg=\'["tapsnd"]\']');
    r.row = !!row();
    row().click();                                                         // 켜면 한 번 들려준다
    r.on = uxTapSnd; r.stored = localStorage.getItem('uxTapSnd'); r.sample = uxTapCount - c0;
    const c1 = uxTapCount;
    press(btn); r.btnN = uxTapCount - c1;                                  // 단추
    const c2 = uxTapCount;
    press(document.querySelector('#map-wrap .leaflet-container') || document.body); r.mapN = uxTapCount - c2;   // 지도 끌기
    switchMode('SETTINGS'); row().click(); r.off2 = uxTapSnd === false && localStorage.getItem('uxTapSnd') === '0';
    const c3 = uxTapCount; press(btn); r.afterOff = uxTapCount - c3;
    window.AudioContext = K; _tapCtx = null; _tapNoise = null; switchMode('HOME');
    r.hz = TAP_HZ; r.vol = TAP_VOL; r.mix = TAP_VOL * (1 + TAP_NOISE);
    return r;
  });
  t.ok(ts.def === false && ts.offN === 0, '터치음은 처음에 꺼져 있다');
  t.ok(ts.row && ts.on && ts.stored === '1' && ts.sample === 1, '설정 → 앱에서 켜고, 켜면 한 번 들려준다');
  t.ok(ts.btnN === 1 && ts.mapN === 0, `단추를 누르면 소리 · 지도 끌기에는 소리 없음 (${ts.btnN} · ${ts.mapN})`);
  t.ok(ts.off2 && ts.afterOff === 0, '끄면 소리가 나지 않는다');
  t.ok(ts.hz === 1250 && ts.freqs.length >= 2 && ts.freqs.every(f => f === ts.hz), `소리 높이는 1.25kHz (${ts.hz}Hz)`);
  t.ok(ts.vol >= 0.7 && Math.max(...ts.peaks) === ts.vol && ts.mix <= 1, `소리는 크게, 그래도 찢어지지 않게 (맑은 음 ${ts.vol} · 합 ${ts.mix.toFixed(2)} ≤ 1)`);

  await page.evaluate(() => { uiToast = window.__uiToast0; S.wps = []; S.awp = -1; updateWpMarkers(); navGo('map'); });
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.slice(0, 2).join(' / ')}`);
}
