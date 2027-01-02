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

// 앱 사본(vendor · js · css 약 8MB)을 임시 폴더에 만든다 — 끝나면 지운다
// (종전에는 남겨 두어 돌릴 때마다 100개 가까이 쌓였다). Ctrl+C 로 멈춰도 지운다.
const _envDirs = [];
process.on('exit', () => { for (const d of _envDirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* 이미 없다 */ } } });
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => process.exit(130));

// 앱 스크립트는 js/app.bundle.js 하나로 묶어 배포한다(scripts/bundle.mjs) — 시험도 기본은 그 묶음을 띄운다
// (사용자가 받는 것과 같게). APP_SPLIT=1 이면 묶지 않고 파일마다 <script> 로 띄운다(고칠 때 줄 번호 보기).
export const APP_SPLIT = process.env.APP_SPLIT === '1';
// 앱 사본은 러너 하나에 하나 — 종전에는 시험 묶음마다 7.9MB 를 다시 복사했다(한 번 돌릴 때 0.8GB).
// 페이지는 묶음마다 새 브라우저 문맥이라 저장소(localStorage · IndexedDB)는 섞이지 않는다.
// 사본에 파일을 고쳐 써야 하는 시험은 buildEnv({ fresh: true }) 로 따로 받는다.
let _sharedEnv = null;
export function buildEnv({ fresh = false } = {}) {
  if (!fresh && _sharedEnv && fs.existsSync(_sharedEnv.file)) return _sharedEnv;
  const vendor = path.join(ROOT, 'vendor');
  if (!fs.existsSync(path.join(vendor, 'leaflet.js'))) {
    throw new Error('vendor/leaflet.js 가 없습니다 — 저장소가 온전한지 확인하세요.');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vfrsim-test-'));
  _envDirs.push(dir);
  for (const d of ['vendor', 'js', 'css']) {
    const src = path.join(ROOT, d);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, d), { recursive: true });
  }
  const file = path.join(dir, 'index.html');
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  if (APP_SPLIT) {
    const m = html.match(/<!-- app:split\n([\s\S]*?)\napp:split -->\n?/);
    if (m) html = html.replace(m[0], m[1] + '\n').replace(/[ \t]*<script defer src="js\/app\.bundle\.js"><\/script>\n?/, '');
  }
  fs.writeFileSync(file, html);
  const env = { dir, file, url: 'file://' + file };
  if (!fresh) _sharedEnv = env;
  return env;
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
  if (cdu) { await page.evaluate(() => setSolo('cdu')); await page.waitForTimeout(300); }
  return page;
}

// 진짜 출처(http://127.0.0.1)로 띄운다 — 새로고침을 거쳐 localStorage 가 남는지
// 보는 검사용. file:// 로 연 페이지는 크롬이 새로고침 때 앞 문서의 localStorage
// 쓰기를 가끔(10번에 1번꼴) 잃는다 — 실제 사용(https)에서는 일어나지 않는 일이라
// 그런 검사가 앱과 상관없이 흔들린다. 반환: { page, close }
export async function openAppHttp(browser, { viewport = { width: 1400, height: 900 }, init = null } = {}) {
  const http = await import('node:http');
  const { dir } = buildEnv();
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.mjs': 'text/javascript',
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

// 새 브라우저 문맥(저장된 것 없음)에서 앱을 처음부터 연다 — 화면 크기 · 기기마다 따로 보는 묶음들이 같이 쓴다
// (종전에는 fix2ux · fullscreen · layout 이 저마다 거의 같은 fresh() 를 들고 있었다).
//   touch     — 손가락 기기(hasTouch · 기기 배율 1)
//   skipIntro — 처음 설정 · 안내 화면을 건너뛴다
//   init      — 페이지 스크립트보다 먼저 돌릴 것
// 반환 [ctx, page] — page.errs 에 페이지 오류가 쌓인다. 다 쓰면 ctx.close().
export async function openFresh(browser, url, { viewport, touch = false, skipIntro = false, init = null, settle = 500 } = {}) {
  const ctx = await browser.newContext({ viewport, ...(touch ? { deviceScaleFactor: 1, hasTouch: true } : {}) });
  const p = await ctx.newPage();
  await blockExternal(p);
  await p.addInitScript(skip => { try {
    localStorage.setItem('gpsDenied', '1');
    if (skip) { localStorage.setItem('splashOff', '1'); localStorage.setItem('dsSetupDone', 'true'); }
  } catch (e) {} }, skipIntro);
  if (init) await p.addInitScript(init);
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.errs = errs;
  await p.goto(url);
  await p.waitForFunction(() => typeof S === 'object' && typeof leafMap === 'object' && typeof navGo === 'function', null, { timeout: 20000 });
  await p.waitForTimeout(settle);
  return [ctx, p];
}

// 화면 검사용 비행 — 김포 → WP1 → 청주, 둘째 지점으로 가는 중
export async function demoFlight(p) {
  await p.evaluate(() => {
    S.wps = [{ ident: 'RKSS', lat: 37.5581, lon: 126.7911 }, { ident: 'WP1', lat: 37.25, lon: 127.05 }, { ident: 'RKTU', lat: 36.7186, lon: 127.4989 }];
    S.awp = 1; S.lat = 37.42; S.lon = 126.93; S.alt = 3500; S.spd = 120; S.hdg = 142; S.crs = 142;
    try { updateWpMarkers(); updateNav(); fpRender(); } catch (e) {}
  });
}

// 오프라인 캐시(sw.js CORE)에 그 파일이 드는가 — 앱 코드(js/*.js)는 묶음(js/app.bundle.js) 속에 든다
// (index.html 의 app:split 목록에 있고 묶음이 CORE 에 있으면 된다)
export function swHas(rel) {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  if (sw.includes(`'./${rel}'`)) return true;
  if (!/^js\/.+\.js$/.test(rel) || !sw.includes("'./js/app.bundle.js'")) return false;
  const m = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').match(/<!-- app:split\n([\s\S]*?)\napp:split -->/);
  return !!m && m[1].includes(`<script defer src="${rel}"></script>`);
}

// 3D 카메라가 있는 자리(경위도 · 고도 m) — maplibre 6 은 내부 transform 을 없앴다. 공개 값(가운데 · 줌 · 기울기 ·
// 방위 · 세로 시야각 · 가운데 높이)으로 같은 셈을 한다(maplibre 의 카메라 거리 = 화면 높이 ½ ÷ tan(시야각 ½)).
// 시험 안에서 camPos3d() 로 부른다(installCamPos 를 먼저).
export async function installCamPos(page) {
  await page.evaluate(() => {
    window.camPos3d = () => {
      const m = _ml3d, c = m.getCenter(), rad = Math.PI / 180;
      const H = m.getCanvas().clientHeight, fov = m.getVerticalFieldOfView() * rad;
      const R = 6371008.8, ppm = 512 * Math.pow(2, m.getZoom()) / (2 * Math.PI * R * Math.cos(c.lat * rad));
      const dm = (0.5 * H / Math.tan(fov / 2)) / ppm, p = m.getPitch() * rad;
      const elev = typeof m.getCenterElevation === 'function' ? m.getCenterElevation() : 0;
      const hz = dm * Math.sin(p), brg = (m.getBearing() + 180) * rad, dr = hz / R;
      const la1 = c.lat * rad, lo1 = c.lng * rad;
      const la2 = Math.asin(Math.sin(la1) * Math.cos(dr) + Math.cos(la1) * Math.sin(dr) * Math.cos(brg));
      const lo2 = lo1 + Math.atan2(Math.sin(brg) * Math.sin(dr) * Math.cos(la1), Math.cos(dr) - Math.sin(la1) * Math.sin(la2));
      return { lngLat: { lat: la2 / rad, lng: lo2 / rad }, altitude: elev + dm * Math.cos(p) };
    };
  });
}
