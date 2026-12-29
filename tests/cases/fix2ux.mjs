// 개선2 화면·조작 — 두 번째 점검에서 찾은 문제를 고친 것을 지킨다
//   1. 가로 폰 PFD(자세계 · 나침반 좌우 배치 · NAV 상자 안 겹침)   2. 가로 폰 CDU · PLAN 배율
//   3. 노치 · 홈 표시줄(안전영역)   4. 알림이 주요 숫자를 가리지 않고 눌러 닫힘   5. 좌표로 D→
//   6. 차트 지우기 확인 · 되돌리기 · 44px   7. 비행 기록 500회 · 가져온 것은 지우지 않음
//   8. 가로 폰 '더 보기' 서랍   9. 뒤로 버튼 — 안쪽부터 닫기   10. 영어 · 어긋난 이름   11. 비행 중 계획 비우기 확인
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, openFresh, demoFlight } from '../lib/env.mjs';
export const name = '개선2 화면·조작';

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));

export async function run(page, t) {
  const browser = page.context().browser();
  const url = page.url();
  // 새 문맥(뷰포트 · 기기 배율 1) — 처음 설정 · 안내 화면은 건너뛴다
  const fresh = async (vp) => {
    const [ctx, p] = await openFresh(browser, url, { viewport: vp, touch: true, skipIntro: true });
    await demoFlight(p);
    return [ctx, p];
  };
  const noToasts = p => p.evaluate(() => document.querySelectorAll('.ui-toast-wrap, .ui-toast').forEach(e => e.remove()));
  const ovl = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  // ══ 1. 가로 폰 PFD ════════════════════════════════════════════════
  const pfdLook = p => p.evaluate(() => {
    resizePFD(); drawPFD();
    const L = pfdLastLayout;
    const nav = hsiHitBoxes.filter(b => b.act === 'navSrc').map(b => ({ src: b.src, x: b.x, y: b.y, w: b.w, h: b.h }));
    return { mode: L && L.mode, aiH: L ? L.ai.h - (FMA_MARGIN + fmaStripH()) : 0, nav, crs: hsiCrsBox && { ...hsiCrsBox }, W: cvs.width, H: cvs.height };
  });
  for (const vp of [{ width: 640, height: 360 }, { width: 740, height: 360 }]) {
    const [ctx, p] = await fresh(vp);
    await p.evaluate(() => navGo('pfd')); await p.waitForTimeout(600);
    const L = await pfdLook(p);
    const v = `${vp.width}×${vp.height}`;
    t.eq(L.mode, 'side', `${v} PFD — 자세계와 나침반을 좌우로 나란히`);
    t.ok(L.aiH >= 120, `${v} 자세계 그림 높이 ${Math.round(L.aiH)}px ≥ 120 (종전 20px 띠)`);
    const pairs = [];
    for (let i = 0; i < L.nav.length; i++) for (let j = i + 1; j < L.nav.length; j++) if (ovl(L.nav[i], L.nav[j])) pairs.push(L.nav[i].src + '/' + L.nav[j].src);
    t.ok(L.nav.length === 3 && !pairs.length, `${v} FMS · NAV1 · NAV2 상자(누르는 자리)가 겹치지 않는다${pairs.length ? ' — ' + pairs.join(',') : ''}`);
    const fms = L.nav.find(b => b.src === 'FMS');
    t.ok(L.crs && fms && !ovl(L.crs, fms), `${v} CRS 글자가 FMS 거리와 겹치지 않는다`);
    t.ok(L.nav.every(b => b.x >= 0 && b.y >= 0 && b.x + b.w <= L.W + 1), `${v} NAV 상자가 계기 칸 안에 있다`);
    await ctx.close();
  }
  // 아주 낮은 칸(좌우로 나눠도 NAV 상자 둘이 위아래로 안 들어가는 높이) — 옆으로 비켜 겹치지 않는다
  const tight = await page.evaluate(() => {
    const keep = [cvs.width, cvs.height];
    hsiHitBoxes = []; drawHSI(0, 0, 360, 120);
    const nav = hsiHitBoxes.filter(b => b.act === 'navSrc').map(b => ({ src: b.src, x: b.x, y: b.y, w: b.w, h: b.h }));
    const crs = hsiCrsBox && { ...hsiCrsBox };
    cvs.width = keep[0]; cvs.height = keep[1]; drawPFD();
    return { nav, crs };
  });
  const tp = [];
  for (let i = 0; i < tight.nav.length; i++) for (let j = i + 1; j < tight.nav.length; j++) if (ovl(tight.nav[i], tight.nav[j])) tp.push(tight.nav[i].src + '/' + tight.nav[j].src);
  t.ok(!tp.length && !ovl(tight.crs, tight.nav.find(b => b.src === 'FMS')), `낮은 나침반 칸(120px)에서도 NAV 상자 · CRS 가 겹치지 않는다${tp.length ? ' — ' + tp.join(',') : ''}`);
  // 세로 폰 · 큰 화면은 종전 그대로(위아래로 쌓기)
  {
    const [ctx, p] = await fresh({ width: 360, height: 640 });
    await p.evaluate(() => navGo('pfd')); await p.waitForTimeout(600);
    const L = await pfdLook(p);
    t.eq(L.mode, 'stack', '세로 폰 PFD 는 종전처럼 위아래로 쌓는다');
    await ctx.close();
  }
  await page.evaluate(() => setSolo('pfd')); await page.waitForTimeout(300);
  t.eq((await pfdLook(page)).mode, 'stack', '넓은 화면(1400×900) PFD 도 종전 그대로');
  await page.evaluate(() => setSolo('map'));

  // ══ 2. 가로 폰 CDU · PLAN ═════════════════════════════════════════
  const cduLook = p => p.evaluate(() => {
    scaleCdu();
    const r = cduFrameRect('cdu-wrap'), w = document.getElementById('cdu-wrap');
    const keys = [...document.querySelectorAll('.home-icon-wrapper')].map(k => k.getBoundingClientRect().height);
    const lbl = document.querySelector('.home-icon-wrapper .icon-label');
    const mc = document.getElementById('mainContentArea');
    return { s: r.scale, want: Math.min(w.clientWidth / 354, w.clientHeight / 567), keyMin: Math.min(...keys),
             txt: lbl ? parseFloat(getComputedStyle(lbl).fontSize) * r.scale : 0,
             scroll: mc.scrollHeight > mc.clientHeight + 2, ovY: getComputedStyle(mc).overflowY,
             frameBottom: document.querySelector('#cdu-scaler .cdu-frame').getBoundingClientRect().bottom, H: innerHeight };
  });
  {
    const [ctx, p] = await fresh({ width: 640, height: 360 });
    await p.evaluate(() => { navGo('cdu'); switchMode('HOME'); }); await p.waitForTimeout(500);
    const c = await cduLook(p);
    t.ok(c.s >= 0.85, `640×360 CDU 배율 ${c.s.toFixed(2)} ≥ 0.85 (종전 ${c.want.toFixed(2)})`);
    t.ok(c.txt >= 11, `CDU 홈 키 글씨 ${c.txt.toFixed(1)}px ≥ 11`);
    t.ok(c.keyMin >= 40, `CDU 홈 키 높이 ${Math.round(c.keyMin)}px ≥ 40`);
    t.ok(c.scroll && c.ovY === 'auto', 'CDU 홈이 칸보다 크면 위아래로 넘긴다');
    t.ok(c.frameBottom <= c.H + 1, `CDU 틀이 화면 밖으로 나가지 않는다 (아래 ${Math.round(c.frameBottom)} ≤ ${c.H})`);
    await p.evaluate(() => navGo('plan')); await p.waitForTimeout(500);
    const f = await p.evaluate(() => { scaleCdu(); const r = cduFrameRect('fp-wrap'); const fr = document.querySelector('#fp-scaler .cdu-frame').getBoundingClientRect(); return { s: r.scale, bottom: fr.bottom, H: innerHeight }; });
    t.ok(f.s >= 0.85 && f.bottom <= f.H + 1, `640×360 PLAN 배율 ${f.s.toFixed(2)} ≥ 0.85 · 화면 안`);
    await ctx.close();
  }
  for (const vp of [{ width: 360, height: 640 }, { width: 1280, height: 800 }]) {
    const [ctx, p] = await fresh(vp);
    await p.evaluate(() => { navGo('cdu'); switchMode('HOME'); }); await p.waitForTimeout(500);
    const c = await cduLook(p);
    t.ok(Math.abs(c.s - c.want) < 1e-6, `${vp.width}×${vp.height} CDU 배율은 종전 그대로 (${c.s.toFixed(3)})`);
    await ctx.close();
  }

  // ══ 3. 안전영역(노치 · 홈 표시줄) ══════════════════════════════════
  {
    const [ctx, p] = await fresh({ width: 640, height: 360 });
    const cdp = await ctx.newCDPSession(p);
    let okIns = true;
    try { await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: 44, right: 44, bottom: 21 } }); } catch (e) { okIns = false; }
    if (okIns) {
      await p.waitForTimeout(300);
      const outside = [];
      for (const s of ['map', 'pfd']) {
        await p.evaluate(s => navGo(s), s); await p.waitForTimeout(600);
        const bad = await p.evaluate(() => {
          const out = [], W = innerWidth, H = innerHeight;
          const sel = '#app [data-act], #app [data-onclick], #map-lsk, #map-dock, #ds-zoom, #map-nextwp, #center-coord, .ctrl-bar';
          document.querySelectorAll(sel).forEach(el => {
            const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
            for (let q = el; q; q = q.parentElement) if (getComputedStyle(q).display === 'none' || getComputedStyle(q).visibility === 'hidden') return;
            if (r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) return;
            if (r.left < 44 - 0.5 || r.right > W - 44 + 0.5 || r.bottom > H - 21 + 0.5)
              out.push(`${el.id || el.dataset.act || el.className} L${r.left | 0} R${r.right | 0} B${r.bottom | 0}`);
          });
          return out;
        });
        bad.forEach(b => outside.push(`${s}: ${b}`));
      }
      t.ok(!outside.length, `가로 폰 노치(좌우 44) · 홈 표시줄(아래 21) 밑에 단추 · 칸이 없다${outside.length ? ' — ' + outside.slice(0, 6).join(' | ') : ''}`);
      // 안전영역만큼 더 낮아진 PFD — 나침반이 NAV 상자를 덮지 않고, 상자끼리도 겹치지 않는다
      await p.evaluate(() => navGo('pfd')); await p.waitForTimeout(500);
      const L = await pfdLook(p);
      const cc = await p.evaluate(() => hsiLastCompass && { ...hsiLastCompass });
      const hitC = L.nav.filter(b => {
        const dx = Math.max(b.x - cc.cx, 0, cc.cx - (b.x + b.w)), dy = Math.max(b.y - cc.cy, 0, cc.cy - (b.y + b.h));
        return Math.hypot(dx, dy) < cc.r;
      }).map(b => b.src);
      const pr = [];
      for (let i = 0; i < L.nav.length; i++) for (let j = i + 1; j < L.nav.length; j++) if (ovl(L.nav[i], L.nav[j])) pr.push(L.nav[i].src + '/' + L.nav[j].src);
      t.ok(L.mode === 'side' && !hitC.length && !pr.length && cc.r >= 50,
        `안전영역이 있는 가로 폰 PFD — 나침반(r ${Math.round(cc.r)})이 NAV 상자를 덮지 않는다${hitC.length ? ' — ' + hitC.join(',') : ''}${pr.length ? ' · 겹침 ' + pr.join(',') : ''}`);
    } else t.ok(true, '안전영역 흉내를 이 크로미움이 지원하지 않는다 — 건너뜀');
    await ctx.close();
  }
  const allCss = fs.readdirSync(path.join(ROOT, 'css')).filter(f => f.endsWith('.css')).map(f => read('css/' + f)).join('\n');
  t.ok(/body\.phone-mode #app,[\s\S]{0,400}left: env\(safe-area-inset-left/.test(allCss), '본문(#app)을 안전영역 안으로 들인다');

  // ══ 4. 알림 — 주요 숫자를 가리지 않고, 누르면 닫힌다 ═════════════════
  {
    const [ctx, p] = await fresh({ width: 640, height: 360 });
    await p.evaluate(() => navGo('map')); await p.waitForTimeout(500); await noToasts(p);
    const m = await p.evaluate(async () => {
      const el = uiToast('지도 알림'); await new Promise(r => setTimeout(r, 60));
      const tr = el.getBoundingClientRect(), db = document.getElementById('map-databar').getBoundingClientRect();
      return { top: tr.top, db: db.bottom, wrapPe: getComputedStyle(el.parentElement).pointerEvents, pe: getComputedStyle(el).pointerEvents };
    });
    t.ok(m.top >= m.db, `지도 — 알림이 정보 줄 아래에 뜬다 (${Math.round(m.top)} ≥ ${Math.round(m.db)})`);
    t.ok(m.wrapPe === 'none' && m.pe === 'auto', '알림 감싸개는 누름을 흘리고, 알림 자체는 누를 수 있다');
    await noToasts(p);
    await p.evaluate(() => navGo('pfd')); await p.waitForTimeout(500);
    const f = await p.evaluate(async () => {
      const el = uiToast('계기 알림', 'info', 8000); await new Promise(r => setTimeout(r, 60));
      const tr = el.getBoundingClientRect(), pw = document.getElementById('pfd-wrap').getBoundingClientRect();
      return { top: tr.top, strip: pw.top + FMA_MARGIN + fmaStripH() };
    });
    t.ok(f.top >= f.strip, `PFD — 알림이 GS·HDG·ALT·VS 줄 아래에 뜬다 (${Math.round(f.top)} ≥ ${Math.round(f.strip)})`);
    const tb = await p.locator('.ui-toast').last().boundingBox();
    await p.mouse.click(tb.x + tb.width / 2, tb.y + tb.height / 2);
    await p.waitForTimeout(400);
    t.eq(await p.evaluate(() => document.querySelectorAll('.ui-toast').length), 0, '알림을 누르면 곧바로 닫힌다');
    // 되돌리기 단추가 있는 알림 — 단추를 누르면 되돌리고, 알림만 눌러도 닫힌다
    const u = await p.evaluate(async () => {
      let n = 0; const el = uiUndoToast('지웠습니다', () => { n++; }); await new Promise(r => setTimeout(r, 60));
      el.querySelector('.ui-toast-act').click(); await new Promise(r => setTimeout(r, 30));
      return n;
    });
    t.eq(u, 1, '되돌리기 단추는 그대로 된다');
    await ctx.close();
  }

  // ══ 5. 좌표로 D→ ══════════════════════════════════════════════════
  const cp = await page.evaluate(() => {
    const f = q => { const c = coordParse(q); return c ? [+c.lat.toFixed(4), +c.lon.toFixed(4)] : null; };
    return {
      dd: ['37.2, 125.8', '37.2 125.8', 'N37.2 E125.8'].map(f),
      ddm: ['3712.5N 12548.3E', '37 12.5N 125 48.3E', "37°12.5'N 125°48.3'E", '37°12.5′N 125°48.3′E'].map(f),
      dms: [`37°12'30"N 125°48'18"E`, '371230N 1254818E'].map(f),
      neg: f('S33 54.0 W151 12.0'),
      bad: ['RKSS', '37.2', 'hello', '95 200', '37 61N 125 0E'].map(f),
      lbl: coordParse('3712.5N 12548.3E').label,
    };
  });
  t.ok(cp.dd.every(x => x && x[0] === 37.2 && x[1] === 125.8), `십진 도 세 꼴 (${JSON.stringify(cp.dd)})`);
  t.ok(cp.ddm.every(x => x && x[0] === 37.2083 && x[1] === 125.805), `도·분 네 꼴 (${JSON.stringify(cp.ddm)})`);
  t.ok(cp.dms.every(x => x && x[0] === 37.2083 && x[1] === 125.805), `도·분·초 (${JSON.stringify(cp.dms)})`);
  t.ok(cp.neg && cp.neg[0] === -33.9 && cp.neg[1] === -151.2, '남위 · 서경은 음수');
  t.ok(cp.bad.every(x => x === null), '좌표가 아닌 글 · 범위 밖(분 61)은 좌표로 읽지 않는다');
  t.eq(cp.lbl, '37°12′30″N 125°48′18″E', '좌표를 고른 좌표 체계로 적는다(처음 값 도분초 — 02-math coordFmt)');
  const vr = await page.evaluate(() => {
    const v = ENR_VORS.find(x => x.id === 'SEL');
    return ['SEL 270 20', 'SEL270020', 'SEL270/20'].map(q => {
      const c = coordParse(q);
      return c && { d: +distance(v.lat, v.lon, c.lat, c.lon).toFixed(2), r: Math.round(toMag(bearing(v.lat, v.lon, c.lat, c.lon))) % 360, id: c.ident };
    });
  });
  t.ok(vr.every(x => x && x.d === 20 && x.r === 270 && x.id === 'SEL270/20'),
    `VOR 래디얼 · 거리 — SEL 자북 270° 20NM (${JSON.stringify(vr)})`);
  const dto = await page.evaluate(async () => {
    setSolo('map'); clearFP();
    pushWP({ ident: 'AAA', lat: 37.5, lon: 127.0 }); pushWP({ ident: 'BBB', lat: 37.0, lon: 127.5 }); pushWP({ ident: 'CCC', lat: 36.8, lon: 127.9 });
    selectWP(1);
    S.lat = 37.4; S.lon = 126.9;
    dtoOpen();
    const inp = document.getElementById('dto-q');
    inp.value = '37 12.5N 125 48.3E'; inp.dispatchEvent(new Event('input'));
    const first = document.querySelector('#dto-res > *');
    const txt = first ? first.textContent : '';
    first.click();
    await new Promise(r => setTimeout(r, 50));
    const out = { txt, ids: S.wps.map(w => w.ident), awp: S.awp, live: S.dtoLive, a: S.wps[S.awp] && [+S.wps[S.awp].lat.toFixed(4), +S.wps[S.awp].lon.toFixed(4)],
                  sheet: uiSheetIsOpen() };
    const u = [...document.querySelectorAll('.ui-toast .ui-toast-act')].pop();
    if (u) u.click();
    await new Promise(r => setTimeout(r, 50));
    out.after = S.wps.map(w => w.ident).join(); out.awp2 = S.awp; out.live2 = S.dtoLive;
    return out;
  });
  t.ok(/^📍 37°12′30″N 125°48′18″E — D→/.test(dto.txt), `좌표를 맨 위 결과로 보인다 (${dto.txt.slice(0, 40)})`);
  t.ok(dto.ids.length === 4 && dto.ids[3] === 'CCC' && dto.ids[1] === dto.ids[dto.awp] && dto.awp === 1,
    `좌표 D→ 는 계획 끝에 붙이지 않고 가던 지점 앞에 끼운다 (${dto.ids.join(',')} · ${dto.awp})`);
  t.ok(dto.live && dto.a && dto.a[0] === 37.2083 && dto.a[1] === 125.805 && !dto.sheet, '그 좌표로 곧장(D→) 간다');
  t.ok(dto.after === 'AAA,BBB,CCC' && dto.awp2 === 1 && dto.live2 === false, `되돌리면 계획 · 가던 지점이 그대로 돌아온다 (${dto.after})`);
  const geo = await page.evaluate(async () => {
    const r1 = await geoSearch('37 12.5N 125 48.3E'), r2 = await geoSearch(`37°12'30"N 125°48'18"E`), r3 = await geoSearch('SEL 270 20');
    openGeoSearch();
    document.getElementById('geo-q').value = '3712.5N 12548.3E';
    await runGeoSearch();
    const box = document.getElementById('geo-panel').innerText;
    closeGeoSearch();
    return { n: [r1.length, r2.length, r3.length], lat: r1[0] && +r1[0].lat.toFixed(4), box };
  });
  t.ok(geo.n.join() === '1,1,1' && geo.lat === 37.2083, `주소 검색도 도·분 · 도·분·초 · VOR 래디얼을 받는다 (${geo.n})`);
  t.ok(!/연결을 확인/.test(geo.box), '좌표를 넣으면 "연결을 확인하십시오" 가 뜨지 않는다');

  // ══ 6. 차트 지우기 ════════════════════════════════════════════════
  const ch = await page.evaluate(async () => {
    const keepC = uiConfirm;
    localStorage.setItem('savedCharts', JSON.stringify([
      { icao: 'RKSS', chartNum: '2-1', chartName: 'AD CHART', url: 'https://example.invalid/a.pdf', airac: '2501' },
      { icao: 'RKSS', chartNum: '2-2', chartName: 'PARKING', url: 'https://example.invalid/b.pdf', airac: '2501' },
      { icao: 'RKPC', chartNum: '2-1', chartName: 'AD CHART', url: 'https://example.invalid/c.pdf', airac: '2501' }]));
    setSolo('cdu'); switchMode('CHARTS');
    if (expandedAirport !== 'RKSS') toggleExpand('RKSS');
    await new Promise(r => setTimeout(r, 80));
    const one = document.querySelector('.chart-del-one'), grp = document.querySelector('#chart-hdr-RKSS .chart-del-grp');
    const r1 = one.getBoundingClientRect(), r2 = grp.getBoundingClientRect();
    const arrow = [...one.parentElement.querySelectorAll('span')].pop().getBoundingClientRect();
    const sc = cduFrameRect('cdu-wrap').scale;
    const rowH = one.parentElement.getBoundingClientRect().height / sc, hdrH = document.getElementById('chart-hdr-RKSS').getBoundingClientRect().height / sc;
    const out = { one: [r1.width / sc, r1.height / sc], grp: [r2.width / sc, r2.height / sc], gap: (r1.left - arrow.right) / sc, rowH, hdrH };
    // 공항 묶음 — 되묻는다(빨간 확인), 그만두면 그대로
    let asked = null;
    uiConfirm = async (m, o) => { asked = { m, danger: !!(o && o.danger) }; return false; };
    grp.click(); await new Promise(r => setTimeout(r, 50));
    out.asked = asked; out.keptN = loadSavedCharts().filter(c => c.icao === 'RKSS').length;
    uiConfirm = async () => true;
    document.querySelector('#chart-hdr-RKSS .chart-del-grp').click(); await new Promise(r => setTimeout(r, 150));
    out.goneN = loadSavedCharts().filter(c => c.icao === 'RKSS').length;
    uiConfirm = keepC;
    // 한 장 — 곧바로 빼고 되돌리기
    if (expandedAirport !== 'RKPC') toggleExpand('RKPC');
    await new Promise(r => setTimeout(r, 50));
    document.querySelector('.chart-del-one').click(); await new Promise(r => setTimeout(r, 50));
    out.oneGone = loadSavedCharts().filter(c => c.icao === 'RKPC').length;
    const u = [...document.querySelectorAll('.ui-toast .ui-toast-act')].pop();
    out.undoBtn = !!u; if (u) u.click(); await new Promise(r => setTimeout(r, 50));
    out.oneBack = loadSavedCharts().filter(c => c.icao === 'RKPC').length;
    localStorage.setItem('savedCharts', '[]'); switchMode('HOME'); setSolo('map');
    return out;
  });
  // 차트 목록은 촘촘하게(2026-12 — 줄 높이를 2/3 로) — ✕ 는 폭 44px 그대로 · 높이는 줄을 꽉 채운다(지우기는 되묻는다)
  t.ok(ch.one[0] >= 43.5 && ch.one[1] >= ch.rowH - 2.5 && ch.grp[1] >= 29.5 && ch.rowH <= 32 && ch.hdrH <= 38,
    `차트 목록 줄은 촘촘하게 · 지우기 단추는 줄을 꽉 채운다 (✕ ${ch.one.map(v => v.toFixed(1)).join('×')} · 줄 ${Math.round(ch.rowH)} · 머리 ${Math.round(ch.hdrH)} · 삭제 높이 ${Math.round(ch.grp[1])})`);
  t.ok(ch.gap >= 10, `✕ 가 ▶ 에서 떨어져 있다 (${Math.round(ch.gap)}px)`);
  t.ok(ch.asked && ch.asked.danger && /RKSS/.test(ch.asked.m) && ch.keptN === 2, '공항 차트 묶음은 빨간 확인 창으로 묻고, 그만두면 그대로');
  t.eq(ch.goneN, 0, '확인하면 공항 차트 묶음을 지운다');
  t.ok(ch.oneGone === 0 && ch.undoBtn && ch.oneBack === 1, '차트 한 장은 지운 뒤 되돌리기로 살린다');

  // ══ 7. 비행 기록 ══════════════════════════════════════════════════
  const fl = await page.evaluate(async () => {
    const out = { keep: FLOG_KEEP };
    // 이미 꽉 찬 상태(KEEP 개)에서 옛 날짜 GPX 를 가져와도 그것은 남는다
    const now = Date.now(), mk = (i, start) => ({ id: start, name: 'f' + i, start, end: start + 60000, n: 2, distNM: 1, pts: [] });   // 번호는 시작 시각(flogMake)
    await _flogTx('readwrite', st => { for (let i = 0; i < FLOG_KEEP; i++) st.put(mk(i, now - i * 1000)); return null; });
    const said = [], keepT = uiToast;
    uiToast = function (m) { said.push(String(m)); return keepT.apply(this, arguments); };
    const old = mk('OLD', now - 400 * 86400000);
    await flogPut(old);
    uiToast = keepT;
    const all = await flogAll();
    out.oldKept = all.some(f => f.id === old.id); out.n = all.length;
    out.oldestGone = !all.some(f => f.id === now - (FLOG_KEEP - 1) * 1000);   // 그다음 오래된 것이 빠졌다
    out.latest = ((await flogLatest()) || {}).id === now;
    out.warn = said.join(' ');
    setSolo('cdu'); switchMode('FLIGHTLOG');
    await new Promise(r => setTimeout(r, 400));
    out.notice = (document.querySelector('.flog-full') || {}).textContent || '';
    out.title = document.getElementById('modeTitle').textContent;
    await _flogTx('readwrite', st => st.clear());
    switchMode('HOME'); setSolo('map');
    return out;
  });
  t.ok(fl.keep >= 500, `비행 기록을 ${fl.keep}회까지 둔다 (종전 30)`);
  t.ok(fl.oldKept && fl.n === fl.keep && fl.oldestGone, `방금 가져온 옛 기록은 지우지 않고, 그다음 오래된 것을 지운다 (${fl.n}개)`);
  t.ok(/내보내/.test(fl.warn), `가득 차 지울 때는 알린다 (${fl.warn.slice(0, 40)})`);
  t.ok(fl.latest, '가장 최근 기록은 기록 번호만 읽고 찾는다(비행 종료 요약)');
  // 지나온 자리 — 점 하나마다 통째로 다시 깔지 않고 이어 그린다 · 600점에서 앞을 뺀다
  const tr = await page.evaluate(() => {
    const keep = S.trail; S.trail = []; updateTrail();
    let sets = 0; const k = trailLine.setLatLngs;
    trailLine.setLatLngs = function () { sets++; return k.apply(this, arguments); };
    for (let i = 0; i < TRAIL_MAX + 5; i++) trailPush(37 + i * 0.001, 127);
    const ll = trailLine.getLatLngs();
    const r = { n: S.trail.length, ln: ll.length, sets, first: S.trail[0][0], lfirst: ll[0].lat, same: trailPush(S.trail[S.trail.length - 1][0], 127) };
    delete trailLine.setLatLngs; S.trail = keep; updateTrail();
    return r;
  });
  t.ok(tr.n === 600 && tr.ln === tr.n && tr.sets === 0 && Math.abs(tr.first - tr.lfirst) < 1e-9 && tr.same === false,
    `지나온 자리는 이어 그린다 (${tr.n}점 · 선 ${tr.ln}점 · 통째로 다시 깔기 ${tr.sets}번)`);
  t.ok(/내보내/.test(fl.notice), '목록 화면에 "가득 차 간다 — 내보내 두라" 를 띄운다');
  t.ok(!/[A-Za-z]{4}/.test(fl.title), `비행 기록 화면 제목은 한국어 (${fl.title})`);

  // ══ 8. 가로 폰 '더 보기' 서랍 ═════════════════════════════════════
  {
    const [ctx, p] = await fresh({ width: 640, height: 360 });
    await p.evaluate(() => navGo('map')); await p.waitForTimeout(400); await noToasts(p);
    await p.locator('#more-btn').click(); await p.waitForTimeout(400); await noToasts(p);
    const m = await p.evaluate(() => {
      const db = document.getElementById('map-databar').getBoundingClientRect();
      const btns = [...document.querySelectorAll('#map-more > *')].filter(b => getComputedStyle(b).display !== 'none');
      const bad = btns.filter(b => {
        const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        const h = document.elementFromPoint(x, y);
        return !(h && (h === b || b.contains(h))) || r.top < db.bottom;
      }).map(b => b.textContent.trim());
      return { n: btns.length, bad, top: document.getElementById('map-more').getBoundingClientRect().top, db: db.bottom };
    });
    t.ok(m.top >= m.db, `서랍이 정보 줄 아래에서 시작한다 (${Math.round(m.top)} ≥ ${Math.round(m.db)})`);
    t.ok(m.n >= 7 && !m.bad.length, `서랍의 단추 ${m.n}개를 모두 누를 수 있다${m.bad.length ? ' — 가려짐: ' + m.bad.join(',') : ''}`);
    await ctx.close();
  }

  // ══ 9. 뒤로 버튼 — 안쪽부터 닫는다 ════════════════════════════════
  {
    const [ctx, p] = await fresh({ width: 390, height: 844 });
    await p.evaluate(() => navGo('map')); await p.waitForTimeout(300);
    await p.mouse.click(200, 400);                               // 지킴이를 얹는다
    await p.waitForTimeout(100);
    const back = async () => { await p.evaluate(() => history.back()); await p.waitForTimeout(350); };
    const st = () => p.evaluate(() => ({ cur: _soloCurrent, mode: window.currentMode, armed: _exitGuardArmed, sheet: uiSheetIsOpen(),
      dlg: document.querySelector('.ui-dlg-back')?.innerText || '', more: mapMoreOpen, fp: fpMode }));
    const steps = [];
    // 확인 창
    await p.evaluate(() => { window.__dlg = uiConfirm('시험 질문'); }); await p.waitForTimeout(100);
    await back(); let s = await st();
    steps.push(['확인 창을 닫는다', !s.dlg && s.armed && await p.evaluate(async () => (await window.__dlg) === false)]);
    // 시트(D→)
    await p.evaluate(() => dtoOpen()); await back(); s = await st();
    steps.push(['D→ 목록 시트를 닫는다', !s.sheet && s.armed && s.cur === 'map']);
    // 더 보기 서랍
    await p.evaluate(() => mapMoreToggle(true)); await back(); s = await st();
    steps.push(['지도 더 보기 서랍을 닫는다', !s.more && s.armed]);
    // 지도 하위 창(＋ 메뉴)
    await p.evaluate(() => togglePpMenu(true)); await back(); s = await st();
    steps.push(['지도 하위 창을 닫는다', !(await p.evaluate(() => isMapPanelOpen('pp-menu'))) && s.armed]);
    // CDU 하위 화면 → CDU 홈 → 지도
    await p.evaluate(() => { navGo('cdu'); switchMode('HOME'); CDU_ACT.utilOpen('MENU'); CDU_ACT.utilOpen('TEMP'); }); await p.waitForTimeout(200);
    await back(); s = await st();
    steps.push([`CDU 하위 화면은 한 단계 뒤로 (${s.mode})`, s.cur === 'cdu' && s.mode !== 'HOME' && s.armed]);
    await back(); s = await st();
    steps.push([`다시 뒤로 — CDU 홈 (${s.mode})`, s.cur === 'cdu' && s.mode === 'HOME']);
    await back(); s = await st();
    steps.push(['CDU 홈에서 뒤로 — 지도', s.cur === 'map' && !s.dlg && s.armed]);
    // PLAN 하위 화면 → 목록 → 지도
    await p.evaluate(() => { navGo('plan'); fpGo('ADD'); }); await p.waitForTimeout(150);
    await back(); s = await st();
    steps.push([`PLAN 하위 화면 → 목록 (${s.fp})`, s.cur === 'plan' && s.fp === 'LIST']);
    await back(); s = await st();
    steps.push(['PLAN 목록에서 뒤로 — 지도', s.cur === 'map']);
    // PFD → 지도
    await p.evaluate(() => navGo('pfd')); await back(); s = await st();
    steps.push(['PFD 에서 뒤로 — 지도', s.cur === 'map' && !s.dlg]);
    // 지도에 아무것도 없을 때만 종료를 묻는다
    await back(); s = await st();
    steps.push(['처음 화면(지도)에서만 "앱을 종료할까요?"', /앱을 종료할까요/.test(s.dlg)]);
    await p.click('.ui-dlg-back button:not(.ui-dlg-ok)'); await p.waitForTimeout(150);
    steps.forEach(([m, ok]) => t.ok(ok, '뒤로: ' + m));
    t.eq(p.errs.length, 0, `뒤로 단계에서 오류 없음 ${p.errs.join(' | ')}`);
    await ctx.close();
  }

  // ══ 10. 영어 · 어긋난 이름 ═════════════════════════════════════════
  const cdu = read('js/09-cdu.js');
  const um = cdu.match(/const _UMENU = \[([\s\S]*?)\];/)[1];
  const up = cdu.match(/const _UPAGES = \{([\s\S]*?)\};/)[1];
  t.ok(![...um.matchAll(/name:'([^']*)'/g)].some(m => /[A-Za-z]{3}/.test(m[1].replace(/IAS|TAS|GPS/g, ''))), '도구 목록 이름이 한국어다');
  t.ok(![...up.matchAll(/title:'([^']*)'/g)].some(m => /[A-Za-z]{3}/.test(m[1].replace(/IAS|TAS|GPS|VNAV/g, ''))), '도구 화면 제목이 한국어다');
  t.ok(/sub:'m · ft · km · NM · SM'/.test(um), '단위는 그대로 둔다');
  t.ok(!/days left/.test(read('js/11-chartview.js')), "차트 AIRAC 'days left' → 한국어");
  t.ok(!/<span>Obstacle<\/span>/.test(read('js/18-design.js')) && /<span>장애물<\/span>/.test(read('js/18-design.js')), "레이어 'Obstacle' → '장애물'");
  t.ok(!/textContent = 'WIND'/.test(read('js/04-map.js')), "바람 단추를 'WIND' 글자로 덮어쓰지 않는다");
  const ko = await page.evaluate(async () => {
    const keepL = loadWindLayer, keepA = _loadAirportWinds;
    loadWindLayer = async () => L.layerGroup(); _loadAirportWinds = async () => [];
    const b = document.getElementById('wind-btn');
    const look = () => ({ svg: !!b.querySelector('svg'), txt: b.textContent.trim() });
    const before = look();
    await toggleWind(); const on = look();
    await toggleWind(); const off = look();
    loadWindLayer = keepL; _loadAirportWinds = keepA;
    setSolo('cdu'); switchMode('HOME');
    const em = (document.querySelector('[data-home="emerg"] .icon-label') || {}).textContent;
    switchMode('EMERG'); const emTitle = document.getElementById('modeTitle').textContent;
    switchMode('HOME');
    setSolo('plan'); fpGo('GEO'); const geoTitle = (document.getElementById('fp-mode-title') || {}).textContent;
    fpGo('LIST'); setSolo('map');
    return { before, on, off, em, emTitle, geoTitle };
  });
  t.ok([ko.before, ko.on, ko.off].every(x => x.svg && x.txt === '바람'), `바람 단추는 켜고 꺼도 아이콘 + '바람' (${JSON.stringify(ko.off)})`);
  // 바람 층 · 공항 바람 — 한 번에 묶어 받는다(Open-Meteo 여러 지점) · 격자는 모든 점
  const om = await page.evaluate(async () => {
    const hits = [], keepF = window.fetch, keepV = L.velocityLayer;
    _omCache.clear();
    window.fetch = async u => {
      u = String(u); hits.push(u);
      const q = new URL(u).searchParams, la = q.get('latitude').split(',').map(Number), lo = q.get('longitude').split(',').map(Number);
      return { ok: true, json: async () => la.map((a, i) => ({ current: { wind_speed_10m: 5 + i % 7, wind_direction_10m: (i * 37) % 360 } })) };
    };
    let vd = null;
    L.velocityLayer = o => { vd = o.data; return L.layerGroup(); };
    try {
      await loadWindLayer();
      const apt = await _loadAirportWinds(); await _loadAirportWinds();
      const g = new URL(hits[0]).searchParams, la = g.get('latitude').split(','), lo = g.get('longitude').split(',');
      return { n: hits.length, pts: la.length, lat: new Set(la).size, lon: new Set(lo).size, u: vd[0].data.length, nx: vd[0].header.nx,
        uDiff: new Set(vd[0].data.slice(0, 6).map(v => v.toFixed(3))).size, apt: apt.length, aptN: AIRPORTS_KR.length };
    } finally { window.fetch = keepF; L.velocityLayer = keepV; _omCache.clear(); }
  });
  t.ok(om.n === 2, `바람 층 · 공항 바람을 각각 한 번에 받는다 — 다시 부르면 받아 둔 것 (요청 ${om.n}번)`);
  t.ok(om.pts === 36 && om.lat === 6 && om.lon === 6 && om.u === 36 && om.nx === 6 && om.uDiff > 1,
    `바람 격자는 6×6 의 모든 점을 받아 칸마다 따로 깐다 (점 ${om.pts} · 위도 ${om.lat} · 경도 ${om.lon} · 한 줄 값 ${om.uDiff}가지)`);
  t.eq(om.apt, om.aptN, `공항 ${om.aptN}곳의 바람을 한 요청으로 받는다`);
  t.ok(ko.em === '비상' && /비상/.test(ko.emTitle), `CDU 홈 키 이름이 여는 화면과 같다 (${ko.em} → ${ko.emTitle})`);
  t.ok(!/[A-Z]{4}/.test(ko.geoTitle || 'X') && /주소/.test(ko.geoTitle), `주소 검색 화면 제목은 한국어 (${ko.geoTitle})`);

  // ══ 11. 계획 비우기 — 날고 있거나 D→ 중이면 묻는다 ═══════════════════
  const cl = await page.evaluate(async () => {
    const keepC = uiConfirm, keepG = gpsMode, keepL = lastGpsMs;
    const seed = () => { clearFP(); pushWP({ ident: 'AAA', lat: 37.5, lon: 127.0 }); pushWP({ ident: 'BBB', lat: 37.6, lon: 127.1 }); pushWP({ ident: 'CCC', lat: 37.7, lon: 127.2 }); selectWP(1); };
    const out = {};
    let asked = 0;
    uiConfirm = async () => { asked++; return false; };
    // 비행 중(GPS · 100kt)
    setSolo('plan'); seed();
    gpsMode = true; lastGpsMs = Date.now(); S.spd = 100;
    await fpClearUndo();
    out.air = { asked, n: S.wps.length };
    gpsMode = keepG; lastGpsMs = keepL; S.spd = 0;
    // D→ 중(지상)
    asked = 0; seed(); mapDirectToPoint('CCC', 37.7, 127.2);
    await fpClearUndo();
    out.dto = { asked, n: S.wps.length };
    // 확인하면 지우고, 되돌리면 D→ · SUSP · 구간까지 그대로
    uiConfirm = async () => true;
    suspOn = true; S.fwp = 1;
    const before = { awp: S.awp, fwp: S.fwp, live: S.dtoLive, susp: suspOn, org: _dtoOrigin && _dtoOrigin.key };
    await fpClearUndo();
    out.cleared = S.wps.length;
    const u = [...document.querySelectorAll('.ui-toast .ui-toast-act')].pop(); if (u) u.click();
    await new Promise(r => setTimeout(r, 50));
    out.restored = { ok: S.wps.length === 3 && S.awp === before.awp && S.fwp === before.fwp && S.dtoLive === before.live && suspOn === true,
                     org: (_dtoOrigin && _dtoOrigin.key) === before.org, before };
    // 지상 · D→ 아님 — 묻지 않는다(종전 그대로)
    uiConfirm = async () => { asked++; return false; };
    asked = 0; suspOn = false; try { updateSuspBtn(); } catch (e) {} seed();
    await fpClearUndo();
    out.ground = { asked, n: S.wps.length };
    uiConfirm = keepC; clearFP(); setSolo('map');
    return out;
  });
  t.ok(cl.air.asked === 1 && cl.air.n === 3, '비행 중(GPS 30kt 넘음)에는 비우기 전에 묻고, 그만두면 그대로');
  t.ok(cl.dto.asked === 1 && cl.dto.n === 3, 'D→ 중에는 비우기 전에 묻는다');
  t.eq(cl.cleared, 0, '확인하면 비운다');
  t.ok(cl.restored.ok && cl.restored.org, `되돌리면 가던 지점 · 구간 · D→(건 자리) · SUSP 까지 돌아온다 (${JSON.stringify(cl.restored.before)})`);
  t.ok(cl.ground.asked === 0 && cl.ground.n === 0, '지상에서 D→ 가 아니면 종전처럼 묻지 않고 비운다(되돌리기)');

  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' | ')}`);
}
