// 추가 기능 — 기상(레이더 · 낙뢰 · SIGMET · 활주로별 바람 · 밀도고도) · 교통(ADS-B) · 드론·초경량 ·
// 경로 비상 착륙 후보 · 새 버전 알림 · 주기 점검 · 위치 보고 · 야간·최근 경험 · 받아 둔 지도 · 차트 ★ · 3D 미리 날기
export const name = '추가 기능(기상·교통·비상·오프라인)';

const wait = ms => new Promise(r => setTimeout(r, ms));

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  // 바깥 자료는 가짜로 — 뒤에 건 것이 먼저 돈다
  const now = Date.now();
  await page.route('https://raw.githubusercontent.com/*/*/wx-data/sigmet.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({
    generated: new Date(now).toISOString(), list: [
      { id: 'A3', fir: 'RKRR', haz: 'TURB', qual: 'SEV', from: now - 3600e3, to: now + 3600e3, base: 15000, top: 30000, raw: 'RKRR SIGMET A3 VALID', poly: [[37.2, 126.6], [37.7, 126.6], [37.7, 127.6], [37.2, 127.6]] },
      { id: 'E9', fir: 'EDGG', haz: 'ICE', to: now + 3600e3, poly: [[50, 8], [51, 9], [50, 10]] },
      { id: 'OLD', fir: 'RKRR', haz: 'TS', to: now - 60e3, poly: [[34, 126], [35, 127], [34, 128]] }] }) }));
  await page.route('https://raw.githubusercontent.com/*/*/wx-data/lightning.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({
    generated: new Date(now).toISOString(), strikes: [[37.52, 126.86, now - 5 * 60e3, -20.1], [36.0, 128.5, now - 20 * 60e3, 10], [37.0, 127.0, now - 3 * 3600e3, 5]] }) }));
  await page.route('https://api.rainviewer.com/public/weather-maps.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({
    host: 'https://tilecache.rainviewer.com', radar: { past: [{ time: Math.floor(now / 1000) - 600, path: '/v2/radar/a' }, { time: Math.floor(now / 1000) - 300, path: '/v2/radar/b' }], nowcast: [] } }) }));
  await page.route('https://api.adsb.lol/**', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ac: [
    { hex: 'abc123', flight: 'KAL123 ', lat: 37.51, lon: 126.86, alt_baro: 2600, gs: 120, track: 90, baro_rate: 0, seen_pos: 2 },
    { hex: '71c999', flight: 'HL9999', lat: 37.7, lon: 127.2, alt_baro: 9000, gs: 200, track: 180, seen_pos: 1 },
    { hex: 'deadbe', flight: 'OLD', lat: 37.5, lon: 126.9, alt_baro: 2500, seen_pos: 120 },
    { hex: 'ff0000', flight: 'MINE', lat: 37.5, lon: 126.85, alt_baro: 2500, seen_pos: 1 } ] }) }));
  await page.route('https://overpass-api.de/api/interpreter', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ elements: [
    { type: 'way', id: 1, center: { lat: 37.30, lon: 127.10 }, tags: { leisure: 'golf_course', name: '시험 골프장' } },
    { type: 'way', id: 2, center: { lat: 37.40, lon: 127.00 }, tags: { leisure: 'pitch', sport: 'soccer', name: '시험 운동장' } } ] }) }));

  await page.evaluate(() => {
    window.__toasts = []; const o = uiToast;
    uiToast = (m, ...a) => { window.__toasts.push(String(m)); return o(m, ...a); };
    voiceSay = () => {};
    const R = AIRPORTS_KR.find(a => a.icao === 'RKSS'), T = AIRPORTS_KR.find(a => a.icao === 'RKTU');
    S.wps = [{ ident: 'RKSS', lat: R.lat, lon: R.lon }, { ident: 'RKTU', lat: T.lat, lon: T.lon }];
    S.awp = 1; S.lat = 37.5; S.lon = 126.85; S.hdg = 120; S.spd = 95; S.alt = 2500; updateWpMarkers(); updateNav();
  });

  // ── 6 · 7. 활주로별 정풍·측풍 · 밀도고도 ─────────────────────────────
  const w = await page.evaluate(() => {
    const raw = 'RKSS 020600Z 32015G25KT 9999 FEW030 33/18 Q1005';
    _fpWx.RKSS = Object.assign({ raw, t: Date.now() }, metarParse(raw));
    const L = rwyWindAll('RKSS', _fpWx.RKSS.wind);
    const tq = metarTempQnh('RKXX 020600Z 00000KT 9999 M05/M10 A2992'), tq2 = metarTempQnh('X 12/ Q0998');
    const d = densityAlt(59, 33, 1005), da = aptDensityAlt('RKSS');
    navGo('plan'); fpGo('LIST'); _fpWxPaint();
    const row = document.querySelector('#fp-wx .rwx'), dar = document.querySelector('#fp-wx .da');
    const v0 = daWarnFt; daWarnCycle(); const v1 = daWarnFt; while (daWarnFt !== v0) daWarnCycle();
    return { first: L[0].rwy, heads: L.map(x => x.head), tail: L.some(x => x.head < 0), n: L.length, tq, tq2, d, lv: da && da.lv,
             row: row && (row.querySelector('.rwx-w') || {}).textContent, chips: row ? row.querySelectorAll('.rwx-c').length : -1, dar: dar && dar.textContent, v0, v1,
             txt: [rwyWindText({ dir: 320, kt: 15, gust: 25 }), rwyWindText({ dir: null, kt: 3 }), rwyWindText({ dir: 0, kt: 0 }), rwyWindText({ dir: 50, kt: 7 })],
             mag: Math.round(toMag(320)), mag50: Math.round(toMag(50)),
             vrb: rwyWindAll('RKSS', { dir: null, kt: 8, gust: null })[0] };
  });
  t.ok(/^32/.test(w.first) && w.n === 4 && w.tail, `활주로 끝 4곳을 정풍 순으로 — 맨 앞 ${w.first} (${w.heads.join(',')}) · 배풍 끝도 보인다`);
  t.ok(w.heads.every((h, i) => i === 0 || h <= w.heads[i - 1]), '정풍이 큰 끝부터 줄 선다');
  t.ok(w.chips === 0 && w.row === `${String(w.mag).padStart(3, '0')}° 15G25kt`, `PLAN 기상 줄의 RWY 는 바람만 '000° 00kt' (${w.row})`);
  t.eq(w.txt.join(' | '), `${String(w.mag).padStart(3, '0')}° 15G25kt | VRB 03kt | 000° 00kt | ${String(w.mag50).padStart(3, '0')}° 07kt`, '돌풍 · 변동 · 무풍 · 한 자리 풍속도 같은 꼴(자방위)');
  t.ok(w.tq.t === -5 && w.tq.dp === -10 && Math.abs(w.tq.qnh - 1013.2) < 0.2 && w.tq2.t === 12 && w.tq2.qnh === 998, 'METAR 기온(M) · QNH(Q · A) 읽기');
  t.ok(Math.abs(w.d.da - 2540) <= 20 && w.d.pa === 307, `밀도고도 33°C · Q1005 · 59ft → ${w.d.da}ft (기압고도 ${w.d.pa})`);
  t.ok(w.lv === 'warn' && /호버/.test(w.dar || ''), '밀도고도가 기준을 넘으면 PLAN 에 "호버 · 상승 성능 확인"');
  t.ok(w.v1 !== w.v0, '설정에서 밀도고도 주의 기준을 바꾼다');
  t.ok(w.vrb.vrb && w.vrb.cross === 8, '바람 방향이 변동(VRB)이면 측풍 최대값만');

  // ── 5. SIGMET ────────────────────────────────────────────────────
  const sg = await page.evaluate(async () => {
    const s = await sigmetFetch(true);
    sigmetToggle(true); await new Promise(r => setTimeout(r, 50));
    const onRoute = sigmetOnRoute().map(x => x.id);
    const awc = sigmetParse([{ seriesId: 'Z1', firId: 'RKRR', hazard: 'ICE', validTimeTo: Math.floor(Date.now() / 1000) + 600, coords: [{ lat: 36, lon: 127 }, { lat: 37, lon: 128 }, { lat: 36, lon: 129 }] }]);
    navGo('cdu'); switchMode('BRIEF'); await new Promise(r => setTimeout(r, 50));
    const br = document.getElementById('br-wx2'), cell = document.querySelector('.br-cell.lv-bad');
    const txt = briefText(briefData());
    sigmetToggle(false);
    return { n: s.list.length, ids: s.list.map(x => x.id), onRoute, layer: !!_sigLayer, awc: awc.length && awc[0].haz, br: br && br.textContent, bad: cell && cell.textContent, txt: /SIGMET 1건/.test(txt), off: !_sigLayer };
  });
  t.ok(sg.n === 1 && sg.ids[0] === 'A3', `인천 FIR 둘레 · 아직 유효한 SIGMET 만 (${sg.ids})`);
  t.ok(sg.onRoute.length === 1 && sg.awc === 'ICE', '경로에 걸친 SIGMET 을 찾고, aviationweather 원본 모양도 읽는다');
  t.ok(/SIGMET A3/.test(sg.br || '') && /SIGMET/.test(sg.bad || '') && sg.txt, '브리핑 — 바람·밀도고도·SIGMET 칸 · 한눈 요약 빨강 · 글에도');
  t.ok(sg.off, 'SIGMET 층을 끄면 지도에서 지운다');

  // ── 4. 레이더 · 낙뢰 ──────────────────────────────────────────────
  const rd = await page.evaluate(async () => {
    navGo('map');
    radarToggle(true); await new Promise(r => setTimeout(r, 300));
    const tag = document.getElementById('wxr-tag');
    const url = _radLayer && _radLayer._url;
    const r1 = { on: !!_radLayer, url, frames: _rad.frames.length, tag: tag && tag.textContent, play: !!(tag && tag.querySelector('[data-act="radarPlay"]')) };
    lightningToggle(true); await new Promise(r => setTimeout(r, 300));
    gpsMode = true; _lgtWarned = 0; window.__toasts.length = 0;
    lightningTick(); await new Promise(r => setTimeout(r, 300));
    const near = lightningNear(S.lat, S.lon).length, route = lightningOnRoute().length;
    gpsMode = false;
    const r2 = { n: _lgt.list.length, layer: !!_lgtLayer, near, route, toast: window.__toasts.some(m => /낙뢰/.test(m)), tag: document.getElementById('wxr-tag').textContent };
    radarToggle(false); lightningToggle(false);
    return { r1, r2, gone: !_radLayer && !_lgtLayer && !document.getElementById('wxr-tag') };
  });
  t.ok(rd.r1.on && /\/v2\/radar\/b\/256\/\{z\}/.test(rd.r1.url || '') && rd.r1.frames === 2, `레이더 — 가장 새 장면을 깐다 (${rd.r1.url})`);
  t.ok(/레이더 \d\d:\d\d/.test(rd.r1.tag || '') && rd.r1.play && /RainViewer/.test(rd.r1.tag), '레이더 시각 · 움직여 보기 · 출처');
  t.ok(rd.r2.n === 2 && rd.r2.layer && /낙뢰 2건/.test(rd.r2.tag), '낙뢰 — 최근 1시간 것만 지도에');
  t.ok(rd.r2.near === 1 && rd.r2.toast, '날 때 10NM 안에 낙뢰가 있으면 알린다');
  t.ok(rd.r2.route >= 1, '경로 둘레 낙뢰를 브리핑에 쓴다');
  t.ok(rd.gone, '레이더 · 낙뢰를 끄면 층과 표가 사라진다');

  // ── 8. 주변 항공기 ADS-B ─────────────────────────────────────────
  const ad = await page.evaluate(async () => {
    // 6 에서 둔 RKSS METAR(Q1005 · '020600Z')는 매달 2일 그 시각 뒤에는 '지금 것'으로 읽혀 QNH 보정이 붙는다 —
    // 여기서는 거리 · 고도 차 규칙만 보므로 비운다(QNH 보정은 fix2nav 묶음에서 따로 본다)
    delete _fpWx.RKSS; _tfcQnhC = null;
    localStorage.setItem('adsbOwnHex', 'ff0000'); adsbOwnHex = 'ff0000';
    adsbToggle(true); await new Promise(r => setTimeout(r, 400));
    const list = _adsb.list.map(a => a.hex);
    const rel = trafficRel(_adsb.list.find(a => a.hex === 'abc123'), S.lat, S.lon, S.alt);
    gpsMode = true; window.__toasts.length = 0; _tfcWarned.clear();
    trafficTick(); await new Promise(r => setTimeout(r, 400));
    const toast = window.__toasts.find(m => /TRAFFIC/.test(m));
    gpsMode = false;
    const tag = document.getElementById('tfc-tag');
    const r = { list, lv: rel.lv, dAlt: rel.dAlt, toast, marks: _adsbLayer ? _adsbLayer.getLayers().length : 0, tag: tag && tag.textContent, warn: tag && tag.className };
    adsbToggle(false);
    r.off = !_adsbLayer && !document.getElementById('tfc-tag');
    return r;
  });
  t.ok(ad.list.length === 2 && !ad.list.includes('deadbe') && !ad.list.includes('ff0000'), `오래된 위치와 내 기체 코드는 뺀다 (${ad.list})`);
  t.ok(ad.lv === 'warn' && ad.dAlt === 100, '2NM · ±1,000ft 안은 경고');
  t.ok(/TRAFFIC \d+시 방향/.test(ad.toast || ''), `날 때 가까운 항공기를 시계 방향으로 알린다 (${ad.toast})`);
  t.ok(ad.marks === 2 && /주변 2대/.test(ad.tag || '') && ad.warn === 'warn', '지도에 항공기 기호 · 주변 대수 표(경고 색)');
  t.ok(ad.off, 'ADS-B 를 끄면 기호와 표가 사라진다');
  // 지난번에 답한 수신망부터 · GPS 항법을 쓰지 않을 때는 30초마다
  const ad2 = await page.evaluate(async () => {
    const keepF = window.fetch, keepOn = adsbOn, keepG = _adsbGood, hits = [];
    window.fetch = async u => { u = String(u); hits.push(u); if (u.includes('adsb.lol')) throw new TypeError('busy'); return { ok: true, json: async () => ({ ac: [] }) }; };
    try {
      adsbOn = true; gpsMode = false; S.running = false; _adsbGood = 0;
      _adsb = { list: [], t: 0, err: '', src: '' };
      trafficTick(); await new Promise(r => setTimeout(r, 50));
      const first = hits.length;
      trafficTick(); await new Promise(r => setTimeout(r, 50));
      const idle = hits.length - first;
      gpsMode = true; hits.length = 0;
      trafficTick(); await new Promise(r => setTimeout(r, 50));
      const fly = hits.slice();
      gpsMode = false;
      return { first, idle, fly: fly.length, via: fly[0] || '', src: _adsb.src };
    } finally { window.fetch = keepF; adsbOn = keepOn; _adsbGood = keepG; gpsMode = false; _adsbDraw(); }
  });
  t.ok(ad2.first === 2 && ad2.fly === 1 && /airplanes\.live/.test(ad2.via) && ad2.src === 'airplanes.live', `ADS-B 는 지난번에 답한 수신망부터 묻는다 (처음 ${ad2.first}번 → ${ad2.fly}번)`);
  t.eq(ad2.idle, 0, 'GPS 항법을 쓰지 않을 때는 30초 안에 다시 받지 않는다(날 때는 10초마다)');

  // ── 9. 드론 · 초경량 비행구역 ─────────────────────────────────────
  const dr = await page.evaluate(async () => {
    // 실제 자료(UA_AREAS — AIP 자료 파일)와 상관없이 시험 구역 하나로
    const _ua0 = uaAreas; uaAreas = () => [{ id: 'UA-T1', name: '시험 비행구역', alt: '500ft AGL', poly: [[37.45, 126.80], [37.55, 126.80], [37.55, 126.90], [37.45, 126.90]] }];
    droneToggle(true);
    const hits = uaRouteHits().map(a => a.id);
    gpsMode = true; window.__toasts.length = 0; _uaWarned.clear(); droneTick(); gpsMode = false;
    const r = { layer: !!_droneLayer, hits, toast: window.__toasts.find(m => /초경량/.test(m)) };
    uaAreas = _ua0; _droneDraw();
    return r;
  }).catch(e => ({ err: e.message }));
  t.ok(dr.layer && dr.hits && dr.hits[0] === 'UA-T1', '초경량 비행구역을 지도에 그리고 경로가 지나는지 본다');
  t.ok(/들어옴 — 초경량비행장치 비행구역 UA-T1/.test(dr.toast || ''), '날 때 구역에 들어가면 알린다');

  // ── 10. 경로 비상 착륙 후보 ──────────────────────────────────────
  const el = await page.evaluate(async () => {
    const r = await elcPrefetch(true);
    const R = elcRoute();
    navGo('cdu'); switchMode('EMERG');
    const box = document.querySelector('.elc-box');
    S.lat = 37.35; S.lon = 127.05;
    const near = elcNearest(3).map(c => c.kind);
    switchMode('BRIEF');
    const sec = document.getElementById('br-elc');
    elcLayerToggle(true); const marks = _elcLayer ? _elcLayer.getLayers().length : 0; elcLayerToggle(false);
    S.lat = 37.5; S.lon = 126.85;
    return { r, n: R.cands.length, kinds: [...new Set(R.cands.map(c => c.kind))], gaps: R.gaps.length, box: !!box, near, sec: sec && sec.textContent, marks };
  });
  t.ok(el.r.done >= 1 && el.kinds.includes('golf') && el.kinds.includes('pitch') && el.kinds.includes('apt'), `경로 칸의 공터를 받아 후보에 넣는다 (${el.kinds})`);
  t.ok(el.box && el.near.includes('golf'), '비상 화면 — 가까운 착륙 후보 목록(D→)');
  t.ok(/비상 착륙 후보/.test(el.sec || ''), '브리핑 — 후보 수 · 후보 없는 구간');
  t.ok(el.marks >= 2, '지도 층 — 경로 후보 표시');

  // ── 3. 새 버전 알림(옛 '바뀐 내용' 창은 없앴다 — 바뀐 점은 띠 · 설정 줄로만, 35-manage · manage.mjs) ──
  const up = await page.evaluate(async () => {
    localStorage.setItem('chgSeen', JSON.stringify('옛것')); localStorage.setItem('fplSave', '{}');
    await new Promise(r => setTimeout(r, 2700));
    const sheet = !!document.querySelector('#ui-sheet[data-id="whatsnew"]');
    switchMode('SETTINGS'); const setTxt = document.getElementById('mainContentArea').textContent;
    switchMode('XTRA'); const xtTxt = document.getElementById('mainContentArea').textContent;
    switchMode('HOME');
    appUpdateReady();
    const bar = document.getElementById('upd-bar');
    const r = { gone: typeof whatsNewOpen === 'undefined', sheet: sheet || uiSheetIsOpen('changes'), inSet: /바뀐 내용/.test(setTxt), kbd: /키보드 단축키/.test(setTxt) || !!document.querySelector('[data-tog="kbd"]'), share: /위치 공유/.test(setTxt) && !/동반 비행/.test(setTxt), inXt: /바뀐 내용/.test(xtTxt), bar: bar && bar.textContent };
    appUpdateLater();
    r.barGone = !document.getElementById('upd-bar');
    return r;
  });
  t.ok(up.gone && !up.sheet && !up.inSet && !up.inXt, `옛 바뀐 내용 창 · 설정 · 도우미 줄이 없고, 켜자마자 바뀐 점 창이 뜨지 않는다 (${JSON.stringify(up)})`);
  t.ok(!up.kbd, '설정에 키보드 단축키 줄이 없다');
  t.ok(up.share, '설정의 위치 공유 이름은 "위치 공유"(CDU 홈 띠와 같은 이름)');
  t.ok(/새 버전/.test(up.bar || '') && up.barGone, '새 버전을 받으면 띠 — 다시 열기 · 나중에');

  // ── 13. 주기 점검 알림 ────────────────────────────────────────────
  const rm = await page.evaluate(async () => {
    localStorage.removeItem('rmList'); window.__toasts.length = 0;
    rmStart(Date.now() - 31 * 60000);
    rmTick(); const t1 = window.__toasts.filter(m => /연료 · 엔진/.test(m)).length;
    rmTick(); const t2 = window.__toasts.filter(m => /연료 · 엔진/.test(m)).length;
    rmSet('eng', 'min', 1); const m1 = rmList().find(x => x.id === 'eng').min;
    rmSet('tank', 'on');
    navGo('cdu'); switchMode('REMIND');
    const rows = document.querySelectorAll('.rm-row').length, next = document.querySelector('.rm-row[data-rm="tank"] small').textContent;
    rmStop(); localStorage.removeItem('rmList');
    return { t1, t2, m1, rows, next, stopped: !rmState() };
  });
  t.ok(rm.t1 === 1 && rm.t2 === 1, '간격이 지나면 한 번 알리고, 같은 차례에 두 번 울리지 않는다');
  t.ok(rm.m1 === 35 && rm.rows === 4 && /다음 \d\d:\d\d/.test(rm.next), `간격 조절 · 다음 알림 시각 (${rm.next})`);
  t.ok(rm.stopped, '멈추기');

  // ── 15. 위치 보고 ─────────────────────────────────────────────────
  const pr = await page.evaluate(() => {
    emergRefPick('RKSS');
    const txt = posReportOpen();
    const sh = document.querySelector('#ui-sheet[data-id="posrep"]');
    const r = { txt, copy: !!sh.querySelector('[data-act="posReportCopy"]'), sms: (sh.querySelector('#pr-sms') || {}).href || '' };
    uiSheetClose(); emergRefClear();
    return r;
  });
  t.ok(/\[위치 보고\]/.test(pr.txt) && /RKSS\(김포\) 기준 \d{3}° [\d.]+NM/.test(pr.txt) && /고도 2,500ft/.test(pr.txt) && /RKTU/.test(pr.txt), `위치 보고 글 — 기준 공항 · 고도 · 다음 지점\n${pr.txt}`);
  t.ok(pr.copy && /^sms:/.test(pr.sms), '복사 · 문자 단추');

  // ── 17. 야간 시간 · 최근 경험 ─────────────────────────────────────
  const lb = await page.evaluate(() => {
    const day = 86400e3, base = Date.now();
    const mk = (dAgo, hKst, min) => { const d = new Date(base - dAgo * day); d.setUTCHours(hKst - 9, 0, 0, 0); const off = d.getTime(); return { id: off, off, on: off + min * 60000, from: 'RKSS', to: 'RKTU', min }; };
    localStorage.setItem('ftLog', JSON.stringify([mk(1, 20, 60), mk(3, 10, 60), mk(100, 21, 60)]));
    const c = currencyCalc();
    const nm = nightMinutes(Date.parse('2026-06-21T03:00:00Z'), Date.parse('2026-06-21T05:00:00Z'), 37.5, 127, 'sun');
    const nNight = ftNight(ftLog()[0]);
    navGo('cdu'); switchMode('FTIMES');
    const box = document.getElementById('cur-box');
    const add = document.querySelector('[data-act="ftLdgAdd"]'); add.click();
    const c2 = currencyCalc();
    const csv = ftCsv().split('\n')[0];
    localStorage.removeItem('ftLog');
    return { c, nm, nNight, box: box && box.textContent, c2, csv };
  });
  t.ok(lb.nm === 0 && lb.nNight.min === 60 && lb.nNight.nightLdg === 1, `야간 시간 — 낮 비행 0분 · 저녁 8시 비행 ${lb.nNight.min}분 · 야간 착륙`);
  t.ok(lb.c.n === 2 && lb.c.nNight === 1 && !lb.c.ok, '최근 90일 이·착륙 2회 · 야간 1회(90일 지난 것은 빼고) → 부족');
  t.ok(/최근 90일 경험/.test(lb.box || '') && /1회 더 필요/.test(lb.box || ''), `이·착륙 기록 화면에 최근 경험 칸 (${(lb.box || '').slice(0, 50)})`);
  t.ok(lb.c2.n === 3 && lb.c2.ok, '＋착륙 으로 연습 이·착륙을 보태면 충족');
  t.ok(/착륙,야간\(분\),야간 착륙/.test(lb.csv), 'CSV 에 착륙 · 야간 열');

  // ── 도우미 화면 · 들어가는 곳 ────────────────────────────────────
  const xt = await page.evaluate(() => {
    navGo('cdu'); switchMode('HOME');
    const foot = !!document.querySelector('#cduFooter [data-act="xtraOpen"], [data-act="xtraOpen"].nav-btn');
    switchMode('XTRA');
    const rows = document.querySelectorAll('.xt-row').length;
    const more = !!document.querySelector('#map-more #xtra-btn');
    const dupTog = document.querySelectorAll('.xt-row.tog').length;
    radarToggle(true); switchMode('XTRA');
    const shown = /켜짐 — 레이더/.test(document.querySelector('.xt-row[data-act="xtraLayers"]').textContent);
    document.querySelector('.xt-row[data-act="xtraLayers"]').click();
    const panel = document.getElementById('awy-panel').classList.contains('open');
    radarToggle(false); toggleAwyLayer(); navGo('cdu');
    return { foot, rows, more, dupTog, shown, panel };
  });
  t.ok(xt.foot && xt.more, '홈 아래 줄 · 지도 더 보기 서랍에 도우미');
  t.ok(xt.rows >= 8 && xt.dupTog === 0, `도우미 화면 — ${xt.rows}줄 · 레이어 창과 겹치는 스위치는 두지 않는다`);
  t.ok(xt.shown && xt.panel, '켜진 레이어를 알리고, 누르면 지도의 레이어 창을 연다');

  // ── 18. 받아 둔 지도 ─────────────────────────────────────────────
  const mp = await page.evaluate(async () => {
    localStorage.setItem('mapAreas', JSON.stringify([{ id: 1, name: 'RKSS → RKTU', sat: false, at: Date.now(), n: 120, pts: [[37.55, 126.79], [36.72, 127.5]], bbox: [36.6, 126.6, 37.7, 127.7] }]));
    // 미리 받기를 허락한 공급처(27-tiles) — 공개 서버면 '허락하지 않습니다'가 대신 나온다(tiles.mjs)
    const cu = { url: 'https://tiles.example.test/{z}/{x}/{y}.png', attr: 'X', offline: true };
    localStorage.setItem('tileSrc', JSON.stringify({ map: 'custom', sat: 'custom', custom: { map: cu, sat: cu } }));
    const c = await caches.open('navaid-tiles');
    await c.put('https://tile.openstreetmap.org/8/218/99.png', new Response('x'));
    navGo('cdu'); switchMode('MAPS');
    for (let k = 0; k < 40 && !document.getElementById('of-miss'); k++) await new Promise(r => setTimeout(r, 100));
    for (let k = 0; k < 60 && /세는 중/.test((document.getElementById('of-miss') || {}).textContent || ''); k++) await new Promise(r => setTimeout(r, 100));
    const body = document.getElementById('of-body').textContent, miss = document.getElementById('of-miss').textContent;
    mapAreasShow(); const shown = !!_ofAreaLayer; mapAreasShow();
    // 빠진 타일 세기 — 캐시 목록을 한 번 받아 견준다(받아 둔 것은 빠진 것으로 치지 않는다)
    const keepW = S.wps;
    S.wps = [{ ident: 'A', lat: 37.5, lon: 127.0 }];
    const all = routeTiles(S.wps, RT_Z_MIN, RT_Z_MAX, RT_CORRIDOR_NM);
    const isSat = !!document.getElementById('layer-btn')?.classList.contains('sat');
    const cc = await caches.open(isSat ? 'navaid-sat-tiles' : 'navaid-tiles');
    for (const t of all.slice(0, 5)) await cc.put(_rtUrl(t, isSat), new Response('t'));
    const m1 = await routeMissingTiles();
    for (const t of all.slice(0, 5)) await cc.delete(_rtUrl(t, isSat));
    S.wps = keepW;
    const missOk = m1 && m1.total === all.length && m1.miss === all.length - 5;
    await caches.delete('navaid-tiles'); localStorage.removeItem('mapAreas'); localStorage.removeItem('tileSrc');
    return { body, miss, shown, missOk, m1 };
  });
  t.ok(/일반 지도/.test(mp.body) && /1장/.test(mp.body) && /RKSS → RKTU/.test(mp.body), '받아 둔 지도 — 캐시마다 장수 · 받은 지역');
  t.ok(/장이 빠졌습니다/.test(mp.miss), `지금 경로에서 빠진 타일 (${mp.miss})`);
  t.ok(mp.missOk, `빠진 타일은 캐시 목록과 견줘 센다 (${JSON.stringify(mp.m1)})`);
  t.ok(mp.shown, '받은 지역을 지도에 네모로');

  // ── 19. 차트 ★ ───────────────────────────────────────────────────
  const ch = await page.evaluate(async () => {
    localStorage.setItem('savedCharts', JSON.stringify([{ icao: 'RKSS', chartNum: '2-1', chartName: 'AD CHART', url: 'https://aim.koca.go.kr/x.pdf', airac: '2612', status: 'unverified' }]));
    localStorage.setItem('chartFavs', JSON.stringify(['RKSS|2-1']));
    navGo('cdu'); switchMode('CHARTS');
    const fav = document.querySelector('.ch-fav');
    const r = { fav: fav && fav.textContent };
    toggleExpand('RKSS');
    const star = document.querySelector('#charts-scroll [data-onclick^="openChart("] .ch-star');
    r.star = star && star.textContent;
    star.click();
    r.after = JSON.parse(localStorage.getItem('chartFavs')).length;
    localStorage.removeItem('savedCharts'); localStorage.removeItem('chartFavs'); expandedAirport = null;
    return r;
  }).catch(e => ({ err: e.message }));
  t.ok(/즐겨찾는 차트/.test(ch.fav || '') && /기기에 없음/.test(ch.fav || '') && /PDF 넣기/.test(ch.fav || ''), `★ 차트 — 맨 위에 모이고 기기 보관 여부 (${ch.err || ''})`);
  t.ok(ch.star === '★' && ch.after === 0, '목록 줄의 ★ 를 누르면 즐겨찾기에서 뺀다(차트는 열지 않는다)');

  // ── 20. 3D 경로 미리 날기 — 가상 비행(33-vflight)을 '경로 따라' 로 시작한다 ──
  const f3 = await page.evaluate(async () => {
    const keep = JSON.parse(JSON.stringify(S.wps)), keepA = S.awp, was3d = _view3dOn;
    S.wps = [{ ident: 'RKSS', lat: 37.558, lon: 126.79 }, { ident: 'RKTU', lat: 36.717, lon: 127.499 }]; S.awp = 1;
    try {
      const ok = await routePreview3d();
      const r = { ok, is3d: _view3dOn, vf: VF.on, route: !!VF.route, at: [+VF.lat.toFixed(3), +VF.lon.toFixed(3)], old: typeof fly3dStart };
      vfStep(0.5); vfStep(0.5);
      r.moved = VF.lat < 37.558;
      vfEnd();
      r.off = !VF.on;
      return r;
    } finally {
      if (_view3dOn && !was3d) toggle3dMap();
      S.wps = keep; S.awp = keepA;
    }
  });
  t.ok(f3.ok && f3.is3d && f3.vf && f3.route && f3.at[0] === 37.558, `3D 로 바꾸고 첫 지점에서 경로 따라 가상 비행 (${f3.at})`);
  t.ok(f3.moved && f3.off, '경로를 따라 날고 ✕ 로 끝낸다');
  t.eq(f3.old, 'undefined', '겹치던 옛 3D 미리 날기(fly3d)는 없앴다');
}
