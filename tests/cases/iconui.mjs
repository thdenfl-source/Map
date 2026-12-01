// 아이콘 완성도 — 한 벌 · 규격 · 뜻의 색 · 상태 · 위험 모양 · 탭 · 지도 기호 · 범례 · 앱 아이콘 · 이름표
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const name = '아이콘(한 벌·뜻·탭·앱 아이콘·이름표)';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// 글 속 활자 기호(화살표 · ✓ · ✖ · ▲ …)는 글의 일부라 둔다. 컬러 그림 문자만 잡는다.
const SCAN = `(() => {
  const ok = /[\\u2190-\\u21FF\\u2300-\\u23FF\\u25A0-\\u25FF\\u2700-\\u27BF\\u2B00-\\u2BFF\\u00A9\\u00AE\\u2122\\u203C\\u2049\\u2139]/u;
  const bad = [];
  document.querySelectorAll('#cdu-wrap, #fp-wrap, #map-lsk, #map-more, #map-status, #phone-bar, #ui-sheet-back, .leaflet-popup-pane').forEach(root => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const n = w.currentNode, p = n.parentElement;
      if (!p || p.closest('[data-keep-emoji], [data-act="tpStyleSet"], [data-act="tpApplyIcon"]')) continue;
      if (!p.getClientRects().length) continue;
      for (const ch of n.nodeValue.match(/\\p{Extended_Pictographic}/gu) || []) if (!ok.test(ch)) bad.push(ch + '@' + (p.className || p.tagName));
    }
  });
  return bad;
})()`;

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'ILSAN', lat: 37.639, lon: 126.80 }, { ident: 'RKSI', lat: 37.46, lon: 126.44 }];
    S.awp = 1; updateWpMarkers(); updateNav();
  });

  // ── 1 · 2 · 3 · 6  이모지 없이 한 벌 ─────────────────────────────
  const scan = {};
  for (const [k, fn] of [['home', () => { navGo('cdu'); switchMode('HOME'); }], ['set', () => { navGo('cdu'); switchMode('SETTINGS'); }],
                         ['plan', () => { navGo('plan'); fpGo('LIST'); }], ['map', () => navGo('map')]]) {
    await page.evaluate(fn);
    await page.waitForTimeout(400);
    scan[k] = await page.evaluate(s => eval(s), SCAN);
  }
  // Setting 의 묶음을 모두 펴 본다
  await page.evaluate(() => { navGo('cdu'); switchMode('SETTINGS'); document.querySelectorAll('#mainContentArea details').forEach(d => { d.open = true; }); });
  await page.waitForTimeout(300);
  scan.setAll = await page.evaluate(s => eval(s), SCAN);
  for (const [k, v] of Object.entries(scan)) t.eq(v.length, 0, `${k} 화면에 컬러 이모지가 없다${v.length ? ' (' + v.slice(0, 5).join(' ') + ')' : ''}`);

  const foot = await page.evaluate(async () => {
    navGo('cdu'); switchMode('HOME');
    await new Promise(r => setTimeout(r, 50));
    const spans = [...document.querySelectorAll('#footerNav .nav-btn > span')];
    const szOf = s => { const g = s.querySelector('svg.ic'); return g ? parseFloat(getComputedStyle(g).width) : 0; };
    const cduSz = spans.map(szOf);
    navGo('plan'); fpGo('LIST');
    await new Promise(r => setTimeout(r, 50));
    const fp = [...document.querySelectorAll('#fp-footer-nav .fp-nav-btn > span')];
    const all = spans.concat(fp);
    // CDU · PLAN 은 화면 폭에 맞춰 통째로 키우므로(transform) 그린 크기가 아니라 정한 크기를 본다
    const sz = cduSz.concat(fp.map(szOf));
    return { n: all.length, svg: all.filter(s => s.querySelector('svg.ic')).length, sz: [...new Set(sz)],
             names: all.map(s => (s.querySelector('svg') || {}).dataset?.ic).join(',') };
  });
  t.ok(foot.n >= 6 && foot.svg === foot.n, `아래 단추 줄은 모두 선 아이콘 (${foot.svg}/${foot.n} · ${foot.names})`);
  t.ok(foot.sz.length === 1 && foot.sz[0] === 16, `아래 단추 아이콘은 한 크기 16px (${foot.sz})`);

  // ── 4 · 5  규격 · 한 모음 ────────────────────────────────────────
  const spec = await page.evaluate(() => {
    navGo('cdu'); switchMode('HOME');
    const home = [...document.querySelectorAll('#mainContentArea .icon-box > svg')];
    const all = [...document.querySelectorAll('svg.ic')];
    return {
      homeN: home.length, homeShared: home.filter(s => s.classList.contains('ic') && ICON_PATHS[s.dataset.ic]).length,
      checklist: (document.querySelector('[data-home="check"] svg') || {}).dataset?.ic,
      stroke: [...new Set(all.map(s => s.getAttribute('stroke-width')))],
      sizes: ['s', 'm', 'l'].map(k => { const d = document.createElement('div'); d.innerHTML = icon('map', k); document.body.appendChild(d); const w = d.firstChild.getBoundingClientRect().width; d.remove(); return w; }),
      ext: document.querySelectorAll('.home-ext svg[data-ic="external"]').length,
    };
  });
  t.ok(spec.homeN >= 20 && spec.homeShared === spec.homeN, `CDU 홈 칸 그림은 같은 모음(00-icons)에서 (${spec.homeShared}/${spec.homeN})`);
  t.eq(spec.checklist, 'checklist', '체크리스트 칸은 체크리스트 그림');
  t.ok(spec.stroke.length === 1 && spec.stroke[0] === '2', `선 굵기는 하나 (${spec.stroke})`);
  t.ok(spec.sizes.join() === '14,18,24', `크기 세 단계 14 · 18 · 24px (${spec.sizes})`);
  t.ok(spec.ext >= 5, `바깥 링크 칸은 정식 아이콘으로 표시 (${spec.ext}곳)`);

  // ── 7 · 9  뜻의 색 · 상태 ─────────────────────────────────────────
  const cat = await page.evaluate(async () => {
    navGo('plan'); fpGo('LIST');
    await new Promise(r => setTimeout(r, 50));
    const g = n => { const s = document.querySelector(`#fp-wrap svg.ic[data-ic="${n}"]`); return s ? [...s.classList].find(c => c.startsWith('cat-')) || '' : 'none'; };
    const col = c => { const d = document.createElement('div'); d.innerHTML = icon('map', c); document.body.appendChild(d); const v = getComputedStyle(d.firstChild).color; d.remove(); return v; };
    const foot = document.querySelector('#fp-footer-nav svg.ic');
    const b = document.createElement('button'); b.className = 'active'; b.innerHTML = icon('hold'); document.body.appendChild(b);
    const on = getComputedStyle(b.firstChild).fillOpacity; b.className = 'off'; const off = getComputedStyle(b.firstChild).opacity; b.remove();
    return { brief: g('brief'), map: g('map'), qr: g('qr'), prep: col('cat-prep'), wx: col('cat-wx'), footPlain: !/cat-/.test(foot.getAttribute('class')), on, off };
  });
  t.ok(cat.brief === 'cat-prep' && cat.map === 'cat-nav' && cat.qr === 'cat-tool', `PLAN 단추 아이콘은 뜻의 색 (브리핑 ${cat.brief} · 지도 ${cat.map} · QR ${cat.qr})`);
  t.ok(cat.prep === 'rgb(0, 224, 122)' && cat.wx === 'rgb(255, 204, 68)', 'CDU 홈 묶음 색과 같다(비행 준비 초록 · 기상 노랑)');
  t.eq(cat.footPlain, true, '아래 단추 줄에는 뜻의 색을 칠하지 않는다');
  t.ok(+cat.on > 0.1 && +cat.off < 0.6, `켜짐은 속이 차고 못 누름은 흐리다 (${cat.on} · ${cat.off})`);

  // ── 8 · 11 · 12  위험 모양 · PLAN 목록 · 기상 점 ───────────────────
  const row = await page.evaluate(() => {
    const r = document.querySelector('.fp-wp-row[data-i="1"]');
    const wx = document.querySelector('.wx-dot');
    const lv = legLvHtml('bad') + '|' + legLvHtml('warn') + '|' + legLvHtml('ok');
    const el = document.getElementById('terrain-alert');
    inhibTaws = true; el.className = 'on'; el.textContent = '지형'; alertStackTick();
    const bg = ['0'].map(() => getComputedStyle(el, '::before').backgroundImage)[0];
    el.className = ''; alertStackTick(); inhibTaws = false;
    return { grip: (r.querySelector('.fp-wp-grip svg') || {}).dataset?.ic, hold: (r.querySelector('.fp-wp-hold svg') || {}).dataset?.ic,
             del: (r.querySelector('.fp-wp-del svg') || {}).dataset?.ic, delLbl: r.querySelector('.fp-wp-del').getAttribute('aria-label'),
             holdW: Math.round(r.querySelector('.fp-wp-hold').getBoundingClientRect().width),
             wxBorder: wx ? getComputedStyle(wx).borderTopStyle : '', lv, bg };
  });
  t.ok(row.grip === 'grip' && row.hold === 'hold' && row.del === 'x' && row.delLbl === '이 지점 지우기', 'PLAN 줄의 손잡이 · HOLD · 지우기가 아이콘(이름표 있음)');
  t.ok(/data-ic="warn"/.test(row.lv.split('|')[0]) && /data-ic="caution"/.test(row.lv.split('|')[1]) && /data-ic="ok"/.test(row.lv.split('|')[2]),
    '구간 고도 판정도 모양으로: 문제 = 세모 · 주의 = 동그라미 ! · 괜찮음 = ✓');
  t.ok(/svg/.test(row.bg), '경보 이름표 앞에 단계 모양(세모)');
  t.eq(row.wxBorder, 'dashed', '기상 자료가 없으면 점선 동그라미(색 없는 점과 다르게)');

  // ── 13  위쪽 탭 ───────────────────────────────────────────────────
  const tab = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('#phone-bar [data-nav]')];
    const fs2 = tabs.map(b => getComputedStyle(b.querySelector('.tab-t')).fontSize);
    const g = document.getElementById('phone-gps-btn');
    gpsMode = true; updateGpsBtn(); const lit = getComputedStyle(g.querySelector('.tab-t'), '::before').boxShadow; gpsMode = false; updateGpsBtn();
    return { svg: tabs.every(b => b.querySelector('svg.ic')), fs: [...new Set(fs2)], gpsSvg: !!g.querySelector('svg.ic'), lit,
             reload: (document.querySelector('#phone-reload-btn svg') || {}).dataset?.ic, reloadLbl: document.getElementById('phone-reload-btn').getAttribute('aria-label') };
  });
  t.ok(tab.svg && tab.fs.length === 1, `창 탭 넷은 아이콘 + 같은 글자 크기 (${tab.fs})`);
  t.ok(tab.gpsSvg && tab.lit !== 'none', 'GPS 스위치는 아이콘 + 켜지면 점등');
  t.ok(tab.reload === 'refresh' && /새로고침/.test(tab.reloadLbl), '⟳ 는 새로고침 아이콘 · 이름표');

  // ── 14 · 15 · 16  지도 기호 · 설명창 · 범례 ───────────────────────
  const mp = await page.evaluate(async () => {
    navGo('map');
    leafMap.setView([36.5, 128.5], 10, { animate: false });
    await new Promise(r => setTimeout(r, 300));
    const lbls = [...document.querySelectorAll('#map .ndb-lbl')].slice(0, 3).map(e => getComputedStyle(e));
    const html = _mapSymPopup({ title: 'X', color: '#000', name: 'ANDONG', lat: 36.5, lon: 128.7, extra: [{ label: 'ℹ 정보', onclick: 'x()', fg: '#000', bg: '#fff' }] });
    const pop = L.popup().setLatLng([36.5, 128.5]).setContent(html).openOn(leafMap);
    await new Promise(r => setTimeout(r, 100));
    const pp = document.querySelector('.leaflet-popup-content');
    const r = { lblFont: [...new Set(lbls.map(c => c.fontSize + ' ' + c.borderRadius))], popIc: pp.querySelectorAll('svg.ic').length,
                popEmoji: /[📋✈ℹ]/u.test(pp.textContent), btnH: Math.round(pp.querySelector('span[onclick]').getBoundingClientRect().height) };
    leafMap.closePopup();
    legendOpen();
    const lg = document.getElementById('legend-sheet').textContent;
    r.lgAc = /내 항공기/.test(lg) && /거리 링/.test(lg) && /경고/.test(lg) && document.querySelectorAll('#legend-sheet .lg-al svg.ic').length === 3;
    legendClose();
    return r;
  });
  t.ok(mp.lblFont.length === 1 && /10px 3px/.test(mp.lblFont[0]), `지도 이름표는 같은 글꼴 · 모서리 (${mp.lblFont})`);
  t.ok(mp.popIc >= 3 && !mp.popEmoji && mp.btnH >= 30, `설명창 단추도 선 아이콘 · 손가락 크기 (${mp.popIc}개 · ${mp.btnH}px)`);
  t.eq(mp.lgAc, true, '지도 기호 보기에 내 항공기 · 거리 링 · 경보 세 모양');

  // ── 17 · 18  앱 아이콘 ────────────────────────────────────────────
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const has = f => fs.existsSync(path.join(ROOT, f));
  const pngSize = f => { const b = fs.readFileSync(path.join(ROOT, f)); return [b.readUInt32BE(16), b.readUInt32BE(20)].join('x'); };
  const mask = man.icons.filter(i => i.purpose === 'maskable');
  t.ok(mask.length === 2 && mask.every(i => /maskable/.test(i.src) && has(i.src)), '둥글게 잘리는 기기용 아이콘을 따로 둔다');
  t.ok(man.icons.filter(i => i.purpose === 'any').every(i => has(i.src)) && pngSize('icon-512.png') === '512x512' && pngSize('icon.png') === '192x192', '앱 아이콘 파일 · 크기');
  t.ok(Array.isArray(man.shortcuts) && man.shortcuts.length === 3 && man.shortcuts.every(s => /\?go=/.test(s.url) && has(s.icons[0].src)), '홈 화면 바로가기 셋(지도 · NRST · PLAN) · 아이콘');
  const svgTxt = fs.readFileSync(path.join(ROOT, 'icon.svg'), 'utf8');
  t.ok(!/<text/.test(svgTxt), '앱 아이콘에 글자가 없다(작게 봐도 읽힌다)');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  t.ok(['icon-maskable-512.png', 'shortcut-nrst.png', 'js/16-iconui.js'].every(f => sw.includes(f)), '새 파일은 오프라인 캐시에도');

  // ── 19  야간 ─────────────────────────────────────────────────────
  const night = await page.evaluate(async () => {
    navGo('plan'); fpGo('LIST');
    await new Promise(r => setTimeout(r, 50));
    nightMode = true; applyNightMode();
    const f = getComputedStyle(document.querySelector('#fp-wrap svg.ic[class*="cat-"]')).filter;
    nightMode = false; applyNightMode();
    return f;
  });
  t.ok(/saturate/.test(night), `야간에는 뜻의 색을 한 단계 누른다 (${night})`);

  // ── 20  이름표 · 길게 누르면 이름 ─────────────────────────────────
  const aria = await page.evaluate(async () => {
    navGo('map');
    await new Promise(r => setTimeout(r, 500));
    ariaLabelPass(document);
    const miss = [...document.querySelectorAll('#map-lsk button, #map-more button, #phone-bar button, #map-status [data-act], .nav-btn, .fp-nav-btn')]
      .filter(b => b.getClientRects().length && !b.getAttribute('aria-label') && !_ariaText(b)).map(b => b.id || b.className);
    const v = document.querySelector('#map-status [data-act="voiceToggle"]');
    const r = v ? v.getBoundingClientRect() : null;
    if (v) v.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + 3, clientY: r.top + 3 }));
    await new Promise(res => setTimeout(res, 600));
    const tip = (document.querySelector('.ic-tip') || {}).textContent || '';
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    return { miss, voice: v && v.getAttribute('aria-label'), tip };
  });
  t.eq(aria.miss.length, 0, `아이콘만 있는 단추에 모두 이름 ${aria.miss.slice(0, 4).join(',')}`);
  t.ok(/음성/.test(aria.voice || '') && /음성/.test(aria.tip), `길게 누르면 이름이 뜬다 (${aria.tip})`);

  await page.setViewportSize({ width: 1400, height: 900 });
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.slice(0, 2).join(' / ')}`);
}
