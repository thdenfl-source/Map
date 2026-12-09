// NAV AUTO TUNE — GPS 위치로 NAV1(가까운 비행장 VOR) · NAV2(가까운 항로 VOR)를 저절로 맞춘다(16-navauto.js)
export const name = 'NAV AUTO TUNE';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => navGo('pfd'));
  await page.waitForTimeout(400);

  // ── 버튼 ─────────────────────────────────────────────────────────
  const btn = await page.evaluate(() => {
    const b = document.getElementById('nav-auto-btn');
    const bar = document.querySelector('#pfd-wrap .ctrl-bar, .ctrl-bar');
    const r = b.getBoundingClientRect(), R = bar.getBoundingClientRect();
    return { inBar: !!b.closest('.ctrl-bar'), txt: b.textContent, on: b.classList.contains('on'), def: navAutoOn,
             inside: r.left >= R.left - 1 && r.right <= R.right + 1 && r.height >= 30, overflow: b.scrollWidth > b.clientWidth + 1 };
  });
  t.ok(btn.inBar && /NAV AUTO TUNE/.test(btn.txt), `PFD 아래 조작부에 NAV AUTO TUNE 버튼 (${btn.txt})`);
  t.ok(btn.def && btn.on, '처음에는 켜져 있다(녹색)');
  t.ok(btn.inside && !btn.overflow, '조작부 안에 들어가고 글씨가 넘치지 않는다');

  // ── 고르기 ───────────────────────────────────────────────────────
  const pick = await page.evaluate(() => {
    const at = (lat, lon) => { S.lat = lat; S.lon = lon; const p = navAutoPick(); return [p.NAV1 && p.NAV1.v.id, p.NAV2 && p.NAV2.v.id]; };
    return { gimpo: at(37.56, 126.80), busan: at(35.18, 128.94), jeju: at(33.50, 126.50), sea: at(36.0, 124.6), far: at(30.0, 120.0),
             apt: ENR_VORS.find(v => v.id === at(37.56, 126.80)[0]).apt, enr: !ENR_VORS.find(v => v.id === at(37.56, 126.80)[1]).apt };
  });
  t.ok(pick.gimpo[0] === 'KIP' && pick.gimpo[1] === 'SEL', `김포 상공 — NAV1 김포 VOR · NAV2 안양 (${pick.gimpo})`);
  t.ok(pick.apt && pick.enr, 'NAV1 은 비행장 VOR · NAV2 는 항로 VOR');
  t.ok(pick.busan[1] === 'PSN' && pick.busan[0] && pick.busan[0] !== 'PSN', `부산 — NAV2 부산 VORTAC (${pick.busan})`);
  t.ok(pick.jeju[0] === 'YDM' && pick.jeju[1] === 'CJU', `제주 — NAV1 제주 VOR · NAV2 제주 VORTAC (${pick.jeju})`);
  t.ok(pick.sea[0] && pick.sea[1] && pick.sea[0] !== pick.sea[1], `비행장 VOR 이 40NM 밖이면 가까운 VOR 둘 (${pick.sea})`);
  t.ok(!pick.far[0] && !pick.far[1], '수신 범위(130NM) 밖이면 고르지 않는다');

  // ── 맞추기 · 오락가락하지 않기 ────────────────────────────────────
  const tune = await page.evaluate(() => {
    const out = {};
    navAutoForce = true; navAutoSet(true);
    S.lat = 37.56; S.lon = 126.80;
    setNavRadio('NAV1', '116.10', 'CJU'); setNavRadio('NAV2', '116.10', 'CJU');
    out.first = navAutoTick();
    out.r = [navRadios.NAV1.id, navRadios.NAV1.freq, navRadios.NAV2.id];
    out.again = navAutoTick().length;                         // 그대로면 바꾸지 않는다
    // 김포에서 조금(1NM) 움직여도 그대로
    S.lat = 37.575; out.small = navAutoTick().length;
    // 부산 가까이 가면 바뀐다
    S.lat = 35.18; S.lon = 128.94; out.busan = navAutoTick(); out.rb = [navRadios.NAV1.id, navRadios.NAV2.id];
    // 로컬라이저가 걸려 있으면(접근 중) 그 무선은 건드리지 않는다
    navRadios.NAV2.loc = true; S.lat = 37.56; S.lon = 126.80;
    out.locKeep = navAutoTick().filter(s => /NAV2/.test(s)).length; navRadios.NAV2.loc = false;
    return out;
  });
  t.ok(tune.first.length === 2 && tune.r[0] === 'KIP' && tune.r[1] === '113.6' && tune.r[2] === 'SEL', `켜면 NAV1 · NAV2 를 맞춘다 (${tune.first.join(' · ')})`);
  t.ok(tune.again === 0 && tune.small === 0, '같은 자리 · 조금 움직여서는 다시 맞추지 않는다');
  t.ok(tune.busan.length === 2 && tune.rb[1] === 'PSN', `멀리 가면 가까운 국으로 바뀐다 (${tune.rb})`);
  t.eq(tune.locKeep, 0, '로컬라이저가 걸린 무선은 건드리지 않는다');

  // ── PFD · CDU 가 따라오는가 ─────────────────────────────────────
  const sync = await page.evaluate(async () => {
    S.lat = 37.56; S.lon = 126.80; navAutoTick();
    setNavSrc('NAV1');
    const pfd = navIcao;
    navGo('cdu'); CDU_ACT.switchMode('NAVRADIO');
    await new Promise(r => setTimeout(r, 100));
    const cdu = document.getElementById('mainContentArea').textContent;
    setNavSrc('FMS');
    navAutoRender();
    return { pfd, cduKip: /113\.6/.test(cdu) && /KIP/.test(cdu), sub: document.getElementById('nav-auto-btn').textContent };
  });
  t.eq(sync.pfd, 'KIP', 'NAV1 소스로 보면 PFD 가 맞춘 국(KIP)을 쓴다');
  t.eq(sync.cduKip, true, 'CDU NAV 무선 화면의 NAV1 칸도 따라 바뀐다');
  t.ok(/KIP · SEL/.test(sync.sub), `버튼 아래에 맞춘 두 국 (${sync.sub})`);

  // ── 손으로 맞추면 물러난다 · 다시 켜기 · 기억 ──────────────────────
  const man = await page.evaluate(() => {
    const toasts = [], orig = uiToast;
    uiToast = (m, ...a) => { toasts.push(String(m)); return orig(m, ...a); };
    try {
      mapTuneNav('NAV1', '116.9', 'SOT');
      const r = { off: !navAutoOn, kept: navRadios.NAV1.id, stored: localStorage.getItem('navAutoTune'),
                  lit: document.getElementById('nav-auto-btn').classList.contains('on') };
      r.noTune = navAutoTick().length;                   // 꺼져 있으면 맞추지 않는다
      navAutoToggle();                                    // 다시 켜면 곧장 맞춘다
      r.on = navAutoOn; r.back = navRadios.NAV1.id;
      // 접근 절차가 맞추면 물러난다
      appAutoTune('RKSS', (typeof IFR_DB !== 'undefined' && IFR_DB.RKSS && (IFR_DB.RKSS.app || [])[0]) || { name: 'ILS RWY 32L' });
      r.appOff = !navAutoOn;
      r.toasts = toasts;
      return r;
    } finally { uiToast = orig; navAutoForce = false; navAutoSet(true); }
  });
  t.ok(man.off && man.kept === 'SOT' && man.stored === '0' && !man.lit, '손으로 튜닝하면 AUTO TUNE 이 꺼지고 고른 국이 남는다(기기에 기억)');
  t.eq(man.noTune, 0, '꺼져 있으면 맞추지 않는다');
  t.ok(man.on && man.back === 'KIP', '버튼을 다시 누르면 켜지며 곧장 가까운 국으로');
  t.eq(man.appOff, true, '접근 절차가 NAV 를 맞추면 AUTO TUNE 은 물러난다');
  t.ok(man.toasts.some(m => /수동 튜닝/.test(m)) && man.toasts.some(m => /자동 튜닝/.test(m)), '바꿀 때마다 알려 준다');

  // ── NAV 무선 화면 · 주파수 메모 · 스쿼크 메모 · 무선 흉내 정리 ─────────
  const rd = await page.evaluate(async () => {
    navGo('cdu'); CDU_ACT.switchMode('HOME');
    await new Promise(r => setTimeout(r, 50));
    const home = [...document.querySelectorAll('#mainContentArea [data-home]')].map(e => e.dataset.home);
    const header = !!document.querySelector('#cdu-wrap .header-grid, #h-com1-act, #top-xpdr-code');
    CDU_ACT.switchMode('NAVRADIO');
    await new Promise(r => setTimeout(r, 50));
    const t1 = document.getElementById('mainContentArea').textContent;
    comMemo = []; comMemoAdd('118.1', '김포 TWR'); comMemoAdd('119.1', '서울 APP'); comMemoAdd('118.1', '김포 TWR');
    const order = comMemo.map(m => m.f).join(',');
    const bad = comMemoAdd('abc');
    const stored = JSON.parse(localStorage.getItem('comMemo') || '[]').length;
    const keepP = uiPrompt; uiPrompt = async () => '2345'; await squawkSet(); uiPrompt = async () => '8888'; await squawkSet(); uiPrompt = keepP;
    const t2 = document.getElementById('mainContentArea').textContent;
    // 비행장 정보의 초록(COM) 주파수 → 메모
    switchMode('AIRFIELD'); CDU_ACT.openAirfield(0); CDU_ACT.afldPick('121.9', 'COM');
    const afld = comMemo[0].f;
    // 없어진 옛 화면 이름(AUDIO 등)은 빈 화면 대신 홈으로
    switchMode('AUDIO'); const audio = window.currentMode;
    const gone = ['PERF', 'INTERCOM', 'XPDR_MODE', 'SELCAL_INPUT', 'HF_CONTROL'].map(m => { switchMode(m); return (document.getElementById('mainContentArea').textContent || '').trim().length; });
    return { home, header, t1, order, bad, stored, t2, afld, audio, gone, sq: squawkMemo,
             noPerf: typeof calculatePerformance === 'undefined' && !home.includes('perf') };
  });
  t.ok(!rd.header, 'CDU 맨 위 무선 칸(COM · MIC · XPDR)이 없다');
  t.ok(rd.home.includes('navradio') && rd.home.includes('proc') && rd.noPerf, `홈: NAV 무선 칸 · PROC 유지 · 성능(PERF) 없음 (${rd.home.join(',')})`);
  t.ok(/NAV AUTO TUNE/.test(rd.t1) && /NAV1/.test(rd.t1) && /NAV2/.test(rd.t1) && /주파수 메모/.test(rd.t1) && /스쿼크/.test(rd.t1), 'NAV 무선 화면 — 자동 튜닝 · NAV1/2 · 주파수 메모 · 스쿼크 메모');
  t.ok(rd.order === '118.1,119.1' && rd.bad === false && rd.stored === 2, `주파수 메모 — 같은 주파수는 앞으로 · 잘못된 값은 안 받는다 (${rd.order})`);
  t.ok(rd.sq === '2345' && /2345/.test(rd.t2), '스쿼크 메모 — 0~7 네 자리만(8888 은 안 받는다)');
  t.eq(rd.afld, '121.9', '비행장 정보의 COM 주파수를 누르면 주파수 메모에');
  t.eq(rd.audio, 'HOME', '없어진 옛 화면 이름(AUDIO)은 빈 화면 대신 홈으로');

  // ── GPS 가 없으면(시뮬 · 자동 검사) 저절로 돌지 않는다 ────────────
  const idle = await page.evaluate(() => { navAutoForce = false; return { active: navAutoActive(), n: navAutoTick().length }; });
  t.ok(!idle.active && idle.n === 0, 'GPS 위치가 없으면 저절로 바꾸지 않는다');

  await page.setViewportSize({ width: 1400, height: 900 });
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.slice(0, 2).join(' / ')}`);
}
