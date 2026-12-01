// DME 아크 구간(Y 절차) 추종.
//
// 접근절차의 Y 는 대개 "기준국에서 몇 NM 을 유지하며 도는" 아크 구간을 갖는다.
// 지도에는 원호가 그려져 있었는데 NAV 는 두 픽스를 잇는 직선으로 날아 원호
// 안쪽을 가로질렀다. 그 차이는 원호의 새그(sagitta)만큼이다 — 계산으로 미리
// 알 수 있는 값이므로, 여기서 그 값과 대조해 "직선으로 가로질렀는지" 를 잡는다.
// (Z 절차는 픽스를 잇는 직선이 맞다 — 아크 표시가 없는 구간은 종전대로 둔다)
export const name = 'DME 아크 추종';

// 김해 RNP-B RWY 18R — 11NM 아크 (AIP 좌표)
const C = [35.0045, 128.8833];
const NOORI = [35.0764, 128.6687], WAYBI = [35.1430, 128.7300];

export async function run(page, t) {
  const setup = () => page.evaluate(([C, N, W]) => {
    S.wps = [
      { ident: 'OVTUS', lat: 35.0306, lon: 128.6525 },
      { ident: 'NOORI', lat: N[0], lon: N[1], arc: { clat: C[0], clon: C[1], dir: 'R' } },
      { ident: 'WAYBI', lat: W[0], lon: W[1], arc: { clat: C[0], clon: C[1], dir: 'R' } },
      { ident: 'ZIKKO', lat: 35.1960, lon: 128.7790 },
    ];
    obsOn = false; navSrc = 'FMS';
    S.fwp = 1; S.awp = 2;                       // NOORI → WAYBI (아크 구간)
  }, [C, NOORI, WAYBI]);
  await setup();

  // ── 코스선이 원호로 잡히는가 ──
  const line = await page.evaluate(([C, N, W]) => {
    const L = activeCourseLine();
    const rN = distance(C[0], C[1], N[0], N[1]);
    const rW = distance(C[0], C[1], W[0], W[1]);
    S.fwp = 2; S.awp = 3;                       // WAYBI → ZIKKO (아크 표시 없음)
    const straight = activeCourseLine();
    S.fwp = 1; S.awp = 2;
    return { hasArc: !!L.arc, r: L.arc ? L.arc.r : 0, dir: L.arc ? L.arc.dir : '',
             rN, rW, nextHasArc: !!straight.arc };
  }, [C, NOORI, WAYBI]);
  t.eq(line.hasArc, true, '아크 구간에서는 코스선이 원호가 된다');
  t.ok(Math.abs(line.r - (line.rN + line.rW) / 2) < 0.01 && line.r > 10 && line.r < 12,
    `반지름이 기준국까지의 거리다 (${line.r.toFixed(2)}NM — 픽스 ${line.rN.toFixed(2)}·${line.rW.toFixed(2)})`);
  t.eq(line.dir, 'R', '선회 방향을 그대로 쓴다');
  t.eq(line.nextHasArc, false, '아크 표시가 없는 구간(Z 절차 등)은 종전대로 직선이다');

  // ── 편차는 "기준국까지의 거리 − 반지름" 이다 ──
  const dev = await page.evaluate(([C]) => {
    const L = activeCourseLine();
    const th = (bearing(C[0], C[1], S.wps[1].lat, S.wps[1].lon) +
                bearing(C[0], C[1], S.wps[2].lat, S.wps[2].lon)) / 2;
    const put = rr => { const p = destPoint(C[0], C[1], th, rr); S.lat = p[0]; S.lon = p[1]; };
    put(L.arc.r);
    const on = { xtk: courseXtk(L), crs: courseCrsHere(L),
                 tangent: normA(bearing(C[0], C[1], S.lat, S.lon) + 90) };
    put(L.arc.r + 1); const outside = courseXtk(L);
    put(L.arc.r - 1); const inside = courseXtk(L);
    put(L.arc.r);
    return { on, outside, inside };
  }, [C]);
  t.ok(Math.abs(dev.on.xtk) < 0.01, `아크 위에서는 편차가 0 이다 (${dev.on.xtk.toFixed(3)}NM)`);
  t.ok(Math.abs(dev.on.crs - dev.on.tangent) < 0.6,
    `그 자리의 접선이 코스가 된다 (${Math.round(dev.on.crs)}° · 접선 ${Math.round(dev.on.tangent)}°)`);
  t.ok(Math.abs(dev.outside + 1) < 0.02 && Math.abs(dev.inside - 1) < 0.02,
    `바깥으로 1NM 벗어나면 −1, 안쪽이면 +1 (우선회는 기준국이 오른쪽 — ${dev.outside.toFixed(2)} / ${dev.inside.toFixed(2)})`);
  // (자동비행으로 아크를 날려 보던 검사는 시뮬레이터와 함께 걷어 냈다 — 편차 계산은 위에서 본다)
}
