// Track & Point — 폴더별 포인트 기호 · 트랙 선 모양
import { openAppHttp } from '../lib/env.mjs';
export const name = 'Track & Point 폴더 모양';

// 새로고침 뒤 복원까지 보므로 진짜 출처(http)로 띄운다
export async function run(filePage, t) {
  const app = await openAppHttp(filePage.context().browser());
  try { await runOn(app.page, t); } finally { await app.close(); }
}
const ready = (page) => page.waitForFunction(() => typeof tpFolders === 'function' && typeof leafMap === 'object', null, { timeout: 20000 });
const dlgOk = async (page, fill) => {
  await page.waitForSelector('.ui-dlg-back', { timeout: 3000 });
  if (fill != null) await page.fill('.ui-dlg-back .ui-dlg-in', fill);
  await page.click('.ui-dlg-back .ui-dlg-ok');
  await page.waitForTimeout(150);
};

async function runOn(page, t) {
  // ── ① 예전 자료 옮기기 — 평면 트랙 목록 + 한 가지 선 색 → '기본' 트랙 폴더 ──
  await page.evaluate(() => {
    ['tpFolders', 'tpTrkFolders', 'tpPoints'].forEach(k => localStorage.removeItem(k));
    localStorage.setItem('tpTracks', JSON.stringify([{ name: 'OLD1', pts: [{ ident: 'A', lat: 37.5, lon: 127.0 }, { ident: 'B', lat: 37.6, lon: 127.1 }] }]));
    localStorage.setItem('trkColor', '#ff5252');
    localStorage.setItem('tpFolders', JSON.stringify([{ name: '옛폴더', icon: '🚁', pts: [{ name: 'H1', lat: 37.4, lon: 127.0, show: true }] }]));
  });
  await page.reload(); await ready(page); await page.waitForTimeout(300);
  const mig = await page.evaluate(() => ({ f: tpTrkFolders(), mk: tpFolderMk(tpFolders()[0]),
    emoji: [...document.querySelectorAll('.tp-pt-icon')].map(e => e.innerText).join('|') }));
  t.ok(mig.f.length === 1 && mig.f[0].name === '기본' && mig.f[0].trks[0].name === 'OLD1', '예전 트랙은 "기본" 트랙 폴더로 옮긴다');
  t.eq(mig.f[0].st.color, '#ff5252', '예전에 고른 선 색을 그 폴더 색으로 잇는다');
  t.ok(mig.mk.shape === 'emoji' && /🚁/.test(mig.emoji) && /H1/.test(mig.emoji), '예전 폴더 아이콘(이모지)은 그대로 보인다');

  // ── ② 새 포인트 폴더는 앞 폴더와 다른 모양·색으로 시작 ──────────────
  await page.evaluate(() => { setSolo('cdu'); switchMode('TRACKPOINT'); tpSetTab('POINT'); });
  for (const nm of ['착륙장', '장애물']) {
    await page.click('#mainContentArea [data-act="tpFolderAdd"]');
    await dlgOk(page, nm);
  }
  const fds = await page.evaluate(() => tpFolders().map(f => f.mk));
  t.ok(fds[1] && fds[2] && fds[1].shape !== fds[2].shape && fds[1].color !== fds[2].color,
    `새 폴더마다 기호·색이 다르다 (${fds[1].shape}/${fds[1].color} · ${fds[2].shape}/${fds[2].color})`);
  const rows = await page.evaluate(() => document.querySelectorAll('#mainContentArea .tp-folder-row svg').length);
  t.ok(rows >= 2, '폴더 목록에 그 폴더의 기호를 미리 보여 준다');

  // 포인트를 넣고 지도에 띄운다
  await page.evaluate(() => {
    const f = tpFolders();
    f[1].pts.push({ name: 'LZ1', lat: 37.45, lon: 127.05, show: true }, { name: 'LZ2', lat: 37.46, lon: 127.06, show: true });
    f[2].pts.push({ name: 'TOWER', lat: 37.47, lon: 127.07, show: true });
    localStorage.setItem('tpFolders', JSON.stringify(f));
    _tpRenderMapPoints();
  });

  // ── ③ 모양 고치기 — 기호·색·크기·이름표 ─────────────────────────────
  await page.click('#mainContentArea [data-act="tpStyleOpen"][data-arg=\'["pt",1]\']');
  const ed = await page.evaluate(() => document.getElementById('mainContentArea').innerText);
  t.ok(/포인트 모양/.test(ed) && /기호/.test(ed) && /크기/.test(ed) && /이름표/.test(ed), '폴더 모양 화면: 기호·색·크기·이름표');
  await page.click('#mainContentArea [data-act="tpStyleSet"][data-arg=\'["shape","star"]\']');
  await page.click('#mainContentArea [data-act="tpStyleSet"][data-arg=\'["color","#e040fb"]\']');
  await page.click('#mainContentArea [data-act="tpStyleSet"][data-arg=\'["size","L"]\']');
  const mapMk = await page.evaluate(() => {
    let out = [];
    _tpPointLayer.eachLayer(m => { if (m._tp && m._tp.fi === 1) out.push(m.getElement().innerHTML); });
    return { n: out.length, html: out[0] || '', mk: tpFolders()[1].mk };
  });
  t.ok(mapMk.mk.shape === 'star' && mapMk.mk.color === '#e040fb' && mapMk.mk.size === 'L', '고른 모양이 폴더에 남는다');
  t.ok(mapMk.n === 2 && /#e040fb/.test(mapMk.html) && /width="28"/.test(mapMk.html), '지도 위 그 폴더 포인트가 곧바로 별·보라·크게 바뀐다');
  t.ok(/LZ1/.test(mapMk.html), '이름표가 기호 옆에 붙는다');
  // 다른 폴더는 그대로
  const other = await page.evaluate(() => { let h = ''; _tpPointLayer.eachLayer(m => { if (m._tp && m._tp.fi === 2) h = m.getElement().innerHTML; }); return h; });
  t.ok(other && !/#e040fb/.test(other), '다른 폴더의 기호는 그대로다');

  // 이름표 '확대 시' — 줌 10 미만이면 이름이 없다
  await page.click('#mainContentArea [data-act="tpStyleSet"][data-arg=\'["label","auto"]\']');
  const lbl = await page.evaluate(async () => {
    const has = () => { let n = 0; _tpPointLayer.eachLayer(m => { if (m._tp && m._tp.fi === 1 && m.getElement() && m.getElement().querySelector('.tp-lbl')) n++; }); return n; };
    leafMap.setView([37.45, 127.05], 8, { animate: false }); await new Promise(r => setTimeout(r, 200));
    const far = has();
    leafMap.setView([37.45, 127.05], 12, { animate: false }); await new Promise(r => setTimeout(r, 200));
    return { far, near: has() };
  });
  t.ok(lbl.far === 0 && lbl.near === 2, `'확대 시' 이름표: 멀리서는 숨고 가까이서 보인다 (${lbl.far} → ${lbl.near})`);

  // 핀은 아래 끝이 그 자리, 원은 가운데가 그 자리
  const anchor = await page.evaluate(() => {
    const f = tpFolders();
    f[1].mk.shape = 'pin'; const pin = _tpPointIcon(f[1], f[1].pts[0]).options.iconAnchor;
    f[1].mk.shape = 'circle'; const cir = _tpPointIcon(f[1], f[1].pts[0]).options.iconAnchor;
    return { pin, cir };
  });
  t.ok(anchor.pin[1] === 28 && anchor.cir[1] === 14, '핀은 끝, 원은 가운데가 그 좌표다');

  // 포인트 하나만 다른 아이콘 → 폴더 모양으로 되돌리기
  await page.click('#mainContentArea [data-act="tpStyleClose"]');
  await page.evaluate(() => { tpFolderOpen(1); });
  await page.click('#mainContentArea [data-act="tpPickIcon"][data-arg=\'["point",1,0]\']');
  await page.click('#mainContentArea [data-act="tpApplyIcon"][data-arg=\'["⚓"]\']');
  const ov = await page.evaluate(() => { let h = ''; _tpPointLayer.eachLayer(m => { if (m._tp && m._tp.fi === 1 && m._tp.pi === 0) h = m.getElement().innerText; }); return { icon: tpFolders()[1].pts[0].icon, h }; });
  t.ok(ov.icon === '⚓' && /⚓/.test(ov.h), '포인트 하나만 다른 아이콘으로 바꿀 수 있다');
  await page.evaluate(() => tpStyleOpen('pt', 1));
  t.ok(/개별 아이콘 1개/.test(await page.evaluate(() => document.getElementById('mainContentArea').innerText)), '개별 아이콘이 있으면 모양 화면에서 알려 준다');
  await page.click('#mainContentArea [data-act="tpStyleResetPoints"]');
  t.eq(await page.evaluate(() => tpFolders()[1].pts[0].icon), undefined, '한 번에 폴더 모양으로 되돌린다');
  await page.click('#mainContentArea [data-act="tpStyleClose"]');

  // ── ④ 트랙 폴더 — 선 색·모양·굵기·화살표·테두리·점 ──────────────────
  await page.evaluate(() => { tpSetTab('TRACK'); });
  await page.click('#mainContentArea [data-act="tpTrkFolderAdd"]');
  await dlgOk(page, '훈련 항로');
  const tf = await page.evaluate(() => tpTrkFolders().map(f => f.st.color));
  t.ok(tf.length === 2 && tf[0] !== tf[1], `새 트랙 폴더는 다른 색으로 시작 (${tf.join(' · ')})`);
  // 비행계획을 이 폴더의 트랙으로
  await page.evaluate(() => {
    S.wps = [{ ident: 'P1', lat: 37.40, lon: 126.90 }, { ident: 'P2', lat: 37.50, lon: 127.00 }, { ident: 'P3', lat: 37.55, lon: 127.20 }];
    tpTrkFolderOpen(1);
  });
  await page.click('#mainContentArea [data-act="tpSaveTrackFromFP"]');
  await dlgOk(page, '북쪽 길');
  const t1 = await page.evaluate(() => {
    leafMap.setView([37.48, 127.05], 10, { animate: false });
    const tr = tpTrkFolders()[1].trks[0];
    return { name: tr.name, show: tr.show, lines: document.querySelectorAll('path.tp-trk-line').length };
  });
  t.ok(t1.name === '북쪽 길' && t1.show, '비행계획을 그 폴더의 트랙으로 저장하고 바로 띄운다');
  // 다른 폴더의 트랙도 함께 띄울 수 있다
  await page.evaluate(() => { const f = tpTrkFolders(); f[0].trks[0].show = true; localStorage.setItem('tpTrkFolders', JSON.stringify(f)); tpRenderTracks(); });
  const both = await page.evaluate(() => [...document.querySelectorAll('path.tp-trk-line')].map(p => p.getAttribute('stroke')));
  t.ok(both.length === 2 && both[0] !== both[1], `여러 폴더의 트랙을 함께, 폴더 색으로 그린다 (${both.join(' · ')})`);

  await page.click('#mainContentArea [data-act="tpStyleOpen"][data-arg=\'["trk",1]\']');
  const ted = await page.evaluate(() => document.getElementById('mainContentArea').innerText);
  t.ok(/선 모양/.test(ted) && /굵기/.test(ted) && /방향 화살표/.test(ted) && /테두리/.test(ted), '트랙 선 화면: 색·선 모양·굵기·화살표·테두리');
  const lineOf = () => page.evaluate(() => {
    let el = null; _tpTrackLayer.eachLayer(l => { if (l._tp && l._tp.fi === 1) el = l.getElement(); });
    return el ? { da: el.getAttribute('stroke-dasharray'), w: el.getAttribute('stroke-width'), c: el.getAttribute('stroke'), cap: el.getAttribute('stroke-linecap') } : null;
  });
  await page.click('#mainContentArea [data-act="tpStyleSet"][data-arg=\'["dash","dash"]\']');
  await page.click('#mainContentArea [data-act="tpStyleSet"][data-arg=\'["weight",6]\']');
  await page.click('#mainContentArea [data-act="tpStyleSet"][data-arg=\'["color","#ffd54f"]\']');
  let L1 = await lineOf();
  t.ok(L1 && L1.da === '24 15' && L1.w === '6' && L1.c === '#ffd54f', `파선·6px·노랑이 곧바로 지도에 (${JSON.stringify(L1)})`);
  await page.click('#mainContentArea [data-act="tpStyleSet"][data-arg=\'["dash","dot"]\']');
  L1 = await lineOf();
  t.ok(L1.da === '0.1 14.399999999999999' || /^0\.1 14\.4/.test(L1.da), `점선은 둥근 점으로 (${L1.da})`);
  t.eq(L1.cap, 'round', '점선은 끝이 둥글다(점으로 보이게)');

  const extras = async () => page.evaluate(() => ({
    arrows: document.querySelectorAll('.tp-trk-arrow').length,
    dots: document.querySelectorAll('path.tp-trk-dot').length,
    casing: (() => { let n = 0; _tpTrackLayer.eachLayer(l => { if (l.options.className === 'tp-trk-casing') n++; }); return n; })(),
  }));
  const e0 = await extras();
  await page.click('#mainContentArea [data-act="tpStyleSet"][data-arg=\'["arrows"]\']');
  await page.click('#mainContentArea [data-act="tpStyleSet"][data-arg=\'["dots"]\']');
  await page.click('#mainContentArea [data-act="tpStyleSet"][data-arg=\'["casing"]\']');
  const e1 = await extras();
  t.ok(e0.arrows === 0 && e1.arrows > 0, `방향 화살표를 켜면 선을 따라 화살표가 놓인다 (${e1.arrows}개)`);
  t.ok(e0.dots === 0 && e1.dots === 3, `지점 점을 켜면 지점마다 점 (${e1.dots}개)`);
  t.ok(e0.casing === 2 && e1.casing === 1, '테두리를 끄면 그 폴더 트랙의 밑띠만 빠진다');
  // 화살표는 처음 → 끝 방향을 가리킨다(P1→P2 는 북동쪽: 화면 각도 −90°~0°)
  const ang = await page.evaluate(() => {
    const tr = tpTrkFolders()[1].trks[0];
    const s = trkArrowSpots(tr.pts.map(p => [p.lat, p.lon]), 60, null);
    return s[0].deg;
  });
  t.ok(ang < 0 && ang > -90, `화살표는 진행 방향(북동)을 가리킨다 (${ang.toFixed(0)}°)`);
  // 줌을 바꾸면 화살표 간격(화면 px)을 지킨다
  const zoomed = await page.evaluate(async () => {
    const n10 = document.querySelectorAll('.tp-trk-arrow').length;
    leafMap.setView([37.48, 127.05], 9, { animate: false }); await new Promise(r => setTimeout(r, 200));
    return { n10, n9: document.querySelectorAll('.tp-trk-arrow').length };
  });
  t.ok(zoomed.n9 < zoomed.n10, `축소하면 화살표 수가 줄어 겹치지 않는다 (${zoomed.n10} → ${zoomed.n9})`);
  await page.click('#mainContentArea [data-act="tpStyleClose"]');

  // 폴더 목록에 선 미리보기
  await page.evaluate(() => tpTrkFolderBack());
  const prev = await page.evaluate(() => [...document.querySelectorAll('#mainContentArea .tp-folder-row svg line')].map(l => l.getAttribute('stroke-dasharray')));
  t.ok(prev.some(d => d && d.startsWith('0.1')), '트랙 폴더 목록에서 선 모양을 미리 본다');

  // KML 에 선 색·굵기를 담는다
  const kml = await page.evaluate(() => { tpTrkFolderOpen(1); window.__dl = []; _trkDownload = (n, x) => window.__dl.push(x); tpExportTrack(0, 'kml'); return window.__dl[0]; });
  t.ok(/<color>ff4fd5ff<\/color>/.test(kml) && /<width>6<\/width>/.test(kml), 'KML 로 내보내면 선 색·굵기도 담는다');

  // 다른 폴더로 옮기기
  await page.evaluate(() => { tpMoveTrack(0); });
  await dlgOk(page, '1');
  const mv = await page.evaluate(() => tpTrkFolders().map(f => f.trks.map(x => x.name).join(',')));
  t.ok(mv[0] === 'OLD1,북쪽 길' && mv[1] === '', `트랙을 다른 폴더로 옮긴다 (${mv.join(' | ')})`);

  // ── ⑤ 새로고침해도 띄워 둔 포인트·트랙과 모양이 그대로 ──────────────
  await page.reload(); await ready(page); await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({
    lines: [...document.querySelectorAll('path.tp-trk-line')].map(p => p.getAttribute('stroke')),
    pts: document.querySelectorAll('.tp-pt-icon').length,
  }));
  t.ok(after.lines.length === 2 && after.lines.every(c => c === '#ff5252'), `다시 열어도 띄워 둔 트랙이 폴더 모양으로 보인다 (${after.lines.join(',')})`);
  t.eq(after.pts, 4, '다시 열어도 띄워 둔 포인트가 그대로 보인다');
  t.eq(await page.evaluate(() => (window.__errs || []).length), 0, '오류 없음');
}
