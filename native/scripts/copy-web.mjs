// 웹 앱 파일(저장소 맨 위)을 www/ 로 옮긴다 — Capacitor 가 이 폴더를 앱 안에 넣는다.
// 테스트 · 수집기 · 문서처럼 앱이 쓰지 않는 것은 넣지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..', '..');
const OUT = path.resolve(here, '..', 'www');
const DIRS = ['js', 'css', 'vendor', 'data', 'points'];
const FILES = fs.readdirSync(ROOT).filter(f => /\.(html|json|png|svg|js)$/.test(f) && !/^(package(-lock)?\.json)$/.test(f));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
let n = 0;
for (const f of FILES) { fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f)); n++; }
for (const d of DIRS) {
  const src = path.join(ROOT, d);
  if (!fs.existsSync(src)) continue;
  fs.cpSync(src, path.join(OUT, d), { recursive: true });
  n++;
}
if (!fs.existsSync(path.join(OUT, 'index.html'))) { console.error('index.html 이 없습니다'); process.exit(1); }
console.log(`www/ 에 ${n}개(파일 · 폴더)를 옮겼습니다: ${FILES.join(', ')} + ${DIRS.join(', ')}`);
