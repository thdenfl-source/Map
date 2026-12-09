// 비행 안전·운용·자료 — 지형 경보 · 자동 넘김 · 공역 고도 · NRST · 비상 · 일몰 · 연료 · 기상 ·
//                     자동 녹화 · 바람 · 경로 편집 · 경로 지도 · 로그북 · 백업 · QR · PFD 단추 ·
//                     저장 칸 분리 · CI
import fs from 'node:fs';
import { openAppHttp } from '../lib/env.mjs';
export const name = '비행 안전·운용';

const ROOT = new URL('../../', import.meta.url);

export async function run(filePage, t) {
  const app = await openAppHttp(filePage.context().browser(), { viewport: { width: 412, height: 860 } });
  try { await runOn(app.page, t); } finally { await app.close(); }
}

const FLY = `(lat, lon, kt, alt) => { gpsMode = true; lastGpsMs = Date.now(); _gpsPrev = { lat, lon, ms: Date.now(), alt }; S.lat = lat; S.lon = lon; S.spd = kt; S.alt = alt; }`;

async function runOn(page, t) {
  await page.evaluate(() => { window.__dl = []; _trkDownload = (n, x, m) => window.__dl.push({ n, x, m }); });

  // ── 1. 지형 경보는 T-CUT 을 꺼 둬도 돈다 ──────────────────────────────
  const taws = await page.evaluate((fly) => {
    const f = eval(fly);
    const keep = _tcElev;
    _tcElev = () => 300;                      // 사방이 300m(984ft) 지형
    const tcutOff = document.getElementById('map-wrap').classList.contains('tcut-off');
    f(37.5, 127.0, 90, 800);  const low = tawsCheck();
    f(37.5, 127.0, 90, 3000); const high = tawsCheck();
    f(37.5, 127.0, 0, 800);   const ground = tawsCheck();      // 땅 위(멈춤)
    inhibTaws = true; f(37.5, 127.0, 90, 800); const inh = tawsCheck(); inhibTaws = false;
    _tcElev = keep; gpsMode = false; tawsCheck();
    return { tcutOff, low, high, ground, inh };
  }, FLY);
  t.ok(taws.tcutOff && taws.low, 'T-CUT 이 접혀 있어도 지형 경보가 울린다');
  t.ok(!taws.high && !taws.ground && !taws.inh, '여유가 있거나 · 땅에 서 있거나 · INHIBIT 면 울리지 않는다');

  // ── 2. GPS 비행에서도 웨이포인트를 넘긴다 ───────────────────────────
  const seq = await page.evaluate((fly) => {
    const f = eval(fly);
    const set = () => { S.wps = [{ ident: 'AAA', lat: 37.0, lon: 127.0 }, { ident: 'BBB', lat: 37.5, lon: 127.0 }, { ident: 'CCC', lat: 38.0, lon: 127.0 }];
                        S.awp = 1; S.fwp = 0; suspOn = false; obsOn = false; _seqLast = { key: '', at: 0 }; };
    const r = {};
    set(); f(37.5 - 0.2 / 60, 127.0, 100, 2000); r.near = gpsSeqCheck() && S.awp === 2;
    set(); f(37.5 + 1.0 / 60, 127.0, 100, 2000); r.abeam = gpsSeqCheck() && S.awp === 2;      // 1NM 지나쳤다
    set(); f(37.5 - 1.0 / 60, 127.0, 100, 2000); r.before = gpsSeqCheck() || S.awp !== 1;    // 아직 1NM 앞
    set(); suspOn = true; f(37.5 - 0.1 / 60, 127.0, 100, 2000); r.susp = gpsSeqCheck() || S.awp !== 1; suspOn = false;
    set(); f(37.5 - 0.2 / 60, 127.0, 100, 2000); gpsMode = false; r.sim = gpsSeqCheck();
    S.wps = []; S.awp = -1; updateWpMarkers();
    return r;
  }, FLY);
  t.ok(seq.near, '지점 0.3NM 안에 들면 다음 지점으로 넘긴다');
  t.ok(seq.abeam, '지점을 지나쳐도(1NM 뒤) 다음 지점으로 넘긴다');
  t.ok(!seq.before && !seq.susp && !seq.sim, '지점 앞 · SUSP 중 · GPS 가 아니면 넘기지 않는다');

  // ── 3. 공역 경보는 높이를 본다 ──────────────────────────────────────
  const asp = await page.evaluate((fly) => {
    const f = eval(fly);
    const r = {};
    const R = s => { const x = aspcAltRange(s, 500); return x ? [x.lo, x.hi].map(v => v === Infinity ? 'UNL' : v === -Infinity ? 'GND' : v).join('~') : null; };
    r.parse = ['FL150/GND', 'SFC~1,500ft', '3 000 ft AGL/GND', 'FL 400 / 10 000 ft AMSL', 'FL 185', 'VFR 통과 시 교신'].map(R);
    const a = AIRSPACE_DB.find(x => x.circle && x.alt === 'SFC~1,500ft') || AIRSPACE_DB.find(x => x.circle && /~1,500ft/.test(x.alt || ''));
    const keep = { on: aspcOn[a.id], inh: inhibAspc };
    aspcOn[a.id] = true; inhibAspc = false;
    const el = document.getElementById('aspc-alert');
    f(a.circle.c[0], a.circle.c[1], 90, 3000); _aspcAlertState = {}; _aspcAlertCheck(); r.high = { cls: el.className, txt: el.textContent };
    f(a.circle.c[0], a.circle.c[1], 90, 1000); _aspcAlertState = {}; _aspcAlertCheck(); r.low = { cls: el.className };
    aspcOn[a.id] = keep.on; inhibAspc = keep.inh; gpsMode = false; _aspcAlertCheck();
    r.name = a.name;
    return r;
  }, FLY);
  t.eq(asp.parse.join(' | '), 'GND~15000 | GND~1500 | GND~3500 | 10000~40000 |  | ', `공역 고도 글자를 읽는다 (${asp.parse.join(' | ')})`);
  t.ok(asp.high.cls === 'clear' && /위로 통과 · 상한 1,500ft/.test(asp.high.txt), `한계보다 높으면 경보 대신 '위로 통과' (${asp.high.txt})`);
  t.eq(asp.low.cls, 'inside', '높이 안이면 종전처럼 진입 경보');

  // ── 4·5. NRST · 비상 화면 ──────────────────────────────────────────
  const nr = await page.evaluate(() => {
    S.lat = 37.5581; S.lon = 126.7911; S.alt = 1500;
    const L = nrstList(10);
    setSolo('cdu'); switchMode('NRST');
    const rows = document.querySelectorAll('#mainContentArea .nrst-row').length;
    const first = document.querySelector('#mainContentArea .nrst-row .nrst-id').textContent;
    return { first: L[0].icao, d: L[0].d, sorted: L.every((x, i) => !i || L[i - 1].d <= x.d), rows, firstTxt: first,
             rail: !!document.getElementById('nrst-btn') };
  });
  t.ok(nr.first === 'RKSS' && nr.d < 0.1 && nr.sorted, `가까운 순서로 (첫째 ${nr.first} ${nr.d.toFixed(2)}NM)`);
  t.ok(nr.rows === 10 && /RKSS/.test(nr.firstTxt) && nr.rail, 'NRST 화면 10곳 · 지도 버튼 줄에 NRST');
  await page.click('#mainContentArea .nrst-row:nth-child(2) [data-act="nrstDirect"]');
  await page.waitForTimeout(200);
  const nd = await page.evaluate(() => ({ wp: S.wps[S.awp] && S.wps[S.awp].ident, live: S.dtoLive, solo: _soloCurrent }));
  t.ok(nd.wp && nd.live && nd.solo === 'map', `D→ 를 누르면 그 공항으로 곧장, 지도를 연다 (${nd.wp})`);
  const em = await page.evaluate(() => {
    S.wps = []; S.awp = -1; updateWpMarkers();
    S.lat = 37.45; S.lon = 127.0; S.alt = 2500;
    setSolo('cdu'); switchMode('EMERG');
    const body = document.getElementById('mainContentArea').innerText;
    return { body, txt: emergencyText(emergencyInfo()), vor: nearestVor() };
  });
  t.ok(/현재 위치/.test(em.body) && em.body.includes(decToDMSsafe(37.45)), '비상 화면 — 좌표를 크게');
  t.ok(/SEL R-0\d\d · \d+\.\dNM/.test(em.body.replace(/\s+/g, ' ')) && em.vor.id === 'SEL', `가까운 VOR 기준 방사선·거리 (${em.vor.id} R-${Math.round(em.vor.radial)})`);
  t.ok(/121\.5/.test(em.body) && /7700/.test(em.body) && /MAYDAY/.test(em.body), '비상 주파수·7700·MAYDAY 순서');
  t.ok(/\[위치\]/.test(em.txt) && /VOR 기준/.test(em.txt) && /가장 가까운 공항/.test(em.txt), '복사할 위치 글');

  // ── 기준 공항 — ICAO 를 넣으면 그 공항 기준으로 ─────────────────────
  const ref = await page.evaluate(async () => {
    const out = {};
    emergRefClear();
    const R = AIRPORTS_KR.find(a => a.icao === 'RKSS');
    const p = destPoint(R.lat, R.lon, 45, 12);               // 김포에서 진북 045° 12NM
    S.lat = p[0]; S.lon = p[1];
    S.wps = [{ ident: 'RKSS', lat: R.lat, lon: R.lon }, { ident: 'RKTU', lat: 36.7166, lon: 127.499 }]; S.awp = 1;
    setSolo('cdu'); switchMode('EMERG');
    const m = () => document.getElementById('mainContentArea');
    out.none = !!m().querySelector('[data-act="emergRefSet"]') && !m().querySelector('#em-ref');
    out.chips = [...m().querySelectorAll('.em-ref-chip')].map(c => c.textContent).join(',');
    const keep = uiPrompt; uiPrompt = async () => 'rkss';
    m().querySelector('[data-act="emergRefSet"]').click();
    await new Promise(r => setTimeout(r, 50)); uiPrompt = keep;
    const e = emergencyInfo();
    out.ref = e.ref && { icao: e.ref.icao, radial: Math.round(e.ref.radial), d: +e.ref.d.toFixed(1), dir: e.ref.dir, toBrg: Math.round(e.ref.toBrg) };
    out.want = Math.round(toMag(45));
    out.box = (m().querySelector('#em-ref') || {}).innerText || '';
    out.txt = emergencyText(e);
    out.stored = localStorage.getItem('emergRefApt');
    // 다른 공항(칩) · 이름으로 · 없는 공항
    m().querySelector('.em-ref-chip[data-act="emergRefPick"]').click();
    out.chip = emergRefIcao;
    out.byName = emergRefPick('김포') && emergRefIcao;
    const ka = uiAlert; let alerted = ''; uiAlert = (x) => { alerted = String(x); };
    out.bad = emergRefPick('ZZZZ'); out.kept = emergRefIcao; out.alert = alerted; uiAlert = ka;
    m().querySelector('.em-ref-x').click();
    out.cleared = !emergRefIcao && !localStorage.getItem('emergRefApt') && !m().querySelector('#em-ref');
    S.wps = []; S.awp = -1;
    return out;
  });
  t.ok(ref.none && ref.chips === 'RKSS,RKTU', `처음에는 '기준 공항 고르기' · 비행계획 공항 단추 (${ref.chips})`);
  t.ok(ref.ref && ref.ref.icao === 'RKSS' && Math.abs(ref.ref.radial - ref.want) <= 1 && Math.abs(ref.ref.d - 12) < 0.05 && ref.ref.dir === '북동',
    `ICAO(소문자도)를 넣으면 그 공항 기준 방위 · 거리 (${JSON.stringify(ref.ref)})`);
  t.ok(Math.abs(((ref.ref.toBrg - ref.ref.radial + 360) % 360) - 180) <= 1, `공항까지 방위는 그 반대 (${ref.ref.toBrg}°)`);
  t.ok(new RegExp(`RKSS 기준 0${ref.want}° · 12NM 북동쪽`).test(ref.box.replace(/\s+/g, ' ')), `화면에 크게 (${ref.box.replace(/\s+/g, ' ').slice(0, 60)})`);
  t.ok(new RegExp(`RKSS\\(.+\\) 기준 0${ref.want}° 12\\.0NM — 북동쪽`).test(ref.txt) && /가장 가까운 공항/.test(ref.txt), '복사할 위치 글에도 — 가장 가까운 공항은 그대로');
  t.eq(ref.stored, 'RKSS', '고른 공항은 기기에 남는다');
  t.eq(ref.chip, 'RKTU', '비행계획 공항 단추로 바로 바꾼다');
  t.eq(ref.byName, 'RKSS', '공항 이름으로도 찾는다');
  t.ok(ref.bad === false && ref.kept === 'RKSS' && /찾지 못했습니다/.test(ref.alert), '없는 공항이면 알리고 그대로 둔다');
  t.eq(ref.cleared, true, '✕ 로 지운다');

  // ── 6. 일몰·박명 ────────────────────────────────────────────────
  const sun = await page.evaluate(() => {
    S.lat = 37.5; S.lon = 127.0;
    const st = _sunTimes(37.5, 127.0, new Date());
    const set = st.set.getTime(), dusk = st.dusk.getTime();
    const a = sunState(set - 2 * 3600000), b = sunState(dusk - 20 * 60000), c = sunState(dusk + 3600000);
    const realNow = Date.now;
    window.__said = [];
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speak(u) { window.__said.push(u.text); }, cancel() {}, getVoices() { return []; } } });
    Date.now = () => dusk - 28 * 60000;
    _sunSaid = {}; sunAlertTick(); sunAlertTick();
    const chip = sunChipHtml();
    Date.now = realNow;
    delete window.speechSynthesis;
    return { a: a.phase, b: b.phase, c: c.phase, said: window.__said, chip };
  });
  t.ok(sun.a === 'day' && sun.b === 'twilight' && sun.c === 'night', '낮 · 박명 · 야간을 가른다');
  t.ok(sun.said.filter(s => /30분 전/.test(s)).length === 1, `박명 끝 30분 전에 한 번 말한다 (${sun.said.join('/')})`);
  t.ok(/st-chip warn/.test(sun.chip) && /일몰|박명/.test(sun.chip), '30분 안이면 상태 칩이 주황');

  // ── 7·10. 연료 · 바람 ───────────────────────────────────────────
  const fw = await page.evaluate(() => {
    const tri = windTriangle(0, 100, { dir: 90, kt: 20 });
    localStorage.setItem('fplPlanKt', '100');
    localStorage.setItem('fplWind', JSON.stringify({ dir: 90, kt: 20 }));
    localStorage.setItem('fplFuel', JSON.stringify({ fob: 100, burn: 120, reserveMin: 30, unit: 'L' }));
    gpsMode = false; S.running = false; S.lat = 37.0; S.lon = 127.0;
    S.wps = [{ ident: 'P0', lat: 37.0, lon: 127.0 }, { ident: 'P1', lat: 37.5, lon: 127.0 }, { ident: 'P2', lat: 38.0, lon: 127.0 }];
    S.awp = 0; S.fwp = -1;
    const LT = fpLegTimes();
    setSolo('plan'); fpGo('LIST');
    const sum = document.querySelector('#fp-content-area .fp-sum2').innerText.replace(/\s+/g, ' ');
    const row = document.querySelectorAll('#fp-content-area .fp-wp-sub')[1].innerText.replace(/\s+/g, ' ');
    localStorage.setItem('fplFuel', JSON.stringify({ fob: 200, burn: 120, reserveMin: 30, unit: 'L' }));
    const ok = fpLegTimes();
    ['fplPlanKt', 'fplWind', 'fplFuel'].forEach(k => localStorage.removeItem(k));
    return { tri, gs: LT.rows[1].legGs, hdg: LT.rows[1].legHdg, fuel: LT.rows.map(r => r.fuelAt), low: LT.fuelLow, sum, row, okLow: ok.fuelLow };
  });
  t.ok(Math.abs(fw.tri.wca - 11.54) < 0.05 && Math.abs(fw.tri.gs - 97.98) < 0.05, `바람 삼각형 (WCA ${fw.tri.wca.toFixed(2)}° · GS ${fw.tri.gs.toFixed(1)}kt)`);
  t.ok(Math.abs(fw.gs - 97.98) < 0.1 && /HDG 0(19|20|21)°/.test(fw.row), `구간에 바람 보정 기수를 보여 준다 (${fw.row})`);
  t.ok(fw.fuel[1] < 100 && fw.fuel[2] < fw.fuel[1], `지점마다 남는 연료 (${fw.fuel.map(v => v && v.toFixed(0)).join(' → ')})`);
  t.ok(fw.low && /부족/.test(fw.sum) && !fw.okLow, `도착 시 예비량 아래면 '부족' (${fw.sum})`);

  // ── 8. 출발·도착 기상 ───────────────────────────────────────────
  const wx = await page.evaluate(async () => {
    const p = s => metarParse(s).cat;
    const cats = [p('RKSS 300830Z 27010KT 9999 FEW030'), p('RKSS 300830Z 27010KT 4000 BR BKN012'), p('RKSS 300830Z 0800 FG VV002'), p('RKSS 300830Z CAVOK')];
    const keep = _ivaoMetar;
    _ivaoMetar = async (icao) => icao === 'RKSS' ? `RKSS 300830Z 27010KT 9999 FEW030 08/M02 Q1021` : `RKPC 300830Z 18015KT 1200 RA OVC004 12/11 Q1012`;
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'WP1', lat: 35.0, lon: 126.6 }, { ident: 'RKPC', lat: 33.51, lon: 126.49 }];
    S.awp = 0; for (const k in _fpWx) delete _fpWx[k];
    setSolo('plan'); fpGo('LIST');
    await fpWxRefresh(true);
    const html = document.getElementById('fp-wx').innerText, mini = document.getElementById('fp-wx-mini').innerHTML;
    _ivaoMetar = keep;
    return { cats, ap: fpWxAirports(), html, mini };
  });
  t.eq(wx.cats.join(','), 'VFR,MVFR,IFR,VFR', '시정·운고로 VFR · 주의 · IFR 를 가른다');
  t.eq(wx.ap.join(','), 'RKSS,RKPC', '출발·도착 공항을 고른다');
  t.ok(/VFR/.test(wx.html) && /IFR/.test(wx.html) && /RKPC 300830Z/.test(wx.html) && /#ff5252/.test(wx.mini), 'PLAN 아래 METAR 와 색 점');

  // ── 9. 자동 녹화 ───────────────────────────────────────────────
  const ar = await page.evaluate(async (fly) => {
    const f = eval(fly);
    if (_trkRec) toggleTrackRec();
    if (!autoRecOn) autoRecToggle();
    const t0 = Date.now();
    f(37.5, 127.0, 60, 1000); autoRecTick(t0); autoRecTick(t0 + 20000);
    const r1 = _trkRec;
    autoRecTick(t0 + 31000);
    const r2 = _trkRec;
    for (let i = 1; i <= 3; i++) { f(37.5 + i * 0.01, 127.0, 60, 1000); _trkCapture(); }   // 날며 점을 모은다
    f(37.5, 127.0, 2, 0); autoRecTick(t0 + 40000); autoRecTick(t0 + 100000);
    const r3 = _trkRec;
    autoRecTick(t0 + 161000);
    const r4 = _trkRec;
    gpsMode = false;
    return { r1, r2, r3, r4 };
  }, FLY);
  // 끝나면 '비행 기록에 저장했습니다' 창이 뜬다(기록 저장 뒤) — 닫아 둔다
  await page.waitForSelector('.ui-dlg-back', { timeout: 5000 }).catch(() => null);
  const endDlg = await page.evaluate(() => document.querySelector('.ui-dlg-back')?.innerText || '');
  t.ok(/비행 기록에 저장/.test(endDlg), '저절로 끈 녹화도 비행 기록에 남는다');
  await page.evaluate(() => document.querySelectorAll('.ui-dlg-back').forEach(d => (d.querySelector('button:not(.ui-dlg-ok)') || d.querySelector('.ui-dlg-ok')).click()));
  t.ok(!ar.r1 && ar.r2, '30kt 넘게 30초 날면 저절로 녹화를 켠다');
  t.ok(ar.r3 && !ar.r4, '2분 멈춰 서면 저절로 끈다(비행 기록에 저장)');

  // ── 12. 지도에서 경로 고치기 ──────────────────────────────────────
  await page.evaluate(() => {
    setSolo('map'); S.wps = [{ ident: 'AAA', lat: 37.40, lon: 126.90 }, { ident: 'BBB', lat: 37.40, lon: 127.10 }];
    S.awp = 1; S.fwp = -1; updateWpMarkers(); leafMap.setView([37.40, 127.0], 11, { animate: false });
  });
  await page.waitForTimeout(300);
  const leg = await page.evaluate(() => {
    const p = document.querySelector('path.re-leg'); const r = p.getBoundingClientRect();
    const c = leafMap.latLngToContainerPoint([37.40, 127.0]), m = leafMap.getContainer().getBoundingClientRect();
    return { x: m.left + c.x, y: m.top + c.y, has: !!p, c0: leafMap.getCenter() };
  });
  await page.mouse.move(leg.x, leg.y); await page.mouse.down();
  await page.mouse.move(leg.x + 10, leg.y + 30, { steps: 4 }); await page.mouse.move(leg.x + 20, leg.y + 60, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  const ins = await page.evaluate(() => ({ ids: S.wps.map(w => w.ident).join(','), mid: S.wps[1], awp: S.awp, center: leafMap.getCenter() }));
  t.ok(leg.has && ins.ids === 'AAA,WP1,BBB' && ins.mid.lat < 37.40, `경로 선을 끌면 그 자리에 새 지점이 생긴다 (${ins.ids})`);
  t.eq(ins.awp, 2, '활성 지점은 그대로 BBB 를 가리킨다');
  t.ok(Math.abs(ins.center.lat - leg.c0.lat) < 1e-9 && Math.abs(ins.center.lng - leg.c0.lng) < 1e-9, '끄는 동안 지도는 움직이지 않는다');
  const mv = await page.evaluate(() => {
    const w = routeMoveWp(0, 37.45, 126.95);
    return { ident: w.ident, lat: S.wps[0].lat, undo: !!document.querySelector('.ui-toast .ui-toast-act') };
  });
  t.ok(mv.ident === 'WP2' && mv.lat === 37.45 && mv.undo, '이름 있는 지점을 옮기면 WPn 으로 바뀌고 되돌릴 수 있다');
  await page.evaluate(() => [...document.querySelectorAll('.ui-toast .ui-toast-act')].pop().click());
  await page.waitForTimeout(150);
  t.eq(await page.evaluate(() => S.wps[0].ident + '@' + S.wps[0].lat), 'AAA@37.4', '끈 바로 뒤에도 되돌리기가 눌린다(원래 지점이 돌아온다)');

  // ── 13. 경로 지도 미리 받기 ──────────────────────────────────────
  const rt = await page.evaluate(async () => {
    S.wps = [{ ident: 'A', lat: 37.5, lon: 126.8 }, { ident: 'B', lat: 36.7, lon: 127.5 }];
    const tiles = routeTiles(S.wps, 8, 12, 5);
    const zs = [...new Set(tiles.map(x => x.z))].join(',');
    const keepF = window.fetch, keepC = uiConfirm;
    let n = 0; window.fetch = async () => { n++; return {}; };
    uiConfirm = async () => true;
    // 미리 받기는 허락한 공급처에서만(27-tiles) — 약관이 허락한 직접 입력 공급처로
    const keepT = localStorage.getItem('tileSrc');
    localStorage.setItem('tileSrc', JSON.stringify({ map: 'custom', sat: 'custom', custom: { map: { url: 'https://tiles.example.test/m/{z}/{x}/{y}.png', attr: 'X', offline: true }, sat: { url: 'https://tiles.example.test/s/{z}/{x}/{y}.jpg', attr: 'X', offline: true } } }));
    const job = await routePrefetch();
    if (keepT == null) localStorage.removeItem('tileSrc'); else localStorage.setItem('tileSrc', keepT);
    window.fetch = keepF; uiConfirm = keepC;
    return { total: tiles.length, zs, n, done: job.done };
  });
  t.ok(rt.zs === '8,9,10,11,12' && rt.total > 50 && rt.total < 1500, `경로 띠의 타일 (${rt.total}개, 줌 ${rt.zs})`);
  t.ok(rt.n === rt.total && rt.done === rt.total, `모두 받는다 (${rt.done}/${rt.total})`);

  // ── 14. 로그북 통계 · CSV ────────────────────────────────────────
  const lb = await page.evaluate(async () => {
    const t0 = Date.now() - 3600000, pts = [];
    for (let i = 0; i <= 900; i++) pts.push({ lat: 37.5583 - i * 0.002, lon: 126.7906, altM: 300, t: t0 + i * 2000 });
    const f = flogMake(pts, '김포 출발'); await flogPut(f);
    const list = await flogAll();
    const s = flogStats(list), csv = flogCsv(list);
    window.__dl = []; await flogExportCsv();
    setSolo('cdu'); switchMode('FLIGHTLOG');
    await new Promise(r => setTimeout(r, 300));
    return { n: s.n, ms: s.totalMs, csv, file: window.__dl[0], ui: document.getElementById('flog-list').innerText };
  });
  t.ok(lb.n >= 1 && lb.ms >= 1790000, `통계 (${lb.n}회 · ${Math.round(lb.ms / 60000)}분)`);
  t.ok(lb.csv.startsWith('﻿날짜,이륙,착륙') && /,RKSS,/.test(lb.csv) && /김포 출발/.test(lb.csv), 'CSV — 엑셀용 머리 · 출발 공항 · 이름');
  t.ok(/^logbook_\d{8}\.csv$/.test(lb.file.n) && /전체 비행/.test(lb.ui) && /이번 달/.test(lb.ui), '비행 기록 화면에 통계 · CSV 내보내기');

  // ── 15. 전체 백업 · 복원 ─────────────────────────────────────────
  const bk = await page.evaluate(async () => {
    localStorage.setItem('unitAlt', 'm'); localStorage.setItem('fplLib', JSON.stringify([{ id: 1, name: 'X', wps: [{ ident: 'A', lat: 1, lon: 2 }] }]));
    const b = await backupCollect();
    const json = JSON.stringify(b);
    localStorage.removeItem('unitAlt'); localStorage.removeItem('fplLib');
    const r = await backupApply(JSON.parse(json), { noReload: true });
    return { keys: Object.keys(b.ls), flights: b.flights.length, unit: localStorage.getItem('unitAlt'), lib: JSON.parse(localStorage.getItem('fplLib')).length,
             skip: 'trkRecBackup' in b.ls || 'flightSession' in b.ls, r };
  });
  t.ok(bk.keys.includes('unitAlt') && bk.keys.includes('fplLib') && bk.flights >= 1 && !bk.skip, `백업에 설정·보관함·비행 기록(${bk.flights}) — 임시 백업은 빼고`);
  t.ok(bk.unit === 'm' && bk.lib === 1 && bk.r.flights >= 1, '복원하면 되살아난다');

  // ── 16. QR 로 계획 건네기 ────────────────────────────────────────
  const qr = await page.evaluate(async () => {
    const plan = { name: '제주 정기', wps: [{ ident: 'RKSS', lat: 37.55831, lon: 126.79061 }, { ident: 'RKPC', lat: 33.51047, lon: 126.49139 }] };
    const enc = fplShareEncode(plan), dec = fplShareDecode(enc);
    const url = fplShareUrl(plan);
    const o = await fplShowQr(plan);                  // QR 라이브러리는 처음 쓸 때 붙는다
    const svg = document.querySelector('.qr-img svg'); const ok = !!svg && svg.querySelectorAll('rect,path').length > 0;
    o.back.remove();
    return { same: JSON.stringify(dec) === JSON.stringify(plan), url, ok, bad: fplShareDecode('x|A,999,1') };
  });
  t.ok(qr.same && /#fpl=/.test(qr.url), `계획을 링크에 담고 되읽는다 (${qr.url.length}자)`);
  t.ok(qr.ok && qr.bad === null, 'QR 그림을 그리고 · 엉터리 좌표는 받지 않는다');
  const sh = await page.evaluate(async (url) => {
    localStorage.setItem('fplLib', '[]');
    history.replaceState(null, '', url.slice(url.indexOf('#')));
    const p = fplCheckSharedHash();
    await new Promise(r => setTimeout(r, 200));
    const dlg = document.querySelector('.ui-dlg-back')?.innerText || '';
    const lib0 = fplLib().length;                                   // 묻기 전에는 보관함에 넣지 않는다
    document.querySelector('.ui-dlg-back .ui-dlg-ok').click();      // 받기
    await new Promise(r => setTimeout(r, 200));
    const dlg2 = document.querySelector('.ui-dlg-back')?.innerText || '';
    document.querySelector('.ui-dlg-back button:not(.ui-dlg-ok)').click();   // 보관만
    await p;
    return { dlg, dlg2, lib0, lib: fplLib().map(x => x.name), hash: location.hash };
  }, qr.url);
  t.ok(/공유받은 비행계획 '제주 정기'/.test(sh.dlg) && sh.lib0 === 0 && /불러올까요/.test(sh.dlg2) && sh.lib[0] === '제주 정기' && sh.hash === '', '링크로 열면 받을지 먼저 묻고, 받으면 보관함에 넣은 뒤 불러올지 묻는다');

  // ── 17. PFD 조작부 단추 44px ────────────────────────────────────
  const pf = await page.evaluate(async () => {
    setSolo('pfd'); await new Promise(r => setTimeout(r, 300));
    const hs = [...document.querySelectorAll('.ctrl-bar .obs-btn, .ctrl-bar .brg-tog-btn, .ctrl-bar .susp-btn, .ctrl-bar .rnp-btn, .ctrl-bar .sw-btn, .ctrl-bar .cbtn, .ctrl-bar .ctrl-lbl-btn')]
      .filter(b => b.getBoundingClientRect().width).map(b => Math.round(b.getBoundingClientRect().height));
    return { min: Math.min(...hs), n: hs.length, fs: parseFloat(getComputedStyle(document.querySelector('.ctrl-bar .susp-btn')).fontSize) };
  });
  t.ok(pf.n >= 10 && pf.min >= 44, `PFD 조작부 단추가 모두 44px 이상 (${pf.n}개, 최소 ${pf.min}px)`);
  t.ok(pf.fs >= 14, `글씨는 그대로 크게 (${pf.fs}px)`);

  // ── 19. 저장 칸 분리 ────────────────────────────────────────────
  const ns = await page.evaluate(() => {
    localStorage.setItem('zzTest', '1');
    const raw = localStorage.__raw;
    const r = { ns: localStorage.__navaidNs, rawKey: raw.getItem('navaid:zzTest'), plain: raw.getItem('zzTest'),
                listed: [...Array(localStorage.length).keys()].map(i => localStorage.key(i)).includes('zzTest') };
    localStorage.removeItem('zzTest');
    return r;
  });
  t.ok(ns.ns && ns.rawKey === '1' && ns.plain === null && ns.listed, "이 앱의 저장값에는 'navaid:' 가 붙는다(다른 앱과 섞이지 않게)");
  // 예전(이름표 없는) 값은 처음 열 때 옮겨 오고, 지우지 않는다
  await page.addInitScript(() => { try { if (!localStorage.getItem('navaid:unitDist')) localStorage.setItem('unitDist', 'km'); localStorage.setItem('otherAppKey', 'x'); } catch (e) {} });
  // 아직 옮기지 않은 예전 설치처럼 — 옮겨 온 값과 '옮겼음' 표시를 지운다
  const migFlag0 = await page.evaluate(() => localStorage.__raw.getItem('navaid#legacyMigrated'));
  t.eq(migFlag0, '1', "옮기기를 마치면 '옮겼음' 표시를 남긴다(다음부터는 켤 때 건너뛴다)");
  await page.evaluate(() => { localStorage.__raw.removeItem('navaid:unitDist'); localStorage.__raw.removeItem('navaid#legacyMigrated'); });
  await page.reload();
  await page.waitForFunction(() => typeof S === 'object' && typeof tpFolders === 'function', null, { timeout: 20000 });
  const mig = await page.evaluate(() => ({ unit: localStorage.getItem('unitDist'), raw: localStorage.__raw.getItem('unitDist'),
    other: localStorage.getItem('otherAppKey'), ver: unitDist }));
  t.ok(mig.unit === 'km' && mig.ver === 'km' && mig.raw === 'km', '예전 값을 옮겨 와 쓰고, 원래 값은 남겨 둔다');
  t.eq(mig.other, null, '다른 앱의 값은 보이지 않는다');
  // 표시가 있으면 다시 옮기지 않는다 — 다른 앱이 나중에 같은 이름을 써도 이 앱 값이 되지 않게
  // (앱을 거쳐 지운다 — 밖에서 이름표 값만 날리면 기기 안 사본이 '잃은 것'으로 보고 되살린다: keep.mjs)
  await page.evaluate(() => { localStorage.removeItem('unitDist'); localStorage.__raw.setItem('unitDist', 'nm'); });
  await page.reload();
  await page.waitForFunction(() => typeof S === 'object' && typeof tpFolders === 'function', null, { timeout: 20000 });
  const mig2 = await page.evaluate(() => ({ unit: localStorage.getItem('unitDist'), flag: localStorage.__raw.getItem('navaid#legacyMigrated'),
    listed: [...Array(localStorage.length).keys()].map(i => localStorage.key(i)).some(k => /legacyMigrated/.test(k)) }));
  t.ok(mig2.unit !== 'nm' && mig2.unit !== 'km' && mig2.flag === '1' && !mig2.listed, "'옮겼음' 표시가 있으면 다시 옮기지 않고, 표시는 저장값 목록에 끼지 않는다");
  // 저장값 이름 목록 기억 — 넣고 지우면 곧바로 목록에 반영
  const kc = await page.evaluate(() => {
    const names = () => [...Array(localStorage.length).keys()].map(i => localStorage.key(i));
    const n0 = localStorage.length;
    localStorage.setItem('zzKc1', 'a'); const add = names().includes('zzKc1') && localStorage.length === n0 + 1;
    localStorage.setItem('zzKc1', 'b'); const same = localStorage.length === n0 + 1;
    localStorage.removeItem('zzKc1'); const del = !names().includes('zzKc1') && localStorage.length === n0;
    localStorage.__raw.setItem('navaid:zzKc2', 'x'); const ext = names().includes('zzKc2');
    localStorage.removeItem('zzKc2');
    return { add, same, del, ext };
  });
  t.ok(kc.add && kc.same && kc.del && kc.ext, `저장값 이름 목록은 기억해 두되 넣고·고치고·지우고·밖에서 바뀐 것을 곧바로 따른다 (${JSON.stringify(kc)})`);
  const sw = fs.readFileSync(new URL('sw.js', ROOT), 'utf8');
  t.ok(/const CACHE = '(skycompass|navaid)-app-v\d+'/.test(sw) && /k\.startsWith\(APP_PREFIX\) && k !== CACHE/.test(sw), '서비스 워커는 이 앱의 옛 캐시만 지운다(지도 타일·다른 앱 캐시는 그대로)');

  // ── 20. PR 마다 테스트 ───────────────────────────────────────────
  const wf = fs.readFileSync(new URL('.github/workflows/test.yml', ROOT), 'utf8');
  t.ok(/pull_request/.test(wf) && /tests\/run\.mjs/.test(wf) && /check-syntax/.test(wf) && /check-swver/.test(wf), 'PR 마다 문법·캐시 버전·전체 테스트를 돌린다');
}

// 비상 화면의 좌표 표기(도·분·초) — 앱의 decToDMS 와 같은 모양인지만 본다
function decToDMSsafe(v) { const d = Math.floor(v), m = Math.floor((v - d) * 60); return `${d}°${String(m).padStart(2, '0')}`; }
