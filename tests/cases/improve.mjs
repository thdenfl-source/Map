// 개선 묶음 — 이벤트 · 주기 작업 · PLAN 가볍게 · GPS 고도 · 휘는 길 내다보기 · 통과형 지점 ·
// 통합 검색 · 저장 한도 · 자료 갱신 · 단위 · 새 기능 안내 · 색 말고도 · 바깥 차단
export const name = '개선(이벤트·고도·검색·자료·안내)';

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
    const shownV = v, slowF = f;
    gpsMode = true; lastGpsMs = Date.now();
    const f0 = f;
    await new Promise(r => setTimeout(r, 900));
    gpsMode = false;
    return { n: names.length, names, hiddenV, shownV, slowF, fastF: f - f0 };
  });
  t.ok(sc.n >= 25 && ['taws', 'gpsSeq', 'obstAlert', 'turnAlert', 'mapStatus', 'clock'].every(n => sc.names.includes(n)), `흩어진 주기 작업이 한 박자로 (${sc.n}개)`);
  t.ok(sc.hiddenV === 0 && sc.shownV >= 3, `화면 그리기는 앱이 화면 뒤에 있으면 쉰다 (${sc.hiddenV} → ${sc.shownV})`);
  t.ok(sc.slowF <= 1 && sc.fastF >= 3, `날 때 일은 날지 않으면 느리게 (${sc.slowF} → 날 때 ${sc.fastF})`);

  // ── PLAN 가볍게 — 긴 계획은 화면이 쉴 때 셈한다 ─────────────────────
  const pl = await page.evaluate(async () => {
    localStorage.setItem('fplCruiseFt', '2500');
    S.wps = []; for (let k = 0; k < 12; k++) S.wps.push({ ident: 'P' + k, lat: 36.3 + k * 0.03, lon: 127.9 + (k % 2) * 0.05 });
    S.awp = 1; updateWpMarkers(); _legMemo.clear();
    setSolo('plan');
    const t0 = performance.now(); fpGo('LIST'); const ms = performance.now() - t0;
    const calc0 = document.querySelectorAll('.fp-alt.calc').length;
    await new Promise(r => setTimeout(r, 1500));
    const calc1 = document.querySelectorAll('.fp-alt.calc').length, done = document.querySelectorAll('.fp-alt:not(.calc)').length;
    fpRender(); await new Promise(r => setTimeout(r, 1500));     // 표고 타일이 다 온 뒤의 셈
    const t1 = performance.now(); fpRender(); const ms2 = performance.now() - t1;
    const calc2 = document.querySelectorAll('.fp-alt.calc').length;
    localStorage.removeItem('fplCruiseFt');
    return { ms, calc0, calc1, done, ms2, calc2, sum: document.querySelector('.fp-altsum')?.innerText || '' };
  });
  t.ok(pl.calc0 >= 8, `긴 계획은 먼저 그리고(셈하는 중 ${pl.calc0}구간) …`);
  t.ok(pl.calc1 === 0 && pl.done === 11, `… 화면이 쉴 때 한 구간씩 채운다 (${pl.done}/11)`);
  t.ok(pl.calc2 === 0, `다시 그릴 때는 셈해 둔 것을 쓴다 (${pl.ms2.toFixed(0)}ms)`);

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
    S.wps = [{ ident: 'A', lat: 36.40, lon: 127.90 }, { ident: 'B', lat: 36.50, lon: 128.05, legAlt: 500 }]; S.awp = 1;
    legCheck(1); await new Promise(r => setTimeout(r, 1200)); _legMemo.clear();
    const c = legCheck(1);
    const row = legRowHtml(1);
    const lbl = msaLabelHtml(1800, '');
    const asp = _aspcFmtFt(6000);
    const dist = uDistC(1.8);
    setUnit('alt', 'ft'); setUnit('dist', 'NM');
    return { msgs: c.msgs.join(' / '), row, lbl, asp, dist };
  });
  t.ok(/지형 여유 52m/.test(un.msgs) && /MSA 518m 아래/.test(un.msgs), `m 로 두면 판정 글도 m (${un.msgs})`);
  t.ok(/152m/.test(un.row) && /550/.test(un.lbl) && un.asp === '1,829m' && un.dist === '3.3km', `구간 고도 · MSA 격자 · 공역 높이 · 거리 (${un.asp} · ${un.dist})`);

  // ── 새 기능 안내 ────────────────────────────────────────────────
  const tp = await page.evaluate(async () => {
    localStorage.removeItem('tipSeen'); tipsForce = true;
    S.wps = [{ ident: 'A', lat: 36.40, lon: 127.90 }, { ident: 'B', lat: 36.50, lon: 128.05 }]; S.awp = 1;
    setSolo('plan'); fpGo('LIST');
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
  t.ok(/구간마다 계획 고도/.test(tp.txt) && tp.seen.includes('legalt'), `처음 보는 기능 곁에 말풍선 (${tp.txt.split('\n')[0]})`);
  t.ok(tp.closed && /브리핑/.test(tp.next), '닫으면 다음 것은 그다음에, 본 것은 다시 띄우지 않는다');
  t.ok(tp.reset === null && !tp.auto, 'Setting 에서 다시 보기 · 자동 검사 중에는 띄우지 않는다');

  // ── 색만으로 가르지 않기 ─────────────────────────────────────────
  const nc = await page.evaluate(() => {
    _fpWx.RKSS = Object.assign({ raw: 'RKSS 010000Z 32025G35KT 3000 BR BKN008', t: Date.now() }, metarParse('RKSS 010000Z 32025G35KT 3000 BR BKN008'));
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKTU', lat: 36.7166, lon: 127.499, legAlt: 300 }]; S.awp = 1;
    const mini = fpWxMini();
    setSolo('cdu'); switchMode('BRIEF');
    const cells = [...document.querySelectorAll('.br-cell i')].map(i => i.textContent).join('');
    _legMemo.clear();
    return { mini, cells, badge: legRowHtml(1) };
  });
  t.ok(/wx-MVFR/.test(nc.mini), '기상 점은 등급마다 모양이 다르다');
  t.ok(/✖/.test(nc.cells) && /[✓▲–]/.test(nc.cells), `브리핑 신호등에 기호 (${nc.cells})`);
  // 화면에서는 모양 아이콘 + 글자(문제 = 세모 · 주의 = 동그라미 !) — 16-iconui · 13-legalt legLvHtml
  t.ok(/data-ic="warn"[^]*문제|data-ic="caution"[^]*주의/.test(nc.badge), '구간 판정도 모양과 글자로');

  t.eq((page.errors || []).length, 0, `페이지 오류 없음 (${(page.errors || []).slice(0, 2).join(' | ')})`);
  await page.evaluate(() => { S.wps = []; S.awp = -1; updateWpMarkers(); delete window.fetch; localStorage.removeItem('tpFolders'); });
}
