// 구조 점검 — 소스를 읽어 보는 정적 검사(파일 사이 규칙 · 죽은 코드 · 죽은 꾸미기)
//   docs/js-structure.md 의 규칙이 다시 흐트러지지 않게 막는다. 화면을 띄우지 않으므로 빠르다.
//   1. 같은 이름의 함수를 두 파일에서 만들지 않는다(뒤 것이 조용히 이긴다)
//   2. 남의(또는 제) 함수를 덮어쓰지 않는다 — 끼어들 일은 갈고리(appOn · appEmit · appCollect)로
//   3. 갈고리는 듣는 쪽 · 알리는 쪽이 짝을 이루고, 이름은 '무엇:어찌' 꼴
//   4. 어디서도 부르지 않는 함수가 없다(시험에서만 쓰는 것은 따로 센다)
//   5. css/ 의 클래스 · id 는 앱 어딘가(js · index.html)에서 쓴다
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mjs';

export const name = '구조 점검';

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
// 주석을 걷는다(주석 속 예시가 걸리지 않게). 글자 속 '//'(주소)는 남긴다.
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
const esc = s => s.replace(/[$]/g, '\\$');

export async function run(page, t) {
  const files = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'app.bundle.js');
  const code = Object.fromEntries(files.map(f => [f, strip(read('js/' + f))]));
  const all = Object.values(code).join('\n');
  const html = read('index.html');

  // ── 1 · 2. 함수 만들기 · 덮어쓰기 ──────────────────────────────────
  const decl = {};
  for (const [f, s] of Object.entries(code))
    for (const m of s.matchAll(/^(?:async\s+)?function\s*\*?\s*([\w$]+)\s*\(/gm)) (decl[m[1]] ||= []).push(f);
  const dup = Object.entries(decl).filter(([, fs2]) => fs2.length > 1).map(([n, fs2]) => `${n}(${fs2.join(' · ')})`);
  t.ok(Object.keys(decl).length > 1000 && dup.length === 0,
    `맨 위 함수 ${Object.keys(decl).length}개 — 같은 이름을 두 파일에서 만들지 않는다${dup.length ? ' — ' + dup.join(', ') : ''}`);

  const over = [];
  for (const n of Object.keys(decl)) {
    // 이름 = …  (앞이 . 이나 글자 · data-act 의 - 가 아니고, 뒤가 == · => 가 아니다) — const · let · var 는 제 안의 새 이름이라 뺀다
    const re = new RegExp(`(^|[^.\\w$-]|window\\.)${esc(n)}\\s*=(?![=>])`, 'gm');
    for (const [f, s] of Object.entries(code))
      for (const m of s.matchAll(re)) {
        if (/(?:const|let|var)\s+$/.test(s.slice(Math.max(0, m.index - 8), m.index + m[1].length))) continue;
        over.push(`${f}: ${n}`);
      }
  }
  t.ok(over.length === 0, `함수를 덮어쓰지 않는다(끼어들 일은 갈고리로)${over.length ? ' — ' + over.join(', ') : ''}`);

  // ── 3. 갈고리 짝 · 이름 ────────────────────────────────────────────
  const on = new Set([...all.matchAll(/appOn\(\s*['"]([^'"]+)['"]/g)].map(m => m[1]));
  const emit = new Set([...all.matchAll(/app(?:Emit|Collect)\(\s*['"]([^'"]+)['"]/g)].map(m => m[1]));
  const deaf = [...emit].filter(x => !on.has(x)), mute = [...on].filter(x => !emit.has(x));
  t.ok(on.size >= 20 && !deaf.length && !mute.length,
    `갈고리 ${on.size}개 — 알리는데 듣는 곳이 없거나, 듣는데 알리는 곳이 없는 것이 없다${deaf.length ? ' · 안 듣는 것 ' + deaf : ''}${mute.length ? ' · 안 알리는 것 ' + mute : ''}`);
  const badName = [...new Set([...on, ...emit])].filter(x => !/^[a-z0-9]+(?::[a-z0-9]+)+$/i.test(x));
  const dynHook = (all.match(/app(?:On|Emit|Collect)\(\s*[^'"\s]/g) || []).length - 3;   // 01-events 의 정의 셋은 뺀다
  t.ok(!badName.length && dynHook === 0, `갈고리 이름은 '무엇:어찌' 꼴 · 글자로 바로 쓴다${badName.length ? ' — ' + badName : ''}${dynHook ? ` · 이름을 셈해 만든 것 ${dynHook}곳` : ''}`);

  // ── 4. 부르지 않는 함수 ────────────────────────────────────────────
  const tests = fs.readdirSync(path.join(ROOT, 'tests/cases')).map(f => read('tests/cases/' + f)).join('\n');
  const hay = all + '\n' + html;
  const unused = [], testOnly = [];
  for (const n of Object.keys(decl)) {
    const re = new RegExp(`(?<![\\w$])${esc(n)}(?![\\w$])`, 'g');
    if ((hay.match(re) || []).length > 1) continue;
    (re.test(tests) ? testOnly : unused).push(n);
  }
  // 시험에서만 쓰는 것 — 앱 안 동작을 재거나 상태를 되돌리는 도우미(appOff · hzReset …). 너무 늘면 살핀다.
  t.ok(unused.length === 0 && testOnly.length <= 10,
    `어디서도 부르지 않는 함수가 없다${unused.length ? ' — ' + unused.join(', ') : ''} (시험에서만 쓰는 도우미 ${testOnly.length}개: ${testOnly.join(', ')})`);

  // ── 5. 죽은 꾸미기 ────────────────────────────────────────────────
  // 클래스 이름을 이어 붙여 만드는 곳(`lm-k-${…}` · 'lv' + …)의 앞부분은 쓰인 것으로 본다. :not(…) 속은 고르는 데 쓰지 않으므로 뺀다.
  const dyn = [...new Set([...hay.matchAll(/([a-z][\w-]+)(?:\$\{|['"`]\s*\+)/g)].map(m => m[1]))];
  const deadCls = [], deadId = [];
  for (const f of fs.readdirSync(path.join(ROOT, 'css')).filter(x => x.endsWith('.css'))) {
    const sel = read('css/' + f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^{}]*\}/g, '{}').replace(/:not\([^)]*\)/g, '');
    for (const c of new Set([...sel.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map(m => m[1]))) {
      if (/^(leaflet|maplibregl)-/.test(c)) continue;   // 라이브러리가 붙이는 것
      if (new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(hay) || dyn.some(p => c.startsWith(p))) continue;
      deadCls.push(`${f} .${c}`);
    }
    for (const id of new Set([...sel.matchAll(/#([a-zA-Z_][\w-]*)/g)].map(m => m[1])))
      if (!new RegExp(`(?<![\\w-])${id}(?![\\w-])`).test(hay)) deadId.push(`${f} #${id}`);
  }
  t.ok(deadCls.length === 0 && deadId.length === 0,
    `css/ 의 클래스 · id 는 모두 앱에서 쓴다${deadCls.length ? ' — ' + deadCls.join(', ') : ''}${deadId.length ? ' — ' + deadId.join(', ') : ''}`);
}
