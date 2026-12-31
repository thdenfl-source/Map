// 다시 보기 그래프 · 3D · 출발 시각 경로 예보 · 비행 위치 공유(13-logbook · 29-fcst · 29-team)
export const name = '다시 보기 · 경로 예보 · 비행 위치 공유';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  // ── 다시 보기 — 고도 · 속도 그래프 ──
  const rp = await page.evaluate(async () => {
    const t0 = Date.now() - 3600000, pts = [];
    for (let i = 0; i <= 600; i++) pts.push({ lat: 37.5 + i * 0.001, lon: 127.0, altM: 100 + (i < 300 ? i : 600 - i) * 2, t: t0 + i * 2000 });
    const f = flogMake(pts, '그래프 시험'); await flogPut(f);
    await replayOpen(f.id); await new Promise(r => setTimeout(r, 300));
    const cv = document.getElementById('rp-graph'), r = cv.getBoundingClientRect();
    const prof = RP.prof;
    // 그래프 가운데를 누르면 그 시각으로
    cv.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + r.width / 2, clientY: r.top + 20, pointerId: 1, bubbles: true }));
    cv.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }));
    const k = (RP.t - RP.pts[0].t) / (RP.pts[RP.pts.length - 1].t - RP.pts[0].t);
    const alt = RP.last.altFt, gx = RP.graphX;
    const has3d = !!document.getElementById('rp-3d');
    replayClose();
    return { w: Math.round(r.width), h: Math.round(r.height), n: prof.pts.length, top: Math.round(prof.altMax), gs: Math.round(prof.gsMax), k, alt: Math.round(alt), gx: Math.round(gx), has3d, closed: !RP.prof && !RP.mk3d };
  });
  t.ok(rp.w > 200 && rp.h === 56 && rp.n === 240, `다시 보기에 고도 · 속도 그래프 (${rp.w}×${rp.h})`);
  t.ok(Math.abs(rp.top - 2297) < 30 && rp.gs > 100 && rp.gs < 130, `최고 고도 ${rp.top}ft · 최고 GS ${rp.gs}kt`);
  t.ok(Math.abs(rp.k - 0.5) < 0.02 && Math.abs(rp.alt - 2297) < 40 && Math.abs(rp.gx - rp.w / 2) < 4, `그래프를 누르면 그 시각으로 (${(rp.k * 100).toFixed(0)}% · ${rp.alt}ft)`);
  t.ok(rp.has3d && rp.closed, '3D 단추 · 닫으면 정리');

  // ── 출발 시각 경로 예보 ──
  const fc = await page.evaluate(async () => {
    S.wps = [{ ident: 'RKSS', lat: 37.5581, lon: 126.7911 }, { ident: 'RKTU', lat: 36.7186, lon: 127.4989 }, { ident: 'RKPK', lat: 35.1786, lon: 128.9389 }];
    const pts = fcstPoints(S.wps);
    const dep = Math.ceil(Date.now() / 3600000) * 3600000 + 2 * 3600000;
    const H = 72, base = Math.floor(Date.now() / 3600000) * 3600;
    const mk = (i) => ({ hourly: { time: Array.from({ length: H }, (_, h) => base + h * 3600),
      wind_speed_925hPa: Array(H).fill(30), wind_direction_925hPa: Array(H).fill(i < 4 ? 0 : 90),
      wind_speed_10m: Array(H).fill(8), wind_direction_10m: Array(H).fill(270), wind_gusts_10m: Array(H).fill(i === 5 ? 32 : 12),
      cloud_cover_low: Array(H).fill(i === 6 ? 95 : 20), visibility: Array(H).fill(i === 2 ? 3000 : 20000),
      precipitation: Array(H).fill(0), precipitation_probability: Array(H).fill(10), weather_code: Array(H).fill(i === pts.length - 1 ? 95 : 1) } });
    const keepF = window.fetch; let url = '';
    window.fetch = async u => { url = String(u); return { ok: true, json: async () => pts.map((_, i) => mk(i)) }; };
    const R = await routeFcstOpen(dep);
    window.fetch = keepF;
    const ui = document.getElementById('fc-body').innerText, sel = document.getElementById('fc-dep').options.length;
    uiSheetClose('fcst');
    // 범위 밖(10일 뒤)
    const far = fcstPick(mk(0).hourly, Date.now() + 10 * 864e5);
    // PLAN 목록 한 줄
    navGo('cdu'); try { switchMode('FPL'); } catch (e) {}
    await new Promise(r => setTimeout(r, 300));
    const entry = !!document.querySelector('.fc-entry [data-act="routeFcstOpen"]');
    return { n: pts.length, names: pts.map(p => p.name), url, rows: R.rows.length, ete: R.eteMin, lv: R.rows.map(r => r.lv.n), worst: R.worst.lv.why.join(','), ui, sel, far, entry,
      eta1: Math.round((R.rows[1].eta - dep) / 60000), gs0: R.rows[0].gsNext };
  });
  t.ok(fc.n >= 5 && fc.n <= 12 && fc.names[0] === 'RKSS' && fc.names.includes('RKTU') && fc.names[fc.n - 1] === 'RKPK', `경로 위 점 ${fc.n}개 — 지점 + 긴 다리 중간`);
  t.ok(/api\.open-meteo\.com\/v1\/forecast\?latitude=/.test(fc.url) && /wind_speed_925hPa/.test(fc.url) && /visibility/.test(fc.url) && /cloud_cover_low/.test(fc.url), '한 번에 모든 점의 시간별 예보');
  t.ok(fc.gs0 > 0 && fc.ete > 100 && fc.ete < 260, `바람으로 구간 시간을 다시 셈 (GS ${fc.gs0}kt · ${fc.ete}분)`);
  t.ok(fc.lv[2] === 1 && fc.lv[fc.n - 1] === 2 && /뇌우|낮은 구름/.test(fc.worst), `구간 경고 — 시정 · 돌풍 · 낮은 구름 · 뇌우 (${fc.lv.join('')})`);
  t.ok(/지날 때/.test(fc.ui) && /나쁨/.test(fc.ui) && /Open-Meteo/.test(fc.ui) && /공식 예보/.test(fc.ui) && fc.sel > 40, '예보 표 · 요약 · 출처 · 출발 시각 고르기(48시간)');
  t.ok(fc.far === null, '예보 범위 밖은 비운다');
  t.ok(fc.entry, 'PLAN 목록에 "출발 시각 경로 예보"');

  // ── 비행 위치 공유 ──
  const tm = await page.evaluate(async () => {
    localStorage.removeItem('teamCfg'); Object.assign(TEAM, { id: '', key: '', on: false, mon: false }); TEAM.members.clear();
    const url = await teamCreate('시험 그룹', '', 'HL0000');
    for (let i = 0; i < 60 && !document.querySelector('.sy-qr svg'); i++) await new Promise(r => setTimeout(r, 50));   // QR 은 라이브러리를 붙인 뒤
    const qr = !!document.querySelector('.sy-qr svg') && /그룹 초대/.test(document.querySelector('#ui-sheet .sh-title').textContent);
    const param = /#grp=(.+)$/.exec(url)[1];
    // 다른 기기가 같은 팀으로 보낸 위치
    const other = await syncSeal({ m: 'OTHER1', n: 'HL9999', la: 37.6, lo: 127.1, a: 2500, g: 95, k: 45, t: Date.now() }, TEAM.key);
    const wrongKey = await syncSeal({ m: 'EVIL', n: 'X', la: 1, lo: 1, a: 0, g: 0, k: 0, t: Date.now() }, _syRand(32));
    const mine = await syncSeal({ m: TEAM.me, n: 'ME', la: 37, lo: 127, a: 0, g: 0, k: 0, t: Date.now() }, TEAM.key);
    const lines = [other, wrongKey, mine].map((s, i) => JSON.stringify({ event: 'message', time: Math.floor(Date.now() / 1000) + i, message: 'NXTEAM|' + s })).join('\n');
    const sent = [];
    const keepF = window.fetch, keepC = uiConfirm;
    // 중계로 가는 것만 센다 — 앱의 다른 요청(Overpass 랜드마크 등)도 이 fetch 를 지난다
    window.fetch = async (u, o) => { if (!String(u).startsWith(SYNC_RELAY)) return { ok: false, status: 503, json: async () => ({}), text: async () => '' };
      // 그룹 주제에 올린 소식만 센다(관리자에게 열쇠 맡기기 · 방 목록은 따로 — 34-admin · 29-team)
      if (o && o.method === 'POST') { if (String(u).includes('/navaid-team-')) sent.push({ u: String(u), b: o.body }); return { ok: true }; } return { ok: true, text: async () => lines }; };
    uiConfirm = async () => true;
    const n = await teamPoll();
    const mem = [...TEAM.members.values()];
    const marks = TEAM.layer ? TEAM.layer.getLayers().length : 0;
    // 보내기 — 공유를 켜야 · GPS 가 있어야
    const s0 = await teamSend();
    await teamStart();
    gpsMode = true; S.lat = 37.55; S.lon = 127.05; S.alt = 1500; S.spd = 88; S.hdg = 120; TEAM.last = null;
    const s1 = await teamSend();
    const s2 = await teamSend();                       // 바로 또 — 보내지 않는다(10초 · 30초/0.5NM)
    TEAM.last.t -= 15000; S.lat += 0.02;                 // 1.2NM 움직임
    const s3 = await teamSend();
    gpsMode = false;
    const decs = []; for (const x of sent) { try { decs.push(await syncOpen(x.b.slice(7), TEAM.key)); } catch (e) {} }
    const body = sent.map(x => x.b).join('|'), dec = decs.find(d => d.la === 37.55) || null;
    // 오래된 팀원은 치운다
    TEAM.members.get('OTHER1').t = Date.now() - 11 * 60000; _teamDraw();
    const gone = !TEAM.members.has('OTHER1') && !TEAM.layer;
    // 합류 — 다른 기기에서 QR 을 비춘 것처럼
    const keepT = { id: TEAM.id, key: TEAM.key };
    Object.assign(TEAM, { id: '', key: '' });
    const qrRes = await qrHandleText(url);
    const joined = TEAM.id === keepT.id && TEAM.key === keepT.key;
    teamStop(true);
    // 공유를 꺼도 '팀원 위치 보기'면 읽는다 · 보기도 끄면 읽지 않는다
    // 팀 중계 주소만 센다 — 같은 30ms 안에 앱의 다른 주기 작업(지형 · 기상 등)이 부르는 fetch 까지
    // 세면, 보기를 끈 뒤에도 '읽었다' 로 잡혀 바쁜 CI 에서만 가끔 틀렸다
    let polls = 0; window.fetch = async (u) => { if (String(u).includes(teamTopic())) polls++; return { ok: true, text: async () => '' }; };
    // 바쁜 기계(다른 묶음이 큰 파일을 읽는 중)에서는 30ms 안에 읽지 못할 때가 있다 — 읽을 때까지 2초 기다린다
    _teamPollAt = 0; TEAM.view = true; teamTick();
    for (let i = 0; i < 40 && !polls; i++) await new Promise(r => setTimeout(r, 50));
    await new Promise(r => setTimeout(r, 300));          // 첫 읽기가 끝까지 마무리되게(이어 부르는 것까지) — 그다음부터 센다
    const viewPoll = polls;
    teamViewToggle(); _teamPollAt = 0; teamTick(); await new Promise(r => setTimeout(r, 300));
    const offPoll = polls - viewPoll; teamViewToggle();
    window.fetch = keepF; uiConfirm = keepC;
    uiSheetClose('team');
    return { viewPoll, offPoll, qr, param, code: TEAM.code, n, mem, marks, s0, s1, s2, s3, sentN: sent.length, topic: sent[0] && sent[0].u, plain: /37\.55/.test(body || ''), dec, qrRes: qrRes.kind, joined, gone,
      skip: SYNC_SKIP.test('teamCfg') && BACKUP_SKIP.test('teamCfg') && SYNC_SKIP.test('teamMsgs') && BACKUP_SKIP.test('teamMsgs') };
  });
  t.ok(tm.qr && /^[A-HJ-NP-Z2-9]{8}$/.test(tm.param) && tm.param === tm.code, `그룹 만들기 — 그룹 번호 8자리 · 초대 QR (${tm.param})`);
  t.ok(tm.n === 1 && tm.mem.length === 1 && tm.mem[0].name === 'HL9999' && tm.marks === 1, '팀원 위치를 받아 지도에 — 다른 열쇠 · 내 것은 건너뛴다');
  t.ok(!tm.s0 && tm.s1 && !tm.s2 && tm.s3 && tm.sentN >= 2, `공유를 켰을 때만 · 30초 또는 0.5NM 마다(10초 안엔 안 보냄) ${[tm.s0, tm.s1, tm.s2, tm.s3, tm.sentN]}`);
  t.ok(/^https:\/\/map\.skycompass\.workers\.dev\/relay\/navaid-team-/.test(tm.topic) && !tm.plain && tm.dec && tm.dec.la === 37.55 && tm.dec.g === 88 && tm.dec.k === 120 && tm.dec.p === 'g', '중계에는 암호문만 — 팀 열쇠로 풀면 위치 · 속도 · 방향 · 출처(GPS)');
  t.ok(tm.qrRes === 'done' && tm.joined, '초대 QR(#grp=번호)을 비추면 같은 열쇠로 합류');
  t.ok(tm.viewPoll >= 1 && tm.offPoll === 0, `공유를 꺼도 팀원 위치는 본다 · 보기를 끄면 중계를 읽지 않는다 (${tm.viewPoll} · ${tm.offPoll})`);
  t.ok(tm.gone && tm.skip, '10분 넘게 소식 없는 팀원은 치운다 · 그룹 열쇠 · 대화는 백업 · 동기화로 옮기지 않는다');
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
