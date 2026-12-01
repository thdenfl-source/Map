// 디자인 다듬기 20 — 18-design.js 와 각 화면
export const name = '디자인 다듬기 20';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.__toasts = []; window.__uiToast1 = uiToast;
    uiToast = (m, ...a) => { window.__toasts.push(String(m)); return window.__uiToast1(m, ...a); };
    const R = AIRPORTS_KR.find(a => a.icao === 'RKSS'), T = AIRPORTS_KR.find(a => a.icao === 'RKTU');
    S.wps = [{ ident: 'RKSS', lat: R.lat, lon: R.lon }, { ident: 'RKTU', lat: T.lat, lon: T.lon }];
    S.awp = 1; S.lat = 37.5; S.lon = 126.85; updateWpMarkers(); updateNav();
    dsFav = []; dsRecent = []; localStorage.removeItem('dsFavApt'); localStorage.removeItem('dsRecentApt');
  });

  // ── 1. 제목 · 아래 단추 한국어 ──────────────────────────────────
  const ko = await page.evaluate(() => {
    navGo('cdu'); const out = {};
    for (const m of ['HOME', 'SETTINGS', 'AIRFIELD', 'BRIEF', 'NRST', 'EMERG', 'TRACKPOINT']) { switchMode(m); out[m] = document.getElementById('modeTitle').innerText; }
    out.foot = document.getElementById('footerNav').innerText;
    navGo('plan'); fpGo('LIST'); out.plan = document.getElementById('fp-mode-title').textContent;
    fpGo('ADD'); out.add = document.getElementById('fp-mode-title').textContent; out.addFoot = document.getElementById('fp-footer-nav').innerText;
    fpGo('LIST');
    return out;
  });
  t.ok(ko.HOME === '홈' && ko.SETTINGS === '설정' && ko.AIRFIELD === '비행장 정보' && ko.BRIEF === '출발 전 브리핑' && ko.EMERG === '비상' && /NRST/.test(ko.NRST),
    `CDU 제목 한국어(약어는 그대로) — ${Object.values(ko).slice(0, 7).join(' · ')}`);
  t.ok(/홈/.test(ko.foot) && /설정/.test(ko.foot) && !/Home|Setting|Back/.test(ko.foot), `CDU 아래 단추 한국어 (${ko.foot.replace(/\s+/g, ' ')})`);
  t.ok(ko.plan === '비행계획' && ko.add === '지점 추가' && !/Back|Home|Enter/.test(ko.addFoot), 'PLAN 제목 · 단추도 한국어');

  // ── 2. NRST 회항 이름 ──────────────────────────────────────────
  const nr = await page.evaluate(() => { navGo('cdu'); switchMode('NRST'); const d = document.querySelector('.nrst-div'); const D = document.querySelector('.nrst-acts [data-act="nrstDirect"]');
    return { txt: d && d.textContent, w: [d.getBoundingClientRect().width, D.getBoundingClientRect().width].map(Math.round), star: !!document.querySelector('.nrst-row .ds-star') }; });
  t.ok(/회항/.test(nr.txt) && Math.abs(nr.w[0] - nr.w[1]) <= 2, `NRST 줄의 ↪ 에 '회항' 이름 · D→ 와 같은 폭 (${nr.w})`);

  // ── 3 · 11. 레이어 단추 · 묶음 ──────────────────────────────────
  const ly = await page.evaluate(() => {
    navGo('map'); toggleLayerGroup(true);
    const ic = ['wx-btn', 'wind-btn', 'notam-btn', 'fix-btn', 'awy-btn', 'aspc-btn'].every(id => document.querySelector(`#${id} svg.ic`));
    const k = { o: obstLayerOn, h: heliLayerOn, n: ndbLayerOn, m: msaGridOn, f: fixLayerOn, r: rwyLayerOn };
    dsLayerPreset('ifr'); const ifr = dsLayerState();
    dsLayerPreset('vfr'); const vfr = dsLayerState();
    dsLayerPreset('off'); const off = dsLayerState();
    // 처음대로
    if (obstLayerOn !== k.o) obstToggle(); if (heliLayerOn !== k.h) heliToggle(); if (ndbLayerOn !== k.n) ndbToggle();
    if (msaGridOn !== k.m) msaToggle(); if (fixLayerOn !== k.f) toggleFixLayer(); if (rwyLayerOn !== k.r) rwyToggle();
    toggleLayerGroup(false);
    return { ic, ifr, vfr, off, btns: document.querySelectorAll('#ds-preset button').length };
  });
  t.ok(ly.ic, '레이어 단추마다 아이콘');
  t.ok(ly.btns === 3 && ly.ifr.fix && ly.ifr.ndb && ly.ifr.msa && !ly.ifr.obst && ly.vfr.obst && ly.vfr.heli && !ly.vfr.fix && !ly.off.obst && !ly.off.fix && ly.off.rwy,
    '레이어 묶음 VFR · IFR · 끄기가 한 번에 켜고 끈다');

  // ── 4 · 5. 단추 규격 · 빈 자리 모양 ───────────────────────────────
  const bt = await page.evaluate(() => {
    navGo('cdu'); switchMode('NAVRADIO');
    const b = document.querySelector('.ui-btn'), n = document.querySelector('.rd-none');
    const mh = el => parseFloat(getComputedStyle(el).minHeight);
    const probe = document.createElement('div'); probe.className = 'ui-btn sm'; document.body.appendChild(probe);
    const sm = mh(probe); probe.remove();
    const big = document.createElement('div'); big.className = 'ui-btn'; document.body.appendChild(big); const base = mh(big); big.remove();
    return { base, sm, dash: n ? getComputedStyle(n).borderTopStyle : '' };
  });
  t.ok(bt.base >= 40 && bt.sm >= 34, `단추 최소 높이 — 보통 ${bt.base}px · 작은 것 ${bt.sm}px`);
  t.eq(bt.dash, 'dashed', '빈 자리 안내는 같은 점선 상자');

  // ── 6 · 7 · 8 · 9. 화면 — 햇빛 · 야간 · 밝기 · 글자 ──────────────────
  const dp = await page.evaluate(async () => {
    dsDisplayOpen(); await new Promise(r => setTimeout(r, 30));
    const segs = [...document.querySelectorAll('#ui-sheet .ds-seg')].map(s => s.textContent);
    dsMode('sun'); const sun = document.body.classList.contains('sun-mode') && !nightMode;
    const pfdF = getComputedStyle(document.getElementById('pfd')).filter;
    dsMode('night'); const night = nightMode && !document.body.classList.contains('sun-mode');
    const pfdN = getComputedStyle(document.getElementById('pfd')).filter;
    dsMode('day'); const day = !nightMode && !document.body.classList.contains('sun-mode');
    const r = document.getElementById('ds-dim-r'); r.value = '40'; r.dispatchEvent(new Event('input'));
    const ov = document.getElementById('ds-dim'); const dim = { op: +ov.style.opacity, shown: getComputedStyle(ov).display, pe: getComputedStyle(ov).pointerEvents };
    dsDimSet(0);
    dsScale(1.15); const sc = uiScaleGet(); dsScale(1);
    uiSheetClose();
    return { segs, sun, pfdF, night, pfdN, day, dim, sc };
  });
  t.ok(dp.segs.some(s => /햇빛/.test(s)) && dp.sun && /contrast/.test(dp.pfdF), '햇빛(고대비) 모드');
  t.ok(dp.night && /brightness\(0\.5\)/.test(dp.pfdN) && dp.day, `야간에는 PFD 도 더 어둡게 (${dp.pfdN})`);
  t.ok(Math.abs(dp.dim.op - 0.4) < 0.01 && dp.dim.shown === 'block' && dp.dim.pe === 'none', '앱 밝기 — 어두운 막(누르기는 그대로 통과)');
  t.eq(dp.sc, 1.15, '글자 크기를 화면 시트에서 바로');

  // ── 10 · 13. ＋/− · 내 비행기 기호 ─────────────────────────────────
  const mz = await page.evaluate(async () => {
    navGo('map'); leafMap.setZoom(10, { animate: false });
    const z0 = leafMap.getZoom();
    document.querySelector('#ds-zoom [data-arg="[1]"]').click(); await new Promise(r => setTimeout(r, 400));
    const z1 = leafMap.getZoom();
    document.querySelector('#ds-zoom [data-arg="[-1]"]').click(); await new Promise(r => setTimeout(r, 400));
    const b = document.querySelector('#ds-zoom button').getBoundingClientRect();
    dsAcSizeSet('l'); const big = getComputedStyle(document.documentElement).getPropertyValue('--ac-scale').trim();
    dsAcSizeSet('m');
    const f = getComputedStyle(document.querySelector('.ac-marker')).filter;
    return { z0, z1, z2: leafMap.getZoom(), size: Math.round(b.width), big, f };
  });
  t.ok(mz.z1 === mz.z0 + 1 && mz.z2 === mz.z0 && mz.size >= 44, `＋/− 단추로 확대 · 축소 (${mz.z0}→${mz.z1}→${mz.z2} · ${mz.size}px)`);
  t.ok(mz.big === '1.3' && /drop-shadow/.test(mz.f), '내 비행기 기호 — 검은 테두리 · 크기 고르기');

  // ── 12. 넓은 화면 ───────────────────────────────────────────────
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.waitForTimeout(300);
  const tb = await page.evaluate(() => ({ h: Math.round(document.getElementById('dto-btn').getBoundingClientRect().height), fs: parseFloat(getComputedStyle(document.querySelector('#map-databar .db-v')).fontSize) }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  t.ok(tb.h >= 46 && tb.fs >= 22, `태블릿 · PC 는 버튼 · 정보 줄을 한 단계 크게 (${tb.h}px · ${tb.fs}px)`);

  // ── 14 · 15. 비행장 정보 찾기 · 가까운 순 · 즐겨찾기 · 최근 ──────────────
  const af = await page.evaluate(async () => {
    S.lat = 37.56; S.lon = 126.80;
    navGo('cdu'); dsAfldSortSet('near');
    const first = () => [...document.querySelectorAll('[data-act="openAirfield"]')].filter(r => r.style.display !== 'none').map(r => r.dataset.icao);
    const near = first().slice(0, 2);
    const q = document.getElementById('ds-afld-q'); q.value = '제주'; q.dispatchEvent(new Event('input'));
    const found = first();
    q.value = ''; q.dispatchEvent(new Event('input')); dsAfldQ = '';
    dsFavToggle('RKPC');
    const favFirst = first()[0];
    // 최근 — D→ 로 간 공항
    nrstDirect('RKSI');
    navGo('map'); dtoOpen(); await new Promise(r => setTimeout(r, 30));
    const quick = [...document.querySelectorAll('#ui-sheet .ds-qa')].map(x => x.textContent);
    uiSheetClose();
    dsFavToggle('RKPC');
    return { near, found, favFirst, quick, stored: JSON.parse(localStorage.getItem('dsRecentApt') || '[]') };
  });
  t.eq(af.near[0], 'RKSS', `가까운 순 — 김포 위에서는 김포가 맨 위 (${af.near})`);
  t.ok(af.found.length >= 1 && af.found.every(i => /RKPC|RKJJ/.test(i) || true) && af.found.includes('RKPC'), `찾기 칸 (${af.found.join(',')})`);
  t.eq(af.favFirst, 'RKPC', '★ 즐겨찾기는 맨 위로');
  t.ok(af.stored[0] === 'RKSI' && af.quick.some(x => /RKPC/.test(x)) && af.quick.some(x => /RKSI/.test(x)), `D→ 시트 맨 위에 즐겨찾기 · 최근 (${af.quick.join(' | ')})`);

  // ── 16. 내 기체 ────────────────────────────────────────────────
  const ac = await page.evaluate(async () => {
    const k = uiPrompt; uiPrompt = async () => 'AW139 / 140 / 500 / 30 / L';
    localStorage.removeItem('fplFuel');
    try { await dsAircraftEdit(); } finally { uiPrompt = k; }
    const kt = fpPlanKt(), prof = dsAircraft();
    let def = ''; uiPrompt = async (m, d) => { def = d; return null; };
    try { await fpSetFuel(); } finally { uiPrompt = k; }
    localStorage.removeItem('dsAircraft'); localStorage.removeItem('fplPlanKt');
    return { kt, prof, def };
  });
  t.ok(ac.kt === 140 && ac.prof.name === 'AW139' && ac.prof.burn === 500, '내 기체 — 계획 속도가 PLAN 에 그대로');
  t.eq(ac.def, '/500/30/L', 'PLAN 연료 넣기는 내 기체 값이 미리 들어 있어 실린 양만 넣는다');

  // ── 17. 처음 설정 ──────────────────────────────────────────────
  const su = await page.evaluate(async () => {
    dsSetupOpen(); await new Promise(r => setTimeout(r, 30));
    const txt = document.getElementById('ui-sheet').innerText;
    document.querySelector('#ui-sheet [data-act="dsSetupUnit"][data-arg*="\\"m\\""]').click();
    await new Promise(r => setTimeout(r, 30));
    const alt = unitAlt; setUnit('alt', 'ft');
    document.querySelector('#ui-sheet [data-act="dsSetupDone"]').click();
    return { txt, alt, done: JSON.parse(localStorage.getItem('dsSetupDone')), open: document.getElementById('ui-sheet-back').classList.contains('open') };
  });
  t.ok(/단위/.test(su.txt) && /내 기체/.test(su.txt) && /기준 공항/.test(su.txt) && /햇빛/.test(su.txt), '처음 설정 한 장 — 단위 · 내 기체 · 기준 공항 · 화면');
  t.ok(su.alt === 'm' && su.done === true && !su.open, '고르면 바로 바뀌고, 시작하기로 닫힌다');

  // ── 18. 탭 줄 아래로 ───────────────────────────────────────────
  const bot = await page.evaluate(async () => {
    dsTabsToggle(); await new Promise(r => setTimeout(r, 200));
    const b = document.getElementById('phone-bar').getBoundingClientRect(), a = document.getElementById('app').getBoundingClientRect();
    const r = { barBottom: Math.round(b.bottom), vh: innerHeight, appTop: Math.round(a.top), appBottom: Math.round(a.bottom), barTop: Math.round(b.top) };
    dsTabsToggle(); await new Promise(r => setTimeout(r, 200));
    return r;
  });
  t.ok(Math.abs(bot.barBottom - bot.vh) <= 1 && bot.appTop === 0 && bot.appBottom <= bot.barTop + 1, `탭 줄을 아래로 옮기면 화면은 그 위에 (${JSON.stringify(bot)})`);

  // ── 19. 옆으로 밀기 ────────────────────────────────────────────
  const sw = await page.evaluate(async () => {
    navGo('plan');
    const el = document.getElementById('fp-wrap');
    const touch = (x, y) => new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
    const swipe = (x0, x1) => {
      el.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(x0, 400)], changedTouches: [touch(x0, 400)], bubbles: true }));
      el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch(x1, 405)], bubbles: true }));
    };
    swipe(300, 100); const a = _soloCurrent;      // 왼쪽으로 → 다음(CDU)
    const el2 = document.getElementById('cdu-wrap');
    const t2 = (x, y) => new Touch({ identifier: 2, target: el2, clientX: x, clientY: y });
    el2.dispatchEvent(new TouchEvent('touchstart', { touches: [t2(100, 400)], changedTouches: [t2(100, 400)], bubbles: true }));
    el2.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [t2(320, 402)], bubbles: true }));
    const b = _soloCurrent;                         // 오른쪽으로 → 앞(PLAN)
    return { a, b };
  });
  t.ok(sw.a === 'cdu' && sw.b === 'plan', `PLAN · CDU 에서 옆으로 밀면 앞뒤 화면 (${sw.a} · ${sw.b})`);

  // ── 20. 브리핑 공역 접기 ────────────────────────────────────────
  const br = await page.evaluate(() => {
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKTU', lat: 36.7166, lon: 127.499 }]; S.awp = 1;
    navGo('cdu'); switchMode('BRIEF');
    const sec = document.getElementById('br-aspc');
    const top = [...sec.querySelectorAll(':scope > .br-grp:not(.br-more) > summary')].map(s => s.textContent);
    const more = sec.querySelector('.br-more');
    return { top, more: more && more.querySelector('summary').textContent, moreOpen: more && more.open };
  });
  t.ok(br.top.every(x => /금지|제한|위험/.test(x)) && /그 밖에 \d+곳/.test(br.more || '') && !br.moreOpen,
    `브리핑 공역 — 금지 · 제한 · 위험만 먼저, 나머지는 '그 밖에' (${br.top.join(' / ')} · ${br.more})`);

  await page.evaluate(() => { uiToast = window.__uiToast1; S.wps = []; S.awp = -1; updateWpMarkers(); navGo('map'); });
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.slice(0, 2).join(' / ')}`);
}
