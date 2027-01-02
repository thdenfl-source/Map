#!/usr/bin/env node
// 서비스 워커 캐시 버전 검사(sw.js)
//   ① 앱 파일(index.html · js · css · manifest · 약관)이 바뀐 PR 인데 CACHE 번호가 그대로면 실패한다.
//      번호를 안 올리면 서비스워커가 옛 파일을 계속 내주어 "고쳤는데 반영이 안 된다"가 된다.
//   ② 바뀌지 않는 파일(STATIC — 외부 라이브러리 사본 · 아이콘)의 지문 STATIC_VER 가 지금 내용과 맞는지 본다.
//      맞지 않으면 사용자가 옛 라이브러리를 계속 쓴다. --write-static 이면 맞게 고쳐 쓴다(scripts/verify.mjs 가 한다).
//
//   node tests/check-swver.mjs origin/main                ① + ②
//   node tests/check-swver.mjs origin/main --write-static ② 가 틀리면 고쳐 쓰고 ① 을 본다
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const write = args.includes('--write-static');
const base = args.find(a => !a.startsWith('--'));
const SW = path.join(ROOT, 'sw.js');

// ② STATIC 지문 — 목록 차례대로 '경로 · 내용'을 이어 SHA-1 앞 10자리
export function staticVer(sw, root = ROOT) {
  const m = sw.match(/const STATIC\s*=\s*\[([\s\S]*?)\];/);
  if (!m) return null;
  const list = [...m[1].matchAll(/'\.\/([^']+)'/g)].map(x => x[1]);
  const h = crypto.createHash('sha1');
  for (const f of list) { h.update(f + '\0'); h.update(fs.readFileSync(path.join(root, f))); h.update('\0'); }
  return h.digest('hex').slice(0, 10);
}
let sw = fs.readFileSync(SW, 'utf8');
const want = staticVer(sw);
if (want) {
  const have = (sw.match(/const STATIC_VER\s*=\s*'([^']*)'/) || [])[1];
  if (have !== want) {
    if (!write) {
      console.error(`✗ 바뀌지 않는 파일(라이브러리 · 아이콘) 지문이 다릅니다: sw.js STATIC_VER '${have}' → 지금 '${want}'.\n` +
                    `  'node tests/check-swver.mjs --write-static'(또는 node scripts/verify.mjs)로 고쳐 쓰세요.`);
      process.exit(1);
    }
    sw = sw.replace(/const STATIC_VER\s*=\s*'[^']*'/, `const STATIC_VER = '${want}'`);
    fs.writeFileSync(SW, sw);
    console.log(`바뀌지 않는 파일 지문을 고쳐 썼습니다: ${have} → ${want}`);
  }
}

if (!base) { console.log('기준 커밋이 없어 앱 판 번호는 건너뜁니다.'); process.exit(0); }

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', cwd: ROOT }).trim();
let changed = '';
try { changed = git('diff', '--name-only', base, 'HEAD'); }
catch (e) { console.log('diff 실패 — 건너뜁니다:', e.message); process.exit(0); }
// 고치는 중(커밋 전) 파일도 본다 — 로컬에서 PR 전에 돌릴 때
try { changed += '\n' + git('diff', '--name-only', 'HEAD'); } catch (e) { /* 그대로 */ }

const APP = f => f === 'index.html' || f === 'manifest.json' || f === 'privacy.html' || f === 'terms.html' ||
  f.startsWith('js/') || f.startsWith('css/');
const files = changed.split('\n').filter(Boolean);
if (!files.some(APP)) { console.log('앱 파일 변경 없음 — 확인 불필요.'); process.exit(0); }

const ver = s => (s.match(/const CACHE\s*=\s*'([^']+)'/) || [])[1];
const now = ver(sw);
let before = null;
try { before = ver(git('show', `${base}:sw.js`)); } catch (e) { /* 새 파일 */ }

if (before && now === before) {
  console.error(`✗ 앱 파일이 바뀌었는데 sw.js 캐시 버전이 그대로입니다 (${now}).\n` +
                `  sw.js 의 CACHE 값을 올려 주세요 — 안 올리면 사용자에게 갱신이 가지 않습니다.`);
  process.exit(1);
}
// ③ 판마다 바뀐 점 — 번호를 올렸으면 js/35-manage.js 의 APP_CHANGES 맨 위가 그 번호여야 한다(앱 설정 → 🆕 바뀐 점)
const num = v => +(String(v || '').match(/(\d+)$/) || [])[1];
try {
  const mg = fs.readFileSync(path.join(ROOT, 'js', '35-manage.js'), 'utf8');
  const top = +((mg.match(/const APP_CHANGES\s*=\s*\[\s*\{\s*v:\s*(\d+)/) || [])[1]);
  if (top !== num(now)) {
    console.error(`✗ 바뀐 점이 없습니다 — js/35-manage.js APP_CHANGES 맨 위(v${top || '?'})가 캐시 판(v${num(now)})과 다릅니다.\n` +
                  `  맨 위에 { v: ${num(now)}, d: '날짜', t: ['무엇이 달라졌나'] } 를 더해 주세요.`);
    process.exit(1);
  }
} catch (e) { if (e.code !== 'ENOENT') throw e; }
console.log(`✓ 캐시 버전 ${before || '(신규)'} → ${now}${want ? ` · 바뀌지 않는 파일 ${want}` : ''}`);
