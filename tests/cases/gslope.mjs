// ILS 글라이드 패스 — 편차 계산 · 승강계 지시
//
// 기준값은 코드와 무관하게 삼각비로 미리 낸다. 3° 강하선이면 GP 안테나에서
// 6NM 떨어진 자리의 강하선 고도는 비행장 표고 + 6×6076.1×tan3° 이다.
export const name = 'ILS 글라이드 패스';

// 김포 14L (ISEL) — GP 안테나 37.56775 / 126.780056, 비행장 표고 59ft, 강하각 3°
const GP = [37.56775, 126.780056], ELEV = 59, ANG = 3, CRS = 143;
const FT_NM = 6076.115;

export async function run(page, t) {
  // 계기를 화면에 띄운다 — 한 번에 한 창이라, 안 띄우면 캔버스가 0×0 이다
  await page.evaluate(() => setSolo('pfd'));
  await page.waitForTimeout(250);
  // 코스 위(접근 쪽) 지정 거리에, 강하선 대비 지정 높이차로 놓는다
  const put = (d, offFt) => page.evaluate(([GP, CRS, d, offFt, ELEV, ANG, FT_NM]) => {
    const p = destPoint(GP[0], GP[1], toTrue(normA(CRS + 180)), d);
    S.lat = p[0]; S.lon = p[1];
    S.alt = ELEV + d * FT_NM * Math.tan(ANG * Math.PI / 180) + offFt;
    S.spd = 120;
    return gsDeviation();
  }, [GP, CRS, d, offFt, ELEV, ANG, FT_NM]);

  await page.evaluate(() => {
    setNavRadio('NAV1', '109.90', 'ISEL');   // 김포 14L
    setNavSrc('NAV1');
  });

  // ── 강하선 위에 정확히 있으면 편차 0 ──
  const on = await put(6, 0);
  t.ok(on && Math.abs(on.dev) < 0.01, `강하선 위에서는 편차 0 (${on ? on.dev.toFixed(3) : '없음'}°)`);
  t.ok(Math.abs(on.path - (ELEV + 6 * FT_NM * Math.tan(ANG * Math.PI / 180))) < 1,
    `그 자리 강하선 고도가 삼각비와 같다 (${Math.round(on.path)}ft)`);
  t.ok(Math.abs(on.d - 6) < 0.05, `거리도 맞는다 (${on.d.toFixed(2)}NM)`);
  t.eq(on.angle, 3, '강하각 3°');

  // ── 높으면 +, 낮으면 − · 각도는 삼각비와 같다 ──
  const hi = await put(6, 300);
  const lo = await put(6, -300);
  const want = Math.atan2(300, 6 * FT_NM) * 180 / Math.PI;
  t.ok(Math.abs(hi.dev - want) < 0.01,
    `300ft 높으면 +${want.toFixed(2)}° (${hi.dev.toFixed(2)}°)`);
  t.ok(Math.abs(lo.dev + want) < 0.01, `300ft 낮으면 그 반대 (${lo.dev.toFixed(2)}°)`);
  t.ok(hi.dots > 0 && lo.dots < 0, '점(dot) 부호도 위·아래로 갈린다');
  // 최대편위 0.7° = 2점
  t.ok(Math.abs(hi.dots - hi.dev / 0.35) < 1e-9, `한 점은 0.35° 다 (${hi.dots.toFixed(2)}점)`);

  // ── 안테나 뒤(활주로 너머)에서는 잡히지 않는다 ──
  const behind = await page.evaluate(([GP, CRS]) => {
    const p = destPoint(GP[0], GP[1], toTrue(CRS), 3);   // 접근 방향 너머
    S.lat = p[0]; S.lon = p[1]; S.alt = 1500;
    return gsDeviation();
  }, [GP, CRS]);
  t.eq(behind, null, '안테나 뒤에서는 신호가 없다');

  // ── 너무 멀어도 잡히지 않는다 ──
  const far = await put(30, 0);
  t.eq(far, null, '30NM 밖에서는 신호가 없다');

  // ── GP 가 없는 로컬라이저는 글라이드 패스도 없다 ──
  const noGp = await page.evaluate(() => {
    setNavRadio('NAV1', '111.90', 'IDAG');   // 대구 31R — GP 없음
    S.lat = 35.95; S.lon = 128.60; S.alt = 3000;
    const r = gsDeviation();
    setNavRadio('NAV1', '109.90', 'ISEL');
    return r;
  });
  t.eq(noGp, null, 'GP 가 없는 국에서는 글라이드 패스가 없다');

  // ── 승강계에 마름모가 그려지는가 ──
  // 캔버스라 글자를 읽을 수 없으니 fillText 로 머리글을, 화소로 마름모를 확인한다.
  const drawn = await page.evaluate(async ([GP, CRS, ELEV, ANG, FT_NM]) => {
    const place = (d, off) => {
      const p = destPoint(GP[0], GP[1], toTrue(normA(CRS + 180)), d);
      S.lat = p[0]; S.lon = p[1];
      S.alt = ELEV + d * FT_NM * Math.tan(ANG * Math.PI / 180) + off;
    };
    const shot = () => {
      const proto = CanvasRenderingContext2D.prototype, orig = proto.fillText, seen = [];
      proto.fillText = function (x, ...a) { seen.push(String(x)); return orig.call(this, x, ...a); };
      try { drawPFD(); } finally { proto.fillText = orig; }
      // 승강계 왼쪽 띠에서 자홍색 화소의 세로 무게중심을 찾는다
      const cv = document.getElementById('pfd');
      const g = cv.getContext('2d');
      const W = cv.width, H = cv.height;
      const img = g.getImageData(0, 0, W, H).data;
      let sum = 0, n = 0;
      for (let py = 0; py < H; py++) {
        for (let px = 0; px < W; px++) {
          const i = (py * W + px) * 4;
          // 자홍색 — 파랑·빨강이 세고 초록이 확실히 낮은 화소
          if (img[i] > 150 && img[i + 2] > 200 && img[i + 2] - img[i + 1] > 60) { sum += py; n++; }
        }
      }
      return { hasGs: seen.includes('G/S'), n, cy: n ? sum / n : null };
    };
    place(6, 0);   const mid = shot();
    place(6, 400); const high = shot();
    place(6, -400); const low = shot();
    return { mid, high, low };
  }, [GP, CRS, ELEV, ANG, FT_NM]);
  t.eq(drawn.mid.hasGs, true, '승강계에 G/S 머리글이 뜬다');
  t.ok(drawn.mid.n > 20, `마름모가 실제로 그려진다 (자홍색 화소 ${drawn.mid.n}개)`);
  t.ok(drawn.high.cy < drawn.mid.cy - 5 && drawn.low.cy > drawn.mid.cy + 5,
    `높으면 위로, 낮으면 아래로 움직인다 (${Math.round(drawn.high.cy)} · ` +
    `${Math.round(drawn.mid.cy)} · ${Math.round(drawn.low.cy)}px)`);

  // (G/S 무장 · 포착 · 강하선 자동 추종은 자동비행과 함께 걷어 냈다)

  // ── 강하선 지시(마름모)는 늘 떠 있는가 ─────────────────────────
  // G/S 버튼은 조종 조작부라 걷어 냈다. 남는 것은 승강계 옆 마름모 —
  // 강하선 대비 어디에 있는지를 보이는 항법 표시다. ILS 를 맞춰 두면
  // 자동조종을 안 쓰더라도 떠 있어야 한다.
  const gsUi = await page.evaluate(([GP, CRS, ELEV, ANG, FT_NM]) => {
    const p = destPoint(GP[0], GP[1], toTrue(normA(CRS + 180)), 6);
    S.lat = p[0]; S.lon = p[1];
    S.alt = ELEV + 6 * FT_NM * Math.tan(ANG * Math.PI / 180);
    S.spd = 120;
    // 승강계 마름모 — 자홍색으로 칠해지는 도형이 있는지 본다
    const diamond = () => {
      const proto = CanvasRenderingContext2D.prototype, orig = proto.fill;
      let seen = false;
      proto.fill = function (...a) {
        const c = String(this.fillStyle).toLowerCase();
        if (c === '#ff66ff' || c === '#ff44ff') seen = true;
        return orig.apply(this, a);
      };
      try { drawPFD(); } finally { proto.fill = orig; }
      return seen;
    };
    return { dia: diamond(), btn: !!document.getElementById('gs-btn') };
  }, [GP, CRS, ELEV, ANG, FT_NM]);
  t.eq(gsUi.btn, false, 'G/S 버튼은 화면에 없다(조작부를 걷어 냈다)');
  t.eq(gsUi.dia, true, 'ILS 를 맞춰 두면 강하선 마름모는 늘 떠 있다');

  // 뒷정리
  await page.evaluate(() => {
    setNavSrc('FMS');
  });
}
