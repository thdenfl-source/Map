// 포인트 기호 모음(가민 스타일 · 기본 포인트) — 19-ptsym.js · 13-trackpoint.js
export const name = '포인트 기호 모음';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  const kept = await page.evaluate(() => localStorage.getItem('tpFolders'));
  await page.evaluate(() => {
    localStorage.setItem('tpFolders', JSON.stringify([{ name: '기호', icon: 'sym:g/airport', pts: [
      { name: 'A', lat: 37.50, lon: 126.80, show: true, icon: 'sym:g/heliport' },
      { name: 'B', lat: 37.52, lon: 126.84, show: true, icon: 'sym:b/gas' },
      { name: 'C', lat: 37.48, lon: 126.86, show: true },
      { name: 'Z', lat: 37.47, lon: 126.87, show: true, icon: 'sym:x/none' } ] }]));
  });

  // ── 목록 · 갈래 ─────────────────────────────────────────────────
  const cat = await page.evaluate(() => ({
    g: PT_SYM_SETS.g.cats.map(c => c[0]), b: PT_SYM_SETS.b.cats.map(c => c[0]),
    ng: PT_SYM_SETS.g.cats.reduce((n, c) => n + c[1].length, 0), nb: PT_SYM_SETS.b.cats.reduce((n, c) => n + c[1].length, 0),
    svg: ['sym:g/airport', 'sym:g/flag_r', 'sym:b/hospital', 'sym:b/a_r', 'sym:g/diver1'].map(k => /<svg/.test(ptSymSvg(k, 24))),
    names: ['sym:g/airport', 'sym:b/gas'].map(i => (ptSymGet(i) || {}).nm || ''),
  }));
  t.eq(cat.g.join(','), '마커,시민,마린,비행,운행 지원,야외,사냥,교통,비즈니스', '가민 스타일 갈래');
  t.eq(cat.b.join(','), '마커,일반,교통,관광,문화 · 오락,음식 · 숙박,쇼핑,자연,스포츠,보건 · 교육,공공기관,기타', '기본 포인트 갈래');
  t.ok(cat.ng >= 150 && cat.nb >= 150, `기호 수 — 가민 스타일 ${cat.ng} · 기본 포인트 ${cat.nb}`);
  t.ok(cat.svg.every(Boolean) && cat.names[0] === '공항' && cat.names[1] === '주유소', '그림 · 한글 이름');

  // ── 포인트 하나에 고르기 ─────────────────────────────────────────
  const pk = await page.evaluate(async () => {
    navGo('cdu'); switchMode('TRACKPOINT'); tpPickIcon('pt', 0, 2); ptSymTab('g');
    await new Promise(r => setTimeout(r, 50));
    const m = document.getElementById('mainContentArea');
    const tabs = [...m.querySelectorAll('.ps-tab')].map(x => x.textContent);
    const cats = [...m.querySelectorAll('.ps-cat')].map(x => x.textContent);
    const cells = m.querySelectorAll('.ps-cell').length;
    m.querySelector('.ps-cell[data-arg*="sym:g/anchor"]').click();
    await new Promise(r => setTimeout(r, 50));
    const saved = JSON.parse(localStorage.getItem('tpFolders'))[0].pts[2].icon;
    // 이모지 칸은 그대로
    tpPickIcon('pt', 0, 2); ptSymTab('emoji'); await new Promise(r => setTimeout(r, 30));
    const emo = m.querySelectorAll('.ps-cell .ps-em').length;
    tpIconCancel();
    return { tabs, cats, cells, saved, emo };
  });
  t.eq(pk.tabs.join(','), '이모지,가민 스타일,기본 포인트', '고르는 판 — 이모지 · 가민 스타일 · 기본 포인트');
  t.ok(pk.cats.length === 9 && pk.cells >= 150, `갈래 제목 아래 칸으로 (${pk.cats.length}갈래 · ${pk.cells}칸)`);
  t.eq(pk.saved, 'sym:g/anchor', '누르면 그 포인트에 저장');
  t.ok(pk.emo >= 10, '이모지도 종전대로 고른다');

  // ── 폴더 기호 ──────────────────────────────────────────────────
  const fd = await page.evaluate(async () => {
    tpStyleOpen('pt', 0); tpStyleSet('shape', 'emoji'); ptSymTab('b');
    await new Promise(r => setTimeout(r, 50));
    const m = document.getElementById('mainContentArea');
    m.querySelector('.ps-cell[data-arg*="sym:b/hotel"]').click();
    await new Promise(r => setTimeout(r, 50));
    return JSON.parse(localStorage.getItem('tpFolders'))[0].icon;
  });
  t.eq(fd, 'sym:b/hotel', '폴더 기호도 같은 판에서 고른다');

  // ── 지도에 그리기 ─────────────────────────────────────────────
  const mp = await page.evaluate(async () => {
    try { tpStyleClose(); } catch (e) {}
    _tpRenderMapPoints(); navGo('map'); leafMap.setView([37.5, 126.84], 12, { animate: false });
    await new Promise(r => setTimeout(r, 300));
    return [...document.querySelectorAll('.tp-pt-icon')].map(e => ({ t: e.textContent.trim(), svg: !!e.querySelector('svg.ps-ic'), em: /📍/.test(e.textContent) }));
  });
  const by = k => mp.find(x => x.t.endsWith(k)) || {};
  t.ok(by('A').svg && by('B').svg && by('C').svg, `지도에 기호로 그린다 (${mp.map(x => x.t).join(' ')})`);
  t.ok(by('Z').em, '없는 기호 이름은 기본 핀(📍)으로');

  // ── GPX <sym> — 가민 기호 이름 ───────────────────────────────────
  const gx = await page.evaluate(() => {
    const out = _gpxPts([{ name: 'P1', lat: 37.5, lon: 127, icon: 'sym:g/airport' }, { name: 'P2', lat: 37.6, lon: 127, icon: '⭐' }]);
    const back = _parsePointsFile(`<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="37.1" lon="127.1"><name>X</name><sym>Heliport</sym></wpt><wpt lat="37.2" lon="127.2"><name>Y</name><sym>Unknown Thing</sym></wpt></gpx>`);
    return { out, back };
  });
  t.ok(/<sym>Airport<\/sym>/.test(gx.out) && (gx.out.match(/<sym>/g) || []).length === 1, 'GPX 로 내보내면 가민 기호 이름(<sym>)이 붙는다');
  t.ok(gx.back[0].icon === 'sym:g/heliport' && !gx.back[1].icon, '가민 GPX 를 가져오면 그 기호로(모르는 이름은 그대로)');

  await page.evaluate(k => { if (k == null) localStorage.removeItem('tpFolders'); else localStorage.setItem('tpFolders', k); try { _tpRenderMapPoints(); } catch (e) {} }, kept);
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.slice(0, 2).join(' / ')}`);
}
