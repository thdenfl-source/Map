// 차트 자동 위치 맞춤 — 손으로 점을 찍지 않아도 차트 위에 항공기를 그린다.
// AIP 차트 평면도 테두리의 경위도 눈금 글자(126°40'E · 37°30'N)를 읽어 쪽 → 투영 평면을
// 푼다(js/11-chartgeo.js). 실제 AIP 쪽 169장으로 따로 확인했고, 여기서는 그 동작을
// 지킬 수 있게 눈금을 알고 있는 가짜 차트를 만들어 맞춰 본다.
//   · 정답 투영은 앱과 다르게 둔다(표준위선 둘 30°/60° 람베르트) — 앱 풀이를 그대로 베끼지 않게
//   · 글자 자리는 실제 차트처럼 테두리 바깥에 붙인다
// 그리고 진짜 PDF 를 만들어 뷰어에서 끝까지(자동 맞춤 → 항공기 표식 → 쪽 넘김 → 쪽마다 직접 맞춤).
export const name = '차트 자동 위치 맞춤';

// ── Helvetica 글자 폭(1/1000 em) — pdf.js 도 같은 값으로 폭을 잰다 ──
const HW = { ' ': 278, '"': 355, "'": 191, '.': 278, '°': 400, N: 722, E: 667, S: 667, W: 944 };
for (let d = 0; d <= 9; d++) HW[String(d)] = 556;
const textW = (s, sz) => [...s].reduce((a, c) => a + (HW[c] ?? 600), 0) * sz / 1000;

// 정답 투영 — 람베르트 정각원추(표준위선 30° · 60°), 미터
function lcc2sp(p1, p2, lat0, lon0) {
  const D = Math.PI / 180, t = f => Math.tan(Math.PI / 4 + f * D / 2);
  const n = Math.log(Math.cos(p1 * D) / Math.cos(p2 * D)) / Math.log(t(p2) / t(p1));
  const F = Math.cos(p1 * D) * Math.pow(t(p1), n) / n;
  const rho = f => 6371008.8 * F / Math.pow(t(f), n);
  const r0 = rho(lat0);
  return (lat, lon) => { const r = rho(lat), th = n * (lon - lon0) * D; return [r * Math.sin(th), r0 - r * Math.cos(th)]; };
}
const bisect = (f, a, b) => { let fa = f(a); for (let k = 0; k < 80; k++) { const m = (a + b) / 2, fm = f(m); if ((fm < 0) === (fa < 0)) { a = m; fa = fm; } else b = m; } return (a + b) / 2; };
const dms = (v, h) => { const d = Math.floor(v + 1e-9), m = Math.round((v - d) * 60); return `${d}°${String(m).padStart(2, '0')}'${h}`; };

// 눈금 하나(평면도 하나)의 글자들을 쪽 위에 놓는다.
//   g: { lat0, lon0, mPerPt, pc:[쪽 x,y](평면도 가운데), fw, fh(평면도 크기 pt), step(분), edges, rot(쪽에서 동쪽 방향 각, 도) }
function grid(g, sz = 7) {
  const proj = lcc2sp(30, 60, g.lat0, g.lon0);
  const ph = (g.rot || 0) * Math.PI / 180, co = Math.cos(ph), si = Math.sin(ph);
  const toPage = (cx, cy) => [g.pc[0] + cx * co - cy * si, g.pc[1] + cx * si + cy * co];
  const chartXY = (lat, lon) => { const [X, Y] = proj(lat, lon); return [X / g.mPerPt, Y / g.mPerPt]; };
  const items = [];
  // 글자 한가운데를 평면도 좌표(cx,cy)에 — 글자는 평면도 가로축을 따라 쓴다
  const put = (str, cx, cy) => {
    const w = textW(str, sz);
    const [ox, oy] = toPage(cx - w / 2, cy - 0.35 * sz);
    items.push({ str, x: ox, y: oy, sz, a: ph, w });
  };
  const edges = g.edges || ['top', 'bottom', 'left', 'right'];
  const st = g.step / 60, hw = g.fw / 2, hh = g.fh / 2;
  for (let lon = Math.ceil((g.lon0 - 2) / st) * st; lon <= g.lon0 + 2; lon += st) {
    for (const e of ['top', 'bottom']) {
      if (!edges.includes(e)) continue;
      const yy = e === 'top' ? hh : -hh;
      const lat = bisect(la => chartXY(la, lon)[1] - yy, g.lat0 - 3, g.lat0 + 3);
      const cx = chartXY(lat, lon)[0];
      if (Math.abs(cx) > hw - 4) continue;
      put(dms(lon, 'E'), cx, yy + (e === 'top' ? 1 : -1) * 1.1 * sz);
    }
  }
  for (let lat = Math.ceil((g.lat0 - 2) / st) * st; lat <= g.lat0 + 2; lat += st) {
    for (const e of ['left', 'right']) {
      if (!edges.includes(e)) continue;
      const xx = e === 'right' ? hw : -hw;
      const lon = bisect(lo => chartXY(lat, lo)[0] - xx, g.lon0 - 3, g.lon0 + 3);
      const cy = chartXY(lat, lon)[1];
      if (Math.abs(cy) > hh - 4) continue;
      const s = dms(lat, 'N'), w = textW(s, sz);
      put(s, xx + (e === 'right' ? 1 : -1) * (3 + w / 2), cy);
    }
  }
  const truth = (lat, lon) => toPage(...chartXY(lat, lon));
  // 픽스 — 기호 오른쪽에 이름 · 위도 · 경도를 위아래로(실제 SID/IAP 처럼)
  const fix = (nm, lat, lon, latS, lonS) => {
    const [cx, cy] = chartXY(lat, lon);
    const w = Math.max(textW(latS, sz), textW(lonS, sz));
    put(nm, cx + 6 + w / 2, cy + 1.1 * sz); put(latS, cx + 6 + w / 2, cy); put(lonS, cx + 6 + w / 2, cy - 1.1 * sz);
  };
  const frame = [toPage(-hw, -hh), toPage(hw, -hh), toPage(hw, hh), toPage(-hw, hh)];
  return { items, truth, put, fix, frame, toPage };
}

// 글자 → pdf.js getTextContent 모양
const toTc = items => ({ items: items.map(i => ({
  str: i.str, width: i.w, height: i.sz, dir: 'ltr',
  transform: [i.sz * Math.cos(i.a), i.sz * Math.sin(i.a), -i.sz * Math.sin(i.a), i.sz * Math.cos(i.a), i.x, i.y],
})) });

// ── 아주 작은 PDF 만들기(Helvetica · WinAnsi) ──
function makePdf(pages) {
  const esc = s => s.replace(/[\\()]/g, m => '\\' + m).replace(/°/g, '\\260');
  const f = v => (Math.abs(v) < 1e-9 ? 0 : +v.toFixed(4));
  const objs = [];   // 1 문서 · 2 쪽 묶음 · 3 글꼴 · 그다음 쪽마다 (쪽, 내용)
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  pages.forEach((p, i) => {
    let ops = '0.2 w\n';
    (p.frames || []).forEach(fr => { ops += `${f(fr[0][0])} ${f(fr[0][1])} m ` + fr.slice(1).map(q => `${f(q[0])} ${f(q[1])} l`).join(' ') + ' h S\n'; });
    p.items.forEach(it => {
      const c = Math.cos(it.a), s = Math.sin(it.a);
      ops += `BT /F1 ${it.sz} Tf ${f(c)} ${f(s)} ${f(-s)} ${f(c)} ${f(it.x)} ${f(it.y)} Tm (${esc(it.str)}) Tj ET\n`;
    });
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.W} ${p.H}]${p.rotate ? ` /Rotate ${p.rotate}` : ''} /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    objs.push(`<< /Length ${ops.length} >>\nstream\n${ops}endstream`);
  });
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

// 시험용 차트(김포 서쪽 바다 · 1:250,000 쯤) — A4 세로, 평면도 515×680pt
const BASE = { lat0: 37.5, lon0: 126.75, mPerPt: 88, pc: [297.5, 450], fw: 515, fh: 680, step: 5 };
const FIX = { nm: 'GOSAN', lat: 37 + 27 / 60 + 13.4 / 3600, lon: 126 + 47 / 60 + 52.1 / 3600, latS: `37°27'13.4"N`, lonS: `126°47'52.1"E` };
// 평면도 안 고르게 9곳
const OUT = [37.1, 126.75];   // 평면도 남쪽 밖
const SPOTS = [];
for (const a of [-0.22, 0, 0.22]) for (const b of [-0.2, 0, 0.2]) SPOTS.push([BASE.lat0 + a, BASE.lon0 + b]);

export async function run(page, t) {
  await runSolve(page, t);
  await runViewer(page, t);
}

// ── 1. 풀이만(가짜 글자 묶음으로) ──
async function runSolve(page, t) {
  const W = 595, H = 842;
  const cases = {};
  // 1-1 정북 위 · 네 변 모두 눈금 · 픽스 하나 · 자편차 글자 · 좌표표 한 줄
  {
    const g = grid(BASE);
    g.fix(FIX.nm, FIX.lat, FIX.lon, FIX.latS, FIX.lonS);
    g.put('8°W', -150, 250);                                       // 자편차 등편각선 글자 — 눈금 아님
    g.items.push({ str: `37°40'N`, x: 400, y: 40, sz: 7, a: 0, w: textW(`37°40'N`, 7) });   // 평면도 밖 표의 둥근 좌표
    g.items.push({ str: `127°10'E`, x: 460, y: 40, sz: 7, a: 0, w: textW(`127°10'E`, 7) });
    // 땅 위 축척(m/pt) — 정답 투영도 가운데서 조금 줄여 그리므로(축척계수 <1) 쪽 위 거리로 직접 잰다
    const p0 = g.truth(BASE.lat0, BASE.lon0), p1 = g.truth(BASE.lat0 + 0.01, BASE.lon0);
    const mPerPt = 0.01 * Math.PI / 180 * 6371008.8 / Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    cases.north = { tc: toTc(g.items), spots: SPOTS.map(([la, lo]) => [la, lo, ...g.truth(la, lo)]), out: [...OUT, ...g.truth(...OUT)], mPerPt };
  }
  // 1-2 가로로 눕힌 평면도(쪽에서 동쪽이 위 — 진북이 왼쪽) · 글자도 같이 누움
  {
    const g = grid({ ...BASE, rot: 90, fw: 680, fh: 515 });
    cases.rot = { tc: toTc(g.items), spots: SPOTS.map(([la, lo]) => [la, lo, ...g.truth(la, lo)]) };
  }
  // 1-3 위 변(경도) · 왼 변(위도)에만 눈금 — 글자 줄이 한 줄씩이라 회전이 글자만으로 안 정해진다
  {
    const g = grid({ ...BASE, edges: ['top', 'left'] });
    cases.two = { tc: toTc(g.items), spots: SPOTS.map(([la, lo]) => [la, lo, ...g.truth(la, lo)]) };
  }
  // 1-4 글자가 두 조각으로 나뉜 눈금('37°' + "30'N") — pdf.js 가 흔히 이렇게 준다
  {
    const g = grid(BASE);
    const split = [];
    g.items.forEach(i => {
      const k = i.str.indexOf('°') + 1;
      const a = i.str.slice(0, k), b = i.str.slice(k), wa = textW(a, i.sz);
      split.push({ ...i, str: a, w: wa }, { ...i, str: b, x: i.x + wa * Math.cos(i.a), y: i.y + wa * Math.sin(i.a), w: textW(b, i.sz) });
    });
    cases.split = { tc: toTc(split), spots: SPOTS.map(([la, lo]) => [la, lo, ...g.truth(la, lo)]) };
  }
  // 1-5 축척 없음(NOT TO SCALE) — 눈금이 넉넉하지 않으면 그리지 않는다
  {
    const g = grid({ ...BASE, edges: ['top', 'left'] });
    g.put('NOT TO SCALE', 0, 0);
    cases.nts = { tc: toTc(g.items) };
    const g2 = grid(BASE); g2.put('NOT TO SCALE', 0, -300);       // 넉넉하고 잘 맞으면 쓴다(축척 없는 단면도가 곁에 있는 쪽)
    cases.ntsOk = { tc: toTc(g2.items) };
  }
  // 1-6 평면도 안 확대도 — 다른 축척 · 다른 자리의 작은 눈금(1분 간격) → 그 자리는 구멍
  {
    const g = grid(BASE);
    const ins = grid({ lat0: 37.565, lon0: 126.8, mPerPt: 22, pc: [420, 650], fw: 160, fh: 220, step: 1, edges: ['top', 'left'] });
    // 큰 평면도 눈금으로 보면 확대도 한가운데(쪽 420,650)에 오는 위경도
    let la = BASE.lat0, lo = BASE.lon0;
    for (let k = 0; k < 6; k++) { la = bisect(a => g.truth(a, lo)[1] - 650, 36, 39); lo = bisect(b => g.truth(la, b)[0] - 420, 125, 128); }
    cases.inset = { tc: toTc(g.items.concat(ins.items)), hole: [la, lo],
                    spots: SPOTS.filter(([a, b]) => { const [x, y] = g.truth(a, b); return !(x > 260 && x < 530 && y > 500 && y < 800); }).map(([a, b]) => [a, b, ...g.truth(a, b)]) };
  }
  // 1-7 눈금 없음 · 글자 없음
  cases.nogrid = { tc: toTc([{ str: 'AERODROME DATA', x: 100, y: 700, sz: 9, a: 0, w: 80 }, { str: `ARP 37°33'29"N 126°47'27"E`, x: 100, y: 680, sz: 7, a: 0, w: 110 }]) };
  cases.notext = { tc: { items: [] } };

  const r = await page.evaluate(async ({ cases, W, H }) => {
    await appVendor('pdf');   // pdf.js 는 처음 쓸 때 붙는다
    const vp = (typeof pdfjsLib !== 'undefined' && pdfjsLib.PageViewport)
      ? new pdfjsLib.PageViewport({ viewBox: [0, 0, W, H], scale: 1, rotation: 0 })
      : { width: W, height: H, convertToViewportPoint: (x, y) => [x, H - y] };
    const errs = (g, spots) => spots.map(([la, lo, x, y]) => { const f = chartGeoToFrac(g, la, lo); return f ? Math.hypot(f.fx * W - x, (1 - f.fy) * H - y) : 999; });
    const out = {};
    for (const [k, c] of Object.entries(cases)) {
      const t0 = performance.now();
      const g = chartGeoSolve(c.tc, vp, {});
      const o = { ok: g.ok, why: g.why, ms: performance.now() - t0 };
      if (g.ok) {
        Object.assign(o, { n: g.n, rms: g.rmsPt, strong: g.strong, rot: g.rotDeg, errM: g.errM, m: g.mPerPt, holes: g.holes.length, checks: g.checks, far: g.checkFar, box: g.box });
        if (c.spots) { const e = errs(g, c.spots); o.maxErr = Math.max(...e); o.inside = c.spots.every(([la, lo]) => chartGeoToFrac(g, la, lo).inside); }
        if (c.spots) { const [la, lo] = c.spots[4]; o.north = chartGeoNorthDeg((a, b) => chartGeoToFrac(g, a, b), la, lo, W, H); }
        if (c.out) { const f = chartGeoToFrac(g, c.out[0], c.out[1]); o.outInside = f.inside; o.outErr = Math.hypot(f.fx * W - c.out[2], (1 - f.fy) * H - c.out[3]); }
        if (c.hole) { const f = chartGeoToFrac(g, c.hole[0], c.hole[1]); o.insetHole = f.hole; o.insetInside = f.inside; }
      }
      out[k] = o;
    }
    return out;
  }, { cases, W, H });

  const N = r.north;
  t.ok(N.ok && N.strong, `정북 위 차트를 눈금 글자로 맞춤 (${N.ok ? `글자 ${N.n}개 · 어긋남 ${N.rms.toFixed(2)}pt` : N.why})`);
  t.ok(N.ok && N.maxErr < 1.0, `평면도 아홉 곳이 정답 자리에서 1pt 안 (최대 ${N.ok ? N.maxErr.toFixed(2) : '-'}pt ≈ ${N.ok ? Math.round(N.maxErr * N.m) : '-'} m)`);
  const wantM = cases.north.mPerPt;
  t.ok(N.ok && Math.abs(N.rot) < 0.5 && Math.abs(N.north) < 0.5 && Math.abs(N.m / wantM - 1) < 0.003, `회전 0° · 진북 위 · 땅 위 축척 (${N.rot}° · ${N.north && N.north.toFixed(2)}° · ${N.m && N.m.toFixed(2)} = ${wantM.toFixed(2)} m/pt)`);
  t.ok(N.ok && N.inside && N.outInside === false && N.outErr < 3, `평면도 안은 그리고, 밖(평면도 남쪽)은 그리지 않음 (밖 점 계산 어긋남 ${N.outErr && N.outErr.toFixed(2)}pt)`);
  t.ok(N.ok && N.checks === 1 && N.far === 0, `픽스 좌표(소수 초 · 위아래 짝)는 눈금에서 빼고 확인용으로 씀 — 그 픽스 곁에 옴 (${N.checks}개 중 먼 것 ${N.far})`);
  t.ok(N.ok && N.n === r.split.n, `자편차(8°W) · 평면도 밖 좌표표의 둥근 좌표는 눈금으로 치지 않음 (쓴 글자 ${N.n} = 눈금만 ${r.split.n})`);
  t.ok(N.ok && N.errM > 50 && N.errM < 300, `오차 어림이 그럴듯함 (${N.errM} m)`);
  t.ok(Object.values(r).every(o => o.ms < 400), `쪽마다 금방 풀림 (가장 느린 것 ${Math.round(Math.max(...Object.values(r).map(o => o.ms)))} ms)`);

  const R = r.rot;
  t.ok(R.ok && R.maxErr < 1.0, `가로로 눕힌 차트도 맞춤 (최대 어긋남 ${R.ok ? R.maxErr.toFixed(2) : R.why}pt)`);
  t.ok(R.ok && Math.abs(Math.abs(R.rot) - 90) < 0.5 && Math.abs(R.north + 90) < 0.5, `눕힌 차트의 진북은 왼쪽(-90°) — 항공기 기호를 그만큼 돌린다 (${R.north && R.north.toFixed(1)}°)`);

  const T = r.two;
  t.ok(T.ok && T.maxErr < 1.5 && Math.abs(T.rot) < 0.5, `두 변에만 눈금이 있어도 맞춤(회전은 직각으로 봄) (${T.ok ? T.maxErr.toFixed(2) + 'pt · ' + T.rot + '°' : T.why})`);
  t.ok(T.ok && !T.strong, '두 변 눈금은 "넉넉하지 않음"으로 봄');

  t.ok(r.split.ok && r.split.maxErr < 1.0, `조각난 눈금 글자('37°' + "30'N")를 이어 읽음 (${r.split.ok ? r.split.maxErr.toFixed(2) + 'pt' : r.split.why})`);

  t.eq(r.nts.ok ? 'ok' : r.nts.why, 'nts', 'NOT TO SCALE 쪽(눈금 빈약)은 그리지 않음');
  t.ok(r.ntsOk.ok && r.ntsOk.rms <= 1.5, `NOT TO SCALE 글자가 있어도 눈금이 넉넉하고 잘 맞으면 씀 (${r.ntsOk.ok ? r.ntsOk.rms.toFixed(2) + 'pt' : r.ntsOk.why})`);

  const I = r.inset;
  t.ok(I.ok && I.holes >= 1, `평면도 안 확대도(다른 축척 눈금)를 알아봄 (구멍 ${I.holes})`);
  t.ok(I.ok && I.insetHole && !I.insetInside, '확대도 자리에는 항공기를 그리지 않음(축척이 달라 엉뚱한 자리가 된다)');
  t.ok(I.ok && I.maxErr < 1.0 && I.inside, `확대도가 있어도 큰 평면도는 그대로 정확 (최대 ${I.ok ? I.maxErr.toFixed(2) : '-'}pt)`);

  t.eq(r.nogrid.ok ? 'ok' : r.nogrid.why, 'nogrid', '눈금이 없는 쪽(비행장 자료 등)은 맞추지 않음');
  t.eq(r.notext.ok ? 'ok' : r.notext.why, 'notext', '글자가 없는 쪽(스캔본)은 맞추지 않음');
}

// ── 2. 뷰어에서 끝까지 — 진짜 PDF ──
async function runViewer(page, t) {
  const W = 595, H = 842;
  const g1 = grid(BASE);
  g1.fix(FIX.nm, FIX.lat, FIX.lon, FIX.latS, FIX.lonS);
  const g4 = grid({ ...BASE, edges: ['top', 'left'] });
  g4.put('NOT TO SCALE', 0, 0);
  const pdf = makePdf([
    { W, H, items: g1.items, frames: [g1.frame] },                                          // 1 정북 위
    { W, H, items: [{ str: 'AERODROME DATA', x: 100, y: 700, sz: 9, a: 0, w: 0 }] },         // 2 눈금 없음
    { W, H, items: g1.items, frames: [g1.frame], rotate: 90 },                               // 3 쪽 자체를 90° 돌려 보이는 것
    { W, H, items: g4.items, frames: [g4.frame] },                                          // 4 NOT TO SCALE
  ]);
  const IN = [37.43, 126.83];
  const truthIn = g1.truth(...IN), truthNorth = g1.truth(IN[0] + 0.01, IN[1]);

  await page.setViewportSize({ width: 1400, height: 900 });
  await page.evaluate(async (b64) => {
    const bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    await idbPut('ZZZZ|G-1', new Blob([u], { type: 'application/pdf' }));
    try { localStorage.removeItem('chartCalib'); } catch (e) {}
    setSolo('cdu');
  }, pdf.toString('base64'));
  await page.waitForTimeout(300);

  const setPos = (lat, lon, hdg) => page.evaluate(([la, lo, h]) => { S.lat = la; S.lon = lo; S.hdg = h; _pdfUpdateAcMarker(); }, [lat, lon, hdg]);
  const waitGeo = pn => page.waitForFunction(p => _pdfCurPage === p && _pdfGeoInfo && _pdfGeoInfo.page === p, pn, { timeout: 15000 });
  // 표식 · 띠 · 단추 · 정답 자리(뷰포트 좌표)를 한 번에
  const look = (truth) => page.evaluate(async ([tx, ty, nx, ny]) => {
    const pg = await _pdfDoc.getPage(_pdfCurPage), vp = pg.getViewport({ scale: 1 });
    const a = vp.convertToViewportPoint(tx, ty), b = vp.convertToViewportPoint(nx, ny);
    const act = _pdfActiveGeo();
    const m = document.getElementById('pdfAcMarker'), chip = document.getElementById('pdfGeoChip');
    const area = document.getElementById('pdfViewArea');
    const cv = [...area.querySelectorAll('canvas')].find(c => Math.abs(parseFloat(c.style.width) - _pdfBaseW) < 1) || area.querySelector('canvas');
    const cr = cv.getBoundingClientRect();
    let px = null;
    if (m && m.style.display !== 'none') {
      const s = m.firstChild.getBoundingClientRect();
      px = Math.hypot(s.x + s.width / 2 - (cr.x + a[0] / vp.width * cr.width), s.y + s.height / 2 - (cr.y + a[1] / vp.height * cr.height));
    }
    const f = act ? _pdfLatLonToFrac(S.lat, S.lon) : null;
    return {
      kind: act && act.kind, calPage: act && act.cal ? act.cal.page : undefined,
      shown: !!m && m.style.display !== 'none', north: m ? +m.dataset.north : null,
      wantNorth: Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI,
      ptErr: f ? Math.hypot(f.fx * vp.width - a[0], f.fy * vp.height - a[1]) : null, px,
      chip: chip ? chip.textContent : '', btn: getComputedStyle(document.getElementById('pdfCalBtn')).color,
    };
  }, [...truth, ...truthNorth]);

  await page.evaluate(() => openChart('ZZZZ', 'G-1', ''));
  await page.waitForSelector('#pdfViewerOverlay', { timeout: 15000 });
  await waitGeo(1);
  await setPos(...IN, 0);
  let s = await look(truthIn);
  t.eq(s.kind, 'auto', '1쪽 — 📍 를 누르지 않아도 차트 눈금으로 자동 맞춤');
  t.ok(s.shown && s.ptErr < 1.0, `항공기 표식이 정답 자리에 (계산 어긋남 ${s.ptErr && s.ptErr.toFixed(2)}pt)`);
  t.ok(s.px != null && s.px < 3, `화면에 그려진 표식도 차트 그 자리에 (화면 어긋남 ${s.px && s.px.toFixed(1)}px)`);
  t.ok(/자동 맞춤/.test(s.chip) && /오차 약/.test(s.chip), `차트 아래 띠에 자동 맞춤 · 오차를 알림 ("${s.chip}")`);
  t.eq(s.btn, 'rgb(0, 230, 118)', '📍 단추가 초록(위치를 그리는 중)');
  t.ok(Math.abs(s.north) <= 1, `정북 위 차트 — 기호를 돌리지 않음 (${s.north}°)`);

  await setPos(...OUT, 0);
  s = await look(g1.truth(...OUT));
  t.ok(!s.shown && /이 차트 밖/.test(s.chip), `지금 위치가 평면도 밖이면 그리지 않고 알림 ("${s.chip}")`);
  await setPos(...IN, 0);

  // 📍 — 자동 맞춤 쪽에서는 먼저 알려 주고, 고르면 직접 맞춘다
  await page.locator('[data-act="_pdfToggleCalibration"]').click();
  await page.waitForSelector('.ui-dlg', { timeout: 8000 });
  const msg = await page.locator('.ui-dlg-msg').textContent();
  t.ok(/자동으로 맞췄습니다/.test(msg) && /참고용/.test(msg), '📍 를 누르면 자동 맞춤을 설명(참고용 경고 포함)');
  await page.locator('.ui-dlg-btns button').first().click();
  await page.waitForTimeout(200);
  t.ok(await page.evaluate(() => !_pdfCalActive && !document.querySelector('.ui-dlg')), '닫기 → 직접 맞추기로 넘어가지 않음');

  // 2쪽 — 눈금이 없다: 그리지 않고 단추는 빨강, 직접 맞추면 그 쪽에만 저장
  await page.locator('[data-act="_pdfNext"]').click();
  await waitGeo(2);
  s = await look(truthIn);
  t.ok(s.kind == null && !s.shown && !s.chip, `2쪽(눈금 없음)은 그리지 않음 — 1쪽 맞춤이 따라오지 않는다 (${s.kind})`);
  t.eq(s.btn, 'rgb(255, 82, 82)', '📍 단추가 빨강(이 쪽은 위치 미설정)');

  await page.locator('[data-act="_pdfToggleCalibration"]').click();
  await page.waitForTimeout(400);
  t.ok(await page.evaluate(() => _pdfCalActive), '눈금 없는 쪽은 📍 로 바로 직접 맞추기');
  const area = await page.locator('#pdfViewArea canvas').first().boundingBox();
  for (const [rx, ry, la, lo] of [[0.3, 0.3, '37.4631', '126.4407'], [0.7, 0.35, '37.4631', '126.6407'], [0.5, 0.72, '37.3131', '126.5407']]) {
    await page.mouse.click(area.x + area.width * rx, area.y + area.height * ry);
    await page.waitForSelector('#pdfFixManual', { timeout: 8000 });
    await page.locator('#pdfFixManual').click();
    for (const v of [la, lo]) {
      await page.waitForSelector('.ui-dlg-in', { timeout: 8000 });
      await page.fill('.ui-dlg-in', v);
      await page.locator('.ui-dlg-ok').click();
      await page.waitForTimeout(150);
    }
  }
  await page.locator('#pdfCalDoneBtn').click();
  await page.waitForSelector('.ui-dlg', { timeout: 8000 });
  await page.locator('.ui-dlg-ok').click();
  await page.waitForTimeout(400);
  const keys = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('chartCalib') || '{}')));
  t.ok(keys.includes('ZZZZ|G-1#2') && !keys.includes('ZZZZ|G-1'), `직접 맞춘 것은 그 쪽에만 저장 (${keys.join(', ')})`);
  await setPos(37.4, 126.54, 0);
  s = await look(truthIn);
  t.ok(s.kind === 'manual' && s.calPage === 2 && /직접 맞춘/.test(s.chip), `2쪽은 직접 맞춘 것으로 그림 ("${s.chip}")`);

  await page.locator('[data-act="_pdfPrev"]').click();
  await waitGeo(1);
  await setPos(...IN, 0);
  s = await look(truthIn);
  t.ok(s.kind === 'auto' && s.shown && s.ptErr < 1.0, `1쪽으로 돌아오면 다시 자동 맞춤 — 2쪽 것이 덮지 않음 (${s.kind})`);

  // 3쪽 — 쪽 자체가 90° 돌아 보이는 차트
  await page.locator('[data-act="_pdfNext"]').click();
  await waitGeo(2);
  await page.locator('[data-act="_pdfNext"]').click();
  await waitGeo(3);
  await setPos(...IN, 0);
  s = await look(truthIn);
  t.ok(s.kind === 'auto' && s.shown && s.ptErr < 1.0 && s.px < 3, `돌려 보이는 쪽(/Rotate 90)도 자동 맞춤 (${s.ptErr && s.ptErr.toFixed(2)}pt · 화면 ${s.px && s.px.toFixed(1)}px)`);
  t.ok(Math.abs(s.north - s.wantNorth) <= 1 && Math.abs(Math.abs(s.north) - 90) <= 1, `진북이 옆을 가리키는 만큼 기호를 돌림 (${s.north}° = ${Math.round(s.wantNorth)}°)`);

  // 4쪽 — NOT TO SCALE
  await page.locator('[data-act="_pdfNext"]').click();
  await waitGeo(4);
  s = await look(truthIn);
  t.ok(!s.kind && !s.shown && /NOT TO SCALE/.test(s.chip), `NOT TO SCALE 쪽은 그리지 않고 까닭을 알림 ("${s.chip}")`);

  // 예전(쪽 표시 없는) 직접 맞춤 — 그대로 읽되, 자동 맞춤이 되는 쪽에서는 자동이 먼저
  await page.evaluate(() => {
    const m = JSON.parse(localStorage.getItem('chartCalib') || '{}');
    m['ZZZZ|G-1'] = m['ZZZZ|G-1#2']; delete m['ZZZZ|G-1#2'];
    localStorage.setItem('chartCalib', JSON.stringify(m));
  });
  await page.evaluate(() => openChart('ZZZZ', 'G-1', ''));
  await waitGeo(1);
  await setPos(...IN, 0);
  s = await look(truthIn);
  t.eq(s.kind, 'auto', '예전 직접 맞춤이 있어도 눈금이 있는 쪽은 자동 맞춤');
  await page.locator('[data-act="_pdfNext"]').click();
  await waitGeo(2);
  await setPos(37.4, 126.54, 0);
  s = await look(truthIn);
  t.ok(s.kind === 'manual' && s.calPage === null, `눈금 없는 쪽에서는 예전 직접 맞춤을 그대로 씀 (${s.kind} · 쪽 ${s.calPage})`);

  // 뒷정리
  await page.evaluate(async () => {
    closePdfViewer();
    try { localStorage.removeItem('chartCalib'); } catch (e) {}
    await idbDeleteByPrefix('ZZZZ|');
    try { setSolo('map'); } catch (e) {}
  });
}
