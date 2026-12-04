// 테스트용 사본 생성
// 외부 라이브러리를 vendor/ 에 직접 들고 있으므로(vendor/README.md) index.html 을
// 손댈 필요 없이 그대로 복사해 띄운다. 종전에는 CDN 태그를 걷어내고 로컬 Leaflet 을
// 끼워 넣었는데, 그러면 검사 대상이 실제 배포본과 달라지는 데다 maplibre·pdf.js 는
// 아예 없는 상태로 돌았다. 이제 사용자가 받는 것과 같은 파일을 검사한다.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');

export function buildEnv() {
  const vendor = path.join(ROOT, 'vendor');
  if (!fs.existsSync(path.join(vendor, 'leaflet.js'))) {
    throw new Error('vendor/leaflet.js 가 없습니다 — 저장소가 온전한지 확인하세요.');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vfrsim-test-'));
  for (const d of ['vendor', 'js', 'css']) {
    const src = path.join(ROOT, d);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, d), { recursive: true });
  }
  const file = path.join(dir, 'index.html');
  fs.copyFileSync(path.join(ROOT, 'index.html'), file);
  return { dir, file, url: 'file://' + file };
}

// 바깥 서버(지도 타일 · 표고 · Overpass · METAR …)는 부르지 않는다. 종전에는 CI 에 인터넷이 있어
// 진짜 요청이 나갔고, 응답이 오는 때가 그날그날 달라 같은 검사가 CI 에서만 흔들렸다
// (로컬은 막혀 있어 곧장 실패했다). 이제 어디서나 곧장 끊는다 — 바깥 자료가 필요한 검사는
// 각자 window.fetch 를 꾸며 쓴다.
const EXTERNAL = /^https?:\/\/(?!127\.0\.0\.1[:/]|localhost[:/])/;
async function blockExternal(page) { await page.route(EXTERNAL, r => r.abort('internetdisconnected')); }

// 페이지를 띄워 반환한다(안내 창은 켤 때 저절로 뜨지 않는다 — 닫을 것이 없다)
export async function openApp(browser, { cdu = false } = {}) {
  const { url } = buildEnv();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await blockExternal(page);
  // 앱은 켜지면 GPS 를 스스로 붙인다(14-navaid.js). 검사 환경에는 위치 권한이 없어
  // 언젠가 거부 오류가 돌아오는데, 그 시점이 검사 도중이면 gpsMode 가 제멋대로
  // 켜졌다 꺼진다 — 비행 물리는 gpsMode 에서 멈추므로 시뮬 계산 검사가 흔들린다.
  // '이미 거부한 사용자' 상태로 두어 자동 연결을 아예 하지 않게 한다.
  // (GPS·DR 자체의 동작은 cases/navaid.mjs 에서 따로 본다)
  await page.addInitScript(() => { try { localStorage.setItem('gpsDenied', '1'); } catch (e) {} });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.errors = errors;
  await page.goto(url);
  // 최상위 let/const 는 window 프로퍼티가 아니므로 식별자로 직접 확인한다
  await page.waitForFunction(
    () => typeof S === 'object' && S !== null && typeof distance === 'function' && typeof leafMap === 'object',
    null, { timeout: 20000 });
  await page.waitForTimeout(200);
  if (cdu) { await page.evaluate(() => selectPanel('right', 'cdu')); await page.waitForTimeout(300); }
  return page;
}

// 진짜 출처(http://127.0.0.1)로 띄운다 — 새로고침을 거쳐 localStorage 가 남는지
// 보는 검사용. file:// 로 연 페이지는 크롬이 새로고침 때 앞 문서의 localStorage
// 쓰기를 가끔(10번에 1번꼴) 잃는다 — 실제 사용(https)에서는 일어나지 않는 일이라
// 그런 검사가 앱과 상관없이 흔들린다. 반환: { page, close }
export async function openAppHttp(browser, { viewport = { width: 1400, height: 900 }, init = null } = {}) {
  const http = await import('node:http');
  const { dir } = buildEnv();
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript',
                  '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
  const srv = http.createServer((q, r) => {
    const rel = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/+/, '');
    const p = path.resolve(dir, rel);
    if (!p.startsWith(dir)) { r.statusCode = 403; r.end(); return; }
    fs.readFile(p, (e, d) => {
      if (e) { r.statusCode = 404; r.end(); return; }
      r.setHeader('Content-Type', types[path.extname(p)] || 'application/octet-stream');
      r.end(d);
    });
  }).listen(0, '127.0.0.1');
  await new Promise(res => srv.on('listening', res));
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  await page.route(/\/sw\.js$/, r => r.abort());   // 서비스워커는 검사 밖이다(캐시가 끼어들지 않게)
  await blockExternal(page);
  await page.addInitScript(() => { try { localStorage.setItem('gpsDenied', '1'); } catch (e) {} });
  if (init) await page.addInitScript(init);   // 페이지 스크립트보다 먼저(예: 보안 정책 위반 기록)
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.errors = errors;
  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`);
  await page.waitForFunction(
    () => typeof S === 'object' && S !== null && typeof distance === 'function' && typeof leafMap === 'object',
    null, { timeout: 20000 });
  await page.waitForTimeout(200);
  return { page, close: async () => { await ctx.close(); srv.close(); } };
}
