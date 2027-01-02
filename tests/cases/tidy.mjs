// 최적화 정리 — 세션 저장(바뀐 때만) · 주기 작업 한곳 · 저장소마다 정하는 값 한 덩어리
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mjs';
export const name = '최적화 정리';

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

export async function run(page, t) {
  // ── 세션 저장 — 바뀐 때만 적고, 떠날 때는 늘 적는다 ─────────────────
  const ss = await page.evaluate(async () => {
    const orig = localStorage.setItem;
    let writes = 0;
    localStorage.setItem = (k, v) => { if (k === 'flightSession') writes++; return orig.call(localStorage, k, v); };
    const out = {};
    try {
      saveSession(true); out.forced = writes;
      saveSession(); saveSession(); out.same = writes;                  // 그대로면 적지 않는다
      S.hdg = (S.hdg + 7) % 360; saveSession(); out.changed = writes;   // 바뀌면 적는다
      saveSession(true); out.force2 = writes;                          // 떠날 때(숨김 · pagehide)는 늘
      _sessAt -= SESSION_REFRESH_MS + 1; saveSession(); out.refresh = writes;   // 그대로여도 10분마다는
      document.dispatchEvent(new Event('visibilitychange'));           // 보이는 채로는 적지 않는다
      out.visible = writes;
      window.dispatchEvent(new Event('pagehide')); out.pagehide = writes;
      const snap = JSON.parse(localStorage.getItem('flightSession'));
      out.snap = snap && snap.v === 1 && typeof snap.ts === 'number' && Math.abs(snap.s.hdg - S.hdg) < 1e-9 && Array.isArray(snap.trail);
    } finally { localStorage.setItem = orig; }
    out.job = appJobs().some(j => j.name === 'session' && j.ms === 4000);
    return out;
  });
  t.ok(ss.forced === 1 && ss.same === 1, `내용이 그대로면 저장소에 다시 적지 않는다 (${JSON.stringify(ss)})`);
  t.ok(ss.changed === 2 && ss.force2 === 3 && ss.refresh === 4, '바뀌면 적고, 떠날 때와 10분마다는 그대로여도 적는다');
  t.ok(ss.visible === 4 && ss.pagehide === 5, 'pagehide 에는 적는다(보이는 채의 visibilitychange 는 아니다)');
  t.ok(ss.snap, '적은 세션 모양은 그대로(v · ts · s · trail)');
  t.ok(ss.job, '세션 저장은 주기 작업 한곳(appEvery)에서 4초마다');

  // ── 저장소를 실시간 변수처럼 쓰지 않는다 — 매초 읽는 값은 글이 그대로면 다시 풀지 않고, PLAN · 세션은 바뀔 때만 ──
  const mem = await page.evaluate(() => {
    const out = {};
    localStorage.setItem('ftCur', JSON.stringify({ off: 123, from: 'RKSS' }));
    const a = ftCurrent(), b = ftCurrent();
    out.peekSame = a === b && a.off === 123;
    localStorage.setItem('ftCur', JSON.stringify({ off: 456, from: 'RKSS' }));
    out.peekNew = ftCurrent().off === 456;
    localStorage.removeItem('ftCur'); out.peekGone = ftCurrent() === null;
    // PLAN 을 그려도 그대로면 적지 않는다
    const orig = localStorage.setItem; let fpl = 0;
    localStorage.setItem = function (k, v) { if (k === 'fplSave') fpl++; return orig.call(this, k, v); };
    try {
      _fplPersist(); const w0 = fpl; fpRender(); fpRender(); out.fplSame = fpl === w0;
      const awp0 = S.awp; S.awp = awp0 === -1 ? -2 : -1; fpRender(); out.fplChanged = fpl === w0 + 1;
      S.awp = awp0; fpRender();
    } finally { localStorage.setItem = orig; }
    // 지나온 자리는 늘어날 때만 글로 바꾼다 — 적은 모양은 그대로
    const keep = S.trail; S.trail = [[37.1, 127.1], [37.2, 127.2]];
    saveSession(true); const j1 = _sessTrJs; saveSession(true); const j2 = _sessTrJs;
    S.trail.push([37.3, 127.3]); saveSession(true);
    const snap = JSON.parse(localStorage.getItem('flightSession'));
    out.trail = j1 === j2 && snap.trail.length === 3 && snap.v === 1 && snap.s && snap.trail[2][0] === 37.3;
    S.trail = keep; saveSession(true);
    return out;
  });
  t.ok(mem.peekSame && mem.peekNew && mem.peekGone, '매초 읽는 비행 시간 · 알림 값은 글이 그대로면 다시 풀지 않는다(바뀌면 새로)');
  t.ok(mem.fplSame && mem.fplChanged, 'PLAN 을 그릴 때 계획이 그대로면 저장소에 적지 않는다');
  t.ok(mem.trail, '세션의 지나온 자리는 늘어날 때만 글로 바꾼다(적은 모양은 그대로)');

  // ── ⟳ 새로 시작 — 떠나는 길의 pagehide 가 지운 세션을 다시 적지 않는다 ──
  const hr = await page.evaluate(() => {
    const src = String(hardReload);
    return { off: /_sessOff\s*=\s*true/.test(src) && src.indexOf('_sessOff') < src.indexOf('location.reload'),
             guard: /if\s*\(_sessOff\)\s*return/.test(String(saveSession)) };
  });
  t.ok(hr.off && hr.guard, '⟳ 는 세션을 지운 뒤 다시 적지 못하게 막고 새로고침한다');

  // ── 늘 도는 타이머는 주기 작업 한곳에 ──────────────────────────────
  const jobs = await page.evaluate(() => appJobs().map(j => j.name));
  t.ok(['dr', 'frameWatchdog', 'session'].every(n => jobs.includes(n)), `DR · 렌더 감시 · 세션 저장이 appJobs 에 보인다 (${jobs.length}개)`);
  const always = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js')
    .flatMap(f => read('js/' + f).split('\n').map((l, i) => [f, i + 1, l]))
    .filter(([, , l]) => /^setInterval\(/.test(l.trim()));
  t.ok(always.length === 1 && always[0][0] === '01-events.js',
    `맨 바깥(늘 도는) setInterval 은 주기 작업의 심장(01-events) 하나뿐 (${always.map(a => a[0] + ':' + a[1]).join(', ')})`);

  // ── 좌표 해석 · 표기 한 곳(02-math) ───────────────────────────────
  const co = await page.evaluate(() => {
    const ax = (s, lon) => { const v = coordAxis(s, lon); return Number.isFinite(v) ? +v.toFixed(5) : null; };
    const r = {
      dec: [ax('37.4631', false), ax('-33.9', false), ax('126.4407', true)],
      dms: [ax('37 27 47 N', false), ax("N37°27′", false), ax('126 26 27 E', true), ax(`37°27'47.5"N`, false)],
      compact: [ax('3700N', false), ax('370000N', false), ax('12700E', true), ax('1270000E', true), ax('N3730', false), ax('E12730', true), ax('3730S', false), ax('W12700', true)],
      bad: [ax('37E', false), ax('126N', true), ax('95', false), ax('N-37', false), ax('abc', false), ax('', false), ax('37 61 N', false)],
      notam: [_parseDms('370000N'), _parseDms('1273000E'), _parseDms('N3730'), _parseDms('E12730'), _parseDms('3700X')],
      sixty: [decToDMS(126.8, false), decToDMS(-37.99999, true)],
      geo: geoParseLatLon('3712.5N 12548.3E'), geoDec: geoParseLatLon('37.5, 127'),
      gone: ['_tpDMS', '_parseLatLonInput'].filter(n => typeof window[n] === 'function'),
    };
    return r;
  });
  const near = (a, b) => a !== null && Math.abs(a - b) < 1e-4;
  t.ok(near(co.dec[0], 37.4631) && near(co.dec[1], -33.9) && near(co.dec[2], 126.4407), `한 축 — 십진 · 부호 (${co.dec})`);
  t.ok(near(co.dms[0], 37 + 27 / 60 + 47 / 3600) && near(co.dms[1], 37.45) && near(co.dms[2], 126 + 26 / 60 + 27 / 3600) && near(co.dms[3], 37 + 27 / 60 + 47.5 / 3600),
    `한 축 — 도·분(·초) 띄어 쓰기 · 기호 · 반구 앞뒤 (${co.dms})`);
  t.ok(co.compact.join() === [37, 37, 127, 127, 37.5, 127.5, -37.5, -127].join(), `한 축 — NOTAM 붙여 쓰기(3700N · 1270000E · N3730 …) (${co.compact})`);
  t.ok(co.bad.every(v => v === null), `한 축 — 축과 맞지 않는 반구 · 범위 밖 · 60분 이상 · 글자는 거른다 (${co.bad})`);
  t.ok(co.notam.slice(0, 4).join() === [37, 127.5, 37.5, 127.5].join() && co.notam[4] === null, `NOTAM 좌표 토큰도 같은 규칙 (${co.notam})`);
  t.ok(co.sixty[0] === '126°48′00″E' && co.sixty[1] === '38°00′00″S', `도·분·초 표기 — 60초 · 60분은 올린다 (${co.sixty})`);
  t.ok(co.geo && Math.abs(co.geo.lat - 37.2083) < 1e-3 && co.geoDec && co.geoDec.lat === 37.5 && co.geoDec.lon === 127, '주소 검색 좌표도 같은 해석(도·분 · 십진)');
  t.ok(co.gone.length === 0, `따로 놀던 표기 · 해석 함수(_tpDMS · _parseLatLonInput)는 걷었다${co.gone.length ? ' — ' + co.gone : ''}`);

  // ── 저장 도우미 · 키 등록표 ────────────────────────────────────────
  const st = await page.evaluate(() => {
    const r = {};
    appStore.set('zzSt', { a: 1 }); r.get = appStore.get('zzSt', null);
    localStorage.setItem('zzSt', '{깨진'); r.broken = appStore.get('zzSt', 'D');
    appStore.del('zzSt'); r.miss = appStore.get('zzSt', 'D');
    r.flag0 = appStore.flag('zzFl', true); appStore.setFlag('zzFl', false); r.flag1 = appStore.flag('zzFl', true); r.raw = localStorage.getItem('zzFl'); appStore.del('zzFl');
    r.backup = ['trkRecBackup', 'teamGroups', 'consentV', 'aipUpd'].every(k => BACKUP_SKIP.test(k)) && !BACKUP_SKIP.test('fplLib') && !BACKUP_SKIP.test('unitDist');
    r.sync = ['fplLib', 'tpPoints', 'lm:74:254', 'syncX', 'elc:1', 'uiScale'].every(k => SYNC_SKIP.test(k)) && !SYNC_SKIP.test('unitDist') && !SYNC_SKIP.test('voiceOn');
    r.superset = STORE_DEVICE.every(k => SYNC_SKIP.test(k.replace('*', 'x')));
    return r;
  });
  t.ok(st.get && st.get.a === 1 && st.broken === 'D' && st.miss === 'D', 'appStore.get/set — JSON 으로, 깨졌거나 없으면 기본값');
  t.ok(st.flag0 === true && st.flag1 === false && st.raw === '0', "appStore.flag/setFlag — '1' · '0'");
  t.ok(st.backup && st.sync && st.superset, '키 등록표 — 기기 것은 백업 · 동기화 모두 빼고, 큰 자료 · 화면 설정은 동기화만 뺀다');
  const skipDefs = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js')
    .filter(f => /const (BACKUP_SKIP|SYNC_SKIP) =/.test(read('js/' + f)));
  t.ok(skipDefs.join() === '00-storage.js', `백업 · 동기화 제외 규칙은 등록표 한 곳(00-storage)에서만 만든다 (${skipDefs.join()})`);
  const dupHelpers = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js')
    .flatMap(f => [...read('js/' + f).matchAll(/^(?:const|function) (_\w+(?:Get|Set|Save))\b.*try \{ (?:const v = )?localStorage\.(?:get|set)Item\(k/gm)].map(m => `${f}:${m[1]}`));
  t.ok(dupHelpers.length === 0, `모듈마다 따로 만든 저장 도우미가 없다(appStore 를 쓴다)${dupHelpers.length ? ' — ' + dupHelpers.join(', ') : ''}`);

  // ── 저장소마다 정하는 값 — js/ 는 00-app.js 맨 위 한 덩어리만 ──────────
  const app = read('js/00-app.js');
  const block = app.slice(app.indexOf('// ── 저장소마다 정하는 값'), app.indexOf('// ── 앱 버전'));
  t.ok(/const APP_CACHE_PREFIX = '/.test(block) && /const DATA_RELAY_REPOS = \[/.test(block), '캐시 이름 · 중계 저장소는 00-app.js 맨 위 한 덩어리에 모여 있다');
  const stray = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js')
    .flatMap(f => { let s = read('js/' + f); if (f === '00-app.js') s = s.replace(block, ''); return /(skycompass|navaid)-app-|thdenfl-source\/(Map|sky-compass|skydata)/.test(s) ? [f] : []; });
  t.ok(stray.length === 0, `그 밖의 js 에는 캐시 이름 · 저장소 이름을 직접 쓰지 않는다${stray.length ? ' — ' + stray.join(', ') : ''}`);

  // ── 화면 꾸미기 — 기능별 css/ 파일 · 지형 단면 높이 한 값 ─────────────
  const html = read('index.html'), sw = read('sw.js');
  const CSS = ['base', 'map', 'cdu', 'layout', 'mapui', 'ui', 'features'];
  const linked = [...html.matchAll(/<link rel="stylesheet" href="css\/(\w+)\.css">/g)].map(m => m[1]);
  t.ok(linked.join() === [...CSS, 'theme'].join(), `css/ 파일을 정한 차례로 읽는다(뒤 것이 앞 것을 덮는다) — ${linked.join(' → ')}`);
  t.ok([...CSS, 'theme'].every(n => sw.includes(`'./css/${n}.css'`)), 'css/ 파일은 모두 오프라인 캐시(sw.js CORE)에 있다');
  const inlineCss = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].reduce((n, m) => n + m[1].split('\n').length, 0);
  t.ok(inlineCss <= 5, `index.html 에 큰 <style> 덩어리가 없다(${inlineCss}줄)`);
  const cssAll = CSS.map(n => read(`css/${n}.css`)).join('\n');
  const tcut20 = cssAll.split('\n').filter(l => /calc\(20% \+|height: 80%|top: 40%/.test(l));
  t.ok(tcut20.length === 0 && /--tcut-h: 20%/.test(cssAll) && /\.tcut-off \{ --tcut-h: 0px; \}/.test(cssAll),
    `지형 단면 자리는 --tcut-h 한 값으로 — 20% 를 따로 더하는 자리가 없다${tcut20.length ? ' — ' + tcut20.join(' | ') : ''}`);
  const tc = await page.evaluate(async () => {
    const wrap = document.getElementById('map-wrap'), q = id => document.getElementById(id).getBoundingClientRect();
    const was = wrap.classList.contains('tcut-off');
    const look = () => {
      const w = q('map-wrap'), cut = wrap.classList.contains('tcut-off') ? 0 : q('terrain-cut').height;
      const mp = q('map'), ch = q('map-crosshair');
      return { cut, mapH: Math.round(mp.height), avail: Math.round(w.height - cut), chY: Math.round(ch.top - w.top), mid: Math.round((w.height - cut) / 2),
               dock: Math.round(w.bottom - q('map-dock').bottom - cut), scale: Math.round(w.bottom - q('map-scale').bottom - cut) };
    };
    const a = look(); toggleTcut(); await new Promise(r => setTimeout(r, 150)); const b = look(); toggleTcut(); await new Promise(r => setTimeout(r, 150));
    return { a, b, back: wrap.classList.contains('tcut-off') === was };
  });
  const tcOk = s => s.mapH === s.avail && Math.abs(s.chY - s.mid) <= 1 && s.dock === tc.a.dock && s.scale === tc.a.scale;
  t.ok(tc.a.cut !== tc.b.cut && tcOk(tc.a) && tcOk(tc.b) && tc.back,
    `T-CUT 켜고 끄기 — 지도 높이 · 십자(지도 가운데) · 아래 카드와 축척이 단면 위 같은 간격 (${JSON.stringify(tc)})`);
  const leftover = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js')
    .flatMap(f => /class="ui-btns" style="margin-top:[68]px;?"|style="color:#556;font-size:10px;letter-spacing:1px;margin:[28]px 0 4px;"|<span style="color:#8a97a5;font-size:11px;">|class="ui-empty" style="padding:18px 6px;"|<div style="display:flex;gap:4px;margin-bottom:8px;">/.test(read('js/' + f)) ? [f] : []);
  t.ok(leftover.length === 0, `되풀이되던 고정 인라인 스타일은 클래스로(ui-btns.mt6/mt8 · cdu-sec · aspc-sub · ui-empty.tight · tp-opts)${leftover.length ? ' — ' + leftover.join(', ') : ''}`);

  // ── 큰 라이브러리는 처음 쓸 때 붙인다(appVendor) ───────────────────────
  const LAZY = ['maplibre-gl.mjs', 'maplibre-gl-worker.mjs', 'maplibre-gl.css', 'pdf.min.js', 'jszip.min.js', 'jsQR.js'];
  t.ok(LAZY.every(f => !html.includes(`vendor/${f}"`)) && LAZY.every(f => sw.includes(`'./vendor/${f}'`)),
    '3D 지도 · PDF · ZIP · QR 읽기 라이브러리는 index.html 이 바로 읽지 않는다(오프라인 캐시에는 미리 있다)');
  const lz = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const r = { start: ['maplibregl', 'pdfjsLib', 'JSZip', 'jsQR'].filter(n => typeof window[n] !== 'undefined') };
    toggle3dMap(); toggle3dMap();                                  // 읽는 동안 두 번 눌러도 한 번
    r.pending = typeof maplibregl === 'undefined' && !_view3dOn;
    for (let n = 0; n < 120 && !_view3dOn; n++) await wait(50);
    await wait(200);
    r.on = _view3dOn;
    const l = document.querySelector('link[href="vendor/maplibre-gl.css"]'), c = document.querySelector('link[href^="css/"]');
    r.cssBefore = !!(l && c && (l.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (_view3dOn) toggle3dMap();
    r.off = !_view3dOn;
    await appVendor('pdf'); r.pdf = typeof pdfjsLib === 'object' && /pdf\.worker\.min\.js$/.test(pdfjsLib.GlobalWorkerOptions.workerSrc);
    await appVendor('jszip'); r.zip = typeof JSZip;
    await appVendor('jsqr'); r.qr = typeof jsQR;
    r.once = document.querySelectorAll('script[src="vendor/jszip.min.js"]').length;
    await appVendor('jszip'); r.once2 = document.querySelectorAll('script[src="vendor/jszip.min.js"]').length;
    VENDOR_LIBS.zzMissing = { js: 'vendor/zz-missing.js', ok: () => false };
    try { await appVendor('zzMissing'); r.bad = 'resolved'; } catch (e) { r.bad = 'rejected'; }
    r.retry = !_vendorP.zzMissing && !document.querySelector('script[src="vendor/zz-missing.js"]');
    delete VENDOR_LIBS.zzMissing;
    return r;
  });
  t.ok(lz.start.length === 0, `앱을 켠 때는 넷 다 아직 없다${lz.start.length ? ' — ' + lz.start : ''}`);
  t.ok(lz.pending && lz.on && lz.off && lz.cssBefore, `3D 단추 — 처음 누르면 라이브러리를 읽고 켠다(두 번 눌러도 한 번 · 꾸미기는 앱 css 앞) (${JSON.stringify(lz)})`);
  t.ok(lz.pdf && lz.zip === 'function' && lz.qr === 'function' && lz.once === 1 && lz.once2 === 1, 'PDF(일꾼 주소까지) · ZIP · QR 읽기도 부르면 한 번만 붙는다');
  t.ok(lz.bad === 'rejected' && lz.retry, '못 읽으면 거절하고, 다음에 다시 해 볼 수 있다(반쯤 붙은 채로 남지 않는다)');

  // ── 스크립트는 defer — 문서를 다 읽은 뒤 적힌 차례대로 ─────────────────
  const tags = [...html.matchAll(/<script\b([^>]*)>/g)].map(m => m[1]);
  const notDefer = tags.filter(a => !/^ defer src="(js|vendor)\//.test(a));
  t.ok(tags.length > 80 && !notDefer.length, `스크립트 ${tags.length}개는 모두 defer(켜는 시간이 약 절반)${notDefer.length ? ' — ' + notDefer.join(' | ') : ''}`);
  // 파일 번호 = 묶음(차례). index.html 이 읽는 차례에서 번호가 거꾸로 가지 않고, js/ 의 파일은 모두 한 번씩 읽는다
  const order = [...html.matchAll(/ src="js\/(?!data\/)([^"]+)"/g)].map(m => m[1]);
  const nums = order.map(f => +f.slice(0, 2)), back = order.filter((f, i) => i && nums[i] < nums[i - 1]);
  const onDisk = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js');
  const unread = onDisk.filter(f => !order.includes(f)), twice = order.filter((f, i) => order.indexOf(f) !== i);
  t.ok(!back.length && !unread.length && !twice.length && /js\/README\.md|docs\/js-structure\.md/.test(read('js/00-app.js')),
    `js/ 파일 번호 차례 · 빠짐 없음 · 두 번 없음 · 길잡이 문서(docs/js-structure.md)${back.length ? ' — 거꾸로 ' + back : ''}${unread.length ? ' — 안 읽음 ' + unread : ''}${twice.length ? ' — 두 번 ' + twice : ''}`);
}
