#!/usr/bin/env node
// 두 저장소(배포판 sky-compass · 개발판 Map)가 같은지 — 파일 지문 목록(tests/fingerprint.json)
//
// 앱 코드(index.html · js/ · css/ · vendor/ · tests/)는 두 저장소에서 글자 하나까지 같아야 한다.
// 다를 수 있는 것은 정해져 있다 — 이것만 빼거나 다듬고 지문을 낸다.
//   · js/00-app.js 의 APP_CACHE_PREFIX · DATA_RELAY_REPOS 두 줄(저장소마다 다르다) — 값을 지우고 지문을 낸다
//   · tests/cases/native.mjs(배포판에만 있다 — 안드로이드 앱 검사)
//   · tests/fingerprint.json 자신
// sw.js · manifest.json · 수집기(scripts/) · 워크플로는 저장소마다 달라 넣지 않는다.
//
//   node scripts/fingerprint.mjs            지금 파일이 tests/fingerprint.json 과 같은지(다르면 1로 끝난다)
//   node scripts/fingerprint.mjs --write    tests/fingerprint.json 을 새로 쓴다
//   node scripts/fingerprint.mjs --compare <다른 저장소 폴더 | fingerprint.json>
//                                            다른 저장소와 다른 파일을 늘어놓는다(옮긴 뒤 확인할 때)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = 'tests/fingerprint.json';
const SCOPE = ['index.html', 'privacy.html', 'terms.html', 'js', 'css', 'vendor', 'tests'];
const SKIP = new Set(['tests/cases/native.mjs', OUT, 'js/app.bundle.js']);
const SKIP_DIR = /(^|\/)(node_modules|__pycache__|\.git)(\/|$)/;

function walk(root, rel, out) {
  const p = path.join(root, rel);
  if (!fs.existsSync(p) || SKIP_DIR.test(rel)) return;
  const st = fs.statSync(p);
  if (st.isDirectory()) { fs.readdirSync(p).sort().forEach(n => walk(root, rel + '/' + n, out)); return; }
  if (!SKIP.has(rel)) out.push(rel);
}
// 저장소마다 다른 줄을 다듬는다
function normalize(rel, buf) {
  if (rel !== 'js/00-app.js') return buf;
  return Buffer.from(buf.toString('utf8').replace(/^const (APP_CACHE_PREFIX|DATA_RELAY_REPOS) = .*;$/gm, 'const $1 = …;'));
}
export function fingerprint(root) {
  const files = [];
  SCOPE.forEach(s => walk(root, s, files));
  const map = {};
  files.sort().forEach(rel => {
    const b = normalize(rel, fs.readFileSync(path.join(root, rel)));
    map[rel] = crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
  });
  const all = crypto.createHash('sha256').update(JSON.stringify(map)).digest('hex').slice(0, 16);
  return { all, n: files.length, files: map };
}
function load(p) {
  if (fs.statSync(p).isDirectory()) return fingerprint(p);
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}
export function diff(a, b) {
  const out = [];
  new Set([...Object.keys(a.files), ...Object.keys(b.files)]).forEach(k => {
    if (!(k in a.files)) out.push(['+', k]);          // 저쪽에만
    else if (!(k in b.files)) out.push(['-', k]);     // 이쪽에만
    else if (a.files[k] !== b.files[k]) out.push(['≠', k]);
  });
  return out.sort((x, y) => x[1].localeCompare(y[1]));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const arg = process.argv.slice(2);
  const now = fingerprint(ROOT);
  const outP = path.join(ROOT, OUT);
  if (arg[0] === '--write') {
    const doc = { note: '두 저장소(sky-compass · Map)의 앱 코드 지문 — scripts/fingerprint.mjs --write 로 만든다. 두 저장소에서 같아야 한다.', ...now };
    const txt = JSON.stringify(doc, null, 1) + '\n';
    const old = fs.existsSync(outP) ? fs.readFileSync(outP, 'utf8') : '';
    if (old !== txt) fs.writeFileSync(outP, txt);
    console.log(`지문 ${now.all} · ${now.n}개 파일${old === txt ? '(그대로)' : ' — 새로 썼습니다'}`);
  } else if (arg[0] === '--compare') {
    if (!arg[1]) { console.error('다른 저장소 폴더나 fingerprint.json 을 주세요'); process.exit(2); }
    const other = load(path.resolve(arg[1]));
    const d = diff(now, other);
    if (!d.length) { console.log(`두 저장소가 같습니다 — 지문 ${now.all} · ${now.n}개 파일`); process.exit(0); }
    console.log(`다른 파일 ${d.length}개 (+ 저쪽에만 · - 이쪽에만 · ≠ 내용이 다름)`);
    d.forEach(([k, f]) => console.log(`  ${k} ${f}`));
    process.exit(1);
  } else {
    if (!fs.existsSync(outP)) { console.error(`${OUT} 이 없습니다 — node scripts/fingerprint.mjs --write`); process.exit(1); }
    const saved = JSON.parse(fs.readFileSync(outP, 'utf8'));
    const d = diff(now, saved);
    if (!d.length && saved.all === now.all) { console.log(`지문이 맞습니다 — ${now.all} · ${now.n}개 파일`); process.exit(0); }
    console.error(`지문이 ${OUT} 와 다릅니다(${d.length}개 파일) — 고친 뒤 'node scripts/fingerprint.mjs --write' 로 새로 쓰고, 다른 저장소에도 같은 변경을 옮기세요`);
    d.slice(0, 30).forEach(([k, f]) => console.error(`  ${k} ${f}`));
    process.exit(1);
  }
}
