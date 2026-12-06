// 임무 도구(32-mission) — PNR · ETP, 수색 패턴(IAMSAR), 그리고 기체 종류(헬기 · 고정익)에 맞는 VFR 보고지점 고도
//
// 셈은 손으로 풀 수 있는 값으로 맞춘다.
//  · 바람 없이 TAS 100kt · 쓸 수 있는 시간 60분 → PNR 은 50NM(나가 30분 + 돌아와 30분)
//  · 맞바람 20kt(나갈 때 80kt · 돌아올 때 120kt) → d/80 + d/120 = 1시간 → 48NM(나간 시간 36분)
//  · ETP — 바람 없으면 100NM 경로의 가운데(50NM), 맞바람 20kt 면 d/120 = (100−d)/80 → 60NM
export const name = '임무 도구 — PNR · ETP · 수색 패턴 · 기체 종류 고도';

export async function run(page, t) {
  // ── PNR · ETP 셈 ────────────────────────────────────────────────
  const r = await page.evaluate(() => {
    const home = { ident: 'H', lat: 35, lon: 128 };
    const p100 = destPoint(35, 128, 0, 100);
    const wps = [home, { ident: 'D', lat: p100[0], lon: p100[1] }];
    const fuel = { fob: 90, burn: 60, reserveMin: 30, unit: 'L' };      // 쓸 수 있는 시간 60분
    const calm = pnrCalc({ wps, from: null, tas: 100, wind: null, fuel });
    const head = pnrCalc({ wps, from: null, tas: 100, wind: { dir: 0, kt: 20 }, fuel });   // 북쪽에서 부는 바람 — 북행 맞바람
    const lots = pnrCalc({ wps, from: null, tas: 100, wind: null, fuel: { fob: 1000, burn: 60, reserveMin: 30, unit: 'L' } });
    const none = pnrCalc({ wps, from: null, tas: 100, wind: null, fuel: { fob: 20, burn: 60, reserveMin: 30, unit: 'L' } });
    // 날고 있는 중 — 이미 70NM 나가 있으면 돌아올 연료(예비 포함)가 모자란다
    const p70 = destPoint(35, 128, 0, 70);
    const live = pnrCalc({ wps, from: { lat: p70[0], lon: p70[1], awp: 1 }, tas: 100, wind: null, fuel: { fob: 70, burn: 60, reserveMin: 30, unit: 'L' } });
    // 순찰(출발지로 돌아오는 경로)에는 ETP 가 없다
    const loop = pnrCalc({ wps: [home, wps[1], home], from: null, tas: 100, wind: null, fuel });
    const noFuel = pnrCalc({ wps, from: null, tas: 100, wind: null, fuel: null });
    const pD = calm.pnr ? distance(35, 128, calm.pnr.lat, calm.pnr.lon) : -1;
    return {
      calm: calm.pnr && [calm.pnr.nm, calm.pnr.min, calm.pnr.backMin, pD], calmE: calm.E,
      head: head.pnr && [head.pnr.nm, head.pnr.min, head.pnr.backMin],
      etpCalm: calm.etp && [calm.etp.nm, calm.etp.toMin], etpHead: head.etp && head.etp.nm,
      lots: [lots.allOk, !!lots.pnr], none: none.beyond, live: [live.live, live.beyond],
      loopEtp: loop.etp, noFuel, txt: pnrText(calm), txtLive: pnrText(live), txtOk: pnrText(lots),
    };
  });
  t.ok(r.calm && Math.abs(r.calm[0] - 50) < 0.05 && Math.abs(r.calm[1] - 30) < 0.1 && Math.abs(r.calm[2] - 30) < 0.1,
    `바람 없이 PNR 50NM · 30분 · 돌아오기 30분 (${r.calm && r.calm.map(v => v.toFixed(2)).join(' / ')})`);
  t.ok(r.calm && Math.abs(r.calm[3] - 50) < 0.05, 'PNR 표는 경로 위 50NM 자리에 선다');
  t.ok(Math.abs(r.calmE - 60) < 1e-6, '쓸 수 있는 시간 = (실린 양 − 예비) ÷ 소모');
  t.ok(r.head && Math.abs(r.head[0] - 48) < 0.05 && Math.abs(r.head[1] - 36) < 0.1 && Math.abs(r.head[2] - 24) < 0.1,
    `맞바람 20kt — PNR 48NM · 나가 36분 · 돌아와 24분 (${r.head && r.head.map(v => v.toFixed(2)).join(' / ')})`);
  t.ok(r.etpCalm && Math.abs(r.etpCalm[0] - 50) < 0.05 && Math.abs(r.etpCalm[1] - 30) < 0.1, `ETP — 바람 없으면 가운데 (${r.etpCalm})`);
  t.ok(r.etpHead && Math.abs(r.etpHead - 60) < 0.05, `ETP — 맞바람이면 도착지 쪽으로 밀린다 60NM (${r.etpHead})`);
  t.ok(r.lots[0] && !r.lots[1], '연료가 넉넉하면 PNR 없음(경로 어디서든 돌아올 수 있다)');
  t.ok(r.none, '예비보다 적게 실리면 출발부터 PNR 을 지난 것');
  t.ok(r.live[0] && r.live[1], '날고 있는 중 — 지금 자리에서 다시 셈해 이미 지났음을 안다');
  t.eq(r.loopEtp, null, '출발지로 돌아오는 순찰 경로에는 ETP 가 없다');
  t.eq(r.noFuel, null, '연료를 넣지 않으면 셈하지 않는다');
  t.ok(/^PNR 출발 후 0:30 · 50/.test(r.txt) && /ETP 출발 후 50/.test(r.txt), `한 줄 글 (${r.txt})`);
  t.ok(/이미 PNR 을 지났습니다/.test(r.txtLive) && /PNR 없음/.test(r.txtOk), '지났을 때 · 없을 때 글');

  // ── 지도 표 · PLAN 요약 줄 · 브리핑 ───────────────────────────────
  const m = await page.evaluate(() => {
    const keepKt = localStorage.getItem('fplPlanKt'), keepW = localStorage.getItem('fplWind');
    localStorage.setItem('fplPlanKt', '100'); localStorage.removeItem('fplWind');
    localStorage.setItem('fplFuel', JSON.stringify({ fob: 90, burn: 60, reserveMin: 30, unit: 'L' }));
    const p100 = destPoint(35, 128, 0, 100);
    S.wps = [{ ident: 'H', lat: 35, lon: 128 }, { ident: 'D', lat: p100[0], lon: p100[1] }]; S.awp = 1;
    updateWpMarkers(); appEmit('route:changed');
    const marks = []; if (_msLayer) _msLayer.eachLayer(l => marks.push(l._ms));
    setSolo('plan'); fpGo('LIST');
    const row = document.querySelector('#fp-content-area .ms-sum');
    const rowTxt = row ? row.innerText : '', after = row ? row.previousElementSibling.classList.contains('fp-sum2') : false;
    pnrInfo();
    const sheet = (document.querySelector('#ui-sheet[data-id="pnr"] .sh-body') || {}).innerText || '';
    uiSheetClose();
    const brief = briefText(briefData());
    // 층 끄기 — 표가 사라진다
    msToggle(false); const off = !_msLayer; msToggle(true); const on = !!_msLayer;
    const rows = appCollect('layers:rows').join('');
    if (keepKt == null) localStorage.removeItem('fplPlanKt'); else localStorage.setItem('fplPlanKt', keepKt);
    if (keepW != null) localStorage.setItem('fplWind', keepW);
    return { marks, rowTxt, after, sheet, brief, off, on, row: /msToggle/.test(rows) };
  });
  t.eq(m.marks.sort().join(','), 'ETP,PNR', '지도에 PNR · ETP 표');
  t.ok(/PNR 출발 후 0:30/.test(m.rowTxt) && m.after, `PLAN 요약(계획 바람 · 연료 줄) 아래 한 줄 (${m.rowTxt})`);
  t.ok(/쓸 수 있는 시간 1:00/.test(m.sheet) && /계획 TAS 100kt/.test(m.sheet), '누르면 셈한 바탕을 보인다');
  t.ok(/PNR 출발 후 0:30/.test(m.brief), '브리핑 글에도 PNR · ETP');
  t.ok(m.off && m.on && m.row, 'INFO 창 레이어 줄에서 켜고 끈다');

  // ── 수색 패턴 ────────────────────────────────────────────────────
  const s = await page.evaluate(() => {
    const D = { lat: 35, lon: 128 };
    const legs = pts => pts.slice(1).map((p, i) => [distance(pts[i].lat, pts[i].lon, p.lat, p.lon), bearing(pts[i].lat, pts[i].lon, p.lat, p.lon)]);
    const ss = sarPattern('SS', D, { crsT: 0, s: 1, n: 6 });
    const vs = sarPattern('VS', D, { crsT: 0, r: 2 });
    const ps = sarPattern('PS', D, { crsT: 90, s: 2, len: 10, n: 4 });
    const cs = sarPattern('CS', D, { crsT: 0, s: 1, len: 6, n: 3 });
    const mean = pts => ({ lat: pts.reduce((a, p) => a + p.lat, 0) / pts.length, lon: pts.reduce((a, p) => a + p.lon, 0) / pts.length });
    const psC = mean(ps);
    return {
      ss: legs(ss).map(([d, b]) => [+d.toFixed(2), Math.round(b) % 360]), ssId: ss[0].ident,
      vsN: vs.length, vsEnd: distance(vs[0].lat, vs[0].lon, vs[vs.length - 1].lat, vs[vs.length - 1].lon),
      vsR: [1, 2, 4, 5, 7, 8].map(i => +distance(35, 128, vs[i].lat, vs[i].lon).toFixed(2)),
      vsTri: +distance(vs[1].lat, vs[1].lon, vs[2].lat, vs[2].lon).toFixed(2),
      psN: ps.length, psLegs: legs(ps).map(([d, b]) => [+d.toFixed(2), Math.round(b) % 360]),
      psCenter: +distance(35, 128, psC.lat, psC.lon).toFixed(3),
      csLegs: legs(cs).map(([d, b]) => [+d.toFixed(2), Math.round(b) % 360]),
      st: sarStats(ss),
    };
  });
  t.eq(JSON.stringify(s.ss.map(x => x[0])), '[1,1,2,2,3,3]', '확대 사각 — S · S · 2S · 2S · 3S · 3S');
  t.eq(JSON.stringify(s.ss.map(x => x[1])), '[0,90,180,270,0,90]', '확대 사각 — 90° 씩 오른쪽');
  t.eq(s.ssId, 'DATUM', '데이텀에서 시작');
  t.ok(s.vsN === 10 && s.vsEnd < 0.01, `섹터 — 10개 지점 · 데이텀으로 돌아와 끝난다 (${s.vsN})`);
  t.ok(s.vsR.every(v => Math.abs(v - 2) < 0.01) && Math.abs(s.vsTri - 2) < 0.01, `섹터 — 반경 R 의 정삼각형 셋 (${s.vsR} · ${s.vsTri})`);
  t.eq(s.psN, 8, '평행 — 줄 4개 = 지점 8개');
  t.ok(s.psLegs.filter((x, i) => i % 2 === 0).every(x => Math.abs(x[0] - 10) < 0.01 && (x[1] === 90 || x[1] === 270)),
    `평행 — 줄은 첫 방향과 나란히 10NM (${JSON.stringify(s.psLegs)})`);
  t.ok(s.psLegs.filter((x, i) => i % 2 === 1).every(x => Math.abs(x[0] - 2) < 0.01 && x[1] === 180), '평행 — 줄 사이 S 만큼 오른쪽(첫 방향 +90°)으로');
  t.ok(s.psCenter < 0.05, `평행 — 데이텀이 네모 가운데 (${s.psCenter}NM)`);
  t.ok(s.csLegs.filter((x, i) => i % 2 === 0).every(x => Math.abs(x[0] - 6) < 0.01 && (x[1] === 90 || x[1] === 270)) &&
    s.csLegs.filter((x, i) => i % 2 === 1).every(x => x[1] === 0), `크리핑 라인 — 첫 방향(북)으로 나아가며 직각으로 오간다 (${JSON.stringify(s.csLegs)})`);
  t.ok(Math.abs(s.st.nm - 12) < 0.05, `패턴 길이 12NM (${s.st.nm.toFixed(2)})`);

  // ── 수색 창 · PLAN 에 넣기 · 길게 누르기 단추 ───────────────────────
  const a = await page.evaluate(async () => {
    S.wps = [{ ident: 'X', lat: 34, lon: 127 }]; S.awp = -1;
    window.fetch = () => Promise.reject(new TypeError('offline'));
    mapLongPressAt(35, 128);
    const btn = document.querySelector('.map-lp-sar');
    const has = !!btn; if (btn) btn.click();
    const open = uiSheetIsOpen('sar'), prev = !!_sarPrev;
    sarSet('kind', 'VS'); sarSet('r', '3');
    const vsForm = !!document.getElementById('sar-r') && !document.getElementById('sar-s');
    sarSet('kind', 'SS'); sarSet('s', '0.5'); sarSet('n', '4'); sarSet('crs', '0');
    const keep = uiConfirm; uiConfirm = async () => true;
    try { await sarApply('replace'); } finally { uiConfirm = keep; }
    const after = S.wps.map(w => w.ident).join(','), closed = !uiSheetIsOpen('sar') && !_sarPrev;
    sarOpen(); await sarApply('append');
    const twice = S.wps.map(w => w.ident);
    delete window.fetch; S.wps = []; S.awp = -1; updateWpMarkers(); appEmit('route:changed');
    return { has, open, prev, vsForm, after, closed, twice };
  });
  t.ok(a.has && a.open && a.prev, '지도를 길게 눌러 "수색 패턴" — 창이 열리고 미리 보기가 그려진다');
  t.ok(a.vsForm, '섹터를 고르면 반경 칸만');
  t.eq(a.after, 'DATUM,SS1,SS2,SS3,SS4', 'PLAN 을 패턴으로 바꾼다(묻고 나서)');
  t.ok(a.closed, '넣으면 창 · 미리 보기를 걷는다');
  t.ok(a.twice.length === 10 && new Set(a.twice).size === 10 && a.twice[5] === 'DATUM.2', `뒤에 붙이면 같은 이름에 번호를 붙인다 (${a.twice.join(',')})`);

  // ── 기체 종류에 맞는 VFR 보고지점 고도 ──────────────────────────────
  const v = await page.evaluate(async () => {
    const P = id => VFR_POINTS.find(p => p.id === id);
    const out = {
      thH: vfrAltFor(P('RKTH-C'), 'heli'), thF: vfrAltFor(P('RKTH-C'), 'fixed'),
      pkIn: vfrAltFor(P('RKPK-C'), 'heli'), pkOut: vfrAltFor(P('RKPK-C'), 'heli', 'out'),
      nwF: vfrAltFor(P('RKNW-E'), 'fixed'), nwH: vfrAltFor(P('RKNW-E'), 'heli'),
      pcH: vfrAltFor(P('RKPC-T'), 'heli'), pcF: vfrAltFor(P('RKPC-T'), 'fixed'),
      plain: vfrAltFor(P('RKPK-A'), 'fixed'),
    };
    const keep = uiPrompt;
    localStorage.removeItem('dsAircraft');
    out.def = dsAircraft().kind;
    uiPrompt = async () => 'C208 / 150 / 300 / 45 / L / 고정익';
    try { await dsAircraftEdit(); } finally { uiPrompt = keep; }
    out.fixed = dsAircraft().kind;
    out.pop = vfrPopupHtml(P('RKTH-C'));
    uiPrompt = async () => 'C208 / 150 / 300 / 45 / L';         // 종류를 빼면 앞 값 그대로
    try { await dsAircraftEdit(); } finally { uiPrompt = keep; }
    out.kept = dsAircraft().kind;
    localStorage.removeItem('dsAircraft'); localStorage.removeItem('fplPlanKt');
    out.popH = vfrPopupHtml(P('RKTH-C'));
    return out;
  });
  t.ok(v.thH === '1 500 ft' && v.thF === '2 500 ft', `포항(RKTH-C) — 헬기 1 500 · 고정익 2 500 (${v.thH} / ${v.thF})`);
  t.ok(v.pkIn === '2 500 ft' && v.pkOut === '3 500 ft', '김해(RKPK-C) — 들어갈 때 · 나갈 때');
  t.ok(v.nwF === '' && v.nwH === '1 500 ft', '헬기 고도만 적힌 곳 — 고정익에는 정해진 값이 없다');
  t.ok(/^At or below 500 ft AMSL$/.test(v.pcH) && /^At or below 1 000 ft AMSL$/.test(v.pcF), '제주(RKPC-T) — 종류마다');
  t.eq(v.plain, '1 500 ft', '종류 구분이 없는 고도는 그대로');
  t.ok(v.def === 'heli' && v.fixed === 'fixed' && v.kept === 'fixed', '내 기체 — 기본 헬기 · 고정익으로 바꾸기 · 빼면 앞 값 그대로');
  t.ok(/고도 <b>2 500 ft<\/b>/.test(v.pop) && /고정익 기준/.test(v.pop), '팝업 — 내 기체(고정익) 쪽 고도를 앞에');
  t.ok(/고도 <b>1 500 ft<\/b>/.test(v.popH) && /헬기 기준/.test(v.popH), '팝업 — 헬기면 헬기 고도');
}
