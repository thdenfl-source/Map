// AIP 장애물(data/aip-obstacles.js) — ENR 5.4 · AD 2.10 의 공식 장애물을 OSM 장애물과 함께
//
// 자료 꼴, 지도 기호(줌 9 부터 · 등화 빛살 · 꼭대기 해발 이름표), 전방 장애물 여유(지형 없이 꼭대기 해발로),
// MSA, OSM 같은 것 빼기, 경로 단면 · 브리핑, 자동 갱신(replace)으로 통째로 바뀌기.
export const name = 'AIP 장애물 — ENR 5.4 · AD 2.10';

export async function run(page, t) {
  // ── 자료 꼴 ───────────────────────────────────────────────────────
  const d = await page.evaluate(() => {
    const bad = AIP_OBST.filter(a => !(Array.isArray(a) && a.length === 8 && a[0] > 32 && a[0] < 39.5 && a[1] > 124 && a[1] < 132 &&
      (Number.isFinite(a[2]) || Number.isFinite(a[3])) && (a[7] === 'E' || /^RK[A-Z]{2}$/.test(a[7]))));
    const kinds = [...new Set(AIP_OBST.map(a => a[4]))].sort().join('');
    const o = hzAipObst();
    return { n: AIP_OBST.length, bad: bad.length, kinds, nObj: o.length, first: o[0], asOf: AIP_OBST_ASOF,
             enr: AIP_OBST.filter(a => a[7] === 'E').length, ad: AIP_OBST.filter(a => a[7] !== 'E').length };
  });
  t.ok(d.n > 1000 && d.bad === 0, `AIP 장애물 ${d.n}곳(ENR 5.4 ${d.enr} · AD 2.10 ${d.ad}) — 좌표 국내 · 꼭대기나 높이 중 하나는 있다`);
  t.eq(d.kinds, 'ABCGKMPTW', '종류는 짧은 글자(앱이 한국어로 바꾼다)');
  t.ok(d.nObj === d.n && d.first.aip && d.first.top === 495 && Math.round(d.first.h * 3.28084) === 328 && d.first.k === 'tower',
    `장애물 하나로 바꾸기 — 꼭대기 495 ft · 높이 328 ft (${JSON.stringify(d.first)})`);
  t.eq(d.asOf, '2026-11-25', '기준 AIRAC');

  // ── OSM 같은 것 빼기 · 전방 여유 · MSA ──────────────────────────────
  const tgt = [37.50972, 127.16861];        // ENR 5.4 서울 첫 줄 — 꼭대기 495 ft
  const w = await page.evaluate(tgt => {
    hzReset();
    const keepElev = _tcElev, keepTerr = msaTerrainFt;
    // 같은 자리(30 m)의 OSM 안테나 · 멀리(1 NM) 있는 OSM 안테나
    HZ.cells.set('o:aiptest', { key: 'o:aiptest', t: Date.now(), lines: [], obs: [
      { id: 'nDup', k: 'mast', lat: tgt[0] + 0.00027, lon: tgt[1], h: 90, hk: true, name: '' },
      { id: 'nFar', k: 'mast', lat: tgt[0] + 1 / 60, lon: tgt[1], h: 40, hk: true, name: '' }] });
    _hzVer++;
    const { obs } = hzObstacles();
    const ids = new Set(obs.map(o => o.id));
    // 지형 자료가 없어도(꼭대기 해발을 알므로) 여유를 셈한다 — 서쪽 0.6 NM 에서 동쪽으로 400 ft
    _tcElev = () => null;
    const lon0 = tgt[1] - 0.6 / 60 / Math.cos(tgt[0] * D2R);
    const th = obstThreats({ lat: tgt[0], lon: lon0, trk: 90, gs: 100, alt: 400 }).filter(x => x.o.aip && x.o.top === 495 && Math.abs(x.o.lat - tgt[0]) < 1e-4);
    const th2 = obstThreats({ lat: tgt[0], lon: lon0, trk: 270, gs: 100, alt: 400 }).filter(x => x.o.aip && Math.abs(x.o.lat - tgt[0]) < 1e-4 && Math.abs(x.o.lon - tgt[1]) < 1e-4);
    // MSA — 지형 100 ft 인 칸 — 그 칸 AIP 장애물 꼭대기 중 가장 높은 것 + 1,000 ft
    msaTerrainFt = () => 100; _msaObstVersion++;
    const cell = msaCell(tgt[0], tgt[1]);
    const inCell = o => Math.floor(o.lat / MSA_CELL) === Math.floor(tgt[0] / MSA_CELL) && Math.floor(o.lon / MSA_CELL) === Math.floor(tgt[1] / MSA_CELL);
    const maxTop = Math.max(...hzAipObst().filter(o => inCell(o) && o.top != null).map(o => o.top));
    _tcElev = keepElev; msaTerrainFt = keepTerr; _msaObstVersion++;
    HZ.cells.delete('o:aiptest'); _hzVer++;
    return { dup: ids.has('nDup'), far: ids.has('nFar'), aip: obs.filter(o => o.aip).length, th: th[0] && { top: th[0].topFt, clr: th[0].clrFt, why: th[0].why, nm: th[0].nm }, back: th2.length,
             msa: cell.v, obstTop: cell.obstTop, maxTop, top0: hzTopFt({ h: 50 }, 1000), top1: hzTopFt({ top: 700, h: 50 }, 1000), topN: hzTopFt({ h: 50 }, null) };
  }, tgt);
  t.ok(!w.dup && w.far && w.aip === d.n, `AIP 장애물 곁 110 m 안의 OSM 점은 같은 것으로 보고 뺀다 (곁 ${w.dup ? '남음' : '빠짐'} · 먼 것 ${w.far ? '남음' : '빠짐'})`);
  t.ok(w.th && w.th.top === 495 && w.th.clr === -95 && w.th.why === '' && Math.abs(w.th.nm - 0.6) < 0.05,
    `지형 자료 없이 꼭대기 해발로 여유를 셈한다 — 400 ft 로 가면 -95 ft (${JSON.stringify(w.th)})`);
  t.eq(w.back, 0, '반대로 가면 경고하지 않는다');
  t.ok(w.maxTop >= 495 && w.obstTop === w.maxTop && w.msa === Math.ceil((Math.max(400, w.maxTop) + 1000) / 100) * 100,
    `MSA 에 그 칸 AIP 꼭대기(가장 높은 것)를 넣는다 (${w.msa} · 장애물 ${w.obstTop} ft)`);
  t.ok(Math.round(w.top0) === 1164 && w.top1 === 700 && w.topN === null, '꼭대기 — AIP 값이 먼저, 없으면 땅 + 높이, 땅을 모르면 없음');

  // ── 지도 기호 · 팝업 ──────────────────────────────────────────────
  const m = await page.evaluate(async tgt => {
    const keep = obstLayerOn;
    obstLayerOn = true;
    leafMap.setView(tgt, 9, { animate: false }); hzDraw();
    const at = z => (_hzGroup ? _hzGroup.getLayers().filter(l => l._hz && l._hz.aip) : []);
    const z9 = at(9), osmAt9 = _hzGroup ? _hzGroup.getLayers().filter(l => l._hz && !l._hz.aip).length : 0;
    const html9 = z9.length ? z9[0].options.icon.options.html : '';
    leafMap.setView(tgt, 12, { animate: false }); hzDraw();
    const mk = at(12).find(l => Math.abs(l._hz.lat - tgt[0]) < 1e-4 && Math.abs(l._hz.lon - tgt[1]) < 1e-4);
    const html12 = mk ? mk.options.icon.options.html : '';
    const pop = mk ? hzAipPopupHtml(mk._hz) : '';
    const lit = hzAipObst().find(o => o.lgt === 'W&R');
    const litHtml = lit ? _hzAipIcon(lit, true).options.html : '';
    obstLayerOn = keep; hzDraw();
    return { n9: z9.length, osmAt9, html9, html12, pop, litHtml, litPop: lit ? hzAipPopupHtml(lit) : '' };
  }, tgt);
  t.ok(m.n9 > 0 && m.osmAt9 === 0 && /hz-sym aip/.test(m.html9) && !/hz-lbl/.test(m.html9), `줌 9 에서 AIP 장애물만(${m.n9}곳) · 이름표 없이`);
  t.ok(/hz-lbl aip">495 \(328\)</.test(m.html12), '줌 11+ 이름표 — 꼭대기 해발(높이 AGL)');
  t.ok(/꼭대기 해발 <b>495/.test(m.pop) && /높이 328 ft \(100 m\) AGL/.test(m.pop) && /AIP ENR 5\.4 \(2026-11-25\)/.test(m.pop) && /빠진 장애물/.test(m.pop), '팝업 — 꼭대기 · 높이 · 출처 · 기준일');
  t.ok(/#ffd54f/.test(m.litHtml) && /백 · 적색 등/.test(m.litPop), '등화가 있으면 빛살 · 팝업에 등화');

  // ── 경로 단면 · 브리핑 ────────────────────────────────────────────
  const b = await page.evaluate(tgt => {
    const keepW = S.wps, keepA = S.awp;
    S.wps = [{ ident: 'W1', lat: tgt[0], lon: tgt[1] - 0.05 }, { ident: 'W2', lat: tgt[0], lon: tgt[1] + 0.05 }]; S.awp = 1;
    const B = briefData(), txt = briefText(B);
    S.wps = keepW; S.awp = keepA;
    return { aip: B.obst && B.obst.aip, maxTop: B.obst && B.obst.maxTop, line: (txt.match(/경로 0\.3NM 안 장애물[^\n]*/) || [''])[0] };
  }, tgt);
  t.ok(b.aip >= 1 && b.maxTop >= 495 && /AIP \d+/.test(b.line) && /최고 꼭대기 해발/.test(b.line) && /AIP · OSM/.test(b.line), `브리핑 — 경로 곁 AIP 장애물 · 최고 꼭대기 (${b.line})`);

  // ── 자동 갱신 — replace 로 통째로 ──────────────────────────────────
  const u = await page.evaluate(() => {
    const keep = JSON.parse(JSON.stringify(AIP_OBST));
    const n = dataUpdApply({ format: 1, replace: { AIP_OBST: [[36.5, 127.5, 900, 400, 'T', '시험', 'R', 'E'], [36.6, 127.6, null, 330, 'W', '', '', 'E']] } });
    const after = hzAipObst().map(o => [o.top, o.k]);
    const inObs = hzObstacles().obs.filter(o => o.aip).length;
    const none = dataUpdApply({ format: 1, replace: { AIP_OBST: [] } });          // 빈 목록이면 그대로 둔다
    dataUpdApply({ format: 1, replace: { AIP_OBST: keep } });
    return { n, after, inObs, none, back: hzAipObst().length === keep.length };
  });
  t.ok(u.n === 2 && JSON.stringify(u.after) === JSON.stringify([[900, 'tower'], [null, 'wind']]) && u.inObs === 2, `aip.json 의 replace.AIP_OBST 로 통째로 바뀐다 (${JSON.stringify(u.after)})`);
  t.ok(u.none === 0 && u.back, '빈 목록이면 그대로 · 되돌리기');
}
