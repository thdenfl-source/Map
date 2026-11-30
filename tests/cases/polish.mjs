// 화면 다듬기 10가지 — 상태 칩 접기 · 경보 띠 2개 · 송전선 기호 · MSA 강조 · 범례 ·
// 접근 카드 접기 · 브리핑 요약 · NRST 줄 · T-CUT 전환 · Setting 묶음/제목 통일
export const name = '화면 다듬기(칩·경보·범례·설정)';

const MOCK = `(() => {
  const v = 100 + 32768; const R = Math.floor(v / 256), G = Math.floor(v - R * 256);
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d'); x.fillStyle = 'rgb(' + R + ',' + G + ',0)'; x.fillRect(0, 0, 256, 256);
  const blobP = new Promise(res => c.toBlob(res, 'image/png'));
  window.fetch = (u, o) => {
    if (String(u).includes('terrarium')) return blobP.then(b => ({ ok: true, blob: async () => b }));
    if (String(u).includes('interpreter')) {
      const q = decodeURIComponent(o.body.slice(5));
      if (q.includes('helipad')) return Promise.resolve({ ok: true, json: async () => ({ elements: [] }) });
      return Promise.resolve({ ok: true, json: async () => ({ elements: [
        { type: 'way', id: 10, tags: { power: 'line', voltage: '154000' }, geometry: [{ lat: 37.53, lon: 126.98 }, { lat: 37.531, lon: 127.0 }, { lat: 37.532, lon: 127.02 }] },
        { type: 'way', id: 20, tags: { aerialway: 'cable_car' }, geometry: [{ lat: 37.51, lon: 126.99 }, { lat: 37.515, lon: 127.01 }] } ] }) });
    }
    return Promise.reject(new Error('blocked'));
  };
})()`;

export async function run(page, t) {
  await page.evaluate(m => eval(m), MOCK);

  // ── 1. 상태 칩 — 중요한 3개 + '⋯ +n' ────────────────────────────────
  const ch = await page.evaluate(async () => {
    setSolo('map');
    const html = ['<span class="st-chip ok" title="GPS 위치 정확도">📡 ±8m</span>', '<span class="st-chip" title="일몰">🌅 18:10</span>',
      '<span class="st-chip warn" title="이 칸의 최저 안전 고도">MSA 1,800</span>', '<span class="st-chip" title="x — 누르면 COM1 대기 주파수로">📻 김포 TWR 118.1</span>',
      '<span class="st-chip" data-act="voiceToggle">🔊</span>'].join('');
    const c = mapStatusCompact(html, 3);
    const box = document.createElement('div'); box.innerHTML = c;
    const shown = [...box.children].map(x => x.textContent);
    mapStatusMore(); const ex = mapStatusCompact(html, 3); mapStatusMore();
    // 실제 화면: 칩이 넘치면 접히고, 경보 띠는 칩 아래로
    gpsMode = true; lastGpsMs = Date.now(); _gpsLastAcc = 8; S.running = false;
    if (!msaGridOn) msaToggle();
    _mapStatusTick();
    const st = document.getElementById('map-status'), al = document.getElementById('alert-stack');
    const r = { shown, exN: (ex.match(/st-chip/g) || []).length, more: !!st.querySelector('.st-chip.more') || st.children.length <= 3,
      below: al.getBoundingClientRect().top >= st.getBoundingClientRect().bottom };
    msaToggle(); gpsMode = false;
    return r;
  });
  t.eq(ch.shown.length, 4, `3개만 보이고 '⋯ +n' 하나 (${ch.shown.join(' | ')})`);
  t.ok(ch.shown.includes('MSA 1,800') && ch.shown.includes('📡 ±8m') && !ch.shown.includes('🔊'), '주황 칩 · GPS 가 먼저, 음성은 접힌다');
  t.eq(ch.shown[3], '⋯ +2', '접힌 개수를 적는다');
  t.eq(ch.exN, 6, '누르면 모두 펼치고 ▴ 로 접는다');
  t.ok(ch.below, '경보 띠는 칩 아래에 선다');

  // ── 3. 송전선 — 실선 + 철탑 눈금, 삭도 — 굵은 점 ─────────────────────
  const pl = await page.evaluate(async () => {
    hzReset();
    S.lat = 37.52; S.lon = 127.0;
    leafMap.setView([37.52, 127.0], 13, { animate: false });
    hzRequestTick();
    await new Promise(r => setTimeout(r, 1500));
    hzDraw();
    const p = document.querySelector('path.hz-power'), a = document.querySelector('path.hz-aerial');
    return { pDash: p && p.getAttribute('stroke-dasharray'), aDash: a && a.getAttribute('stroke-dasharray'), aCap: a && a.getAttribute('stroke-linecap'),
      ticks: document.querySelectorAll('.pl-tick').length, rot: document.querySelector('.pl-tick')?.style.transform || '',
      route: routeLine.options.dashArray };
  });
  t.ok(pl.pDash === null && pl.route === '8 5', `송전선은 실선 — 항로선(점선 8 5)과 다르다 (${pl.pDash})`);
  t.ok(pl.ticks === 3 && /rotate\(\d+deg\)/.test(pl.rot), `철탑 자리마다 선 방향으로 'ㅅ' 눈금 (${pl.ticks}개 · ${pl.rot})`);
  t.ok(pl.aDash === '0.1 7' && pl.aCap === 'round', '삭도는 굵은 둥근 점');

  // ── 4. MSA — 기체·경로 곁만 진하게 ───────────────────────────────────
  const ms = await page.evaluate(async () => {
    S.wps = []; S.awp = -1; updateWpMarkers();
    S.lat = 37.52; S.lon = 127.0; S.alt = 1500; gpsMode = true; lastGpsMs = Date.now();
    leafMap.setView([37.52, 127.0], 10, { animate: false });   // 넓은 검사 창(1400px)은 줌 9 에서 400칸을 넘어 그리지 않는다
    if (!msaGridOn) msaToggle();
    msaCell(37.52, 127.0);
    await new Promise(r => setTimeout(r, 1500));
    msaDraw();
    const all = [...document.querySelectorAll('.msa-lbl')];
    const r = { n: all.length, dim: all.filter(e => e.classList.contains('dim')).length,
      hi: all.filter(e => e.classList.contains('hi')).length, low: all.filter(e => e.classList.contains('low')).length };
    msaToggle(); gpsMode = false;
    return r;
  });
  t.ok(ms.dim > 0 && ms.dim < ms.n, `먼 칸은 옅게 (${ms.dim}/${ms.n})`);
  t.ok(ms.low === 1 && ms.hi > 0, `지금 칸이 높으면 빨강 · 둘레의 높은 칸은 주황 (${ms.low} · ${ms.hi})`);

  // ── 5. 범례 ────────────────────────────────────────────────────────
  const lg = await page.evaluate(async () => {
    toggleLayerGroup(true);
    try { toggleAwyLayer(); } catch (e) { }
    await new Promise(r => setTimeout(r, 200));
    const btn = document.querySelector('#awy-panel [data-act="legendOpen"]');
    (btn || document.body).click();
    if (!btn) legendOpen();
    await new Promise(r => setTimeout(r, 50));
    const sh = document.getElementById('legend-sheet');
    const r = { btn: !!btn, open: document.getElementById('legend-back').classList.contains('open'), txt: sh.innerText };
    document.querySelector('#legend-sheet [data-act="legendClose"]').click();
    r.closed = !document.getElementById('legend-back').classList.contains('open');
    try { toggleAwyLayer(); } catch (e) { }
    return r;
  });
  t.ok(lg.btn, '레이어 패널에 🔣 지도 기호 보기');
  t.ok(lg.open && /송전선/.test(lg.txt) && /삭도/.test(lg.txt) && /헬기장/.test(lg.txt) && /MSA/.test(lg.txt) && /경고/.test(lg.txt) && /주의/.test(lg.txt), '범례 한 장 — 기호와 경보 색');
  t.ok(lg.closed, '✕ 로 닫는다');

  // ── 6. 접근 카드 — 접기 ────────────────────────────────────────────
  const ap = await page.evaluate(async () => {
    S.wps = [{ ident: 'RKPC', lat: 33.51, lon: 126.49 }, { ident: 'RKSS', lat: 37.5583, lon: 126.7906 }]; S.awp = 1;
    gpsMode = true; lastGpsMs = Date.now(); S.spd = 90; S.lat = 37.5583 - 8 / 60; S.lon = 126.7906; _apprShown = '';
    apprTick();
    const el = document.getElementById('appr-card');
    const h0 = el.getBoundingClientRect().height;
    apprMini();
    const h1 = el.getBoundingClientRect().height, mini = el.innerText;
    el.querySelector('.ap-mini').click();
    const r = { h0, h1, mini, back: !el.classList.contains('mini') };
    apprClose(); gpsMode = false;
    return r;
  });
  t.ok(ap.h1 < ap.h0 / 2 && /RKSS/.test(ap.mini) && /TWR 118\.1/.test(ap.mini), `잠시 뒤 한 줄 칩으로 접힌다 (${Math.round(ap.h0)} → ${Math.round(ap.h1)}px · ${ap.mini.trim()})`);
  t.ok(ap.back, '누르면 다시 펼친다');

  // ── 7. 브리핑 — 한눈 요약 ───────────────────────────────────────────
  const br = await page.evaluate(() => {
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKTU', lat: 36.7166, lon: 127.499 }]; S.awp = 1;
    _fpWx.RKSS = Object.assign({ raw: 'RKSS 010000Z 32025G35KT 3000 BR BKN008', t: Date.now() }, metarParse('RKSS 010000Z 32025G35KT 3000 BR BKN008'));
    setSolo('cdu'); switchMode('BRIEF');
    const a = document.getElementById('mainContentArea');
    const cells = [...a.querySelectorAll('.br-cell')].map(c => c.querySelector('b').textContent + ':' + c.className.match(/lv-(\w+)/)[1]);
    const grp = [...a.querySelectorAll('#br-aspc .br-grp > summary')].map(x => x.textContent);
    const wxOpen = a.querySelector('#br-wx').open, aspcOpen = a.querySelector('#br-aspc').open;
    return { cells, grp, wxOpen, aspcOpen, title: document.getElementById('modeTitle').innerText };
  });
  t.eq(br.cells.map(c => c.split(':')[0]).join(' '), '기상 연료 일몰 공역 장애물', '맨 위 다섯 칸 요약');
  t.ok(br.cells.includes('기상:bad') && br.cells.includes('연료:none'), `미달은 빨강 · 입력 전은 회색 (${br.cells.join(' ')})`);
  t.ok(br.wxOpen, '문제 있는 묶음은 펼쳐 둔다');
  t.ok(br.grp.length >= 2 && br.grp.some(g => /관제권 \d+/.test(g)), `공역은 종류별로 묶는다 (${br.grp.join(' / ')})`);
  t.eq(br.title, 'Preflight Briefing', '화면 제목은 영어로 통일');

  // ── 8. NRST — 단추는 오른쪽 세로, 정보는 두 줄까지 ────────────────────
  const nr = await page.evaluate(() => {
    S.lat = 37.5; S.lon = 126.9; switchMode('NRST');
    const row = document.querySelector('#mainContentArea .nrst-row');
    const acts = row.querySelector('.nrst-acts');
    const bs = [...acts.children].map(b => b.getBoundingClientRect());
    const sub = row.querySelector('.nrst-sub');
    return { n: acts.children.length, stacked: bs.length === 2 && bs[1].top >= bs[0].bottom - 1,
      clamp: getComputedStyle(sub).webkitLineClamp, ell: sub.scrollWidth <= sub.clientWidth + 1,
      first: parseFloat(getComputedStyle(row.querySelector('.nrst-id')).fontSize) };
  });
  t.ok(nr.n === 2 && nr.stacked, '↪ 회항 · D→ 를 오른쪽에 세로로');
  t.ok(nr.clamp === '2' && nr.ell, '정보 줄은 두 줄까지 — 옆으로 잘리지 않는다');
  t.ok(nr.first >= 15, `가장 가까운 곳은 크게 (${nr.first}px)`);

  // ── 9. T-CUT 축 글자 ───────────────────────────────────────────────
  const tc = await page.evaluate(() => {
    const seg = document.getElementById('tcut-seg');
    return { seg: !!seg && seg.children.length === 2, fs: parseFloat(getComputedStyle(document.getElementById('tcut-title')).fontSize),
             btnFs: parseFloat(getComputedStyle(seg.children[0]).fontSize) };
  });
  t.ok(tc.seg && tc.fs >= 11 && tc.btnFs >= 11, 'T-CUT [전방 | 경로] 단추 · 글자 11px');

  // ── 10. Setting 묶음 ───────────────────────────────────────────────
  const st = await page.evaluate(() => {
    localStorage.removeItem('setShut');
    switchMode('SETTINGS');
    const a = document.getElementById('mainContentArea');
    const grps = [...a.querySelectorAll('.set-grp .set-gh span')].map(x => x.textContent);
    const where = (txt) => { const el = [...a.querySelectorAll('.set-grp')].find(g => g.innerText.includes(txt)); return el && el.dataset.grp; };
    const pos = { night: where('야간 모드'), obst: where('장애물 · 송전선 경고'), mins: where('개인 최저 기상'), turns: where('선회를 그린 항로선'),
                  ft: where('이·착륙 자동 기록'), diag: where('진단 기록'), backup: where('전체 백업'), legend: where('지도 기호 보기') };
    a.querySelector('.set-grp[data-grp="app"] .set-gh').click();
    const shut = document.querySelector('.set-grp[data-grp="app"]').classList.contains('shut');
    const kept = JSON.parse(localStorage.getItem('setShut') || '{}').app === true;
    document.querySelector('.set-grp[data-grp="app"] .set-gh').click();
    return { grps, pos, shut, kept, open: !document.querySelector('.set-grp[data-grp="app"]').classList.contains('shut') };
  });
  t.eq(st.grps.join(' · '), '표시 · 경보 · 항법 보조 · 기록 · 앱 · 오프라인', '다섯 묶음');
  t.ok(st.pos.night === 'display' && st.pos.legend === 'display' && st.pos.obst === 'alert' && st.pos.mins === 'alert' &&
       st.pos.turns === 'nav' && st.pos.ft === 'log' && st.pos.diag === 'log' && st.pos.backup === 'app', `항목이 제 묶음에 (${JSON.stringify(st.pos)})`);
  t.ok(st.shut && st.kept && st.open, '제목을 누르면 접고 펴며, 기기에 남는다');

  t.eq((page.errors || []).length, 0, `페이지 오류 없음 (${(page.errors || []).slice(0, 2).join(' | ')})`);
  await page.evaluate(() => { S.wps = []; S.awp = -1; updateWpMarkers(); delete window.fetch; });
}
