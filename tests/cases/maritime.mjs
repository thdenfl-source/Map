// 해상 경계선(32-maritime · js/data/maritime.js) — 영해 · 접속수역 · 직선기선, 넘나듦 알림 · 기록
//
// 자료는 scripts/maritime_build.py 가 시행령 [표 1 · 2]와 Marine Regions(CC BY 4.0)로 만든다.
// 여기서는 구역 판정(대한해협 3해리 · 독도 근사 · 육지), 지도 층, 길게 누르기 줄, 날 때 알림 · 기록, 브리핑을 본다.
export const name = '해상 경계 — 영해 · 접속수역 · 넘나듦 알림';

export async function run(page, t) {
  const d = await page.evaluate(() => {
    const M = MARITIME, G = mtGeo();
    const bp = n => M.base.find(x => x[0] === n);
    const at = (p, brg, nm) => { const q = destPoint(p[0], p[1], brg, nm); return mtZone(q[0], q[1]); };
    const b5 = bp(5), saeng = [b5[3], b5[4]], dok = M.dokdo, pohang = [36.03, 129.37];
    return {
      base: M.base.length, b1: bp(1).slice(1, 3).join(' '), runs: M.baseRuns.join('|'),
      nLines: [G.ts.lines.length, G.cz.lines.length, G.kj74.length, G.jdz.length],
      // 대한해협(생도 남동) — 3해리 넘어 접속수역
      strait: [2, 4, 8, 11].map(n => at(saeng, 127, n)),
      // 동해(포항 앞바다) — 12 · 24해리
      east: [15, 30, 45].map(n => at(pohang, 90, n)),
      west: [mtZone(37.45, 126.6), mtZone(34.8, 126.39), mtZone(37.75, 128.9)],
      dokdo: [5, 20, 30].map(n => at(dok, 0, n)),
      land: [mtZone(37.5665, 126.978), mtZone(35.16, 129.06)],
      far: mtZone(36, 133), jeju: at([33.25, 126.55], 180, 30),
      info: mtInfo(...(() => { const q = destPoint(dok[0], dok[1], 90, 6); return q; })()),
    };
  });
  t.ok(d.base === 23 && /달만갑/.test(d.b1) && d.runs === '1,2|3,4|5,23', `직선기선 기점 23곳(시행령 [표 1]) — ${d.b1} · 이어 그리기 ${d.runs}`);
  t.ok(d.nLines[0] > 3 && d.nLines[1] > 3 && d.nLines[2] >= 1 && d.nLines[3] >= 1, `선 — 영해 ${d.nLines[0]} · 접속수역 ${d.nLines[1]} · 1974 경계 ${d.nLines[2]} · 공동개발구역 ${d.nLines[3]}`);
  t.eq(d.strait.join(','), 'ts,cz,cz,cz', '대한해협은 3해리까지 영해 — 생도 남동 2 · 4 · 8 · 11해리');
  t.eq(d.east.join(','), 'ts,cz,out', '동해 — 포항 동쪽 15 · 30 · 45해리: 영해 · 접속수역 · 밖');
  t.eq(d.dokdo.join(','), 'ts,cz,out', '독도 둘레 5 · 20 · 30해리(근사)');
  t.eq(d.land.join(','), 'in,in', '육지(서울 · 부산) — 기선 안쪽');
  t.eq(d.west.join(','), 'in,in,in', '해안 도시(인천 · 목포 · 강릉) — 기선 안쪽(서해 북쪽 끝 이음선에 속지 않는다)');
  t.ok(d.far === 'out' && d.jeju === 'out', `먼바다는 밖 (${d.far} · 제주 남 30해리 ${d.jeju})`);
  t.ok(d.info && d.info.zone === 'ts' && d.info.d12 > 4 && d.info.d12 < 8 && d.info.d24 > 16 && d.info.d24 < 20,
    `거리 — 독도 동 6해리: 12해리 선 ${d.info && d.info.d12.toFixed(1)} · 24해리 선 ${d.info && d.info.d24.toFixed(1)}`);

  // ── 지도 층 · 패널 · 길게 누르기 ──────────────────────────────────
  const m = await page.evaluate(() => {
    leafMap.setView([35.0, 129.0], 6, { animate: false });
    if (mtOn) mtToggle();
    const off = !_mtLayer;
    mtToggle();
    const n = _mtLayer ? _mtLayer.getLayers().length : 0, pts6 = !!_mtPts;
    leafMap.setZoom(8, { animate: false }); mtDrawPts();
    const pts8 = _mtPts ? _mtPts.getLayers().length : 0;
    const rows = appCollect('layers:rows').join('');
    creditSync();
    const credit = (document.querySelector('#map .leaflet-control-attribution') || {}).innerHTML || '';
    mapLongPressAt(35.2, 129.6);
    const pop = (document.querySelector('.map-lp-pop') || {}).innerHTML || '';
    leafMap.closePopup();
    mapLongPressAt(37.5665, 126.978);
    const popLand = ([...document.querySelectorAll('.map-lp-pop')].pop() || {}).innerHTML || '';   // 앞 창은 0.2초 뒤에 걷힌다
    leafMap.closePopup();
    mtToggle();
    return { off, n, pts6, pts8, rows, credit, pop, popLand, after: !_mtLayer && !_mtPts, flag: appStore.flag('mtLayerOn', true) };
  });
  t.ok(m.off && m.n >= 15 && !m.pts6 && m.pts8 === 23, `층 켜기 — 선 ${m.n}개 · 기점은 줌 7 이상(${m.pts8}곳)`);
  t.ok(/data-onchange="mtToggle\(\)"/.test(m.rows) && /data-act="mtOpen"/.test(m.rows) && !/\sonclick="/.test(m.rows), '레이어 패널 — 켜기 · 창 열기(인라인 스크립트 없이)');
  t.ok(/Marine Regions/.test(m.credit) && /CC BY 4\.0/.test(m.credit), '켜면 지도 출처에 Marine Regions(CC BY 4.0)');
  t.ok(/map-lp-mt/.test(m.pop) && /영해|접속수역/.test(m.pop) && /12해리 선까지/.test(m.pop), '길게 누르면 그 자리 구역 · 선까지 거리');
  t.ok(!/map-lp-mt/.test(m.popLand), '내륙 깊숙이는 해상 경계 줄을 붙이지 않는다');
  t.ok(m.after && m.flag === false, '끄면 걷고 설정에 남는다');

  // ── 날 때 넘나듦 — 알림 · 기록 ────────────────────────────────────
  const f = await page.evaluate(async () => {
    appStore.set('mtCrossLog', []);
    const keep = { lat: S.lat, lon: S.lon, running: S.running }, ot = uiToast, toasts = [];
    uiToast = (msg, kind) => { toasts.push([msg, kind || '']); };
    let one = -1;
    const pohang = [36.03, 129.37], go = nm => { const q = destPoint(pohang[0], pohang[1], 90, nm); S.lat = q[0]; S.lon = q[1]; mtTick(); };
    try {
      mtAlertOn = true; _mtCur = null; S.running = true;
      go(15); go(16);                    // 영해 — 처음 자리는 알리지 않는다
      go(30);                            // 접속수역 한 번 — 아직
      one = toasts.length;
      go(31);                            // 두 번 잇달아 → 알림
      go(45); go(46);                    // 밖으로
      go(30); go(29);                    // 다시 안으로
      S.lat = 37.5665; S.lon = 126.978; mtTick(); mtTick();   // 육지 — 알리지 않는다
    } finally { uiToast = ot; Object.assign(S, keep); }
    const log = mtLog();
    mtOpen();
    const sheet = (document.querySelector('#ui-sheet[data-id="maritime"] .sh-body') || {}).innerHTML || '';
    uiSheetClose && uiSheetClose();
    mtAlertOn = false; _mtCur = null;
    S.running = true; S.lat = 36.03; S.lon = 129.6; mtTick(); S.lat = 36.03; S.lon = 130.2; mtTick(); mtTick();
    const quiet = mtLog().length;
    S.running = keep.running; mtAlertOn = appStore.flag('mtAlertOn', true);
    return { one, toasts, log: log.map(e => e.from + '>' + e.to), sheet, quiet };
  });
  t.eq(f.one, 0, '한 번 스친 것은 넘은 것으로 치지 않는다(두 번 잇달아)');
  t.eq(f.log.slice().reverse().join(' '), 'ts>cz cz>out out>cz', `기록 — ${f.log.slice().reverse().join(' · ')}`);
  t.ok(f.toasts.length === 3 && /영해 → 접속수역 — 12해리 선 밖으로/.test(f.toasts[0][0]) && f.toasts[0][1] === 'warn' && /24해리 선 안으로/.test(f.toasts[2][0]) && f.toasts[2][1] === '',
    `알림 — ${f.toasts.map(x => x[0]).join(' / ')}`);
  t.ok(/넘나든 기록 3건/.test(f.sheet) && /mtLogCopy/.test(f.sheet) && /MGRS|°/.test(f.sheet) && /Marine Regions/.test(f.sheet), '창 — 기록 · 복사 · 출처');
  t.eq(f.quiet, 3, '알림을 끄면 기록하지 않는다');

  // ── 브리핑 ───────────────────────────────────────────────────────
  const b = await page.evaluate(() => {
    const keep = S.wps;
    S.wps = [{ ident: 'PH', lat: 36.03, lon: 129.40 }, { ident: 'SEA', lat: 36.03, lon: 130.40 }, { ident: 'PH2', lat: 36.03, lon: 129.40 }];
    const B = briefData(), txt = briefText(B);
    S.wps = keep;
    return { mt: B.mt, txt };
  });
  t.ok(b.mt && b.mt.max === 'out' && b.mt.list.map(x => x.from + '>' + x.to).join(' ') === 'ts>cz cz>out out>cz cz>ts',
    `경로 드나듦 — ${b.mt && b.mt.list.map(x => x.from + '>' + x.to).join(' ')}`);
  t.ok(/해상 경계: 영해→접속수역\(PH → SEA\)/.test(b.txt), '브리핑 글에 드나듦');
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' / ')}`);
}
