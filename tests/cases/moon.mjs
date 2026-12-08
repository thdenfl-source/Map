// 달빛 · 야간 조도(02-math moonPos · moonIllum · moonTimes · nightLight) — CDU SUN 화면 · 브리핑 · 야간 칩
//
// 바깥 자료 없이 셈한다. 값은 천문 계산(PyEphem)과 견준다 — 서울(37.5665N 126.978E):
//   2026-12-24 12:00Z 달 높이 38.1° · 방위 83.9° · 밝은 쪽 99.6% · 2026-12-17 12:00Z 밝은 쪽 52.8%
export const name = '달빛 · 야간 조도 — 월출 · 월몰 · 월령';

export async function run(page, t) {
  const r = await page.evaluate(() => {
    const lat = 37.5665, lon = 126.978;
    const full = Date.parse('2026-12-24T12:00:00Z'), half = Date.parse('2026-12-17T12:00:00Z'), nw = Date.parse('2026-12-09T12:00:00Z');
    const p = moonPos(full, lat, lon), I = moonIllum(full), H = moonIllum(half), N = moonIllum(nw);
    // 월출 · 월몰 — 그 시각에 달 중심이 지평선 둘레에 있어야 한다(지평선 굴절 약 0.5° 를 셈하는 쪽 · 않는 쪽 사이)
    const days = [0, 5, 10, 15, 20, 25].map(k => new Date(Date.parse('2026-12-01T03:00:00Z') + k * 86400000));
    const rs = days.map(d => { const m = moonTimes(lat, lon, d); return [m.rise, m.set].filter(Boolean).map(x => moonPos(x, lat, lon).alt); }).flat();
    const lFull = nightLight(Date.parse('2026-12-24T14:00:00Z'), lat, lon), lNew = nightLight(Date.parse('2026-12-09T14:00:00Z'), lat, lon);
    const lDay = nightLight(Date.parse('2026-12-24T03:00:00Z'), lat, lon);
    const peak = moonNightPeak(lat, lon, new Date('2026-12-24T03:00:00Z'));
    return { alt: p.alt, az: p.az, frac: I.frac, age: I.age, name: moonPhaseName(I), half: H.frac, halfWax: H.waxing, newF: N.frac, newName: moonPhaseName(N),
             rs, nrs: rs.length, lFull, lNew, lDay, peak: peak && peak.lux,
             polar: moonTimes(78.2, 15.6, new Date('2026-12-24T12:00:00Z')) };
  });
  t.ok(Math.abs(r.alt - 38.1) < 1.5 && Math.abs(r.az - 83.9) < 1.5, `달 높이 · 방위 — ${r.alt.toFixed(1)}° · ${r.az.toFixed(1)}°T (PyEphem 38.1° · 83.9°)`);
  t.ok(Math.abs(r.frac - 0.996) < 0.01 && r.name === '보름' && r.age > 14 && r.age < 16.5, `보름 — 밝은 쪽 ${(r.frac * 100).toFixed(1)}% · 월령 ${r.age.toFixed(1)}일 · ${r.name}`);
  t.ok(Math.abs(r.half - 0.528) < 0.03 && r.halfWax, `상현 무렵 — ${(r.half * 100).toFixed(1)}% · 차는 중`);
  t.ok(r.newF < 0.02 && /삭/.test(r.newName), `그믐 · 삭 — ${(r.newF * 100).toFixed(1)}%`);
  t.ok(r.nrs >= 10 && r.rs.every(a => Math.abs(a - 0.133) < 0.6), `월출 · 월몰 ${r.nrs}번 — 그 시각 달 높이가 지평선(${r.rs.map(a => a.toFixed(2)).join(' ')})`);
  t.ok(r.lFull.lv === 'bright' && r.lFull.lux > 0.1 && r.lNew.lv === 'dark' && r.lNew.lux < 0.003 && r.lDay.lux === null && r.lDay.lv === 'twilight',
    `야간 조도 — 보름밤 ${r.lFull.lux.toFixed(3)} lux(밝음) · 그믐밤 ${r.lNew.lux.toFixed(3)} lux(어두움) · 낮은 셈하지 않음`);
  t.ok(r.peak > 0.15, `오늘 밤 달빛이 가장 밝을 때 ${r.peak && r.peak.toFixed(2)} lux`);
  t.ok(r.polar && (r.polar.up || r.polar.down || r.polar.rise || r.polar.set) !== undefined, '극지방에서도 멈추지 않는다');

  // ── CDU SUN · COORD 화면 ──────────────────────────────────────────
  const c = await page.evaluate(() => {
    S.lat = 37.5665; S.lon = 126.978;
    navGo('cdu'); switchMode('HOME');
    CDU_ACT.utilOpen('MENU');
    const menu = document.getElementById('mainContentArea').textContent;
    CDU_ACT.utilOpen('SUN'); CDU_ACT.utilSunHere();
    const sun = document.getElementById('mainContentArea').textContent;
    CDU_ACT.utilOpen('COORD');
    const coord = document.getElementById('mainContentArea').textContent;
    switchMode('HOME');
    return { menu, sun, coord };
  });
  t.ok(/시민박명 · 달/.test(c.menu) && /MGRS · UTM/.test(c.menu), '도구 목록 설명에 달 · MGRS');
  t.ok(/MOON/.test(c.sun) && /월출/.test(c.sun) && /월몰/.test(c.sun) && /월령/.test(c.sun) && /밝은 쪽\s*\d+%/.test(c.sun) && /조도/.test(c.sun), 'SUN 화면에 달 — 월출 · 월몰 · 월령 · 밝은 쪽 · 조도');
  t.ok(/52S CG \d{5} \d{5}/.test(c.coord) && /52S \d{6}E \d{7}N/.test(c.coord), 'GPS 좌표 화면에 지금 자리 MGRS · UTM');

  // ── 브리핑 — 밤에 걸치면 달 한 줄 ─────────────────────────────────
  const b = await page.evaluate(() => {
    const keep = S.wps, dn = Date.now;
    try {
      Date.now = () => Date.parse('2026-12-24T13:00:00Z');                 // 서울 밤 10시 · 보름
      S.wps = [{ ident: 'RKSS', lat: 37.558, lon: 126.79 }, { ident: 'RKSI', lat: 37.46, lon: 126.44 }];
      const night = briefData(), nt = briefText(night);
      Date.now = () => Date.parse('2026-12-24T03:00:00Z');                 // 낮 12시
      const day = briefData();
      return { moon: night.moon, nt, dayMoon: day.moon || null };
    } finally { Date.now = dn; S.wps = keep; }
  });
  t.ok(b.moon && b.moon.frac > 0.95 && b.moon.lv === 'bright' && /달: 밝은 쪽 \d+%/.test(b.nt) && /조도 밝음/.test(b.nt), `밤 비행 브리핑에 달 — ${(b.nt.match(/달: [^\n]*/) || [''])[0]}`);
  t.eq(b.dayMoon, null, '낮 비행은 달을 넣지 않는다');
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' / ')}`);
}
