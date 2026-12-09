// 새 디자인(SkyCompass 테마) — css/theme.css · js/21-power.js(절전 중 흐림 끄기)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, swHas } from '../lib/env.mjs';
export const name = '새 디자인';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  const st = await page.evaluate(async () => {
    navGo('cdu'); await new Promise(r => setTimeout(r, 200));
    const tile = document.querySelector('.home-icon-wrapper'), home = document.getElementById('mainContentArea');
    const cs = e => getComputedStyle(e);
    const tab = document.querySelector('#phone-bar button[data-nav].active');
    const r = { tileR: cs(tile).borderRadius, homeBg: cs(home).backgroundImage, frame: cs(document.querySelector('.cdu-frame')).borderRadius,
      tabAfter: getComputedStyle(tab, '::after').content, tabFill: getComputedStyle(tab, '::before').backgroundColor, tabColor: cs(tab).color, tabBg: cs(tab).backgroundColor,
      offLine: getComputedStyle(document.querySelector('#phone-bar button[data-nav]:not(.active)'), '::before').borderTopColor };
    navGo('plan'); fpGo('LIST');
    const btn = document.querySelector('#fp-content-area .ui-btn');
    r.btnR = cs(btn).borderRadius; r.btnH = btn.getBoundingClientRect().height;
    return r;
  });
  t.ok(st.tileR === '8px' && st.frame === '18px' && !/117, 120, 123/.test(st.homeBg) && /15, 26, 38/.test(st.homeBg), `CDU — 짙은 남색 판 위에 CDU 키(모서리 ${st.tileR})`);
  t.ok(st.tabAfter === 'none' && st.tabFill === 'rgb(255, 213, 79)' && st.tabColor === 'rgb(0, 0, 0)' && st.offLine === 'rgb(255, 255, 255)',
    `위 탭 — 흰 테두리, 지금 창(PFD·MAP·CDU)은 테두리 안이 노랑(글자 검정) (${st.tabAfter} · ${st.tabFill} · ${st.tabColor} · ${st.offLine})`);
  t.ok(st.btnR === '10px' && st.btnH >= 34, `단추 — 둥근 모서리 · 손가락 크기(${st.btnH}px)`);

  // 비행계획 지점 목록이 한 줄로 눌리지 않는다
  const fl = await page.evaluate(async () => {
    S.wps = [['RKSS', 37.5583, 126.7906], ['SEL', 37.41, 126.93], ['OSN', 37.09, 127.03], ['RKTU', 36.7186, 127.4989]].map(a => ({ ident: a[0], lat: a[1], lon: a[2] }));
    fpRender(); await new Promise(r => setTimeout(r, 50));
    const box = document.querySelector('#fp-content-area > .fp-panel-border');
    const rows = [...box.querySelectorAll('.fp-wp-row')].map(r => r.getBoundingClientRect()), b = box.getBoundingClientRect();
    return { all: rows.every(r => r.top >= b.top - 1 && r.bottom <= b.bottom + 1), h: Math.round(b.height), n: rows.length };
  });
  t.ok(fl.n === 4 && fl.all && fl.h > 200, `지점 ${fl.n}개가 모두 보인다(목록 ${fl.h}px)`);

  // 알림 — 화면 반쪽 폭에 갇혀 글자 중간에서 꺾이지 않는다
  const to = await page.evaluate(async () => {
    uiToast('보냈습니다 — 받는 기기에서 확인하세요', '', 3000);
    await new Promise(r => setTimeout(r, 60));
    const el = [...document.querySelectorAll('.ui-toast')].pop(), r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), ws: getComputedStyle(el).wordBreak };
  });
  t.ok(to.w > 250 && to.h < 50 && to.ws === 'keep-all', `알림은 한 줄로(${to.w}×${to.h}px) · 낱말 단위로 꺾기`);

  // 배터리 절약 중에는 흐림을 끈다
  const bs = await page.evaluate(() => {
    const m = batMode; batMode = 'on'; _thBatClass(); const on = document.body.classList.contains('bat-saver');
    uiSheetOpen('t', '시험', '<div>x</div>'); const blur = getComputedStyle(document.getElementById('ui-sheet')).backdropFilter; uiSheetClose();
    batMode = m; _thBatClass();
    return { on, blur, off: !document.body.classList.contains('bat-saver') };
  });
  t.ok(bs.on && bs.blur === 'none' && bs.off, '배터리 절약 중에는 시트의 흐림을 끈다');
  // 절전을 켜고 끌 때 곧장 바뀐다 — 30초마다 들여다보는 일은 없다
  const be = await page.evaluate(() => {
    const m = batMode, has = () => document.body.classList.contains('bat-saver');
    batMode = 'auto'; batModeCycle(); const on = has();        // 자동 → 켬
    batModeCycle(); const off = !has();                         // 켬 → 끔
    batMode = m; appStore.setStr('batMode', m); BAT.saver = batSaverOn(); _thBatClass();
    document.querySelectorAll('.ui-toast-wrap, .ui-toast').forEach(e => e.remove());
    return { on, off, poll: appJobs().some(j => j.name === 'themeBat') };
  });
  t.ok(be.on && be.off && !be.poll, `절전을 바꾸면 곧장 흐림이 바뀐다 · 주기 검사 없음 (${JSON.stringify(be)})`);

  // 앱 이름 · 오프라인 캐시
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  t.ok(man.short_name === 'SkyCompass' && /SkyCompass/.test(man.name) && /<title>SkyCompass/.test(html) && /apple-mobile-web-app-title" content="SkyCompass"/.test(html), '앱 이름 — SkyCompass 로 통일');
  t.ok(sw.includes('./css/theme.css') && swHas('js/21-power.js') && html.indexOf('href="css/theme.css"') > html.lastIndexOf(' src="js/'), '테마는 맨 끝에 읽히고 오프라인 캐시에도');
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
