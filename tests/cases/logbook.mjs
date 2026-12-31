// 비행계획 보관함 · 비행 기록 · 다시 보기
import { openAppHttp } from '../lib/env.mjs';
export const name = '보관함·비행기록';

// IndexedDB 를 쓰므로 진짜 출처(http)로 띄운다
export async function run(filePage, t) {
  const app = await openAppHttp(filePage.context().browser());
  try { await runOn(app.page, t); } finally { await app.close(); }
}

const dlgOk = async (page, fill) => {
  await page.waitForSelector('.ui-dlg-back', { timeout: 3000 });
  if (fill != null) await page.fill('.ui-dlg-back .ui-dlg-in', fill);
  await page.click('.ui-dlg-back .ui-dlg-ok');
  await page.waitForTimeout(200);
};

async function runOn(page, t) {
  await page.evaluate(() => {
    localStorage.removeItem('fplLib');
    // 내려받기는 잡아 둔다
    window.__dl = [];
    _trkDownload = (name, text, mime) => window.__dl.push({ name, text, mime });
    setSolo('plan'); clearFP();
  });

  // ── ① 보관함 — 빈 화면·푸터에서 들어간다 ─────────────────────────
  const empty = await page.evaluate(() => document.getElementById('fp-content-area').innerText);
  t.ok(/저장한 계획 불러오기/.test(empty), '빈 PLAN 화면에서 보관함으로 갈 수 있다');
  await page.evaluate(() => {
    pushWP({ ident: 'RKSS', lat: 37.5583, lon: 126.7906 });
    pushWP({ ident: 'SEL', lat: 37.4194, lon: 127.0897 });
    pushWP({ ident: 'RKPC', lat: 33.5113, lon: 126.4930 });
    S.wps[1].inCrs = 150; S.wps[1].vnavAlt = 5000;
    fpGo('LIST');
  });
  const foot = await page.evaluate(() => document.getElementById('fp-footer-nav').innerText.replace(/\s+/g, ' '));
  t.ok(/보관함/.test(foot), `PLAN 푸터에 📂 보관함 이 있다 (${foot})`);
  await page.click('#fp-footer-nav [data-arg*="LIB"]');
  const libTitle = await page.evaluate(() => document.getElementById('fp-mode-title').textContent);
  t.eq(libTitle, '비행계획 보관함', '보관함 화면이 열린다');

  // 저장 — 이름 기본값은 출발→도착
  await page.click('#fp-content-area [data-act="fplLibSaveCurrent"]');
  await page.waitForSelector('.ui-dlg-back');
  const defName = await page.$eval('.ui-dlg-back .ui-dlg-in', el => el.value);
  t.eq(defName, 'RKSS → RKPC', '이름 기본값은 출발 → 도착');
  await dlgOk(page, '제주 정기');
  const saved = await page.evaluate(() => ({ lib: fplLib(), list: document.getElementById('fp-content-area').innerText }));
  t.eq(saved.lib.length, 1, '보관함에 하나 들어간다');
  t.ok(saved.lib[0].name === '제주 정기' && saved.lib[0].wps[1].inCrs === 150 && saved.lib[0].wps[1].vnavAlt === 5000,
    '웨이포인트의 세부(진입 코스·VNAV 고도)까지 담는다');
  t.ok(/제주 정기/.test(saved.list) && /3 WPT/.test(saved.list) && /RKSS · SEL · RKPC/.test(saved.list), '목록에 이름·WPT 수·경로가 보인다');
  // 깊은 복사 — 지금 계획을 고쳐도 보관본은 그대로
  t.eq(await page.evaluate(() => { S.wps[1].inCrs = 999; return fplLib()[0].wps[1].inCrs; }), 150, '보관본은 지금 계획과 묶이지 않는다');

  // 같은 이름 → 덮어쓸지 묻는다
  await page.click('#fp-content-area [data-act="fplLibSaveCurrent"]');
  await dlgOk(page, '제주 정기');
  const ask = await page.evaluate(() => document.querySelector('.ui-dlg-back')?.innerText || '');
  t.ok(/덮어쓸까요/.test(ask), '같은 이름이면 덮어쓸지 묻는다');
  await page.click('.ui-dlg-back .ui-dlg-ok');
  await page.waitForTimeout(150);
  t.ok(await page.evaluate(() => fplLib().length === 1 && fplLib()[0].wps[1].inCrs === 999), '덮어쓰면 하나로 남는다');

  // 불러오기 — 비어 있으면 바로, 계획이 있으면 묻는다
  const id = await page.evaluate(() => fplLib()[0].id);
  await page.evaluate(() => { clearFP(); });
  await page.evaluate((id) => { fplLibLoad(id); }, id);
  await page.waitForTimeout(200);
  const ld = await page.evaluate(() => ({ wps: S.wps.map(w => w.ident).join(), awp: S.awp, mode: fpMode }));
  t.ok(ld.wps === 'RKSS,SEL,RKPC' && ld.awp === 0 && ld.mode === 'LIST', `불러오면 그 계획이 활성 계획이 된다 (${ld.wps})`);
  await page.evaluate((id) => { S.wps.pop(); fpGo('LIB'); fplLibLoad(id); }, id);
  const ask2 = await page.evaluate(() => document.querySelector('.ui-dlg-back')?.innerText || '');
  t.ok(/바꿀까요/.test(ask2), '지금 계획이 있으면 바꿀지 묻는다');
  await page.click('.ui-dlg-back .ui-dlg-ok');
  await page.waitForTimeout(200);
  t.eq(await page.evaluate(() => S.wps.length), 3, '바꾸기를 고르면 바꾼다');

  // 내보내기 → 가져오기(JSON · GPX)
  const ex = await page.evaluate((id) => {
    window.__dl = [];
    fplLibExport(id, 'json'); fplLibExport(id, 'gpx'); fplLibExport(null, 'json');
    return window.__dl.map(d => ({ name: d.name, text: d.text }));
  }, id);
  t.ok(/^fpl_제주_정기\.json$/.test(ex[0].name) && /\.gpx$/.test(ex[1].name) && /^fpl_library_/.test(ex[2].name), `파일 이름 (${ex.map(e => e.name).join(', ')})`);
  const back = await page.evaluate(([j, g]) => ({ j: fplParseImport(j), g: fplParseImport(g, 'x.gpx') }), [ex[0].text, ex[1].text]);
  t.ok(back.j.length === 1 && back.j[0].name === '제주 정기' && back.j[0].wps[1].inCrs === 999, 'JSON 은 세부까지 그대로 돌아온다');
  t.ok(back.g.length === 1 && back.g[0].wps.map(w => w.ident).join() === 'RKSS,SEL,RKPC' && back.g[0].name === '제주 정기', 'GPX(경로)는 이름·지점이 돌아온다');
  const wpt = await page.evaluate(() => fplParseImport(`<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1">
      <wpt lat="37.1" lon="127.1"><name>AAA</name></wpt><wpt lat="37.2" lon="127.2"></wpt></gpx>`, 'my points.gpx'));
  t.ok(wpt.length === 1 && wpt[0].name === 'my points' && wpt[0].wps[1].ident === 'WP2', 'GPX 지점(wpt)만 있어도 계획으로 읽는다');
  t.eq(await page.evaluate(() => fplParseImport('{"plans":[{"name":"x","wps":[{"ident":"A","lat":999,"lon":1}]}]}').length), 0, '좌표가 엉터리면 받지 않는다');

  // 이름 바꾸기 · 지우기
  await page.evaluate((id) => { fplLibRename(id); }, id);
  await dlgOk(page, '제주 2');
  t.eq(await page.evaluate(() => fplLib()[0].name), '제주 2', '이름을 바꾼다');
  await page.evaluate((id) => { fplLibDelete(id); }, id);
  await page.waitForTimeout(150);
  t.eq(await page.evaluate(() => fplLib().length), 0, '지운다(확인 창 없이)');
  await page.click('.ui-toast .ui-toast-act');
  await page.waitForTimeout(150);
  t.eq(await page.evaluate(() => fplLib().length), 1, '되돌리기를 누르면 돌아온다');
  await page.evaluate((id) => { fplLibDelete(id); }, id);
  await page.evaluate(() => { clearFP(); });

  // ── ② REC 를 끝내면 비행 기록에 저장 ─────────────────────────────
  const stop = await page.evaluate(async () => {
    const all0 = (await flogAll()).length;
    setSolo('map');
    const fix = (lat, lon) => { gpsMode = true; S.lat = lat; S.lon = lon; S.alt = 1500; _gpsPrev = { lat, lon, ms: Date.now(), alt: S.alt }; };
    fix(37.50, 126.80);
    toggleTrackRec();
    for (let i = 1; i <= 4; i++) { fix(37.50 + i * 0.01, 126.80); _trkPts[_trkPts.length - 1].t -= (5 - i) * 2000; _trkCapture(); }
    toggleTrackRec();
    await new Promise(r => setTimeout(r, 400));
    const dlg = document.querySelector('.ui-dlg-back')?.innerText || '';
    // 지우지 말고 '닫기' 를 누른다 — 창을 떼어 내면 다음 창들이 줄에서 영영 기다린다
    document.querySelector('.ui-dlg-back button:not(.ui-dlg-ok)').click();
    gpsMode = false;
    return { all0, all1: (await flogAll()).length, dlg };
  });
  t.eq(stop.all1, stop.all0 + 1, 'REC 를 끝내면 비행 기록에 저장된다');
  t.ok(/비행 기록에 저장했습니다/.test(stop.dlg) && /GPX 로도 내보내기/.test(stop.dlg), `저장했다고 알리고 GPX 는 고를 수 있게 한다`);

  // ── ③ 다시 보기 ─────────────────────────────────────────────────
  // 정북으로 120kt · 1,000ft, 2초 간격 61점(2분) → 10분 끊김 → 30점 더
  const fid = await page.evaluate(async () => {
    const t0 = Date.UTC(2026, 10, 30, 1, 0, 0), pts = [];
    const dLat = 120 / 1800 / 60;   // 2초에 움직이는 위도
    for (let i = 0; i <= 60; i++) pts.push({ lat: 37.0 + i * dLat, lon: 127.0, altM: 1000 * 0.3048, t: t0 + i * 2000 });
    const tB = t0 + 120000 + 10 * 60000;
    for (let i = 0; i < 30; i++) pts.push({ lat: 37.3 + i * dLat, lon: 127.2, altM: 2000 * 0.3048, t: tB + i * 2000 });
    const f = flogMake(pts, '시험 비행');
    await flogPut(f);
    return f.id;
  });
  const mk = await page.evaluate(async (fid) => { const f = await flogGet(fid); return { n: f.n, dist: f.distNM, max: f.maxAltFt, name: f.name }; }, fid);
  t.ok(mk.n === 91 && Math.abs(mk.dist - (4 + 29 / 15)) < 0.02 && mk.max === 2000,
    `기록 요약: 점·거리(끊긴 구간 제외)·최고 고도 (${mk.n}점 · ${mk.dist}NM · ${mk.max}ft)`);

  // 목록 화면(CDU → Track & Point → ✈ 비행 기록)
  await page.evaluate(() => { setSolo('cdu'); });
  await page.evaluate(() => { switchMode('FLIGHTLOG'); });
  await page.waitForFunction(() => /시험 비행/.test(document.getElementById('flog-list')?.innerText || ''), null, { timeout: 4000 });
  const list = await page.evaluate(() => document.getElementById('flog-list').innerText);
  t.ok(/시험 비행/.test(list) && /다시 보기/.test(list) && /2000 ft[\s\S]*최고 고도/.test(list), "비행 기록 목록에 요약(핵심 숫자는 크게)과 ▶ 가 보인다");

  await page.click(`#flog-list [data-act="replayOpen"][data-arg="[${fid}]"]`);
  await page.waitForTimeout(500);
  const open = await page.evaluate(() => ({
    bar: document.getElementById('replay-bar')?.classList.contains('on'),
    solo: _soloCurrent, mark: !!RP.mark, segs: RP.line ? RP.line.getLayers().length : 0,
    read: document.getElementById('rp-read').innerText }));
  t.ok(open.bar && open.solo === 'map' && open.mark, '▶ 를 누르면 지도에 재생 막대가 뜬다');
  t.eq(open.segs, 2, '끊긴 곳은 선을 잇지 않는다(두 구간)');
  t.ok(/10:00:00|\d\d:00:00/.test(open.read), `처음 시각에서 시작한다 (${open.read})`);

  // 1분 지점 — 고도·속도·항적
  const mid = await page.evaluate(() => {
    RP.t = RP.pts[0].t + 61000; _replayRender();
    return { read: document.getElementById('rp-read').innerText.replace(/\s+/g, ' '), st: replayStateAt(RP.pts, RP.t) };
  });
  t.ok(Math.abs(mid.st.gs - 120) < 1 && Math.abs(mid.st.altFt - 1000) < 1, `그 순간의 지상속도·고도 (${mid.st.gs.toFixed(1)}kt · ${mid.st.altFt.toFixed(0)}ft)`);
  t.ok(/\+00:01:01/.test(mid.read) && /1000 ft/.test(mid.read) && /GS 120 kt/.test(mid.read) && /TRK 009°M/.test(mid.read),
    `읽기판: 경과·고도·GS·TRK (${mid.read})`);
  t.ok(Math.abs(mid.st.lat - (37 + 30.5 * 120 / 1800 / 60)) < 1e-6, '점 사이는 시간 비율로 잇는다');

  // 재생 ×60 → 1초면 1분쯤 간다. 끊긴 구간은 건너뛴다.
  const play = await page.evaluate(async () => {
    RP.t = RP.pts[0].t; RP.speed = 60; replayPlay();
    await new Promise(r => setTimeout(r, 1000));
    const adv = (RP.t - RP.pts[0].t) / 1000;
    RP.t = RP.pts[60].t - 1000;              // 끊김 바로 앞
    await new Promise(r => setTimeout(r, 400));
    const jumped = RP.t >= RP.pts[61].t;
    RP.speed = 120;
    await new Promise(r => setTimeout(r, 1200));
    const ended = !RP.playing && RP.t === RP.pts[RP.pts.length - 1].t;
    return { adv, jumped, ended, btn: document.getElementById('rp-play').textContent };
  });
  t.ok(play.adv > 40 && play.adv < 80, `×60 이면 1초에 1분쯤 간다 (${play.adv.toFixed(0)}초)`);
  t.ok(play.jumped, '끊긴 10분은 건너뛴다');
  t.ok(play.ended && play.btn === '▶', '끝에 닿으면 멈춘다');

  // 막대 — 배속 · 끌기 · 닫기
  await page.click('#rp-speed');
  t.eq(await page.evaluate(() => RP.speed + '|' + document.getElementById('rp-speed').textContent), '1|×1', '배속 단추로 바꾼다(×120 → ×1)');
  await page.evaluate(() => { const sl = document.getElementById('rp-slider'); sl.value = 500; sl.dispatchEvent(new Event('input')); });
  const half = await page.evaluate(() => (RP.t - RP.pts[0].t) / (RP.pts[RP.pts.length - 1].t - RP.pts[0].t));
  t.ok(Math.abs(half - 0.5) < 0.01, '막대를 끌면 그 시각으로 간다');
  await page.click('#replay-bar [data-act="replayClose"]');
  const closed = await page.evaluate(() => ({ bar: document.getElementById('replay-bar').classList.contains('on'), mark: !!RP.mark, line: !!RP.line }));
  t.ok(!closed.bar && !closed.mark && !closed.line, '닫으면 막대·항적·기호를 걷는다');

  // GPX 가져오기(시각 포함)와 내보내기
  const gpx = await page.evaluate(async (fid) => {
    window.__dl = [];
    await flogExport(fid);
    const txt = window.__dl[0].text;
    const pts = flogParseGpx(txt);
    return { name: window.__dl[0].name, n: pts.length, trkseg: (txt.match(/<trkseg>/g) || []).length };
  }, fid);
  t.ok(gpx.n === 91 && gpx.trkseg === 2 && /^track_\d{8}_\d{4}\.gpx$/.test(gpx.name), `GPX 로 내보내고 다시 읽을 수 있다 (${gpx.n}점, ${gpx.trkseg}구간)`);
  t.eq(await page.evaluate(() => flogParseGpx('<gpx><trk><trkseg><trkpt lat="37" lon="127"></trkpt></trkseg></trk></gpx>').length), 0,
    '시각이 없는 항적은 다시 볼 수 없으니 받지 않는다');

  // 한 파일에 여러 날 — 날짜(이 기기 시각)마다 기록 하나 · 자정을 넘긴 비행은 시작한 날로 · 같은 날 두 비행은 한 기록
  const md = await page.evaluate(async () => {
    const T = (d, h, m) => new Date(2026, 10, d, h, m).getTime();
    const seg = (t0, n) => Array.from({ length: n }, (_, i) => `<trkpt lat="${(37 + i * 0.001).toFixed(4)}" lon="127.0"><ele>300</ele><time>${new Date(t0 + i * 60000).toISOString()}</time></trkpt>`).join('');
    // 11/3 오전 · 오후 두 비행 · 11/4 23:40 에 떠 자정을 넘김 · 11/6 하나 — 파일 안 순서는 섞어 둔다
    const gpx = `<gpx><trk><name>B</name><trkseg>${seg(T(6, 9, 0), 10)}</trkseg></trk><trk><name>A</name><trkseg>${seg(T(3, 9, 0), 10)}${seg(T(3, 14, 0), 10)}</trkseg><trkseg>${seg(T(4, 23, 40), 40)}</trkseg></trk></gpx>`;
    const days = flogSplitByDate(flogParseGpx(gpx)).map(d => `${d.day}:${d.pts.length}`);
    const keepPick = pickFile, before = (await flogAll()).length;
    pickFile = cb => cb(new File([gpx], 'logger_nov.gpx'));
    flogImport();
    for (let i = 0; i < 50 && (await flogAll()).length < before + 3; i++) await new Promise(r => setTimeout(r, 100));
    await new Promise(r => setTimeout(r, 300));
    const all = await flogAll(), mine = all.filter(f => /^logger_nov · /.test(f.name)).map(f => `${f.name}|${f.n}`).sort();
    const heads = [...document.querySelectorAll('#flog-list .flog-day')].map(e => e.dataset.day);
    const head3 = (document.querySelector('#flog-list .flog-day[data-day="2026-11-03"]') || {}).textContent || '';
    const toast = [...document.querySelectorAll('.ui-toast')].map(e => e.textContent).join(' | ');
    // 포인트 · 트랙 폴더로 가져와도 날짜마다 트랙 하나
    const f0 = tpTrkFolders(); if (!f0.length) { f0.push({ name: '시험', trks: [] }); _tpSave('tpTrkFolders', f0); }
    tpTrkFolderIdx = 0;
    const n0 = tpTrkFolders()[0].trks.length, keepP = uiPrompt, keepA = uiAlert;
    let ask = '', said = '';
    uiPrompt = async m => { ask = m; return 'NOV'; }; uiAlert = async m => { said = m; };
    tpImportTrack(); await new Promise(r => setTimeout(r, 300));
    const trks = tpTrkFolders()[0].trks.slice(n0).map(t => `${t.name}|${t.pts.length}`);
    // 하루뿐인 파일은 종전처럼 한 기록 · 파일 이름 그대로
    pickFile = cb => cb(new File([`<gpx><trk><trkseg>${seg(T(9, 10, 0), 5)}</trkseg></trk></gpx>`], 'oneday.gpx'));
    flogImport(); await new Promise(r => setTimeout(r, 400));
    const one = (await flogAll()).filter(f => /^oneday/.test(f.name)).map(f => f.name);
    pickFile = keepPick; uiPrompt = keepP; uiAlert = keepA;
    // 치우기
    for (const f of await flogAll()) if (/^(logger_nov|oneday)/.test(f.name)) await flogDelete(f.id);
    const ff = tpTrkFolders(); ff[0].trks.splice(n0); _tpSave('tpTrkFolders', ff);
    return { days, mine, heads, head3, toast, trks, ask, said, one };
  });
  t.ok(md.days.join(',') === '2026-11-03:20,2026-11-04:40,2026-11-06:10', `여러 날 항적을 날짜별로 — 자정을 넘긴 비행은 시작한 날로 (${md.days})`);
  t.ok(md.mine.join(',') === 'logger_nov · 2026-11-03|20,logger_nov · 2026-11-04|40,logger_nov · 2026-11-06|10' && /3일치를 날짜별로/.test(md.toast),
    `한 파일의 여러 날 비행 → 날짜마다 기록 하나(이름에 날짜) (${md.mine})`);
  t.ok(md.heads.includes('2026-11-03') && md.heads.includes('2026-11-06') && md.heads.indexOf('2026-11-06') < md.heads.indexOf('2026-11-03') && /2026-11-03 \(화\)/.test(md.head3) && /1회/.test(md.head3),
    `비행 기록 목록은 날짜마다 머리줄(새 날짜부터 · 요일 · 횟수) (${md.head3})`);
  t.ok(md.trks.join(',') === 'NOV · 2026-11-03|20,NOV · 2026-11-04|40,NOV · 2026-11-06|10' && /3일치/.test(md.ask) && /날짜별로/.test(md.said),
    `포인트 · 트랙 폴더로 가져와도 날짜마다 트랙 하나 (${md.trks})`);
  t.ok(md.one.length === 1 && md.one[0] === 'oneday', `하루뿐인 파일은 종전처럼 기록 하나 · 파일 이름 그대로 (${md.one})`);

  // 큰 파일 — 나눠 읽기(조각 경계에 걸린 점 · 한글 · 이름공간 · 닫는 태그 없는 점)가 글로 다 읽은 것과 같다
  const sr = await page.evaluate(async () => {
    const gpx = '<?xml version="1.0"?><gpx xmlns:g="x"><trk><name>한글 항적 이름 — 경계 시험</name><trkseg>' +
      '<trkpt lat="37.1" lon="127.1"><ele>10.5</ele><time>2026-11-03T01:00:00Z</time><name>가나다</name></trkpt>' +
      '<g:trkpt lat=\'37.2\' lon=\'127.2\'><g:ele>20</g:ele><g:time>2026-11-03T01:00:10Z</g:time></g:trkpt>' +
      '<trkpt lon="127.3" lat="37.3"/>' +
      '<trkpt lat="37.4" lon="127.4"><extensions><speed>5</speed></extensions><time>2026-11-03T01:00:30Z</time></trkpt>' +
      '<trkpt lat="bad" lon="127.5"><time>2026-11-03T01:00:40Z</time></trkpt>' +
      '</trkseg></trk></gpx>';
    const keep = GPX_STREAM_CHUNK, res = [];
    for (const ch of [7, 13, 50, 4 * 1024 * 1024]) { GPX_STREAM_CHUNK = ch; res.push(JSON.stringify(await gpxStreamTrkpts(new File([gpx], 'x.gpx')))); }
    GPX_STREAM_CHUNK = keep;
    const dom = gpxRead(gpx).trks[0].pts.map(p => Object.assign({ lat: p.lat, lon: p.lon }, p.altM != null ? { altM: p.altM } : {}, p.t != null ? { t: p.t } : {}));
    return { same: res.every(r => r === res[0]), n: JSON.parse(res[0]).length, eqDom: res[0] === JSON.stringify(dom), first: res[0].slice(0, 120) };
  });
  t.ok(sr.same && sr.n === 4 && sr.eqDom, `큰 파일은 조각으로 나눠 읽는다 — 조각 크기(7B · 13B · 50B · 4MB)와 상관없이 같은 점 · 글로 다 읽은 것과 같다 (${sr.n}점 ${sr.first})`);
  // 큰 파일 흐름 — 조각을 64KB 로 줄여 2MB 남짓한 파일을 수십 조각으로 읽는다(진짜 100MB 는 시험 기계를 오래 붙잡아 다른 묶음의 시간 재기를 흔든다)
  //   비행 기록은 다 읽고 · 트랙 폴더는 '큰 파일' 문턱을 낮춰 솎는 쪽을 본다(기기 저장소 크기)
  const big = await page.evaluate(async () => {
    const t0 = Date.UTC(2026, 10, 10, 0, 0, 0), N = 20000, parts = ['<gpx><trk><trkseg>'];
    const pad = '<extensions><hr>0</hr><cad>0</cad></extensions>';
    for (let i = 0; i < N; i++) parts.push(`<trkpt lat="${(36 + i * 0.00001).toFixed(5)}" lon="${(127 + i * 0.00001).toFixed(5)}"><ele>${100 + (i % 50)}</ele><time>${new Date(t0 + i * 1000).toISOString()}</time>${pad}</trkpt>\n`);
    parts.push('</trkseg></trk></gpx>');
    const file = new File(parts, 'big_logger.gpx');
    const keepPick = pickFile, keepP = uiPrompt, keepA = uiAlert, keepCh = GPX_STREAM_CHUNK, keepB = TP_BIG_FILE_B;
    GPX_STREAM_CHUNK = 64 * 1024; TP_BIG_FILE_B = 1024 * 1024;
    let alerted = '';
    uiAlert = async m => { alerted = String(m); };
    const w0 = performance.now();
    pickFile = cb => cb(file);
    flogImport();
    let rec = null;
    for (let i = 0; i < 300 && !rec; i++) { await new Promise(r => setTimeout(r, 100)); rec = (await flogAll()).find(f => /^big_logger/.test(f.name)); }
    const ms = Math.round(performance.now() - w0);
    const out = { mb: +(file.size / 1048576).toFixed(1), chunks: Math.ceil(file.size / GPX_STREAM_CHUNK), n: rec ? rec.n : 0, recs: (await flogAll()).filter(f => /^big_logger/.test(f.name)).length, ms };
    // 트랙 폴더 — 솎아서(5000점)
    const n0 = tpTrkFolders()[0].trks.length;
    uiPrompt = async () => 'BIG';
    tpImportTrack();
    for (let i = 0; i < 300 && tpTrkFolders()[0].trks.length === n0; i++) await new Promise(r => setTimeout(r, 100));
    const tr = tpTrkFolders()[0].trks.slice(n0);
    out.trk = tr.map(t => `${t.name}|${t.pts.length}`).join(','); out.spd = tr[0] && tr[0].pts[1] && tr[0].pts[1].spdKt;
    out.last = tr[0] && tr[0].pts[tr[0].pts.length - 1].lat;
    // 300MB 넘으면 알리고 읽지 않는다
    pickFile = cb => cb({ name: 'huge.gpx', size: 301 * 1048576, slice: () => { throw new Error('읽으면 안 됨'); } });
    flogImport(); await new Promise(r => setTimeout(r, 200));
    out.huge = alerted;
    pickFile = keepPick; uiPrompt = keepP; uiAlert = keepA; GPX_STREAM_CHUNK = keepCh; TP_BIG_FILE_B = keepB;
    for (const f of await flogAll()) if (/^big_logger/.test(f.name)) await flogDelete(f.id);
    const ff = tpTrkFolders(); ff[0].trks.splice(n0); _tpSave('tpTrkFolders', ff);
    return out;
  });
  t.ok(big.chunks >= 30 && big.n === 20000 && big.recs === 1, `큰 파일도 비행 기록으로 — ${big.mb}MB 를 ${big.chunks}조각으로 · ${big.n.toLocaleString()}점 다 · ${big.ms}ms`);
  t.ok(big.trk === 'BIG|5000' && big.spd > 0 && Math.abs(big.last - 36.19999) < 1e-6, `큰 파일을 트랙 폴더로 — 5000점으로 솎되 끝점은 남기고 속도는 다시 잰다 (${big.trk} · ${big.spd}kt)`);
  t.ok(/300MB 까지/.test(big.huge), `300MB 넘으면 읽지 않고 알린다 (${big.huge})`);

  // 지우기
  await page.evaluate((fid) => { flogDeleteAsk(fid); }, fid);
  await page.waitForTimeout(300);
  t.eq(await page.evaluate(async (fid) => !!(await flogGet(fid)), fid), false, '기록을 지운다');
  await page.locator('.ui-toast .ui-toast-act').last().click();
  await page.waitForTimeout(300);
  t.eq(await page.evaluate(async (fid) => !!(await flogGet(fid)), fid), true, '되돌리기를 누르면 기록이 돌아온다');
}
