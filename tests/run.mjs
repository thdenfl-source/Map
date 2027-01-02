#!/usr/bin/env node
// VFR Flight Simulator — 회귀 테스트 러너
//   실행:  node tests/run.mjs            (전체)
//          node tests/run.mjs 홀딩 NAV   (이름으로 일부만)
//          node tests/run.mjs --jobs=3   (한 기계에서 셋으로 나눠 동시에 — 다 끝나면 모아 보인다)
//          node tests/run.mjs --shard=1/3 (셋으로 나눈 첫째만 — CI 가 여러 대에서)
//          node tests/run.mjs --jobs=3 --timings (묶음마다 걸린 시간을 tests/timings.json 에 — 나누기를 고르게)
//          node tests/run.mjs --changed --jobs=3  (origin/main 뒤로 고친 곳과 이어진 묶음만 — 고치는 동안. tests/lib/changed.mjs)
//   실패한 묶음은 새 창에서 한 번 더 돌린다. 두 번째에 통과하면 '↻ 흔들림'으로 알리고 통과로 센다
//   (고친 것이 망가뜨렸다면 두 번 다 실패한다). 다시 돌리지 않으려면 NO_RETRY=1.
// 필요:   npm i -D playwright   (라이브러리는 vendor/ 사본을 그대로 쓴다)
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { openApp, buildEnv } from './lib/env.mjs';
import { pickChanged, suiteFiles } from './lib/changed.mjs';
// 시험 묶음 — tests/cases/*.mjs 를 모두 읽는다(손으로 적는 목록이 없다 — 파일을 넣으면 저절로 돈다).
// smoke 를 맨 앞에, 나머지는 파일 이름 차례. 나누기(--shard)는 차례가 아니라 걸린 시간(timings.json)으로 한다.
// 설치형 앱(native/) 검사는 native/ 폴더가 있을 때만(옛 배포판에만 있었다 — 이 저장소에는 없다).
const CASE_DIR = new URL('./cases/', import.meta.url);
const HAS_NATIVE = fs.existsSync(new URL('../native/', import.meta.url));
const SUITES = [];
for (const f of fs.readdirSync(CASE_DIR).filter(f => f.endsWith('.mjs'))
  .sort((a, b) => (a !== 'smoke.mjs') - (b !== 'smoke.mjs') || (a < b ? -1 : a > b ? 1 : 0))) {
  if (f === 'native.mjs' && !HAS_NATIVE) continue;
  const m = await import(new URL(f, CASE_DIR).href);
  if (m.name && typeof m.run === 'function') SUITES.push(m);
}
// 나눠 돌리기 — `--shard=1/3` 이면 묶음을 셋으로 나눈 첫째만(CI 가 여러 대에서 동시에 돌린다).
// 묶음마다 걸리는 시간(tests/timings.json)을 보고 고르게 나눈다 — 오래 걸리는 것부터 가장 덜 찬 몫에.
// 종전에는 차례대로 돌려 나눠(0,3,6… / 1,4,7…) 한 몫이 다른 몫보다 한참 늦게 끝나곤 했다. 모르는 묶음은 중간값으로 친다.
const shardArg = process.argv.find(a => a.startsWith('--shard='));
const [shardI, shardN] = shardArg ? shardArg.slice(8).split('/').map(Number) : [1, 1];
const filter = process.argv.slice(2).filter(a => !a.startsWith('--'));
const wantTimes = process.argv.includes('--timings');
const TIMINGS_FILE = fileURLToPath(new URL('./timings.json', import.meta.url));
let TIMES = {};
try { TIMES = JSON.parse(fs.readFileSync(TIMINGS_FILE, 'utf8')) || {}; } catch (e) { /* 없으면 모두 중간값 */ }
const wantChanged = process.argv.includes('--changed');
let CHANGED = null;
if (wantChanged) {
  const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
  const files = suiteFiles(ROOT_DIR);
  const r = pickChanged(ROOT_DIR, SUITES.map(s => ({ name: s.name, file: files.get(s.name) || null })));
  CHANGED = r.names;
  if (!shardArg) {
    r.why.forEach(w => console.log('  · ' + w));
    console.log(CHANGED ? `고친 곳과 이어진 묶음 ${CHANGED.size}/${SUITES.length}개만 돌립니다(머지 전 전체는 CI 가)` : '전체를 돌립니다');
  }
}
const CHOSEN = SUITES.filter(s => (!filter.length || filter.some(f => s.name.includes(f))) && (!CHANGED || CHANGED.has(s.name)));
function shardPlan(list, n) {
  const known = list.map(s => TIMES[s.name]).filter(Number.isFinite).sort((a, b) => a - b);
  const mid = known.length ? known[known.length >> 1] : 1;
  const load = Array(n).fill(0), plan = new Map();
  list.map((s, i) => ({ s, i, t: Number.isFinite(TIMES[s.name]) ? TIMES[s.name] : mid }))
    .sort((a, b) => b.t - a.t || a.i - b.i)
    .forEach(({ s, t }) => { let k = 0; for (let j = 1; j < n; j++) if (load[j] < load[k]) k = j; load[k] += t; plan.set(s, k); });
  return plan;
}
const PLAN = shardPlan(CHOSEN, shardN);
// 앱 코드 지문(scripts/fingerprint.mjs → tests/fingerprint.json) — 손으로 돌리면 새로 써 둔다.
// CI 는 맞는지만 본다(.github/workflows/test.yml).
// 묶음(scripts/bundle.mjs → js/app.bundle.js)도 손으로 돌리면 먼저 다시 묶는다 — 시험은 묶음을 띄운다(APP_SPLIT=1 이면 파일마다).
if (!shardArg && !process.env.CI) {
  for (const s of ['bundle.mjs', 'fingerprint.mjs'])
    spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/' + s, import.meta.url)), ...(s === 'fingerprint.mjs' ? ['--write'] : [])], { stdio: 'inherit' });
}

function makeT() {
  const rows = [];
  const T = {
    ok(cond, msg) { rows.push({ pass: !!cond, msg }); },
    eq(a, b, msg) { rows.push({ pass: a === b, msg: msg + (a === b ? '' : `  (실제 ${JSON.stringify(a)} ≠ 기대 ${JSON.stringify(b)})`) }); },
  };
  return [T, rows];
}

// 한 기계에서 나눠 동시에 — `--jobs=N` 이면 이 러너를 --shard=1/N … N/N 으로 N 개 띄우고, 끝나면 차례대로 보이고 모아 센다.
// 묶음마다 브라우저 문맥이 따로라 서로 섞이지 않는다(CI 의 세 대 나누기와 같은 나누기다).
const jobsArg = process.argv.find(a => a.startsWith('--jobs='));
const jobs = jobsArg ? Math.max(1, parseInt(jobsArg.slice(7), 10) || 1) : 1;
if (jobs > 1 && !shardArg) {
  const self = fileURLToPath(import.meta.url);
  const t0 = Date.now();
  const res = await Promise.all(Array.from({ length: jobs }, (_, k) => new Promise(done => {
    const ch = spawn(process.execPath, [self, `--shard=${k + 1}/${jobs}`, ...(wantTimes ? ['--timings'] : []), ...(wantChanged ? ['--changed'] : []), ...filter], { env: process.env });
    let out = '';
    ch.stdout.on('data', d => { out += d; });
    ch.stderr.on('data', d => { out += d; });
    ch.on('close', code => done({ out, code }));
  })));
  let pass = 0, all = 0;
  for (const { out, code } of res) {
    const m = out.match(/\n(?:통과|실패): (\d+)\/(\d+)\s*$/);
    process.stdout.write(m ? out.slice(0, m.index) : out);
    if (m) { pass += +m[1]; all += +m[2]; }
    if (!m || (code !== 0 && +m[1] === +m[2])) { all++; console.log(`\n✗ 나눠 돌린 러너 하나가 비정상으로 끝났다(종료 코드 ${code})`); }
  }
  const bad = all - pass;
  const flaky = res.reduce((a, r) => a + (r.out.match(/↻ 흔들림/g) || []).length, 0);
  if (flaky) console.log(`\n↻ 흔들린 묶음 ${flaky}개 — 처음엔 실패했지만 다시 돌려 통과(위 '↻' 줄). 자주 보이면 그 시험을 손본다`);
  if (wantTimes) {   // 나눠 돌린 몫마다 적은 것을 모은다
    for (let k = 1; k <= jobs; k++) {
      const part = `${TIMINGS_FILE}.${k}`;
      try { Object.assign(TIMES, JSON.parse(fs.readFileSync(part, 'utf8'))); fs.rmSync(part); } catch (e) { /* 그 몫은 못 적었다 */ }
    }
    _writeTimes();
  }
  console.log(`\n${bad ? '실패' : '통과'}: ${pass}/${all}  (${jobs}개 동시 · ${Math.round((Date.now() - t0) / 1000)}초)`);
  process.exit(bad ? 1 : 0);
}

const EXE = process.env.CHROMIUM_PATH;   // 시스템 크로미움을 쓸 때
const browser = await chromium.launch({
  ...(EXE ? { executablePath: EXE } : {}),
  // 시험은 앱을 file:// 로 연다 — 3D 지도(maplibre 6)는 ES 모듈(import())이라 크로미움이 file:// 에서 막는다.
  // 실제 앱은 https 로 열려 이 플래그가 필요 없다(시험 브라우저에만).
  args: ['--no-sandbox', '--allow-file-access-from-files'],
});

let total = 0, failed = 0;
const took = {};
try {
  buildEnv();   // Leaflet 등 사전 점검(문제가 있으면 여기서 명확히 실패)
  for (const s of CHOSEN) {
    if (PLAN.get(s) !== shardI - 1) continue;
    const t0 = Date.now();
    const once = async () => {
      const page = await openApp(browser, {});
      const [T, rows] = makeT();
      let err = null;
      try { await s.run(page, T); } catch (e) { err = e; }
      await page.close().catch(() => null);
      return { rows, err, bad: rows.filter(r => !r.pass).length + (err ? 1 : 0) };
    };
    let r = await once(), first = null;
    // 실패하면 새 창에서 한 번 더 — 동시 실행 · 느린 CI 기기의 때맞춤 때문에 흔들린 것과 진짜 고장을 가른다
    if (r.bad && !process.env.NO_RETRY) { first = r; r = await once(); }
    const { rows, err, bad } = r;
    took[s.name] = +((Date.now() - t0) / 1000).toFixed(1);

    total += rows.length + (err ? 1 : 0); failed += bad;
    console.log(`\n${bad ? '✗' : '✓'} ${s.name}  (${rows.length - rows.filter(r => !r.pass).length}/${rows.length})`);
    rows.forEach(r => { if (!r.pass) console.log(`    ✗ ${r.msg}`); });
    if (process.env.VERBOSE) rows.forEach(r => { if (r.pass) console.log(`    ✓ ${r.msg}`); });
    if (err) console.log(`    ✗ 예외: ${err.message}`);
    if (first && !bad) {
      const msgs = first.rows.filter(x => !x.pass).map(x => x.msg).concat(first.err ? ['예외: ' + first.err.message] : []);
      console.log(`    ↻ 흔들림 — 처음엔 실패, 다시 돌려 통과: ${msgs.slice(0, 2).join(' | ').slice(0, 200)}`);
      if (process.env.GITHUB_ACTIONS) console.log(`::warning title=흔들린 시험::${s.name} — ${msgs[0] ? msgs[0].slice(0, 150) : ''}`);
    }
  }
} finally {
  await browser.close();
}
if (wantTimes) {
  if (shardArg) fs.writeFileSync(`${TIMINGS_FILE}.${shardI}`, JSON.stringify(took));   // --jobs 의 몫 — 부모가 모은다
  else { Object.assign(TIMES, took); _writeTimes(); }
}
function _writeTimes() {
  const o = {}; Object.keys(TIMES).sort().forEach(k => { o[k] = TIMES[k]; });
  fs.writeFileSync(TIMINGS_FILE, JSON.stringify(o, null, 1) + '\n');
}

console.log(`\n${failed ? '실패' : '통과'}: ${total - failed}/${total}`);
process.exit(failed ? 1 : 0);
