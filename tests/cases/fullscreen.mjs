// 화면 끝까지 — 기종에 따라 화면 아래에 빈 띠가 남던 것을 고친 것을 지킨다
//   1. 세로 폰 아래 안전영역(제스처 막대 · 3버튼 내비 · 홈 표시줄) — 지도는 띠까지 그리고,
//      단추 · 칸은 띠 위에 있다. PFD 조작부 · CDU 판도 띠 위. 아래 탭 줄이면 탭 줄이 띠를 덮는다
//   2. CDU 홈 — 키 판이 남는 높이를 채운다(세로로 긴 폰일수록 키가 길어진다 · 가로 폰은 종전 정사각형)
//   3. 창 높이(--app-h) — 셋(visualViewport · innerHeight · 문서) 중 큰 값, 키보드가 떠 있을 때만 줄인다
//   4. 설치형 앱 — 시스템 바 글자 흰색(DARK) · 창 바탕 검정(밝은 모드 폰의 흰 띠 방지)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mjs';
export const name = '화면 끝까지';

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

export async function run(page, t) {
  const browser = page.context().browser();
  const url = page.url();
  const fresh = async (vp) => {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, hasTouch: true });
    const p = await ctx.newPage();
    await p.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.abort('internetdisconnected'));
    await p.addInitScript(() => { try {
      localStorage.setItem('gpsDenied', '1'); localStorage.setItem('splashOff', '1'); localStorage.setItem('dsSetupDone', 'true');
    } catch (e) {} });
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.errs = errs;
    await p.goto(url);
    await p.waitForFunction(() => typeof S === 'object' && typeof leafMap === 'object' && typeof navGo === 'function', null, { timeout: 20000 });
    await p.waitForTimeout(500);
    await p.evaluate(() => {
      S.wps = [{ ident: 'RKSS', lat: 37.5581, lon: 126.7911 }, { ident: 'WP1', lat: 37.25, lon: 127.05 }, { ident: 'RKTU', lat: 36.7186, lon: 127.4989 }];
      S.awp = 1; S.lat = 37.42; S.lon = 126.93; S.alt = 3500; S.spd = 120; S.hdg = 142; S.crs = 142;
      try { updateWpMarkers(); updateNav(); fpRender(); } catch (e) {}
      document.querySelectorAll('.ui-toast-wrap, .ui-toast').forEach(e => e.remove());
    });
    return [ctx, p];
  };

  // 띠 밑으로 들어간 단추 · 칸 — 지도 바탕(타일 · 캔버스) · 단면 바탕은 띠까지 가도 된다
  const below = (p, B) => p.evaluate((B) => {
    const out = [], H = innerHeight, W = innerWidth;
    const sel = '#app [data-act], #app [data-onclick], #app button, #app a, #map-lsk, #map-dock, #ds-zoom, #map-nextwp, #center-coord, .ctrl-bar, ' +
      '#map-scale, #appr-card, #inhib-menu, #tilt-ctrl, .leaflet-control, .maplibregl-ctrl, #tcut-canvas, #tcut-title, .footer-nav, .home-keys';
    document.querySelectorAll(sel).forEach(el => {
      const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return;
      for (let q = el; q; q = q.parentElement) { const cs = getComputedStyle(q); if (cs.display === 'none' || cs.visibility === 'hidden') return; }
      if (r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) return;
      // 접힌 목록(스크롤 칸) 안에서 밀려 내려간 것은 그 칸이 잘라 낸다 — 보이는 부분만 본다
      let bot = r.bottom;
      for (let q = el.parentElement; q && q !== document.body; q = q.parentElement) {
        const cs = getComputedStyle(q);
        if (/(auto|scroll|hidden|clip)/.test(cs.overflowY)) bot = Math.min(bot, q.getBoundingClientRect().bottom);
      }
      if (bot > H - B + 0.5) out.push(`${el.id || el.dataset.act || String(el.className).slice(0, 30)} B${bot | 0}`);
    });
    return out;
  }, B);

  // ══ 1. 세로 폰 아래 안전영역 ═══════════════════════════════════════
  for (const B of [24, 48]) {
    const vp = { width: 384, height: 832 };
    const [ctx, p] = await fresh(vp);
    const cdp = await ctx.newCDPSession(p);
    let okIns = true;
    try { await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 32, left: 0, right: 0, bottom: B } }); } catch (e) { okIns = false; }
    if (!okIns) { t.ok(true, '안전영역 흉내를 이 크로미움이 지원하지 않는다 — 건너뜀'); await ctx.close(); continue; }
    await p.waitForTimeout(300);
    const H = vp.height, v = `세로 폰 아래 띠 ${B}px`;
    const geo = async () => p.evaluate(() => {
      fitAppViewport();
      const r = s => { const e = document.querySelector(s); if (!e || !e.offsetParent && getComputedStyle(e).position !== 'fixed') return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), h: Math.round(b.height) }; };
      return { app: r('#app'), map: r('#map'), wrap: r('#map-wrap'), tc: r('#terrain-cut'), tcc: r('#tcut-canvas'), pfd: r('#pfd-wrap'), ctrl: r('.ctrl-bar'), cdu: r('#cdu-wrap'), bar: r('#phone-bar'),
        sab: getComputedStyle(document.body).getPropertyValue('--app-sab').trim() };
    });
    // 지도 — 단면 꺼짐 · 켜짐
    for (const tcut of [false, true]) {
      await p.evaluate((on) => { navGo('map'); document.getElementById('map-wrap').classList.toggle('tcut-off', !on); try { leafMap.invalidateSize(); } catch (e) {} }, tcut);
      await p.waitForTimeout(500);
      const g = await geo();
      const bad = await below(p, B);
      t.ok(g.app.b === H && g.wrap.b === H, `${v} — 지도 칸이 화면 끝까지 내려간다(${g.wrap.b}/${H}, 종전 ${H - B})`);
      if (!tcut) t.eq(g.map.b, H, `${v} — 지도 그림(타일)이 띠까지 그려진다`);
      else t.ok(g.tc && g.tc.b === H && g.tcc && g.tcc.b <= H - B + 1 && g.tcc.h >= 100, `${v} — 단면이 켜지면 단면 그림은 띠 위에, 띠는 단면 바탕으로(그림 아래 ${g.tcc && g.tcc.b} · 높이 ${g.tcc && g.tcc.h})`);
      t.ok(!bad.length, `${v} · 단면 ${tcut ? '켬' : '끔'} — 지도 위 단추 · 칸이 띠 밑에 없다${bad.length ? ' — ' + bad.slice(0, 6).join(' | ') : ''}`);
    }
    // 십자(지도 가운데)는 Leaflet 의 가운데와 같은 자리다(좌표 넣는 기준)
    const ch = await p.evaluate(() => {
      document.getElementById('map-wrap').classList.add('tcut-off'); leafMap.invalidateSize();
      const c = document.getElementById('map-crosshair').getBoundingClientRect(), m = document.getElementById('map').getBoundingClientRect();
      return Math.abs(c.top - (m.top + m.height / 2));
    });
    t.ok(ch <= 1, `${v} — 십자가 지도 가운데에 그대로(어긋남 ${ch.toFixed(1)}px)`);
    // PFD · CDU — 단추가 있는 판은 띠 위에 선다
    await p.evaluate(() => navGo('pfd')); await p.waitForTimeout(500);
    let g = await geo();
    let bad = await below(p, B);
    t.ok(g.pfd.b === H - B && g.ctrl.b === H - B && !bad.length, `${v} — PFD 조작부는 띠 위(${g.ctrl.b}/${H - B})${bad.length ? ' — ' + bad.slice(0, 4).join(' | ') : ''}`);
    await p.evaluate(() => { navGo('cdu'); switchMode('HOME'); }); await p.waitForTimeout(500);
    g = await geo();
    bad = await below(p, B);
    const cduBg = await p.evaluate(() => getComputedStyle(document.getElementById('cdu-wrap')).boxShadow);
    t.ok(g.cdu.b === H - B && !bad.length && /\b(17, 17, 17)\b/.test(cduBg) && new RegExp(`\\b${B}px\\b`).test(cduBg),
      `${v} — CDU 판(아래 단추 줄)은 띠 위, 띠는 판 바탕(#111)으로 잇는다${bad.length ? ' — ' + bad.slice(0, 4).join(' | ') : ''}`);
    // 아래 탭 줄 — 탭 줄이 띠를 덮고 본문은 그 위에서 끝난다(종전 그대로)
    await p.evaluate(() => { document.body.classList.add('tabs-bottom'); navGo('map'); });
    await p.waitForTimeout(400);
    g = await geo();
    t.ok(g.sab === '0px' && g.bar.b === H && g.app.b === g.bar.t && g.wrap.b === g.app.b, `${v} · 아래 탭 줄 — 탭 줄이 띠를 덮고 지도는 탭 줄 위에서 끝난다(${g.wrap.b}/${g.bar.t})`);
    t.eq(p.errs.length, 0, `${v} — 페이지 오류 없음 ${p.errs.join(' | ')}`);
    await ctx.close();
  }
  // 가로 폰 · 안전영역 없음 — 종전과 같다
  {
    const [ctx, p] = await fresh({ width: 412, height: 860 });
    await p.evaluate(() => navGo('map')); await p.waitForTimeout(400);
    const g = await p.evaluate(() => { const a = document.getElementById('map-wrap').getBoundingClientRect(); return { b: a.bottom, mb: getComputedStyle(document.getElementById('map-wrap')).marginBottom }; });
    t.ok(g.b === 860 && g.mb === '0px', `안전영역이 없는 기기 — 지도 칸은 화면 끝 · 여백 없음(${g.b} · ${g.mb})`);
    await ctx.close();
  }

  // ══ 2. 세로로 긴 폰 — CDU 홈 키 판이 화면을 채운다 ═══════════════════════
  const homeLook = async (vp) => {
    const [ctx, p] = await fresh(vp);
    await p.evaluate(() => { navGo('cdu'); switchMode('HOME'); }); await p.waitForTimeout(500);
    const r = await p.evaluate(() => {
      const area = document.getElementById('mainContentArea').getBoundingClientRect();
      const keys = [...document.querySelectorAll('.home-keys .home-key')].map(e => e.getBoundingClientRect());
      const grid = document.querySelector('.home-keys').getBoundingClientRect();
      const s = (document.getElementById('cdu-scaler').getBoundingClientRect().width / 354) || 1;
      return { free: (area.height - grid.height) / s, w: keys[0].width / s, h: keys[0].height / s, n: keys.length,
        same: keys.every(k => Math.abs(k.height - keys[0].height) < 0.5), sc: area.height > area.bottom - area.top - 1 && document.getElementById('mainContentArea').scrollHeight <= document.getElementById('mainContentArea').clientHeight + 1 };
    });
    await ctx.close();
    return r;
  };
  // 빈 바탕(판 단위 px) — 안쪽 여백 · 그림자 몫 46px 는 늘 남는다. 종전(정사각형 키)은 여기에 키 네 줄이 늘어난 만큼이 더 비었다
  for (const [w, h, maxFree] of [[360, 640, 50], [1024, 600, 50], [360, 800, 80], [384, 854, 80], [360, 880, 160]]) {
    const r = await homeLook({ width: w, height: h });
    const old = r.free + 4 * (r.h - r.w);
    t.ok(r.h > r.w * 1.2 && r.h <= r.w * 1.8 + 0.5 && r.same && r.n === 16, `${w}×${h} CDU 홈 — 키가 남는 높이만큼 세로로 길어진다(${r.w.toFixed(0)}×${r.h.toFixed(0)}, 폭의 1.8배까지)`);
    t.ok(r.free <= maxFree && r.sc, `${w}×${h} CDU 홈 — 키 판 아래위 빈 바탕 ${r.free.toFixed(0)}px ≤ ${maxFree}(종전 ${old.toFixed(0)}px) · 넘김 없음`);
  }
  {
    const r = await homeLook({ width: 800, height: 360 });
    t.ok(Math.abs(r.h - r.w) < 0.6 && r.n === 16, `800×360 가로 폰 CDU 홈 — 높이가 모자라면 종전처럼 정사각형 키(${r.w.toFixed(0)}×${r.h.toFixed(0)}) · 위아래로 넘긴다`);
  }

  // ══ 3. 창 높이 — 큰 값을 쓰고 키보드가 떠 있을 때만 줄인다 ═════════════════
  {
    const [ctx, p] = await fresh({ width: 390, height: 844 });
    const r = await p.evaluate(async () => {
      const appH = () => parseInt(getComputedStyle(document.documentElement).getPropertyValue('--app-h'));
      const vv = window.visualViewport;
      const out = {};
      // 보이는 높이가 늦게 돌아와 작게 남은 경우(전체 화면 전환 직후 · 키보드를 내린 뒤)
      Object.defineProperty(vv, 'height', { configurable: true, get: () => innerHeight - 120 });
      document.activeElement && document.activeElement.blur && document.activeElement.blur();
      fitAppViewport(); out.stale = appH();
      // 글 칸에 커서가 있고 키보드가 떠 있다
      const inp = document.createElement('input'); inp.id = 'fs-kb'; document.body.appendChild(inp); inp.focus();
      fitAppViewport(); out.kb = appH();
      // 키보드를 내렸다(포커스는 그대로 · 보이는 높이 회복)
      Object.defineProperty(vv, 'height', { configurable: true, get: () => innerHeight });
      fitAppViewport(); out.kbDown = appH();
      inp.remove(); delete vv.height; fitAppViewport();
      out.ih = innerHeight; out.body = Math.round(document.body.getBoundingClientRect().height);
      return out;
    });
    t.eq(r.stale, r.ih, `보이는 높이가 작게 남아 있어도 화면은 창 높이(${r.ih}px)를 다 쓴다 — 종전 ${r.ih - 120}px(아래 120px 빈 띠)`);
    t.eq(r.kb, r.ih - 120, '키보드가 떠 있으면(글 칸 포커스) 보이는 높이로 줄인다 — 입력 칸이 가려지지 않게');
    t.eq(r.kbDown, r.ih, '키보드를 내리면 다시 창 높이');
    t.eq(r.body, r.ih, '본문 높이 = 창 높이');
    // 다시 재는 때 — 앱으로 돌아옴 · 키보드 내림 · 전체 화면 전환 · 켠 직후
    const src = read('js/14-navaid.js');
    t.ok(/addEventListener\('pageshow', _relayoutSoon\)/.test(src) && /visibilitychange/.test(src) && /addEventListener\('focusout'/.test(src) && /display-mode: \$\{m\}/.test(src),
      '창 높이를 다시 재는 때 — 앱으로 돌아옴 · 키보드 내림 · 전체 화면 ↔ 창 모드');
    t.eq(p.errs.length, 0, `창 높이 — 페이지 오류 없음 ${p.errs.join(' | ')}`);
    await ctx.close();
  }

  // ══ 4. 설치형 앱 — 시스템 바 ══════════════════════════════════════════
  const meta = read('index.html').match(/<meta name="viewport" content="([^"]+)"/);
  t.ok(meta && /viewport-fit=cover/.test(meta[1]), 'viewport-fit=cover — 설치형 앱이 시스템 바 밑까지 그리는 조건(Capacitor SystemBars)');
  if (!fs.existsSync(path.join(ROOT, 'native/capacitor.config.json'))) {
    t.ok(true, '설치형 앱 자료(native/)가 없는 저장소 — 건너뜀');
    t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' | ')}`);
    return;
  }
  const cap = JSON.parse(read('native/capacitor.config.json'));
  t.ok(cap.plugins && cap.plugins.SystemBars && cap.plugins.SystemBars.style === 'DARK' && (cap.plugins.SystemBars.insetsHandling || 'css') === 'css',
    '설치형 앱 — 시스템 바 글자 흰색(DARK) · 안전영역은 CSS 로(화면 끝까지 그린다)');
  t.eq(cap.backgroundColor, '#000000', '설치형 앱 — WebView 바탕 검정');
  const pa = read('native/scripts/patch-android.mjs');
  const tpl = `<resources>\n    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">\n        <item name="windowActionBar">false</item>\n    </style>\n</resources>`;
  const m = pa.match(/st\.replace\((\/[^\n]+\/), `([^`]+)`\)/);
  let patched = '';
  try { patched = tpl.replace(eval(m[1]), m[2].replace('\\n', '\n')); } catch (e) { patched = ''; }
  t.ok(/name="android:windowBackground">@android:color\/black</.test(patched) && /AppTheme\.NoActionBar[^>]*>\s*<item name="android:windowBackground">/.test(patched),
    '설치형 앱 — 창 바탕을 검정으로(밝은 모드 폰 · 옛 WebView 에서 시스템 바 자리에 흰 띠가 남지 않게)');

  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' | ')}`);
}
