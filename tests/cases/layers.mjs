// 지도 레이어 — NDB 113곳 · 활주로(+ 진입 연장선)
export const name = '레이어 NDB·활주로';

export async function run(page, t) {
  await page.evaluate(() => { setSolo('map'); S.wps = []; S.awp = -1; updateWpMarkers();
    if (!ndbLayerOn) ndbToggle(true); if (!rwyLayerOn) rwyToggle(true); });

  // ── 자료 ─────────────────────────────────────────────────────────
  const data = await page.evaluate(() => ({
    n: NAVAID_NDB.length,
    ids: new Set(NAVAID_NDB.map(n => n.id)).size,
    bad: NAVAID_NDB.filter(n => !(n.lat > 32 && n.lat < 39 && n.lon > 124 && n.lon < 131 && n.freq)).length,
    apt: RUNWAYS.length, rwy: RUNWAYS.reduce((s, a) => s + (a.rwys || []).length, 0),
  }));
  t.eq(data.n, 113, 'NDB 113곳');
  t.eq(data.ids, 113, 'NDB 식별부호는 겹치지 않는다');
  t.eq(data.bad, 0, '모든 NDB 가 국내 좌표·주파수를 가진다');
  t.ok(data.apt >= 26 && data.rwy >= 40, `활주로 자료 (${data.apt}개 공항 · ${data.rwy}본)`);

  // ── NDB: 줌에 따라 그리기 ─────────────────────────────────────────
  const at = (lat, lon, z) => page.evaluate(async ([lat, lon, z]) => {
    leafMap.setView([lat, lon], z, { animate: false });
    await new Promise(r => setTimeout(r, 250));
    const syms = [...document.querySelectorAll('.ndb-sym')];
    return { n: syms.length, lbl: syms.filter(s => s.querySelector('.ndb-lbl')).length,
             text: syms.map(s => (s.querySelector('.ndb-lbl') || {}).textContent || '').join('|') };
  }, [lat, lon, z]);
  const z7 = await at(36.54, 128.70, 7);
  const z8 = await at(36.54, 128.70, 8);
  const z10 = await at(36.54, 128.70, 10);
  t.eq(z7.n, 0, '멀리서(줌 7)는 그리지 않는다');
  t.ok(z8.n === 113 && z8.lbl === 0, `줌 8 에서는 기호만 (${z8.n}개, 글자 ${z8.lbl})`);
  t.ok(z10.lbl === 113 && /ANDONG 963/.test(z10.text), '줌 9 이상이면 식별부호·주파수를 붙인다');

  // 설명창 → Direct-To
  const pop = await page.evaluate(async () => {
    S.lat = 36.40; S.lon = 128.70;
    let mk = null; _ndbGroup.eachLayer(l => { if (l._ndb && l._ndb.id === 'ANDONG') mk = l; });
    mk.openPopup();
    await new Promise(r => setTimeout(r, 150));
    return document.querySelector('.leaflet-popup-content')?.innerText || '';
  });
  t.ok(/◎ ANDONG/.test(pop) && /963 kHz/.test(pop), '누르면 식별부호·주파수(kHz)를 보여 준다');
  t.ok(/현재 위치에서 \d{3}°M · [\d.]+ NM/.test(pop), `현재 위치에서의 방위·거리를 보여 준다`);
  t.ok(/플랜 추가/.test(pop) && /Direct-To/.test(pop), 'PLAN 추가 · Direct-To 를 고를 수 있다');
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('.leaflet-popup-content span')].find(s => /Direct-To/.test(s.textContent));
    el.click();
  });
  await page.waitForTimeout(200);
  const dto = await page.evaluate(() => ({ wps: S.wps.map(w => w.ident), awp: S.awp, live: S.dtoLive, fwp: S.fwp,
                                            open: !!document.querySelector('.leaflet-popup-content') }));
  t.ok(dto.wps.join() === 'ANDONG' && dto.awp === 0 && dto.live && dto.fwp === -1, `Direct-To 는 그 NDB 로 곧장 간다 (${dto.wps})`);
  t.eq(dto.open, false, 'Direct-To 하면 설명창을 닫는다');
  // 같은 NDB 로 다시 Direct-To 하면 계획에 또 넣지 않는다
  await page.evaluate(() => { const n = NAVAID_NDB.find(x => x.id === 'ANDONG'); mapDirectToPoint(n.id, n.lat, n.lon); });
  t.eq(await page.evaluate(() => S.wps.length), 1, '이미 계획에 있는 NDB 면 그 지점으로 다시 건다(중복 없음)');
  await page.evaluate(() => { S.wps = []; S.awp = -1; S.dtoLive = false; updateWpMarkers(); updateNav(); });

  // ── D→ 구간 선: 지금 자리 → 활성 지점 ─────────────────────────────
  // 계획 선은 지점끼리만 잇는다. 빈 계획에 D→ 로 한 점만 넣으면 지도에 선이 없었다.
  const leg = await page.evaluate(async () => {
    const keepG = gpsMode, out = {};
    const ll = () => dtoLine.getLatLngs().map(p => [+p.lat.toFixed(4), +p.lng.toFixed(4)]);
    gpsMode = false; clearFP(); S.lat = 36.40; S.lon = 128.70; updateNav();
    // 1) 빈 계획 + 길게 누르기 D→ — 항공기는 그 자리에 있고(출발지로 옮기지 않는다), 선은 항공기 → WP1
    mapLpDirect(36.60, 128.90);
    out.empty = { pos: [S.lat, S.lon], wps: S.wps.map(w => w.ident), route: routeLine.getLatLngs().length, leg: ll(),
                  casing: dtoCasing.getLatLngs().length, dom: document.querySelectorAll('path.dto-leg').length };
    // 2) 항공기가 움직이면 선 끝도 따라간다
    S.lat = 36.45; S.lon = 128.75; updateNav();
    out.moved = ll();
    // 3) 계획 끝에 지점을 더해도 D→ 구간 선은 그대로 · 계획 선은 WP1 → 다음 지점
    pushWP({ ident: 'NEXT', lat: 36.8, lon: 129.0 });
    out.added = { leg: ll().length, route: routeLine.getLatLngs().length };
    // 4) 다음 지점으로 넘어가면(구간을 따라감) D→ 선은 걷힌다
    selectWP(1);
    out.seq = ll().length;
    // 5) 계획 중간 지점으로 D→ — 지금 자리에서 그 지점으로
    mapDirectToPoint('WP1', 36.60, 128.90);
    out.mid = { awp: S.awp, leg: ll() };
    // 6) OBS · 지정 진입 코스 · VOR 소스면 긋지 않는다(코스가 지금 자리 기준이 아니다)
    obsOn = true; updateNav(); out.obs = ll().length; obsOn = false; updateNav();
    S.wps[S.awp].inCrs = 90; updateNav(); out.inCrs = ll().length; delete S.wps[S.awp].inCrs; updateNav();
    // 7) 계획을 비우면 걷힌다
    clearFP(); out.clear = ll().length;
    gpsMode = keepG;
    return out;
  });
  t.ok(leg.empty.pos[0] === 36.40 && leg.empty.pos[1] === 128.70 && leg.empty.wps.join() === 'WP1',
    `빈 계획에 D→ 해도 항공기를 그 지점으로 옮기지 않는다 (${leg.empty.pos})`);
  t.ok(leg.empty.route <= 1 && JSON.stringify(leg.empty.leg) === '[[36.4,128.7],[36.6,128.9]]' && leg.empty.casing === 2 && leg.empty.dom === 1,
    `빈 계획 D→: 지금 자리 → WP1 선을 긋는다 (${JSON.stringify(leg.empty.leg)})`);
  t.eq(JSON.stringify(leg.moved), '[[36.45,128.75],[36.6,128.9]]', '항공기가 움직이면 D→ 선 끝도 따라간다');
  t.ok(leg.added.leg === 2 && leg.added.route === 2, `지점을 더해도 D→ 선은 그대로, 계획 선은 WP1 → 다음 (${JSON.stringify(leg.added)})`);
  t.eq(leg.seq, 0, '다음 지점으로 넘어가 구간을 따라가면 D→ 선은 걷힌다');
  t.ok(leg.mid.awp === 0 && JSON.stringify(leg.mid.leg) === '[[36.45,128.75],[36.6,128.9]]', '계획 중간 지점으로 D→ 해도 지금 자리에서 선을 긋는다');
  t.ok(leg.obs === 0 && leg.inCrs === 0, 'OBS · 지정 진입 코스일 때는 긋지 않는다(CDI 기준과 같게)');
  t.eq(leg.clear, 0, '계획을 비우면 D→ 선도 걷힌다');

  // 끄기
  const off = await page.evaluate(async () => {
    ndbToggle();
    await new Promise(r => setTimeout(r, 100));
    return { n: document.querySelectorAll('.ndb-sym').length, ls: localStorage.getItem('ndbOn') };
  });
  t.ok(off.n === 0 && off.ls === '0', '끄면 지도에서 걷고, 기기에 남는다');
  await page.evaluate(() => ndbToggle(true));

  // ── 활주로 ───────────────────────────────────────────────────────
  const rw = (z) => page.evaluate(async (z) => {
    leafMap.setView([37.462, 126.44], z, { animate: false });
    await new Promise(r => setTimeout(r, 250));
    let lines = 0;
    if (_rwyGroup) _rwyGroup.eachLayer(l => { if (l instanceof L.Polyline && !(l instanceof L.Polygon)) lines += l.getLatLngs().length; });
    return { body: document.querySelectorAll('path.rwy-body').length,
             nums: [...document.querySelectorAll('.rwy-num')].map(e => e.textContent), lines };
  }, z);
  const r9 = await rw(9), r10 = await rw(10), r11 = await rw(11), r13 = await rw(13);
  t.ok(r9.lines === 0 && r9.body === 0, '줌 9 에서는 그리지 않는다');
  t.ok(r10.lines === 44 * 2 * 4 && r10.body === 0, `줌 10: 연장선·1NM 눈금만 (${r10.lines}줄)`);
  t.ok(r11.body > 0 && r11.nums.length === 0, `줌 11: 활주로 면 (${r11.body}본)`);
  t.ok(['15L', '33R', '16R', '34L'].every(n => r13.nums.includes(n)), `줌 12 이상: 양끝 번호 (${r13.nums.filter(n => /^1[56]|^3[34]/.test(n)).join(',')})`);

  // 연장선의 방향·길이
  const g = await page.evaluate(() => {
    const ap = RUNWAYS.find(a => a.apt === 'RKSI'), r = ap.rwys.find(x => x.id === '15L/33R');
    const G = rwyGeometry(r);
    const brgAB = bearing(r.a[0], r.a[1], r.b[0], r.b[1]);
    return {
      lenA: distance(G.extA[0][0], G.extA[0][1], G.extA[1][0], G.extA[1][1]),
      dirA: normAS(bearing(G.extA[0][0], G.extA[0][1], G.extA[1][0], G.extA[1][1]) - (brgAB + 180)),
      dirB: normAS(bearing(G.extB[0][0], G.extB[0][1], G.extB[1][0], G.extB[1][1]) - brgAB),
      wid: distance(G.body[0][0], G.body[0][1], G.body[3][0], G.body[3][1]) * 1852,
      magA: toMag(brgAB), numA: G.numA.id,
    };
  });
  t.ok(Math.abs(g.lenA - 3) < 0.02, `연장선은 시단에서 3NM (${g.lenA.toFixed(3)})`);
  t.ok(Math.abs(g.dirA) < 0.5 && Math.abs(g.dirB) < 0.5, '연장선은 활주로 중심선을 바깥으로 잇는다');
  t.ok(Math.abs(g.wid - 60) < 1, `활주로 폭은 실제 폭 (${g.wid.toFixed(1)}m)`);
  t.ok(g.numA === '15L' && Math.abs(g.magA - 150) < 6, `a 시단 번호는 그쪽에서 내리는 활주로 (${g.numA}, ${g.magA.toFixed(0)}°M)`);

  // 끄기 · AWY 패널
  const panel = await page.evaluate(async () => {
    toggleAwyLayer();
    const p = document.getElementById('awy-panel');
    const txt = p.innerText;
    const cb = [...p.querySelectorAll('input[type=checkbox]')].find(i => /활주로/.test(i.parentElement.innerText));
    cb.click();
    await new Promise(r => setTimeout(r, 150));
    const after = { grp: _rwyGroup, ls: localStorage.getItem('rwyOn'), checked: [...p.querySelectorAll('input[type=checkbox]')].find(i => /활주로/.test(i.parentElement.innerText)).checked };
    toggleAwyLayer();
    rwyToggle(true);
    return { txt, after };
  });
  t.ok(/NDB/.test(panel.txt) && /113개소/.test(panel.txt) && /활주로/.test(panel.txt), 'INFO 패널에 NDB · 활주로 줄이 있다');
  const lines = panel.txt.split('\n').map(x => x.trim()).filter(Boolean);
  const iA = lines.findIndex(x => /^항로\(AWY\)/.test(x)), iN = lines.findIndex(x => /^NDB/.test(x)), iS = lines.findIndex(x => /^공역/.test(x));
  t.ok(iA >= 0 && iA < iN && iN < iS, `NDB 는 INFO 의 항로(AWY) 칸에 (항로 ${iA} < NDB ${iN} < 공역 ${iS})`);
  t.ok(!/최저 안전 고도 격자|장애물 · 송전선/.test(panel.txt), '안전고도 · 장애물은 INFO 가 아니라 Obstacle 단추에서');

  // INFO — 픽스 · 항로 · 공역을 한 창에, 공역의 TMA 는 한 줄로 묶는다
  const info = await page.evaluate(async () => {
    const save = JSON.stringify(aspcOn);
    toggleAwyLayer();
    const p = document.getElementById('awy-panel');
    const heads = () => [...p.querySelectorAll('.aspc-grp')].map(h => h.textContent.replace(/\s+/g, ' ').trim());
    const h0 = heads();
    const tmaIds = AIRSPACE_DB.filter(a => /^TMA\b/.test(a.grp)).map(a => a.id);
    _aspcTmaSet(true);
    const allOn = tmaIds.every(id => aspcOn[id]), lit = document.getElementById('awy-btn').classList.contains('active');
    const hOn = heads().find(h => /^▶ ■ TMA/.test(h));
    _aspcToggleGrp('TMA');
    const boxes = [...p.querySelectorAll('input.aspc-tma')];
    const names = boxes.map(b => b.parentElement.textContent.replace(/\s+/g, ' ').trim());
    const seoul = boxes.find(b => b.dataset.grp === 'TMA Seoul');
    seoul.click();
    await new Promise(r => setTimeout(r, 50));
    const seoulOff = AIRSPACE_DB.filter(a => a.grp === 'TMA Seoul').every(a => !aspcOn[a.id]);
    const restOn = AIRSPACE_DB.filter(a => /^TMA\b/.test(a.grp) && a.grp !== 'TMA Seoul').every(a => aspcOn[a.id]);
    const seoulBox = p.querySelector('input.aspc-tma[data-grp="TMA Seoul"]').checked;
    _aspcTmaSet(false);
    const allOff = tmaIds.every(id => !aspcOn[id]);
    _aspcToggleGrp('TMA'); toggleAwyLayer();
    // 처음대로
    const was = JSON.parse(save); AIRSPACE_DB.forEach(a => { if (!!aspcOn[a.id] !== !!was[a.id]) toggleAspcItem(a.id); });
    return { h0, n: tmaIds.length, allOn, lit, hOn, names, seoulOff, restOn, seoulBox, allOff };
  });
  const sec = ['픽스', '항로(AWY)', '공역', '기타'].map(k => info.h0.findIndex(h => h.startsWith(k)));
  t.ok(sec.every(i => i >= 0) && sec.every((v, i) => !i || v > sec[i - 1]), `INFO 창 차례: 픽스 · 항로 · 공역 · 기타 (${sec})`);
  const tmaHeads = info.h0.filter(h => /TMA/.test(h));
  t.ok(tmaHeads.length === 1 && /TMA · 14곳/.test(tmaHeads[0]), `공역의 TMA 는 한 줄로 묶였다 (${tmaHeads.join(' / ')})`);
  t.ok(info.allOn && info.lit && new RegExp(`\\(${info.n}\\)`).test(info.hOn || ''), `TMA 모두 — ${info.n}구역이 한 번에 켜지고 INFO 단추에 불 (${info.hOn})`);
  t.ok(info.names.length === 14 && info.names.some(x => /Seoul/.test(x)) && !info.names.some(x => /^■ TMA/.test(x)),
    `펼치면 TMA 이름마다 한 칸 (${info.names.slice(0, 3).join(' / ')} …)`);
  t.ok(info.seoulOff && info.restOn && !info.seoulBox, '이름 칸 하나를 끄면 그 TMA 구역만 꺼진다');
  t.eq(info.allOff, true, 'TMA 해제 — 모두 꺼진다');
  t.ok(panel.after.grp === null && panel.after.ls === '0' && panel.after.checked === false, '패널에서 끄면 활주로를 걷고 기기에 남는다');

  // Setting 에서도 켜고 끈다
  const st = await page.evaluate(() => { setSolo('cdu'); switchMode('SETTINGS'); return document.getElementById('mainContentArea').innerText; });
  t.ok(/NDB 표시/.test(st) && /활주로 · 연장선/.test(st), 'Setting 에도 NDB · 활주로 줄이 있다');
  await page.click('#mainContentArea [data-act="_setToggle"][data-arg*="ndb"]');
  t.eq(await page.evaluate(() => ndbLayerOn), false, 'Setting 에서 NDB 를 끈다');
  await page.evaluate(() => ndbToggle(true));
}
