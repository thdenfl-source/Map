// PFD 아래 '위치보고' 단추 — 누르면 나침반 NAV1 · NAV2 상자의 방위 · 거리가
// 관제에 알리는 꼴(래디얼 · DME 거리)로 바뀐다(03-pfd.js togglePosRpt).
//   방위 225° (항공기 → 국)  →  R045 (국 → 항공기)
//   거리 12.0               →  D12  (10NM 아래는 소수 한 자리)
export const name = '위치보고 — VOR/DME 래디얼 · DME';

export async function run(page, t) {
  const r = await page.evaluate(() => {
    const STN = { id: 'TST', lat: 36.0, lon: 127.5, elev: 0 };
    navRadios.NAV1 = Object.assign(navRadios.NAV1 || {}, STN);
    navRadios.NAV2 = Object.assign(navRadios.NAV2 || {}, { id: null, lat: null, lon: null });
    // 국에서 참방위 045° 로 12NM — 래디얼은 자북 기준이라 toMag 로 바꿔 견준다
    const p = destPoint(STN.lat, STN.lon, 45, 12);
    S.lat = p[0]; S.lon = p[1]; S.alt = 0;
    const want = 'R' + fmtA(toMag(45));
    const btn = document.getElementById('posrpt-btn');
    if (posRptOn) btn.click();   // 꺼진 데서 시작
    // 나침반 귀퉁이에 무엇을 그리는지 — fillText 를 엿본다
    const drawn = () => {
      const got = [], orig = ctx.fillText;
      ctx.fillText = function (s, ...a) { got.push(String(s)); return orig.call(this, s, ...a); };
      try { drawHsiCorners(0, 0, 420, 420); } finally { ctx.fillText = orig; }
      return got;
    };
    const off = { rows: navInfoRows(), txt: drawn(), on: btn.classList.contains('on') };
    btn.click();
    const on = { rows: navInfoRows(), txt: drawn(), on: btn.classList.contains('on'),
                 flag: appStore.flag('posRpt', false), lines: posRptLines() };
    // 10NM 아래는 소수 한 자리
    const q = destPoint(STN.lat, STN.lon, 45, 6.5);
    S.lat = q[0]; S.lon = q[1];
    const nearDst = navInfoRows()[1].rptDst;
    btn.click();
    const back = { txt: drawn(), on: btn.classList.contains('on'), flag: appStore.flag('posRpt', true) };
    return { want, off, on, nearDst, back,
             fmt: [posRptDme(0.04), posRptDme(9.94), posRptDme(9.96), posRptDme(123.4), posRptDme(NaN)] };
  });

  const n1off = r.off.rows[1], n1 = r.on.rows[1];
  t.ok(!r.off.on && r.off.txt.includes(n1off.brg) && !r.off.txt.includes(n1off.rad),
    `꺼져 있으면 방위(${n1off.brg}) · 거리(${n1off.dst})를 보인다`);
  t.ok(r.on.on && r.on.flag, '누르면 단추가 켜지고 기억된다');
  t.eq(n1.rad, r.want, `래디얼은 국에서 항공기 쪽 자북 방위 — ${r.want}`);
  t.ok(r.on.txt.includes(n1.rad) && r.on.txt.includes('D12') && !r.on.txt.includes(n1.brg),
    `켜면 NAV1 상자가 래디얼 · DME 로 바뀐다(${n1.rad} · D12)`);
  t.eq(r.on.lines[0], `TST ${r.want} / 12 DME`, `알림 글 — 읽은 그대로 부르는 꼴 (${r.on.lines[0]})`);
  t.ok(r.on.lines.length === 1, '맞춘 국이 없는 NAV2 는 알림 글에 넣지 않는다');
  t.eq(r.nearDst, 'D6.5', '10NM 아래는 소수 한 자리');
  t.eq(JSON.stringify(r.fmt), JSON.stringify(['D0.0', 'D9.9', 'D10', 'D123', 'D--']), 'DME 거리 꼴 — 반올림 경계');
  t.ok(!r.back.on && !r.back.flag && !r.back.txt.includes(n1.rad), '다시 누르면 방위 · 거리로 돌아간다');
  t.eq(page.errors.length, 0, '페이지 오류 없음');
}
