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
// 글 · 파일의 내용은 앱이 그룹 열쇠로 암호화해 올린다 — 중계는 암호문만 맡아 둔다(읽을 수 없다).
// 주제(그룹)마다 Durable Object 하나가 글을 12시간(파일은 3시간) 둔다. WebSocket 은 쉬는 동안 잠재워(hibernation)
// 무료 요금제 한도 안에서 돈다.
import { DurableObject } from 'cloudflare:workers';

const TOPIC_RE = /^[A-Za-z0-9_-]{1,64}$/;
const FILE_RE = /^([A-Za-z0-9]{8,24})(\.[A-Za-z0-9]{1,16})?$/;
const MSG_MAX = 4096;                 // 글 한 개(바이트) — 앱은 3000자 조각으로 나눠 보낸다
const FILE_MAX = 1_900_000;           // 파일 한 개 — Durable Object 저장 한 칸(2MB) 안. 앱은 사진을 450KB 안팎으로 줄인다
const KEEP_S = 12 * 3600, FILE_KEEP_S = 3 * 3600, KEEP_N = 1000;
const POST_PER_MIN = 150;             // 한 주제에 한 곳(IP)이 1분에 올릴 수 있는 글(조각 · 동기화 몫까지 넉넉히)

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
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

async function relay(req, env, url) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const parts = url.pathname.split('/').filter(Boolean).slice(1);          // 'relay' 뒤
  if (parts[0] === 'v1' && parts[1] === 'health') return json({ healthy: true });
  const topic = parts[0] || '';
  if (!TOPIC_RE.test(topic)) return err(400, 'bad topic');
  const sub = parts[1] || '';
  const ok = (sub === '' && (req.method === 'POST' || req.method === 'PUT')) ||
    (req.method === 'GET' && (sub === 'json' || sub === 'ws' || (sub === 'file' && FILE_RE.test(parts[2] || '') && parts.length === 3)));
  if (!ok || parts.length > 3) return err(404, 'not found');
  const stub = env.RELAY.get(env.RELAY.idFromName(topic));
  return stub.fetch(req);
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
    const topic = parts[0], sub = parts[1] || '';
    if (sub === '') return this.post(req, url, topic);
    if (sub === 'json') return this.poll(url, topic);
    if (sub === 'ws') return this.ws(req, url, topic);
    if (sub === 'file') return this.file(parts[2]);
    return err(404, 'not found');
  }

  // 한 곳(IP)이 몰아 올리면 잠깐 막는다(공개 주소라 — 앱은 이보다 훨씬 적게 보낸다)
  limited(req) {
    const ip = req.headers.get('cf-connecting-ip') || '?', now = Date.now();
    let h = this.hits.get(ip);
    if (!h || now - h.t > 60000) { h = { t: now, n: 0 }; this.hits.set(ip, h); }
    if (this.hits.size > 500) this.hits.clear();
    return ++h.n > POST_PER_MIN;
  }

  async post(req, url, topic) {
    if (this.limited(req)) return err(429, 'too many requests');
    const now = Math.floor(Date.now() / 1000);
    const fname = url.searchParams.get('filename');
    const m = { id: rid(12), time: now, expires: now + KEEP_S, event: 'message', topic, message: '' };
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
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + (KEEP_S + 600) * 1000);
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
  // 남은 글이 없으면 저장소를 비운다(쓰지 않는 그룹이 자리를 차지하지 않게)
  async alarm() {
    const now = Math.floor(Date.now() / 1000);
    this.clean(now);
    const left = this.sql.exec('SELECT COUNT(*) AS n FROM m').toArray()[0].n + this.sql.exec('SELECT COUNT(*) AS n FROM f').toArray()[0].n;
    if (left) await this.ctx.storage.setAlarm(Date.now() + 3600 * 1000);
    else if (!this.ctx.getWebSockets().length) await this.ctx.storage.deleteAll();
  }
}
