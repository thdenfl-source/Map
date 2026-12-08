// 좌표 체계 고르기(02-math coordSys · coordFmt) — 도 · 도분 · 도분초 · MGRS
//
// 설정 한 곳에서 고르면 지도 아래 좌표 줄 · 길게 누르기 · 경로점 · 비상 화면 · 복사 글이 그 꼴로 바뀌고,
// 경로점 좌표 넣기도 그 꼴로(위도 · 경도 두 칸 또는 MGRS 한 칸) 받는다. 처음 값은 도분초(예전 표시 그대로).
export const name = '좌표 체계 고르기 — 도 · 도분 · 도분초 · MGRS';

export async function run(page, t) {
  // ── 표기 · 되읽기 ────────────────────────────────────────────────
  const f = await page.evaluate(() => {
    const lat = 37.46312, lon = 126.44123;
    const fmt = {}, back = {};
    const err = (c, la, lo) => c ? Math.hypot((c.lat - la) * 111320, (c.lon - lo) * 111320 * Math.cos(la * Math.PI / 180)) : 1e9;
    Object.keys(COORD_SYS).forEach(k => { fmt[k] = coordFmt(lat, lon, k); back[k] = err(coordParse(fmt[k]), lat, lon); });
    return {
      def: coordSys, keys: Object.keys(COORD_SYS).join(','), fmt, back,
      pad: coordFmt(37.05, 126.1, 'ddm'), neg: coordFmt(-33.9, -151.2, 'ddm'), negDd: coordFmt(-33.9, -151.2, 'dd'),
      roll: coordFmt(37.9999999, 126.9999999, 'ddm'), polar: coordFmt(85, 10, 'mgrs'), bad: coordFmt(NaN, 1),
      axisLat: ['3727.79', '37 27.79', '372747', '37 27 47', '37.46312', '-37.5', '9100'].map(x => coordParseAxis(x, false)),
      axisLon: ['12626.47', '126 26 28', '1262628', '126.44123', '-151.2'].map(x => coordParseAxis(x, true)),
      head: coordGridHead(lat, lon),
    };
  });
  t.eq(f.def, 'dms', '처음 값은 도분초(예전 표시 그대로)');
  t.eq(f.keys, 'dd,ddm,dms,mgrs', '고를 수 있는 꼴 — 도 · 도분 · 도분초 · MGRS');
  t.eq(f.fmt.dd, '37.46312°N 126.44123°E', '도 — 소수 다섯 자리(≈ 1 m)');
  t.eq(f.fmt.ddm, '37°27.79′N 126°26.47′E', '도분 — 분 소수 두 자리(≈ 18 m)');
  t.eq(f.fmt.dms, '37°27′47″N 126°26′28″E', '도분초');
  t.ok(/^52S BG \d{5} \d{5}$/.test(f.fmt.mgrs), `MGRS — 1 m (${f.fmt.mgrs})`);
  t.ok(f.back.dd < 2 && f.back.ddm < 15 && f.back.dms < 25 && f.back.mgrs < 2,
    `어느 꼴로 적은 글이든 다시 읽으면 제자리 (${Object.entries(f.back).map(([k, v]) => `${k} ${v.toFixed(1)} m`).join(' · ')})`);
  t.eq(f.pad, '37°03.00′N 126°06.00′E', '도분 — 분은 두 자리로 채운다');
  t.ok(f.neg === '33°54.00′S 151°12.00′W' && f.negDd === '33.90000°S 151.20000°W', `남위 · 서경 (${f.neg} · ${f.negDd})`);
  t.eq(f.roll, '38°00.00′N 127°00.00′E', '반올림이 60분이 되면 도로 올린다');
  t.ok(/^85°00\.00′N 10°00\.00′E$/.test(f.polar) && f.bad === '—', `MGRS 가 없는 극지방은 도분으로 · 값이 없으면 — (${f.polar})`);
  const near = (a, b) => Math.abs(a - b) < 2e-4;
  t.ok(near(f.axisLat[0], 37.46317) && near(f.axisLat[1], 37.46317) && near(f.axisLat[2], 37.46306) && near(f.axisLat[3], 37.46306) &&
       f.axisLat[4] === 37.46312 && f.axisLat[5] === -37.5 && Number.isNaN(f.axisLat[6]),
    `위도 한 칸 — 붙여 쓰기 · 띄어 쓰기 · 십진 · 남위(−) · 범위 밖 (${f.axisLat.map(x => Number.isFinite(x) ? x.toFixed(4) : x).join(' ')})`);
  t.ok(near(f.axisLon[0], 126.44117) && near(f.axisLon[1], 126.44111) && near(f.axisLon[2], 126.44111) && f.axisLon[3] === 126.44123 && f.axisLon[4] === -151.2,
    `경도 한 칸 (${f.axisLon.map(x => x.toFixed(4)).join(' ')})`);
  t.eq(f.head, '52S BG ', 'MGRS 넣기 칸의 머리(지역 · 100 km 칸 — 인천 앞바다)');

  // ── 고르면 앱 곳곳이 따라온다 ─────────────────────────────────────
  const s = await page.evaluate(() => {
    S.lat = 37.5665; S.lon = 126.978;
    const out = {};
    navGo('cdu'); switchMode('SETTINGS');
    const set = document.getElementById('mainContentArea').innerHTML;
    const q = k => document.querySelectorAll(`#mainContentArea .set-gb [data-act="setUnitSet"][data-arg='["coord","${k}"]']`).length;
    out.setRow = ['dd', 'ddm', 'dms', 'mgrs'].every(k => q(k) === 1) && />좌표</.test(set);
    out.chip = !!document.querySelector('.set-qk[data-act="setUnitSet"][data-arg=\'["coord","mgrs"]\']');   // 도분초 다음은 MGRS
    document.querySelector('[data-act="setUnitSet"][data-arg=\'["coord","mgrs"]\']').click();
    out.sys = coordSys; out.saved = localStorage.getItem('coordSys');
    out.setOn = /border:1px solid #00e5ff[^>]*>MGRS</.test(document.getElementById('mainContentArea').innerHTML);
    // 지도 아래 좌표 줄 · 길게 누르기 · 비상 글 · 복사 글 · D→ 결과 · 위치 보고
    out.center = (document.getElementById('center-coord') || {}).textContent || '';
    setSolo('map');
    mapLongPressAt(37.5665, 126.978);
    const pop = [...document.querySelectorAll('.map-lp-pop')].pop();
    out.pop = pop ? pop.innerText : ''; out.popLl = !!(pop && pop.querySelector('.map-lp-ll')); out.popMg = !!(pop && pop.querySelector('.map-lp-mgrs'));
    leafMap.closePopup();
    out.em = emergencyText(emergencyInfo());
    out.copy = coordFmtCopy(37.5665, 126.978);
    out.dto = coordParse('37 27.79N 126 26.47E').label;
    out.pr = typeof posReportText === 'function' ? posReportText() : '';
    // CDU 좌표 화면 — 고른 꼴이 밝다 · 여기서도 바꾼다
    navGo('cdu'); CDU_ACT.utilOpen('COORD');
    const cd = document.getElementById('mainContentArea');
    out.cdOn = (cd.querySelector('.cdu-csys.on') || {}).textContent || '';
    cd.querySelector('.cdu-csys[data-arg=\'["coord","ddm"]\']').click();
    out.cdAfter = { sys: coordSys, on: (document.querySelector('#mainContentArea .cdu-csys.on') || {}).textContent || '' };
    out.ddmCenter = (document.getElementById('center-coord') || {}).textContent || '';
    switchMode('HOME');
    return out;
  });
  t.ok(s.setRow && s.chip, '설정 › 표시 › 단위에 "좌표" 줄(도 · 도분 · 도분초 · MGRS) · 자주 쓰는 것 단추');
  t.ok(s.sys === 'mgrs' && s.saved === 'mgrs' && s.setOn, '고르면 기기에 남고 설정 화면에 켜짐으로');
  t.ok(/\d\d[C-X] [A-Z]{2} \d{5} \d{5}/.test(s.center) && !/°/.test(s.center.split('·')[0]), `지도 아래 좌표 줄이 곧장 바뀐다 (${s.center.trim()})`);
  t.ok(/52S CG 21424 59640/.test(s.pop) && /37°33\.99′N 126°58\.68′E/.test(s.pop) && s.popLl && !s.popMg,
    '길게 누르기 — MGRS 를 크게, 밑에 위경도(도분)');
  t.ok(/^\[위치\] 52S CG \d{5} \d{5} · 3\d°\d\d\.\d\d′N 12\d°\d\d\.\d\d′E · 37\.\d{5}, 126\.\d{5}/.test(s.em), `비상 화면 글 — ${s.em.split('\n')[0]}`);
  t.ok(/^52S CG 21424 59640 · 37°33\.99′N 126°58\.68′E · 37\.56650, 126\.97800$/.test(s.copy), `복사 글 — ${s.copy}`);
  t.ok(/^52S BG \d{5} \d{5}$/.test(s.dto), `D→ 에 도분을 넣어도 결과는 고른 꼴로 (${s.dto})`);
  t.ok(!s.pr || /좌표 52S [A-Z]{2} \d{5} \d{5}/.test(s.pr), '위치 보고 글도');
  t.eq(s.cdOn, 'MGRS', 'CDU 좌표 화면 — 고른 꼴이 밝다');
  t.ok(s.cdAfter.sys === 'ddm' && s.cdAfter.on === '도분' && /\d+°\d\d\.\d\d′N \d+°\d\d\.\d\d′E/.test(s.ddmCenter), `CDU 좌표 화면에서 바꾸면 화면 · 지도 아래 줄이 함께 (${s.ddmCenter.trim()})`);

  // ── 경로점 좌표 넣기 — 고른 꼴로 ──────────────────────────────────
  const w = await page.evaluate(() => {
    const out = {};
    S.wps = []; S.awp = -1; S.fwp = -1; fpWptIdx = -1; fpEditIdx = -1;
    S.lat = 37.5665; S.lon = 126.978;
    // 도분 — 위도 · 경도 두 칸, 띄어 쓰기 단추
    setUnitSet('coord', 'ddm');
    fpGo('ADD');
    out.addTxt = document.getElementById('fp-content-area').textContent;
    fpGo('LAT');
    out.ddmHint = (document.querySelector('.fp-coord-hint') || {}).textContent || '';
    out.space = !!document.querySelector('.fp-num-sp');
    '37'.split('').forEach(fpType); fpType(' '); fpType(' '); '27.79'.split('').forEach(fpType);
    out.buf = fpInputBuf;
    fpConfirmCoord('LAT');
    out.lonTitle = document.getElementById('fp-mode-title').textContent;
    fpInputBuf = '12626.47'; fpConfirmCoord('LON');
    out.wp1 = S.wps[0] && [S.wps[0].lat, S.wps[0].lon];
    // MGRS — 한 칸, 지역 · 칸은 지금 자리로 채워 둔다
    setUnitSet('coord', 'mgrs');
    fpGo('ADD');
    out.addMg = document.getElementById('fp-content-area').textContent;
    out.expHead = coordGridHead(S.lat, S.lon);
    fpGo('LAT');
    out.title = document.getElementById('fp-mode-title').textContent;
    const inp = document.getElementById('fp-grid-in');
    out.seed = inp && inp.value;
    '21424'.split('').forEach(fpType); fpType(' '); '59640'.split('').forEach(fpType);
    out.gridBuf = fpInputBuf;
    document.querySelector('[data-act="fpConfirmGrid"]').click();
    out.wp2 = S.wps[1] && [S.wps[1].lat, S.wps[1].lon];
    const exp = coordParseGrid(out.expHead + '21424 59640'); out.exp2 = exp && [exp.lat, exp.lon];
    // 칸 글자를 자판으로 바꾼 것 · 여섯 자리
    fpGo('LAT');
    const inp2 = document.getElementById('fp-grid-in');
    inp2.value = '52s cf 214 596'; inp2.dispatchEvent(new Event('input'));
    document.querySelector('[data-act="fpConfirmGrid"]').click();
    out.wp3 = S.wps[2] && [S.wps[2].lat, S.wps[2].lon];
    // C — 숫자만 지운다
    fpGo('LAT'); '123'.split('').forEach(fpType); fpGridClear();
    out.cleared = fpInputBuf; out.wp0Head = coordGridHead(S.wps[0].lat, S.wps[0].lon);
    // 틀린 MGRS — 알리고 넣지 않는다
    const al = []; const oa = uiAlert; uiAlert = m => { al.push(m); return Promise.resolve(); };
    try { fpInputBuf = '52S ZZ 1 2'; const i3 = document.getElementById('fp-grid-in'); if (i3) i3.value = fpInputBuf; fpConfirmGrid(); } finally { uiAlert = oa; }
    out.badAlert = al[0] || ''; out.n = S.wps.length;
    // 고치기 — 지금 값을 보여 주고, 그 지점의 칸으로 채운다
    fpWptOpen(0);
    out.wptLine = (document.querySelector('[data-act="fpWptCoord"]') || {}).textContent || '';
    document.querySelector('[data-act="fpWptCoord"]').click();
    out.editSeed = (document.getElementById('fp-grid-in') || {}).value;
    out.editNow = document.getElementById('fp-content-area').textContent;
    fpGo('LIST');
    setUnitSet('coord', 'dms');
    return out;
  });
  t.ok(/LAT\/LON/.test(w.addTxt) && /좌표를 직접 넣는다 — 도분/.test(w.addTxt) && /MGRS/.test(w.addMg) && /— MGRS/.test(w.addMg), '추가 방법 목록에 고른 꼴이 보인다');
  t.ok(/37 27\.79/.test(w.ddmHint) && w.space && w.buf === '37 27.79', `도분 안내 · 띄어 쓰기 단추(두 번 눌러도 한 칸) (${w.ddmHint})`);
  t.ok(/LONGITUDE ENTRY · 도분/.test(w.lonTitle) && w.wp1 && Math.abs(w.wp1[0] - 37.46317) < 1e-4 && Math.abs(w.wp1[1] - 126.44117) < 1e-4,
    `도분으로 넣은 경로점 (${w.wp1 && w.wp1.map(x => x.toFixed(5))})`);
  t.ok(w.title === 'MGRS ENTRY' && /^52S [A-Z]{2} $/.test(w.seed) && w.seed === w.expHead && w.gridBuf === w.expHead + '21424 59640', `MGRS 한 칸 — 머리(지금 자리)는 채워 두고 숫자만 (${w.gridBuf})`);
  t.ok(w.wp2 && w.exp2 && Math.abs(w.wp2[0] - w.exp2[0]) < 1e-9 && Math.abs(w.wp2[1] - w.exp2[1]) < 1e-9, `MGRS 로 넣은 경로점 (${w.wp2 && w.wp2.map(x => x.toFixed(5))})`);
  t.ok(w.wp3 && w.wp3[0] < 37.5 && w.wp3[0] > 36.5, `칸 글자를 바꾼 여섯 자리(CF — 남쪽 칸) (${w.wp3 && w.wp3.map(x => x.toFixed(4))})`);
  t.eq(w.cleared, w.expHead, 'C 는 숫자만 지우고 지역 · 칸은 남긴다');
  t.ok(/MGRS 를 읽지 못했습니다/.test(w.badAlert) && w.n === 3, '틀린 MGRS 는 알리고 넣지 않는다');
  t.ok(/^52S BG \d{5} \d{5}/.test(w.wptLine.trim()), `경로점 카드의 좌표도 고른 꼴 (${w.wptLine.trim()})`);
  t.ok(w.editSeed === '52S BG ' && w.wp0Head === '52S BG ' && /지금 값 52S BG \d{5} \d{5}/.test(w.editNow), '고칠 때는 그 지점의 칸(인천 앞 BG)으로 채우고 지금 값을 보인다');

  // ── 수색 데이텀 · 표류 LKP 를 좌표로 ───────────────────────────────
  const d = await page.evaluate(async () => {
    const op = uiPrompt, asked = [];
    const out = {};
    try {
      setUnitSet('coord', 'ddm');
      uiPrompt = (m, def) => { asked.push([m, def]); return Promise.resolve('52S CG 21424 59640'); };
      sarOpen(35.0, 129.0);
      out.sarLink = !!document.querySelector('#ui-sheet[data-id="sar"] [data-act="sarDatumAsk"]');
      await sarDatumAsk();
      out.sar = [_sar.lat, _sar.lon];
      out.sarHtml = document.querySelector('#ui-sheet[data-id="sar"] .sh-body').innerHTML;
      uiSheetClose();
      uiPrompt = () => Promise.resolve('SEL 270 20');
      drOpen(35.0, 129.0);
      out.drLink = !!document.querySelector('#ui-sheet[data-id="drift"] [data-act="drAsk"]');
      await drAsk();
      out.dr = [_dr.lat, _dr.lon];
      uiPrompt = () => Promise.resolve('아무 글');
      const toasts = []; const ot = uiToast; uiToast = (m, k) => toasts.push([m, k]);
      try { await drAsk(); } finally { uiToast = ot; }
      out.drKeep = [_dr.lat, _dr.lon]; out.toast = toasts[0];
      uiSheetClose(); drClear();
    } finally { uiPrompt = op; setUnitSet('coord', 'dms'); }
    out.def = asked[0] && asked[0][1]; out.msg = asked[0] && asked[0][0];
    const v = ENR_VORS.find(x => x.id === 'SEL');
    out.selD = distance(v.lat, v.lon, out.dr[0], out.dr[1]);
    return out;
  });
  t.ok(d.sarLink && d.drLink, '수색 패턴 · 표류 창에 "좌표 넣기"');
  t.ok(d.def === '35°00.00′N 129°00.00′E' && /수색 데이텀 좌표/.test(d.msg) && /37 12\.50N 125 48\.30E · MGRS/.test(d.msg), `처음 값은 고른 꼴 · 보기 글도 고른 꼴부터 (${d.def})`);
  t.ok(Math.abs(d.sar[0] - 37.5665) < 1e-4 && Math.abs(d.sar[1] - 126.978) < 1e-4 && /37°33\.99′N 126°58\.68′E/.test(d.sarHtml), '수색 데이텀을 MGRS 로 넣어도 창은 고른 꼴(도분)로');
  t.ok(Math.abs(d.selD - 20) < 0.05, `표류 LKP 를 VOR 래디얼 거리로 (SEL 에서 ${d.selD.toFixed(2)} NM)`);
  t.ok(d.drKeep[0] === d.dr[0] && d.toast && d.toast[1] === 'warn', '못 읽는 글은 알리고 그대로 둔다');

  // ── 처음 설정 · D→ 칸 보기 글 ─────────────────────────────────────
  const x = await page.evaluate(() => {
    setUnitSet('coord', 'mgrs');
    const setup = dsSetupHtml();
    dtoOpen();
    const ph = document.getElementById('dto-q').getAttribute('placeholder');
    uiSheetClose();
    setUnitSet('coord', 'dms');
    return { setup: /좌표 체계/.test(setup) && /dsSetupUnit/.test(setup) && /\["coord","mgrs"\]|&quot;coord&quot;|coord/.test(setup), ph };
  });
  t.ok(x.setup, '처음 1분 설정에도 좌표 체계');
  t.ok(/좌표\(MGRS 52S CG 123 456 · 37 12\.50N 125 48\.30E\)/.test(x.ph), `D→ 찾기 칸 보기 글이 고른 꼴부터 (${x.ph})`);
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' / ')}`);
}
