// ATIS 요약 · TAWS 지형 색칠 · 경로 단면 전체 화면 · 기록부 PDF · 비행 요약 · 성능 진단 · 글자 묶음 · 둘러보기
export const name = 'TAWS·단면·요약·진단';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  // 지형 타일 — 왼쪽 반은 고도 600m, 오른쪽 반은 100m 인 Terrarium PNG 를 만들어 돌려준다
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'), enc = m => { const v = m + 32768; return [Math.floor(v / 256), v % 256, 0]; };
    const [a, b] = [enc(600), enc(100)];
    g.fillStyle = `rgb(${a[0]},${a[1]},0)`; g.fillRect(0, 0, 128, 256);
    g.fillStyle = `rgb(${b[0]},${b[1]},0)`; g.fillRect(128, 0, 128, 256);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.route('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/**', r => r.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') }));
  await page.evaluate(() => {
    window.__toasts = []; const o = uiToast; uiToast = (m, ...a) => { window.__toasts.push(String(m)); return o(m, ...a); };
    window.__shared = []; navigator.share = async d => { window.__shared.push(d); }; navigator.canShare = () => false;
  });

  // ── 10. ATIS 요약 ────────────────────────────────────────────────
  const at = await page.evaluate(() => {
    const txt = 'RKSI ARR ATIS INFO K 0600Z EXPECT ILS APPROACH RWY 33L AND 34R. DEPARTURE RWY 33R. WIND 320 DEG 15 KT GUST 25 VIS 8 KM FEW030 BKN080 TEMP 18 DP 09 QNH 1008 HPA TRL FL140 ADVISE ON INITIAL CONTACT YOU HAVE INFORMATION K';
    const s = atisSummary(txt);
    const html = _atisBlock({ src: 'FAA', text: txt, code: 'K', type: 'ARR', time: '0600Z' });
    const m = atisSummary('RKSS ATIS B 0300Z RWY 32R IN USE 32015KT 9999 SCT040 22/11 Q1012');
    return { s, has: /atis-sum/.test(html) && /INFO/.test(html), m };
  });
  t.ok(at.s.code === 'K' && at.s.arr.join() === '33L,34R' && at.s.dep.join() === '33R' && at.s.appr === 'ILS', `ATIS — 정보 부호 · 착륙/이륙 활주로 · 접근 (${at.s.arr}/${at.s.dep})`);
  t.ok(at.s.wind.dir === '320' && at.s.wind.kt === 15 && at.s.wind.gust === 25 && at.s.qnh === '1008hPa' && at.s.temp === 18 && at.s.dp === 9 && at.s.trl === 'FL140' && at.s.vis === '8km' && at.s.clouds.join() === 'FEW030,BKN080', 'ATIS — 바람 · QNH · 기온 · 전이고도 · 시정 · 구름');
  t.ok(at.has && at.m.code === 'B' && at.m.rwy.join() === '32R' && at.m.wind.kt === 15 && at.m.qnh === '1012hPa' && at.m.temp === 22, 'METAR 꼴 ATIS 도 읽고, ATIS 창 맨 위에 요약 칸');

  // ── 17. TAWS ─────────────────────────────────────────────────────
  const tw = await page.evaluate(async () => {
    navGo('map'); toggleLayerGroup(true);
    const btn = document.getElementById('taws-btn'), inGroup = !!document.querySelector('#lyr-group #taws-btn');
    btn.click();
    const sheet = document.querySelector('#ui-sheet[data-id="taws"]'), opts = sheet ? sheet.querySelectorAll('.sh-row').length : 0;
    gpsMode = false; tawsRefFt = 1500;
    // 600m(1,968ft) 지형 · 기준 1,500ft → 빨강, 100m(328ft) → 칠하지 않음, 1000ft 일 때 600m 는 빨강/ 1,500ft 에 450m(1,476ft) → 빨강(100ft 안)
    const c1 = tawsColor('taws', 600, 1500), c2 = tawsColor('taws', 100, 1500), c3 = tawsColor('taws', 300, 1500), c4 = tawsColor('hypso', 1000, 0);
    tawsSet('taws');
    leafMap.setView([37.5, 127.0], 11, { animate: false });
    await new Promise(r => setTimeout(r, 1500));
    const tiles = Object.values(_tawsLayer._tiles || {});
    const cv = tiles[0] && tiles[0].el, px = cv ? cv.getContext('2d').getImageData(10, 10, 1, 1).data : [];
    const pxR = cv ? cv.getContext('2d').getImageData(250, 10, 1, 1).data : [];
    const r = { inGroup, opts, c1, c2, c3, hy: c4[3] > 0, n: tiles.length, left: [...px], right: [...pxR], act: btn.classList.contains('active'), leg: (document.getElementById('taws-leg') || {}).textContent, cnt: document.querySelector('#lyr-btn .lyr-n')?.textContent };
    // 고도를 바꾸면 다시 칠한다 — 2,500ft 면 600m(1,968ft)는 노랑
    tawsRefStep(1000); await new Promise(r => setTimeout(r, 400));
    r.after = [...cv.getContext('2d').getImageData(10, 10, 1, 1).data];
    tawsSet('hypso'); r.hypsoBtn = btn.textContent;
    tawsSet('off'); r.off = !_tawsLayer && !document.getElementById('taws-leg') && !btn.classList.contains('active');
    tawsRefFt = 1500; uiSheetClose(); toggleLayerGroup(false);
    return r;
  });
  t.ok(tw.inGroup && tw.opts === 3, '레이어 묶음에 TAWS 단추 — 끔 · TAWS · 지형 높이 색 고르기');
  t.ok(tw.c1[0] > 200 && tw.c1[3] > 0 && tw.c2[3] === 0 && tw.c3[1] > 150 && tw.c3[3] > 0 && tw.hy, 'TAWS 색 — 고도 위 빨강 · 1,000ft 안 노랑 · 그 아래 투명 · 높이 색');
  t.ok(tw.n > 0 && tw.left[0] > 200 && tw.left[3] > 0 && tw.right[3] === 0, `지도 칸을 칠한다(높은 쪽 빨강 · 낮은 쪽 투명) ${tw.left}/${tw.right}`);
  t.ok(tw.act && /기준 1,500ft/.test(tw.leg || '') && tw.cnt, `켜지면 단추 · 범례 · 레이어 수 (${tw.leg})`);
  t.ok(tw.after[1] > 150 && tw.after[0] > 200 && tw.after[2] < 50, `기준 고도를 올리면 다시 칠한다(노랑) ${tw.after}`);
  t.ok(/지형색/.test(tw.hypsoBtn) && tw.off, '지형 높이 색 · 끄기');

  // ── 18. 경로 단면 전체 화면 ──────────────────────────────────────
  const vx = await page.evaluate(async () => {
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'SEL', lat: 37.41, lon: 126.93 }, { ident: 'RKTU', lat: 36.7186, lon: 127.4989 }];
    S.awp = 1; gpsMode = false; updateWpMarkers(); updateNav();
    navGo('plan'); fpGo('LIST');
    const planBtn = !!document.querySelector('#fp-content-area [data-act="vsdxOpen"]');
    navGo('map'); const tcBtn = !!document.getElementById('vsdx-btn');
    vsdxOpen(); await new Promise(r => setTimeout(r, 400));
    const V = VSDX.V;
    const cv = document.getElementById('vsdx-cv'), rc = cv.getBoundingClientRect();
    cv.dispatchEvent(new PointerEvent('pointerdown', { clientX: rc.left + rc.width * 0.1, clientY: rc.top + 50, bubbles: true }));
    const read = document.getElementById('vsdx-read').textContent;
    const r = { planBtn, tcBtn, tot: V && +V.tot.toFixed(0), wps: V && V.wps.map(w => w.ident).join(','), bands: V && V.bands.map(b => b.grp), read, sub: document.getElementById('vsdx-sub').textContent };
    vsdxClose(); r.closed = !document.getElementById('vsdx');
    return r;
  });
  t.ok(vx.planBtn && vx.tcBtn, 'PLAN 과 T-CUT 패널에서 경로 단면을 연다');
  t.ok(vx.tot >= 55 && vx.wps === 'RKSS,SEL,RKTU' && vx.bands.includes('관제권'), `비행 전에는 출발부터 끝까지 · 공역 띠 (${vx.tot}NM · ${[...new Set(vx.bands)].slice(0, 4)})`);
  t.ok(/NM · 지형/.test(vx.read) && /공역/.test(vx.sub) && vx.closed, `손가락 자리 읽기 (${vx.read.slice(0, 60)})`);

  // ── 경로 단면 한 벌 — 손가락을 움직여도 다시 셈하지 않는다 · 긴 경간 송전선도 찾는다 ─────
  const vo = await page.evaluate(async () => {
    S.wps = [{ ident: 'P1', lat: 37.0, lon: 127.0 }, { ident: 'P2', lat: 37.0, lon: 127.5 }];
    S.awp = 1; gpsMode = false;
    const one = typeof vsdLine === 'function' && typeof vsdSample === 'function' && typeof vsdxPath === 'undefined' && typeof vsdPath === 'undefined';
    const keepElev = _tcElev, keepObs = hzObstacles;
    let reads = 0;
    _tcElev = () => { reads++; return 50; };
    // 경로를 가로지르는 긴 경간(철탑 둘 다 경로에서 1.5NM 넘게 떨어짐)
    const data = { lines: [{ id: 'Lx', k: 'line', h: 60, pts: [[36.97, 127.25], [37.03, 127.25]] }], obs: [] };
    hzObstacles = () => data;
    vsdxOpen(); await new Promise(r => setTimeout(r, 300));
    const r0 = reads, cv = document.getElementById('vsdx-cv'), rc = cv.getBoundingClientRect();
    for (let i = 1; i <= 5; i++) cv.dispatchEvent(new PointerEvent('pointerdown', { clientX: rc.left + rc.width * i / 6, clientY: rc.top + 40, bubbles: true }));
    const moved = reads - r0, V = VSDX.V;
    const line = V && V.obst.find(o => o.k === 'line');
    vsdxClose();
    S.lat = 37.0; S.lon = 127.1;
    const T = vsdProfile(20); const t0 = reads; vsdProfile(20); const t1 = reads;
    _tcElev = keepElev; hzObstacles = keepObs;
    return { one, r0, moved, line: line ? +line.d.toFixed(1) : null, top: line ? Math.round(line.topFt) : null, tcut: !!T && T.wps.map(w => w.ident).join(), tcutReuse: t1 - t0 };
  });
  t.ok(vo.one, '경로 단면은 한 벌(vsdLine · vsdSample) — T-CUT 경로 단면과 전체 화면이 함께 쓴다');
  t.ok(vo.r0 > 0 && vo.moved === 0, `손가락을 움직이면 그리기만 — 지형을 다시 읽지 않는다 (처음 ${vo.r0} · 움직여서 ${vo.moved})`);
  t.ok(vo.line != null && Math.abs(vo.line - 12) < 0.5 && vo.top === Math.round(50 * 3.28084 + 60 * 3.28084), `철탑이 경로에서 멀어도 경간이 가로지르면 찾는다 (${vo.line}NM · ${vo.top}ft)`);
  t.ok(vo.tcut === 'P2' && vo.tcutReuse === 0, `T-CUT 경로 단면도 같은 자리 · 같은 자료면 다시 읽지 않는다 (${vo.tcut} · ${vo.tcutReuse})`);

  // ── 22. 기록부 PDF · 25. 비행 요약 ─────────────────────────────────
  const lp = await page.evaluate(async () => {
    const base = Date.parse('2026-11-10T01:00:00Z');
    localStorage.setItem('ftLog', JSON.stringify([...Array(30)].map((_, i) => ({ id: base + i * 86400e3, off: base + i * 86400e3, on: base + i * 86400e3 + 50 * 60000, from: 'RKSS', to: 'RKTU', min: 50 }))));
    const rows = logbookRows('2026-11');
    const r1 = await logbookPdf('2026-11');
    const head = new TextDecoder().decode(r1.pdf.slice(0, 8)), tail = new TextDecoder().decode(r1.pdf.slice(-6));
    const pages = (new TextDecoder('latin1').decode(r1.pdf).match(/\/Type \/Page /g) || []).length;
    navGo('cdu'); switchMode('FTIMES');
    const btn = !!document.querySelector('[data-act="logbookPdfOpen"]');
    // 비행 요약
    const now = Date.now();
    const f = { id: now - 3600e3, start: now - 3600e3, end: now - 60e3, distNM: 62.4, maxAltFt: 2500, n: 3, name: 'x',
      pts: [[37.5583, 126.7906, 0, now - 3600e3], [37.2, 127.1, 700, now - 1800e3], [36.7186, 127.4989, 0, now - 60e3]] };
    localStorage.setItem('dsAircraft', JSON.stringify({ name: 'AW139', tas: 140, burn: 500, reserve: 30, unit: 'L' }));
    const s = flightSummary(f, { off: now - 3600e3, on: now - 60e3, from: 'RKSS', to: 'RKTU' });
    flightSummaryOpen(s);
    const sh = document.querySelector('#ui-sheet[data-id="fsum"]'), txt = sh && sh.textContent;
    await flightSummaryShare('text'); const shared = window.__shared.pop();
    const blob = await flightSummaryImage(s);
    uiSheetClose(); localStorage.removeItem('ftLog'); localStorage.removeItem('dsAircraft');
    return { rows: rows.length, n: r1.rows, pages: r1.pages, pdfPages: pages, head, tail, size: r1.pdf.length, btn, s, txt, shared: shared && shared.text, png: blob && blob.type, pngSize: blob && blob.size };
  });
  t.ok(lp.rows === 21 && lp.n === 21 && lp.pages === 1 && lp.pdfPages === 1, `달마다 고른다(11월 ${lp.rows}회 · ${lp.pages}쪽)`);
  t.ok(lp.head.startsWith('%PDF-1.4') && /%%EOF/.test(lp.tail) && lp.size > 20000 && lp.btn, `PDF 파일 모양 (${Math.round(lp.size / 1024)}KB) · 이·착륙 기록 화면에 단추`);
  t.ok(lp.s.from === 'RKSS' && lp.s.to === 'RKTU' && Math.round(lp.s.min) === 59 && lp.s.fuel && lp.s.fuel.used === 492 && lp.s.avgGs === 63, `비행 요약 — 구간 · 시간 · 연료 어림 · 평균 속도 (${lp.s.fuel && lp.s.fuel.used}L · ${lp.s.avgGs}kt)`);
  t.ok(/RKSS/.test(lp.txt || '') && /62\.4/.test(lp.txt || '') && /\[비행 요약\]/.test(lp.shared || '') && lp.png === 'image/png' && lp.pngSize > 10000, '요약 카드 · 글 공유 · 그림(PNG)');

  // ── 28. 성능 진단 ───────────────────────────────────────────────
  const pf = await page.evaluate(async () => {
    const d0 = drawPFD;
    perfStart(0.05);    // 3초
    gpsMode = true;
    for (let i = 0; i < 3; i++) { lastGpsMs = Date.now(); _gpsLastAcc = 12; await new Promise(r => setTimeout(r, 700)); }
    gpsMode = false;
    await new Promise(r => setTimeout(r, 1200));
    const res = PERF.res || perfStop();
    const sh = document.querySelector('#ui-sheet[data-id="perf"]');
    return { done: !PERF.on, gps: res.gpsN, acc: res.acc, v: res.verdict.length, txt: perfText(res), sheet: sh && sh.textContent, restored: drawPFD === d0 && !drawPFD._perf, fps: res.fps };
  });
  t.ok(pf.done && pf.gps >= 2 && pf.acc === 12 && pf.v >= 3, `성능 진단 — GPS 간격 · 정확도 · 판정 (${pf.gps}번)`);
  t.ok(/\[성능 진단\]/.test(pf.txt) && /멈칫함/.test(pf.sheet || '') && pf.restored && pf.fps >= 0, `결과 시트 · 복사할 글 · 계기 그리기 수는 03-pfd 가 센다(함수를 가로채지 않는다 · ${pf.fps}회/초)`);

  // ── 29. 글자 · 대비 묶음 ─────────────────────────────────────────
  const tx = await page.evaluate(() => {
    dsDisplayOpen();
    const segs = document.querySelectorAll('#ui-sheet[data-id="display"] .txp .ds-seg').length;
    txtPresetSet('big'); const big = { sc: uiScaleGet(), bold: document.body.classList.contains('txt-bold') };
    txtPresetSet('sun'); const sun = { sun: document.body.classList.contains('sun-mode'), sc: uiScaleGet() };
    txtPresetSet('night'); const night = { n: nightMode };
    txtPresetSet('base'); const base = { sc: uiScaleGet(), bold: document.body.classList.contains('txt-bold'), n: nightMode, sun: document.body.classList.contains('sun-mode') };
    uiSheetClose();
    return { segs, big, sun, night, base };
  });
  t.ok(tx.segs === 4 && tx.big.sc === 1.3 && tx.big.bold && tx.sun.sun && tx.night.n, '글자 묶음 — 크게(130% · 굵게) · 햇빛 · 야간');
  t.ok(tx.base.sc === 1 && !tx.base.bold && !tx.base.n && !tx.base.sun, '기본으로 되돌리기');

  // ── 30. 둘러보기 ────────────────────────────────────────────────
  const tr = await page.evaluate(async () => {
    const n = tourStart(); await new Promise(r => setTimeout(r, 500));
    const seen = [];
    for (let k = 0; k < n + 2 && document.getElementById('tour'); k++) {
      const ov = document.getElementById('tour');
      seen.push({ t: ov.querySelector('b').textContent, hole: !!ov.querySelector('.tour-hole') });
      tourNext(); await new Promise(r => setTimeout(r, 800));
    }
    const gone = !document.getElementById('tour');
    return { n, seen, gone };
  });
  t.ok(tr.n >= 7 && tr.seen.length >= tr.n - 1 && tr.seen.filter(s => !s.hole).length <= 1, `둘러보기 ${tr.seen.length}/${tr.n}단계 — 단추를 밝혀 짚는다(접힌 단추는 건너뛴다) (${tr.seen.filter(s => !s.hole).map(s => s.t)})`);
  t.ok(tr.gone, '마치면 사라진다');
}
