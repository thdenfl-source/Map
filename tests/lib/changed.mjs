// 고친 곳과 이어진 묶음만 고르기 — `node tests/run.mjs --changed`
//
// 고치는 동안 몇 번이고 돌리는 시험을 짧게 하려고 쓴다. 머지 전에는 CI 가 두 저장소에서 전체를 돌린다
// (그것이 문지기다). 그래서 여기서는 '놓치지 않는 쪽'으로 넉넉히 고른다 — 애매하면 전체를 돌린다.
//
// 기준(origin/main 과 갈라진 곳)부터 지금까지 바뀐 파일(커밋 · 고치는 중 · 새 파일)을 보고:
//   · tests/cases/X.mjs           → 그 묶음
//   · js/*.js                     → 바뀐 줄에 나오는 이름 · 그 줄을 품은 함수 이름 · 그 파일이 내놓은 이름을 쓰는 묶음
//   · css/*.css · index.html      → 바뀐 줄의 class · id 를 쓰는 묶음 + 화면 묶음(DESIGN)
//   · sw.js                       → 'sw.js' · CACHE 를 보는 묶음
//   · 러너 · 시험 도구 · 묶기 · vendor · 기타 → 전체
// 늘 함께: ALWAYS(기본 동작 · 정리 · 점검 · 보안 정책 · 묶음).
// 고른 묶음이 전체의 절반을 넘으면 전체를 돌린다(나눠 돌리기와 별 차이가 없다).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ALWAYS = ['smoke', 'tidy', 'audit', 'csp', 'bundle'];
const DESIGN = ['design', 'design2', 'layout', 'theme', 'polish'];
const WORD = /[A-Za-z_$][\w$]{3,}/g;            // 네 글자 이상 이름(짧은 이름은 어디에나 있다)
const COMMON = new Set(['function', 'const', 'return', 'document', 'window', 'true', 'false', 'null', 'undefined',
  'this', 'else', 'catch', 'try', 'typeof', 'await', 'async', 'length', 'push', 'forEach', 'filter', 'test',
  'style', 'textContent', 'innerHTML', 'querySelector', 'querySelectorAll', 'getElementById', 'classList',
  'Math', 'Date', 'JSON', 'String', 'Number', 'Array', 'Object', 'Promise', 'setTimeout', 'clearTimeout',
  'localStorage', 'appStore', 'appEmit', 'appOn', '_swallow', 'uiToast', 'icon', 'join', 'slice', 'includes',
  'replace', 'trim', 'toFixed', 'round', 'floor', 'parse', 'stringify', 'get', 'set', 'then', 'color', 'font',
  'size', 'width', 'height', 'display', 'none', 'block', 'flex', 'border', 'background', 'padding', 'margin',
  'important', 'solid', 'rgba', 'transparent', 'bold', 'auto', 'left', 'right', 'bottom', 'center']);

function git(root, ...a) {
  try { return execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (e) { return null; }
}

// 바뀐 파일과 파일마다 바뀐 줄(+ 줄의 글 · 줄 번호)
function changes(root) {
  const base = (git(root, 'merge-base', 'origin/main', 'HEAD') || '').trim();
  if (!base) return null;
  const diff = git(root, 'diff', '-U0', '--no-color', base, '--');
  if (diff == null) return null;
  const files = new Map();
  let cur = null;
  for (const line of diff.split('\n')) {
    let m;
    if ((m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line))) { cur = { lines: [], at: [] }; files.set(m[2], cur); continue; }
    if (!cur) continue;
    if ((m = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line))) { cur.at.push(+m[1]); continue; }
    if (/^[+-](?![+-]{2} )/.test(line)) cur.lines.push(line.slice(1));
  }
  for (const f of (git(root, 'ls-files', '--others', '--exclude-standard') || '').split('\n').filter(Boolean))
    if (!files.has(f)) files.set(f, { lines: [], at: [], whole: true });
  return files;
}

// 고친 줄을 품은 함수 이름 — 바뀐 곳 위로 가장 가까운 선언
function enclosing(src, lineNo) {
  const ls = src.split('\n');
  for (let i = Math.min(lineNo, ls.length) - 1; i >= 0; i--) {
    const m = /^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/.exec(ls[i]);
    if (m) return m[1] || m[2];
  }
  return null;
}

// suites: [{ name, file }] — file 은 tests/cases 안의 파일 이름(없으면 고를 수 없다 → 늘 넣는다)
// 반환: { names: Set(고른 묶음 이름) | null(전체), why: [이유 줄] }
export function pickChanged(root, suites) {
  const files = changes(root);
  if (!files) return { names: null, why: ['기준(origin/main)을 찾지 못해 전체를 돌립니다'] };
  const why = [];
  const text = new Map(suites.map(s => [s.name, s.file ? fs.readFileSync(path.join(root, 'tests/cases', s.file), 'utf8') : '']));
  const pick = new Set(suites.filter(s => !s.file || ALWAYS.includes(path.basename(s.file, '.mjs'))).map(s => s.name));
  const byFile = f => suites.find(s => s.file === f);
  const uses = (words, label) => {
    const ws = [...words].filter(w => w && !COMMON.has(w));
    if (!ws.length) return;
    const re = new RegExp('(?<![\\w$])(' + ws.map(w => w.replace(/[$]/g, '\\$')).join('|') + ')(?![\\w$])');
    let n = 0;
    for (const [name, src] of text) if (re.test(src) && !pick.has(name)) { pick.add(name); n++; }
    why.push(`${label}: ${ws.slice(0, 6).join(' · ')}${ws.length > 6 ? ` 외 ${ws.length - 6}` : ''} → 묶음 ${n}개 더`);
  };
  for (const [f, c] of files) {
    if (f === 'js/app.bundle.js' || f === 'tests/fingerprint.json' || f === 'tests/timings.json' || /\.md$/.test(f) ||
        f.startsWith('.github/') || f.startsWith('native/') || /^scripts\/.*\.(py|sh)$/.test(f) || f.startsWith('docs/')) continue;
    if (f.startsWith('tests/cases/')) {
      const s = byFile(path.basename(f));
      if (s) { pick.add(s.name); why.push(`${f} → ${s.name}`); continue; }
    }
    if (/^js\/[^/]+\.js$/.test(f)) {
      if (c.whole) return { names: null, why: [`새 앱 파일 ${f} — 전체를 돌립니다`] };
      const src = fs.existsSync(path.join(root, f)) ? fs.readFileSync(path.join(root, f), 'utf8') : '';
      const ws = new Set();
      c.lines.forEach(l => (l.replace(/\/\/.*$/, '').match(WORD) || []).forEach(w => ws.add(w)));
      c.at.forEach(n => { const e = enclosing(src, n); if (e) ws.add(e); });
      uses(ws, f);
      // 같은 파일 이웃 — 맨 위 상수 하나를 고쳐도 그것을 쓰는 함수가 여럿이다. 그 파일이 맨 앞에 내놓은
      // 이름(함수 · 상수)을 쓰는 묶음은 모두 넣는다(놓치지 않는 쪽으로)
      const top = new Set();
      for (const m of src.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) top.add(m[1] || m[2]);
      uses(top, `${f} 이웃`);
      continue;
    }
    if (/^css\/[^/]+\.css$/.test(f) || f === 'index.html') {
      DESIGN.forEach(d => { const s = suites.find(x => x.file === d + '.mjs'); if (s) pick.add(s.name); });
      const ws = new Set();
      c.lines.forEach(l => (l.match(/[.#][A-Za-z_][\w-]{2,}/g) || []).forEach(w => ws.add(w.slice(1))));
      if (f === 'index.html') c.lines.forEach(l => (l.match(/\b(?:id|data-act)="([\w-]{3,})"/g) || []).forEach(w => ws.add(w.replace(/^.*="|"$/g, ''))));
      uses(ws, f);
      continue;
    }
    if (f === 'sw.js') { uses(new Set(['sw.js', 'CACHE', 'skycompass-app', 'navaid-app']), f); continue; }
    return { names: null, why: [`${f} 가 바뀌어 전체를 돌립니다(러너 · 도구 · 자료 · vendor 는 어디에 닿을지 모른다)`] };
  }
  if (pick.size * 2 > suites.length) return { names: null, why: [...why, `고른 묶음이 절반을 넘어(${pick.size}/${suites.length}) 전체를 돌립니다`] };
  return { names: pick, why };
}

// 묶음 이름 → 파일 이름(tests/cases 에서 export const name 을 읽는다)
export function suiteFiles(root) {
  const dir = path.join(root, 'tests/cases'), out = new Map();
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.mjs'))) {
    const m = /export const name\s*=\s*(['"`])(.+?)\1/.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (m) out.set(m[2], f);
  }
  return out;
}
