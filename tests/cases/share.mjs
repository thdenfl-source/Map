// 정리 · 공유 — REC 를 비행 시작에 합치기 · PLAN 탭 · 체크리스트 · WX 단추 없애기 · 배터리 ·
// 포인트/트랙 폴더 공유 · 비행계획 공유 · 트랙 파일 → 비행계획
export const name = '정리·절전·공유';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.__toasts = []; const o = uiToast;
    uiToast = (m, ...a) => { window.__toasts.push(String(m)); return o(m, ...a); };
    window.__dl = []; _trkDownload = (n, txt, mime) => { window.__dl.push({ n, txt, mime }); };
    window.__shared = []; navigator.share = async (d) => { window.__shared.push(d); };
    navigator.canShare = () => false;
  });

  // ── 없앤 것 · 바꾼 것 ───────────────────────────────────────────
  const gone = await page.evaluate(() => {
    navGo('cdu'); switchMode('HOME');
    return { rec: !document.getElementById('rec-btn'), pfdRec: !document.getElementById('pfd-rec-btn'),
             pfdFlight: !!document.querySelector('#pfd-flight-btn.flight-start-btn'), planTab: !document.querySelector('#phone-bar [data-nav="plan"]'),
             check: !document.querySelector('[data-home="check"]') && typeof CDU_SCREENS.CHECKLIST === 'undefined' && !CDU_ACT.clOpen,
             wx: !document.getElementById('wx-btn'), fpl: !!document.querySelector('[data-home="fpl"]') };
  });
  t.ok(gone.rec && gone.pfdRec && gone.pfdFlight, 'REC 단추는 없고 PFD 에는 비행 시작 단추');
  t.ok(gone.planTab && gone.fpl, 'PLAN 탭은 없고 CDU 홈의 비행계획 단추로 연다');
  t.ok(gone.check, '체크리스트 단추 · 화면 없음');
  t.ok(gone.wx, '지도 레이어의 WX 단추 없음(공항 기호로 METAR/TAF)');

  // ── 이름 · 도구 화면 글씨 ─────────────────────────────────────────
  const nm = await page.evaluate(() => {
    navGo('cdu'); switchMode('HOME');
    const em = (document.querySelector('[data-home="emerg"] .icon-label') || {}).textContent;
    CDU_ACT.utilOpen('MENU');
    const c = document.getElementById('mainContentArea');
    const cols = [...new Set([...c.querySelectorAll('div')].map(d => getComputedStyle(d).color))];
    CDU_ACT.utilOpen('TEMP');
    const cols2 = [...new Set([...c.querySelectorAll('span, div')].map(d => getComputedStyle(d).color))];
    switchMode('HOME');
    return { em, cols, cols2, off: !c.classList.contains('util-white') };
  });
  t.eq(nm.em, '비상', 'CDU 비상 단추 이름은 "비상"(여는 화면 이름과 같게)');
  t.ok(nm.cols.join() === 'rgb(255, 255, 255)' && nm.cols2.join() === 'rgb(255, 255, 255)' && nm.off, `도구 목록 · 하위 화면 글씨는 흰색 (${nm.cols} / ${nm.cols2})`);

  // ── 배터리 ───────────────────────────────────────────────────────
  const bat = await page.evaluate(async () => {
    const r = {};
    batMode = 'auto'; BAT.level = 0.25; BAT.charging = false; r.autoLow = batSaverOn();
    BAT.charging = true; r.autoCharging = batSaverOn();
    BAT.level = 0.8; BAT.charging = false; r.autoHigh = batSaverOn();
    batMode = 'on'; r.on = batSaverOn(); batMode = 'off'; r.off = batSaverOn(); batMode = 'auto';
    // 소모 빠르기
    const now = Date.now(); BAT.samples = [{ t: now - 30 * 60e3, level: 0.8, charging: false }, { t: now, level: 0.7, charging: false }];
    r.drain = batDrainPerHour();
    // 착륙 뒤 GPS 만 켜진 채 서 있으면
    gpsMode = true; uxFlightOn = false; _trkRec = false; BAT.idleSince = 0; BAT.idleAsked = 0; window.__toasts.length = 0;
    const t0 = Date.now(); gpsIdleTick(t0); gpsIdleTick(t0 + 11 * 60e3);
    r.idle = window.__toasts.some(m => /GPS 가 10분째/.test(m)); gpsMode = false;
    // 항적 — 새 점만 잇고, 긴 항적의 백업은 10초마다
    _trkRec = true; _trkPts = [];
    const base = Date.now() - 100000;
    for (let i = 0; i < 40; i++) _trkPts.push({ lat: 37 + i * 0.001, lon: 127, altM: 0, t: base + i * 2000 });
    _trkLine = null; _trkRedraw();
    const L1 = _trkLine;
    _trkPts.push({ lat: 37.05, lon: 127, altM: 0, t: base + 41 * 2000 }); _trkRedraw();
    r.incr = _trkLine === L1 && _trkLine.getLatLngs().flat().length === 41;
    let writes = 0; const s0 = localStorage.setItem.bind(localStorage);
    localStorage.setItem = (k, v) => { if (k === 'trkRecBackup') writes++; return s0(k, v); };
    gpsMode = true; _gpsPrev = { lat: 37, lon: 127, ms: Date.now(), alt: 0 }; _trkSaveBackup._t = Date.now();
    for (let i = 0; i < 5; i++) { S.lat = 37.1 + i * 0.01; S.lon = 127; _gpsPrev.ms = Date.now(); _trkCapture(); }
    localStorage.setItem = s0;
    r.writes = writes;
    _trkRec = false; _trkPts = []; _trkRedraw(); gpsMode = false; localStorage.removeItem('trkRecBackup');
    navGo('cdu'); switchMode('SETTINGS');
    r.row = /절전 모드/.test(document.getElementById('mainContentArea').textContent);
    return r;
  });
  t.ok(bat.autoLow && !bat.autoCharging && !bat.autoHigh && bat.on && !bat.off, '절전 모드 — 자동(30% 이하 · 충전 아님) · 켬 · 끔');
  t.eq(bat.drain, 20, '배터리 소모 빠르기(%/시간)를 잰다');
  t.ok(bat.idle, '착륙 뒤 GPS 만 켜진 채 10분 — GPS 끄기를 권한다');
  t.ok(bat.incr, '녹화 중 항적 선은 새 점만 잇는다(통째로 다시 만들지 않는다)');
  t.eq(bat.writes, 0, '긴 항적의 백업은 10초마다(점마다 통째로 적지 않는다)');
  t.ok(bat.row, '설정에 절전 모드 줄');

  // ── 5. 비행계획 공유 ─────────────────────────────────────────────
  const fp = await page.evaluate(async () => {
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'SEL', lat: 37.41, lon: 126.93 }, { ident: 'RKTU', lat: 36.7186, lon: 127.4989 }];
    S.awp = 1; updateWpMarkers(); updateNav();
    navGo('plan'); fpGo('LIST');
    const btn = document.querySelector('#fp-content-area [data-act="fplShareOpen"]'), tf = !!document.querySelector('#fp-content-area [data-act="trackFileToPlan"]');
    fplShareOpen();
    const sheet = document.querySelector('#ui-sheet[data-id="share"]');
    const rows = [...sheet.querySelectorAll('.sh-row')].map(r => r.textContent);
    await shareDo('link'); const link = window.__shared.pop();
    fplShareOpen(); await shareDo('gpx'); const gpx = window.__dl.pop();
    fplShareOpen(); await shareDo('text'); const txt = window.__shared.pop();
    const back = fplShareDecode(link.url.split('#fpl=')[1]);
    return { btn: !!btn && /공유/.test(btn.textContent), tf, rows: rows.length, link: link && link.url, back: back && back.wps.map(w => w.ident).join(','),
             gpx: gpx && gpx.n, rte: gpx && (gpx.txt.match(/<rtept/g) || []).length, txt: txt && txt.text };
  });
  t.ok(fp.btn && fp.tf, 'PLAN 에 공유 · 트랙 파일 → 비행계획 단추');
  t.ok(fp.rows === 4 && /#fpl=/.test(fp.link || '') && fp.back === 'RKSS,SEL,RKTU', `링크로 보내기 — 받는 쪽에서 그대로 되살아난다 (${fp.back})`);
  t.ok(/\.gpx$/.test(fp.gpx || '') && fp.rte === 3, 'GPX 파일로 보내기(기기가 파일 공유를 못 하면 내려받기)');
  t.ok(/RKSS\n → SEL  \d{3}° [\d.]+NM/.test(fp.txt || '') && /총 [\d.]+NM · 3 WPT/.test(fp.txt || ''), '글로 보내기 — 지점 · 방위 · 거리');

  // ── 4. 포인트 · 트랙 폴더 공유 ───────────────────────────────────
  const fo = await page.evaluate(async () => {
    localStorage.setItem('tpFolders', JSON.stringify([{ name: '착륙장', icon: 'sym:g/heliport', mk: { shape: 'circle', color: '#ff5252', size: 'L', label: 'on' },
      pts: [{ name: 'H1', lat: 37.1, lon: 127.1, show: true }, { name: 'H2', lat: 37.2, lon: 127.2, show: false, icon: 'sym:b/gas' }] }]));
    localStorage.setItem('tpTrkFolders', JSON.stringify([{ name: '훈련 경로', st: { color: '#ff9800', dash: 'dash', weight: 4 },
      trks: [{ name: 'A', show: true, pts: [{ ident: 'A1', lat: 37, lon: 127 }, { ident: 'A2', lat: 37.1, lon: 127.1 }] },
             { name: 'B', show: true, pts: [{ ident: 'B1', lat: 36, lon: 127 }, { ident: 'B2', lat: 36.1, lon: 127.2 }, { ident: 'B3', lat: 36.2, lon: 127.3 }] }] }]));
    navGo('cdu'); switchMode('TRACKPOINT'); tpSetTab('POINT');
    const ptShare = !!document.querySelector('.tp-folder-row [data-act="folderShareOpen"]'), ptImp = !!document.querySelector('[data-act="folderImportFile"]');
    tpSetTab('TRACK');
    const trShare = !!document.querySelector('.tp-folder-row [data-act="folderShareOpen"]'), trPlan = !!document.querySelector('#mainContentArea [data-act="trackFileToPlan"]');
    // GPX 로 보내고 다시 읽기 — 이름 · 모양 · 기호가 되살아나는가
    const g1 = gpxFolderParse(ptFolderGpx(tpFolders()[0]), 'x.gpx');
    const g2 = gpxFolderParse(trkFolderGpx(tpTrkFolders()[0]), 'y.gpx');
    // 링크로 받기
    const url = folderShareUrl('pt', tpFolders()[0]);
    location.hash = url.split('#')[1];
    const kc = uiConfirm; uiConfirm = async () => true;
    const got = await folderCheckSharedHash();
    const url2 = folderShareUrl('trk', tpTrkFolders()[0]); location.hash = url2.split('#')[1];
    const got2 = await folderCheckSharedHash();
    uiConfirm = kc;
    const f = tpFolders(), tf = tpTrkFolders();
    folderShareOpen('trk', 0); const rows = document.querySelectorAll('#ui-sheet[data-id="share"] .sh-row').length; await shareDo('gpx'); const dl = window.__dl.pop();
    return { ptShare, ptImp, trShare, trPlan, g1: { name: g1.name, n: g1.pts.length, icon: g1.style && g1.style.icon, mk: g1.style && g1.style.mk && g1.style.mk.color, ptIcon: g1.pts[1] && g1.pts[1].icon },
             g2: { name: g2.name, n: g2.trks.length, names: g2.trks.map(x => x.name).join(','), col: g2.style && g2.style.st && g2.style.st.color },
             got, got2, newPt: f[1] && f[1].name, newPtMk: f[1] && f[1].mk && f[1].mk.color, newTrk: tf[1] && tf[1].name, newTrkCol: tf[1] && tf[1].st && tf[1].st.color, rows, dl: dl && dl.n,
             hash: location.hash };
  });
  t.ok(fo.ptShare && fo.ptImp && fo.trShare && fo.trPlan, `폴더 (${[fo.ptShare, fo.ptImp, fo.trShare, fo.trPlan]})` + ' 줄마다 공유 · 파일로 폴더 가져오기 · 트랙 파일 → 비행계획');
  t.ok(fo.g1.name === '착륙장' && fo.g1.n === 2 && fo.g1.icon === 'sym:g/heliport' && fo.g1.mk === '#ff5252' && fo.g1.ptIcon === 'sym:b/gas', '포인트 폴더 GPX — 이름 · 기호 · 모양 · 포인트 제 기호까지');
  t.ok(fo.g2.name === '훈련 경로' && fo.g2.n === 2 && fo.g2.names === 'A,B' && fo.g2.col === '#ff9800', '트랙 폴더 GPX — 트랙마다 하나 · 선 색까지');
  t.ok(fo.got && fo.got.n === 2 && fo.newPt === '착륙장 (2)' && fo.newPtMk === '#ff5252', '링크로 받은 포인트 폴더가 같은 모양으로 생긴다(이름이 겹치면 (2))');
  t.ok(fo.got2 && fo.got2.n === 2 && fo.newTrk === '훈련 경로 (2)' && fo.newTrkCol === '#ff9800', '링크로 받은 트랙 폴더');
  t.ok(fo.rows === 3 && /훈련_경로\.gpx/.test(fo.dl || '') && !/tpf=/.test(fo.hash), '트랙 폴더 공유 — 링크 · GPX · QR');

  // ── 6. 트랙 파일 → 비행계획 ─────────────────────────────────────
  const tf = await page.evaluate(async () => {
    // 녹화 항적처럼 점이 많은 선 — 직선 두 토막(꺾이는 곳 하나) + 작은 흔들림
    const pts = [];
    for (let i = 0; i <= 600; i++) pts.push({ lat: 37 + i * 0.001 + (i % 2) * 0.00002, lon: 127, t: 1e12 + i * 2000 });
    for (let i = 1; i <= 600; i++) pts.push({ lat: 37.6, lon: 127 + i * 0.001, t: 1e12 + (600 + i) * 2000 });
    const R = trackToWps(pts);
    const gpx = `<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>녹화 1</name><trkseg>` +
      pts.map(p => `<trkpt lat="${p.lat}" lon="${p.lon}"><time>${new Date(p.t).toISOString()}</time></trkpt>`).join('') + `</trkseg></trk></gpx>`;
    const g = gpxFolderParse(gpx, 'rec.gpx');
    const r = await trackApplyToPlan(g, { yes: true });
    const imp = tpTrkFolders().find(f => f.name === '가져온 트랙');
    const named = trackToWps([{ ident: 'AAA', lat: 37, lon: 127 }, { ident: 'BBB', lat: 37.1, lon: 127 }, { ident: 'CCC', lat: 37.1, lon: 127.2 }]);
    return { n: R.wps.length, first: R.wps[0].ident, last: R.wps[R.wps.length - 1].ident, corner: R.wps.some(w => Math.abs(w.lat - 37.6) < 0.002 && Math.abs(w.lon - 127) < 0.002),
             r, plan: S.wps.length, imp: imp && imp.trks.length && imp.trks[imp.trks.length - 1].pts.length, named: named.wps.map(w => w.ident).join(',') };
  });
  t.ok(tf.n <= 5 && tf.first === 'TRK-S' && tf.last === 'TRK-E' && tf.corner, `점 1,201개 항적 → 웨이포인트 ${tf.n}개(꺾이는 곳은 남긴다)`);
  t.ok(tf.r && tf.plan === tf.n && tf.imp === 1201, '비행계획으로 넣고, 원래 선은 "가져온 트랙" 폴더에 남긴다');
  t.eq(tf.named, 'AAA,BBB,CCC', '이름 붙은 경로 파일은 지점을 그대로');

  // ── 단추 글씨가 칸을 넘치지 않는다(포인트·트랙 위 줄 · PLAN 아래 줄) ──
  for (const w of [360, 390, 430]) {
    await page.setViewportSize({ width: w, height: 844 });
    const ov = await page.evaluate(async () => {
      const bad = [];
      const scan = (k, root) => root.querySelectorAll('.ui-btn').forEach(el => { if (el.getBoundingClientRect().width && (el.scrollWidth > el.clientWidth + 1)) bad.push(k + ':' + el.textContent.trim().slice(0, 16)); });
      navGo('cdu'); switchMode('TRACKPOINT'); tpSetTab('POINT'); await new Promise(r => setTimeout(r, 80)); scan('P', document.getElementById('mainContentArea'));
      tpSetTab('TRACK'); await new Promise(r => setTimeout(r, 80)); scan('T', document.getElementById('mainContentArea'));
      navGo('plan'); fpGo('LIST'); await new Promise(r => setTimeout(r, 120)); scan('PLAN', document.getElementById('fp-wrap'));
      const two = document.querySelectorAll('#fp-wrap .ui-btns.two').length;
      return { bad, two };
    });
    t.ok(!ov.bad.length && ov.two >= 1, `${w}px — 단추 글씨가 칸 안에 (${ov.bad.join(', ') || '넘침 없음'})`);
  }
}
