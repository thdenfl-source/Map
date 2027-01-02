#!/usr/bin/env node
// ══════════════════════════════════════════════════════════════════
//  vendor 라이브러리 판 점검 — 새 판 · 알려진 보안 문제(npm 보안 공지)
// ══════════════════════════════════════════════════════════════════
//   node scripts/vendor-check.mjs          (인터넷 — registry.npmjs.org)
//   node scripts/vendor-check.mjs --offline (판 목록 · 라이선스 파일만)
// 판 목록(VENDOR)은 vendor/README.md 의 표와 같아야 한다 — 라이브러리를 바꾸면 두 곳을 함께 고친다.
// 한 달에 한 번쯤 돌려 본다. 판을 올리는 법은 vendor/README.md '갱신 방법'.
// 끝 코드: 0 문제 없음 · 1 판 목록이 README 와 어긋남 · 2 보안 공지가 걸림(새 판만 있는 것은 0)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VENDOR = [
  { pkg: 'leaflet', ver: '1.9.4', files: ['leaflet.js', 'leaflet.css'], lic: 'leaflet-1.9.4.txt' },
  { pkg: 'leaflet-velocity', ver: '2.1.0', files: ['leaflet-velocity.min.js', 'leaflet-velocity.min.css'], lic: 'leaflet-velocity-2.1.0.txt' },
  { pkg: 'maplibre-gl', ver: '4.7.1', files: ['maplibre-gl.js', 'maplibre-gl.css'], lic: 'maplibre-gl-4.7.1.txt' },
  { pkg: 'jszip', ver: '3.10.1', files: ['jszip.min.js'], lic: 'jszip-3.10.1.txt' },
  { pkg: 'pdfjs-dist', ver: '3.11.174', files: ['pdf.min.js', 'pdf.worker.min.js'], lic: 'pdfjs-dist-3.11.174.txt' },
  { pkg: 'jsqr', ver: '1.4.0', files: ['jsQR.js'], lic: 'jsqr-1.4.0.txt' },
  { pkg: 'qrcode-generator', ver: '1.4.4', files: ['qrcode.js'], lic: null },   // 라이선스(MIT)는 파일 머리에 있다
];
// 알고도 그대로 두는 공지 — 왜 괜찮은지 적어 둔다(새 공지가 오면 여기 없으니 다시 본다)
export const ACCEPTED = {
  'pdfjs-dist': 'PDF 안 글꼴로 스크립트 실행(CVE-2024-4367) — getDocument 에 isEvalSupported:false 를 주고, CSP 에 unsafe-eval 이 없어 막힌다',
  'maplibre-gl': 'DOM.sanitize 우회(출처 표기 HTML) — 출처 표기는 앱 코드에 적힌 고정 글뿐이고 남의 스타일 · 자료원을 읽지 않는다. 5.x 로 올리는 것은 3D 화면을 다시 시험해야 해 따로 한다',
};

function readmeVersions() {
  const t = fs.readFileSync(path.join(ROOT, 'vendor/README.md'), 'utf8');
  return [...t.matchAll(/^\|\s*([^|]+?)\s*\|\s*([\d.]+)\s*\|/gm)].map(m => ({ files: m[1], ver: m[2] }));
}

export function offlineCheck() {
  const bad = [], rows = readmeVersions();
  for (const v of VENDOR) {
    for (const f of v.files) if (!fs.existsSync(path.join(ROOT, 'vendor', f))) bad.push(`${v.pkg}: vendor/${f} 가 없습니다`);
    if (v.lic && !fs.existsSync(path.join(ROOT, 'vendor/licenses', v.lic))) bad.push(`${v.pkg}: vendor/licenses/${v.lic} 가 없습니다`);
    const r = rows.find(r => r.files.includes(v.files[0]));
    if (!r) bad.push(`${v.pkg}: vendor/README.md 표에 ${v.files[0]} 줄이 없습니다`);
    else if (r.ver !== v.ver) bad.push(`${v.pkg}: vendor/README.md 는 ${r.ver}, 이 목록은 ${v.ver}`);
  }
  return bad;
}

async function main() {
  const bad = offlineCheck();
  bad.forEach(b => console.log('✗ ' + b));
  if (process.argv.includes('--offline')) { console.log(bad.length ? `판 목록 ${bad.length}곳 어긋남` : '판 목록 · 라이선스 — 이상 없음'); process.exit(bad.length ? 1 : 0); }
  const get = async u => { const r = await fetch(u, { headers: { accept: 'application/json' } }); if (!r.ok) throw new Error(`${u} HTTP ${r.status}`); return r.json(); };
  let adv = {};
  try {
    const r = await fetch('https://registry.npmjs.org/-/npm/v1/security/advisories/bulk', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(VENDOR.map(v => [v.pkg, [v.ver]]))),
    });
    adv = r.ok ? await r.json() : {};
  } catch (e) { console.log('! 보안 공지를 받지 못했습니다: ' + e.message); }
  let risky = 0;
  for (const v of VENDOR) {
    let latest = '?';
    try { latest = (await get(`https://registry.npmjs.org/${v.pkg}/latest`)).version; } catch (e) { latest = '? (' + e.message + ')'; }
    const a = adv[v.pkg] || [];
    const mark = a.length ? (ACCEPTED[v.pkg] ? '△' : '✗') : latest === v.ver ? '✓' : '↑';
    console.log(`${mark} ${v.pkg.padEnd(17)} 지금 ${v.ver.padEnd(9)} 새 판 ${latest}`);
    for (const x of a) console.log(`    보안 공지[${x.severity}] ${x.title} (${x.vulnerable_versions})${ACCEPTED[v.pkg] ? '\n    → 그대로 두는 까닭: ' + ACCEPTED[v.pkg] : ''}`);
    if (a.length && !ACCEPTED[v.pkg]) risky++;
  }
  console.log('\n✓ 최신 · ↑ 새 판 있음 · △ 공지 있으나 막아 둠(까닭 위) · ✗ 새 공지 — 살펴볼 것');
  process.exit(bad.length ? 1 : risky ? 2 : 0);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
