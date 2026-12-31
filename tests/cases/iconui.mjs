// 아이콘 완성도 — 한 벌 · 규격 · 뜻의 색 · 상태 · 위험 모양 · 탭 · 지도 기호 · 범례 · 앱 아이콘 · 이름표
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { swHas } from '../lib/env.mjs';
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
      checklist: !!document.querySelector('[data-home="check"]'),
      stroke: [...new Set(all.map(s => s.getAttribute('stroke-width')))],
      sizes: ['s', 'm', 'l'].map(k => { const d = document.createElement('div'); d.innerHTML = icon('map', k); document.body.appendChild(d); const w = d.firstChild.getBoundingClientRect().width; d.remove(); return w; }),
      ext: document.querySelectorAll('.home-ext svg[data-ic="external"]').length,
    };
  });
  t.ok(spec.homeN >= 16 && spec.homeShared === spec.homeN, `CDU 홈 칸 그림은 같은 모음(00-icons)에서 (${spec.homeShared}/${spec.homeN})`);
  t.eq(spec.checklist, false, '체크리스트 칸은 없앴다(기종마다 달라서)');
  t.ok(spec.stroke.length === 1 && spec.stroke[0] === '2', `선 굵기는 하나 (${spec.stroke})`);
  t.ok(spec.sizes.join() === '14,18,24', `크기 세 단계 14 · 18 · 24px (${spec.sizes})`);
  t.ok(spec.ext >= 2, `바깥 링크 칸은 정식 아이콘으로 표시 (${spec.ext}곳 — METAR · NOTAM 은 앱 안 브리핑을 먼저 연다)`);

  // ── 7 · 9  뜻의 색 · 상태 ─────────────────────────────────────────
  const cat = await page.evaluate(async () => {
    navGo('plan'); fpGo('LIST');
    await new Promise(r => setTimeout(r, 50));
    const g = n => { const s = document.querySelector(`#fp-wrap svg.ic[data-ic="${n}"]`); return s ? [...s.classList].find(c => c.startsWith('cat-')) || '' : 'none'; };
    const col = c => { const d = document.createElement('div'); d.innerHTML = icon('map', c); document.body.appendChild(d); const v = getComputedStyle(d.firstChild).color; d.remove(); return v; };
    const foot = document.querySelector('#fp-footer-nav svg.ic');
    const b = document.createElement('button'); b.className = 'active'; b.innerHTML = icon('hold'); document.body.appendChild(b);
    const on = getComputedStyle(b.firstChild).fillOpacity; b.className = 'off'; const off = getComputedStyle(b.firstChild).opacity; b.remove();
    return { brief: g('brief'), map: g('map'), qr: g('link'), prep: col('cat-prep'), wx: col('cat-wx'), footPlain: !/cat-/.test(foot.getAttribute('class')), on, off };
  });
  t.ok(cat.brief === 'cat-prep' && cat.map === 'cat-nav' && cat.qr === 'cat-tool', `PLAN 단추 아이콘은 뜻의 색 (브리핑 ${cat.brief} · 지도 ${cat.map} · 공유 ${cat.qr})`);
  t.ok(cat.prep === 'rgb(0, 224, 122)' && cat.wx === 'rgb(255, 204, 68)', 'CDU 홈 묶음 색과 같다(비행 준비 초록 · 기상 노랑)');
  t.eq(cat.footPlain, true, '아래 단추 줄에는 뜻의 색을 칠하지 않는다');
  t.ok(+cat.on > 0.1 && +cat.off < 0.6, `켜짐은 속이 차고 못 누름은 흐리다 (${cat.on} · ${cat.off})`);

  // ── 8 · 11 · 12  위험 모양 · PLAN 목록 · 기상 점 ───────────────────
  const row = await page.evaluate(() => {
    const r = document.querySelector('.fp-wp-row[data-i="1"]');
    const wx = document.querySelector('.wx-dot');
    const el = document.getElementById('terrain-alert');
    inhibTaws = true; el.className = 'on'; el.textContent = '지형'; alertStackTick();
    const bg = ['0'].map(() => getComputedStyle(el, '::before').backgroundImage)[0];
    el.className = ''; alertStackTick(); inhibTaws = false;
    return { grip: (r.querySelector('.fp-wp-grip svg') || {}).dataset?.ic, hold: (r.querySelector('.fp-wp-hold svg') || {}).dataset?.ic,
             del: !!r.querySelector('.fp-wp-del'),
             holdW: Math.round(r.querySelector('.fp-wp-hold').getBoundingClientRect().width),
             wxBorder: wx ? getComputedStyle(wx).borderTopStyle : '', bg };
  });
  t.ok(row.grip === 'grip' && row.hold === 'hold' && !row.del, 'PLAN 줄의 손잡이 · HOLD 는 아이콘 — 지우기(✕)는 지점 카드 안으로');
  t.ok(/svg/.test(row.bg), '경보 이름표 앞에 단계 모양(세모)');
  t.eq(row.wxBorder, 'dashed', '기상 자료가 없으면 점선 동그라미(색 없는 점과 다르게)');

  // ── 13  위쪽 탭 ───────────────────────────────────────────────────
  const tab = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('#phone-bar [data-nav]')];
    const fs2 = tabs.map(b => getComputedStyle(b.querySelector('.tab-t')).fontSize);
    const g = document.getElementById('phone-gps-btn');
    gpsMode = true; updateGpsBtn(); const lit = getComputedStyle(g.querySelector('.tab-t'), '::before').boxShadow; gpsMode = false; updateGpsBtn();
    const all = [...tabs, document.getElementById('phone-ahrs-btn'), g];
    const cs = all.filter(b => !b.classList.contains('active') && !b.classList.contains('on')).map(b => getComputedStyle(b));   // 켜진 것은 초록 바탕 · 검정 글자
    gpsMode = true; updateGpsBtn(); const gOn = getComputedStyle(g); const gLine = getComputedStyle(g, '::before').backgroundColor, gCol = gOn.color; gpsMode = false; updateGpsBtn();
    return { svg: all.some(b => b.querySelector('svg')), fs: [...new Set(fs2)], lit, gLine, gCol,
             col: [...new Set(cs.map(c => c.color))], bg: [...new Set(cs.map(c => c.backgroundColor))],
             split: (document.querySelector('#phone-split-btn svg') || {}).dataset?.ic,
             reload: (document.querySelector('#phone-reload-btn svg') || {}).dataset?.ic, reloadLbl: document.getElementById('phone-reload-btn').getAttribute('aria-label') };
  });
  t.ok(!tab.svg && tab.fs.length === 1, `창 탭 · AHRS · GPS 는 그림 없이 글자만 · 같은 크기 (${tab.fs})`);
  t.ok(tab.col.join() === 'rgb(255, 255, 255)' && tab.bg.join() === 'rgb(0, 0, 0)', `꺼진 것은 검은 바탕 · 흰 글자로 통일 (${tab.col} · ${tab.bg})`);
  t.ok(/0, 204, 68/.test(tab.gLine) && tab.gCol === 'rgb(0, 0, 0)', `GPS 가 켜지면 테두리 안이 초록 · 글자는 검정 (${tab.gLine} · ${tab.gCol})`);
  t.eq(tab.split, 'split', '나눠 보기는 아이콘 그대로');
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
                popEmoji: /[📋✈ℹ]/u.test(pp.textContent), btnH: Math.round(pp.querySelector('span[data-onclick]').getBoundingClientRect().height) };
    leafMap.closePopup();
    legendOpen();
    const lg = document.getElementById('legend-sheet').textContent;
    r.lgAc = /내 항공기/.test(lg) && /거리 링/.test(lg) && /경고/.test(lg) && document.querySelectorAll('#legend-sheet .lg-al svg.ic').length === 3;
    legendClose();
    return r;
  });
  t.ok(mp.lblFont.length === 1 && /11px 4px/.test(mp.lblFont[0]), `지도 이름표는 같은 글꼴 · 모서리 (${mp.lblFont})`);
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
  t.ok(['icon-maskable-512.png', 'shortcut-nrst.png', 'js/16-iconui.js'].every(f => swHas(f)), '새 파일은 오프라인 캐시에도');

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
  // 화면 전체 감시자는 하나 — 바뀐 자리만 본다(시계 글자가 바뀌어도 문서 전체를 훑지 않는다)
  const one = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const o = ariaLabelPass, roots = [];
    ariaLabelPass = r => { roots.push(r); return o(r); };
    const box = document.createElement('div'); document.getElementById('map-wrap').appendChild(box);
    await wait(30); roots.length = 0;
    for (let i = 0; i < 3; i++) { box.textContent = '12:0' + i; await wait(30); }
    const whole = roots.filter(r => r === document || r === document.body).length, scoped = roots.length;
    box.innerHTML = '<button id="t-one" data-act="x">✕</button>'; await wait(30);
    const lbl = document.getElementById('t-one').getAttribute('aria-label');
    ariaLabelPass = o; box.remove();
    return { whole, scoped, lbl };
  });
  t.ok(one.whole === 0 && one.scoped >= 1 && one.lbl === '닫기', `바뀐 자리만 본다(문서 전체 ${one.whole}번) · 새 단추에 곧장 이름 (${one.lbl})`);

  await page.setViewportSize({ width: 1400, height: 900 });
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.slice(0, 2).join(' / ')}`);
}
