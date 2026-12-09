// 기기 자료 지키기(00-storage) — 포인트 · 트랙 · 계획 보관함이 업데이트 · 새로 열기 뒤에도 남는다
//   ① 적을 때마다 기기 안 사본(IndexedDB)   ② localStorage 만 비면 켤 때 사본으로 되살리고 알린다
//   ③ 지운 것은 되살리지 않는다   ④ 꽉 차면 다시 받을 수 있는 캐시를 비우고 한 번 더 적는다
//   ⑤ 끝내 못 적은 것은 사본에 남겨 다음에 켤 때 되살린다   ⑥ Track & Point 안내 줄 · 백업 파일 · 보호 요청
import { openAppHttp } from '../lib/env.mjs';
export const name = '기기 자료 지키기';

export async function run(filePage, t) {
  const app = await openAppHttp(filePage.context().browser());
  try { await runOn(app.page, t); } finally { await app.close(); }
}
const ready = async (page) => {
  await page.waitForFunction(() => typeof tpFolders === 'function' && typeof leafMap === 'object' && typeof KEEP === 'object', null, { timeout: 20000 });
  await page.evaluate(() => KEEP.ready);
};
const reload = async (page) => { await page.reload(); await ready(page); };
// 사본(IndexedDB)에 든 것 — 모아 둔 것을 먼저 쓴다
const mirror = page => page.evaluate(async () => {
  await _keepFlush();
  const rows = await _keepTx('readonly', st => st.getAll());
  return Object.fromEntries((rows || []).map(r => [r.k, r.v]));
});
const PTS = [{ name: '기지', pts: [{ name: 'H1', lat: 35.1, lon: 129.0, show: true }, { name: 'H2', lat: 35.2, lon: 129.1 }] }];
const TRK = [{ name: '순찰', st: { color: '#ff5252' }, trks: [{ name: 'R1', pts: [{ ident: 'A', lat: 35, lon: 129 }, { ident: 'B', lat: 35.3, lon: 129.4 }], show: true }] }];
const PLAN = [{ id: 'p1', name: '부산 순찰', wps: [{ ident: 'RKPK', lat: 35.18, lon: 128.94 }] }];

async function runOn(page, t) {
  await ready(page);
  t.ok(!(await page.evaluate(() => KEEP.off)), '기기 안 사본(IndexedDB)을 쓸 수 있다');

  // ── ① 적을 때마다 사본 ───────────────────────────────────────────
  await page.evaluate(([p, k, l]) => { _tpSave('tpFolders', p); _tpSave('tpTrkFolders', k); appStore.set('fplLib', l); }, [PTS, TRK, PLAN]);
  const m1 = await mirror(page);
  t.ok(m1.tpFolders === JSON.stringify(PTS) && m1.tpTrkFolders === JSON.stringify(TRK) && m1.fplLib === JSON.stringify(PLAN),
    '포인트 · 트랙 · 계획 보관함을 적으면 기기 안 사본에도 적는다');
  const st1 = await page.evaluate(() => _keepStampGet());
  t.ok(st1.tpFolders > 0 && st1.tpTrkFolders > 0, '적은 때를 남긴다(keepStamp)');
  t.ok(!('flightSession' in m1) && !Object.keys(m1).some(k => /^(lm:|elc:|aptInfoDB2$|keepStamp$)/.test(k)), '세션 · 다시 받는 캐시 · 사본 기록은 사본에 두지 않는다');

  // ── ② localStorage 만 비었다 → 켤 때 되살리고 알린다 ─────────────────
  await page.evaluate(() => {
    const raw = localStorage.__raw;
    ['tpFolders', 'tpTrkFolders', 'fplLib', 'keepStamp'].forEach(k => raw.removeItem(localStorage.__prefix + k));
  });
  await reload(page);
  const r2 = await page.evaluate(async () => {
    for (let i = 0; i < 60 && !/되살렸습니다/.test(document.body.innerText); i++) await new Promise(r => setTimeout(r, 50));
    const toast = [...document.querySelectorAll('.ui-toast')].map(e => e.innerText).join(' ');
    return { pts: tpFolders().reduce((a, f) => a + f.pts.length, 0), trks: tpTrkFolders().reduce((a, f) => a + f.trks.length, 0),
      plans: (appStore.get('fplLib', []) || []).length, toast, restored: KEEP.restored.slice(), marks: document.querySelectorAll('.tp-pt-icon').length };
  });
  t.ok(r2.pts === 2 && r2.trks === 1 && r2.plans === 1, `비었던 포인트 · 트랙 · 계획을 사본으로 되살린다 (${r2.pts} · ${r2.trks} · ${r2.plans})`);
  t.ok(r2.restored.includes('tpTrkFolders'), '켤 때 앱이 먼저 적은 빈 트랙 목록([]) 위로도 되살린다');
  t.ok(/되살렸습니다/.test(r2.toast) && /포인트 2개/.test(r2.toast) && /트랙 1개/.test(r2.toast), `되살린 것을 알린다 (${r2.toast.slice(0, 60)})`);
  t.ok(r2.marks >= 1, `되살린 포인트를 지도에 다시 그린다 (${r2.marks})`);

  // 사본도 그대로 맞는다 · 다시 열어도 두 번 되살리지 않는다
  await reload(page);
  const r2b = await page.evaluate(() => KEEP.restored.length);
  t.eq(r2b, 0, '되살린 뒤 다시 열면 되살릴 것이 없다');

  // ── ③ 지운 것은 되살리지 않는다 ─────────────────────────────────────
  await page.evaluate(() => { localStorage.removeItem('fplLib'); _tpSave('tpTrkFolders', []); });
  await reload(page);
  const r3 = await page.evaluate(() => ({ plan: localStorage.getItem('fplLib'), trks: tpTrkFolders().length, restored: KEEP.restored.slice() }));
  t.ok(r3.plan === null && r3.trks === 0 && !r3.restored.length, '사람이 지운 계획 보관함 · 비운 트랙은 되살리지 않는다');
  const m3 = await mirror(page);
  t.ok(!('fplLib' in m3) && m3.tpTrkFolders === '[]', '지운 것은 사본에서도 지운다');

  // ── ④ 꽉 참 → 다시 받을 수 있는 캐시를 비우고 한 번 더 ─────────────────
  const r4 = await page.evaluate(() => {
    const raw = localStorage.__raw, P = localStorage.__prefix;
    raw.setItem(P + 'lm:1:1', '{"t":1}'); raw.setItem('navaid-dev:elc:2:2', '{"t":1}'); raw.setItem(P + 'aptInfoDB2', '{}');
    raw.setItem(P + 'unitDist', '"nm"'); raw.setItem(P + 'appErrLog', '[]');
    const orig = raw.setItem.bind(raw);
    // 캐시가 남아 있는 동안은 꽉 찬 것처럼 — 지킬 자료를 적을 때
    raw.setItem = (k, v) => {
      if (k === P + 'tpFolders' && raw.getItem(P + 'lm:1:1') !== null) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }
      return orig(k, v);
    };
    const room0 = KEEP.room;
    const ok = appStore.set('tpFolders', [{ name: '꽉참', pts: [{ name: 'Q', lat: 35, lon: 129 }] }]);
    delete raw.setItem;
    return { ok, saved: (appStore.get('tpFolders', [])[0] || {}).name, lm: raw.getItem(P + 'lm:1:1'), elc: raw.getItem('navaid-dev:elc:2:2'),
      apt: raw.getItem(P + 'aptInfoDB2'), unit: raw.getItem(P + 'unitDist'), err: raw.getItem(P + 'appErrLog'), dropped: KEEP.room - room0 };
  });
  t.ok(r4.ok && r4.saved === '꽉참', '꽉 차도 캐시를 비우고 다시 적는다');
  t.ok(r4.lm === null && r4.elc === null && r4.apt === null && r4.dropped === 3, `다시 받을 수 있는 캐시만 비운다(배포판 · 개발판 · ${r4.dropped}개)`);
  t.ok(r4.unit === '"nm"' && r4.err === '[]', '설정 · 오류 기록은 비우지 않는다');

  // ── ⑤ 끝내 못 적었다 → 사본에 남겨 다음에 켤 때 되살린다 ───────────────
  const r5 = await page.evaluate(async () => {
    const raw = localStorage.__raw, P = localStorage.__prefix, orig = raw.setItem.bind(raw);
    raw.setItem = (k, v) => { if (k === P + 'tpFolders') { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } return orig(k, v); };
    _tpSave('tpFolders', [{ name: '못적음', pts: [{ name: 'Z1', lat: 35, lon: 129 }, { name: 'Z2', lat: 35.1, lon: 129 }] }]);
    delete raw.setItem;
    for (let i = 0; i < 40 && !document.querySelector('.ui-dlg-back'); i++) await new Promise(r => setTimeout(r, 25));
    const msg = (document.querySelector('.ui-dlg-back') || {}).innerText || '';
    const b = document.querySelector('.ui-dlg-back .ui-dlg-ok'); if (b) b.click();
    return { ls: (appStore.get('tpFolders', [])[0] || {}).name, msg };
  });
  t.ok(r5.ls === '꽉참' && /사본에는 남겼습니다/.test(r5.msg), '못 적으면 알리고, 기기 안 사본에는 남겼다고 말한다');
  t.ok((await mirror(page)).tpFolders.includes('못적음'), '못 적은 것도 사본에는 남는다');
  await reload(page);
  const r5b = await page.evaluate(() => ({ name: (tpFolders()[0] || {}).name, n: (tpFolders()[0] || { pts: [] }).pts.length, restored: KEEP.restored.slice() }));
  t.ok(r5b.name === '못적음' && r5b.n === 2 && r5b.restored.includes('tpFolders'), '다음에 켤 때 사본(더 새것)으로 되살린다');

  // ── ⑥ Track & Point 안내 줄 · 백업 파일 · 보호 요청 ────────────────────
  const r6 = await page.evaluate(async () => {
    appStore.del('keepBackupAt');
    switchMode('TRACKPOINT');
    const k1 = document.querySelector('.tp-keep');
    const a = { has: !!k1, warn: !!(k1 && k1.classList.contains('warn')), text: k1 ? k1.innerText : '',
      btn: !!(k1 && k1.querySelector('[data-act="backupExport"]')) };
    await backupExport();
    const k2 = document.querySelector('.tp-keep');
    a.after = k2 ? k2.innerText : ''; a.afterWarn = !!(k2 && k2.classList.contains('warn'));
    tpSetTab('TRACK');
    a.trk = !!document.querySelector('.tp-keep');
    tpSetTab('POINT');
    return a;
  });
  t.ok(r6.has && r6.warn && /없음/.test(r6.text) && r6.btn, `자료가 있는데 백업 파일이 없으면 눈에 띄게 알린다 (${r6.text.slice(0, 50)})`);
  t.ok(/오늘/.test(r6.after) && !r6.afterWarn, '백업 파일을 저장하면 "오늘"로 바뀌고 경고를 내린다');
  t.ok(r6.trk, 'TRACK 탭 폴더 목록에도 같은 안내 줄');

  const r7 = await page.evaluate(async () => {
    let calls = 0;
    const st = navigator.storage;
    Object.defineProperty(st, 'persisted', { configurable: true, value: async () => false });
    Object.defineProperty(st, 'persist', { configurable: true, value: async () => { calls++; return true; } });
    localStorage.removeItem('consentV');
    const before = await appKeepPersist(), c0 = calls;
    localStorage.setItem('consentV', CONSENT_VER);
    const after = await appKeepPersist();
    await new Promise(r => setTimeout(r, 50));
    const line = (document.querySelector('.tp-keep') || {}).innerText || '';
    return { before, c0, after, calls, line };
  });
  t.ok(r7.before === false && r7.c0 === 0, '동의하기 전에는 보호를 청하지 않는다');
  t.ok(r7.after === true && r7.calls === 1, '지킬 자료가 있으면 "지워지지 않게 보호"를 청한다');
  t.ok(/지워지지 않게 보호/.test(r7.line), `보호가 되면 안내 줄에 보인다 (${r7.line.slice(0, 50)})`);

  const r8 = await page.evaluate(() => ({ b: BACKUP_SKIP.test('keepStamp') && BACKUP_SKIP.test('keepBackupAt'),
    s: SYNC_SKIP.test('keepStamp') && SYNC_SKIP.test('keepBackupAt'), db: appDbName('navaid-keep') }));
  t.ok(r8.b && r8.s, '사본 기록 · 백업 시각은 이 기기만의 것(백업 파일 · 동기화에서 뺀다)');

  // ── ⑦ 설정값 · 녹화 중이던 항적도 사본에 — localStorage 가 통째로 비면 되살리고 한 번 다시 연다 ──
  await page.evaluate(() => {
    localStorage.setItem('unitDist', 'km'); appStore.setFlag('uxTapSnd', true);
    const now = Date.now();
    localStorage.setItem('trkRecBackup', JSON.stringify({ v: 2, on: true, pts: [[35.1, 129.0, 300, now - 20000], [35.11, 129.01, 310, now - 10000]] }));
    document.dispatchEvent(new Event('visibilitychange'));   // 앱을 뒤로 보낸 순간처럼 — 곧바로 사본에 적는다
  });
  const m7 = await mirror(page);
  t.ok(m7.unitDist === 'km' && m7.uxTapSnd === '1', '설정값도 바꾸면 사본에 적는다');
  t.ok(!!m7.trkRecBackup, '녹화 중이던 항적도 사본에 적는다');
  await page.evaluate(() => {   // 업데이트 · 웹뷰가 이 앱의 localStorage 를 통째로 비웠다
    const raw = localStorage.__raw, P = localStorage.__prefix, ks = [];
    for (let i = 0; i < raw.length; i++) { const k = raw.key(i); if (k && k.startsWith(P)) ks.push(k); }
    ks.forEach(k => raw.removeItem(k));
    raw.setItem(P + 'gpsDenied', '1');
  });
  await page.reload();
  // 되살린 뒤 저절로 한 번 더 열린다 — 다시 연 쪽이 표시를 '1' 로 바꾼다
  let done = false;
  for (let i = 0; i < 100 && !done; i++) {
    try { done = await page.evaluate(() => sessionStorage.getItem('navaid-keepRestored') === '1' && typeof KEEP === 'object'); } catch (e) { /* 다시 여는 중 */ }
    if (!done) await page.waitForTimeout(100);
  }
  t.ok(done, '설정을 되살리면 한 번 다시 연다(켤 때 읽어 둔 설정이 맞게 들도록)');
  await ready(page);
  const r9 = await page.evaluate(async () => {
    for (let i = 0; i < 60 && !/되살렸습니다/.test(document.body.innerText); i++) await new Promise(r => setTimeout(r, 50));
    const toast = [...document.querySelectorAll('.ui-toast')].map(e => e.innerText).join(' ');
    return { unit: unitDist, tap: uxTapSnd, rec: !!_trkRec, pts: tpFolders().reduce((a, f) => a + f.pts.length, 0), toast };
  });
  t.ok(r9.unit === 'km' && r9.tap === true, `설정이 되살아나 화면에 든다 (거리 ${r9.unit} · 터치음 ${r9.tap})`);
  t.ok(r9.rec, '녹화 중이던 항적을 되살려 이어 간다');
  t.ok(r9.pts === 2, `포인트도 함께 되살린다 (${r9.pts})`);
  t.ok(/설정 \d+개/.test(r9.toast) && /녹화 중이던 항적/.test(r9.toast), `무엇을 되살렸는지 알린다 (${r9.toast.slice(0, 70)})`);
  await reload(page);
  const r10 = await page.evaluate(() => ({ n: KEEP.restored.length, unit: unitDist }));
  t.ok(r10.n === 0 && r10.unit === 'km', '다시 열어도 되풀이해 되살리거나 다시 열지 않는다');
  await page.evaluate(() => { try { if (_trkRec) _trkStop({ quiet: true }); } catch (e) {} localStorage.removeItem('trkRecBackup'); localStorage.setItem('unitDist', 'NM'); appStore.setFlag('uxTapSnd', false); });
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.slice(0, 2).join(' | ')}`);
}
