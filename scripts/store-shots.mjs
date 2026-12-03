// 스토어 화면 사진 · 대표 그림 만들기 — 앱을 크로미움으로 띄워 찍는다.
//   node scripts/store-shots.mjs            → docs/store/screens/*.png (1080×1920, 9:16)
//   node scripts/store-shots.mjs --map      → 지도 화면도(인터넷이 되는 곳에서 — 지도 그림을 받아야 한다)
// 위치 · 경로는 예시 값이다(김포 → 청주). 실제 사람 · 회사 이름을 넣지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { buildEnv, ROOT } from '../tests/lib/env.mjs';

const OUT = path.join(ROOT, 'docs', 'store', 'screens');
const MAP = process.argv.includes('--map');
fs.mkdirSync(OUT, { recursive: true });
const { url } = buildEnv();
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
const page = await ctx.newPage();
// 낮 비행 시각으로 고정(일몰 경고 · 시계가 사진마다 같게) — 타이머는 그대로 돈다
await page.clock.setFixedTime(new Date('2026-10-14T10:20:00+09:00'));
if (!MAP) await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.abort());
await page.addInitScript(() => { try { localStorage.setItem('gpsDenied', '1'); localStorage.setItem('splashOff', '1'); } catch (e) {} });
await page.goto(url);
await page.waitForFunction(() => typeof S === 'object' && typeof leafMap === 'object', null, { timeout: 20000 });
// 예시 비행 상태 — 김포 남쪽 3,500ft · 120kt · 청주 쪽으로
await page.evaluate(() => {
  S.wps = [{ ident: 'RKSS', lat: 37.5581, lon: 126.7911 }, { ident: 'WP1', lat: 37.25, lon: 127.05 }, { ident: 'RKTU', lat: 36.7186, lon: 127.4989 }];
  S.awp = 1; S.lat = 37.42; S.lon = 126.93; S.alt = 3500; S.spd = 120; S.hdg = 142; S.crs = 142; S.vs = 0; S.running = true;
  try { fpRender && fpRender(); } catch (e) {}
  // 예시 기상(METAR) — 사진용. 인터넷 없이도 같은 그림이 나오게
  const wx = { RKSS: 'RKSS 140100Z 32008KT 9999 FEW040 18/06 Q1021 NOSIG', RKTU: 'RKTU 140100Z 29006KT 9999 SCT045 19/07 Q1020 NOSIG' };
  window.__wx = () => { try { Object.entries(wx).forEach(([k, raw]) => { _fpWx[k] = Object.assign({ raw, t: Date.now() }, metarParse(raw)); }); _fpWxPaint(); } catch (e) {} };
  try { fpWxRefresh = async () => { window.__wx(); }; } catch (e) {}
  window.__wx();
  // 알림 말풍선은 사진에서 뺀다
  window.uiToast = () => null; try { uiToast = () => null; } catch (e) {}
});
const shots = [
  { name: '01-pfd', label: '계기(PFD) — 자세 · 속도 · 고도 · HSI', go: () => setSolo('pfd') },
  { name: '02-plan', label: '비행계획 — 구간 · 시간 · 경로 위험 · 예보', go: () => { navGo('plan'); setTimeout(() => window.__wx(), 300); } },
  { name: '03-nearest', label: '가까운 공항 — 방위 · 거리 · 바로 가기', go: () => { navGo('cdu'); switchMode('NRST'); } },
  { name: '04-settings', label: '설정 — 화면 · 경보 · 기록 · 앱', go: () => { navGo('cdu'); switchMode('SETTINGS'); } },
];
if (MAP) shots.unshift({ name: '00-map', label: '이동 지도 — 경로 · 공역 · 주변 교통', go: () => { setSolo('map'); leafMap.setView([S.lat, S.lon], 10); } });
const meta = [];
for (const s of shots) {
  await page.evaluate(`(${s.go.toString()})()`);
  await page.waitForTimeout(MAP && s.name === '00-map' ? 4000 : 900);
  await page.evaluate(() => document.querySelectorAll('.ui-toast-wrap, .ui-toast').forEach(e => e.remove()));
  const file = path.join(OUT, `${s.name}.png`);
  await page.screenshot({ path: file });
  meta.push({ src: `docs/store/screens/${s.name}.png`, sizes: '1080x1920', type: 'image/png', form_factor: 'narrow', label: s.label });
  console.log('찍음', file);
}
// 대표 그림(Play 1024×500) — 시작 화면의 나침반 그림을 가로로
const fg = await browser.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
await fg.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.abort());
await fg.addInitScript(() => { try { localStorage.setItem('gpsDenied', '1'); } catch (e) {} });
await fg.goto(url);
await fg.waitForSelector('#splash .sp-rose', { state: 'attached' });
const rose = await fg.evaluate(() => document.querySelector('#splash .sp-rose').outerHTML);
await fg.setContent(`<!doctype html><meta charset="utf-8"><style>
  body{margin:0;width:1024px;height:500px;background:radial-gradient(120% 140% at 30% 50%,#0b2238 0%,#05080c 70%);display:flex;align-items:center;font-family:-apple-system,'Segoe UI',Roboto,'Noto Sans KR',sans-serif;color:#fff;overflow:hidden}
  .r{width:440px;height:440px;margin-left:40px;flex:none}.r svg{width:100%;height:100%}
  .t{margin-left:36px;max-width:500px}.t h1{margin:0;font-size:68px;letter-spacing:1px}.t p{margin:10px 0 0;font-size:26px;color:#9fd8ff}.t small{display:block;margin-top:18px;font-size:16px;color:#7f93a6}
</style><div class="r">${rose}</div><div class="t"><h1>SkyCompass</h1><p>VFR · 헬기 GPS 보조 항법</p><small>이동 지도 · 계기 · 비행계획 · 주변 교통 — 공식 항법장비를 대신하지 않습니다</small></div>`);
await fg.waitForTimeout(300);
await fg.screenshot({ path: path.join(OUT, 'feature-1024x500.png') });
console.log('찍음 feature-1024x500.png');
fs.writeFileSync(path.join(OUT, 'manifest-screenshots.json'), JSON.stringify(meta, null, 2) + '\n');
await browser.close();
