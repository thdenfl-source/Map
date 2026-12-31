// 디자인 10가지 — 글자 하한 · 흐린 글 대비 · 숫자 위계 · 토큰 · 모서리 · 색의 뜻 · 목록 줄 ·
//                 비었음/불러오는 중/못 받음 · 나눠 보기(좁은 칸 PFD · 경계 끌기) · 지도 이름표 겹침
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mjs';

export const name = '디자인 10가지';

// 어두운 바탕(#0c131a) 위 글자의 대비(WCAG)
const hx = h => { h = h.replace('#', ''); if (h.length === 3) h = [...h].map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

export async function run(page, t) {
  // ── 1 · 2 · 5 정적 — 앱 소스(js · css)에 9 · 10px 글자 · 흐린 회색 글이 다시 들어오지 않는다 ──
  const files = [...fs.readdirSync(path.join(ROOT, 'js')).filter(f => /^\d.*\.js$/.test(f)).map(f => path.join(ROOT, 'js', f)),
    ...fs.readdirSync(path.join(ROOT, 'css')).filter(f => f.endsWith('.css')).map(f => path.join(ROOT, 'css', f))];
  const tiny = [], dim = [];
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8'), rel = path.relative(ROOT, f);
    for (const m of s.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/g)) if (+m[1] < 11) tiny.push(`${rel}:${m[1]}px`);
    // 글자색 회색(채도 낮음) — 어두운 바탕에서 4.5:1 아래(아주 어두운 #000~#333 은 밝은 바탕 위 글이다)
    for (const m of s.matchAll(/(?<![-\w])color\s*:\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})(?![0-9a-fA-F])/g)) {
      const c = hx(m[1]), r = cr(c, [12, 19, 26]);
      if (/\[style\*=["']$/.test(s.slice(Math.max(0, m.index - 9), m.index))) continue;   // 글 안 스타일을 고쳐 주는 선택자([style*="color:#555"])
      if (Math.max(...c) - Math.min(...c) <= 48 && r >= 1.6 && r < 4.5) {
        const before = s.slice(Math.max(0, m.index - 400), m.index);
        const blk = before.slice(Math.max(before.lastIndexOf('{'), before.lastIndexOf('style="'), before.lastIndexOf("style='")));
        const lightBg = /background(?:-color)?\s*:\s*#(?:f|e|d|c)[0-9a-f]{2,5}\b/i.test(blk);
        if (!lightBg) dim.push(`${rel}:${m[1]}`);
      }
    }
  }
  t.ok(tiny.length === 0, `글자 크기는 11px 이상(--fs-xs) — 9 · 10px 없음 (${tiny.slice(0, 6).join(', ')})`);
  t.ok(dim.length === 0, `흐린 회색 글도 어두운 바탕에서 대비 4.5:1 이상 (${dim.slice(0, 6).join(', ')})`);
  const tok = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement), g = k => cs.getPropertyValue(k).trim();
    return { xs: g('--fs-xs'), t3: g('--c-text-3'), rxs: g('--r-xs'), rs: g('--r-s'), route: g('--c-route'), act: g('--c-active'), team: g('--c-team') };
  });
  t.ok(tok.xs === '11px' && cr(hx(tok.t3), [12, 19, 26]) >= 4.5 && tok.rxs === '4px' && tok.rs === '8px',
    `토큰 — 가장 작은 글 11px · 셋째 글자색 대비 4.5:1↑ · 모서리 단계 ${JSON.stringify(tok)}`);
  // 6 색의 뜻 — 항로 노랑 · 지금 가는 웨이포인트 주황 · 팀원 보라. 다음 방향 화살표는 팀원 색이 아니다
  const sem = await page.evaluate(() => {
    const e = document.querySelector('#map-nextwp .nw-ar') || (() => { const d = document.createElement('div'); d.id = 'map-nextwp'; d.innerHTML = '<span class="nw-ar">▲</span>'; document.body.appendChild(d); return d.firstChild; })();
    const c = getComputedStyle(e).color; return { c, rc: ROUTE_COLOR };
  });
  t.ok(sem.c === 'rgb(255, 90, 31)' && sem.rc === tok.route && tok.team === '#e040fb' && tok.act === '#ff5a1f',
    `색의 뜻 — 다음 방향 화살표는 '지금 가는 웨이포인트' 주황(팀원 보라와 나뉜다) ${JSON.stringify(sem)}`);

  // ── 8 화면 상태 — 비었음 · 불러오는 중(뼈대) · 못 받음(다시 시도) ──
  const st = await page.evaluate(() => {
    const d = document.createElement('div'); document.body.appendChild(d);
    d.innerHTML = uiEmptyHtml('✈', '없음', '할 일', 'tight') + uiLoadingHtml('받는 중…', 2) + uiErrorHtml('못 받았습니다', act('teamRoomsLoad'));
    const r = { empty: !!d.querySelector('.ui-empty.tight .ui-empty-t'), skel: d.querySelectorAll('.ui-skel').length,
      role: d.querySelector('.ui-loading').getAttribute('role'), retry: (d.querySelector('.ui-error-retry') || {}).dataset?.act,
      anim: getComputedStyle(d.querySelector('.ui-skel')).animationName };
    d.remove(); return r;
  });
  t.ok(st.empty && st.skel === 2 && st.role === 'status' && st.retry === 'teamRoomsLoad' && st.anim === 'ui-skel',
    `화면 상태 세 가지 — 비었음 · 불러오는 중(뼈대 줄) · 못 받음(↻ 다시 시도) ${JSON.stringify(st)}`);

  // ── 3 숫자 위계 · 4 토큰 — 비행 기록 카드: 비행시간 · 거리 · 최고 고도는 크게, 이름표는 작고 흐리게 ──
  const fl = await page.evaluate(async () => {
    const t0 = Date.parse('2026-12-20T01:00:00Z');
    const pts = Array.from({ length: 30 }, (_, i) => ({ lat: 37.5 + i * 0.002, lon: 126.8, altM: (500 + i * 50) * 0.3048, t: t0 + i * 60000 }));
    await flogPut(flogMake(pts, '디자인 카드'));
    setSolo('cdu'); switchMode('FLIGHTLOG');
    for (let i = 0; i < 40 && !document.querySelector('#flog-list .flog-card'); i++) await new Promise(r => setTimeout(r, 50));
    const card = document.querySelector('#flog-list .flog-card'), b = card.querySelector('.ui-stat b'), lb = card.querySelector('.ui-stat span'),
      h = card.querySelector('.flog-card-h b');
    const fs = e => parseFloat(getComputedStyle(e).fontSize);
    return { n: card.querySelectorAll('.ui-stat').length, big: fs(b), small: fs(lb), name: fs(h), txt: card.innerText.replace(/\s+/g, ' '),
      inl: card.querySelectorAll('[style]').length };
  });
  t.ok(fl.n === 3 && fl.big > fl.name && fl.big >= 15 && fl.small >= 11 && /비행시간/.test(fl.txt) && /최고 고도/.test(fl.txt) && fl.inl === 0,
    `비행 기록 카드 — 핵심 숫자 셋은 크게(${fl.big}px) · 이름 ${fl.name}px · 이름표 ${fl.small}px · 글 안 스타일 없음(${fl.inl})`);

  // ── 7 목록 줄 — 포인트 · 트랙 · 폴더 줄의 지우기는 늘 오른쪽 끝 · 같은 꼴 · 지우면 되돌리기 ──
  const li = await page.evaluate(async () => {
    appStore.set('tpFolders', [{ name: '시험 폴더', pts: [{ name: 'P1', lat: 37.5, lon: 126.9, show: true }, { name: 'P2', lat: 37.6, lon: 126.9, show: false }] }]);
    switchMode('TRACKPOINT'); tpSetTab('POINT');
    await new Promise(r => setTimeout(r, 100));
    const last = row => { const k = [...row.children].filter(c => c.getBoundingClientRect().width); return k[k.length - 1]; };
    const fRow = document.querySelector('#mainContentArea [data-act="tpFolderDel"]')?.parentElement;
    const fLast = fRow ? last(fRow) : null;
    tpFolderOpen(0); await new Promise(r => setTimeout(r, 100));
    const rows = [...document.querySelectorAll('#mainContentArea .tp-row')];
    const lastDel = rows.map(r => last(r)).map(e => e && e.classList.contains('ui-del') && e.dataset.act === 'tpDelPoint');
    const del = document.querySelector('#mainContentArea .tp-row .ui-del').getBoundingClientRect();
    const on = rows.map(r => r.classList.contains('on'));
    document.querySelector('#mainContentArea .tp-row .ui-del').click();
    await new Promise(r => setTimeout(r, 150));
    const undo = [...document.querySelectorAll('.ui-toast')].some(x => /되돌리기|되살리기|취소/.test(x.textContent));
    return { fLast: fLast ? (fLast.classList.contains('ui-del') ? fLast.dataset.act : fLast.className) : null, lastDel, w: Math.round(del.width), h: Math.round(del.height), on, undo };
  });
  t.ok(li.fLast === 'tpFolderDel' && li.lastDel.length === 2 && li.lastDel.every(Boolean) && li.w >= 39 && li.h >= 33 && li.on[0] && !li.on[1] && li.undo,
    `목록 줄 — 지우기(✕)는 폴더 · 포인트 줄 모두 오른쪽 끝 같은 꼴(${li.w}×${li.h}) · 지우면 되돌리기 알림 ${JSON.stringify(li)}`);

  // ── 9 나눠 보기 — 좁은 칸 PFD · 경계 끌기 ──
  await page.setViewportSize({ width: 690, height: 829 });
  await page.waitForTimeout(400);
  const sp = await page.evaluate(async () => {
    splitPctSet(0); toggleSplitView(true); splitSet('L', 'pfd'); splitSet('R', 'map');
    await new Promise(r => setTimeout(r, 400));
    const cb = document.querySelector('.ctrl-bar');
    const tops = new Set([...cb.querySelectorAll('.ctrl-group, .sw-group, .brg-tog-group, .nav-src-group, .susp-group, .rpt-group, .rec-group')]
      .filter(e => e.getBoundingClientRect().width).map(e => Math.round(e.getBoundingClientRect().top / 8)));
    const compact = document.body.classList.contains('pfd-compact'), ctrlH = cb.offsetHeight;
    // 경계를 끌어 왼쪽(PFD)을 넓힌다
    const d = document.getElementById('split-div'), r = d.getBoundingClientRect(), app = document.getElementById('app').getBoundingClientRect();
    const pw0 = document.getElementById('pfd-wrap').getBoundingClientRect().width;
    const ev = (type, x) => d.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, clientX: x, clientY: r.top + r.height / 2 }));
    ev('pointerdown', r.left + r.width / 2); ev('pointermove', app.left + app.width * 0.70); ev('pointerup', app.left + app.width * 0.70);
    await new Promise(r => setTimeout(r, 400));
    const pw1 = document.getElementById('pfd-wrap').getBoundingClientRect().width, saved = appStore.str('splitPct');
    const compact2 = document.body.classList.contains('pfd-compact');
    // 두 번 누르면 제 폭(반반)으로
    await new Promise(r => setTimeout(r, 400));
    const r2 = d.getBoundingClientRect();
    d.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 8, clientX: r2.left + 9, clientY: r2.top + 50 }));
    d.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 8, clientX: r2.left + 9, clientY: r2.top + 50 }));
    d.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 9, clientX: r2.left + 9, clientY: r2.top + 50 }));
    await new Promise(r => setTimeout(r, 400));
    const pw2 = document.getElementById('pfd-wrap').getBoundingClientRect().width;
    return { compact, ctrlH, rows: tops.size, vis: getComputedStyle(d).display, pw0: Math.round(pw0), pw1: Math.round(pw1), pw2: Math.round(pw2), saved, compact2, pct: _splitLeftPct() };
  });
  t.ok(sp.compact && sp.ctrlH <= 110 && sp.vis === 'flex', `좁은 칸(폴드 345px)의 PFD — 조작부를 작게 접는다(높이 ${sp.ctrlH}px · 종전 약 200px)`);
  t.ok(sp.pw1 > sp.pw0 + 80 && /^7\d$/.test(String(sp.saved)) && !sp.compact2, `두 창 경계를 끌면 폭이 바뀌고 기억한다 — 넓어진 PFD 는 다시 보통 조작부 ${JSON.stringify(sp)}`);
  t.ok(Math.abs(sp.pw2 - sp.pw0) < 6 && sp.pct === 50, `경계를 두 번 누르면 제 폭으로 돌아간다 (${sp.pw2} ≈ ${sp.pw0})`);
  // 한 창(세로 폰)에서는 좁은 칸 PFD 가 아니다 · 경계도 숨는다
  await page.setViewportSize({ width: 412, height: 915 });
  await page.waitForTimeout(500);
  const one = await page.evaluate(async () => { navGo('pfd'); await new Promise(r => setTimeout(r, 300));
    return { compact: document.body.classList.contains('pfd-compact'), div: getComputedStyle(document.getElementById('split-div')).display }; });
  t.ok(!one.compact && one.div === 'none', `보통 폰(한 창)은 조작부 그대로 · 경계 없음 ${JSON.stringify(one)}`);
  await page.evaluate(() => { splitPctSet(0); toggleSplitView(false); navGo('map'); });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(300);

  // ── 10 지도 이름표 겹침 — 다른 항공기(팀원) 이름표는 NDB · 픽스 이름표에 가리지 않는다 ──
  const dc = await page.evaluate(async () => {
    navGo('map'); leafMap.setView([37.45, 126.85], 11, { animate: false });
    await new Promise(r => setTimeout(r, 200));
    const c = leafMap.getCenter();
    const mk = (cls, txt) => L.marker(c, { icon: L.divIcon({ className: '', iconSize: [10, 10], html: `<span class="${cls}" style="position:absolute;white-space:nowrap">${txt}</span>` }) }).addTo(leafMap);
    const a = mk('fix-lbl', 'FIXAAAAA'), b = mk('team-l', '팀원 한빛'), n = mk('ndb-lbl', 'NDBXXXX');
    await new Promise(r => setTimeout(r, 50));
    mapDeclutter();
    const vis = s => document.querySelector(`#map .${s}`) && [...document.querySelectorAll(`#map .${s}`)].some(e => e.style.visibility !== 'hidden' && /팀원|FIXAAAAA|NDBXXXX/.test(e.textContent));
    const r = { team: vis('team-l'), fix: [...document.querySelectorAll('#map .fix-lbl')].find(e => e.textContent === 'FIXAAAAA').style.visibility,
      ndb: [...document.querySelectorAll('#map .ndb-lbl')].find(e => e.textContent === 'NDBXXXX').style.visibility, prio: LBL_PRIO.map(x => x[0]).slice(0, 3).join(',') };
    [a, b, n].forEach(m => m.remove());
    return r;
  });
  t.ok(dc.team && dc.fix === 'hidden' && dc.ndb === 'hidden' && dc.prio === '.team-l,.tfc-l,.wp-lbl',
    `겹치는 이름표 — 다른 항공기(팀원) 이름이 먼저 남고 픽스 · NDB 이름은 숨는다 ${JSON.stringify(dc)}`);
}
