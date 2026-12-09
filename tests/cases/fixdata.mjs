// 개선30 오프라인·자료 — 점검에서 찾은 문제를 고친 것을 지킨다
//  ① 서비스 워커(sw.js) — node 에서 self · caches · fetch 를 꾸며 직접 돌린다
//     · 설치: 핵심 파일 하나라도 못 받으면 설치 실패(옛 워커 · 옛 캐시가 남는다), 한 번은 다시 받아 본다
//     · 앱 파일: 오류(404 · 503) 응답이 받아 둔 사본을 덮지 않는다 · 화면 열기가 3초 넘게 답이 없으면 사본
//       (개선2: 핵심 파일은 돌면서 캐시에 다시 쓰지 않는다 — 설치가 넣은 한 벌을 지킨다)
//     · 없을 때 index.html 로 대신하는 것은 화면 열기(navigate)뿐 · ?t=… 꼬리는 떼고 한 칸에
//     · 지도 타일: CORS 오류(403 · 429)는 넣지 않는다 · 캐시는 한도까지만(오래 넣은 것부터 덜어 낸다)
//  ② 자료 중계(relayFetch) — 받아진 저장소를 가지 · 파일마다 · 10분만 기억한다
//  ③ 차트 목록 · eAIP 갱신 — 옛 판으로 돌아가지 않는다 · 끝없이 기다리지 않는다
//  ④ NOTAM 층 — 켜 둔 동안 상태(예정 → 발효)를 다시 세고 30분마다 다시 받는다 · 끄면 멈춘다
//  ⑤ SIGMET · 낙뢰 — 자료 나이를 보고, 오래됐거나 못 받은 자료로 '없음'이라 말하지 않는다
//  ⑥ METAR — 공식(aviationweather.gov 중계) 먼저 · 관측 시각(DDHHMMZ)으로 오래됨 · 출처 표시 · 원문 escape
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/env.mjs';

export const name = '개선30 오프라인·자료';

// ── ① sw.js 를 node 에서 ───────────────────────────────────────────
const ORIGIN = 'https://app.test', BASE = ORIGIN + '/sky/';
function mkRes(status, body, type) {
  const r = { status, ok: status >= 200 && status < 300, type: type || 'basic', body: body == null ? '' : body };
  r.clone = () => mkRes(status, body, r.type);
  r.json = async () => JSON.parse(body);
  return r;
}
const OPAQUE = () => { const r = { status: 0, ok: false, type: 'opaque', body: 'opaque' }; r.clone = () => OPAQUE(); return r; };

function makeSw(src, fetchImpl, opts = {}) {
  const listeners = {};
  const store = opts.store || new Map();      // 이름 → Map(열쇠 → 응답) — 넣은 차례가 유지된다(opts.store 로 워커 둘이 함께 쓴다)
  const keyOf = (x, ignoreSearch) => {
    const u = new URL(typeof x === 'string' ? x : x.url, BASE);
    if (ignoreSearch) u.search = '';
    return u.href;
  };
  const mkCache = m => ({
    async match(req, o) {
      const ig = o && o.ignoreSearch, k = keyOf(req, ig);
      for (const [kk, v] of m) if ((ig ? keyOf(kk, true) : kk) === k) return v;
      return undefined;
    },
    async put(req, res) { const k = keyOf(req); m.delete(k); m.set(k, res); },
    async keys() { return [...m.keys()].map(url => ({ url })); },
    async delete(req) { return m.delete(keyOf(req)); },
  });
  const caches = {
    async open(n) { if (!store.has(n)) store.set(n, new Map()); return mkCache(store.get(n)); },
    async has(n) { return store.has(n); },
    async keys() { return [...store.keys()]; },
    async delete(n) { return store.delete(n); },
    async match(req, o) { for (const [, m] of store) { const r = await mkCache(m).match(req, o); if (r) return r; } return undefined; },
  };
  const calls = { skip: 0, claim: 0 };
  const self = {
    location: { origin: ORIGIN, href: BASE + 'sw.js' },
    addEventListener: (t, fn) => { listeners[t] = fn; },
    skipWaiting: async () => { calls.skip++; },
    clients: { claim: async () => { calls.claim++; } },
  };
  const scale = opts.timeScale || 1;
  const ctx = {
    self, caches, URL, console, Promise,
    fetch: (...a) => fetchImpl(...a),
    Request: class { constructor(u, init) { this.url = new URL(typeof u === 'string' ? u : u.url, BASE).href; Object.assign(this, init || {}); } },
    Response: Object.assign(function (body, init) { return mkRes((init && init.status) || 200, body); }, { error: () => ({ type: 'error', status: 0, ok: false }) }),
    setTimeout: (f, ms) => setTimeout(f, ms * scale), clearTimeout,
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const fire = async (type, ev) => { listeners[type](ev); return ev; };
  const fetchEv = (url, mode, extra) => {
    const ev = Object.assign({ request: { url: new URL(url, BASE).href, method: 'GET', mode: mode || 'cors' }, waits: [], resp: null }, extra || {});
    ev.respondWith = p => { ev.resp = Promise.resolve(p); };
    ev.waitUntil = p => { ev.waits.push(Promise.resolve(p)); };
    listeners.fetch(ev);
    return ev;
  };
  const dump = async n => (store.has(n) ? [...store.get(n).keys()] : null);
  return { fire, fetchEv, store, dump, calls, caches };
}
const until = (p, ms) => Promise.race([p.then(v => ({ v }), e => ({ e })), new Promise(r => setTimeout(() => r({ timeout: true }), ms))]);

async function runSw(t) {
  const srcFull = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const CACHE = /const CACHE = '([^']+)'/.exec(srcFull)[1];
  // 앱 판(CORE)과 바뀌지 않는 파일(STATIC — 라이브러리 · 아이콘)은 따로 캐시한다
  const listOf = name => [...(new RegExp(`const ${name}\\s*=\\s*\\[([\\s\\S]*?)\\];`).exec(srcFull) || ['', ''])[1].matchAll(/'(\.\/[^']+)'/g)].map(m => m[1]);
  const coreOnly = listOf('CORE'), stat = listOf('STATIC');
  const core = coreOnly.concat(stat);
  const SVER = /const STATIC_VER = '([^']+)'/.exec(srcFull)[1];
  const SCACHE = CACHE.replace(/-app-v\d+$/, '-static-') + SVER;

  // 설치가 '하나라도 못 받으면 실패' 이므로, 목록에 없는 파일이 끼면 새 버전이 영영 깔리지 않는다
  const missing = core.filter(u => !fs.existsSync(path.join(ROOT, u.replace(/^\.\//, ''))));
  t.ok(core.length > 25 && core.includes('./js/app.bundle.js') && !missing.length, `sw.js 핵심 파일 목록이 모두 저장소에 있다 (${core.length}개${missing.length ? ' · 없음: ' + missing.join(', ') : ''})`);

  // ── 설치 ──
  {
    const sw = makeSw(srcFull, async () => mkRes(200, 'x'));
    const ev = { waitUntil(p) { this.p = p; } };
    await sw.fire('install', ev);
    const r = await until(ev.p, 2000);
    const keys = await sw.dump(CACHE), skeys = await sw.dump(SCACHE);
    t.ok(!r.e && !r.timeout && keys && keys.length === coreOnly.length && skeys && skeys.length === stat.length && sw.calls.skip === 1,
      `설치: 핵심 파일 ${coreOnly.length}개 · 바뀌지 않는 파일 ${stat.length}개를 모두 받으면 캐시에 넣고 곧장 넘겨받는다 (${keys && keys.length} · ${skeys && skeys.length})`);
  }
  {
    // 앱만 고친 새 판 — 바뀌지 않는 파일(라이브러리 약 2.9MB)은 다시 받지 않는다
    const got = [];
    const sw = makeSw(srcFull, async req => { got.push(req.url); return mkRes(200, 'x'); });
    const sc = await sw.caches.open(SCACHE);
    for (const u of stat) await sc.put(new URL(u, BASE).href, mkRes(200, 'old-lib'));
    const ev = { waitUntil(p) { this.p = p; } };
    await sw.fire('install', ev);
    const r = await until(ev.p, 2000);
    const libAgain = got.filter(u => stat.some(s => u.endsWith(s.slice(1))));
    t.ok(!r.e && stat.length > 15 && stat.some(u => /vendor\/pdf\.worker/.test(u)) && !libAgain.length && got.length === coreOnly.length &&
      (await sc.match(new URL(stat[0], BASE).href)).body === 'old-lib',
      `새 판 설치: 바뀌지 않는 파일 ${stat.length}개는 받아 둔 것을 그대로 — 앱 파일 ${got.length}개만 받는다${libAgain.length ? ' · 다시 받음: ' + libAgain.join(', ') : ''}`);
  }
  {
    let n404 = 0;
    const sw = makeSw(srcFull, async req => (/\/js\/app\.bundle\.js$/.test(req.url) ? (n404++, mkRes(404, 'nf')) : mkRes(200, 'x')));
    const ev = { waitUntil(p) { this.p = p; } };
    await sw.fire('install', ev);
    const r = await until(ev.p, 2000);
    t.ok(r.e && sw.calls.skip === 0, `설치: 핵심 파일 하나가 404 면 설치가 실패한다(옛 워커가 남는다) (${r.e && r.e.message})`);
    t.ok(!(await sw.caches.has(CACHE)), '설치 실패는 새 번호의 빈/반쪽 캐시를 남기지 않는다(버전 표시가 속지 않게)');
    t.eq(n404, 2, '못 받은 파일은 한 번 더 받아 본다');
  }
  {
    let first = true;
    const sw = makeSw(srcFull, async req => { if (/manifest\.json$/.test(req.url) && first) { first = false; throw new TypeError('Failed to fetch'); } return mkRes(200, 'x'); });
    const ev = { waitUntil(p) { this.p = p; } };
    await sw.fire('install', ev);
    const r = await until(ev.p, 2000);
    t.ok(!r.e && sw.calls.skip === 1, '설치: 한 번 끊겨도 다시 받아 되면 설치된다');
  }
  {
    // 활성화 — 이 앱의 옛 캐시만 지운다
    const sw = makeSw(srcFull, async () => mkRes(200, 'x'));
    // 배포판은 skycompass-app- · 개발판(Map)은 navaid-app- — 제 이름의 옛 캐시만 지우고 다른 앱 것은 둔다
    const OWN = CACHE.replace(/v\d+$/, ''), OTHER = OWN === 'skycompass-app-' ? 'navaid-app-' : 'skycompass-app-';
    const SOWN = OWN.replace(/-app-$/, '-static-'), SOTHER = OTHER.replace(/-app-$/, '-static-');
    await sw.caches.open(OWN + 'v1'); await sw.caches.open('navaid-tiles'); await sw.caches.open(OTHER + 'v9'); await sw.caches.open(CACHE);
    await sw.caches.open(SOWN + 'old0000000'); await sw.caches.open(SCACHE); await sw.caches.open(SOTHER + 'other00000');
    const ev = { waitUntil(p) { this.p = p; } };
    await sw.fire('activate', ev); await ev.p;
    t.eq((await sw.caches.keys()).filter(k => k !== 'navaid-meta').sort().join(','), [CACHE, OTHER + 'v9', 'navaid-tiles', SCACHE, SOTHER + 'other00000'].sort().join(','),
      '활성화: 이 앱의 옛 앱 캐시 · 옛 바뀌지 않는 파일 캐시만 지운다(다른 앱 것 · 지도 타일은 둔다)');
  }

  // ── 앱 파일 ──
  {
    let mode = 'ok';
    const sw = makeSw(srcFull, async () => (mode === 'ok' ? mkRes(200, 'new') : mode === '404' ? mkRes(404, 'nf') : mode === '503' ? mkRes(503, 'down') : Promise.reject(new TypeError('Failed to fetch'))));
    const c = await sw.caches.open(CACHE);
    await c.put(BASE + 'js/app.bundle.js', mkRes(200, 'good'));
    mode = '404';
    let ev = sw.fetchEv('js/app.bundle.js', 'no-cors');
    let r = await ev.resp; await Promise.all(ev.waits);
    t.ok(r.status === 200 && r.body === 'good', `앱 파일: 404 이면 받아 둔 사본을 내놓는다 (${r.status} ${r.body})`);
    t.eq((await c.match(BASE + 'js/app.bundle.js')).body, 'good', '앱 파일: 404 가 받아 둔 사본을 덮지 않는다');
    mode = '503';
    ev = sw.fetchEv('index.html', 'navigate'); r = await ev.resp; await Promise.all(ev.waits);
    t.ok(r.status === 503 && !(await c.match(BASE + 'index.html')), '받아 둔 것이 없으면 오류 응답을 그대로 — 캐시에 넣지 않는다');
    mode = 'ok';
    ev = sw.fetchEv('js/app.bundle.js'); r = await ev.resp; await Promise.all(ev.waits);
    // 개선2: 핵심 파일(CORE)은 돌면서 캐시에 다시 쓰지 않는다 — 설치(install)가 넣은 한 벌을 그대로 둔다(반쪽 갱신 막기)
    t.ok(r.body === 'new' && (await c.match(BASE + 'js/app.bundle.js')).body === 'good', '정상 응답을 내주되, 핵심 파일은 돌면서 캐시에 다시 쓰지 않는다');

    // 같은 출처의 ?t=… 꼬리 — 한 칸에(핵심 밖 파일은 돌면서 넣는다)
    for (const q of ['?t=1', '?t=2', '?t=3']) { ev = sw.fetchEv('points/u.json' + q); await ev.resp; await Promise.all(ev.waits); }
    ev = sw.fetchEv('points/a.json?_=9'); await ev.resp; await Promise.all(ev.waits);
    const keys = await sw.dump(CACHE);
    t.ok(keys.filter(k => k.includes('points/u.json')).length === 1 && keys.includes(BASE + 'points/u.json') && keys.includes(BASE + 'points/a.json'),
      `?t=… · ?_=… 꼬리는 떼고 한 칸에 둔다 (${keys.filter(k => /updates|points/.test(k)).join(', ')})`);
    mode = 'offline';
    ev = sw.fetchEv('points/u.json?t=99'); r = await ev.resp;
    t.ok(r && r.body === 'new', '오프라인이면 꼬리가 달라도 받아 둔 것을 찾는다');
    ev = sw.fetchEv('js/none.js', 'no-cors'); r = await ev.resp;
    t.ok(r && r.type === 'error', `없는 스크립트 자리에 index.html 을 넣지 않는다 (${r && (r.type || r.body)})`);
    await c.put('./index.html', mkRes(200, '<html>'));
    ev = sw.fetchEv('somewhere/page', 'navigate'); r = await ev.resp;
    t.ok(r && r.body === '<html>', '화면 열기(navigate)가 비면 index.html 로 대신한다');
  }
  {
    // 약한 회선 — 화면 열기(index.html)가 3초(여기서는 1/20 로 줄여 150ms) 넘게 답이 없으면 받아 둔 것.
    // 개선2: 늦게 온 응답은 캐시에 쓰지 않는다(핵심 파일은 설치가 넣은 한 벌 그대로) · 기다림 한도는 화면 열기에만
    let release = null;
    const sw = makeSw(srcFull, () => new Promise(res => { release = () => res(mkRes(200, 'late')); }), { timeScale: 0.05 });
    const c = await sw.caches.open(CACHE);
    await c.put(BASE + 'index.html', mkRes(200, 'cached'));
    const ev = sw.fetchEv('index.html', 'navigate', { resultingClientId: 'c1' });
    const r = await until(ev.resp, 1500);
    t.ok(r.v && r.v.body === 'cached', `화면 열기 답이 늦으면 받아 둔 사본을 내놓는다 (${r.timeout ? '기다림' : r.v && r.v.body})`);
    release(); await Promise.all(ev.waits);
    t.eq((await c.match(BASE + 'index.html')).body, 'cached', '늦게 온 응답으로 받아 둔 한 벌을 덮지 않는다');
    // 받아 둔 것이 없으면 기다린다
    let rel2 = null;
    const sw2 = makeSw(srcFull, () => new Promise(res => { rel2 = () => res(mkRes(200, 'slow')); }), { timeScale: 0.05 });
    const ev2 = sw2.fetchEv('js/00-app.js', 'no-cors');
    const r2 = await until(ev2.resp, 400);
    rel2(); const r3 = await ev2.resp;
    t.ok(r2.timeout && r3.body === 'slow', '받아 둔 것이 없으면 네트워크를 끝까지 기다린다');
  }

  // ── 지도 타일 ──
  {
    let next = () => mkRes(200, 'tile');
    const sw = makeSw(srcFull, async () => next());
    const get = async u => { const ev = sw.fetchEv(u); const r = await ev.resp; await Promise.all(ev.waits); return r; };
    next = () => mkRes(403, 'blocked', 'cors');
    await get('https://tile.openstreetmap.org/7/1/1.png');
    next = () => mkRes(429, 'slow down', 'cors');
    await get('https://elevation-tiles-prod.s3.amazonaws.com/terrarium/7/1/1.png');
    t.ok(!(await sw.dump('navaid-tiles') || []).length && !(await sw.dump('navaid-dem-tiles') || []).length, 'CORS 로 받은 403 · 429 타일은 캐시에 넣지 않는다');
    next = () => mkRes(200, 'ok', 'cors');
    await get('https://tile.openstreetmap.org/7/1/1.png');
    next = () => OPAQUE();
    await get('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/7/1/2');
    t.ok((await sw.dump('navaid-tiles')).length === 1 && (await sw.dump('navaid-sat-tiles')).length === 1, '정상(2xx) · no-cors(opaque) 타일은 넣는다');
  }
  {
    // 캐시 우선 — 받아 둔 지 오래지 않은 타일은 네트워크에 묻지 않는다. 높이(dem) 타일은 다시 받지 않는다.
    let n = 0;
    const store = new Map();
    const sw = makeSw(srcFull, async () => { n++; return mkRes(200, 'v' + n, 'cors'); }, { store, timeScale: 0.01 });
    const get = async u => { const ev = sw.fetchEv(u); const r = await ev.resp; await Promise.all(ev.waits); return r; };
    const A = 'https://tile.openstreetmap.org/8/1/1.png', D = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/8/1/1.png';
    await get(A); const r1 = await get(A); await get(D); const r2 = await get(D);
    t.ok(n === 2 && r1.body === 'v1' && r2.body === 'v2', `받아 둔 지 오래지 않은 타일 · 높이 타일은 캐시만 쓴다 (네트워크 ${n}번)`);
    // 받은 날은 META 캐시에 묶어 적는다 — 워커가 다시 떠도 기억한다
    await new Promise(r => setTimeout(r, 120));
    const sw2 = makeSw(srcFull, async () => { n++; return mkRes(200, 'v' + n, 'cors'); }, { store });
    const ev = sw2.fetchEv(A); const r3 = await ev.resp; await Promise.all(ev.waits);
    t.ok(n === 2 && r3.body === 'v1', `다시 뜬 워커도 받은 날을 기억해 캐시만 쓴다 (네트워크 ${n}번)`);
    // 적힌 것이 없는(이 기능 전에 받은) 타일은 받아 둔 것을 내고 뒤에서 한 번 새로 받는다
    await (await sw2.caches.open('navaid-tiles')).put('https://tile.openstreetmap.org/8/2/2.png', mkRes(200, 'old', 'cors'));
    const ev2 = sw2.fetchEv('https://tile.openstreetmap.org/8/2/2.png'); const r4 = await ev2.resp; await Promise.all(ev2.waits);
    const ev3 = sw2.fetchEv('https://tile.openstreetmap.org/8/2/2.png'); const r5 = await ev3.resp; await Promise.all(ev3.waits);
    t.ok(r4.body === 'old' && n === 3 && r5.body === 'v3', `날이 적히지 않은 타일은 한 번만 뒤에서 새로 받는다 (${r4.body} → ${r5.body} · 네트워크 ${n}번)`);
    const m = /const TILE_FRESH_MS = \{ osm: ([^,]+), sat: ([^,]+), dem: (\w+) \}/.exec(srcFull);
    t.ok(m && eval(m[1]) >= 864e5 && m[3] === 'Infinity', `새로 받는 주기: 일반 ${m && m[1]} · 위성 ${m && m[2]} · 높이 다시 받지 않음`);
  }
  {
    // 받아 둔 지 오래된 타일 — 받아 둔 것을 바로 내고 뒤에서 새로 받는다. 새로 받은 것이 오류면 덮지 않는다.
    const src = srcFull.replace(/const TILE_FRESH_MS = \{ osm: [^,]+,/, 'const TILE_FRESH_MS = { osm: 0,');
    t.ok(src !== srcFull, '새로 받는 주기 상수(TILE_FRESH_MS)가 있다');
    let next = () => mkRes(200, 'ok', 'cors'), n = 0;
    const sw = makeSw(src, async () => { n++; return next(); });
    const get = async u => { const ev = sw.fetchEv(u); const r = await ev.resp; await Promise.all(ev.waits); return r; };
    await get('https://tile.openstreetmap.org/7/1/1.png');
    next = () => mkRes(403, 'blocked', 'cors');
    const r = await get('https://tile.openstreetmap.org/7/1/1.png');
    t.ok(n === 2 && r.body === 'ok' && (await (await sw.caches.open('navaid-tiles')).match('https://tile.openstreetmap.org/7/1/1.png')).body === 'ok', '오래된 타일은 뒤에서 새로 받고, 받아 둔 타일은 뒤의 403 이 덮지 않는다');
  }
  {
    // 한도 — 한도를 작게 바꿔 돌린다(오래 넣은 것부터 덜어 낸다)
    const src = srcFull.replace(/const TILE_MAX = \{[^}]+\};/, 'const TILE_MAX = { osm: 10, sat: 10, dem: 10 };').replace(/const TILE_TRIM_EVERY = \d+;/, 'const TILE_TRIM_EVERY = 5;');
    t.ok(src !== srcFull && /TILE_MAX = \{ osm: 10/.test(src) && /TILE_TRIM_EVERY = 5;/.test(src), '타일 한도 상수(TILE_MAX · TILE_TRIM_EVERY)가 있다');
    const sw = makeSw(src, async () => mkRes(200, 't', 'cors'));
    for (let i = 0; i < 40; i++) { const ev = sw.fetchEv(`https://tile.openstreetmap.org/9/${i}/1.png`); await ev.resp; await Promise.all(ev.waits); }
    const k = await sw.dump('navaid-tiles');
    t.ok(k.length <= 10 + 5 && k.length >= 9 && !k.includes('https://tile.openstreetmap.org/9/0/1.png') && k.includes('https://tile.openstreetmap.org/9/39/1.png'),
      `타일 캐시는 한도를 넘으면 오래 넣은 것부터 덜어 낸다 (40장 → ${k.length}장)`);
  }
  const mx = /const TILE_MAX = \{ osm: (\d+), sat: (\d+), dem: (\d+) \}/.exec(srcFull);
  t.ok(mx && +mx[1] >= 3000 && +mx[2] >= 3000, `타일 한도는 경로 지도 받기 한 번(3000장)보다 넉넉하다 (${mx && mx.slice(1).join('/')})`);
}

// ── 앱 쪽 ──────────────────────────────────────────────────────────
const iso = min => new Date(Date.now() + min * 6e4).toISOString().replace(/\.\d+Z$/, 'Z');

export async function run(page, t) {
  await runSw(t);

  // ── ② 자료 중계: 가지/파일마다 · 10분만 기억 ──
  const relay = await page.evaluate(async () => {
    const seen = [], real = window.fetch, realNow = Date.now;
    let off = 0;
    Date.now = () => realNow() + off;
    window.fetch = async u => {
      seen.push(String(u));
      if (String(u).includes('/' + DATA_RELAY_REPOS[0] + '/') && String(u).includes('a.json')) return new Response('nf', { status: 404 });
      return new Response('{"ok":1}', { status: 200 });
    };
    const out = {};
    const go = async f => { seen.length = 0; await relayFetch('fix-data', f, {}); return seen.map(u => u.includes('/' + DATA_RELAY_REPOS[0] + '/') ? 'S' : 'M').join(''); };   // S = 이 저장소 · M = 다른 저장소
    try {
      out.a1 = await go('a.json');        // S(404) → M
      out.a2 = await go('a.json');        // 기억 — M 부터
      out.b1 = await go('b.json');        // 같은 가지의 다른 파일도 받아진 저장소(M)부터
      off = 11 * 60e3;
      out.a3 = await go('a.json');        // 10분 지나면 잊고 다시 이 저장소부터
    } finally { window.fetch = real; Date.now = realNow; }
    return out;
  });
  // 개선2: 같은 가지의 다른 파일도 받아진 저장소부터 본다(b1 = M) — 차트 PDF 마다 404 한 번씩 내지 않게
  t.eq(`${relay.a1}|${relay.a2}|${relay.b1}|${relay.a3}`, 'SM|M|M|SM', '중계: 받아진 저장소를 가지/파일마다 기억하고 10분 뒤에는 이 저장소부터 다시 본다');

  // ── ③ 차트 목록 — 옛 판으로 돌아가지 않는다 · eAIP 갱신은 끝없이 기다리지 않는다 ──
  const ch = await page.evaluate(async () => {
    const real = window.fetch, keep = localStorage.getItem('chartRelayState');
    const out = {};
    let pub = '2026-10-28';
    window.fetch = async u => (/charts\.json/.test(String(u)) ? new Response(JSON.stringify({ format: 1, published: pub, charts: [] }), { status: 200 }) : new Response('x', { status: 404 }));
    try {
      localStorage.setItem('chartRelayState', JSON.stringify({ at: Date.now(), published: '2026-11-25' }));
      try { await chartRelayIndex(); out.old = 'ok'; } catch (e) { out.old = e.older ? 'older' : e.message; out.msg = chartRelayExplain(e, null); }
      pub = '2026-12-23';
      try { out.newer = (await chartRelayIndex()).published; } catch (e) { out.newer = e.message; }
      pub = '2026-11-25';
      try { out.same = (await chartRelayIndex()).published; } catch (e) { out.same = e.message; }
    } finally {
      window.fetch = real;
      if (keep == null) localStorage.removeItem('chartRelayState'); else localStorage.setItem('chartRelayState', keep);
    }
    // eAIP 갱신 — 응답이 오지 않으면 시간 초과로 끝난다(검사에서는 기다림을 줄인다)
    const st = window.setTimeout;
    let sig = null;
    window.fetch = (u, init) => new Promise((res, rej) => { sig = init && init.signal; if (sig) sig.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }); });
    window.setTimeout = (f, ms, ...a) => st(f, ms >= 10000 ? 30 : ms, ...a);
    const t0 = performance.now();
    try { out.aip = await aipUpdFetch(false); out.aipErr = window._aipUpdErr; out.sig = !!sig; }
    finally { window.setTimeout = st; window.fetch = real; }
    out.ms = performance.now() - t0;
    return out;
  });
  t.ok(ch.old === 'older' && /옛것/.test(ch.msg || ''), `차트 목록이 기기의 판보다 옛것이면 쓰지 않는다 (${ch.old} · ${(ch.msg || '').split('\n')[0]})`);
  t.ok(ch.newer === '2026-12-23' && ch.same === '2026-11-25', '새 판 · 같은 판 목록은 그대로 받는다');
  t.ok(ch.aip === null && ch.sig && /시간 초과/.test(ch.aipErr || '') && ch.ms < 3000, `eAIP 갱신은 중단 신호를 달고, 답이 없으면 시간 초과로 끝난다 (${ch.aipErr} · ${Math.round(ch.ms)}ms)`);
  t.ok(/const DATA_UPD_TIMEOUT_MS = 15000/.test(fs.readFileSync(path.join(ROOT, 'js/13-dataupd.js'), 'utf8')), '자료 갱신 기다림 한도는 15초');

  // ── ④ NOTAM 층 — 켜 둔 동안 저절로 새로 ──
  const data = { generated: iso(-10), notams: [
    { no: 'E0101/26', loc: 'RKRR', qcode: 'QRTCA', from: iso(2), to: iso(120), raw: '(E0101/26 NOTAMN E)SOON)', circles: [{ c: [36.0, 128.0], r: 3 }] },
    { no: 'E0102/26', loc: 'RKRR', qcode: 'QRTCA', from: iso(-60), to: iso(4), raw: '(E0102/26 NOTAMN E)ENDING)', circles: [{ c: [35.0, 128.0], r: 3 }] },
  ] };
  const nt = await page.evaluate(async body => {
    setSolo('map');
    try { localStorage.removeItem('notamRelayCache'); } catch (e) { /* */ }
    const real = window.fetch, realNow = Date.now;
    let hits = 0, off = 0;
    window.fetch = async u => { if (String(u).includes('notam-data')) { hits++; return new Response(body, { status: 200 }); } throw new TypeError('blocked'); };
    const out = {};
    const snap = () => ({ nos: [...new Set(_notamLayers.map(l => l._notam))].sort().join(','), dashed: _notamLayers.filter(l => l.options && l.options.dashArray === '6 5').map(l => l._notam).join(','),
      pop: (() => { const l = _notamLayers.find(x => x._notam === 'E0101/26'); if (!l) return ''; const d = document.createElement('div'); d.innerHTML = l.getPopup().getContent(); return d.innerText; })() });
    try {
      toggleNotamLayer(); await new Promise(r => setTimeout(r, 300));
      out.s0 = snap(); out.job0 = !!_notamJob && isFinite(_notamJob.next);
      out.hits0 = hits;
      // 1분 뒤 — 상태는 그대로, 팝업의 남은 시간만 다시 센다
      Date.now = () => realNow() + off;
      off = 60e3; _notamDrawnAt -= NOTAM_REDRAW_MS; _notamTick(Date.now());
      out.s1 = snap();
      // 5분 뒤 — 예정 → 발효, 끝난 것은 걷힌다
      off = 5 * 60e3; _notamDrawnAt -= NOTAM_REDRAW_MS; _notamTick(Date.now());
      out.s2 = snap(); out.st2 = _notamState && { expired: _notamState.expired, upcoming: _notamState.upcoming };
      out.panelQuiet = document.getElementById('notam-panel').classList.contains('open');
      // 31분 뒤 — 다시 받는다(알림 없이)
      window.__toasts2 = []; const ot = uiToast; uiToast = (m, ...a) => { window.__toasts2.push(String(m)); return ot(m, ...a); };
      off = 31 * 60e3; _notamTick(Date.now()); await new Promise(r => setTimeout(r, 300));
      uiToast = ot;
      out.hits1 = hits; out.toasts = window.__toasts2.length;
      // 끄면 멈춘다
      toggleNotamLayer();
      out.jobOff = !_notamJob || !isFinite(_notamJob.next);
      off = 120 * 60e3; _notamTick(Date.now()); await new Promise(r => setTimeout(r, 100));
      out.hits2 = hits; out.layersOff = _notamLayers.length;
    } finally { window.fetch = real; Date.now = realNow; closeNotamPanel(); }
    return out;
  }, JSON.stringify(data));
  t.ok(nt.s0.nos === 'E0101/26,E0102/26' && nt.s0.dashed === 'E0101/26' && nt.job0, `NOTAM 을 켜면 그리고 새로 하기 작업이 돈다 (${nt.s0.nos} · 점선 ${nt.s0.dashed})`);
  t.ok(/예정 · 1분 뒤 시작/.test(nt.s1.pop) && nt.s1.dashed === 'E0101/26', `시간이 흐르면 팝업의 'N분 뒤 시작'을 다시 센다 (${nt.s1.pop.split('\n').find(x => /예정|발효/.test(x))})`);
  t.ok(nt.s2.nos === 'E0101/26' && nt.s2.dashed === '' && /발효 중/.test(nt.s2.pop) && nt.st2.expired === 1 && nt.st2.upcoming === 0,
    `예정이던 것은 발효로, 끝난 것은 걷어 다시 그린다 (${nt.s2.nos} · 점선 '${nt.s2.dashed}')`);
  t.ok(nt.hits0 === 1 && nt.hits1 === 2 && nt.toasts === 0, `30분이 지나면 알림 없이 다시 받는다 (받기 ${nt.hits0} → ${nt.hits1} · 알림 ${nt.toasts})`);
  t.ok(nt.jobOff && nt.hits2 === nt.hits1 && nt.layersOff === 0, '끄면 새로 하기 작업이 멈춘다');

  // ── ⑤ SIGMET · 낙뢰 — 자료 나이 ──
  const now = Date.now();
  const sigList = [{ id: 'A3', fir: 'RKRR', haz: 'TURB', qual: 'SEV', from: now - 3600e3, to: now + 3600e3, base: 15000, top: 30000, raw: 'RKRR SIGMET A3', poly: [[37.2, 126.6], [37.7, 126.6], [37.7, 127.6], [37.2, 127.6]] }];
  const sg = await page.evaluate(async ({ sigList }) => {
    const real = window.fetch, out = {};
    let sigBody = null, lgtBody = null;
    window.fetch = async u => {
      u = String(u);
      if (u.includes('wx-data/sigmet.json') && sigBody) return new Response(JSON.stringify(sigBody), { status: 200 });
      if (u.includes('wx-data/lightning.json') && lgtBody) return new Response(JSON.stringify(lgtBody), { status: 200 });
      throw new TypeError('Failed to fetch');
    };
    const brief = () => { const B = briefData(); return { txt: briefText(B), lv: briefStatus(B).wx }; };
    try {
      S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKTU', lat: 36.7166, lon: 127.499 }]; S.awp = 1;
      // 새 자료 · 경로에 없음
      sigBody = { generated: new Date(Date.now() - 5 * 60e3).toISOString(), list: [] };
      await sigmetFetch(true);
      out.fresh = sigmetStatus(); out.b1 = brief();
      // 오래된 자료(45분) — 중계도 aviationweather 도 새것이 없다
      sigBody = { generated: new Date(Date.now() - 45 * 60e3).toISOString(), list: [] };
      await sigmetFetch(true);
      out.stale = sigmetStatus(); out.b2 = brief();
      // 못 받음 — 앞 자료 · 그 시각을 지킨다
      sigBody = { generated: new Date(Date.now() - 2 * 60e3).toISOString(), list: sigList };
      await sigmetFetch(true);
      const t1 = _sig.t, gen1 = _sig.gen;
      sigBody = null;
      await sigmetFetch(true);
      out.keep = _sig.t === t1 && _sig.gen === gen1 && _sig.list.length === 1 && _sig.err === '받지 못함';
      out.b3 = brief();
      // 그리고 견줄 때 끝난 것은 뺀다(받은 뒤에 끝났어도)
      _sig.list[0].to = Date.now() - 1000;
      sigmetToggle(true); await new Promise(r => setTimeout(r, 50));
      out.drawnExpired = !!_sigLayer; out.onRoute = sigmetOnRoute().length;
      out.tagSig = (document.getElementById('wxr-tag') || {}).textContent || '';
      sigmetToggle(false);
      // 아무것도 못 받음
      _sig = { list: [], t: 0, gen: 0, tryAt: 0, src: '', err: '' };
      await sigmetFetch(true);
      out.none = sigmetStatus(); out.b4 = brief();
      // 낙뢰 — 수집기 알림(note) · 오래된 자료
      navGo('map');
      lgtBody = { generated: new Date().toISOString(), strikes: [], note: '기상청 인증키(KMA_AUTHKEY)가 없어 모으지 않음' };
      lightningToggle(true); await new Promise(r => setTimeout(r, 200));
      out.tagNote = document.getElementById('wxr-tag').textContent;
      lgtBody = { generated: new Date(Date.now() - 90 * 60e3).toISOString(), strikes: [] };
      await lightningFetch(true);
      out.tagOld = document.getElementById('wxr-tag').textContent;
      lgtBody = null;
      const t0 = _lgt.t0; await lightningFetch(true);
      out.lgtKeep = _lgt.t0 === t0 && _lgt.err === '받지 못함';
      lightningToggle(false);
    } finally { window.fetch = real; S.wps = []; S.awp = -1; }
    return out;
  }, { sigList });
  t.ok(sg.fresh.ok && /SIGMET 자료 5분 전/.test(sg.fresh.txt) && /경로 SIGMET 없음 \(SIGMET 자료 5분 전\)/.test(sg.b1.txt), `새 자료면 '없음'과 함께 자료 나이 (${sg.fresh.txt})`);
  t.ok(!sg.stale.ok && /오래됨\(45분 전\)/.test(sg.stale.txt) && !/경로 SIGMET 없음/.test(sg.b2.txt) && /확인하지 못함/.test(sg.b2.txt) && sg.b2.lv.lv !== 'ok',
    `30분 넘은 SIGMET 자료로는 '없음'이라 하지 않는다 (${sg.b2.txt.split('\n').find(x => /SIGMET/.test(x))} · 요약 ${sg.b2.lv.lv})`);
  t.ok(sg.keep, '못 받으면 앞 목록과 그 받은 시각을 그대로 둔다(시각을 새로 찍지 않는다)');
  t.ok(!sg.drawnExpired && sg.onRoute === 0, '받아 둔 SIGMET 이라도 그릴 때 · 경로를 볼 때 끝난 것은 뺀다');
  t.ok(/SIGMET/.test(sg.tagSig), `SIGMET 층을 켜면 지도 태그에 자료 상태 (${sg.tagSig})`);
  t.ok(!sg.none.ok && /받지 못함/.test(sg.none.txt) && !/경로 SIGMET 없음/.test(sg.b4.txt) && /받지 못함 — 경로 SIGMET 여부를 확인하지 못함/.test(sg.b4.txt),
    `못 받았으면 'SIGMET 자료를 받지 못함' (${sg.b4.txt.split('\n').find(x => /SIGMET/.test(x))})`);
  t.ok(/인증키/.test(sg.tagNote), `낙뢰 태그에 수집기 알림을 적는다 (${sg.tagNote})`);
  t.ok(/낙뢰 자료가 오래됨\(1시간/.test(sg.tagOld) && !/낙뢰 0건/.test(sg.tagOld), `오래된 낙뢰 자료를 '0건'이라 하지 않는다 (${sg.tagOld})`);
  t.ok(sg.lgtKeep, '낙뢰를 못 받으면 마지막으로 받은 시각을 그대로 둔다');

  // ── ⑥ METAR — 공식 먼저 · 관측 시각 · 출처 ──
  const mt = await page.evaluate(async () => {
    const out = {};
    const p2 = v => String(v).padStart(2, '0');
    const ddhhmm = ms => { const d = new Date(ms); return p2(d.getUTCDate()) + p2(d.getUTCHours()) + p2(d.getUTCMinutes()) + 'Z'; };
    // 관측 시각 — 달이 바뀐 직후
    const now1 = Date.UTC(2026, 2, 1, 0, 10);                 // 3월 1일 00:10Z
    out.roll = [metarObsMs('RKSS 282350Z 00000KT CAVOK', now1), metarObsMs('RKSS 302350Z 00000KT', now1), metarObsMs('RKSS 010005Z', now1), metarObsMs('RKSS 00000KT', now1)]
      .map(v => v == null ? 'null' : new Date(v).toISOString().slice(0, 16));
    out.jan = new Date(metarObsMs('RKSS 312350Z', Date.UTC(2026, 0, 1, 0, 5))).toISOString().slice(0, 16);   // 해가 바뀐 직후
    out.age = [metarAgeTxt(Date.now() - 35 * 60e3), metarAgeTxt(Date.now() - 130 * 60e3)];

    const real = window.fetch, keepIvao = _ivaoMetar, keepVat = _vatsimMetar;
    const fresh = ddhhmm(Date.now() - 20 * 60e3), old = ddhhmm(Date.now() - 150 * 60e3);
    let relayList = [], hitsRelay = 0;
    window.fetch = async u => {
      if (String(u).includes('wx-data/metar.json')) { hitsRelay++; return new Response(JSON.stringify({ generated: new Date().toISOString(), list: relayList }), { status: 200 }); }
      throw new TypeError('blocked');
    };
    const calls = [];
    try {
      _metarRelay = { at: 0, failAt: 0, gen: 0, map: null, p: null };
      relayList = [{ icao: 'RKSS', raw: `METAR RKSS ${fresh} 32012KT 9999 FEW030 05/M03 Q1021`, obs: new Date(Date.now() - 20 * 60e3).toISOString() }];
      _ivaoMetar = async i => { calls.push('ivao:' + i); return `${i} ${fresh} 18010KT 9999 FEW020 10/05 Q1015`; };
      _vatsimMetar = async i => { calls.push('vatsim:' + i); return `${i} ${fresh} 18010KT 9999 FEW020 10/05 Q1015`; };
      const a = await metarGet('RKSS');
      out.official = { src: a.src, official: a.official, stale: a.stale, raw: a.raw, calls: calls.join(',') };
      await metarGet('RKSS'); out.relayHits = hitsRelay;          // 몇 분 동안은 다시 받지 않는다
      // 중계에 없는 공항 → IVAO(비공식)
      calls.length = 0;
      const b = await metarGet('RKPC');
      out.ivao = { src: b.src, official: b.official, calls: calls.join(',') };
      // IVAO 가 오래된 것을 주면 다음(VATSIM)
      calls.length = 0;
      _ivaoMetar = async i => { calls.push('ivao:' + i); return `${i} ${old} 18010KT 9999 FEW020 10/05 Q1015`; };
      const c = await metarGet('RKTU');
      out.next = { src: c.src, stale: c.stale, calls: calls.join(',') };
      // 모두 오래됐으면 가장 새 것을 '오래됨'으로
      _vatsimMetar = async i => `${i} ${ddhhmm(Date.now() - 300 * 60e3)} 18010KT CAVOK 10/05 Q1015`;
      const d = await metarGet('RKJB');
      out.allOld = { src: d.src, stale: d.stale, age: metarAgeTxt(d.obsMs) };

      // PLAN — 오래된 VFR 은 초록이 아니다 · 출처 · 나이
      S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKJB', lat: 34.9914, lon: 126.3828 }]; S.awp = 1;
      for (const k in _fpWx) delete _fpWx[k];
      setSolo('plan'); fpGo('LIST');
      await fpWxRefresh(true);
      const el = document.getElementById('fp-wx');
      out.plan = el ? el.innerText : '';
      out.mini = document.getElementById('fp-wx-mini').innerHTML;
      out.fp = { ss: _fpWx.RKSS && { src: _fpWx.RKSS.src, stale: fpWxStale(_fpWx.RKSS), obs: !!_fpWx.RKSS.obsMs }, jb: _fpWx.RKJB && { stale: fpWxStale(_fpWx.RKJB), col: fpWxCol(_fpWx.RKJB), cat: _fpWx.RKJB.cat } };
      out.da = aptDensityAlt('RKJB');
      out.rows = appCollect('wx:rows', ['RKJB']).join('');
      // 손으로 넣은(관측 시각 모름) 것은 오래됐다 하지 않는다 — 앞 검사들과 같은 꼴
      out.manual = fpWxStale(Object.assign({ raw: 'RKSS 010000Z 32005KT CAVOK', t: Date.now() }, metarParse('RKSS 010000Z 32005KT CAVOK')));

      // 지도 공항 창 — 원문은 글로(HTML 이 아니다) · 출처
      const div = document.createElement('div');
      renderWxMetar('RKSS 041200Z 00000KT 9999 <img src=x onerror=alert(1)> Q1020', div, 'RKSS', { src: 'IVAO (비공식)', official: false, obsMs: Date.now() - 10 * 60e3, stale: false });
      out.xss = { img: !!div.querySelector('img'), txt: div.innerText };
      const oat0 = window._oatSurfaceC, at0 = window._oatSurfaceAt;
      const div2 = document.createElement('div');
      renderWxMetar(`RKSS ${old} 00000KT 9999 33/20 Q1020`, div2, 'RKSS', { src: 'aviationweather.gov', official: true, obsMs: Date.now() - 150 * 60e3, stale: true });
      out.staleOat = window._oatSurfaceC === oat0 && window._oatSurfaceAt === at0;
      out.staleTxt = div2.innerText;
    } finally {
      window.fetch = real; _ivaoMetar = keepIvao; _vatsimMetar = keepVat;
      S.wps = []; S.awp = -1; for (const k in _fpWx) delete _fpWx[k];
      _metarRelay = { at: 0, failAt: 0, gen: 0, map: null, p: null };
    }
    return out;
  });
  t.eq(mt.roll.join(' | '), '2026-02-28T23:50 | 2026-01-30T23:50 | 2026-03-01T00:05 | null', 'METAR 관측 시각(DDHHMMZ) — 달이 바뀐 직후는 지난달, 그달에 없는 날은 그 앞 달');
  t.eq(mt.jan, '2025-12-31T23:50', '해가 바뀐 직후도 지난해 12월로');
  t.eq(mt.age.join(' | '), '35분 전 관측 | 2시간 10분 전 관측', '관측 나이 글');
  t.ok(mt.official.src === 'aviationweather.gov' && mt.official.official && !mt.official.stale && !mt.official.calls && !/^METAR /.test(mt.official.raw),
    `공식(aviationweather.gov 중계) METAR 를 먼저 쓴다 — 비공식은 부르지 않는다 (${mt.official.src} · ${mt.official.calls || '부름 없음'})`);
  t.eq(mt.relayHits, 1, 'metar.json 은 몇 분 동안 다시 받지 않는다');
  t.ok(mt.ivao.src === 'IVAO (비공식)' && !mt.ivao.official, `중계에 없는 공항만 비공식 길로 (${mt.ivao.src})`);
  t.ok(mt.next.src === 'VATSIM (비공식)' && !mt.next.stale && /ivao/.test(mt.next.calls), `IVAO 가 오래된 관측을 주면 다음 길(VATSIM)을 쓴다 (${mt.next.src})`);
  t.ok(mt.allOld.stale && mt.allOld.src === 'IVAO (비공식)' && /2시간 3[01]분 전 관측/.test(mt.allOld.age), `모두 오래됐으면 가장 새 것을 '오래됨'으로 (${mt.allOld.src} · ${mt.allOld.age})`);
  t.ok(mt.fp.ss && mt.fp.ss.src === 'aviationweather.gov' && !mt.fp.ss.stale && mt.fp.ss.obs, 'PLAN 기상은 관측 시각(obsMs)과 출처를 둔다');
  t.ok(/출처: aviationweather\.gov · 20분 전 관측/.test(mt.plan) && /출처: IVAO \(비공식\) · 2시간 3[01]분 전 관측 — 오래된 관측/.test(mt.plan),
    `PLAN 기상 줄에 출처 · 관측 나이 (${mt.plan.replace(/\s+/g, ' ').slice(0, 220)})`);
  t.ok(mt.fp.jb && mt.fp.jb.stale && mt.fp.jb.cat === 'VFR' && mt.fp.jb.col !== '#00e07a' && /VFR\?/.test(mt.plan) && !/#00e07a[^"]*"[^>]*><\/i>\s*$/.test(mt.mini),
    `오래된 VFR METAR 는 초록(기준 충족)으로 보이지 않는다 (${mt.fp.jb && mt.fp.jb.col})`);
  t.ok(mt.da === null && !/data-rwx|data-da/.test(mt.rows), '오래된 METAR 로는 밀도고도 · 활주로 바람을 계산해 보이지 않는다');
  t.ok(mt.manual === false, '관측 시각을 모르는(손으로 넣은) METAR 는 오래됐다 하지 않는다');
  t.ok(!mt.xss.img && /<img src=x/.test(mt.xss.txt) && /출처: IVAO \(비공식\) · 10분 전 관측/.test(mt.xss.txt), `METAR 원문은 글로 넣는다(HTML 로 읽지 않는다) · 출처 표시`);
  t.ok(mt.staleOat && /오래됨/.test(mt.staleTxt) && /지금 기상이 아닐 수 있습니다/.test(mt.staleTxt), '오래된 METAR 는 경고를 붙이고 바깥 기온(OAT)을 바꾸지 않는다');

  // ── 절차 경유점 이름 escape ──
  const esc = await page.evaluate(() => {
    const g = procPreview.toString(), s = onSidSelect.toString(), r = loadSids.toString();
    return { prev: /escHtml\(w\.ident\)/.test(g), chain: /escHtml\(w\.ident\)/.test(s) && /bad\.map\(escHtml\)/.test(s), rwy: /escHtml\(r\)/.test(r) };
  }).catch(e => ({ err: e.message }));
  t.ok(esc.prev && esc.chain && esc.rwy, `절차 미리보기 · 경유점 줄의 이름은 escHtml 로 (${JSON.stringify(esc)})`);

  // 브리핑 — 오래된 관측으로 '기준 충족' · 초록 VFR 을 주지 않는다
  const brStale = await page.evaluate(() => {
    const old = Date.now() - 3 * 3600e3;
    const w = Object.assign({ raw: 'RKSS 010000Z 32008KT 9999 FEW040 18/06 Q1021', t: Date.now(), obsMs: old }, metarParse('RKSS 010000Z 32008KT 9999 FEW040 18/06 Q1021'));
    const fresh = Object.assign({}, w, { obsMs: Date.now() - 10 * 60e3 });
    const st = briefStatus({ wx: [{ icao: 'RKSS', w, mins: wxMinsCheck('RKSS', w) }], aspc: [], fuel: null, sun: null, obst: null, data: { warnN: 0 }, sigmet: [], da: [] });
    return { minsOld: wxMinsCheck('RKSS', w), minsNew: !!wxMinsCheck('RKSS', fresh) || wxMinsCheck('RKSS', fresh) === null, lv: st.wx.lv, txt: st.wx.txt };
  }).catch(e => ({ err: e.message }));
  t.ok(brStale.minsOld === null && brStale.lv !== 'ok', `오래된 METAR 는 기준 판단 없이 '자료 없음' (${JSON.stringify(brStale)})`);

  t.eq((page.errors || []).length, 0, `페이지 오류 없음 (${(page.errors || []).slice(0, 2).join(' | ')})`);
}
