// VFR 보고지점 · 회랑 · 초경량 비행구역(UA) · eAIP 자동 갱신(aip.json)
//
// 자료 파일(js/data/vfr-points.js)의 꼴, 지도 레이어 켜고 끄기, 통합 검색, 관제권 진입 전
// '다음 보고지점 · 호출 주파수' 안내, 그리고 수집기(scripts/aip_scrape.py)가 'aip-data' 가지에
// 올린 aip.json 을 받아 내장 자료에 덧씌우는 것을 본다. 바깥 서버는 부르지 않는다 — fetch 를 가로챈다.
export const name = 'VFR 보고지점 · 회랑 · UA · eAIP 갱신';

// 수집기가 내놓는 꼴 그대로(작게)
const AIP = {
  format: 1, published: '2026-11-25', generated: '2026-12-02T03:00:00Z', source: 'aim.koca.go.kr eAIP',
  airac: { eff: '2026-11-25', next: '2026-12-23' },
  asOf: { 'airfield-info': '2026-11-25', runways: '2026-11-25', 'vfr-points': '2026-11-25', 'ua-areas': '2026-11-25' },
  patches: {
    AIRFIELD_INFO: [{ match: { code: 'SS' }, set: { elev: 59, rwy: '14L-32R / 14R-32L', twr: '118.1, 118.05, 240.9', app: '서울APP 119.05, 119.75' } }],
    RUNWAYS: [{ match: { apt: 'RKSS' }, set: { elev: 59, rwys: [{ id: '14L/32R', a: [37.570708, 126.778278], b: [37.547747, 126.807106], w: 45 }] } }],
    VFR_POINTS: [{ match: { id: 'CP-1' }, set: { name: 'Midpoint of Cheongdam Bridge (TEST)' } }],
  },
  add: { VFR_POINTS: [{ id: 'RKTEST-Q', ident: 'Q', name: 'Test Point', apt: 'RKSS', lat: 37.6, lon: 126.9, unit: '김포 TWR', freq: '118.1' }] },
  remove: {},
  replace: { UA_AREAS: [
    { id: 'UA-90', name: 'Testfield', alt: '500 ft AGL/SFC', poly: [[37.0, 127.0], [37.0, 127.05], [36.97, 127.05], [36.97, 127.0]] },
    { id: 'UA-91', name: 'Testcircle', alt: '500 ft AGL/SFC', circle: { c: [36.5, 127.5], r: 1 }, poly: [[36.52, 127.5], [36.5, 127.52], [36.48, 127.5], [36.5, 127.48]] },
  ] },
  status: { ad: 'ok 18/18', enr12: 'ok 48', enr55: 'ok 48' },
};

// mode: 'ok' | '404' | 'bad' | 'old' — aip-data 만 받는다(나머지는 끊는다)
const MOCK = (mode, body) => `(() => {
  const mode = ${JSON.stringify(mode)}, body = ${JSON.stringify(body)};
  window.__aipHits = 0;
  window.fetch = (u) => {
    u = String(u);
    if (!(u.includes('raw.githubusercontent.com') && u.includes('aip-data/aip.json'))) return Promise.reject(new Error('blocked'));
    window.__aipHits++;
    if (mode === '404') return Promise.resolve({ ok: false, status: 404, json: async () => { throw new Error('x'); } });
    if (mode === 'bad') return Promise.resolve({ ok: true, status: 200, json: async () => ({ format: 1, published: '2026-12-30', patches: {} }) });
    if (mode === 'old') return Promise.resolve({ ok: true, status: 200, json: async () => Object.assign({}, body, { published: '2026-10-28',
      patches: { AIRFIELD_INFO: [{ match: { code: 'SS' }, set: { twr: '999.9' } }] } }) });
    return Promise.resolve({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(body)) });
  };
})()`;

export async function run(page, t) {
  // ── 자료 꼴 ────────────────────────────────────────────────────────
  const d = await page.evaluate(() => {
    const ids = new Set(VFR_POINTS.map(p => p.id));
    const badPt = VFR_POINTS.filter(p => !(p.id && Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.lat > 32 && p.lat < 39.5 && p.lon > 124 && p.lon < 132));
    const badCor = VFR_CORRIDORS.filter(c => !(c.via || []).every(v => ids.has(v)) || vfrCorridorPts(c).length < 2);
    const badUa = UA_AREAS.filter(a => !(/^UA-\d+$/.test(a.id) && a.name && typeof a.alt === 'string' && Array.isArray(a.poly) && a.poly.length >= 3 &&
      a.poly.every(q => Array.isArray(q) && q.length === 2 && q[0] > 32 && q[0] < 39.5 && q[1] > 124 && q[1] < 132)));
    const cp1 = VFR_POINTS.find(p => p.id === 'CP-1'), ny = VFR_POINTS.filter(p => p.apt === 'RKNY');
    return { n: VFR_POINTS.length, uniq: ids.size, badPt: badPt.length, badCor: badCor.map(c => c.id), nCor: VFR_CORRIDORS.length,
             nUa: UA_AREAS.length, badUa: badUa.map(a => a.id), cp1: cp1 && [cp1.lat.toFixed(4), cp1.lon.toFixed(4), cp1.freq],
             ny: ny.map(p => p.ident).join(','), hg: VFR_CORRIDORS.some(c => /한강/.test(c.name)),
             ua9: (UA_AREAS.find(a => a.id === 'UA-9') || {}).poly };
  });
  t.ok(d.n >= 90 && d.uniq === d.n && d.badPt === 0, `VFR 보고지점 ${d.n}곳 — id 가 겹치지 않고 좌표가 국내 범위`);
  t.ok(d.nCor >= 7 && d.badCor.length === 0 && d.hg, `VFR 회랑 ${d.nCor}개(한강 회랑 포함) — 모든 경유 지점이 VFR_POINTS 에 있다 ${d.badCor.join(',')}`);
  t.ok(d.nUa >= 40 && d.badUa.length === 0, `UA 비행구역 ${d.nUa}곳 — {id:'UA-n', name, alt, poly:[[lat,lon]…]} 꼴 ${d.badUa.join(',')}`);
  t.eq(JSON.stringify(d.cp1), JSON.stringify(['37.5261', '127.0642', '125.3']), 'CP-1(청담대교) 좌표 · MCRC 호출 주파수(ENR 1.2)');
  t.eq(d.ny, 'N,W,P,E,K,D,C,I,G', '양양 VFR 보고지점 9곳(AD 2 표)');
  t.ok(d.ua9 && d.ua9.length === 4 && d.ua9[0][0] === 37.502778, 'UA-9 양평은 AIP 경계 네 점 그대로');

  // ── 지도 레이어 ────────────────────────────────────────────────────
  const ly = await page.evaluate(() => {
    leafMap.setView([37.53, 126.95], 11, { animate: false });
    vfrToggle(true);
    const cnt = () => { let m = 0, l = 0; if (_vfrGroup) _vfrGroup.eachLayer(x => { if (x._vfr) m++; if (x._vfrCor) l++; }); return { m, l }; };
    const on = cnt();
    const pop = vfrPopupHtml(VFR_POINTS.find(p => p.id === 'RKNY-E'));
    const row = _lyPanelRows();
    vfrToggle(false);
    const off = { grp: !!_vfrGroup, saved: localStorage.getItem('vfrOn') };
    vfrToggle(true);
    leafMap.setView([37.53, 126.95], 6, { animate: false }); leafMap.fire('zoomend');
    const far = !!_vfrGroup;
    leafMap.setView([37.53, 126.95], 11, { animate: false }); leafMap.fire('zoomend');
    return { on, pop, row: /VFR 보고지점 · 회랑/.test(row), off, far, back: !!_vfrGroup,
             yp1: (() => { let n = 0; _vfrGroup.eachLayer(x => { if (x._vfr && x._vfr.id === 'YP-1') n++; }); return n; })() };
  });
  t.ok(ly.on.m >= 90 && ly.on.l >= 7, `레이어를 켜면 보고지점 ${ly.on.m}개 · 회랑 ${ly.on.l}개를 그린다`);
  t.eq(ly.yp1, 0, '같은 자리의 다른 이름(YP-1 = CP-1)은 한 번만 그린다');
  t.ok(/Naksan beach/.test(ly.pop) && /양양 TWR 118\.85/.test(ly.pop) && /D→/.test(ly.pop), '보고지점 팝업 — 지물 이름 · 호출 기관 · 주파수 · D→');
  t.ok(ly.row, '지도 AWY 패널 레이어 목록에 VFR 보고지점 · 회랑 줄');
  t.ok(!ly.off.grp && ly.off.saved === '0', '끄면 걷히고 기기에 남는다');
  t.ok(!ly.far && ly.back, '멀리서(줌 8 미만)는 그리지 않고, 다가가면 다시');

  // ── 통합 검색 ─────────────────────────────────────────────────────
  const se = await page.evaluate(() => {
    _idIdx = null;
    const a = identSearch('CP-12', 3)[0], b = identSearch('NAKSAN', 3)[0], r = identResolve('RKNY-K');
    const html = identSuggestHtml('CP-1');
    return { a: a && [a.kind, a.ident], b: b && [b.kind, b.ident], r: r && r.kind, html: /VFR 보고지점/.test(html) };
  });
  t.eq(JSON.stringify(se.a), JSON.stringify(['vrp', 'CP-12']), 'CP-12 를 치면 VFR 보고지점으로 찾는다');
  t.eq(JSON.stringify(se.b), JSON.stringify(['vrp', 'RKNY-E']), '지물 이름(Naksan)으로도 찾는다');
  t.ok(se.r === 'vrp' && se.html, 'Enter 로 바로 넣기 · 후보 목록에 \'VFR 보고지점\' 표시');

  // ── 관제권 진입 전 안내 ─────────────────────────────────────────────
  const g = await page.evaluate(() => {
    // 양양 관제권(5NM) 서쪽 8NM 에서 동쪽으로 90kt — 2분 뒤 관제권. 앞쪽 가장 가까운 지점은 N(4.7NM)
    const r1 = vfrGuideCalc(38.0614, 128.50, 90, 90);
    const r2 = vfrGuideCalc(38.0614, 128.50, 270, 90);          // 반대로 — 안내 없음
    const r3 = vfrGuideCalc(38.0614, 128.67, 90, 90);           // 이미 관제권 안 — 안내 없음
    const r4 = vfrGuideCalc(38.0614, 128.50, 90, 0);            // 멈춰 있음
    // 김포 — 비행장 이름이 붙은 지점이 없으면 둘레의 지점(인천 표의 K · P73 CP 등)
    const r5 = vfrGuideCalc(37.40, 126.62, 45, 120);
    // 날 때 — 토스트 한 번 · 상태 칩
    const toasts = []; const ot = uiToast; uiToast = (m) => { toasts.push(m); };
    const keep = { lat: S.lat, lon: S.lon, hdg: S.hdg, running: S.running };
    const gs0 = _flGsKt;
    try {
      S.lat = 38.0614; S.lon = 128.50; S.hdg = 90; S.running = true;
      _flGsKt = () => 90;
      vfrGuideTick(); vfrGuideTick();
    } finally { _flGsKt = gs0; }
    const chip = appCollect('status:chips').join('');
    uiToast = ot;
    Object.assign(S, keep); vfrGuideTick();
    return { r1, r2, r3, r4, r5: r5 && { icao: r5.icao, pt: r5.point && r5.point.id, freq: r5.freq }, toasts, chip, txt: vfrGuideText(r1), after: vfrGuide };
  });
  t.ok(g.r1 && g.r1.icao === 'RKNY' && g.r1.inMin === 2, `관제권 2분 앞을 알아챈다 (${g.r1 && g.r1.ctr})`);
  t.ok(g.r1 && g.r1.point && g.r1.point.ident === 'N', `가는 쪽(±70°)의 가장 가까운 보고지점 — N (${g.r1 && g.r1.point && g.r1.point.ident})`);
  t.ok(g.r1 && g.r1.unit === '양양 TWR' && g.r1.freq === '118.85', `호출 주파수 — ${g.r1 && g.r1.unit} ${g.r1 && g.r1.freq}`);
  t.ok(!g.r2 && !g.r3 && !g.r4, '멀어지거나 · 이미 안이거나 · 멈춰 있으면 안내하지 않는다');
  t.ok(g.r5 && g.r5.icao && g.r5.pt, `보고지점이 따로 없는 관제권은 둘레 지점으로 (${g.r5 && g.r5.icao} → ${g.r5 && g.r5.pt})`);
  t.ok(g.toasts.length === 1 && /양양\(RKNY\) 관제권 2분 앞/.test(g.toasts[0]) && /다음 보고지점 N /.test(g.toasts[0]) && /118\.85/.test(g.toasts[0]),
    `토스트는 한 번만 — ${g.toasts[0] || '(없음)'}`);
  t.ok(/🧭 N /.test(g.chip) && /vfrGuideTap/.test(g.chip), '상태 칩에 다음 보고지점 · 주파수(누르면 메모)');
  t.ok(!g.after, '안내 조건이 끝나면 칩도 사라진다');

  // ── eAIP 자동 갱신(aip.json) ──────────────────────────────────────
  await page.evaluate(m => eval(m), MOCK('ok', AIP));
  const up = await page.evaluate(async () => {
    const ss = AIRFIELD_INFO.find(a => a.code === 'SS'), rw = RUNWAYS.find(r => r.apt === 'RKSS');
    const before = { rwy: ss.rwy, asof: dataValidity().sets.find(s => s.file === 'airfield-info') };
    await aipUpdFetch(true);
    _idIdx = null;
    const v = dataValidity().sets;
    setSolo('cdu'); switchMode('DATAV');
    return {
      before, rwy: ss.rwy, twr: ss.twr, rwN: rw.rwys.length, rwId: rw.rwys[0].id,
      ua: UA_AREAS.map(a => a.id).join(','), cp1: VFR_POINTS.find(p => p.id === 'CP-1').name,
      added: !!VFR_POINTS.find(p => p.id === 'RKTEST-Q'), found: (identResolve('RKTEST-Q') || {}).kind,
      asof: v.find(s => s.file === 'airfield-info'), rwyAsof: v.find(s => s.file === 'runways').asOf,
      uaAsof: v.find(s => s.file === 'ua-areas').asOf,
      saved: !!localStorage.getItem('aipUpd'), scr: document.getElementById('mainContentArea').innerText,
      hits: window.__aipHits,
    };
  });
  t.ok(up.before.asof.warn && /지남/.test(up.before.asof.note), `받기 전 — 2022-01 자료라 '지남' 경고 (${up.before.asof.note})`);
  t.ok(up.rwy === '14L-32R / 14R-32L' && up.twr === '118.1, 118.05, 240.9', `aip.json 이 주파수 · 활주로를 고친다 (${up.rwy})`);
  t.ok(up.rwN === 1 && up.rwId === '14L/32R', '활주로 좌표(RUNWAYS)도 AIP 시단 좌표로');
  t.eq(up.ua, 'UA-90,UA-91', 'UA_AREAS 는 받은 판으로 통째로 바뀐다(replace)');
  t.ok(/TEST/.test(up.cp1) && up.added && up.found === 'vrp', 'VFR 보고지점 — 있는 것은 고치고 · 없는 것은 더하고 · 바로 검색된다');
  t.ok(up.asof.asOf === '2026-11-25' && !up.asof.warn && up.rwyAsof === '2026-11-25' && up.uaAsof === '2026-11-25',
    `자료 유효기간 화면의 기준일이 AIRAC 판으로 (${up.asof.asOf} · ${up.asof.src})`);
  t.ok(up.saved && /eAIP 자동 갱신 AIRAC 2026-11-25 판/.test(up.scr) && /다음 판 2026-12-23/.test(up.scr), '받은 판 · 다음 판을 자료 화면에 보이고 기기에 둔다');

  // 손으로 고친 data/updates.json 이 eAIP 위에 얹힌다
  const ov = await page.evaluate(() => {
    const ss = AIRFIELD_INFO.find(a => a.code === 'SS');
    dataUpd = { format: 1, published: '2026-12-01', asOf: {}, patches: { AIRFIELD_INFO: [{ match: { code: 'SS' }, set: { twr: '118.15' } }] }, add: {}, remove: {} };
    aipUpdApply(aipUpd);
    const r = ss.twr;
    dataUpd = null; aipUpdApply(aipUpd);
    return { r, back: ss.twr };
  });
  t.ok(ov.r === '118.15' && ov.back === '118.1, 118.05, 240.9', '손으로 고친 갱신(updates.json)이 eAIP 자동 갱신보다 이긴다');

  // 못 받거나 · 이상하거나 · 옛 판이면 앞 자료를 덮지 않는다
  for (const mode of ['404', 'bad', 'old']) {
    await page.evaluate(m => eval(m), MOCK(mode, AIP));
    const r = await page.evaluate(async () => {
      const keep = localStorage.getItem('aipUpd');
      const toasts = []; const ot = uiToast; uiToast = (m, k) => { toasts.push([m, k]); };
      const u = await aipUpdFetch(true);
      uiToast = ot;
      return { u, same: localStorage.getItem('aipUpd') === keep, pub: aipUpd && aipUpd.published,
               twr: AIRFIELD_INFO.find(a => a.code === 'SS').twr, toast: toasts[0], hits: window.__aipHits };
    });
    // 못 받으면(404) 이 저장소 → 개발판(Map) 두 곳을 차례로 본다(js/00-app.js relayFetch). 받아졌으면 한 번.
    t.ok(r.hits === (mode === '404' ? 2 : 1) && r.u === null && r.same && r.pub === '2026-11-25' && r.twr === '118.1, 118.05, 240.9' && r.toast && r.toast[1] === 'warn',
      `${mode === '404' ? '못 받으면' : mode === 'bad' ? '꼴이 이상하면' : '옛 판이면'} 앞 자료를 그대로 쓰고 알린다`);
  }

  // 다시 켜도(새로 불러도) 기기에 받아 둔 eAIP 자료가 먼저 적용된다
  const boot = await page.evaluate(() => {
    const rec = JSON.parse(localStorage.getItem('aipUpd'));
    const ok = aipUpdValid(rec.u) && !aipUpdValid({ format: 1, published: 'x', patches: { AIRFIELD_INFO: [{}] } }) && !aipUpdValid(null);
    localStorage.removeItem('aipUpd');
    return ok;
  });
  t.ok(boot, '받아 둔 것이 쓸 만한지 따진다(판 날짜 · 비행장 갱신이 있어야)');
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' / ')}`);
}
