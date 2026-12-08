// MGRS · UTM(02-math) — 보기(길게 누르기 · 좌표 복사)와 넣기(D→ · 주소 찾기의 coordParse)
//
// 값은 널리 쓰는 MGRS 계산(python mgrs · GeoTrans)과 1 m 자리까지 같은지 본다.
export const name = 'MGRS · UTM 좌표 — 보기 · 넣기';

const REF = [   // [위도, 경도, MGRS 1 m] — 노르웨이 · 스발바르 · 남반구 · 적도 · 띠 끝 포함
  [37.5665, 126.9780, '52S CG 21424 59640'],
  [35.1796, 129.0756, '52S ED 06883 92962'],
  [33.5, 126.5, '52S BC 67757 09516'],
  [-33.8688, 151.2093, '56H LH 34368 50948'],
  [51.5074, -0.1278, '30U XC 99316 10163'],
  [60, 5, '32V KM 76979 58157'],
  [78, 15, '33X WG 00000 58369'],
  [0, 0, '31N AA 66021 00000'],
  [-79.9, 10, '32C NS 19576 29407'],
  [83.9, -30, '26X MU 64424 17856'],
];

export async function run(page, t) {
  const r = await page.evaluate(REF => {
    const err = (c, la, lo) => c ? Math.hypot((c.lat - la) * 111320, (c.lon - lo) * 111320 * Math.cos(la * Math.PI / 180)) : 1e9;
    return {
      fmt: REF.map(([la, lo]) => coordFmtMgrs(la, lo)),
      back: REF.map(([la, lo, m]) => err(coordParse(m), la, lo)),
      backUtm: REF.map(([la, lo]) => err(coordParse(coordFmtUtm(la, lo)), la, lo)),
      utm: coordFmtUtm(37.5665, 126.978), m4: coordFmtMgrs(37.5665, 126.978, 3),
      tight: coordParse('52SCG2142459640'), spaced: coordParse('mgrs 52s cg 214 596'), utmBare: coordParse('52 321424 4159640'),
      bad: [coordParse('52S ZZ 123 456'), coordParse('52S CG 1234 567'), coordParse('52C 321424E 4159640N'), coordParse('99S CG 123 456')],
      polar: [coordFmtMgrs(85, 0), coordFmtMgrs(-81, 0)],
      keep: [coordParse('37.5 127'), coordParse('SEL 270 20') !== undefined, coordParse('3712.5N 12548.3E')],
      dto: (() => { const h = dtoListHtml('52S CG 21424 59640'); return /dto-coord/.test(h) && /52S CG 21424 59640/.test(h); })(),
    };
  }, REF);
  t.eq(r.fmt.join(' | '), REF.map(x => x[2]).join(' | '), 'MGRS 표기 — 참고 계산과 1 m 까지 같다(한국 · 남반구 · 노르웨이 · 스발바르 · 적도 · 띠 끝)');
  t.ok(r.back.every(e => e < 1.5), `MGRS → 위경도 되돌리기 1.5 m 안 (최대 ${Math.max(...r.back).toFixed(2)} m)`);
  t.ok(r.backUtm.every(e => e < 1.5), `UTM → 위경도 되돌리기 1.5 m 안 (최대 ${Math.max(...r.backUtm).toFixed(2)} m)`);
  t.eq(r.utm, '52S 321424E 4159640N', 'UTM 표기 — 존 · 위도 띠 · 동향 · 북향');
  t.eq(r.m4, '52S CG 214 596', '자릿수를 줄이면 버림(100 m 칸)');
  t.ok(r.tight && r.tight.grid === '52S CG 21424 59640' && Math.abs(r.tight.lat - 37.5665) < 1e-4, '붙여 쓴 MGRS 를 읽는다');
  t.ok(r.spaced && Math.abs(r.spaced.lat - 37.5665) < 0.001 && Math.abs(r.spaced.lon - 126.978) < 0.001, `여섯 자리(100 m) — 그 칸 가운데 (${r.spaced && r.spaced.label})`);
  t.ok(r.utmBare && Math.abs(r.utmBare.lat - 37.5665) < 1e-4, '띠 글자 없는 UTM(북반구로 본다)');
  t.ok(r.bad.every(x => x === null), '틀린 칸 글자 · 자릿수 · 띠 · 존은 받지 않는다');
  t.ok(r.polar.every(x => x === ''), '북위 84° 위 · 남위 80° 아래(UPS)는 내지 않는다');
  t.ok(r.keep[0] && r.keep[0].lat === 37.5 && r.keep[2] && Math.abs(r.keep[2].lat - 37.2083) < 1e-3, '종전 좌표 꼴은 그대로');
  t.ok(r.dto, 'D→ 찾기 칸에 MGRS 를 넣으면 좌표로 곧장');

  const lp = await page.evaluate(() => {
    mapLongPressAt(37.5665, 126.978);
    const h = (document.querySelector('.map-lp-pop .map-lp-mgrs') || {}).textContent || '';
    leafMap.closePopup();
    return h;
  });
  t.eq(lp, 'MGRS 52S CG 21424 59640', '길게 누르면 MGRS 한 줄');
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' / ')}`);
}
