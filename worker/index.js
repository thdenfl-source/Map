// ══════════════════════════════════════════════════════════════════
//  Cloudflare Worker — 앱 화면(정적 파일) + 앱 전용 중계(/relay/…)
// ══════════════════════════════════════════════════════════════════
// 화면 파일은 Cloudflare 가 바로 내준다(wrangler.jsonc 'assets'). 파일이 없는 주소만 이 스크립트로 온다.
//
// 중계: 위치 공유 그룹(29-team) · 기기 동기화(24-sync) · 오류 모으기(28-check)가 쓴다.
//   예전에는 공개 중계 ntfy.sh 를 썼는데, 2026-12 부터 ntfy.sh 가 다른 웹사이트에서 올리는 글(Origin 이 붙은 요청)을
//   모두 막아(403 blocked) 앱에서 아무것도 보낼 수 없게 됐다. 그래서 같은 꼴의 주소를 여기 직접 둔다.
//   · POST /relay/<주제>                      글 하나 올리기(몸통 = 글). ?filename= 이면 몸통은 파일, 글은 ?message=
//   · GET  /relay/<주제>/json?poll=1&since=   지난 글(줄마다 JSON). since = 초(unix) · all · 글 id
//   · GET  /relay/<주제>/ws?since=            실시간(WebSocket) — 지난 글을 먼저 보내고 새 글을 그때그때. 'ping' → 'pong'
//   · GET  /relay/<주제>/file/<id>.bin        올린 파일
//   · GET  /relay/v1/health                   {"healthy":true}
//   · GET  /relay/v1/rooms                    열린 방 목록(위치 공유 그룹 — 만든 사람이 '방 목록에 올리기'를 고른 것만)
//     POST /relay/v1/rooms {code,name,lock}    올리기 · 아직 쓰는 중이라고 알리기(12시간 안에 다시 알리지 않으면 목록에서 빠진다)
//     DELETE /relay/v1/rooms?code=             내리기
//   · GET  /relay/v1/keys                     관리자에게 맡긴 그룹 열쇠(관리자 공개 열쇠로 봉한 상자 — 관리자만 연다)
//     POST /relay/v1/keys {id,box:{e,i,c}}     맡기기(그룹을 쓰는 동안 하루 한 번). 30일 안 오면 지운다
//   · GET  /relay/v1/vworld/<search|address>?… VWorld 정밀 주소 검색 대신 부르기(10-geo) — 브라우저에서 바로 부르면
//     VWorld 가 CORS 를 주지 않고 JSONP 응답도 파일로 내려 Safari 가 막는다. 여기서는 서버끼리 부르고(domain = 키를 받을 때
//     등록한 주소), 이 앱의 키(VW_KEYS)만 전한다 — 남의 키를 실어 나르는 열린 중계가 되지 않게.
// 글 · 파일의 내용은 앱이 그룹 열쇠로 암호화해 올린다 — 중계는 암호문만 맡아 둔다(읽을 수 없다).
// 주제(그룹)마다 Durable Object 하나가 글을 12시간(파일은 3시간 · 오류 모으기 주제는 14일) 둔다.
// 남용 막기: 주제 이름 12자 이상 · 한 주제에 한 곳 분당 150글 · 중계 전체에 한 곳 분당 900요청 · 한 주제에 실시간 연결 60개 ·
// 글 4KB · 파일 1.9MB. WebSocket 은 쉬는 동안 잠재워(hibernation)
// 무료 요금제 한도 안에서 돈다.
import { DurableObject } from 'cloudflare:workers';

// 주제 이름은 12자 이상 — 앱은 'navaid-team-…' · 'navaid-sync-…' · 'skycompass-err-…' 꼴만 쓴다(짧은 이름은 남이 짐작해 읽기 쉽다)
const TOPIC_RE = /^[A-Za-z0-9_-]{12,64}$/;
const FILE_RE = /^([A-Za-z0-9]{8,24})(\.[A-Za-z0-9]{1,16})?$/;
const MSG_MAX = 4096;                 // 글 한 개(바이트) — 앱은 3000자 조각으로 나눠 보낸다
const FILE_MAX = 1_900_000;           // 파일 한 개 — Durable Object 저장 한 칸(2MB) 안. 앱은 사진을 450KB 안팎으로 줄인다
const KEEP_S = 12 * 3600, FILE_KEEP_S = 3 * 3600, KEEP_N = 1000;
const POST_PER_MIN = 150;             // 한 주제에 한 곳(IP)이 1분에 올릴 수 있는 글(조각 · 동기화 몫까지 넉넉히)
// 주제를 바꿔 가며 몰아 보내는 것 — 한 곳(IP)이 중계 전체에 1분에 보낼 수 있는 요청(이 Worker 한 벌 안에서 센다 · 어림)
const REQ_PER_MIN = 900;
const WS_MAX = 60;                    // 한 주제에 동시에 열 수 있는 실시간 연결(그룹 인원보다 넉넉히)
// 오류 모으기(28-check) 주제는 14일 둔다 — 관리자 화면에서 한 달에 두어 번 모아 본다(글은 다듬어진 오류 문장뿐)
const KEEP_LONG = [[/^skycompass-err-/, 14 * 86400]];
const keepFor = topic => (KEEP_LONG.find(([re]) => re.test(topic || '')) || [0, KEEP_S])[1];
// 방 목록 — 그룹 번호(앱과 같은 글자: I · O · 0 · 1 없음) · 이름(24자) · 비밀번호 여부만 둔다. 위치 · 메시지는 들어 있지 않다.
const ROOM_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/;
const ROOM_KEEP_S = 12 * 3600, ROOM_MAX = 300, ROOM_LIST_N = 100, ROOM_PER_MIN = 30;
const ROOMS_DO = 'rooms:v1';          // ':' 가 들어 있어 어떤 주제 이름(TOPIC_RE)과도 겹치지 않는다
// 관리자에게 맡긴 열쇠 — 상자는 봉한 채(ECDH P-256 → AES-GCM) 둔다. 누가 같은 그룹 id 로 엉뚱한 상자를 올려도
// 진짜 상자를 덮지 못하게 상자마다 한 줄(임시 공개 열쇠 e 가 열쇠) · 그룹마다 최근 3개까지
const KEY_ID_RE = /^[A-Za-z0-9_-]{8,32}$/, B64_RE = /^[A-Za-z0-9+/=_-]{8,4000}$/;
const KEY_KEEP_S = 30 * 86400, KEY_MAX = 3000, KEY_PER_ID = 3, KEY_LIST_N = 1000, KEY_PER_MIN = 20;
const KEYS_DO = 'keys:v1';
const roomName = v => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);

// VWorld 키 → 그 키를 받을 때 등록한 서비스 주소(앱 js/10-geo.js 의 VW_DEFAULT_KEY · VW_HOST_KEYS 와 같게)
const VW_KEYS = {
  '1744E614-D7B2-45EE-AF12-AED54E044AF5': 'map.skycompass.workers.dev',
  '87A3DC1E-7F8C-4BCE-A2F6-1A76DE643D75': 'thdenfl-source.github.io',
};
const VW_PARAMS = new Set(['service', 'request', 'version', 'crs', 'type', 'format', 'errorformat', 'key', 'address',
  'refine', 'simple', 'query', 'size', 'page', 'category', 'zipcode']);
const VW_TIMEOUT_MS = 8000;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'access-control-allow-headers': '*',
  'access-control-max-age': '86400',
};
const json = (o, status = 200, extra) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS, ...extra } });
const err = (status, error) => json({ http: status, error }, status);

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/relay' || url.pathname.startsWith('/relay/')) {
      try { return await relay(req, env, url); } catch (e) { return err(500, 'relay error'); }
    }
    return env.ASSETS.fetch(req);
  },
};

const _ipHits = new Map();
function ipLimited(req) {
  const ip = req.headers.get('cf-connecting-ip') || '?', now = Date.now();
  let h = _ipHits.get(ip);
  if (!h || now - h.t > 60000) { h = { t: now, n: 0 }; _ipHits.set(ip, h); }
  if (_ipHits.size > 2000) _ipHits.clear();
  return ++h.n > REQ_PER_MIN;
}

async function relay(req, env, url) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (ipLimited(req)) return err(429, 'too many requests');
  const parts = url.pathname.split('/').filter(Boolean).slice(1);          // 'relay' 뒤
  if (parts[0] === 'v1' && parts[1] === 'health') return json({ healthy: true });
  if (parts[0] === 'v1' && parts[1] === 'rooms' && parts.length === 2) {
    if (!['GET', 'POST', 'DELETE'].includes(req.method)) return err(405, 'method not allowed');
    return env.RELAY.get(env.RELAY.idFromName(ROOMS_DO)).fetch(req);
  }
  if (parts[0] === 'v1' && parts[1] === 'keys' && parts.length === 2) {
    if (!['GET', 'POST'].includes(req.method)) return err(405, 'method not allowed');
    return env.RELAY.get(env.RELAY.idFromName(KEYS_DO)).fetch(req);
  }
  if (parts[0] === 'v1' && parts[1] === 'vworld' && parts.length === 3) return vworld(req, url, parts[2]);
  const topic = parts[0] || '';
  if (!TOPIC_RE.test(topic)) return err(400, 'bad topic');
  const sub = parts[1] || '';
  const ok = (sub === '' && (req.method === 'POST' || req.method === 'PUT')) ||
    (req.method === 'GET' && (sub === 'json' || sub === 'ws' || (sub === 'file' && FILE_RE.test(parts[2] || '') && parts.length === 3)));
  if (!ok || parts.length > 3) return err(404, 'not found');
  const stub = env.RELAY.get(env.RELAY.idFromName(topic));
  return stub.fetch(req);
}

async function vworld(req, url, svc) {
  if (req.method !== 'GET') return err(405, 'method not allowed');
  if (svc !== 'search' && svc !== 'address') return err(404, 'not found');
  const key = url.searchParams.get('key') || '', domain = VW_KEYS[key];
  if (!domain) return err(403, 'unknown key');
  const q = new URLSearchParams();
  for (const [k, v] of url.searchParams) if (VW_PARAMS.has(k) && v.length <= 300) q.set(k, v);
  q.set('service', svc); q.set('format', 'json'); q.set('domain', domain);
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), VW_TIMEOUT_MS);
  try {
    const r = await fetch('https://api.vworld.kr/req/' + svc + '?' + q.toString(), { signal: ctl.signal, headers: { referer: 'https://' + domain + '/' } });
    if (!r.ok) return err(502, 'vworld http ' + r.status);
    const body = await r.text();
    try { JSON.parse(body); } catch (e) { return err(502, 'vworld bad response'); }
    return new Response(body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS } });
  } catch (e) {
    return err(504, 'vworld unreachable');
  } finally { clearTimeout(to); }
}

const rid = n => {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map(x => abc[x % 62]).join('');
};

export class RelayTopic extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS m (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE, time INTEGER, expires INTEGER, msg TEXT, att TEXT)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS f (id TEXT PRIMARY KEY, expires INTEGER, data BLOB)`);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));   // 살아 있나 묻기 — 깨우지 않고 대답
    this.hits = new Map();
  }

  async fetch(req) {
    const url = new URL(req.url);
    const parts = url.pathname.split('/').filter(Boolean).slice(1);
    if (parts[0] === 'v1' && parts[1] === 'rooms') return this.rooms(req, url);
    if (parts[0] === 'v1' && parts[1] === 'keys') return this.keys(req);
    const topic = parts[0], sub = parts[1] || '';
    if (sub === '') return this.post(req, url, topic);
    if (sub === 'json') return this.poll(url, topic);
    if (sub === 'ws') return this.ws(req, url, topic);
    if (sub === 'file') return this.file(parts[2]);
    return err(404, 'not found');
  }

  // 한 곳(IP)이 몰아 올리면 잠깐 막는다(공개 주소라 — 앱은 이보다 훨씬 적게 보낸다)
  limited(req, max = POST_PER_MIN) {
    const ip = req.headers.get('cf-connecting-ip') || '?', now = Date.now();
    let h = this.hits.get(ip);
    if (!h || now - h.t > 60000) { h = { t: now, n: 0 }; this.hits.set(ip, h); }
    if (this.hits.size > 500) this.hits.clear();
    return ++h.n > max;
  }

  // ── 열린 방 목록(이 객체 하나 — ROOMS_DO) ──
  async rooms(req, url) {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS r (code TEXT PRIMARY KEY, name TEXT, lock INTEGER, created INTEGER, seen INTEGER)`);
    const now = Math.floor(Date.now() / 1000);
    this.sql.exec('DELETE FROM r WHERE seen <= ?', now - ROOM_KEEP_S);
    if (req.method === 'GET') {
      const rooms = this.sql.exec('SELECT code, name, lock, created, seen FROM r ORDER BY seen DESC LIMIT ?', ROOM_LIST_N).toArray()
        .map(r => ({ code: r.code, name: r.name, lock: !!r.lock, created: r.created, seen: r.seen }));
      return json({ rooms, now });
    }
    if (this.limited(req, ROOM_PER_MIN)) return err(429, 'too many requests');
    if (req.method === 'DELETE') {
      const code = url.searchParams.get('code') || '';
      if (!ROOM_CODE_RE.test(code)) return err(400, 'bad code');
      this.sql.exec('DELETE FROM r WHERE code = ?', code);
      return json({ ok: true });
    }
    let b;
    try { b = JSON.parse(new TextDecoder().decode(await req.arrayBuffer()).slice(0, 2000)); } catch (e) { return err(400, 'bad json'); }
    const code = String((b && b.code) || ''), name = roomName(b && b.name);
    if (!ROOM_CODE_RE.test(code)) return err(400, 'bad code');
    if (!name) return err(400, 'no name');
    this.sql.exec(`INSERT INTO r (code, name, lock, created, seen) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(code) DO UPDATE SET name = excluded.name, lock = excluded.lock, seen = excluded.seen`, code, name, b.lock ? 1 : 0, now, now);
    this.sql.exec('DELETE FROM r WHERE code IN (SELECT code FROM r ORDER BY seen DESC LIMIT -1 OFFSET ?)', ROOM_MAX);
    return json({ ok: true, code, name, lock: !!b.lock, seen: now });
  }

  async post(req, url, topic) {
    if (this.limited(req)) return err(429, 'too many requests');
    const now = Math.floor(Date.now() / 1000);
    const fname = url.searchParams.get('filename');
    const keep = keepFor(topic);
    const m = { id: rid(12), time: now, expires: now + keep, event: 'message', topic, message: '' };
    let file = null;
    if (fname != null) {
      const len = Number(req.headers.get('content-length') || 0);
      if (len > FILE_MAX) return err(413, 'file too large');
      file = await req.arrayBuffer();
      if (file.byteLength > FILE_MAX) return err(413, 'file too large');
      if (!file.byteLength) return err(400, 'empty file');
      m.message = url.searchParams.get('message') || 'file';
      const fid = rid(16);
      m.attachment = { name: String(fname).replace(/[^\w.-]/g, '').slice(0, 64) || 'file.bin', type: 'application/octet-stream', size: file.byteLength,
        expires: now + FILE_KEEP_S, url: `${url.origin}/relay/${topic}/file/${fid}.bin` };
      file = { id: fid, data: file };
    } else {
      const buf = await req.arrayBuffer();
      if (buf.byteLength > MSG_MAX) return err(413, 'message too large');
      m.message = new TextDecoder().decode(buf);
    }
    if (new TextEncoder().encode(m.message).length > MSG_MAX) return err(413, 'message too large');
    if (!m.message) return err(400, 'empty message');
    this.clean(now);
    if (file) this.sql.exec('INSERT INTO f (id, expires, data) VALUES (?, ?, ?)', file.id, m.attachment.expires, file.data);
    this.sql.exec('INSERT INTO m (id, time, expires, msg, att) VALUES (?, ?, ?, ?, ?)', m.id, m.time, m.expires, m.message, m.attachment ? JSON.stringify(m.attachment) : null);
    const out = JSON.stringify(m);
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(out); } catch (e) { /* 닫힌 연결 */ } }
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + (Math.min(keep, KEEP_S) + 600) * 1000);
    return json(m);
  }

  // since — 초(unix) · 'all' · 글 id(그 글 뒤부터) · 없으면 모두
  rows(since, topic) {
    const now = Math.floor(Date.now() / 1000);
    let q;
    if (since && /^\d{1,12}$/.test(since)) q = this.sql.exec('SELECT * FROM m WHERE expires > ? AND time >= ? ORDER BY seq', now, Number(since));
    else if (since && since !== 'all' && /^[A-Za-z0-9]{1,24}$/.test(since)) {
      const r = this.sql.exec('SELECT seq FROM m WHERE id = ?', since).toArray()[0];
      q = this.sql.exec('SELECT * FROM m WHERE expires > ? AND seq > ? ORDER BY seq', now, r ? r.seq : 0);
    } else q = this.sql.exec('SELECT * FROM m WHERE expires > ? ORDER BY seq', now);
    return q.toArray().map(r => {
      const m = { id: r.id, time: r.time, expires: r.expires, event: 'message', topic, message: r.msg };
      if (r.att) { try { m.attachment = JSON.parse(r.att); } catch (e) { /* 깨진 칸 */ } }
      return m;
    });
  }
  poll(url, topic) {
    const body = this.rows(url.searchParams.get('since'), topic).map(m => JSON.stringify(m) + '\n').join('');
    return new Response(body, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', ...CORS } });
  }

  ws(req, url, topic) {
    if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return err(426, 'websocket only');
    if (this.ctx.getWebSockets().length >= WS_MAX) return err(429, 'too many connections');
    const pair = new WebSocketPair(), [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ id: rid(12), time: Math.floor(Date.now() / 1000), event: 'open', topic }));
    for (const m of this.rows(url.searchParams.get('since'), topic)) server.send(JSON.stringify(m));
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage() { /* 앱은 'ping' 만 보낸다 — 그것은 위 자동 대답이 맡는다 */ }
  webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch (e) { /* 이미 닫힘 */ } }
  webSocketError() { /* 연결마다 앱이 다시 잇는다 */ }

  file(name) {
    const id = FILE_RE.exec(name || '')[1];
    const r = this.sql.exec('SELECT data, expires FROM f WHERE id = ?', id).toArray()[0];
    if (!r || r.expires <= Math.floor(Date.now() / 1000)) return err(404, 'not found');
    return new Response(r.data, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, max-age=3600', ...CORS } });
  }

  clean(now) {
    this.sql.exec('DELETE FROM m WHERE expires <= ?', now);
    this.sql.exec('DELETE FROM f WHERE expires <= ?', now);
    this.sql.exec('DELETE FROM m WHERE seq <= (SELECT seq FROM m ORDER BY seq DESC LIMIT 1 OFFSET ?)', KEEP_N);
  }
  // ── 관리자에게 맡긴 열쇠(이 객체 하나 — KEYS_DO) ──
  async keys(req) {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS k (e TEXT PRIMARY KEY, id TEXT, box TEXT, seen INTEGER)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS k_id ON k (id, seen)`);
    const now = Math.floor(Date.now() / 1000);
    this.sql.exec('DELETE FROM k WHERE seen <= ?', now - KEY_KEEP_S);
    if (req.method === 'GET') {
      const keys = this.sql.exec('SELECT id, box, seen FROM k ORDER BY seen DESC LIMIT ?', KEY_LIST_N).toArray()
        .map(r => { try { return { id: r.id, box: JSON.parse(r.box), seen: r.seen }; } catch (e) { return null; } }).filter(Boolean);
      return json({ keys, now });
    }
    if (this.limited(req, KEY_PER_MIN)) return err(429, 'too many requests');
    let b;
    try { b = JSON.parse(new TextDecoder().decode(await req.arrayBuffer()).slice(0, 6000)); } catch (e) { return err(400, 'bad json'); }
    const id = String((b && b.id) || ''), x = (b && b.box) || {};
    if (!KEY_ID_RE.test(id)) return err(400, 'bad id');
    if (![x.e, x.i, x.c].every(v => typeof v === 'string' && B64_RE.test(v))) return err(400, 'bad box');
    const box = JSON.stringify({ e: x.e, i: x.i, c: x.c });
    this.sql.exec('INSERT INTO k (e, id, box, seen) VALUES (?, ?, ?, ?) ON CONFLICT(e) DO UPDATE SET seen = excluded.seen', x.e, id, box, now);
    this.sql.exec('DELETE FROM k WHERE id = ? AND e NOT IN (SELECT e FROM k WHERE id = ? ORDER BY seen DESC LIMIT ?)', id, id, KEY_PER_ID);
    this.sql.exec('DELETE FROM k WHERE e IN (SELECT e FROM k ORDER BY seen DESC LIMIT -1 OFFSET ?)', KEY_MAX);
    return json({ ok: true, id, seen: now });
  }

  // 남은 글이 없으면 저장소를 비운다(쓰지 않는 그룹이 자리를 차지하지 않게)
  async alarm() {
    const now = Math.floor(Date.now() / 1000);
    this.clean(now);
    const left = this.sql.exec('SELECT COUNT(*) AS n FROM m').toArray()[0].n + this.sql.exec('SELECT COUNT(*) AS n FROM f').toArray()[0].n +
      ['r', 'k'].reduce((n, t) => n + (this.sql.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, t).toArray().length ? this.sql.exec(`SELECT COUNT(*) AS n FROM ${t}`).toArray()[0].n : 0), 0);
    if (left) await this.ctx.storage.setAlarm(Date.now() + 3600 * 1000);
    else if (!this.ctx.getWebSockets().length) await this.ctx.storage.deleteAll();
  }
}
