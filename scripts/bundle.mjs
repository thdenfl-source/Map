#!/usr/bin/env node
// 앱 스크립트 묶기 — index.html 의 'app:split' 목록(실행 차례)을 js/app.bundle.js 하나로
//
// 왜: 90여 개 파일을 따로 받고(서비스 워커를 90여 번 거쳐) 읽는 것보다 하나가 시작이 빠르다(중급 폰 흉내에서 약 0.3초).
// 어떻게: 따로 읽을 때(클래식 스크립트 여러 개)와 뜻이 같게 묶는다 — 그냥 이어 붙이면 달라진다.
//   ① 파일마다 try { … } 블록으로 감싼다
//      · 한 파일이 맨 위에서 터져도 그 파일만 멈추고 다음 파일은 돈다(따로 읽을 때처럼). 오류는 reportError 로 알린다.
//   ② 맨 위의 let · const 는 var 로 — 파일 사이에서 함께 쓰고, '초기화 전' 오류(TDZ)가 나지 않게.
//      앞 파일이 `typeof 뒤파일것` 으로 "아직 없으면 건너뛰기" 하던 곳이 따로 읽을 때처럼 'undefined' 를 본다.
//   ③ 맨 위의 함수는 이름 끝에 $$b 를 붙여 블록 안에 두고, 블록 첫머리에서 제 이름으로 전역에 건다(__g).
//      · 그 파일이 시작될 때 생긴다 — 앞 파일에서는 아직 없다(따로 읽을 때처럼. 그냥 이어 붙이면 맨 처음부터 있다).
//      · 같은 파일 안에서도 전역 이름을 거친다 — 나중에 바꿔 끼운 것(시험의 가짜 함수)을 모두가 본다.
//   ④ 줄 번호는 그대로 둔다 — 맨 위 APP_BUNDLE_MAP 으로 '묶음 줄 → 파일:줄' 을 되찾는다(01-state appSrcAt).
//   ⑤ 주석은 뺀다(받는 크기 · 읽는 시간) — 줄바꿈은 남겨 줄 번호가 그대로다. 줄 끝 주석은 앞 빈칸까지 지우고,
//      코드 사이에 낀 주석은 같은 길이의 빈칸으로(그 줄 칸 번호도 그대로). '/*!' · '@license' 주석은 남긴다.
//      글 · 정규식 · 템플릿 속 '//' 는 주석이 아니다 — acorn 이 가린다.
//   ⑥ 줄 안의 빈칸을 줄인다(들여쓰기 · 낱말 사이) — 줄바꿈은 그대로라 줄 번호(④)가 맞다. 받는 크기 약 5%(gzip) ·
//      읽는 글자 약 12% 줄어든다. 낱말이 붙거나(a b · in x) 뜻이 바뀌는 자리(a + +b · 1 .x · / 둘레)에는 빈칸 하나를 남긴다.
//      글 · 정규식 · 템플릿 속 빈칸은 acorn 낱말 하나 안이라 손대지 않는다. (지역 이름 줄이기는 하지 않는다 — 시험이
//      함수 글을 보고, 오류 기록이 읽기 쉬워야 한다.)
//
//   node scripts/bundle.mjs           js/app.bundle.js 를 새로 쓴다(바뀐 것이 없으면 그대로)
//   node scripts/bundle.mjs --check   지금 파일로 만든 것과 같은지(다르면 1로 끝난다 — CI)
//   node scripts/bundle.mjs --split <html>   index.html 을 묶지 않은 꼴(파일마다 <script>)로 바꿔 쓴다(시험 · 고칠 때)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as acorn from 'acorn';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BUNDLE = 'js/app.bundle.js';
const SPLIT_RE = /<!-- app:split\n([\s\S]*?)\napp:split -->\n?/;
const TAG = `<script defer src="${BUNDLE}"></script>`;

// index.html 의 묶음 목록
export function bundleFiles(html) {
  const m = html.match(SPLIT_RE);
  if (!m) throw new Error('index.html 에 <!-- app:split … app:split --> 목록이 없습니다');
  return [...m[1].matchAll(/<script defer src="(js\/[^"]+)"><\/script>/g)].map(x => x[1]);
}
// 묶지 않은 꼴 — 목록을 풀어 놓고 묶음 태그를 뺀다(시험 · 고칠 때)
export function splitHtml(html) {
  const m = html.match(SPLIT_RE);
  if (!m) return html;
  return html.replace(SPLIT_RE, m[1] + '\n').replace(new RegExp(`[ \\t]*${TAG.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\\n?`), '');
}

// 주석 하나를 지우는 고침 — 줄바꿈 · 뒤따르는 코드의 칸 번호를 지킨다
function commentEdit(src, c) {
  const text = src.slice(c.start, c.end);
  if (text.startsWith('/*!') || /@license|@preserve/.test(text)) return null;
  const eol = src.indexOf('\n', c.end), rest = src.slice(c.end, eol < 0 ? src.length : eol);
  const bol = src.lastIndexOf('\n', c.start - 1) + 1, before = src.slice(bol, c.start);
  const nl = (text.match(/\n/g) || []).length;
  if (!rest.trim()) {                                   // 줄 끝까지 주석 — 앞 빈칸과 함께 지운다(줄바꿈은 남긴다)
    const ws = before.length - before.replace(/[ \t]+$/, '').length;
    return { at: c.start - ws, del: c.end - c.start + ws, ins: '\n'.repeat(nl) };
  }
  const last = nl ? text.length - text.lastIndexOf('\n') - 1 : text.length;   // 뒤에 코드 — 칸 번호를 빈칸으로 지킨다
  return { at: c.start, del: c.end - c.start, ins: '\n'.repeat(nl) + ' '.repeat(last) };
}
// ⑥ 줄 안의 빈칸 줄이기 — 낱말(acorn) 사이 빈칸만 본다
const WORD = /[A-Za-z0-9_$#\\\u0080-\uffff]/;
function needSpace(a, b) {
  return (WORD.test(a) && WORD.test(b)) || ('+-'.includes(a) && '+-'.includes(b)) || a === '/' || b === '/' ||
    (a === '.' && /\d/.test(b)) || (/\d/.test(a) && b === '.') || (a === '?' && b === '.') || (a === '<' && b === '!') || (a === '-' && b === '>');
}
export function squeeze(src) {
  const out = [];
  let last = '', prev = 0;
  for (const t of acorn.tokenizer(src, { ecmaVersion: 'latest', sourceType: 'script' })) {
    const gap = src.slice(prev, t.start), text = src.slice(t.start, t.end);
    if (gap && /\S/.test(gap)) { out.push(gap); last = gap[gap.length - 1]; }   // 남긴 주석(/*! · @license) — 그대로
    else if (gap) {
      const nl = (gap.match(/\n/g) || []).length;
      if (nl) { out.push('\n'.repeat(nl)); last = '\n'; }
      else if (last && last !== '\n' && needSpace(last, text[0])) out.push(' ');
    }
    out.push(text);
    if (text) last = text[text.length - 1];
    prev = t.end;
  }
  out.push(src.slice(prev).replace(/[^\n]/g, ''));
  return out.join('');
}
function transform(src, file) {
  const comments = [];
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'script', allowHashBang: false, onComment: comments });
  if (ast.body.some(n => n.type === 'ExpressionStatement' && n.directive === 'use strict'))
    throw new Error(`${file}: 'use strict' 파일은 묶을 수 없습니다(블록 속 함수의 뜻이 달라진다)`);
  const edits = [], fns = [];
  for (const n of ast.body) {
    if (n.type === 'ClassDeclaration') throw new Error(`${file}: 맨 위 class 는 묶을 수 없습니다 — const X = class … 로`);
    if (n.type === 'VariableDeclaration' && n.kind !== 'var') edits.push({ at: n.start, del: n.kind.length, ins: 'var' });
    if (n.type === 'FunctionDeclaration') { fns.push(n.id.name); edits.push({ at: n.id.end, del: 0, ins: '$$b' }); }
  }
  comments.forEach(c => { const e = commentEdit(src, c); if (e) edits.push(e); });
  // 뒤에서부터 이어 붙인다(앞 자리가 밀리지 않게)
  const parts = [];
  let end = src.length;
  edits.sort((a, b) => b.at - a.at || b.del - a.del).forEach(e => { parts.push(src.slice(e.at + e.del, end), e.ins); end = e.at; });
  parts.push(src.slice(0, end));
  return { out: squeeze(parts.reverse().join('')), fns };
}

export function build(root = ROOT) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const files = bundleFiles(html);
  const head = [
    '// 자동으로 만든 파일 — 고치지 마세요. 원본은 index.html 의 app:split 목록에 있는 js/ 파일들(scripts/bundle.mjs).',
    'var APP_BUNDLE_MAP = __MAP__;',
    'function __g(o) { for (var k in o) { try { Object.defineProperty(o[k], "name", { value: k }); } catch (e) { /* 그대로 */ } globalThis[k] = o[k]; } }',
    'function __bundleErr(e) { if (typeof reportError === "function") reportError(e); else setTimeout(function () { throw e; }); }',
  ];
  const body = [], map = [];
  let line = head.length + 1;
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');
    const { out, fns } = transform(src, f);
    const reg = fns.length ? `__g({ ${fns.map(n => `${n}: ${n}$$b`).join(', ')} });` : '';
    body.push(`// ── ${f}`, `try { ${reg}`);
    line += 2;
    map.push([line, f]);
    body.push(out, `} catch (e) { __bundleErr(e); }`);
    line += out.split('\n').length + 1;
  }
  head[1] = `var APP_BUNDLE_MAP = ${JSON.stringify(map)};`;
  return { text: head.join('\n') + '\n' + body.join('\n') + '\n', files };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const arg = process.argv.slice(2);
  if (arg[0] === '--split') {
    const p = path.resolve(arg[1] || path.join(ROOT, 'index.html'));
    fs.writeFileSync(p, splitHtml(fs.readFileSync(p, 'utf8')));
    console.log(`${path.relative(ROOT, p) || p} — 묶지 않은 꼴로 바꿨습니다`);
    process.exit(0);
  }
  const { text, files } = build();
  const out = path.join(ROOT, BUNDLE);
  const old = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (arg[0] === '--check') {
    if (old === text) { console.log(`묶음이 맞습니다 — ${files.length}개 파일`); process.exit(0); }
    console.error(`${BUNDLE} 이 지금 파일과 다릅니다 — 'node scripts/bundle.mjs' 로 다시 묶어 함께 올리세요`);
    process.exit(1);
  }
  if (old !== text) fs.writeFileSync(out, text);
  console.log(`묶음 ${files.length}개 파일 · ${Math.round(text.length / 1024)} KB${old === text ? '(그대로)' : ' — 새로 썼습니다'}`);
}
