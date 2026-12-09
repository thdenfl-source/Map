// 한 파일로 묶기(scripts/bundle.mjs → js/app.bundle.js)
//
// 묶음이 지금 파일들과 같은지, 그리고 따로 읽을 때(파일마다 <script>)와 뜻이 같은지 —
//   · 앞 파일에서 뒤 파일 것은 아직 없다(typeof → 'undefined', '초기화 전' 오류 없음)
//   · 파일 안에서는 함수가 맨 위로 끌어올려진다 · async 함수도 전역에 걸린다
//   · 한 파일이 맨 위에서 터져도 다음 파일은 돈다
//   · 나중에 바꿔 끼운 함수(시험의 가짜)를 같은 파일 안에서도 본다
//   · 오류 위치는 원본 '파일:줄' 로 되찾는다
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, swHas, APP_SPLIT } from '../lib/env.mjs';

export const name = '한 파일로 묶기 — 묶음 · 따로 읽을 때와 같은 뜻';

export async function run(page, t) {
  const B = await import(path.join(ROOT, 'scripts', 'bundle.mjs'));
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const files = B.bundleFiles(html);
  const { text } = B.build();
  t.ok(fs.readFileSync(path.join(ROOT, B.BUNDLE), 'utf8') === text, `js/app.bundle.js 가 지금 파일 ${files.length}개로 만든 것과 같다(다르면 node scripts/bundle.mjs)`);
  t.ok(files.length > 80 && files.every(f => fs.existsSync(path.join(ROOT, f))) && files.indexOf('js/00-app.js') === files.findIndex(f => !f.startsWith('js/data/')),
    '묶는 차례 — AIP 데이터(js/data) 다음 js/00-app.js 가 앱 코드 맨 앞');
  const tags = [...html.matchAll(/<script\b[^>]*\ssrc="(js\/[^"]+)"[^>]*><\/script>/g)].map(m => m[1]);
  const live = html.replace(/<!-- app:split[\s\S]*?app:split -->/, '');
  t.ok(/<script defer src="js\/app\.bundle\.js"><\/script>/.test(live) && ![...live.matchAll(/src="(js\/[^"]+)"/g)].some(m => m[1] !== 'js/app.bundle.js') && tags.length === files.length + 1,
    'index.html 은 묶음 하나만 읽는다(목록은 app:split 주석 속에)');
  t.ok(swHas('js/app.bundle.js') && swHas('js/13-vfr.js') && !fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').includes("'./js/13-vfr.js'"), '오프라인 캐시에는 묶음 하나');
  const split = B.splitHtml(html);
  t.ok(!/src="js\/app\.bundle\.js"/.test(split) && [...split.matchAll(/<script defer src="(js\/[^"]+)"><\/script>/g)].length === files.length, '묶지 않은 꼴로 되돌리기(--split)');

  // ── 뜻이 같은지 — 작은 사본으로 ─────────────────────────────────────
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'));
  try {
    fs.mkdirSync(path.join(dir, 'js'));
    const W = (f, s) => fs.writeFileSync(path.join(dir, 'js', f), s);
    W('a.js', `let early = [typeof bFn, typeof bAsync, typeof cLet, typeof dConst];\nfunction aCallsB() { return typeof bFn === 'function' ? bFn() : 'none'; }\nconst aAt = aCallsB();\n`);
    W('b.js', `var hoisted = typeof bLater;\nfunction bFn() { return 'b:' + cLet; }\nasync function bAsync() { return 1; }\nfunction bUses() { return bFn(); }\nlet cLet = 5;\nfunction bLater() {}\n`);
    W('c.js', `const dConst = 1;\nthrow new Error('c 가 터짐');\n`);
    W('d.js', `var dRan = true;\nvar dSeesC = typeof dConst;\n`);
    // 주석 빼기 — 글 · 템플릿 · 정규식 속 '//' · '/*' 는 그대로, 줄 번호 · 칸 번호도 그대로
    W('e.js', ['// 머리 주석', "var eA = 1 /* 사이 */ + 2; // 끝 주석", "var eS = '// 글 속', eT = `/* 템플릿 ${eA} */`;",
      '/* 여러', '   줄 */ var eB = 3;', 'function eFn() { return eB; }   /* 줄 끝 */', 'var eRe = /\\/\\/ 정규식/.source;',
      '/*! 남길 주석 */', 'var eRet = (function () { return /* 사이 */ 4; })();', 'var eAsi = (function () { return // 끝\n 5; })();'].join('\n') + '\n');
    fs.writeFileSync(path.join(dir, 'index.html'), `<!-- app:split\n${['a', 'b', 'c', 'd', 'e'].map(f => `  <script defer src="js/${f}.js"></script>`).join('\n')}\napp:split -->\n  <script defer src="js/app.bundle.js"></script>\n`);
    const { text: mini } = B.build(dir);
    const reported = [];
    const ctx = vm.createContext({ reportError: e => reported.push(e.message), setTimeout, console });
    vm.runInContext(mini, ctx, { filename: 'app.bundle.js' });
    const r = vm.runInContext(`({ early, aAt, hoisted, b: bFn(), async: typeof bAsync, dRan, dSeesC, name: bFn.name,
      stub: (bFn = () => 'stub', bUses()), map: APP_BUNDLE_MAP.map(x => x[1]).join(','),
      e: [eA, eS, eT, eB, eFn(), eRe, eRet, eAsi] })`, ctx);
    t.eq(r.early.join(','), 'undefined,undefined,undefined,undefined', '앞 파일에서 뒤 파일 것은 아직 없다(초기화 전 오류 없이 undefined)');
    t.ok(r.aAt === 'none' && r.hoisted === 'function' && r.b === 'b:5' && r.async === 'function' && r.name === 'bFn',
      `파일 안에서는 함수가 끌어올려지고 · async 함수도 전역에 · 이름 그대로 (${JSON.stringify(r)})`);
    t.ok(reported.length === 1 && /c 가 터짐/.test(reported[0]) && r.dRan && r.dSeesC === 'number', '한 파일이 터져도 그 파일만 — 다음 파일은 돈다(오류는 알린다)');
    t.eq(r.stub, 'stub', '바꿔 끼운 함수를 같은 파일 안에서도 본다(전역 이름을 거친다)');
    t.eq(r.map, 'js/a.js,js/b.js,js/c.js,js/d.js,js/e.js', '묶음 줄 지도');
    t.eq(JSON.stringify(r.e), JSON.stringify([3, '// 글 속', '/* 템플릿 3 */', 3, 3, '\\/\\/ 정규식', 4, undefined]),
      '주석을 빼도 뜻은 그대로 — 글 · 템플릿 · 정규식 속은 남고, return 뒤 줄바꿈(ASI)도 그대로');
    const eSrc = mini.slice(mini.indexOf('// ── js/e.js'));
    t.ok(!/머리 주석|끝 주석|사이|여러|줄 끝/.test(eSrc) && /남길 주석/.test(eSrc), '주석은 빠지고 /*! 주석은 남는다');
    const eLine = mini.split('\n').findIndex(l => l.startsWith('function eFn$$b')) + 1;
    const eAt = vm.runInContext(`(${(await page.evaluate(() => appSrcAt.toString()))})('at eFn (https://x/js/app.bundle.js:${eLine}:1)')`, ctx);
    // 줄 안의 빈칸은 줄이므로(⑥) 칸 번호는 달라지고 줄 번호는 그대로다 — e.js 5째 줄(var eB)은 묶음에서도 그 파일 5째 줄
    const mLines = mini.split('\n'), e0 = mLines.findIndex(l => l.startsWith('// ── js/e.js')) + 2;
    const col = mLines[e0 + 4];
    t.ok(eAt === 'at eFn (js/e.js:6:1)' && /^\s*var eB=3;$/.test(col), `줄 번호 그대로 (${eAt} · '${col}')`);
    // 빈칸 줄이기가 뜻을 바꾸지 않는 자리 — 낱말 사이 · 더하기 둘 · 숫자 뒤 점 · 정규식 · in/instanceof · 템플릿 속 빈칸
    const sq = B.squeeze('var q1 = 1 + +2, q2 = 3 - -1, q3 = 1 .toFixed(1), q4 = a => a / 2 / 1, q5 = "x" in { x: 1 },\n' +
      '  q6 = `a  ${ 1 + 1 }  b`, q7 = /a b/.test("a b"), q8 = typeof q1, q9 = [] instanceof Array, q10 = q1 ? .5 : 0;\n');
    const q = vm.runInContext(sq + '[q1, q2, q3, q4(8), q5, q6, q7, q8, q9, q10]', vm.createContext({}));
    t.ok(JSON.stringify(q) === JSON.stringify([3, 4, '1.0', 4, true, 'a  2  b', true, 'number', true, 0.5]) && sq.split('\n').length === 3 && sq.length < 175,
      `빈칸을 줄여도 뜻은 그대로 (${sq.replace(/\n/g, '⏎')})`);
    const line = mini.split('\n').findIndex(l => l.startsWith('function bFn$$b')) + 1;
    const at = vm.runInContext(`(${(await page.evaluate(() => appSrcAt.toString()))})('at bFn (https://x/js/app.bundle.js:${line}:3)')`, ctx);
    t.eq(at, 'at bFn (js/b.js:2:3)', `오류 위치를 원본 파일:줄로 (${at})`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }

  // ── 띄운 앱 ─────────────────────────────────────────────────────────
  const p = await page.evaluate(() => ({ map: typeof APP_BUNDLE_MAP !== 'undefined' ? APP_BUNDLE_MAP.length : 0,
    srcs: [...document.querySelectorAll('script[src]')].map(s => s.getAttribute('src')).filter(s => s.startsWith('js/')),
    at: appSrcAt('x (http://h/js/app.bundle.js:' + (typeof APP_BUNDLE_MAP !== 'undefined' ? APP_BUNDLE_MAP.find(r => r[1] === 'js/13-vfr.js')[0] + 9 : 1) + ':2)') }));
  if (APP_SPLIT) t.ok(p.map === 0 && p.srcs.length === files.length, `묶지 않고 띄움(APP_SPLIT=1) — 파일 ${p.srcs.length}개`);
  else t.ok(p.map === files.length && p.srcs.length === 1 && p.at === 'x (js/13-vfr.js:10:2)', `묶음으로 띄움 — 스크립트 하나 · 오류 위치 되찾기 (${p.at})`);
  t.eq(page.errors.length, 0, `페이지 오류 없음 ${page.errors.join(' / ')}`);
}
