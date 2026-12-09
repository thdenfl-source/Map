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
import * as smoke from './cases/smoke.mjs';
import * as coords from './cases/coords.mjs';
import * as chartcal from './cases/chartcal.mjs';
import * as hold from './cases/hold.mjs';
import * as actions from './cases/actions.mjs';
import * as dialog from './cases/dialog.mjs';
import * as chartview from './cases/chartview.mjs';
import * as chartgeo from './cases/chartgeo.mjs';
import * as chartrelay from './cases/chartrelay.mjs';
import * as procdata from './cases/procdata.mjs';
import * as tascalc from './cases/tascalc.mjs';
import * as brg from './cases/brg.mjs';
import * as fpwpt from './cases/fpwpt.mjs';
import * as maprot from './cases/maprot.mjs';
import * as map3d from './cases/map3d.mjs';
import * as dmearc from './cases/dmearc.mjs';
import * as dme from './cases/dme.mjs';
import * as fporder from './cases/fporder.mjs';
import * as wptcrs from './cases/wptcrs.mjs';
import * as directto from './cases/directto.mjs';
import * as crssync from './cases/crssync.mjs';
import * as locsta from './cases/locsta.mjs';
import * as susp from './cases/susp.mjs';
import * as fixnav from './cases/fixnav.mjs';
import * as fixdata from './cases/fixdata.mjs';
import * as fixsec from './cases/fixsec.mjs';
import * as fix2nav from './cases/fix2nav.mjs';
import * as fix2ux from './cases/fix2ux.mjs';
import * as fix2sw from './cases/fix2sw.mjs';
import * as layout from './cases/layout.mjs';
import * as gslope from './cases/gslope.mjs';
import * as geosearch from './cases/geosearch.mjs';
import * as navaid from './cases/navaid.mjs';
import * as oat from './cases/oat.mjs';
import * as hsihdg from './cases/hsihdg.mjs';
import * as hdghybrid from './cases/hdghybrid.mjs';
import * as topbox from './cases/topbox.mjs';
import * as cdiscale from './cases/cdiscale.mjs';
import * as atis from './cases/atis.mjs';
import * as trkrec from './cases/trkrec.mjs';
import * as exitguard from './cases/exitguard.mjs';
import * as geoaddr from './cases/geoaddr.mjs';
import * as routecolor from './cases/routecolor.mjs';
import * as longpress from './cases/longpress.mjs';
import * as assist from './cases/assist.mjs';
import * as layers from './cases/layers.mjs';
import * as logbook from './cases/logbook.mjs';
import * as trackpoint from './cases/trackpoint.mjs';
import * as design from './cases/design.mjs';
import * as navx from './cases/navx.mjs';
import * as polish from './cases/polish.mjs';
import * as legwind from './cases/legwind.mjs';
import * as improve from './cases/improve.mjs';
import * as mapui from './cases/mapui.mjs';
import * as iconui from './cases/iconui.mjs';
import * as navauto from './cases/navauto.mjs';
import * as ux from './cases/ux.mjs';
import * as design2 from './cases/design2.mjs';
import * as ptsym from './cases/ptsym.mjs';
import * as notam from './cases/notam.mjs';
import * as vfr from './cases/vfr.mjs';
import * as mission from './cases/mission.mjs';
import * as sea from './cases/sea.mjs';
import * as maritime from './cases/maritime.mjs';
import * as coordgrid from './cases/coordgrid.mjs';
import * as coordsys from './cases/coordsys.mjs';
import * as feedback from './cases/feedback.mjs';
import * as keep from './cases/keep.mjs';
import * as moon from './cases/moon.mjs';
import * as drift from './cases/drift.mjs';
import * as aipobst from './cases/aipobst.mjs';
import * as vfrbrief from './cases/vfrbrief.mjs';
import * as opsdata from './cases/opsdata.mjs';
import * as bundle from './cases/bundle.mjs';
import * as flight from './cases/flight.mjs';

import * as apptune from './cases/apptune.mjs';
import * as extra from './cases/extra.mjs';
import * as share from './cases/share.mjs';
import * as qr from './cases/qr.mjs';
import * as terrain from './cases/terrain.mjs';
import * as splash from './cases/splash.mjs';
import * as route from './cases/route.mjs';
import * as sync from './cases/sync.mjs';
import * as theme from './cases/theme.mjs';
import * as rx from './cases/rx.mjs';
import * as credit from './cases/credit.mjs';
import * as tiles from './cases/tiles.mjs';
import * as consent from './cases/consent.mjs';
import * as tfcfast from './cases/tfcfast.mjs';
import * as check from './cases/check.mjs';
import * as flight2 from './cases/flight2.mjs';
import * as teamshare from './cases/teamshare.mjs';
import * as fullscreen from './cases/fullscreen.mjs';
import * as mapkind from './cases/mapkind.mjs';
import * as csp from './cases/csp.mjs';
import * as view3d from './cases/view3d.mjs';
import * as cduhome from './cases/cduhome.mjs';
import * as vflight from './cases/vflight.mjs';
import * as tidy from './cases/tidy.mjs';
import * as escape from './cases/escape.mjs';
import * as audit from './cases/audit.mjs';
// 설치형 앱(native/) 검사는 배포판에만 — 개발판(Map)에는 native/ 가 없다. 이 러너는 두 저장소가 같다.
const native = fs.existsSync(new URL('../native/', import.meta.url)) ? await import('./cases/native.mjs') : null;

const SUITES = [smoke, actions, coords, chartcal, hold, dialog, chartview, chartgeo, chartrelay, procdata, tascalc, brg, fpwpt, maprot, map3d, dmearc, dme, fporder, wptcrs, directto, crssync, locsta, susp, layout, gslope, geosearch, navaid, oat, hsihdg, hdghybrid, topbox, cdiscale, atis, trkrec, exitguard, geoaddr, routecolor, longpress, assist, layers, logbook, trackpoint, keep, design, flight, apptune, navx, polish, legwind, improve, mapui, iconui, navauto, ux, design2, ptsym, notam, vfr, vfrbrief, mission, sea, maritime, coordgrid, coordsys, moon, drift, aipobst, extra, share, qr, terrain, splash, route, sync, theme, rx, credit, tiles, consent, tfcfast, check, flight2, teamshare, feedback, native, mapkind, csp, view3d, cduhome, vflight, fixnav, fixdata, fixsec, fix2nav, fix2ux, fix2sw, fullscreen, tidy, escape, opsdata, bundle, audit].filter(Boolean);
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
    console.log(CHANGED ? `고친 곳과 이어진 묶음 ${CHANGED.size}/${SUITES.length}개만 돌립니다(머지 전 전체는 CI 가 두 저장소에서)` : '전체를 돌립니다');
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
// 두 저장소 지문(scripts/fingerprint.mjs → tests/fingerprint.json) — 손으로 돌리면 새로 써 둔다.
// CI 는 맞는지만 본다(.github/workflows/test.yml). 다른 저장소와 견주기: node scripts/fingerprint.mjs --compare ../Map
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
  args: ['--no-sandbox'],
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
