// 관리 · 이용(35-manage · 34-admin · 20-ops2 · sw.js · worker) — 30가지 관리 개선
//  ① 바뀐 점 — 판마다 APP_CHANGES · 처음 깐 기기는 띄우지 않음 · 새 판이면 띠(창을 막지 않음) · 비행 중이면 미룸 · 설정 줄
//  ② 비행 전 앱 점검(PREFLT) — 묶음 다섯 · 확인할 것 수 · 단추 · BRIEF 에서 잇기
//  ③ 저장 공간(STORE) — 공항별 차트 크기 · 지우기 · 갱신에서도 빼기(chartRelayDiff) · 다시 받기
//  ④ 주소 하나로 — github.io 에서만 안내 · 기기 · 주소 옮기기 창
//  ⑤ 비행 중 새 판 미루기 — sw.js 가 '비행 중?'을 묻고 기다린다 · 앱이 답한다
//  ⑥ 관리자 — 수집 상태(서버) · 오류 모음(같은 오류끼리) · 위치 공유 운용 보안 안내
//  ⑦ 중계 남용 막기 · 오류 14일 · 라이브러리 판 목록(vendor-check --offline)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/env.mjs';
import { offlineCheck } from '../../scripts/vendor-check.mjs';

export const name = '관리 · 이용 — 바뀐 점 · 비행 전 점검 · 저장 공간 · 비행 중 갱신 미루기';

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// sw.js 의 설치 — 열린 화면이 '비행 중'이라 답하면 skipWaiting 하지 않는다
async function swInstall(flyAnswers) {
  const src = read('sw.js');
  let skip = 0;
  const listeners = {};
  class MC { constructor() { const a = { onmessage: null }, b = { postMessage: d => setTimeout(() => a.onmessage && a.onmessage({ data: d }), 5) }; this.port1 = a; this.port2 = b; } }
  const clients = flyAnswers.map(ans => ({ postMessage: (msg, ports) => { if (msg.type === 'flying?' && ans !== 'silent') ports[0].postMessage({ flying: ans }); } }));
  const store = new Map();
  const mk = () => ({ status: 200, ok: true, type: 'basic', clone() { return mk(); } });
  const cache = m => ({ async match(r) { return m.get(typeof r === 'string' ? r : r.url); }, async put(r, v) { m.set(typeof r === 'string' ? r : r.url, v); }, async keys() { return [...m.keys()].map(url => ({ url })); }, async delete(r) { return m.delete(r); } });
  const self = {
    location: { origin: 'https://app.test', href: 'https://app.test/sw.js' },
    registration: { active: {} },
    addEventListener: (t, fn) => { listeners[t] = fn; },
    skipWaiting: async () => { skip++; },
    clients: { claim: async () => {}, matchAll: async () => clients },
  };
  const ctx = {
    self, URL, console, Promise, MessageChannel: MC, setTimeout, clearTimeout,
    caches: { async open(n) { if (!store.has(n)) store.set(n, new Map()); return cache(store.get(n)); }, async has(n) { return store.has(n); }, async keys() { return [...store.keys()]; }, async delete(n) { return store.delete(n); }, async match() { return undefined; } },
    fetch: async () => mk(),
    Request: class { constructor(u) { this.url = new URL(u, 'https://app.test/').href; } },
    Response: Object.assign(function () { return mk(); }, { error: () => ({ type: 'error' }) }),
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const waits = [];
  listeners.install({ waitUntil: p => waits.push(p) });
  await Promise.all(waits);
  const before = skip;
  listeners.message && listeners.message({ data: { type: 'skip' }, source: null });
  return { skipped: before > 0, skipAfterMsg: skip > before };
}

export async function run(page, t) {
  // ── ① 바뀐 점 ────────────────────────────────────────────────────
  const sw = read('sw.js'), man = read('js/35-manage.js');
  const cache = +/navaid-app-v(\d+)/.exec(sw)[1];
  const top = +/const APP_CHANGES = \[\s*\{\s*v:\s*(\d+)/.exec(man)[1];
  t.ok(cache === top, `바뀐 점 맨 위 판(v${top}) = 서비스 워커 CACHE(v${cache})`);
  const ch = await page.evaluate(async () => {
    const r = {};
    localStorage.removeItem('chgSeen');
    r.first = changesNotice(); r.firstSeen = changesSeen(); r.firstBar = !!document.querySelector('.app-bar[data-bar="chg"]');
    appStore.set('chgSeen', APP_CHANGES[0].v - 1);
    r.next = changesNotice();
    const bar = document.querySelector('.app-bar[data-bar="chg"]');
    r.bar = bar && bar.textContent; r.sheetOpen = uiSheetIsOpen('changes');
    r.seenAfter = changesSeen();
    changesOpen();
    const sh = document.querySelector('#ui-sheet[data-id="changes"]');
    r.sheet = sh && sh.textContent; r.barGone = !document.querySelector('.app-bar[data-bar="chg"]');
    uiSheetClose();
    // 비행 중이면 띄우지 않는다
    appStore.set('chgSeen', APP_CHANGES[0].v - 1);
    const keep = window._o2Flying; window._o2Flying = () => true;
    r.flying = changesNotice(); r.flyBar = !!document.querySelector('.app-bar[data-bar="chg"]');
    window._o2Flying = keep;
    mgBarClose('chg');
    switchMode('SETTINGS');
    r.set = document.getElementById('mainContentArea').textContent;
    switchMode('HOME');
    r.list = APP_CHANGES.every(c => c.v > 0 && /^\d{4}-\d\d-\d\d$/.test(c.d) && c.t.length) && APP_CHANGES.every((c, i) => !i || c.v < APP_CHANGES[i - 1].v);
    return r;
  });
  t.ok(ch.first === false && ch.firstSeen === +ch.firstSeen && ch.firstSeen > 0 && !ch.firstBar, '처음 깐 기기 — 띄우지 않고 판 번호만 적어 둔다');
  t.ok(ch.next === true && /새 판/.test(ch.bar || '') && !ch.sheetOpen && ch.seenAfter === top, `새 판이면 띠 하나(창을 막지 않는다) — "${(ch.bar || '').slice(0, 40)}"`);
  t.ok(new RegExp('v' + top).test(ch.sheet || '') && ch.barGone, '🆕 바뀐 점 창 — 판 · 날짜 · 바뀐 것, 열면 띠는 닫힌다');
  t.ok(ch.flying === false && !ch.flyBar, '비행 중이면 바뀐 점 띠를 띄우지 않는다');
  t.ok(/비행 전 앱 점검/.test(ch.set) && /저장 공간/.test(ch.set) && /기기 · 주소 옮기기/.test(ch.set) && /바뀐 점/.test(ch.set), '설정 → 앱: 비행 전 점검 · 저장 공간 · 기기 · 주소 옮기기 · 바뀐 점');
  t.ok(ch.list, 'APP_CHANGES — 판은 위에서 아래로 줄고, 판마다 날짜 · 바뀐 것');

  // ── ② 비행 전 앱 점검 ──────────────────────────────────────────────
  const pf = await page.evaluate(async () => {
    switchMode('PREFLT');
    for (let i = 0; i < 60 && document.querySelector('#pf-body.of-dim'); i++) await new Promise(r => setTimeout(r, 100));
    const el = document.getElementById('pf-body');
    const r = { txt: el ? el.textContent : '', heads: [...document.querySelectorAll('#pf-body .br-h')].map(h => h.textContent), rows: document.querySelectorAll('#pf-body .pf-row').length,
      warn: document.querySelectorAll('#pf-body .pf-row.warn').length, sum: (document.querySelector('#pf-body .pf-sum') || {}).textContent || '', at: appStore.get('preflightAt', 0) };
    const rows = await preflightCollect();
    r.bad = rows.filter(x => x.ok === false).length;
    switchMode('BRIEF');
    await new Promise(res => setTimeout(res, 300));
    r.brief = !!document.querySelector('#mainContentArea [data-act="switchMode"][data-args*="PREFLT"], #mainContentArea [data-act="switchMode"]') && /비행 전 앱 점검/.test(document.getElementById('mainContentArea').textContent);
    switchMode('HOME');
    return r;
  });
  t.ok(['오프라인 준비', '차트 · AIRAC', '자료 신선도', '저장 공간 · 백업'].every(g => pf.heads.includes(g)) && pf.rows >= 6, `비행 전 점검 — 묶음 ${pf.heads.join(' / ')} · 줄 ${pf.rows}`);
  t.ok(pf.warn === pf.bad && (pf.bad ? /확인할 것 \d+가지/.test(pf.sum) : /준비됐습니다/.test(pf.sum)), `맨 위 요약이 ⚠ 줄 수와 같다 (${pf.sum})`);
  t.ok(/공식 자료/.test(pf.txt) && pf.at > Date.now() - 60e3, '앱 준비만 본다는 안내 · 점검 시각을 적어 둔다');
  t.ok(pf.brief, 'BRIEF 화면에서 비행 전 앱 점검으로 간다');

  // ── ③ 저장 공간 · 차트 갱신에서 빼기 ─────────────────────────────
  const st = await page.evaluate(async () => {
    const r = {};
    const blob = n => new Blob([new Uint8Array(n)], { type: 'application/pdf' });
    await idbPut('RKZZ|2-1', blob(3000)); await idbPut('RKZZ|2-2', blob(2000)); await idbPut('RKYY|2-1', blob(1000));
    const sizes = await storeChartSizes();
    r.zz = sizes.RKZZ; r.yy = sizes.RKYY;
    switchMode('STORE');
    for (let i = 0; i < 60 && document.querySelector('#st-body.of-dim'); i++) await new Promise(res => setTimeout(res, 100));
    r.txt = (document.getElementById('st-body') || {}).textContent || '';
    const keep = window.uiConfirm; const asks = [];
    window.uiConfirm = async m => { asks.push(String(m)); return true; };
    r.drop = await storeChartDrop('RKZZ');
    window.uiConfirm = keep;
    r.asks = asks.length;
    r.left = (await idbGetAllKeys()).filter(k => /^RK(ZZ|YY)\|/.test(k)).sort();
    r.skip = chartSkipList();
    const d = { charts: [{ file: 'AD/RKZZ/(2-1) AD CHART.pdf', sha1: 'a', size: 10 }, { file: 'AD/RKYY/(2-1) AD CHART.pdf', sha1: 'b', size: 10 }] };
    const diff = chartRelayDiff(d, { 'RKZZ|2-9': 'old' }, new Set());
    r.want = diff.want.map(w => w.m.key); r.gone = diff.gone;
    storeChartUnskip('RKZZ');
    r.skip2 = chartSkipList();
    r.want2 = chartRelayDiff(d, {}, new Set()).want.map(w => w.m.key).sort();
    switchMode('HOME');
    await idbDeleteByPrefix('RKYY|');
    return r;
  });
  t.ok(st.zz && st.zz.n === 2 && st.zz.bytes === 5000 && st.yy && st.yy.n === 1 && st.yy.bytes === 1000, `공항별 차트 수 · 크기(IndexedDB 그대로) — ${JSON.stringify(st.zz)} · ${JSON.stringify(st.yy)}`);
  t.ok(/RKZZ/.test(st.txt) && /차트/.test(st.txt), '저장 공간 화면 — 공항별 줄');
  t.ok(st.drop === true && st.asks === 2 && st.left.join() === 'RKYY|2-1' && st.skip.includes('RKZZ'), `지우기 — 두 번 묻고(지우기 · 갱신에서도 빼기) 그 공항만 지운다 (${st.left.join(',')})`);
  t.ok(st.want.join() === 'RKYY|2-1' && !st.gone.includes('RKZZ|2-9'), '뺀 공항은 차트 갱신이 받지도 · 지우지도 않는다');
  t.ok(!st.skip2.includes('RKZZ') && st.want2.join() === 'RKYY|2-1,RKZZ|2-1', "'다시 받기' — 다음 갱신에서 다시 받는다");

  // ── ④ 주소 하나로 ──────────────────────────────────────────────────
  const ad = await page.evaluate(() => {
    const r = { onPages: mgOnPages(), here: addrNotice() };
    moveGuideOpen();
    const sh = document.querySelector('#ui-sheet[data-id="move"]');
    r.move = sh && sh.textContent;
    r.btns = sh ? [...sh.querySelectorAll('[data-act]')].map(b => b.dataset.act) : [];
    uiSheetClose();
    return r;
  });
  t.ok(!ad.onPages && ad.here === false, '공식 주소(github.io 가 아님)에서는 주소 옮기기 안내를 띄우지 않는다');
  t.ok(/백업/.test(ad.move || '') && ['backupExport', 'backupImport', 'syncRequestOpen'].every(a => ad.btns.includes(a)), `기기 · 주소 옮기기 — 백업 내보내기 · 가져오기 · QR 동기화 (${ad.btns.join(',')})`);
  t.ok(/APP_HOME = 'https:\/\/map\.skycompass\.workers\.dev\/'/.test(man) && /\.github\\\.io\$/.test(man) && /14 \* 864e5/.test(man), '주소 안내 — github.io 에서만 · 14일에 한 번 · 공식 주소는 workers.dev');

  // ── ⑤ 비행 중 새 판 미루기 ─────────────────────────────────────────
  const a = await swInstall([false, false]), b = await swInstall([false, true]), c = await swInstall(['silent']);
  t.ok(a.skipped && !b.skipped && c.skipped, `새 서비스 워커 — 비행 중인 화면이 있으면 기다린다(답이 없는 옛 화면은 기다리지 않는다) [${a.skipped},${b.skipped},${c.skipped}]`);
  t.ok(b.skipAfterMsg, "착륙 뒤 앱이 'skip' 을 보내면 그제야 바꾼다");
  const o2 = read('js/20-ops2.js');
  t.ok(/flying\?/.test(o2) && /_o2Flying\(\)/.test(o2) && /type: 'skip'/.test(o2) && /appEvery\('swHeld'/.test(o2), "앱 — '비행 중?'에 답하고, 1분마다 착륙을 보아 기다리던 새 판을 들인다");
  const fly = await page.evaluate(() => {
    const keep = window._o2Flying; window._o2Flying = () => true;
    document.getElementById('upd-bar') && document.getElementById('upd-bar').remove();
    appUpdateReady();
    const bar = !!document.getElementById('upd-bar');
    window._o2Flying = keep;
    return { bar };
  });
  t.ok(!fly.bar, '비행 중에는 "새 버전 — 다시 열기" 띠도 띄우지 않는다');

  // ── ⑥ 관리자 · 운용 보안 안내 ────────────────────────────────────
  const adm = await page.evaluate(() => {
    const msgs = [
      { event: 'message', time: 100, message: 'SkyCompass v574 · android · error\nTypeError: x is undefined\n@ app.bundle.js:10' },
      { event: 'message', time: 200, message: 'SkyCompass v575 · ios · error\nTypeError: x is undefined\n@ app.bundle.js:10' },
      { event: 'message', time: 150, message: 'SkyCompass v575 · android · reject\nNetworkError\n@ ' },
      { event: 'open', time: 1 },
    ].filter(m => m.event === 'message');
    const g = admErrGroup(msgs);
    const r = { n: g.length, top: g[0] && { n: g[0].n, vers: [...g[0].vers].sort().join(), plats: [...g[0].plats].sort().join(), at: g[0].at, kind: g[0].kind, last: g[0].last } };
    const html = admOpsHtml({ at: Date.now(), rows: [{ name: 'ATIS', maxH: 2, age: 3 * 3600e3, n: 5, warn: true }, { name: 'NOTAM', maxH: 6, age: 600e3, n: 9, warn: false }],
      st: { state: 'ok', repo_mb: 3200, repo_warn: '저장소가 3GB 를 넘었습니다' }, runs: [{ name: 'wx', st: 'completed', c: 'failure', at: Date.now() - 60e3 }] });
    r.ops = html.replace(/<[^>]+>/g, ' ');
    r.warns = (html.match(/br-li warn/g) || []).length;
    // 운용 보안 안내 — 한 번 '알겠습니다' 전까지
    localStorage.removeItem('tmOpsecSeen');
    teamOpen();
    r.op1 = !!document.querySelector('#ui-sheet .tm-opsec');
    teamOpsecOk();
    r.opGone = !document.querySelector('#ui-sheet .tm-opsec');
    teamOpen();
    r.op2 = !!document.querySelector('#ui-sheet .tm-opsec');
    uiSheetClose();
    r.reg = ['admOpsOpen', 'admErrOpen', 'admErrCopy', 'teamOpsecOk', 'changesOpen', 'storeChartDrop', 'storeChartUnskip', 'moveGuideOpen', 'mgBarClose'].filter(f => !(Object.prototype.hasOwnProperty.call(APP_ACT, f) || (typeof CDU_ACT === 'object' && Object.prototype.hasOwnProperty.call(CDU_ACT, f))));
    return r;
  });
  t.ok(adm.n === 2 && adm.top.n === 2 && adm.top.vers === 'v574,v575' && adm.top.plats === 'android,ios' && adm.top.at === 'app.bundle.js:10' && adm.top.kind === 'error' && adm.top.last === 200000,
    `오류 모음 — 같은 오류끼리 묶고 판 · 기기 · 마지막 시각 (${JSON.stringify(adm.top)})`);
  t.ok(/ATIS/.test(adm.ops) && /3시간 전/.test(adm.ops) && /3GB/.test(adm.ops) && /wx/.test(adm.ops) && adm.warns === 3, `수집 상태(서버) — 기준 넘은 자료 · 저장소 크기 · 실패한 작업에 ⚠ (${adm.warns})`);
  t.ok(adm.op1 && adm.opGone && !adm.op2, '위치 공유 운용 보안 안내 — 한 번 알겠습니다를 누르면 다시 뜨지 않는다');
  t.ok(!adm.reg.length, `새 단추 함수는 appRegister 로 등록됐다${adm.reg.length ? ' — 빠짐: ' + adm.reg.join(',') : ''}`);

  // ── ⑦ 중계 · 문서 · 라이브러리 ───────────────────────────────────
  const wk = read('worker/index.js');
  t.ok(/TOPIC_RE = \/\^\[A-Za-z0-9_-\]\{12,64\}\$\//.test(wk) && /REQ_PER_MIN/.test(wk) && /ipLimited\(req\)/.test(wk) && /WS_MAX/.test(wk) && /too many connections/.test(wk),
    '중계 남용 막기 — 주제 이름 12자 이상 · 한 곳 분당 요청 한도 · 주제마다 실시간 연결 한도');
  const js = read('js/29-team.js') + read('js/24-sync.js') + read('js/28-check.js');
  const prefixes = ["'navaid-team-'", "'navaid-sync-'", "'skycompass-err-"];
  t.ok(prefixes.every(p => js.includes(p)), '앱이 쓰는 주제 이름은 모두 12자를 넘는다(navaid-team- · navaid-sync- · skycompass-err-)');
  t.ok(/KEEP_LONG = \[\[\/\^skycompass-err-\/, 14 \* 86400\]\]/.test(wk) && /keepFor\(topic\)/.test(wk) && /14일/.test(read('privacy.html')), '오류 보고는 14일 둔다(관리자가 모아 보게) — 처리방침에도 적었다');
  t.ok(/isEvalSupported: false/.test(read('js/11-chartview.js')) && /isEvalSupported: false/.test(read('js/08-ifrdb.js')), 'PDF 보기 — pdf.js 의 글꼴 스크립트 실행을 끈다(CVE-2024-4367)');
  const vb = offlineCheck();
  t.ok(!vb.length, `라이브러리 판 목록(scripts/vendor-check.mjs) = vendor/README.md · 라이선스 파일${vb.length ? ' — ' + vb.join(' / ') : ''}`);
  t.ok(['docs/rollback.md', 'docs/secrets.md'].every(f => fs.existsSync(path.join(ROOT, f))) && !/[?&]password=|비밀번호는 [A-Za-z0-9]{6,}/.test(read('docs/secrets.md')),
    '되돌리기 · 비밀값 교체 문서(값은 적지 않는다)');
}
