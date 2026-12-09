// 개선2 오프라인·기타 — 두 번째 점검에서 찾은 문제를 고친 것을 지킨다
//  ① 서비스 워커(sw.js) — 한 번 화면을 열 때 받는 앱 파일은 한 벌(캐시에서 열었으면 모두 캐시 · 네트워크에서
//     열었으면 모두 네트워크, 기다림 한도는 화면 열기에만) · 핵심 파일은 돌면서 캐시에 다시 쓰지 않는다
//  ② 지도 타일 덜어 내기 — '경로 지도 받기'로 받은 지역(지킬 목록 __tile_pins)의 타일은 지우지 않는다 ·
//     지역을 지우면 목록에서 빠진다 · 저장 공간이 거의 차면 받아 둔 지도 화면에 알린다
//  ③ 자료 중계 — 가지마다도 받아진 저장소를 기억 · 차트 PDF 는 charts.json 을 준 저장소에서
//  ④ TAF — taf.json(wx-data) 받기(10분) · 풀이 · PLAN 기상 줄 · 공항 기상 창 · 브리핑 글
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/env.mjs';

export const name = '개선2 오프라인·기타';

// ── sw.js 를 node 에서(fixdata.mjs 와 같은 꾸밈) ─────────────────────────
const ORIGIN = 'https://app.test', BASE = ORIGIN + '/sky/';
function mkRes(status, body, type) {
  const r = { status, ok: status >= 200 && status < 300, type: type || 'basic', body: body == null ? '' : body };
  r.clone = () => mkRes(status, body, r.type);
  r.json = async () => JSON.parse(body);
  return r;
}
function makeSw(src, fetchImpl, opts = {}) {
  const listeners = {};
  const store = new Map();
  const keyOf = (x, ig) => { const u = new URL(typeof x === 'string' ? x : x.url, BASE); if (ig) u.search = ''; return u.href; };
  const mkCache = m => ({
    async match(req, o) { const ig = o && o.ignoreSearch, k = keyOf(req, ig); for (const [kk, v] of m) if ((ig ? keyOf(kk, true) : kk) === k) return v; return undefined; },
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
  const self = { location: { origin: ORIGIN, href: BASE + 'sw.js' }, addEventListener: (t, fn) => { listeners[t] = fn; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  const scale = opts.timeScale || 1;
  const ctx = {
    self, caches, URL, console, Promise, fetch: (...a) => fetchImpl(...a),
    Request: class { constructor(u, init) { this.url = new URL(typeof u === 'string' ? u : u.url, BASE).href; Object.assign(this, init || {}); } },
    Response: Object.assign(function (body, init) { return mkRes((init && init.status) || 200, body); }, { error: () => ({ type: 'error', status: 0, ok: false }) }),
    setTimeout: (f, ms) => setTimeout(f, ms * scale), clearTimeout,
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const fetchEv = (url, mode, extra) => {
    const ev = Object.assign({ request: { url: new URL(url, BASE).href, method: 'GET', mode: mode || 'cors' }, waits: [], resp: null }, extra || {});
    ev.respondWith = p => { ev.resp = Promise.resolve(p); };
    ev.waitUntil = p => { ev.waits.push(Promise.resolve(p)); };
    listeners.fetch(ev);
    return ev;
  };
  const dump = async n => (store.has(n) ? [...store.get(n).keys()] : []);
  return { fetchEv, store, dump, caches };
}
const until = (p, ms) => Promise.race([p.then(v => ({ v }), e => ({ e })), new Promise(r => setTimeout(() => r({ timeout: true }), ms))]);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function runSw(t) {
  const srcFull = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const CACHE = /const CACHE = '([^']+)'/.exec(srcFull)[1];
  const get = async (sw, u, mode, extra) => { const ev = sw.fetchEv(u, mode, extra); const r = await ev.resp; await Promise.all(ev.waits); return r; };

  // ── 화면을 캐시에서 열었으면(네트워크 3초 넘게) 그 화면의 스크립트도 모두 캐시에서 ──
  {
    const hits = [];
    let releaseIdx = null;
    const sw = makeSw(srcFull, req => {
      hits.push(req.url.replace(BASE, ''));
      if (/index\.html$/.test(req.url)) return new Promise(res => { releaseIdx = () => res(mkRes(200, 'idx-new')); });
      return Promise.resolve(mkRes(200, 'new'));
    }, { timeScale: 0.05 });
    const c = await sw.caches.open(CACHE);
    for (const [f, b] of [['index.html', 'idx-old'], ['js/00-app.js', 'app-old'], ['js/01-state.js', 'state-old']]) await c.put(BASE + f, mkRes(200, b));
    const ev = sw.fetchEv('index.html', 'navigate', { resultingClientId: 'cA' });
    const r = await until(ev.resp, 1500);
    hits.length = 0;
    const a = await get(sw, 'js/00-app.js', 'no-cors', { clientId: 'cA' });
    const s = await get(sw, 'js/01-state.js', 'no-cors', { clientId: 'cA' });
    t.ok(r.v && r.v.body === 'idx-old' && a.body === 'app-old' && s.body === 'state-old' && !hits.length,
      `캐시에서 연 화면은 스크립트도 모두 캐시에서 — 옛것 · 새것이 섞이지 않는다 (${r.v && r.v.body} · ${a.body} · ${s.body} · 네트워크 ${hits.length}번)`);
    releaseIdx(); await Promise.all(ev.waits);
    t.eq((await c.match(BASE + 'index.html')).body, 'idx-old', '늦게 온 index.html 은 캐시에 쓰지 않는다');
    // 캐시에 없는 것만 네트워크
    const p = await get(sw, 'points/z.json', 'cors', { clientId: 'cA' });
    t.ok(p.body === 'new', '캐시에서 연 화면이라도 캐시에 없는 파일은 네트워크에서');
  }
  // ── 화면을 네트워크에서 열었으면 스크립트도 네트워크에서 — 느려도 기다린다(파일마다 3초 경주 없음) ──
  {
    const sw = makeSw(srcFull, req => {
      if (/index\.html$/.test(req.url)) return Promise.resolve(mkRes(200, 'idx-new'));
      if (/app\.bundle\.js$/.test(req.url)) return sleep(400).then(() => mkRes(200, 'app-new'));     // 기다림 한도(150ms)보다 느리다
      if (/02-math\.js$/.test(req.url)) return Promise.reject(new TypeError('Failed to fetch'));
      if (/03-pfd\.js$/.test(req.url)) return Promise.resolve(mkRes(404, 'nf'));
      return Promise.resolve(mkRes(200, 'new'));
    }, { timeScale: 0.05 });
    const c = await sw.caches.open(CACHE);
    for (const [f, b] of [['index.html', 'idx-old'], ['js/app.bundle.js', 'app-old'], ['js/01-state.js', 'state-old'], ['js/02-math.js', 'math-old'], ['js/03-pfd.js', 'pfd-old']]) await c.put(BASE + f, mkRes(200, b));
    const i = await get(sw, 'index.html', 'navigate', { resultingClientId: 'cB' });
    const a = await get(sw, 'js/app.bundle.js', 'no-cors', { clientId: 'cB' });
    const s = await get(sw, 'js/01-state.js', 'no-cors', { clientId: 'cB' });
    t.ok(i.body === 'idx-new' && a.body === 'app-new' && s.body === 'new', `네트워크에서 연 화면은 느린 스크립트도 끝까지 기다려 새것으로 (${i.body} · ${a.body} · ${s.body})`);
    const m = await get(sw, 'js/02-math.js', 'no-cors', { clientId: 'cB' });
    const pf = await get(sw, 'js/03-pfd.js', 'no-cors', { clientId: 'cB' });
    t.ok(m.body === 'math-old' && pf.body === 'pfd-old', '네트워크에서 연 화면도 못 받은(끊김 · 404) 파일은 받아 둔 사본으로');
    t.ok((await c.match(BASE + 'js/app.bundle.js')).body === 'app-old' && (await c.match(BASE + 'index.html')).body === 'idx-old',
      '핵심 파일은 돌면서 캐시에 쓰지 않는다 — 캐시는 설치가 넣은 한 벌 그대로');
    await get(sw, 'points/q.json?_=1', 'cors', { clientId: 'cB' });
    t.ok((await sw.dump(CACHE)).includes(BASE + 'points/q.json'), '핵심 밖 같은 출처 파일(points/…)은 돌면서 넣는다');
  }
  // ── 오프라인 · './' 로 열기 ──
  {
    const sw = makeSw(srcFull, () => Promise.reject(new TypeError('Failed to fetch')), { timeScale: 0.05 });
    const c = await sw.caches.open(CACHE);
    await c.put(BASE + 'index.html', mkRes(200, 'idx-old')); await c.put(BASE + 'js/00-app.js', mkRes(200, 'app-old'));
    const i = await get(sw, BASE, 'navigate', { resultingClientId: 'cC' });
    const a = await get(sw, 'js/00-app.js', 'no-cors', { clientId: 'cC' });
    t.ok(i.body === 'idx-old' && a.body === 'app-old', `오프라인이면 './' 로 열어도 받아 둔 index.html · 스크립트 (${i.body} · ${a.body})`);
    // './' 로 열 때도 3초 한도 — 받아 둔 index.html 이 있으므로
    let rel = null;
    const sw2 = makeSw(srcFull, () => new Promise(res => { rel = () => res(mkRes(200, 'late')); }), { timeScale: 0.05 });
    await (await sw2.caches.open(CACHE)).put(BASE + 'index.html', mkRes(200, 'idx-old'));
    const ev = sw2.fetchEv(BASE, 'navigate', { resultingClientId: 'cD' });
    const r = await until(ev.resp, 1500); rel();
    t.ok(r.v && r.v.body === 'idx-old', `'./' 화면 열기도 답이 늦으면 받아 둔 index.html (${r.timeout ? '기다림' : r.v && r.v.body})`);
  }

  // ── 지도 타일: 받아 둔 지역은 덜어 내지 않는다 ──
  {
    const src = srcFull.replace(/const TILE_MAX = \{[^}]+\};/, 'const TILE_MAX = { osm: 10, sat: 10, dem: 10 };').replace(/const TILE_TRIM_EVERY = \d+;/, 'const TILE_TRIM_EVERY = 5;');
    t.ok(src !== srcFull, '타일 한도 상수가 있다');
    const sw = makeSw(src, async () => mkRes(200, 't', 'cors'));
    const meta = await sw.caches.open('navaid-meta');
    const area = []; for (let i = 0; i < 30; i++) area.push(`10/${i}/7`);
    const setPins = areas => meta.put(BASE + '__tile_pins', mkRes(200, JSON.stringify({ v: 1, areas })));
    await setPins([{ id: 1, k: 'osm', tpl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', t: area.join(',') },
      { id: 2, k: 'sat', tpl: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', t: '9/3/4,9/5/6' },
      { id: 3, k: 'osm', tpl: 'https://t.example.test/{z}/{x}/{-y}.png', t: '3/1/2' }]);
    // 같은 주소의 개발판(Map)이 적은 목록도 함께 지킨다(타일 캐시를 함께 쓴다)
    await meta.put(ORIGIN + '/Map/__tile_pins', mkRes(200, JSON.stringify({ v: 1, areas: [{ id: 9, k: 'osm', tpl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', t: '9/100/1' }] })));
    for (const s of area) await get(sw, `https://tile.openstreetmap.org/${s}.png`);
    for (let i = 0; i < 40; i++) await get(sw, `https://tile.openstreetmap.org/9/100/${i}.png`);
    let k = await sw.dump('navaid-tiles');
    const kept = k.filter(u => /\/10\/\d+\/7\.png$/.test(u)).length, loose = k.length - kept;
    t.ok(kept === 30 && loose <= 16 && !k.includes('https://tile.openstreetmap.org/9/100/0.png') && k.includes('https://tile.openstreetmap.org/9/100/39.png'),
      `받아 둔 지역 타일(30장)은 남기고 지나가며 본 것만 덜어 낸다 (지역 ${kept}장 · 그 밖 ${loose}장)`);
    t.ok(k.includes('https://tile.openstreetmap.org/9/100/1.png'), '같은 주소의 개발판(Map)이 적은 지킬 목록도 합쳐 지킨다');
    // 지역을 지우면(목록에서 빠지면) 다시 덜어 낼 수 있다
    await setPins([]); await meta.delete(ORIGIN + '/Map/__tile_pins');
    for (let i = 40; i < 60; i++) await get(sw, `https://tile.openstreetmap.org/9/100/${i}.png`);
    k = await sw.dump('navaid-tiles');
    t.ok(k.length <= 15 && k.filter(u => /\/10\/\d+\/7\.png$/.test(u)).length < 30, `지킬 목록에서 빠진 지역의 타일은 다시 덜어 낸다 (${k.length}장)`);
    // 주소 틀 — {z}/{y}/{x}(Esri) · {-y}(TMS)
    const ctx = vm.createContext({});
    vm.runInContext(/function _tilePinUrl[\s\S]*?\n\}/.exec(srcFull)[0], ctx);
    t.ok(vm.runInContext("_tilePinUrl('https://a/{z}/{y}/{x}', 9, 3, 4)", ctx) === 'https://a/9/4/3' && vm.runInContext("_tilePinUrl('https://a/{z}/{x}/{-y}.png', 3, 1, 2)", ctx) === 'https://a/3/1/5.png',
      '지킬 목록의 주소 틀은 앱(tileUrlFrom)과 같은 법으로 바꾼다');
  }
}

// ── 앱 쪽 ─────────────────────────────────────────────────────────
const p2 = v => String(v).padStart(2, '0');
const dh = ms => { const d = new Date(ms); return p2(d.getUTCDate()) + p2(d.getUTCHours()); };
const dhm = ms => dh(ms) + p2(new Date(ms).getUTCMinutes());

export async function run(page, t) {
  await runSw(t);

  // ── ③ 차트 PDF 는 charts.json 을 준 저장소에서 ──
  const rl = await page.evaluate(async () => {
    const real = window.fetch, keep = localStorage.getItem('chartRelayState'), seen = [];
    const out = {};
    window.fetch = async u => {
      u = String(u);
      // 이 시험이 부른 것만 센다 — 그사이 앱이 따로 받는 자료(기상 · NOTAM …)가 끼면 셈이 흔들린다
      if (/(chart|demo|other)-data|charts\.json|\.pdf/.test(u)) seen.push(u.includes('/' + DATA_RELAY_REPOS[0] + '/') ? 'S' : 'M');
      if (u.includes('/' + DATA_RELAY_REPOS[0] + '/')) return new Response('nf', { status: 404 });
      if (/charts\.json/.test(u)) return new Response(JSON.stringify({ format: 1, published: '2099-01-01', charts: [] }), { status: 200 });
      return new Response(new Uint8Array([37, 80, 68, 70, 45, 49]), { status: 200 });
    };
    try {
      localStorage.removeItem('chartRelayState');
      const d = await chartRelayIndex();
      out.repo = d._relayRepo; out.json = JSON.stringify(d).includes('_relayRepo');
      seen.length = 0;
      await _chartRelayFetchPdf({ file: 'RKSS/AD 2-1.pdf' }, d._relayRepo);
      await _chartRelayFetchPdf({ file: 'RKPK/AD 2-1.pdf' }, d._relayRepo);
      out.pdf = seen.join('');
      // 같은 가지의 처음 보는 파일도 받아진 저장소부터
      for (const k in _relayGood) delete _relayGood[k];
      seen.length = 0; await relayFetch('demo-data', 'a.json', {}); out.a = seen.join('');
      seen.length = 0; await relayFetch('demo-data', 'b.json', {}); out.b = seen.join('');
      seen.length = 0; await relayFetch('other-data', 'b.json', {}).catch(() => null); out.other = seen.join('');
      // 고정(pin)한 저장소에 없으면 다른 저장소로 가지 않는다
      seen.length = 0;
      try { await relayFetch('chart-data', 'x.pdf', {}, '', 0); out.pinErr = 'none'; } catch (e) { out.pinErr = e.message; }
      out.pinTries = seen.join('');
    } finally {
      window.fetch = real;
      if (keep == null) localStorage.removeItem('chartRelayState'); else localStorage.setItem('chartRelayState', keep);
      for (const k in _relayGood) delete _relayGood[k];
    }
    return out;
  });
  t.ok(rl.repo === 1 && !rl.json, `차트 목록에 그것을 준 저장소 번호를 붙인다(저장되는 JSON 에는 넣지 않는다) (${rl.repo})`);
  t.eq(rl.pdf, 'MM', '차트 PDF 는 목록을 준 저장소에서만 받는다 — 파일마다 404 를 먼저 내지 않는다');
  t.ok(rl.a === 'SM' && rl.b === 'M' && rl.other === 'SM', `가지마다도 받아진 저장소를 기억한다 (${rl.a} | ${rl.b} | 다른 가지 ${rl.other})`);
  t.ok(rl.pinErr === 'HTTP 404' && rl.pinTries === 'S', `저장소를 고정하면 그 저장소만 본다 (${rl.pinErr} · ${rl.pinTries})`);

  // ── ② 받아 둔 지역의 타일 지키기 ──
  const pin = await page.evaluate(async () => {
    const out = {};
    const keepT = localStorage.getItem('tileSrc'), keepA = localStorage.getItem('mapAreas');
    const keepF = window.fetch, keepC = uiConfirm, keepE = navigator.storage && navigator.storage.estimate;
    const readPins = async () => { const r = await (await caches.open('navaid-meta')).match(_tilePinsKey()); return r ? r.json() : null; };
    const cu = { url: 'https://tiles.example.test/m/{z}/{x}/{y}.png', attr: 'X', offline: true };
    try {
      localStorage.setItem('tileSrc', JSON.stringify({ map: 'custom', sat: 'custom', custom: { map: cu, sat: cu } }));
      localStorage.setItem('mapAreas', JSON.stringify([{ id: 7, name: 'RKSS → RKTU', sat: false, tpl: cu.url, at: Date.now(), n: 10, pts: [[37.55, 126.79], [36.72, 127.5]], bbox: [36.6, 126.6, 37.7, 127.7] }]));
      await tilePinsSync();
      let p = await readPins();
      const want = routeTiles([{ lat: 37.55, lon: 126.79 }, { lat: 36.72, lon: 127.5 }], RT_Z_MIN, RT_Z_MAX, RT_CORRIDOR_NM).length;
      out.first = p && p.areas.length === 1 && p.areas[0].id === 7 && p.areas[0].k === 'osm' && p.areas[0].tpl === cu.url && p.areas[0].t.split(',').length === want;
      // 경로 지도 받기 — 받는 동안에도 지킬 목록에 있고, 끝나면 그 지역(id)에 받을 때의 타일 목록이 그대로 붙는다
      S.wps = [{ ident: 'AAA', lat: 37.123456, lon: 126.987654 }, { ident: 'BBB', lat: 36.987654, lon: 127.234567 }];
      const exact = _rtPinStr(routeTiles(S.wps, RT_Z_MIN, RT_Z_MAX, RT_CORRIDOR_NM));
      let during = null, n = 0;
      // 타일 요청만 본다 — 그사이 다른 주기 작업의 요청(기상 · 자료 갱신 등)이 먼저 잡히면 지킬 목록을 적기 전이라 흔들린다
      window.fetch = async (u) => { if (String(u).includes('tiles.example.test') && !n++) during = await readPins(); return {}; };
      uiConfirm = async () => true;
      const job = await routePrefetch();
      await new Promise(r => setTimeout(r, 100)); await tilePinsSync();
      p = await readPins();
      const areas = mapAreas(), mine = areas.find(a => a.name === 'AAA → BBB');
      out.during = !!(during && during.areas.some(a => a.t === exact));
      out.after = !!(mine && p.areas.some(a => a.id === mine.id && a.t === exact)) && p.areas.length === 2 && job && job.done > 0;
      // 지역 지우기 → 받아 둔 지도 화면이 다시 그려지며 목록에서 뺀다
      await mapAreaDelete(mine.id);
      await new Promise(r => setTimeout(r, 300));
      p = await readPins();
      out.del = p && p.areas.length === 1 && p.areas[0].id === 7;
      // 저장 공간 알림
      const quota = async (usage, q) => {
        navigator.storage.estimate = async () => ({ usage, quota: q });
        navGo('cdu'); switchMode('MAPS');
        for (let k = 0; k < 30 && !document.getElementById('of-quota') && /살펴보는/.test((document.getElementById('of-body') || {}).textContent || ''); k++) await new Promise(r => setTimeout(r, 100));
        await new Promise(r => setTimeout(r, 200));
        const el = document.getElementById('of-quota');
        return el ? el.textContent : '';
      };
      out.full = await quota(950 * 1048576, 1000 * 1048576);
      out.roomy = await quota(10 * 1048576, 4000 * 1048576);
      // 모든 지역을 지우면 목록도 지운다
      localStorage.setItem('mapAreas', '[]'); await tilePinsSync();
      out.empty = (await readPins()) === null;
    } finally {
      window.fetch = keepF; uiConfirm = keepC;
      if (keepE) navigator.storage.estimate = keepE; else delete navigator.storage.estimate;
      if (keepT == null) localStorage.removeItem('tileSrc'); else localStorage.setItem('tileSrc', keepT);
      if (keepA == null) localStorage.removeItem('mapAreas'); else localStorage.setItem('mapAreas', keepA);
      await tilePinsSync(); S.wps = []; S.awp = -1;
      try { await caches.delete('navaid-tiles'); } catch (e) { /* */ }
    }
    return out;
  });
  t.ok(pin.first, '받아 둔 지역의 타일 목록을 지킬 목록(navaid-meta __tile_pins)에 적는다');
  t.ok(pin.during, '경로 지도 받기 — 받는 동안에도 그 타일을 지킨다(받기 전에 적는다)');
  t.ok(pin.after, '받은 뒤에는 그 지역(id)에 받을 때 쓴 타일 목록을 그대로 붙인다');
  t.ok(pin.del, '지역을 지우면 지킬 목록에서 빠진다');
  t.ok(/저장 공간이 거의 찼습니다/.test(pin.full) && /95%/.test(pin.full) && pin.roomy === '', `저장 공간이 거의 차면 받아 둔 지도 화면에 알린다 (${pin.full.slice(0, 40)})`);
  t.ok(pin.empty, '받아 둔 지역이 없으면 지킬 목록을 지운다');

  // ── ④ TAF ──
  const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/wx/taf.json'), 'utf8'));
  // 수집기(scripts/wx_relay.py parse_tafs)와 같은 꼴로 — 국내 공항 · 공항마다 가장 새 발표
  const best = {};
  fx.forEach(o => { if (!/^RK[A-Z]{2}$/.test(o.icaoId)) return; const iss = Date.parse(o.issueTime); if (!best[o.icaoId] || iss > best[o.icaoId].iss) best[o.icaoId] = { iss, o }; });
  const fxList = Object.keys(best).sort().map(k => ({ icao: k, raw: best[k].o.rawTAF, issued: best[k].o.issueTime, from: new Date(best[k].o.validTimeFrom * 1000).toISOString(), to: new Date(best[k].o.validTimeTo * 1000).toISOString() }));
  // 지금 기준의 TAF — 발표 2시간 전 · 1시간 전부터 30시간 유효 · 6시간 뒤 FM · 처음 3시간 TEMPO
  const H = 3600e3, now = Date.now(), h0 = Math.floor(now / H) * H;
  const iss = h0 - 2 * H, vf = h0 - H, vt = vf + 30 * H;
  const mk = (icao, extra) => `TAF ${icao} ${dhm(iss)}Z ${dh(vf)}/${dh(vt)} 32010KT 9999 FEW030 TEMPO ${dh(vf)}/${dh(vf + 3 * H)} 4000 -SHRA BKN015 FM${dhm(vf + 6 * H)} 27015G25KT 9999 SCT020${extra || ''}`;
  const liveList = [
    { icao: 'RKSS', raw: mk('RKSS'), issued: new Date(iss).toISOString(), from: new Date(vf).toISOString(), to: new Date(vt).toISOString() },
    { icao: 'RKPK', raw: mk('RKPK', ' <img src=x onerror=alert(1)>'), issued: new Date(iss).toISOString(), from: new Date(vf).toISOString(), to: new Date(vt).toISOString() },
  ];
  const tf = await page.evaluate(async ({ fxList, liveList }) => {
    const out = {};
    // 풀이
    const issued = Date.UTC(2025, 11, 1, 23, 0);
    const P = tafParse('TAF RKSS 012300Z 0200/0306 32010KT 9999 FEW030 BECMG 0203/0205 27015KT TEMPO 0206/0210 4000 -SHRA BKN015 FM021200 30010KT CAVOK PROB30 TEMPO 0214/0218 TSRA', { issued });
    out.kinds = P.groups.map(g => g.kind).join(',');
    out.valid = [P.from, P.to].map(v => new Date(v).toISOString().slice(0, 13)).join('/');
    const at = (d, h) => tafActive(P, Date.UTC(2025, 11, d, h, 30)).map(i => P.groups[i].kind).join('+');
    out.act = [at(2, 1), at(2, 7), at(2, 15), at(3, 7)].join(' | ');
    out.roll = [tafTimeMs('31', '18', 0, Date.UTC(2026, 1, 1, 0)), tafTimeMs('01', '06', 0, Date.UTC(2026, 0, 31, 23)), tafTimeMs('02', '24', 0, Date.UTC(2026, 1, 2, 0))].map(v => new Date(v).toISOString().slice(0, 13)).join(' | ');
    // 중계 받기 · 10분 기억
    const real = window.fetch, realNow = Date.now;
    let list = fxList, hits = 0, off = 0;
    Date.now = () => realNow() + off;
    window.fetch = async u => {
      u = String(u);
      if (u.includes('wx-data/taf.json')) { hits++; return new Response(JSON.stringify({ generated: new Date().toISOString(), src: 'aviationweather.gov', list }), { status: 200 }); }
      if (u.includes('wx-data/metar.json')) return new Response(JSON.stringify({ generated: new Date().toISOString(), list: [
        { icao: 'RKSS', raw: 'RKSS ' + new Date(Date.now() - 20 * 60e3).toISOString().replace(/^\d{4}-\d{2}-(\d{2})T(\d{2}):(\d{2}).*$/, '$1$2$3Z') + ' 32008KT 9999 FEW030 08/M02 Q1021', obs: new Date(Date.now() - 20 * 60e3).toISOString() },
        { icao: 'RKPK', raw: 'RKPK ' + new Date(Date.now() - 20 * 60e3).toISOString().replace(/^\d{4}-\d{2}-(\d{2})T(\d{2}):(\d{2}).*$/, '$1$2$3Z') + ' 27010KT 9999 SCT030 12/02 Q1019', obs: new Date(Date.now() - 20 * 60e3).toISOString() }] }), { status: 200 });
      throw new TypeError('blocked');
    };
    const keepIvao = _ivaoMetar, keepVat = _vatsimMetar;
    _ivaoMetar = async () => { throw new Error('x'); }; _vatsimMetar = async () => { throw new Error('x'); };
    try {
      _tafRelay = { at: 0, failAt: 0, gen: 0, map: null, p: null };
      const a = await tafGet('RKSS');
      out.fx = a && { raw: a.raw, issued: new Date(a.issued).toISOString(), src: a.src, groups: a.tf.groups.length };
      await tafGet('RKPK'); out.hits1 = hits;
      out.none = await tafGet('RKTU');
      off = 11 * 60e3; await tafGet('RKSS'); out.hits2 = hits; off = 0;
      // PLAN 기상 줄
      list = liveList;
      _tafRelay = { at: 0, failAt: 0, gen: 0, map: null, p: null };
      _metarRelay = { at: 0, failAt: 0, gen: 0, map: null, p: null };
      S.wps = [{ ident: 'RKSS', lat: 37.5583, lon: 126.7906 }, { ident: 'RKPK', lat: 35.1795, lon: 128.9382 }]; S.awp = 1;
      for (const k in _fpWx) delete _fpWx[k];
      setSolo('plan'); fpGo('LIST');
      await fpWxRefresh(true);
      const el = document.getElementById('fp-wx');
      out.plan = el ? el.textContent : '';
      out.planBoxes = el ? el.querySelectorAll('details.taf-box').length : 0;
      out.planOn = el ? [...el.querySelectorAll('.taf-g.on')].map(x => x.textContent).join(' || ') : '';
      out.xss = el ? !!el.querySelector('img') : true;
      out.sums = el ? [...el.querySelectorAll('.taf-box summary')].map(x => x.textContent) : [];
      // 브리핑 글 · 줄
      out.briefTxt = fpTafText('RKPK'); out.briefHtml = fpTafBriefHtml('RKSS');
      out.briefImg = (() => { const d = document.createElement('div'); d.innerHTML = fpTafBriefHtml('RKPK'); return !!d.querySelector('img'); })();
      // 공항 기상 창
      navGo('map');
      showAptWx('RKSS', '김포', [37.5583, 126.7906]);
      for (let k = 0; k < 40 && !document.querySelector('.apt-wx-popup .apt-taf .taf-box'); k++) await new Promise(r => setTimeout(r, 100));
      const pop = document.querySelector('.apt-wx-popup');
      out.pop = pop ? pop.innerText : '';
      out.popOpen = !!document.querySelector('.apt-wx-popup .apt-taf details[open]');
      try { leafMap.closePopup(); } catch (e) { /* */ }
      // 끝난 TAF · 오래된 발표
      const old = { raw: 'TAF RKSS 011700Z 0118/0224 32008KT 9999 FEW030', issued: Date.UTC(2025, 11, 1, 17), src: 'aviationweather.gov' };
      const d = document.createElement('div'); d.innerHTML = tafBlockHtml(old, {});
      out.expired = d.innerText;
    } finally {
      window.fetch = real; Date.now = realNow; _ivaoMetar = keepIvao; _vatsimMetar = keepVat;
      _tafRelay = { at: 0, failAt: 0, gen: 0, map: null, p: null };
      _metarRelay = { at: 0, failAt: 0, gen: 0, map: null, p: null };
      S.wps = []; S.awp = -1; for (const k in _fpWx) delete _fpWx[k];
    }
    return out;
  }, { fxList, liveList });
  t.eq(tf.kinds, 'BASE,BECMG,TEMPO,FM,PROB30 TEMPO', 'TAF 풀이 — 본문 · BECMG · TEMPO · FM · PROB30 TEMPO 로 나눈다');
  t.eq(tf.valid, '2025-12-02T00/2025-12-03T06', 'TAF 유효 시간(DDHH/DDHH)');
  t.eq(tf.act, 'BASE | BASE+BECMG+TEMPO | FM+PROB30 TEMPO | ', 'ETA 에 걸리는 묶음 — 본문/FM 하나와 그때의 BECMG · TEMPO · PROB, 유효 밖이면 없음');
  t.eq(tf.roll, '2026-01-31T18 | 2026-02-01T06 | 2026-02-03T00', 'TAF 시각 — 달이 바뀔 때 · HH=24 는 다음 날 00시');
  t.ok(tf.fx && /012300Z/.test(tf.fx.raw) && tf.fx.issued === '2025-12-01T23:00:00.000Z' && tf.fx.src === 'aviationweather.gov' && tf.fx.groups >= 1,
    `taf.json(수집기 꼴)을 읽는다 — 공항마다 가장 새 발표 (${tf.fx && tf.fx.raw.slice(0, 30)})`);
  t.ok(tf.hits1 === 1 && tf.none === null && tf.hits2 === 2, `taf.json 은 10분 동안 다시 받지 않는다 · 없는 공항은 null (받기 ${tf.hits1} → ${tf.hits2})`);
  t.ok(tf.planBoxes === 2 && /TAF/.test(tf.plan) && /발표 2시간/.test(tf.plan) && /출처: aviationweather\.gov/.test(tf.plan),
    `PLAN 기상 줄 — 출발 · 도착 METAR 아래 TAF(발표 시각 · 나이 · 출처) (${tf.planBoxes}개)`);
  t.ok(tf.sums.length === 2 && /출발\(지금\)/.test(tf.sums[0]) && /TEMPO/.test(tf.sums[0]) && /^TAF ETA \d\d:\d\d/.test(tf.sums[1]),
    `TAF 요약 — 출발은 지금, 도착은 ETA 에 걸리는 묶음을 앞에 (${tf.sums.map(s => s.slice(0, 60)).join(' / ')})`);
  t.ok(/TEMPO/.test(tf.planOn), `그 시각의 묶음을 밝혀 보인다 (${tf.planOn.slice(0, 80)})`);
  t.ok(!tf.xss && !tf.briefImg && /<img src=x/.test(tf.plan + tf.briefTxt), 'TAF 원문은 글로 넣는다(HTML 로 읽지 않는다)');
  t.ok(/^RKPK TAF \(발표 2시간/.test(tf.briefTxt) && /ETA \d\d:\d\d/.test(tf.briefTxt) && /\| TAF RKPK/.test(tf.briefTxt) && /class="br-li br-taf"/.test(tf.briefHtml),
    `브리핑용 TAF 글 · 줄 (${tf.briefTxt.slice(0, 70)})`);
  t.ok(/RKSS — METAR/.test(tf.pop) && /TAF/.test(tf.pop) && /TAF RKSS|RKSS \d{6}Z/.test(tf.pop) && tf.popOpen, `공항 기상 창에 TAF (${tf.pop.replace(/\s+/g, ' ').slice(0, 90)})`);
  t.ok(/유효 시간이 끝났습니다/.test(tf.expired), `끝난 TAF 는 그렇다고 적는다 (${tf.expired.replace(/\s+/g, ' ').slice(0, 60)})`);

  t.eq((page.errors || []).length, 0, `페이지 오류 없음 (${(page.errors || []).slice(0, 2).join(' | ')})`);
}
