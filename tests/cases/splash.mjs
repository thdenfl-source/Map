// 시작 화면(SkyCompass) — START 로 앱에 들어간다
export const name = '시작 화면';

export async function run(page, t) {
  const first = await page.evaluate(() => ({ off: document.getElementById('splash').classList.contains('off'), on: splashOn }));
  t.ok(first.off && !first.on, '자동 검사에서는 시작 화면을 건너뛴다(앱 검사가 가려지지 않게)');
  for (const [w, h] of [[390, 844], [844, 390], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    const r = await page.evaluate(async () => {
      splashShow(); await new Promise(r => setTimeout(r, 300));
      const sp = document.getElementById('splash').getBoundingClientRect(), b = document.getElementById('splash-start'), br = b.getBoundingClientRect();
      const h1 = document.querySelector('#splash h1'), rose = document.querySelector('#splash .sp-rose').getBoundingClientRect();
      return { cover: sp.width >= innerWidth - 1 && sp.height >= innerHeight - 1, ready: !b.disabled && b.textContent === 'START',
               btnIn: br.bottom <= innerHeight && br.top >= 0 && br.height >= 44, title: h1.scrollWidth <= h1.clientWidth + 1 && h1.getBoundingClientRect().right <= innerWidth,
               rose: rose.width > 150 && rose.bottom <= innerHeight + 1, z: +getComputedStyle(document.getElementById('splash')).zIndex };
    });
    t.ok(r.cover && r.ready && r.btnIn && r.title && r.rose && r.z >= 10000, `${w}×${h} — 화면을 덮고 · 제목 · 나침반 · START 가 다 보인다 (${JSON.stringify(r)})`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const go = await page.evaluate(async () => {
    document.getElementById('splash-start').click();
    await new Promise(r => setTimeout(r, 600));
    const el = document.getElementById('splash');
    const tab = document.elementFromPoint(40, 20);
    return { off: el.classList.contains('off'), on: splashOn, under: !!(tab && !tab.closest('#splash')) };
  });
  t.ok(go.off && !go.on && go.under, 'START 를 누르면 사라지고 앱 화면이 드러난다');
  const set = await page.evaluate(() => {
    navGo('cdu'); switchMode('SETTINGS');
    const row = /시작 화면\(SkyCompass\)/.test(document.getElementById('mainContentArea').textContent);
    splashToggle(); const off = localStorage.getItem('splashOff'); splashToggle(); const on = localStorage.getItem('splashOff');
    return { row, off, on };
  });
  t.ok(set.row && set.off === '1' && set.on === '0', '설정에서 시작 화면을 끄고 켠다');
}
