// 지도 화면 배치 · 조작 — 정보 줄 · 다음 지점 카드 · 좌표 하나로 · 내 항공기 · 거리 링 ·
// 글자 겹침 · 방향 단추 · 버튼 줄 서랍 · D→ · 시트 · 아이콘 · 글자 배율 · 경보 단계/확인/기록 ·
// 비행 단계 · 마지막 화면 되살리기 · 지도 자리 표시
export const name = '지도 화면(정보 줄·시트·D→·경보·단계)';

const PLAN = `(() => {
  S.lat = 37.5583; S.lon = 126.7906; S.spd = 90; S.alt = 1500; S.hdg = 40; S.vs = 0;
  S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'ILSAN', lat: 37.639, lon: 126.80 }, { ident: 'RKSI', lat: 37.46, lon: 126.44 }];
  S.awp = 1; S.fwp = 0;
  updateWpMarkers(); updateNav(); updateAcOnMap();
  leafMap.setView([S.lat, S.lon], 12, { animate: false });
})()`;

export async function run(page, t) {
  await page.evaluate(() => navGo('map'));
  await page.evaluate(p => eval(p), PLAN);
  await page.waitForTimeout(700);

  // ── ① 상단 정보 줄 ───────────────────────────────────────────────
  const db = await page.evaluate(() => {
    phaseTick(); databarRender(true);
    const el = document.getElementById('map-databar');
    const W = document.getElementById('map-wrap').getBoundingClientRect(), r = el.getBoundingClientRect();
    const cells = [...el.querySelectorAll('.db-cell')].map(c => c.querySelector('.db-l').textContent + '=' + c.querySelector('.db-v').textContent);
    const rail = document.getElementById('map-lsk').getBoundingClientRect();
    const chips = document.getElementById('map-status').getBoundingClientRect();
    return { cells, top: Math.round(r.top - W.top), w: Math.round(r.width), ww: Math.round(W.width), ph: el.querySelector('.db-ph b').textContent, phKo: el.querySelector('.db-ph small').textContent,
             railBelow: rail.top >= r.bottom - 1, chipsBelow: chips.top >= r.bottom - 1 };
  });
  t.ok(db.top === 0 && db.w === db.ww, `정보 줄이 지도 맨 위에 폭을 다 쓴다 (${db.w}/${db.ww}px)`);
  t.ok(db.ph === 'CRZ' && db.phKo === '순항', `90kt 로 날면 단계는 순항(CRZ) — 약어 밑에 한글 (${db.ph}/${db.phKo})`);
  t.ok(db.cells.length === 6 && /^GS=90\s*kt$/.test(db.cells[0]) && /^ALT=1500\s*ft$/.test(db.cells[1]), `넓은 화면은 여섯 칸 — GS · ALT … (${db.cells.join(' | ')})`);
  t.ok(db.cells.some(c => /^DIS=4\.9\s*NM$/.test(c)) && db.cells.some(c => /^ETE=3:1\d$/.test(c)), '다음 지점까지 거리 · 시간');
  t.ok(db.railBelow && db.chipsBelow, '버튼 줄 · 상태 칩은 정보 줄 아래에서 시작한다');

  // 길게 눌러 칸 바꾸기
  const pick = await page.evaluate(async () => {
    const cell = document.querySelector('#map-databar .db-cell[data-slot="2"]');
    const r = cell.getBoundingClientRect();
    const o = { bubbles: true, clientX: r.left + 5, clientY: r.top + 5, pointerId: 1 };
    cell.dispatchEvent(new PointerEvent('pointerdown', o));
    await new Promise(res => setTimeout(res, 700));
    cell.dispatchEvent(new PointerEvent('pointerup', o));
    const open = uiSheetIsOpen('dbpick');
    const opts = document.querySelectorAll('#ui-sheet .db-opt').length;
    document.querySelector('#ui-sheet .db-opt[data-arg=\'["VS"]\']').click();
    databarRender(true);
    const third = document.querySelectorAll('#map-databar .db-l')[2].textContent;
    const saved = JSON.parse(localStorage.getItem('dbFields')).cru[2];
    // 다른 단계에는 들어가지 않는다
    const gnd = databarSets().gnd[2];
    databarReset();
    return { open, opts, third, saved, gnd, closed: !uiSheetIsOpen() };
  });
  t.ok(pick.open && pick.opts >= 12, `칸을 길게 누르면 고르는 시트가 열린다 (${pick.opts}가지)`);
  t.ok(pick.third === 'VS' && pick.saved === 'VS' && pick.gnd !== 'VS', '고른 칸은 그 단계(순항)에만 · 기기에 남는다');
  t.eq(pick.closed, true, '고르면 시트가 닫힌다');

  // 폰 폭에서는 네 칸
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const phoneN = await page.evaluate(() => { databarRender(true); return document.querySelectorAll('#map-databar .db-cell').length; });
  t.eq(phoneN, 4, '폰 폭에서는 네 칸');

  // ── ②③ 다음 지점 카드 · 좌표 하나로 ─────────────────────────────────
  const dock = await page.evaluate(async () => {
    const st = document.getElementById('gps-status');
    st.style.display = 'block';
    st.innerHTML = _gsPart('● 37°33′30″N 126°47′26″E') + ' · ' + _gsPart('±5m');
    leafMap.setView([S.lat, S.lon], 12, { animate: false });
    dockRender();
    const vis = id => { const e = document.getElementById(id); return !!(e && e.getBoundingClientRect().height); };
    const nw = document.getElementById('map-nextwp');
    const card = nw.textContent.replace(/\s+/g, ' ').trim();
    const centered = { gps: vis('gps-status'), cc: vis('center-coord'), cross: getComputedStyle(document.getElementById('map-crosshair')).opacity };
    // 지도를 옮기면 십자 좌표가 대신 — 항공기에서의 방위 · 거리도
    leafMap.panBy([120, 160], { animate: false });
    dockRender(); updateCenterCoord();
    const panned = { gps: vis('gps-status'), cc: vis('center-coord'), txt: document.getElementById('center-coord').textContent,
                     cross: getComputedStyle(document.getElementById('map-crosshair')).opacity };
    // 카드를 누르면 그다음 구간도 잠깐
    nw.click();
    const next = nw.textContent;
    const W = document.getElementById('map-wrap').getBoundingClientRect(), D = document.getElementById('map-dock').getBoundingClientRect();
    const rail = document.getElementById('map-lsk').getBoundingClientRect();
    leafMap.setView([S.lat, S.lon], 12, { animate: false }); dockRender();
    st.style.display = ''; st.innerHTML = '';
    return { card, centered, panned, next, right: Math.round(W.right - D.right), left: Math.round(D.left - rail.right) };
  });
  t.ok(/ILSAN/.test(dock.card) && /4\.9NM/.test(dock.card) && /3:1\d/.test(dock.card) && /\d{3}°/.test(dock.card),
    `다음 지점 카드 — 이름 · 거리 · 시간 · 방위 (${dock.card})`);
  t.ok(dock.centered.gps && !dock.centered.cc, '지도가 항공기에 맞춰져 있으면 좌표는 GPS 한 줄만');
  t.eq(dock.centered.cross, '0', '그때 십자는 내 항공기를 가리지 않게 숨는다');
  t.ok(!dock.panned.gps && dock.panned.cc && /^＋ .*N .*E · \d{3}° [\d.]+NM$/.test(dock.panned.txt),
    `지도를 옮기면 십자 좌표 한 줄 + 항공기에서의 방위·거리 (${dock.panned.txt})`);
  t.eq(dock.panned.cross, '1', '옮긴 동안에는 십자가 보인다');
  t.ok(/이후 → RKSI/.test(dock.next), '카드를 누르면 그다음 구간도 보인다');
  t.ok(dock.right >= 0 && dock.right <= 10 && dock.left >= -1, `아래 묶음은 오른쪽 아래 · 버튼 줄을 덮지 않는다 (오른쪽 ${dock.right} · 줄과 ${dock.left}px)`);
  const gsTxt = await page.evaluate(() => {
    gpsMode = true; lastGpsMs = 0;
    applyGPS({ coords: { latitude: 37.5583, longitude: 126.7906, speed: 40, heading: 40, altitude: 300, accuracy: 6 }, timestamp: Date.now() });
    const h = document.getElementById('gps-status').textContent;
    gpsMode = false; drReset(); document.getElementById('gps-status').style.display = '';
    return h;
  });
  t.ok(/^● .*N .*E · ±6m$/.test(gsTxt.trim()), `GPS 줄은 좌표 · 오차만(속도 · 고도 · 방위는 정보 줄로) (${gsTxt.trim()})`);
  await page.evaluate(p => eval(p), PLAN);

  // ── ④ 내 항공기 · ⑤ 거리 링 ────────────────────────────────────────
  const ac = await page.evaluate(() => {
    const el = acMarker.getElement(), svg = el && el.querySelector('svg');
    const ring = () => (_ringLayer ? _ringLayer.getLayers().filter(l => l instanceof L.Circle).map(l => +(l.getRadius() / 1852).toFixed(2)) : []);
    leafMap.setView([S.lat, S.lon], 12, { animate: false }); _ringLastLat = null; _updateRangeRings();
    const r12 = ring();
    leafMap.setView([S.lat, S.lon], 9, { animate: false }); _ringLastLat = null; _updateRangeRings();
    const r9 = ring();
    const lbl = [...document.querySelectorAll('.ring-lbl')].map(e => e.textContent);
    leafMap.setView([S.lat, S.lon], 12, { animate: false });
    return { w: svg && +svg.getAttribute('width'), white: !!(svg && svg.innerHTML.includes('fill="#fff"')), on: rangeRingsOn, r12, r9, lbl };
  });
  t.ok(ac.w >= 32 && ac.white, `내 항공기는 흰 헬기 + 검은 테, ${ac.w}px`);
  t.eq(ac.on, true, '거리 링은 처음부터 켜져 있다');
  t.ok(ac.r12.length === 2 && ac.r12[1] === ac.r12[0] * 2 && ac.r9[0] > ac.r12[0], `거리 링은 축척에 맞춰 바뀐다 (줌12 ${ac.r12} · 줌9 ${ac.r9}NM)`);
  t.ok(ac.lbl.every(s => /^[\d.]+NM$/.test(s)), `링 이름표 (${ac.lbl.join(', ')})`);

  // ── ⑥ 글자 겹침 ───────────────────────────────────────────────────
  const lbl = await page.evaluate(async () => {
    const n = NAVAID_NDB.find(x => x.id === 'NEUNGG900');
    leafMap.setView([37.558, 126.79], 13, { animate: false });
    await new Promise(r => setTimeout(r, 300));
    const nums = [...document.querySelectorAll('.rwy-num')].filter(e => /^(14L|14R)$/.test(e.textContent)).map(e => e.getBoundingClientRect());
    const ov = nums.length === 2 && !(nums[0].right <= nums[1].left || nums[1].right <= nums[0].left || nums[0].bottom <= nums[1].top || nums[1].bottom <= nums[0].top);
    return { ndb: ndbLabel(n), andong: ndbLabel(NAVAID_NDB.find(x => x.id === 'ANDONG')), n: nums.length, ov };
  });
  t.eq(lbl.ndb, 'NEUNGG 900', 'NDB 이름표에 주파수를 두 번 쓰지 않는다 (NEUNGG900 900 → NEUNGG 900)');
  t.eq(lbl.andong, 'ANDONG 963', '보통 NDB 는 그대로 식별부호 · 주파수');
  t.ok(lbl.n === 2 && !lbl.ov, '평행 활주로 번호(14L · 14R)가 겹치지 않는다');

  // ── ⑦ 방향 단추 ───────────────────────────────────────────────────
  const ori = await page.evaluate(() => {
    const b = document.getElementById('orient-btn');
    const a = { txt: b.textContent.trim(), svg: !!b.querySelector('svg.ic'), title: b.title };
    toggleMapOrient();
    const c = { txt: b.textContent.trim(), hdg: b.classList.contains('hdg-up'), title: b.title };
    toggleMapOrient();
    return { a, c };
  });
  t.ok(ori.a.txt === 'N↑' && ori.a.svg && /북쪽이 위/.test(ori.a.title), '방향 단추가 지금 상태를 그림 · 글로 보인다 (N↑)');
  t.ok(ori.c.txt === 'HDG↑' && ori.c.hdg && /진행 방향이 위/.test(ori.c.title), '누르면 HDG↑ — 모양도 바뀐다');
  const rot = await page.evaluate(() => {
    const wrap = document.getElementById('map-wrap');
    const tp = (x, y, id) => new Touch({ identifier: id, target: wrap, clientX: x, clientY: y });
    const ev = (type, list) => wrap.dispatchEvent(new TouchEvent(type, { touches: list, changedTouches: list, bubbles: true }));
    ev('touchstart', [tp(150, 400, 1), tp(250, 400, 2)]);
    ev('touchmove', [tp(160, 360, 1), tp(240, 440, 2)]);   // 약 40° 돌림
    const up = mapHdgUp;
    ev('touchend', []);
    if (mapHdgUp) toggleMapOrient();
    return up;
  });
  t.eq(rot, true, '두 손가락으로 돌리면 진행 방향 위(HDG↑)로');

  // ── ⑧ 버튼 줄 · 서랍 ─────────────────────────────────────────────
  const rail = await page.evaluate(() => {
    const vis = [...document.querySelectorAll('#map-lsk button')].filter(b => b.getBoundingClientRect().width).map(b => b.id);
    mapMoreToggle(true);
    const m = document.getElementById('map-more'), r = m.getBoundingClientRect(), R = document.getElementById('map-lsk').getBoundingClientRect();
    const inMore = [...m.querySelectorAll('button')].filter(b => b.getBoundingClientRect().width).map(b => b.id || b.textContent);
    // 서랍의 단추를 누르면 그 일을 하고 닫힌다
    document.getElementById('map-tcut-btn').click();
    return new Promise(res => setTimeout(() => {
      const r2 = { vis, inMore, open: m.classList.contains('open'), beside: r.left >= R.right, tcut: !document.getElementById('map-wrap').classList.contains('tcut-off'),
                   badge: (document.querySelector('#more-btn .more-n') || {}).textContent || '' };
      toggleTcut();
      res(r2);
    }, 50));
  });
  t.ok(rail.vis.length <= 8 && ['dto-btn', 'orient-btn', 'follow-btn', 'more-btn', 'nrst-btn'].every(id => rail.vis.includes(id)) && !rail.vis.includes('rec-btn') && !rail.vis.includes('pp-btn'),
    `버튼 줄은 자주 쓰는 것만 (${rail.vis.length}개 — ${rail.vis.join(',')})`);
  t.ok(['map-ruler-btn', 'map-tcut-btn', 'map-hold-btn', 'inhib-btn', 'layer-btn', 'layer-btn-3d', 'pp-btn', 'flight-start-btn'].every(id => rail.inMore.includes(id)) && !rail.inMore.includes('rec-btn') && rail.beside,
    '나머지는 ⋯ 서랍 — 버튼 줄 옆에 펼친다');
  t.ok(!rail.open && rail.tcut && rail.badge === '1', '서랍 단추를 누르면 그 일을 하고 닫힌다 · 켜 둔 것은 ⋯ 에 숫자로');

  // ── ⑩ D→ ─────────────────────────────────────────────────────────
  const dto = await page.evaluate(async () => {
    dtoOpen();
    const rows0 = [...document.querySelectorAll('#ui-sheet .dto-row b')].map(b => b.textContent);
    const q = document.getElementById('dto-q');
    q.value = 'osan'; q.dispatchEvent(new Event('input'));
    const rows1 = [...document.querySelectorAll('#ui-sheet .dto-row b')].map(b => b.textContent);
    // 계획에 있는 지점으로
    [...document.querySelectorAll('#ui-sheet .dto-row')].length;
    q.value = ''; q.dispatchEvent(new Event('input'));
    [...document.querySelectorAll('#ui-sheet .dto-row')].find(r => r.querySelector('b').textContent === 'RKSI').click();
    await new Promise(r => setTimeout(r, 50));
    const res = { rows0, rows1, awp: S.awp, live: S.dtoLive, n: S.wps.length, closed: !uiSheetIsOpen() };
    // 설명창의 큰 D→
    const html = _mapSymPopup({ title: 'X', color: '#000', name: 'ANDONG', lat: 36.5, lon: 128.7, extra: [{ label: 'D→ Direct-To', onclick: 'x()', fg: '#000', bg: '#fff' }] });
    res.pop = (html.match(/D→/g) || []).length;
    res.popBig = /class="pp-dto"/.test(html);
    return res;
  });
  t.ok(dto.rows0.includes('RKSS') && dto.rows0.includes('ILSAN') && dto.rows0.filter(x => /^RK/.test(x)).length >= 3,
    `D→ 시트 — 계획 지점 · 가까운 공항 (${dto.rows0.slice(0, 6).join(',')})`);
  t.ok(dto.rows1.length > 0, `찾아 고를 수도 있다 (osan → ${dto.rows1.slice(0, 3).join(',')})`);
  t.ok(dto.awp === 2 && dto.live && dto.n === 3 && dto.closed, '계획 지점을 고르면 그리로 곧장 · 계획에 또 넣지 않는다');
  t.ok(dto.pop === 1 && dto.popBig, '지도 설명창의 D→ 는 큰 단추 하나');
  await page.evaluate(p => eval(p), PLAN);

  // ── ⑪ 시트 ───────────────────────────────────────────────────────
  const sh = await page.evaluate(async () => {
    toggleAwyLayer();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const p = document.getElementById('awy-panel'), W = document.getElementById('map-wrap').getBoundingClientRect(), r = p.getBoundingClientRect();
    const R = document.getElementById('map-lsk').getBoundingClientRect();
    const a = { sheet: p.classList.contains('as-sheet'), bottom: Math.round(W.bottom - r.bottom), wide: Math.round(r.width), ww: Math.round(W.width),
                fromRail: Math.round(r.left - R.right), toRight: Math.round(W.right - r.right), tall: p.dataset.size === 'full' && r.height > W.height * 0.6 };
    // 손잡이를 끌어 내리면 닫힌다
    const o = (y) => ({ bubbles: true, clientX: r.left + r.width / 2, clientY: y, pointerId: 3 });
    p.dispatchEvent(new PointerEvent('pointerdown', o(r.top + 6)));
    p.dispatchEvent(new PointerEvent('pointermove', o(r.top + 50)));
    p.dispatchEvent(new PointerEvent('pointermove', o(r.top + 120)));
    p.dispatchEvent(new PointerEvent('pointerup', o(r.top + 120)));
    a.closed = !isMapPanelOpen('awy-panel') && !p.classList.contains('as-sheet');
    // 손잡이를 누르면 줄인다(INFO 는 처음부터 길게 열린다) · 다시 열면 또 길게
    toggleAwyLayer();
    await new Promise(r2 => requestAnimationFrame(() => requestAnimationFrame(r2)));
    const q = document.getElementById('awy-panel'), qr = q.getBoundingClientRect();
    const o2 = { bubbles: true, clientX: qr.left + 30, clientY: qr.top + 5, pointerId: 4 };
    q.dispatchEvent(new PointerEvent('pointerdown', o2)); q.dispatchEvent(new PointerEvent('pointerup', o2));
    a.half = q.dataset.size;
    toggleAwyLayer(); toggleAwyLayer();
    await new Promise(r3 => requestAnimationFrame(() => requestAnimationFrame(r3)));
    a.again = document.getElementById('awy-panel').dataset.size;
    toggleAwyLayer();
    return a;
  });
  t.ok(sh.sheet && sh.bottom <= 1 && sh.tall && sh.toRight <= 1 && sh.fromRail >= 0 && sh.fromRail <= 8,
    `지도 하위 창(INFO)은 아래에서 올라오는 시트 — 처음부터 길게 · 버튼 줄 오른쪽부터 끝까지 (${sh.wide}/${sh.ww}px)`);
  t.eq(sh.closed, true, '손잡이를 끌어 내리면 닫힌다');
  t.ok(sh.half === 'half' && sh.again === 'full', `손잡이를 누르면 줄이고, 다시 열면 또 길게 (${sh.half} · ${sh.again})`);

  // ── ⑬ 아이콘 ─────────────────────────────────────────────────────
  const ic = await page.evaluate(() => {
    _mapStatusTick();
    const st = document.getElementById('map-status');
    return { svg: st.querySelectorAll('svg.ic').length, emoji: /[\u{1F4E1}\u{1F50A}\u{1F507}\u{1F319}\u{1F4FB}]/u.test(st.textContent),
             conv: iconize('📡 ±5m').startsWith('<svg class="ic"') };
  });
  t.ok(ic.svg >= 1 && !ic.emoji && ic.conv, `상태 칩의 이모지는 선 아이콘으로 (${ic.svg}개)`);

  // ── ⑯ 글자 배율 ───────────────────────────────────────────────────
  const zs = await page.evaluate(() => {
    const h0 = document.getElementById('map-databar').getBoundingClientRect().height;
    uiScaleSet(1.3);
    const h1 = document.getElementById('map-databar').getBoundingClientRect().height;
    const st = localStorage.getItem('uiScale');
    uiScaleSet(1);
    return { h0, h1, st };
  });
  t.ok(zs.h1 > zs.h0 * 1.2 && zs.st === '1.3', `글자 크기 130% — 정보 줄이 ${Math.round(zs.h0)} → ${Math.round(zs.h1)}px · 기기에 남는다`);

  // ── ⑰ 경보 단계 · 확인 · 기록 ─────────────────────────────────────
  const al = await page.evaluate(async () => {
    const el = document.getElementById('terrain-alert');
    inhibTaws = true;                              // 지형 경보 계산이 덮어쓰지 않게
    el.className = 'on'; el.textContent = 'TERRAIN — 전방 지형 주의';
    alertStackTick();
    const a = { lv: el.dataset.lv, lvt: el.dataset.lvt, before: getComputedStyle(el, '::before').content, blink: getComputedStyle(el).animationName };
    const n0 = alertLog.length;
    el.click();
    a.ack = el.classList.contains('al-ack'); a.blinkAck = getComputedStyle(el).animationName;
    a.logged = alertLog.length >= 1 && alertLog[alertLog.length - 1].id === 'terrain-alert';
    el.click();                                     // 확인한 것을 다시 누르면 기록
    a.logOpen = uiSheetIsOpen('alog') && /TERRAIN/.test(document.getElementById('al-list').textContent);
    uiSheetClose();
    // 꺼졌다 다시 뜨면 새 경보 — 확인이 풀린다
    el.className = ''; alertStackTick(); el.className = 'on'; alertStackTick();
    a.reack = el.classList.contains('al-ack');
    a.n = alertLog.length - n0;
    el.className = ''; alertStackTick(); inhibTaws = false;
    a.stored = JSON.parse(localStorage.getItem('alertLog') || '[]').length;
    return a;
  });
  t.ok(al.lv === '0' && al.lvt === '경고' && /경고/.test(al.before) && al.blink !== 'none', `지형 경보는 '경고' 이름표 · 깜빡임 (${al.before})`);
  t.ok(al.ack && al.blinkAck === 'none', '누르면 확인 — 작아지고 깜빡임이 멎는다');
  t.ok(al.logged && al.logOpen, '뜬 경보는 기록에 남고, 확인한 것을 다시 누르면 기록이 열린다');
  t.ok(!al.reack && al.n === 1 && al.stored >= 2, '꺼졌다 다시 뜨면 새 경보(확인 풀림 · 기록 하나 더)');

  // ── ⑱ 비행 단계 ──────────────────────────────────────────────────
  const ph = await page.evaluate(() => {
    const out = [];
    phaseForce = true;
    const t0 = Date.now();
    S.spd = 5; flightPhase = null; phaseTick(t0);
    out.push(flightPhase);
    navGo('plan');
    S.spd = 90; phaseTick(t0 + 1000); out.push(flightPhase);           // 아직(10초를 채워야)
    phaseTick(t0 + 12000); out.push(flightPhase);
    const scr = _soloCurrent, fol = followMode;
    if (followMode) toggleFollow();
    // 목적지까지 8NM 안 → 접근
    S.lat = 37.50; S.lon = 126.50; S.awp = 2; updateNav();
    leafMap.setZoom(9, { animate: false });
    phaseTick(t0 + 13000); phaseTick(t0 + 24000);
    const app = flightPhase, z = leafMap.getZoom();
    databarRender(true);
    const cells = [...document.querySelectorAll('#map-databar .db-l')].map(e => e.textContent);
    phaseForce = false;
    return { out, scr, fol, app, z, cells };
  });
  t.ok(ph.out[0] === 'gnd' && ph.out[1] === 'gnd' && ph.out[2] === 'cru', `지상 → 10초 넘게 날면 순항 (${ph.out.join('→')})`);
  t.ok(ph.scr === 'map' && ph.fol, '이륙하면 지도 · 1인칭으로 돌아온다');
  t.ok(ph.app === 'app' && ph.z >= 12, `목적지 8NM 안이면 접근 — 지도를 키운다 (줌 ${ph.z})`);
  t.ok(ph.cells.includes('VS') && ph.cells.includes('DIS'), `접근 단계의 정보 줄 (${ph.cells.join(' ')})`);
  await page.evaluate(p => eval(p), PLAN);

  // ── ⑳ 마지막 화면 · 자리 표시 ─────────────────────────────────────
  const rs = await page.evaluate(() => {
    leafMap.setView([36.0, 128.0], 11, { animate: false });
    uiStateSave();
    const s = JSON.parse(localStorage.getItem('uiState'));
    leafMap.setView([37.5, 127.0], 8, { animate: false });
    localStorage.removeItem('flightSession');
    uiStateRestore();
    const c = leafMap.getCenter();
    return { saved: s.z === 11, z: leafMap.getZoom(), lat: +c.lat.toFixed(2), lon: +c.lng.toFixed(2),
             bg: getComputedStyle(document.getElementById('map')).backgroundImage, ld: !!document.getElementById('map-loading') };
  });
  t.ok(rs.saved && rs.z === 11 && rs.lat === 36 && rs.lon === 128, `다시 켜면 마지막 지도 축척 · 자리로 (${rs.z} · ${rs.lat},${rs.lon})`);
  t.ok(/gradient/.test(rs.bg) && rs.ld, '지도 조각을 받는 동안 격자 바탕 + 불러오는 중 표시');

  await page.setViewportSize({ width: 1400, height: 900 });
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.slice(0, 2).join(' / ')}`);
}
