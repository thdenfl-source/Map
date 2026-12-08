// VFR 회랑 안내(P73) · 회랑을 PLAN 으로 · 근처만(40 NM) · 브리핑(출발 · 도착 VFR · 경로 NOTAM) · INFO 찾기
//
// 13-vfr.js — P73 금지구역 앞에서 가까운 회랑 진입점 · 회랑 고도 · 호출 주파수, 회랑 지점을 PLAN 끝에 붙이기,
//             보고지점을 기체(또는 지도 가운데) 40 NM 안만 그리기, 브리핑의 출발 · 도착 비행장 보고지점 · TWR · ATIS
// 10-notam.js — 경로 5 NM 안 · 출발 · 도착 공항 NOTAM 을 브리핑에
// 10-mapinfo.js — INFO 창 위 찾기 칸
export const name = 'VFR 회랑 안내 · 근처만 · 브리핑 VFR · NOTAM · INFO 찾기';

export async function run(page, t) {
  // ── P73 회랑 안내 ─────────────────────────────────────────────────
  const g = await page.evaluate(() => {
    const a = vfrCorGuideCalc(37.38, 126.98, 0, 120);         // 남쪽에서 북으로 — P73 4분 앞
    const back = vfrCorGuideCalc(37.38, 126.98, 180, 120);    // 멀어짐
    const onCor = vfrCorGuideCalc(37.4815, 126.9635, 0, 120); // CP-4 ~ CP-5 회랑 위
    const stop = vfrCorGuideCalc(37.38, 126.98, 0, 0);
    const inside = vfrCorGuideCalc(37.536, 126.977, 0, 120);  // 이미 안 — 공역 경보가 맡는다
    // 날 때 — 관제권 안내와 함께면 먼저 닿는 쪽(여기서는 김포 관제권 3분 < P73 4분)
    const ctr = vfrGuideCalc(37.38, 126.98, 0, 120);
    const toasts = []; const ot = uiToast; uiToast = m => { toasts.push(m); };
    const keep = { lat: S.lat, lon: S.lon, hdg: S.hdg, running: S.running }, gs0 = _flGsKt, gc0 = vfrGuideCalc;
    let chip = '', first = null;
    try {
      S.lat = 37.38; S.lon = 126.98; S.hdg = 0; S.running = true; _flGsKt = () => 120;
      vfrGuideTick(); first = vfrGuide && vfrGuide.kind; toasts.length = 0; _vfrSaid = '';
      vfrGuideCalc = () => null;                                // 관제권 안내가 없으면 P73
      vfrGuideTick(); vfrGuideTick();
      chip = appCollect('status:chips').join('');
    } finally { _flGsKt = gs0; vfrGuideCalc = gc0; Object.assign(S, keep); uiToast = ot; }
    const memo = []; const om = typeof comMemoAdd === 'function' ? comMemoAdd : null;
    vfrGuide = a; comMemoAdd = (f, l) => memo.push([f, l]); uiToast = () => {};
    vfrGuideTap();
    if (om) comMemoAdd = om; uiToast = ot; vfrGuideTick();
    return { a, back, onCor, stop, inside, txt: vfrGuideText(a), toasts, chip, memo, after: vfrGuide, ctrMin: ctr && ctr.inMin, first };
  });
  t.ok(g.a && g.a.kind === 'cor' && g.a.inMin === 4, `P73 금지구역 4분 앞을 알아챈다 (${g.a && g.a.inMin}분)`);
  t.ok(g.a && g.a.point.ident === 'CP-4' && g.a.cors.some(c => c.id === 'P73-S') && g.a.unit === 'MCRC' && g.a.freq === '125.3',
    `가는 쪽 가장 가까운 회랑 진입점 — ${g.a && g.a.point.ident} · ${g.a && g.a.cors.map(c => c.name).join(' · ')} · ${g.a && g.a.unit} ${g.a && g.a.freq}`);
  t.ok(g.a && /2,000ft/.test(g.a.point.alt), `회랑 고도를 함께 (${g.a && g.a.point.alt})`);
  t.ok(!g.back && !g.onCor && !g.stop && !g.inside, '멀어지거나 · 회랑 위거나 · 멈췄거나 · 이미 안이면 안내하지 않는다');
  t.ok(/^🧭 P73 금지구역 4분 앞 — 회랑 진입점 CP-4/.test(g.txt) && /호출 MCRC 125\.3/.test(g.txt) && /사전 승인 확인/.test(g.txt), `안내 글 — ${g.txt}`);
  t.ok(g.ctrMin === 3 && g.first !== 'cor', `관제권(${g.ctrMin}분)이 P73(4분)보다 먼저면 관제권 안내 (${g.first})`);
  t.ok(g.toasts.length === 1 && /P73 금지구역/.test(g.toasts[0]), `날 때 토스트 한 번 (${g.toasts.join(' / ')})`);
  t.ok(/🧭 CP-4 /.test(g.chip) && /P73 금지구역 앞/.test(g.chip) && /vfrGuideTap/.test(g.chip), '상태 칩 — 회랑 진입점 · 누르면 주파수 메모');
  t.ok(g.memo.length === 1 && g.memo[0][0] === '125.3' && g.memo[0][1] === 'P73 회랑 MCRC', `칩을 누르면 주파수 메모에 (${JSON.stringify(g.memo)})`);
  t.ok(!g.after, '조건이 끝나면 칩도 사라진다');

  // ── 회랑을 PLAN 에 붙이기 ──────────────────────────────────────────
  const r = await page.evaluate(() => {
    const keepW = S.wps.slice(), keepA = S.awp, keepP = [S.lat, S.lon], ot = uiToast, toasts = [];
    uiToast = m => toasts.push(m);
    let fwd, both, rev, pop;
    try {
      S.wps.length = 0; S.awp = 0;
      vfrCorRoute('P73-S', 0); fwd = S.wps.map(w => w.ident);
      vfrCorRoute('P73-W', 0); both = S.wps.map(w => w.ident);       // CP-8 은 겹치지 않게 한 번만
      S.wps.length = 0;
      vfrCorRoute('P73-S', 1); rev = S.wps.map(w => w.ident);
      pop = _vfrCorPopup(VFR_CORRIDORS.find(c => c.id === 'P73-S'));
    } finally { S.wps.length = 0; keepW.forEach(w => S.wps.push(w)); S.awp = keepA; [S.lat, S.lon] = keepP; uiToast = ot; }
    const el = document.createElement('span'); el.className = 'vfr-cor-btn'; document.body.appendChild(el);
    const css = getComputedStyle(el).backgroundColor === 'rgb(252, 228, 236)'; el.remove();
    return { fwd, both, rev, toast: toasts.find(m => /PLAN 에/.test(m)) || toasts.join(' / '), pop, css };
  });
  t.eq(r.fwd.join(','), 'CP-1,CP-2,CP-3,CP-4,CP-5,CP-6,CP-7,CP-8', '남부 회랑 지점을 차례대로 PLAN 끝에');
  t.ok(r.both.length === 14 && r.both[7] === 'CP-8' && r.both[8] === 'CP-9', `이어 붙이면 겹치는 지점(CP-8)은 한 번만 (${r.both.length}개)`);
  t.eq(r.rev[0] + '→' + r.rev[r.rev.length - 1], 'CP-8→CP-1', '거꾸로 붙이기');
  t.ok(/8개 지점을 PLAN 에/.test(r.toast) && /MCRC 125\.3/.test(r.toast), `토스트 — ${r.toast}`);
  t.ok(/data-onclick="vfrCorRoute\('P73-S',0\)"/.test(r.pop) && /data-onclick="vfrCorRoute\('P73-S',1\)"/.test(r.pop) && !/ onclick=/.test(r.pop) && r.css,
    '회랑 팝업 — PLAN 에 붙이기 · 거꾸로 단추(CSP 위임 · 꾸밈 있음)');

  // ── 근처만(40 NM) ─────────────────────────────────────────────────
  const n = await page.evaluate(() => {
    const keep = { on: vfrLayerOn, near: vfrNearOn, hide: [..._vfrHide], c: leafMap.getCenter(), z: leafMap.getZoom() };
    const mk = () => (_vfrGroup ? _vfrGroup.getLayers() : []);
    const pts = () => mk().filter(l => l._vfr).map(l => l._vfr);
    const cors = () => mk().filter(l => l._vfrCor).length;
    vfrSetAll(true);
    leafMap.setView([37.558, 126.79], 10, { animate: false });        // 김포
    vfrNearToggle(false);
    const allN = pts().length, allJJ = pts().some(p => p.apt === 'RKJJ'), allCor = cors();
    vfrNearToggle(true);
    const nearPts = pts(), nearCor = cors(), flag = appStore.flag('vfrNear', false);
    const far = nearPts.filter(p => distance(37.558, 126.79, +p.lat, +p.lon) > VFR_NEAR_AUTO_NM).length;
    leafMap.setView([35.126, 126.809], 10, { animate: false });        // 광주 — 5 NM 넘게 옮기면 다시 그린다
    const jj = pts(), jjCor = cors();
    vfrNearToggle(keep.near);
    if (keep.on) vfrSetAll(true); else vfrSetAll(false);
    _vfrHide.clear(); keep.hide.forEach(k => _vfrHide.add(k)); _vfrSave();
    leafMap.setView(keep.c, keep.z, { animate: false });
    return { allN, allJJ, allCor, nearN: nearPts.length, nearJJ: nearPts.some(p => p.apt === 'RKJJ'), nearSI: nearPts.some(p => p.apt === 'RKSI'), far, nearCor, flag,
             jjN: jj.length, jjAll: jj.every(p => distance(35.126, 126.809, +p.lat, +p.lon) <= VFR_NEAR_AUTO_NM), jjHas: jj.some(p => p.apt === 'RKJJ'), jjCor };
  });
  t.ok(n.allJJ && n.allN > n.nearN && n.nearSI && !n.nearJJ && n.far === 0,
    `근처만 — 김포 둘레 40 NM 안 보고지점만 (${n.nearN}/${n.allN}곳 · 광주 ${n.nearJJ ? '보임' : '빠짐'})`);
  t.ok(n.flag === true, '근처만 켬을 기억한다');
  t.ok(n.allCor > 0 && n.nearCor === n.allCor, `김포 곁이면 P73 · 한강 회랑은 그대로 (${n.nearCor})`);
  t.ok(n.jjHas && n.jjAll && n.jjCor === 0, `지도를 광주로 옮기면 광주 둘레만 다시 그린다 (${n.jjN}곳 · 회랑 ${n.jjCor})`);

  // ── 브리핑 — 출발 · 도착 VFR · 지나는 회랑 ──────────────────────────
  const b = await page.evaluate(() => {
    const keepW = S.wps.slice(), keepA = S.awp;
    const ap = i => AIRPORTS_KR.find(a => a.icao === i);
    let B, txt, B2, txt2;
    try {
      S.wps.length = 0;
      S.wps.push({ ident: 'RKSS', lat: ap('RKSS').lat, lon: ap('RKSS').lon }, { ident: 'RKJJ', lat: ap('RKJJ').lat, lon: ap('RKJJ').lon }); S.awp = 1;
      B = briefData(); txt = briefText(B);
      const cp = id => VFR_POINTS.find(p => p.id === id);
      S.wps.length = 0;
      S.wps.push({ ident: 'CP-1', lat: cp('CP-1').lat, lon: cp('CP-1').lon }, { ident: 'CP-4', lat: cp('CP-4').lat, lon: cp('CP-4').lon });
      B2 = briefData(); txt2 = briefText(B2);
    } finally { S.wps.length = 0; keepW.forEach(w => S.wps.push(w)); S.awp = keepA; }
    return { ends: B.vfr.ends, txt, cor2: B2.vfr.cor.map(c => c.name), txt2 };
  });
  const [dep, arr] = b.ends;
  t.ok(dep && dep.icao === 'RKSS' && dep.role === '출발' && /118\.1/.test(dep.twr) && dep.pts.length > 3, `출발 김포 — TWR ${dep && dep.twr} · 보고지점 ${dep && dep.pts.length}곳`);
  t.ok(arr && arr.icao === 'RKJJ' && arr.role === '도착' && arr.pts.some(p => p.approx) && /118\.05/.test(arr.twr), `도착 광주 — 근사(≈) 보고지점 ${arr && arr.pts.length}곳 · TWR ${arr && arr.twr}`);
  t.ok(/출발 RKSS TWR 118\.1/.test(b.txt) && /도착 RKJJ/.test(b.txt) && /보고지점 ≈/.test(b.txt), '브리핑 글에 출발 · 도착 보고지점 · 관제탑');
  t.ok(b.cor2.includes('P73 VFR 항로 남부 회랑') && /VFR 회랑 곁: P73 VFR 항로 남부 회랑/.test(b.txt2), `경로가 지나는 VFR 회랑 (${b.cor2.join(' · ')})`);

  // ── 브리핑 — 경로 NOTAM ───────────────────────────────────────────
  const nt = await page.evaluate(() => {
    const iso = m => new Date(Date.now() + m * 6e4).toISOString();
    const data = { generated: iso(-45), notams: [
      { no: 'A0001/26', loc: 'RKRR', qcode: 'QRTCA', qmean: '임시 제한구역', from: iso(-60), to: iso(600), raw: '(A0001/26 NOTAMN\nQ)RKRR/QRTCA\nE)TEMPO RESTRICTED AREA ACT\nF)SFC G)5000FT AMSL)',
        polys: [[[36.0, 126.70], [36.0, 126.90], [36.1, 126.90], [36.1, 126.70]]] },                  // 경로가 가로지른다
      { no: 'A0002/26', loc: 'RKJJ', qcode: 'QMRLC', from: iso(-60), to: iso(600), raw: '(A0002/26 NOTAMN\nE)RWY 04L/22R CLSD)' },   // 도착 공항
      { no: 'A0003/26', loc: 'RKRR', qcode: 'QWELW', from: iso(-60), to: iso(600), raw: '(A0003/26 NOTAMN\nE)FAR AWAY)', circles: [{ c: [35.0, 129.0], r: 2 }] },
      { no: 'A0004/26', loc: 'RKRR', qcode: 'QRTCA', from: iso(-600), to: iso(-10), raw: '(A0004/26 NOTAMN\nE)OVER)', polys: [[[36.0, 126.70], [36.0, 126.90], [36.1, 126.90]]] },
      { no: 'A0005/26', loc: 'RKRR', qcode: 'QKKKK', from: iso(-60), to: iso(600), raw: '(A0005/26 NOTAMN\nE)CHECKLIST)', center: [36.0, 126.8], radiusNm: 50 },
      { no: 'A0006/26', loc: 'RKRR', qcode: 'QWULW', from: iso(6000), to: iso(7000), raw: '(A0006/26 NOTAMN\nE)LATER)', circles: [{ c: [36.0, 126.8], r: 2 }] },
      { no: 'A0007/26', loc: 'RKRR', qcode: 'QWULW', from: iso(30), to: iso(300), raw: '(A0007/26 NOTAMN\nE)UAS ACT)', center: [36.5, 126.79], radiusNm: 3 },   // 곧 시작 · 경로 곁
    ] };
    const keepD = _notamData, keepC = localStorage.getItem('notamRelayCache'), keepW = S.wps.slice(), keepA = S.awp;
    const ap = i => AIRPORTS_KR.find(a => a.icao === i);
    let B, txt, html = '', none, pre, preAgain, preTxt;
    try {
      _notamData = null; localStorage.setItem('notamRelayCache', JSON.stringify(data));
      S.wps.length = 0;
      S.wps.push({ ident: 'RKSS', lat: ap('RKSS').lat, lon: ap('RKSS').lon }, { ident: 'RKJJ', lat: ap('RKJJ').lat, lon: ap('RKJJ').lon }); S.awp = 1;
      B = briefData(); txt = briefText(B);
      const box = document.createElement('div'); renderBriefScreen(box, document.createElement('div'), document.createElement('div')); html = box.innerHTML;
      localStorage.removeItem('notamRelayCache'); none = briefData().notam;
    } finally {
      S.wps.length = 0; keepW.forEach(w => S.wps.push(w)); S.awp = keepA;
    }
    return { list: B.notam.list, txt, html, none, keepD: !!keepD, keepC, data };
  });
  const nos = nt.list.map(x => x.no);
  t.eq(nos.slice().sort().join(','), 'A0001/26,A0002/26,A0007/26', `경로 5 NM 안 · 도착 공항 · 곧 시작하는 것만 (${nos.join(', ')})`);
  t.ok(nos[0] === 'A0001/26' && nt.list[0].why === 'route' && nt.list.find(x => x.no === 'A0002/26').why === 'apt', '제한 · 금지 먼저, 공항 것은 뒤에');
  t.ok(nt.list[0].txt === 'TEMPO RESTRICTED AREA ACT' && nt.list.find(x => x.no === 'A0007/26').up, `E) 줄만 짧게 · 예정은 표시 (${nt.list[0].txt})`);
  t.ok(/NOTAM\(경로 곁 3건\): A0001\/26 RKRR 임시 제한구역 — TEMPO RESTRICTED AREA ACT/.test(nt.txt), '브리핑 글에 경로 NOTAM');
  t.ok(/경로 NOTAM 3건/.test(nt.html) && /A0002\/26/.test(nt.html) && /\(예정\)/.test(nt.html) && /AIM Korea/.test(nt.html), '브리핑 화면에 경로 NOTAM 칸');
  t.ok(nt.none && nt.none.none, '받아 둔 NOTAM 이 없으면 그렇다고 알린다');

  // 브리핑을 열 때 — 지도에 켠 자료가 없으면 조용히 받아 기기에만 둔다(10분에 한 번)
  const pf = await page.evaluate(async data => {
    const keepF = _notamFetch, keepD = _notamData;
    let calls = 0;
    _notamFetch = async () => { calls++; return { d: data, text: JSON.stringify(data) }; };
    try {
      _notamData = null; _notamPrefAt = 0; localStorage.removeItem('notamRelayCache');
      const a = await notamPrefetch(), b = await notamPrefetch();
      const cached = (_notamCacheGet() || { notams: [] }).notams.length;
      _notamData = data; _notamPrefAt = 0;
      const c = await notamPrefetch();                     // 지도에 켜 둔 자료가 있으면 받지 않는다
      return { a, b, c, calls, cached, drawn: !!keepD };
    } finally { _notamFetch = keepF; _notamData = keepD; localStorage.removeItem('notamRelayCache'); }
  }, nt.data);
  t.ok(pf.a === true && pf.b === false && pf.c === false && pf.calls === 1 && pf.cached === 7, `미리 받기 — 한 번만 받아 기기에 둔다 (${JSON.stringify(pf)})`);
  await page.evaluate(keepC => { if (keepC) localStorage.setItem('notamRelayCache', keepC); }, nt.keepC);

  // ── INFO 찾기 ─────────────────────────────────────────────────────
  await page.evaluate(() => { setSolo('map'); const p = document.getElementById('awy-panel'); if (p.classList.contains('open')) toggleAwyLayer(); toggleAwyLayer(); });
  const vis = () => page.evaluate(() => {
    const b = document.getElementById('awy-body');
    const shown = el => el.style.display !== 'none';
    return {
      items: [...b.querySelectorAll(':scope > .aspc-item, :scope > .lg-open')].filter(shown).map(x => x.textContent.replace(/\s+/g, ' ').trim()),
      heads: [...b.querySelectorAll(':scope > .aspc-grp')].filter(shown).map(x => _infoHeadText(x).replace(/\s+/g, ' ').trim()),
      subs: [...b.querySelectorAll(':scope > .aspc-sub')].filter(shown).map(x => x.textContent),
      none: !!b.querySelector('.info-none'), focus: document.activeElement && document.activeElement.id,
    };
  });
  const v0 = await vis();
  await page.fill('#info-q', 'p73');
  const v1 = await vis();
  t.ok(v1.items.length >= 2 && v1.items.every(x => /p73/i.test(x)) && v1.heads.some(h => /금지구역/.test(h)) && v1.heads.includes('공역') && v1.focus === 'info-q',
    `'p73' — 접힌 공역 묶음도 펼쳐 맞는 줄만 (${v1.items.length}줄 · 머리 ${v1.heads.join(' / ')}) · 찾기 칸에 그대로 머문다`);
  t.ok(v0.items.length > v1.items.length && !v1.heads.includes('기상'), '맞지 않는 줄 · 머리는 감춘다');
  await page.fill('#info-q', 'VFR 보고');
  const v2 = await vis();
  t.ok(v2.items.some(x => /근처만/.test(x)) && v2.items.some(x => /광주/.test(x)) && !v2.items.some(x => /거리 링/.test(x)),
    `묶음 이름이 맞으면 그 묶음 줄은 모두 — 다른 줄은 섞이지 않는다 (${v2.items.length}줄)`);
  await page.fill('#info-q', 'RKTN');
  const v3 = await vis();
  t.ok(v3.subs.some(s => /RKTN/.test(s)), '설명 줄도 제 글이 맞으면 남긴다(지도에 없는 곳 — 대구)');
  await page.fill('#info-q', 'zzqx없는것');
  const v4 = await vis();
  t.ok(v4.none && !v4.items.length && !v4.heads.length, '없으면 \'찾는 것이 없습니다\'');
  const v5 = await page.evaluate(() => {
    toggleAwyLayer(); toggleAwyLayer();                       // 닫았다 다시 열면 비운다
    return { q: document.getElementById('info-q').value, infoQ: _infoQ, open: _aspcOpen['금지구역(P)'] || false };
  });
  const v6 = await vis();
  t.ok(v5.q === '' && v5.infoQ === '' && !v5.open && v6.items.length === v0.items.length, '창을 다시 열면 찾기를 비우고 접힌 묶음은 그대로');
  const sticky = await page.evaluate(() => getComputedStyle(document.querySelector('.info-q-wrap')).position);
  t.eq(sticky, 'sticky', '찾기 칸은 창을 내려도 위에 붙어 있다');
  await page.evaluate(() => toggleAwyLayer());
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' / ')}`);
}
