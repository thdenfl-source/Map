#!/usr/bin/env node
// VFR Flight Simulator — 회귀 테스트 러너
//   실행:  node tests/run.mjs            (전체)
//          node tests/run.mjs 홀딩 NAV   (이름으로 일부만)
// 필요:   npm i -D playwright   (라이브러리는 vendor/ 사본을 그대로 쓴다)
import { chromium } from 'playwright';
import { openApp, buildEnv } from './lib/env.mjs';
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

const SUITES = [smoke, actions, coords, chartcal, hold, dialog, chartview, chartgeo, chartrelay, procdata, tascalc, brg, fpwpt, maprot, map3d, dmearc, dme, fporder, wptcrs, directto, crssync, locsta, susp, layout, gslope, geosearch, navaid, oat, hsihdg, hdghybrid, topbox, cdiscale, atis, trkrec, exitguard, geoaddr, routecolor, longpress, assist, layers, logbook, trackpoint, design, flight, apptune, navx, polish, legwind, improve, mapui, iconui, navauto, ux, design2, ptsym, notam, vfr, extra, share, qr, terrain, splash, route, sync, theme, rx, credit, tiles, consent, tfcfast, check, flight2, teamshare, mapkind, csp, view3d, cduhome, vflight, fixnav, fixdata, fixsec, fix2nav, fix2ux, fix2sw, fullscreen];
// 나눠 돌리기 — `--shard=1/3` 이면 묶음을 셋으로 나눈 첫째만(CI 가 여러 대에서 동시에 돌린다).
// 묶음마다 걸리는 시간이 달라 차례대로 돌려 나눈다(0,3,6… / 1,4,7… / …)
const shardArg = process.argv.find(a => a.startsWith('--shard='));
const [shardI, shardN] = shardArg ? shardArg.slice(8).split('/').map(Number) : [1, 1];
const filter = process.argv.slice(2).filter(a => !a.startsWith('--'));

function makeT() {
  const rows = [];
  const T = {
    ok(cond, msg) { rows.push({ pass: !!cond, msg }); },
    eq(a, b, msg) { rows.push({ pass: a === b, msg: msg + (a === b ? '' : `  (실제 ${JSON.stringify(a)} ≠ 기대 ${JSON.stringify(b)})`) }); },
  };
  return [T, rows];
}

const EXE = process.env.CHROMIUM_PATH;   // 시스템 크로미움을 쓸 때
const browser = await chromium.launch({
  ...(EXE ? { executablePath: EXE } : {}),
  args: ['--no-sandbox'],
});

let total = 0, failed = 0;
try {
  buildEnv();   // Leaflet 등 사전 점검(문제가 있으면 여기서 명확히 실패)
  for (const [k, s] of SUITES.entries()) {
    if (k % shardN !== shardI - 1) continue;
    if (filter.length && !filter.some(f => s.name.includes(f))) continue;
    const page = await openApp(browser, {});
    const [T, rows] = makeT();
    let err = null;
    try { await s.run(page, T); } catch (e) { err = e; }
    await page.close();

    const bad = rows.filter(r => !r.pass).length + (err ? 1 : 0);
    total += rows.length + (err ? 1 : 0); failed += bad;
    console.log(`\n${bad ? '✗' : '✓'} ${s.name}  (${rows.length - rows.filter(r => !r.pass).length}/${rows.length})`);
    rows.forEach(r => { if (!r.pass) console.log(`    ✗ ${r.msg}`); });
    if (process.env.VERBOSE) rows.forEach(r => { if (r.pass) console.log(`    ✓ ${r.msg}`); });
    if (err) console.log(`    ✗ 예외: ${err.message}`);
  }
} finally {
  await browser.close();
}

console.log(`\n${failed ? '실패' : '통과'}: ${total - failed}/${total}`);
process.exit(failed ? 1 : 0);
