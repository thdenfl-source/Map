// 진단 기록 · 음성 알림 · 배터리 절약
export const name = '진단·음성·절전';

export async function run(page, t) {
  // ── ① 배터리 — 지도만 볼 때는 PFD 를 그리지 않고 루프가 느려진다 ─────
  const count = async (solo, move) => page.evaluate(async ([solo, move]) => {
    setSolo(solo);
    await new Promise(r => setTimeout(r, 600));
    // 매 프레임 루프(frameStep)가 부른 그리기만 센다 — 창 바꿈·크기 바뀜 때의 한 번 그리기는 루프와 상관없다
    let draws = 0, steps = 0, inStep = false;
    const d0 = drawPFD, s0 = frameStep, h0 = S.hdg;
    drawPFD = function () { if (inStep) draws++; return d0.apply(this, arguments); };
    frameStep = function () { steps++; if (move) S.hdg = (S.hdg + 1) % 360; inStep = true; try { return s0.apply(this, arguments); } finally { inStep = false; } };
    await new Promise(r => setTimeout(r, 1000));
    drawPFD = d0; frameStep = s0; S.hdg = h0;
    return { draws, steps, slow: _frameSlow };
  }, [solo, move]);
  const onMap = await count('map');
  const onPfd = await count('pfd');
  const onPfdMove = await count('pfd', true);
  await page.evaluate(() => { ahrsOn = true; });
  const onAhrs = await count('pfd');
  await page.evaluate(() => { ahrsOn = false; batMode = 'on'; });
  const onSaver = await count('pfd');
  await page.evaluate(() => { batMode = 'auto'; });
  t.eq(onMap.draws, 0, `지도만 볼 때 PFD 는 그리지 않는다 (${onMap.draws}회)`);
  t.ok(onMap.slow && onMap.steps <= 2, `지도만 볼 때 루프는 초당 1번 (${onMap.steps}회)`);
  t.ok(!onPfd.slow && onPfd.draws >= 1 && onPfd.draws <= 2 && onPfd.steps <= 6, `센서 없이 PFD — 초당 4번 깨어 보고 · 값이 그대로면 1초에 한 번만 그린다 (그리기 ${onPfd.draws} · 깸 ${onPfd.steps})`);
  t.ok(onPfdMove.draws >= 3 && onPfdMove.draws <= 5, `값이 바뀌면 깰 때마다 그린다 (그리기 ${onPfdMove.draws} · 깸 ${onPfdMove.steps})`);
  t.ok(onAhrs.draws >= 7 && onAhrs.steps <= 12, `자세(AHRS)가 들어오면 초당 10번 (그리기 ${onAhrs.draws} · 깸 ${onAhrs.steps})`);
  t.ok(onSaver.draws >= 1 && onSaver.draws <= 3, `절전 모드면 초당 2번 (${onSaver.draws})`);
  // 루프가 하나뿐인가 — 감시자(watchdog)가 다시 걸어도 둘이 되지 않는다
  const dup = await page.evaluate(async () => {
    setSolo('map');
    await new Promise(r => setTimeout(r, 400));
    _frameLastTick = performance.now() - 5000;      // 멈춘 것처럼
    await new Promise(r => setTimeout(r, 2300));  // 감시자가 다시 건다
    let steps = 0; const s0 = frameStep;
    frameStep = function () { steps++; return s0.apply(this, arguments); };
    await new Promise(r => setTimeout(r, 1000));
    frameStep = s0;
    return steps;
  });
  t.ok(dup <= 2, `감시자가 다시 걸어도 루프는 하나다 (1초에 ${dup}회)`);
  // 화면 뒤에 있으면 시계 같은 표시는 쉰다
  const hid = await page.evaluate(async () => {
    const el = document.getElementById('sw-display');
    _swMode = 'clock'; el.textContent = 'X';
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden', configurable: true });
    await new Promise(r => setTimeout(r, 1300));
    const hiddenTxt = el.textContent;
    delete document.visibilityState;
    await new Promise(r => setTimeout(r, 1300));
    return { hiddenTxt, back: el.textContent, flag: appHidden() };
  });
  t.eq(hid.hiddenTxt, 'X', '앱이 화면 뒤에 있으면 시계를 다시 그리지 않는다');
  t.ok(/^\d\d:\d\d:\d\d$/.test(hid.back) && hid.flag === false, `돌아오면 다시 그린다 (${hid.back})`);

  // ── ② 진단 기록 ─────────────────────────────────────────────────
  await page.evaluate(async () => {
    _SWALLOW_LOG.length = 0;
    setTimeout(() => { throw new Error('diag-test-uncaught'); }, 0);
    Promise.reject(new Error('diag-test-promise'));
    _swallow(new Error('diag-test-swallow'));
    await new Promise(r => setTimeout(r, 200));
  });
  const log = await page.evaluate(() => _swallowed().map(r => `${r.kind || 's'}:${r.msg}`));
  t.ok(log.some(s => s === 'uncaught:diag-test-uncaught'), '아무도 잡지 않은 오류도 남긴다');
  t.ok(log.some(s => s === 'promise:diag-test-promise'), '처리 안 된 비동기 오류도 남긴다');
  t.ok(log.some(s => s === 's:diag-test-swallow'), '조용히 삼킨 오류도 그대로 남긴다');

  await page.evaluate(() => { setSolo('cdu'); switchMode('SETTINGS'); });
  const setRow = await page.evaluate(() => document.getElementById('mainContentArea').innerText);
  t.ok(/진단 기록/.test(setRow), 'Setting 에 진단 기록 줄이 있다');
  await page.click('#mainContentArea [data-act="switchMode"][data-arg*="DIAG"]');
  await page.waitForFunction(() => /저장 공간/.test(document.getElementById('diag-body')?.innerText || ''), null, { timeout: 5000 });
  const diag = await page.evaluate(() => ({
    body: document.getElementById('diag-body').innerText, title: document.getElementById('modeTitle').innerText }));
  t.eq(diag.title, '진단 기록', '진단 화면이 열린다');
  // 진단은 한 곳 — 진단 기록 화면에서 성능 진단 · 기기 점검을 연다. Setting 에는 진단 줄 하나 · 도움말 줄 하나
  const hub = await page.evaluate(() => {
    const a = document.getElementById('mainContentArea');
    const r = { perf: !!a.querySelector('[data-act="perfOpen"]'), dev: !!a.querySelector('[data-act="devCheckOpen"]') };
    switchMode('SETTINGS');
    const st = document.getElementById('mainContentArea');
    r.setPerf = st.querySelectorAll('[data-act="perfOpen"]').length; r.setDev = st.querySelectorAll('[data-act="devCheckOpen"]').length;
    r.diagRows = st.querySelectorAll('[data-act="switchMode"][data-arg*="DIAG"]').length;
    const help = st.querySelector('[data-act="showHelpOverlay"]');
    r.helpChips = help ? [...help.querySelectorAll('[data-act]')].map(x => x.dataset.act).join(',') : '';
    r.helpRows = st.querySelectorAll('[data-act="tourStart"], [data-act="tipsReset"]').length;
    switchMode('DIAG');
    return r;
  });
  t.ok(hub.perf && hub.dev && hub.setPerf === 0 && hub.setDev === 0 && hub.diagRows === 1,
    `진단 창 하나 — 진단 기록 화면에서 성능 진단 · 기기 점검 (${JSON.stringify(hub)})`);
  t.ok(hub.helpChips === 'tourStart,tipsReset' && hub.helpRows === 2, `도움말 한 줄 — 사용 안내 · 둘러보기 · 말풍선 (${hub.helpChips})`);
  t.ok(/localStorage/.test(diag.body) && /GPS/.test(diag.body), '저장 공간·GPS 상태를 보여 준다');
  t.ok(/diag-test-uncaught/.test(diag.body) && /잡히지 않음/.test(diag.body), '오류 목록에 시각·종류와 함께 나온다');
  const txt = await page.evaluate(async () => { S.lat = 37.123456; S.lon = 127.654321; return diagText(await diagCollect()); });
  t.ok(/\[진단 기록\]/.test(txt) && /■ 오류 \d+건/.test(txt), '복사할 글에 같은 내용이 담긴다');
  t.ok(!/37\.12|127\.65/.test(txt), '복사할 글에는 위치(좌표)를 넣지 않는다');
  const nBefore = await page.evaluate(() => _swallowed().length);
  await page.click('#mainContentArea [data-act="diagClear"]');
  await page.waitForTimeout(300);
  const cleared = await page.evaluate(() => ({ n: _swallowed().length, body: document.getElementById('diag-body')?.innerText || '',
    undo: !!document.querySelector('.ui-toast .ui-toast-act'), dlg: !!document.querySelector('.ui-dlg-back') }));
  t.ok(cleared.n === 0 && /기록된 오류가 없습니다/.test(cleared.body), '오류 지우기 → 목록이 빈다');
  t.ok(cleared.undo && !cleared.dlg, '확인 창 대신 되돌리기 알림을 띄운다');
  await page.click('.ui-toast .ui-toast-act');
  await page.waitForTimeout(200);
  t.eq(await page.evaluate(() => _swallowed().length), nBefore, '되돌리기를 누르면 기록이 돌아온다');

  // ── ③ 음성 알림 ─────────────────────────────────────────────────
  await page.evaluate(() => {
    window.__said = []; window.__cancel = 0;
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      speak(u) { window.__said.push({ text: u.text, lang: u.lang }); }, cancel() { window.__cancel++; }, getVoices() { return []; } } });
    for (const k in _voiceLast) delete _voiceLast[k];
    if (!voiceEnabled()) voiceToggle();
    window.__said = [];
  });
  const said = () => page.evaluate(() => window.__said.map(s => s.text));
  await page.evaluate(() => { voiceAlert('terrain'); voiceAlert('terrain'); });
  let s1 = await said();
  t.eq(s1.filter(x => /지형 주의/.test(x)).length, 1, `지형 경보를 말하되 곧바로 되풀이하지 않는다 (${s1.join(' / ')})`);
  t.ok(await page.evaluate(() => window.__cancel >= 1 && window.__said[0].lang === 'ko-KR'), '지형 경보는 하던 말을 끊고 한국어로 먼저 말한다');

  // 공역 진입 — 실제 경보 검사(_aspcAlertCheck)에서 불린다
  const asp = await page.evaluate(() => {
    window.__said = [];
    const a = AIRSPACE_DB.find(x => x.circle && x.grp !== 'FIR' && x.grp !== 'KADIZ');
    const keep = { on: aspcOn[a.id], gps: gpsMode, lat: S.lat, lon: S.lon, inh: inhibAspc };
    aspcOn[a.id] = true; gpsMode = true; inhibAspc = false;
    S.lat = a.circle.c[0]; S.lon = a.circle.c[1]; _aspcAlertState = {};
    _aspcAlertCheck();
    const r = { said: window.__said.map(s => s.text), name: a.name };
    aspcOn[a.id] = keep.on; gpsMode = keep.gps; S.lat = keep.lat; S.lon = keep.lon; inhibAspc = keep.inh;
    _aspcAlertCheck();
    return r;
  });
  t.ok(asp.said.some(x => x.startsWith('공역 진입') && x.includes(asp.name)), `공역에 들어서면 이름과 함께 말한다 (${asp.said.join(' / ')})`);

  // 웨이포인트 — 1NM 앞 · 다음 지점으로 넘어갈 때
  const wp = await page.evaluate(() => {
    window.__said = [];
    gpsMode = true;
    S.wps = [{ ident: 'SEL', lat: 37.5, lon: 127.0 }, { ident: 'OSN', lat: 37.0, lon: 127.0 }];
    S.awp = 0; S.lat = 37.5 + 0.8 / 60; S.lon = 127.0;   // 0.8NM 북쪽
    _voiceWpTick(); _voiceWpTick();
    selectWP(1);
    const r = window.__said.map(s => s.text);
    gpsMode = false; S.wps = []; S.awp = -1; updateWpMarkers();
    return r;
  });
  t.ok(wp.some(x => /^S E L, 1\.0 마일 전$/.test(x)), `활성 지점 1NM 앞에서 알린다 (${wp.join(' / ')})`);
  t.eq(wp.filter(x => /마일 전/.test(x)).length, 1, '1NM 알림은 한 번만');
  t.ok(wp.some(x => /^다음, O S N\. 방위 \d \d \d$/.test(x)), '다음 지점으로 넘어가면 이름과 방위를 말한다');

  // VNAV 강하 시작 — 경보 띠가 바뀌는 순간
  const vn = await page.evaluate(() => { window.__said = []; voiceAlert('vnav-begin', { vs: -512 }); return window.__said.map(s => s.text); });
  t.ok(vn.some(x => x === '강하 시작. 분당 500 피트'), `강하 시작과 강하율을 말한다 (${vn.join(' / ')})`);

  // 끄기 — 설정에 남고, 말하지 않는다
  await page.evaluate(() => { setSolo('cdu'); switchMode('SETTINGS'); });
  await page.click('#mainContentArea [data-act="_setToggle"][data-arg*="voice"]');
  const off = await page.evaluate(() => {
    window.__said = []; for (const k in _voiceLast) delete _voiceLast[k];
    voiceAlert('terrain');
    return { on: voiceEnabled(), ls: localStorage.getItem('voiceOn'), said: window.__said.length,
             row: document.getElementById('mainContentArea').innerText };
  });
  t.ok(!off.on && off.ls === '0' && off.said === 0, '설정에서 끄면 말하지 않고, 기기에 남는다');
  t.ok(/음성 알림/.test(off.row) && /꺼짐/.test(off.row), 'Setting 줄에 꺼짐이 보인다');
  await page.evaluate(() => { if (!voiceEnabled()) voiceToggle(); delete window.speechSynthesis; });
  t.eq(await page.evaluate(() => voiceIdent('SEL') + '|' + voiceIdent('서울') + '|' + voiceBearing(5)), 'S E L|서울|0 0 5', '식별부호는 한 글자씩, 방위는 세 자리로 읽는다');
}
