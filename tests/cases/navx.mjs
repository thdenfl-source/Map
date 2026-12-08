// 항법 보조 묶음 — 선회 항로선 · 선회 예고 · 예측선 · 장애물/송전선 · 헬기장 · MSA 격자 ·
// 개인 최저 기상 · 위치 오차 원 · 목적지 접근 카드 · 회항 · 방위거리 지점 · 측정 자 ·
// 공역 주파수 · 이착륙 기록 · 브리핑 · 자료 기준일 · 수직 단면
export const name = '항법 보조(선회·장애물·운용)';

// 바깥 서버는 부르지 않는다 — 표고 타일(일정한 높이)과 Overpass 응답을 꾸며 준다
const MOCK = `(() => {
  const v = 100 + 32768; const R = Math.floor(v / 256), G = Math.floor(v - R * 256);
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d'); x.fillStyle = 'rgb(' + R + ',' + G + ',0)'; x.fillRect(0, 0, 256, 256);
  const blobP = new Promise(res => c.toBlob(res, 'image/png'));
  window.__ov = [];
  window.fetch = (u, o) => {
    if (String(u).includes('terrarium')) return blobP.then(b => ({ ok: true, blob: async () => b }));
    if (String(u).includes('interpreter')) {
      const q = decodeURIComponent(o.body.slice(5)); window.__ov.push(q);
      if (q.includes('helipad')) return Promise.resolve({ ok: true, json: async () => ({ elements: [
        { type: 'node', id: 1, lat: 37.52, lon: 127.01, tags: { aeroway: 'helipad', name: '테스트병원 헬리패드' } },
        { type: 'way', id: 2, center: { lat: 37.40, lon: 127.10 }, tags: { aeroway: 'heliport', name: '성남 헬기장' } } ] }) });
      return Promise.resolve({ ok: true, json: async () => ({ elements: [
        { type: 'way', id: 10, tags: { power: 'line', voltage: '345000' }, geometry: [{ lat: 37.53, lon: 126.95 }, { lat: 37.53, lon: 127.05 }] },
        { type: 'node', id: 11, lat: 37.56, lon: 127.0, tags: { man_made: 'mast', height: '120' } },
        { type: 'node', id: 12, lat: 37.565, lon: 127.0, tags: { man_made: 'tower' } } ] }) });
    }
    return Promise.reject(new Error('blocked'));
  };
})()`;

export async function run(page, t) {
  await page.evaluate(m => eval(m), MOCK);

  // ── 선회 반경 ──────────────────────────────────────────────────
  const tr = await page.evaluate(() => ({ r100: turnRadiusNm(100), b100: turnBankDeg(100), r200: turnRadiusNm(200), b200: turnBankDeg(200) }));
  t.ok(Math.abs(tr.r100 - 0.53) < 0.01 && Math.abs(tr.b100 - 15.4) < 0.3, `100kt 표준율 선회 반경 0.53NM · 경사 15° (${tr.r100.toFixed(2)} · ${tr.b100.toFixed(1)}°)`);
  t.ok(tr.b200 === 25 && tr.r200 > 1.2, `빠르면 경사 25° 에서 멈추고 반경이 커진다 (200kt ${tr.r200.toFixed(2)}NM)`);

  // ── 지도 항로선 — 90° 꺾이는 곳을 호로 ─────────────────────────
  const rl = await page.evaluate(() => {
    setSolo('map'); gpsMode = false; S.running = false;
    localStorage.setItem('fplPlanKt', '100');
    S.wps = [{ ident: 'A', lat: 37.0, lon: 127.0 }, { ident: 'B', lat: 37.5, lon: 127.0 }, { ident: 'C', lat: 37.5, lon: 127.6 }];
    S.awp = 1; updateWpMarkers();
    const ll = routeLine.getLatLngs(), cs = routeCasing.getLatLngs();
    const t1 = turnAt(1, fpPlanKt());
    const minB = Math.min(...ll.map(p => distance(p.lat, p.lng, 37.5, 127.0)));
    const onArc = ll.slice(1, -1).every(p => Math.abs(distance(p.lat, p.lng, t1.ctr[0], t1.ctr[1]) - t1.r) < 0.002);
    routeTurnsToggle();
    const off = routeLine.getLatLngs().length;
    routeTurnsToggle();
    return { n: ll.length, cn: cs.length, minB, onArc, r: t1.r, lead: t1.lead, right: t1.right, off, kt: fpPlanKt() };
  });
  t.ok(rl.n > 6 && rl.n === rl.cn, `꺾이는 지점이 호가 된다 (${rl.n}점 · 테도 같이)`);
  t.ok(rl.onArc, '호의 점은 모두 선회 중심에서 반경만큼 떨어져 있다');
  t.ok(Math.abs(rl.minB - rl.r * (Math.SQRT2 - 1)) < 0.02, `90° 선회는 지점 안쪽 r(√2−1) 을 지난다 (${rl.minB.toFixed(3)}NM)`);
  t.ok(rl.right && Math.abs(rl.lead - rl.r) < 0.01, `우선회 · 꺾기 시작은 지점 ${rl.lead.toFixed(2)}NM 앞(90° = r)`);
  t.eq(rl.off, 3, '설정에서 끄면 종전처럼 꼭짓점을 잇는다');

  // 지상속도가 바뀌면 호도 바뀐다
  const sp = await page.evaluate(async () => {
    gpsMode = true; lastGpsMs = Date.now(); S.spd = 160; S.lat = 37.1; S.lon = 127.0; S.hdg = 0;
    const a = turnAt(1).r;
    await new Promise(r => setTimeout(r, 2300));
    const n = routeLine.getLatLngs().length;
    gpsMode = false;
    return { a, n };
  });
  t.ok(sp.a > rl.r * 1.4, `160kt 로 날면 반경이 커진다 (${sp.a.toFixed(2)}NM)`);

  // GPS 자동 넘김은 꺾기 시작점에서
  const seq = await page.evaluate(() => {
    gpsMode = true; lastGpsMs = Date.now(); S.spd = 100; S.hdg = 0;
    S.awp = 1; S.fwp = -1; S.lat = 37.5 - 0.45 / 60; S.lon = 127.0;   // 지점 0.45NM 앞
    _seqLast = { key: '', at: 0 };
    const r = gpsSeqCheck();
    const awp = S.awp;
    S.awp = 1; gpsMode = false;
    return { r, awp, lead: turnLeadNm(1, 100) };
  });
  t.ok(seq.r && seq.awp === 2, `선회 반경만큼 일찍 다음 구간으로 넘긴다 (0.45NM 앞 · 선회 시작 ${seq.lead.toFixed(2)}NM)`);

  // ── 선회 예고 ──────────────────────────────────────────────────
  const ta = await page.evaluate(() => {
    gpsMode = true; lastGpsMs = Date.now(); S.spd = 100; S.hdg = 0; S.awp = 1;
    const lead = turnLeadNm(1, 100);
    S.lat = 37.5 - (lead + 100 * 10 / 3600) / 60; S.lon = 127.0;   // 꺾기 10초 전
    window.__said = []; Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      speak(u) { window.__said.push(u.text); }, cancel() {}, getVoices() { return []; } } });
    if (!voiceEnabled()) voiceToggle();
    _turnSaid = '';
    turnAlertTick();
    const el = document.getElementById('turn-alert');
    const r = { cls: el.className, txt: el.textContent, said: window.__said.slice() };
    S.lat = 37.2; turnAlertTick();
    r.far = el.className;
    gpsMode = false; delete window.speechSynthesis;
    return r;
  });
  t.eq(ta.cls, 'on', `꺾기 15초 안이면 띠를 띄운다 (${ta.txt})`);
  t.ok(/우선회/.test(ta.txt) && /09\d°/.test(ta.txt) && /C/.test(ta.txt), '새 방위 · 선회 방향 · 다음 지점');
  t.ok(ta.said.some(s => /곧 우선회/.test(s)), `음성으로 한 번 알린다 (${ta.said.join(' / ')})`);
  t.eq(ta.far, '', '멀면 띠를 걷는다');

  // ── 진행 예측선 1·2·5분 ─────────────────────────────────────────
  const tp = await page.evaluate(() => {
    S.lat = 37.0; S.lon = 127.0;
    const st = trendPath(120, 0, 0);
    const d = st.ticks.map(k => distance(37.0, 127.0, k.lat, k.lon));
    const cv = trendPath(120, 0, 3);        // 표준율 우선회
    const e = cv.ticks[0];
    gpsMode = true; lastGpsMs = Date.now(); S.spd = 120; S.hdg = 90;
    trendRedraw();
    const lbl = [...document.querySelectorAll('.trend-lbl')].map(x => x.textContent);
    // 그대로면 다시 그리지 않고 · 움직이면 눈금은 옮기기만 한다(새로 만들지 않는다)
    const el0 = document.querySelector('.trend-lbl'), set0 = _trendLine.setLatLngs; let sets = 0;
    _trendLine.setLatLngs = function () { sets++; return set0.apply(this, arguments); };
    trendRedraw(); trendRedraw(); const same = sets;
    S.lon += 0.01; trendRedraw(); const moved = sets, keep = document.querySelector('.trend-lbl') === el0;
    _trendLine.setLatLngs = set0;
    gpsMode = false; trendRedraw();
    // 항공기 표식도 새로 만들지 않고 돌리기만(GPS 를 끄면 넣은 기수 그대로)
    const ac0 = acMarker.getElement(); S.hdg = 45; updateAcOnMap(); S.hdg = 46; updateAcOnMap();
    const acSame = acMarker.getElement() === ac0, acRot = ac0.querySelector('.ac-marker').style.transform;
    return { min: st.ticks.map(k => k.min), d, curvedLon: e.lon, lbl, after: document.querySelectorAll('.trend-lbl').length, same, moved, keep, acSame, acRot };
  });
  t.ok(tp.same === 0 && tp.moved === 1 && tp.keep, `예측선은 바뀔 때만 그리고 눈금은 옮기기만 (${tp.same} · ${tp.moved})`);
  t.ok(tp.acSame && /rotate\(46deg\)/.test(tp.acRot), `항공기 표식은 한 번 만들어 돌리기만 (${tp.acRot})`);
  t.eq(tp.min.join(','), '1,2,5', '1 · 2 · 5분 눈금');
  t.ok(Math.abs(tp.d[0] - 2) < 0.02 && Math.abs(tp.d[2] - 10) < 0.05, `120kt 직진이면 2NM · 4NM · 10NM (${tp.d.map(v => v.toFixed(2)).join('/')})`);
  t.ok(tp.curvedLon > 127.0, '선회 중이면 예측선이 휜다');
  t.eq(tp.lbl.join(' '), '1′ 2′ 5′', '지도에 눈금 이름을 단다');
  t.eq(tp.after, 0, '날지 않으면 그리지 않는다');

  // ── 장애물 · 송전선 · 헬기장 ────────────────────────────────────
  const hz = await page.evaluate(async () => {
    hzReset();   // 앱이 켜질 때 보낸 진짜 요청(꾸민 fetch 전)은 버린다
    _trendHist.length = 0;   // 앞 검사에서 돌린 기수 기록 — 선회 중으로 읽혀 길이 휘지 않게(직진 검사)
    S.wps = []; S.awp = -1; updateWpMarkers();
    S.lat = 37.50; S.lon = 127.0; S.hdg = 0; S.alt = 600; gpsMode = true; lastGpsMs = Date.now(); S.spd = 80;
    leafMap.setView([37.52, 127.0], 12, { animate: false });
    hzRequestTick();
    await new Promise(r => setTimeout(r, 2500));
    lastGpsMs = Date.now();
    const { lines, obs } = hzObstacles();      // obs 에는 AIP 장애물(전국)도 있다 — OSM 것만 견준다(AIP 는 aipobst 검사)
    const th = obstThreats();
    obstAlertTick();
    const el = document.getElementById('obst-alert');
    const r = { lines: lines.length, obs: obs.filter(o => !o.aip).map(o => o.k + ':' + Math.round(o.h)).join(','), th: th.length, th0: th[0],
      cls: el.className, txt: el.textContent, drawnL: document.querySelectorAll('.hz-line').length,
      masts: document.querySelectorAll('.hz-sym').length, heliSym: document.querySelectorAll('.heli-sym').length,
      q: window.__ov.length, h150: hzParseHeight('150 ft'), h45: hzParseHeight('45 m') };
    S.alt = 1000; obstAlertTick(); r.highCls = el.className;
    S.alt = 800; obstAlertTick(); r.midCls = el.className; r.midTxt = el.textContent;
    S.alt = 600;
    return r;
  });
  t.ok(hz.q > 0, `OSM(Overpass)에 칸 단위로 묻는다 (${hz.q}번)`);
  t.eq(hz.lines, 1, '여러 칸에 걸친 같은 송전선은 하나로');
  t.eq(hz.obs, 'mast:120', '안테나는 높이(120m)째 · 높이 모르는 탑은 뺀다');
  t.ok(Math.abs(hz.h150 - 45.72) < 0.01 && hz.h45 === 45, '높이 태그 "150 ft" · "45 m" 를 읽는다');
  t.ok(hz.drawnL >= 1 && hz.masts >= 1 && hz.heliSym === 2, `지도에 송전선 · 안테나 · 헬기장을 그린다 (${hz.drawnL}/${hz.masts}/${hz.heliSym})`);
  t.ok(hz.th >= 1 && Math.abs(hz.th0.nm - 1.8) < 0.05, `1.8NM 앞 송전선을 찾는다 (${hz.th0 && hz.th0.nm.toFixed(2)}NM)`);
  t.ok(Math.round(hz.th0.topFt) === 591, `꼭대기 = 지형 100m + 345kV 기본 80m (${Math.round(hz.th0.topFt)}ft)`);
  t.ok(hz.cls === 'on' && /송전선/.test(hz.txt) && /상승/.test(hz.txt), `여유 100ft 미만이면 빨간 경고 (${hz.txt})`);
  t.eq(hz.midCls, 'near', `여유 300ft 미만이면 주의 (${hz.midTxt})`);
  t.eq(hz.highCls, '', '충분히 높으면 조용하다');

  const nr = await page.evaluate(() => {
    const near = hzNearestHelis(3).map(h => `${h.name}:${h.d.toFixed(1)}`);
    setSolo('cdu'); switchMode('NRST');
    const area = document.getElementById('mainContentArea');
    const r = { near, sec: /헬기장 · 헬리패드/.test(area.innerText), heliRows: area.querySelectorAll('.nrst-row.heli').length,
      heliDiv: area.querySelectorAll('.nrst-row.heli [data-act="divertTo"]').length,
      aptDiv: area.querySelectorAll('.nrst-row:not(.heli) [data-act="divertTo"]').length };
    gpsMode = false;
    return r;
  });
  t.ok(nr.near[0] === '테스트병원 헬리패드:1.3', `가장 가까운 헬기장 (${nr.near.join(', ')})`);
  t.ok(nr.sec && nr.heliRows === 2 && nr.heliDiv === 2, 'NRST 에 헬기장 묶음 · 회항 단추');
  t.ok(nr.aptDiv >= 5, `NRST 공항 줄에도 ↪ 회항 (${nr.aptDiv})`);

  // ── MSA 격자 ────────────────────────────────────────────────────
  const msa = await page.evaluate(async () => {
    setSolo('map'); leafMap.setView([37.52, 127.0], 10, { animate: false });
    if (!msaGridOn) msaToggle();
    msaCell(37.52, 127.0);
    await new Promise(r => setTimeout(r, 1500));
    msaDraw();
    const c = msaCell(37.52, 127.0), c2 = msaCell(37.75, 127.35);
    const lbl = document.querySelectorAll('.msa-lbl').length;
    S.alt = 1500; gpsMode = true; lastGpsMs = Date.now();
    const chip = mapStatusHtml();
    gpsMode = false; msaToggle();
    return { v: c.v, terr: c.terr, ob: c.obstTop, v2: c2.v, lbl, chip: /MSA 1,800/.test(chip) && /warn/.test(chip), after: document.querySelectorAll('.msa-lbl').length };
  });
  t.eq(msa.v, 1800, `장애물 칸 = 올림(안테나 꼭대기 722ft + 1,000) (${msa.v} · 지형 ${msa.terr} · 장애물 ${msa.ob})`);
  t.eq(msa.v2, 1700, `장애물 없는 칸 = 올림(지형 328 + 300 + 1,000) (${msa.v2})`);
  t.ok(msa.lbl > 20, `격자에 값을 적는다 (${msa.lbl}칸)`);
  t.ok(msa.chip, '이 칸 MSA 보다 낮게 날면 상태줄 칩이 주황');
  t.eq(msa.after, 0, '끄면 지운다');

  // ── 개인 최저 기상 ──────────────────────────────────────────────
  const mins = await page.evaluate(() => {
    localStorage.removeItem('wxMins');
    const w = metarWind('RKSS 010000Z 32025G35KT 3000 BR BKN008 10/08 Q1012');
    const raw = 'RKSS 010000Z 32025G35KT 3000 BR BKN008 10/08 Q1012';
    const p = metarParse(raw);
    const c = wxMinsCheck('RKSS', Object.assign({ raw }, p));
    const good = wxMinsCheck('RKSS', Object.assign({ raw: 'RKSS 010000Z 32005KT CAVOK' }, metarParse('RKSS 010000Z 32005KT CAVOK')));
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKPC', lat: 33.51, lon: 126.49 }]; S.awp = 1;
    _fpWx.RKSS = Object.assign({ raw, t: Date.now() }, p);
    _fpWx.RKPC = Object.assign({ raw: 'RKPC 010000Z 32005KT CAVOK', t: Date.now() }, metarParse('RKPC 010000Z 32005KT CAVOK'));
    const html = fpWxHtml(), mini = fpWxMini();
    wxMinsSet('vis', 2000); wxMinsSet('ceil', 500); wxMinsSet('wind', 40); wxMinsSet('xwind', 40);
    const relaxed = wxMinsCheck('RKSS', Object.assign({ raw }, p));
    setSolo('cdu'); switchMode('MINS');
    const before = wxMins().vis;
    document.querySelector(`#mainContentArea [data-act="wxMinsStep"][data-arg='["vis",1]']`)?.click();
    const after = wxMins().vis;
    localStorage.removeItem('wxMins');
    return { w, bad: c.bad, ok: good.ok, rw: c.rw, html, mini, relaxed: relaxed.ok, before, after };
  });
  t.ok(mins.w.dir === 320 && mins.w.kt === 25 && mins.w.gust === 35, 'METAR 바람(돌풍)을 읽는다');
  t.ok(mins.bad.length === 3 && mins.bad.some(b => /시정/.test(b)) && mins.bad.some(b => /운고/.test(b)) && mins.bad.some(b => /바람/.test(b)),
    `기본 기준에 시정 · 운고 · 바람 미달 (${mins.bad.join(' / ')})`);
  t.ok(mins.rw && /32/.test(mins.rw.rwy), `가장 정풍인 활주로를 고른다 (RWY ${mins.rw && mins.rw.rwy} · 측풍 ${mins.rw && mins.rw.cross}kt)`);
  t.ok(mins.ok, '좋은 날씨는 충족');
  t.ok(/미달/.test(mins.html) && /충족/.test(mins.html) && /⚠/.test(mins.mini), 'PLAN 기상 줄에 미달 · 충족을 적는다');
  t.ok(mins.relaxed, '기준을 낮추면 충족으로 바뀐다');
  t.eq(mins.after - mins.before, 500, 'MINS 화면의 ＋ 는 시정 500m 씩');

  // ── 위치 오차 원 · 정확도 경고 ───────────────────────────────────
  const acc = await page.evaluate(() => {
    setSolo('map'); gpsMode = true; lastGpsMs = Date.now(); S.lat = 37.5; S.lon = 127.0;
    const el = document.getElementById('acc-alert');
    _gpsLastAcc = 30; gpsAccTick(); const a = { r: _accCircle && _accCircle.getRadius(), cls: el.className };
    _gpsLastAcc = 250; gpsAccTick(); const b = { r: _accCircle.getRadius(), cls: el.className, txt: el.textContent };
    _gpsLastAcc = 900; gpsAccTick(); const c = { cls: el.className, txt: el.textContent };
    gpsMode = false; gpsAccTick();
    return { a, b, c, gone: !_accCircle };
  });
  t.ok(acc.a.r === 30 && acc.a.cls === '', '정확도만큼의 원을 그리고, 좋으면 띠는 없다');
  t.ok(acc.b.r === 250 && acc.b.cls === 'near' && /250m/.test(acc.b.txt), `100m 넘으면 주의 (${acc.b.txt})`);
  t.ok(acc.c.cls === 'on' && /믿지/.test(acc.c.txt), `500m 넘으면 경고 (${acc.c.txt})`);
  t.ok(acc.gone, 'GPS 를 끄면 원을 지운다');

  // ── 목적지 접근 카드 ────────────────────────────────────────────
  const ap = await page.evaluate(() => {
    S.wps = [{ ident: 'RKPC', lat: 33.51, lon: 126.49 }, { ident: 'RKSS', lat: 37.5583, lon: 126.7906 }]; S.awp = 1;
    _fpWx.RKSS = Object.assign({ raw: 'RKSS 010000Z 32025G35KT 3000 BR BKN008', t: Date.now() }, metarParse('RKSS 010000Z 32025G35KT 3000 BR BKN008'));
    gpsMode = true; lastGpsMs = Date.now(); S.spd = 90;
    S.lat = 37.5583 - 8 / 60; S.lon = 126.7906; _apprShown = '';
    apprTick();
    const el = document.getElementById('appr-card');
    const r = { open: el && el.classList.contains('open'), txt: el ? el.innerText : '' };
    document.querySelector('#appr-card [data-act="apprPutCom"]')?.click();
    r.com = (comMemo[0] || {}).f;
    apprClose(); r.closed = !el.classList.contains('open');
    apprTick(); r.again = el.classList.contains('open');
    gpsMode = false;
    return r;
  });
  t.ok(ap.open && /RKSS/.test(ap.txt) && /TWR/.test(ap.txt) && /118\.1/.test(ap.txt), '10NM 안에 들면 목적지 카드(주파수)를 띄운다');
  t.ok(/14R\/32L/.test(ap.txt) && /RWY 32R 정풍 35kt/.test(ap.txt) && /측풍 5kt/.test(ap.txt), '활주로와 정풍·측풍(가장 정풍인 32R)');
  t.ok(/개인 기준 미달/.test(ap.txt), '개인 기준 미달이면 카드에도 적는다');
  t.eq(ap.com, '118.1', '주파수를 누르면 주파수 메모에 남는다');
  t.ok(ap.closed && !ap.again, '닫으면 같은 목적지에서는 다시 뜨지 않는다');

  // ── 회항 ────────────────────────────────────────────────────────
  const dv = await page.evaluate(async () => {
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKPC', lat: 33.51, lon: 126.49 }]; S.awp = 1;
    S.lat = 37.0; S.lon = 127.0;
    localStorage.setItem('fplFuel', JSON.stringify({ fob: 300, burn: 120, reserveMin: 30, unit: 'L' }));
    divertTo('RKTU', 36.7166, 127.499);
    await new Promise(r => setTimeout(r, 50));
    const r = { wps: S.wps.map(w => w.ident).join('>'), awp: S.awp, toast: [...document.querySelectorAll('.ui-toast')].map(x => x.innerText).find(x => /회항/.test(x)) || '' };
    [...document.querySelectorAll('.ui-toast')].find(x => /회항/.test(x.innerText))?.querySelector('.ui-toast-act')?.click();
    await new Promise(r => setTimeout(r, 50));
    r.back = S.wps.map(w => w.ident).join('>');
    localStorage.removeItem('fplFuel');
    return r;
  });
  t.ok(dv.wps === 'PPOS>RKTU' && dv.awp === 1, '지금 자리에서 회항지로 곧장');
  t.ok(/회항 RKTU/.test(dv.toast) && /도착 연료/.test(dv.toast), `방위·거리·시간·도착 연료를 알린다 (${dv.toast.split('\n')[0]})`);
  t.eq(dv.back, 'RKSS>RKPC', '되돌리기로 원래 계획');

  // ── 방위·거리 지점 ───────────────────────────────────────────────
  const pbd = await page.evaluate(() => {
    const p1 = pbdParse('SEL270/15'), p2 = pbdParse('SEL/090/7.5'), p3 = pbdParse('RKSS180010'), bad = pbdParse('SEL400/5');
    const r = pbdResolve('SEL270/15');
    const sel = ENR_VORS.find(v => v.id === 'SEL');
    const d = distance(sel.lat, sel.lon, r.lat, r.lon), b = toMag(bearing(sel.lat, sel.lon, r.lat, r.lon));
    const miss = pbdResolve('ZZZZ090/5');
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }]; S.awp = 0;
    setSolo('plan'); fpGo('IDENT'); fpInputBuf = 'SEL270/15'; fpEditIdx = -1;
    document.querySelector('[data-act="fpConfirmIdent"]').click();
    const added = S.wps[S.wps.length - 1];
    return { p1, p2, p3, bad, d, b, ident: r.ident, miss: miss && miss.err, added: added.ident, keys: [...document.querySelectorAll('.fp-key')].length };
  });
  t.ok(pbd.p1.base === 'SEL' && pbd.p1.brgM === 270 && pbd.p1.dist === 15, 'SEL270/15 를 읽는다');
  t.ok(pbd.p2.dist === 7.5 && pbd.p3.base === 'RKSS' && pbd.p3.dist === 10 && pbd.bad === null, 'SEL/090/7.5 · RKSS180010 · 잘못된 방위는 거른다');
  t.ok(Math.abs(pbd.d - 15) < 0.01 && Math.abs(pbd.b - 270) < 0.5, `SEL 에서 270°M 15NM (${pbd.d.toFixed(2)}NM · ${pbd.b.toFixed(1)}°)`);
  t.ok(/찾지 못했/.test(pbd.miss || ''), '없는 기준점은 알린다');
  t.eq(pbd.added, 'SEL270/15', 'PLAN 이름 입력에서 Enter 로 그 자리 지점을 넣는다');

  // ── 거리 측정 자 ────────────────────────────────────────────────
  const ru = await page.evaluate(() => {
    setSolo('map'); S.lat = 37.0; S.lon = 127.0;
    toggleRuler(); rulerFromAc();
    _rulerPts.push([37.5, 127.0]); _rulerRender();
    const el = document.getElementById('ruler-readout');
    const r = { txt: el.innerText, btn: !!el.querySelector('[data-act="rulerFromAc"]'), first: _rulerPts[0].join(',') };
    toggleRuler();
    return r;
  });
  t.ok(ru.first === '37,127' && ru.btn, '✈ 기체에서 — 첫 점을 항공기 자리로');
  t.ok(/소요 시간/.test(ru.txt) && /18분/.test(ru.txt), `소요 시간(계획 100kt · 30NM = 18분) (${(ru.txt.match(/소요 시간[^\n]*\n?[^\n]*/) || [''])[0]})`);

  // ── 공역 주파수 ─────────────────────────────────────────────────
  const fq = await page.evaluate(() => {
    const ss = AIRSPACE_DB.find(a => a.name === '김포 (RKSS) 5NM');
    const f1 = aspcFreqFor(ss);
    const tma = aspcFreqFor(AIRSPACE_DB.find(a => a.grp === 'TMA Seoul'));
    const inside = freqSuggestCalc(37.5583, 126.7906, 0, 0);
    // 김포 관제권(20NM) 밖 22NM 에서 남쪽으로 150kt → 2분 뒤(5NM) 들어선다
    const next = freqSuggestCalc(37.5583 + 22 / 60, 126.7906, 180, 150);
    // 같은 기관의 안쪽 원(20NM → 10NM)으로 들어가는 것은 제안하지 않는다
    const nested = freqSuggestCalc(37.5583 + 12 / 60, 126.7906, 180, 150);
    gpsMode = true; lastGpsMs = Date.now(); S.lat = 37.5583; S.lon = 126.7906; S.spd = 0;
    freqTick();
    const chip = mapStatusHtml();
    freqChipTap();
    const com = (comMemo[0] || {}).f;
    gpsMode = false; freqTick();
    return { f1, tma, inside, next, nested, chip: /📻/.test(chip) && /118\.1/.test(chip), com };
  });
  t.ok(fq.f1 && fq.f1.unit === '김포 TWR' && fq.f1.freqs[0] === '118.1', `관제권 → 그 공항 TWR (${fq.f1 && fq.f1.unit} ${fq.f1 && fq.f1.freqs.join(',')})`);
  t.ok(fq.tma && fq.tma.unit === '서울 APP' && fq.tma.freqs[0] === '119.05', `TMA → 지역 APP (${fq.tma && fq.tma.freqs[0]})`);
  t.ok(fq.inside && !fq.inside.next && fq.inside.unit === '김포 TWR' && /5NM/.test(fq.inside.name), `겹치면 좁은 관제권이 먼저 — 인천 20NM 보다 김포 5NM (${fq.inside && fq.inside.name})`);
  t.ok(fq.nested && !fq.nested.next, '같은 기관의 안쪽 원으로는 새로 제안하지 않는다');
  t.ok(fq.next && fq.next.next && /김포/.test(fq.next.name), `2분 뒤 들어설 공역을 미리 (${fq.next && fq.next.name})`);
  t.ok(fq.chip && fq.com === '118.1', '상태줄 칩을 누르면 주파수 메모에');

  // ── 이·착륙 자동 기록 ────────────────────────────────────────────
  const ft = await page.evaluate(() => {
    localStorage.removeItem('ftLog'); localStorage.removeItem('ftCur');
    gpsMode = true; lastGpsMs = Date.now() + 1e9; S.lat = 37.5583; S.lon = 126.7906; S.alt = 20;   // 땅 위(착륙은 땅 가까이에서만)
    const t0 = Date.now();
    S.spd = 40; ftTick(t0); ftTick(t0 + 16000);
    const cur = ftCurrent();
    S.lat = 37.4602; S.lon = 126.4407;                     // 인천
    S.spd = 5; ftTick(t0 + 3600e3); ftTick(t0 + 3600e3 + 31000);
    const log = ftLog();
    setSolo('cdu'); switchMode('FTIMES');
    const scr = document.getElementById('mainContentArea').innerText;
    const csv = ftCsv();
    gpsMode = false; lastGpsMs = Date.now();
    return { cur, log, scr, csv };
  });
  t.ok(ft.cur && ft.cur.from === 'RKSS', '30kt 를 15초 넘기면 이륙 — 출발 RKSS');
  t.ok(ft.log.length === 1 && ft.log[0].to === 'RKSI' && ft.log[0].min === 60, `10kt 아래 30초면 착륙 — RKSI · 60분 (${JSON.stringify(ft.log[0])})`);
  t.ok(/RKSS → RKSI/.test(ft.scr) && /1\.0/.test(ft.scr), '기록 화면 · 총 시간');
  t.ok(/^﻿날짜,이륙,착륙/.test(ft.csv) && /RKSS,RKSI,60/.test(ft.csv), 'CSV 로 내보낸다');

  // ── 출발 전 브리핑 ──────────────────────────────────────────────
  const br = await page.evaluate(() => {
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKTU', lat: 36.7166, lon: 127.499 }]; S.awp = 1;
    _fpWx.RKSS = Object.assign({ raw: 'RKSS 010000Z 32025G35KT 3000 BR BKN008', t: Date.now() }, metarParse('RKSS 010000Z 32025G35KT 3000 BR BKN008'));
    const B = briefData();
    const txt = briefText(B);
    setSolo('cdu'); switchMode('BRIEF');
    const scr = document.getElementById('mainContentArea').innerText;
    setSolo('plan'); fpGo('LIST');
    const btn = !!document.querySelector('[data-act="briefOpen"]');
    return { aspc: B.aspc.length, names: B.aspc.map(a => a.name), txt, scr, btn, data: B.data.warnN };
  });
  t.ok(br.aspc >= 3 && br.names.some(n => /김포/.test(n)), `지나는 공역을 모은다 (${br.aspc}곳)`);
  t.ok(/\[출발 전 브리핑\]/.test(br.txt) && /RKSS → RKTU/.test(br.txt) && /개인 기준 미달/.test(br.txt) && /경로 최고 지형/.test(br.txt), '글로 복사할 브리핑');
  t.ok(/지나는 공역/.test(br.scr) && /기상 · 개인 기준/.test(br.scr) && /AIRAC/.test(br.scr), '브리핑 화면');
  t.ok(br.btn, 'PLAN 에 📝 브리핑 단추');

  // ── 자료 기준일 ─────────────────────────────────────────────────
  const dvv = await page.evaluate(() => {
    const V = dataValidity();
    setSolo('cdu'); switchMode('SETTINGS');
    const set = document.getElementById('mainContentArea').innerText;
    switchMode('DATAV');
    return { id: V.airac.id, info: V.sets.find(s => s.file === 'airfield-info'), unk: V.sets.filter(s => /미상/.test(s.asOf)).every(s => s.warn),
             set, scr: document.getElementById('mainContentArea').innerText };
  });
  t.ok(/^\d{4}$/.test(dvv.id), `지금 AIRAC 주기 (${dvv.id})`);
  t.ok(dvv.info.warn && /년/.test(dvv.info.note), `오래된 자료(공항 주파수 2022.1)는 경고 (${dvv.info.note})`);
  t.ok(dvv.unk, '기준일을 모르는 자료는 대조 필요로 표시');
  t.ok(/자료 유효기간/.test(dvv.set) && /개인 최저 기상/.test(dvv.set) && /선회를 그린 항로선/.test(dvv.set) && /이·착륙 자동 기록/.test(dvv.set), 'Setting 에 새 항목들');
  t.ok(/앱에 담긴 자료/.test(dvv.scr), '자료 유효기간 화면');

  // ── 수직 단면(경로) ─────────────────────────────────────────────
  const vs = await page.evaluate(async () => {
    setSolo('map');
    if (document.getElementById('map-wrap').classList.contains('tcut-off')) toggleTcut();
    await new Promise(r => setTimeout(r, 200));
    S.wps = [{ ident: 'A', lat: 37.40, lon: 127.0 }, { ident: 'B', lat: 37.55, lon: 127.0 }, { ident: 'C', lat: 37.55, lon: 127.2, vnavAlt: 1500 }];
    S.awp = 1; S.lat = 37.45; S.lon = 127.0; S.alt = 800;
    const P = vsdProfile(40);
    const title = document.getElementById('tcut-title');
    vsdSetMode('fwd');
    const fwd = title.textContent;
    document.querySelector('#tcut-seg button[data-arg*="route"]').click();
    await new Promise(r => setTimeout(r, 100));
    const ok = drawVsd();
    const route = title.textContent, segOn = document.querySelector('#tcut-seg button.on').textContent;
    document.querySelector('#tcut-seg button[data-arg*="fwd"]').click();
    const back = title.textContent;
    toggleTcut();
    return { tot: P.tot, wps: P.wps.map(w => w.ident + ':' + w.d.toFixed(1) + ':' + w.alt).join(' '), obst: P.obst.length, ok, fwd, route, back, segOn, mode: localStorage.getItem('tcutMode') };
  });
  t.ok(Math.abs(vs.tot - (6 + 9.5)) < 0.2, `지금 자리 → B → C 를 편다 (${vs.tot.toFixed(1)}NM · ${vs.wps})`);
  t.ok(/C:15\.\d:1500/.test(vs.wps), '계획 고도(VNAV)가 있는 지점은 그 고도로');
  t.ok(vs.obst >= 1, `경로 가까이의 장애물 꼭대기를 세운다 (${vs.obst})`);
  t.ok(vs.ok && /ROUTE/.test(vs.route) && /TERRAIN/.test(vs.fwd) && /TERRAIN/.test(vs.back) && vs.segOn === '경로', `[전방 | 경로] 단추로 바꾼다 (${vs.fwd} → ${vs.route})`);
  t.eq(vs.mode, 'fwd', '고른 단면을 기억한다');

  t.eq((page.errors || []).length, 0, `페이지 오류 없음 (${(page.errors || []).slice(0, 2).join(' | ')})`);
  await page.evaluate(() => { S.wps = []; S.awp = -1; updateWpMarkers(); delete window.fetch; });
}
