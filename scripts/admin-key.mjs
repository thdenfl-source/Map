#!/usr/bin/env node
// ══════════════════════════════════════════════════════════════════
//  관리자 열쇠 새로 만들기 — js/34-admin.js 의 ADM_KEYS 를 바꿀 때(docs/secrets.md 2)
// ══════════════════════════════════════════════════════════════════
//   node scripts/admin-key.mjs
// 새 P-256 열쇠쌍을 만들고, 개인 열쇠를 새 비밀번호로 잠가(PBKDF2-SHA-256 31만 번 → AES-256-GCM)
// ADM_KEYS 한 덩이를 화면에 찍는다. 그것을 js/34-admin.js 의 ADM_KEYS 자리에 붙인다.
//   · 비밀번호는 화면에 보이지 않게 두 번 묻는다. 파일 · 로그 · 명령 기록 어디에도 남기지 않는다.
//   · 앱은 한글 자판인 채로 친 비밀번호를 같은 글쇠의 영문으로 바꿔 맞춘다(fbQwerty) — 여기서는 영문 자판으로 친다.
//   · 찍힌 덩이에는 공개 열쇠와 잠근 개인 열쇠만 있다(비밀번호는 없다). 그래도 만든 뒤 화면 기록은 지운다.
import readline from 'node:readline';
import { webcrypto as C } from 'node:crypto';

const S = C.subtle, b64 = u => Buffer.from(u).toString('base64');

function ask(q) {
  return new Promise(res => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
    if (process.stdin.isTTY) rl._writeToOutput = s => { if (s.includes(q)) rl.output.write(s); };
    rl.question(q, a => { rl.close(); if (process.stdin.isTTY) process.stdout.write('\n'); res(a); });
  });
}

const pw = await ask('새 관리자 비밀번호(영문 자판 · 12자 이상): ');
const pw2 = process.stdin.isTTY ? await ask('한 번 더: ') : pw;
if (pw !== pw2) { console.error('두 번 친 비밀번호가 다릅니다.'); process.exit(1); }
if (!pw || pw.length < 12 || /[^\x21-\x7e]/.test(pw)) { console.error('12자 이상, 영문 · 숫자 · 기호만 쓰십시오(한글 자판 글자 · 빈칸 없이).'); process.exit(1); }

const P = { name: 'ECDH', namedCurve: 'P-256' };
const kp = await S.generateKey(P, true, ['deriveBits']);
const pub = new Uint8Array(await S.exportKey('raw', kp.publicKey));
const pkcs8 = new Uint8Array(await S.exportKey('pkcs8', kp.privateKey));
const salt = C.getRandomValues(new Uint8Array(16)), iv = C.getRandomValues(new Uint8Array(12)), n = 310000;
const base = await S.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
const k = await S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: n }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
const c = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify({ e: b64(pkcs8) }))));

// 만든 것을 바로 다시 풀어 본다(앱의 admUnlock 과 같은 길)
const back = JSON.parse(new TextDecoder().decode(await S.decrypt({ name: 'AES-GCM', iv }, k, c))).e;
await S.importKey('pkcs8', Buffer.from(back, 'base64'), P, false, ['deriveBits']);

console.log(`\n// js/34-admin.js — 이 덩이로 바꾼다(${new Date().toISOString().slice(0, 10)} 새로 만듦)
const ADM_KEYS = {
  pub: '${b64(pub)}',
  lock: { s: '${b64(salt)}', i: '${b64(iv)}', n: ${n}, c: '${b64(c)}' },
};`);
