// ══════════════════════════════════════════════════════════════════
//  33-feedback — 💡 건의사항: 누구나 프로그램 개선 의견을 적어 보내고, 관리자만 비밀번호로 모아 읽는다
// ══════════════════════════════════════════════════════════════════
// 여는 곳: 시작 화면(#splash-fb) · 설정 → 앱 · 사용 안내 아래 줄. (Flight Simulator 의 같은 기능과 짝이다)
//   · 정적 사이트라 서버가 없다 — 의견은 공개 인터넷 중계(MQTT · FB_RELAYS 셋 모두)에 '남겨 두는 글'(retained)로 둔다
//     주제 skycompass/feedback/v1/m/<id> — 의견 · s/<id> — 관리자 상태(읽음 · 반영 · 정리)
//     (Flight Simulator 는 shinesong/feedback/v1 — 두 앱의 의견은 섞이지 않는다)
//   · 의견은 관리자 공개 열쇠로 암호화한다(ECDH P-256 → SHA-256 → AES-256-GCM) — 중계에서 누가 받아도 관리자만 읽는다
//   · 관리자 비밀번호는 어디에도 두지 않는다 — 비밀번호로 잠근 관리자 개인 열쇠만 둔다
//     (PBKDF2-SHA-256 31만 번 → AES-256-GCM). FB_KEYS 는 Flight Simulator 의 것과 같다 — 같은 관리자 비밀번호로 열린다.
//     열쇠 · 비밀번호를 바꿀 때는 Flight Simulator 저장소의 tools/fb-admin-key.mjs 로 만들어 두 앱에 같이 넣는다.
//     한글 자판으로 친 비밀번호도 같은 글쇠의 영문으로 바꿔 맞춘다(fbQwerty)
//   · 관리자 상태에는 관리자 서명(ECDSA P-256)을 붙인다 — 보낸 기기는 서명이 맞는 상태만 믿는다
//   · 공개 중계는 남겨 둔 글을 언젠가 지울 수 있다 — 보낸 기기가 제 의견을 기억해 두고(180일) 앱을 열 때 12시간에 한 번
//     다시 남긴다(관리자가 정리하면 그친다) · 관리자 기기는 받은 의견을 암호 그대로 모아 둔다(fbAdmin)
//   · 시험(tests/cases/feedback.mjs)은 웹소켓을 가짜 MQTT 중계로 바꿔 끼워(routeWebSocket) 이 코드를 그대로 돌린다
const FB_T = 'skycompass/feedback/v1';
const FB_KEYS = {
  pub: 'BCNOKNGm41+Ia0z6WvNH3Ua/fpBB8oRy3y2ShML3YV9/B/+bg5zP+qbVI/E+UFzGdiTb+etWroRt7N5Iupx2fCU=',
  sig: 'BD2hLA2nOOX8pB+U82Bjsm37Vx2TJYvs+Xee/HgnnQHS/gYQNk/b1CpzvShcjJdxoCSpXTPuKBXHCAEuO8jEeZY=',
  lock: { s: 'Efz/vMI91N/9BppCS9YDcg==', i: 'Fo02tMxpzZWuMLIz', n: 310000, c: 'qUwHMdIGFHbjmR0HjYKj10FfQ2flglvZfz6FGbBRRFOdVWJFACzLckVpZDWDSG3gzYXvIr7wq+z4TFyjlcXChPpk/sTWd8gNgfkfugWvYlAN3pMuBi1PHXYkjSeo2dtytsWTIaQ3r92USqx1VqlBsZ70kJVU1AZVyb/Z5N3pGqBfTMNBxwLS0bZua5PA3668u80YXkMbYwniFikT6HhpNai5uo8cc00z2VRqdLF/2bRPciA+fHLbtwQbmhd8YCj6BtJKZ71T11qRkhHx8sGYI1apbMHfPs6gFB50YL6ET0mfAlG+UvE28EvyId56iyDmobMhekIWHId9jW18GdOfkFhKaFVv7cxCNzJY8RNBRTQqCOUjbjE/y3f0ne0pPLT/UuUo3LuotM0L0hmWqp9zGf5RqG4Jp2cROPp9airMfSrFjcK+AaKj+0mzk4gFzYR6A0Xte1oPxxnH6NtlSS9Wc6Fj8m/ZZ3F6z49LhK4iwAPHZSxPsBgdx/0i7eLO0UEVH4WemgZ8lXZHwJ6b0RPT' },
};
const FB_RELAYS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081'];
const FB_CATS = ['기능 제안', '불편 · 개선', '오류 · 고장', '기타'];
const FB_MAX = 2000, FB_KEEP = 180 * 864e5, FB_REPUB = 12 * 3600e3, FB_CACHE_N = 400;
const FB_ST = { '': ['보냄', '📨'], read: ['관리자가 읽음', '👀'], done: ['반영함', '✅'], del: ['관리자가 정리함', '🗂'] };
const fb = { links: [], adm: null, raw: {}, sts: {}, list: {}, open: false, view: 'write', drawn: '', filter: 'all', busy: false, delAsk: '', listen: false };
const _fbTxt = s => new TextEncoder().encode(String(s));
const _fbId = v => typeof v === 'string' && /^[a-z0-9]{6,24}$/.test(v);
const _fbB64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const _fbU8 = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
// 어느 판에서 보냈나 — 개발판(Map)은 주소가 /Map/ 이다(00-storage APP_IS_DEV)
const _fbEdition = () => APP_IS_DEV ? '개발판' : '배포판';

// ── 한글 자판으로 친 글 → 같은 글쇠의 영문(두벌식) — 한글 자판인 채로 쳐도 영문으로 친 것과 같게 ──
const _FB_KEY = { 'ㄱ': 'r', 'ㄲ': 'R', 'ㄴ': 's', 'ㄷ': 'e', 'ㄸ': 'E', 'ㄹ': 'f', 'ㅁ': 'a', 'ㅂ': 'q', 'ㅃ': 'Q', 'ㅅ': 't', 'ㅆ': 'T', 'ㅇ': 'd', 'ㅈ': 'w', 'ㅉ': 'W', 'ㅊ': 'c', 'ㅋ': 'z', 'ㅌ': 'x', 'ㅍ': 'v', 'ㅎ': 'g',
  'ㅏ': 'k', 'ㅐ': 'o', 'ㅑ': 'i', 'ㅒ': 'O', 'ㅓ': 'j', 'ㅔ': 'p', 'ㅕ': 'u', 'ㅖ': 'P', 'ㅗ': 'h', 'ㅘ': 'hk', 'ㅙ': 'ho', 'ㅚ': 'hl', 'ㅛ': 'y', 'ㅜ': 'n', 'ㅝ': 'nj', 'ㅞ': 'np', 'ㅟ': 'nl', 'ㅠ': 'b', 'ㅡ': 'm', 'ㅢ': 'ml', 'ㅣ': 'l',
  'ㄳ': 'rt', 'ㄵ': 'sw', 'ㄶ': 'sg', 'ㄺ': 'fr', 'ㄻ': 'fa', 'ㄼ': 'fq', 'ㄽ': 'ft', 'ㄾ': 'fx', 'ㄿ': 'fv', 'ㅀ': 'fg', 'ㅄ': 'qt' };
const _FB_CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', _FB_JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ', _FB_JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];
function fbQwerty(s) {
  let o = ''; s = String(s == null ? '' : s); try { s = s.normalize('NFC'); } catch (e) { _swallow(e); }
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) { const n = c - 0xac00; o += _FB_KEY[_FB_CHO[Math.floor(n / 588)]] + _FB_KEY[_FB_JUNG[Math.floor((n % 588) / 28)]] + (n % 28 ? _FB_KEY[_FB_JONG[n % 28]] : ''); }
    else o += _FB_KEY[ch] || ch;
  }
  return o;
}

// ── 암호 — 의견 봉하기(누구나) · 열기(관리자) · 관리자 열쇠 풀기 · 상태 서명 · 확인 ──
async function _fbAes(bits, ephRaw) {   // 공유 비밀 + 임시 공개 열쇠 → SHA-256 → AES-256-GCM
  const u = new Uint8Array(bits.byteLength + ephRaw.length); u.set(new Uint8Array(bits)); u.set(ephRaw, bits.byteLength);
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', u), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function fbSeal(obj) {
  const S = crypto.subtle, P = { name: 'ECDH', namedCurve: 'P-256' };
  const pub = await S.importKey('raw', _fbU8(FB_KEYS.pub), P, false, []);
  const eph = await S.generateKey(P, true, ['deriveBits']), ephRaw = new Uint8Array(await S.exportKey('raw', eph.publicKey));
  const k = await _fbAes(await S.deriveBits({ name: 'ECDH', public: pub }, eph.privateKey, 256), ephRaw), iv = crypto.getRandomValues(new Uint8Array(12));
  return { e: _fbB64(ephRaw), i: _fbB64(iv), c: _fbB64(new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, k, _fbTxt(JSON.stringify(obj))))) };
}
async function fbUnseal(m, priv) {
  const S = crypto.subtle, ephRaw = _fbU8(m.e);
  const eph = await S.importKey('raw', ephRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const k = await _fbAes(await S.deriveBits({ name: 'ECDH', public: eph }, priv, 256), ephRaw);
  return JSON.parse(new TextDecoder().decode(await S.decrypt({ name: 'AES-GCM', iv: _fbU8(m.i) }, k, _fbU8(m.c))));
}
async function fbAdminUnlock(pw) {
  const S = crypto.subtle, L = FB_KEYS.lock;
  let priv = null;
  try {
    const base = await S.importKey('raw', _fbTxt(fbQwerty(pw)), 'PBKDF2', false, ['deriveKey']);
    const k = await S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: _fbU8(L.s), iterations: L.n }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    priv = JSON.parse(new TextDecoder().decode(await S.decrypt({ name: 'AES-GCM', iv: _fbU8(L.i) }, k, _fbU8(L.c))));
  } catch (e) { return false; }   // 비밀번호가 다르다(AES-GCM 이 풀리지 않는다)
  fb.adm = {
    e: await S.importKey('pkcs8', _fbU8(priv.e), { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']),
    g: await S.importKey('pkcs8', _fbU8(priv.g), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']),
  };
  return true;
}
const _fbSigTxt = m => `${m.id}|${m.st}|${m.t}`;
async function _fbSign(id, st) {
  const m = { v: 1, id, st, t: Date.now() };
  m.g = _fbB64(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, fb.adm.g, _fbTxt(_fbSigTxt(m)))));
  return m;
}
let _fbVk = null;
async function _fbVerify(m) {
  try {
    if (!_fbVk || _fbVk.raw !== FB_KEYS.sig) _fbVk = { raw: FB_KEYS.sig, k: await crypto.subtle.importKey('raw', _fbU8(FB_KEYS.sig), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']) };
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, _fbVk.k, _fbU8(String(m.g || '')), _fbTxt(_fbSigTxt(m)));
  } catch (e) { return false; }
}

// ── MQTT 3.1.1 웹소켓 — 이 기능에 필요한 만큼만(이어 보고 · 구독 · 남겨 두는 글 · 살아 있나) ──
const _fbMq = {
  str(t) { const b = _fbTxt(t); return [b.length >> 8, b.length & 255, ...b]; },
  len(n) { const o = []; do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; o.push(d); } while (n > 0); return o; },
  pkt(type, body) { return new Uint8Array([type, ..._fbMq.len(body.length), ...body]); },
  connect(id) { return _fbMq.pkt(0x10, [..._fbMq.str('MQTT'), 4, 0x02, 0, 60, ..._fbMq.str(id)]); },
  // 받은 바이트를 패킷으로 — [{ type, topic, text }] · 남은 조각은 st.buf 에 둔다
  parse(st) {
    const out = [], b = st.buf;
    let i = 0;
    while (i + 2 <= b.length) {
      let mul = 1, n = 0, j = i + 1, d;
      do { if (j >= b.length) return out; d = b[j++]; n += (d & 127) * mul; mul *= 128; } while (d & 128);
      if (j + n > b.length) break;
      const type = b[i] & 0xf0, body = b.subarray(j, j + n);
      if (type === 0x30) { const tl = (body[0] << 8) | body[1]; out.push({ type, topic: new TextDecoder().decode(body.subarray(2, 2 + tl)), text: new TextDecoder().decode(body.subarray(2 + tl)) }); }
      else out.push({ type });
      i = j + n;
    }
    st.buf = b.slice(i);
    return out;
  },
};
// 중계 하나 — 끊기면 3초 뒤 다시 잇는다 · 30초마다 살아 있나 묻는다
function _fbMqOpen(url, onMsg) {
  let pid = 0;
  const L = { ready: false, closed: false, ws: null, q: [], subs: new Set(), ping: null,
    _sub(t) { pid = pid % 65000 + 1; try { L.ws.send(_fbMq.pkt(0x82, [pid >> 8, pid & 255, ..._fbMq.str(t), 0])); } catch (e) { _swallow(e); } },
    pub(t, text, retain) { const p = _fbMq.pkt(retain ? 0x31 : 0x30, [..._fbMq.str(t), ..._fbTxt(text)]); if (L.ready) { try { L.ws.send(p); } catch (e) { _swallow(e); } } else { L.q.push(p); if (L.q.length > 60) L.q.shift(); } },
    sub(t) { if (L.subs.has(t)) return; L.subs.add(t); if (L.ready) L._sub(t); },
    close() { L.closed = true; L.ready = false; clearInterval(L.ping); try { if (L.ws) L.ws.close(); } catch (e) { _swallow(e); } } };
  const go = () => {
    if (L.closed) return;
    let ws; try { ws = new WebSocket(url, ['mqtt']); } catch (e) { _swallow(e); return; }
    L.ws = ws; ws.binaryType = 'arraybuffer';
    const st = { buf: new Uint8Array(0) };
    ws.onopen = () => { try { ws.send(_fbMq.connect('skf' + Math.random().toString(36).slice(2, 12))); } catch (e) { _swallow(e); } };
    ws.onmessage = ev => {
      const nb = new Uint8Array(ev.data), m = new Uint8Array(st.buf.length + nb.length); m.set(st.buf); m.set(nb, st.buf.length); st.buf = m;
      for (const p of _fbMq.parse(st)) {
        if (p.type === 0x20) {   // CONNACK — 이어졌다
          L.ready = true; L.subs.forEach(t => L._sub(t));
          L.q.splice(0).forEach(x => { try { ws.send(x); } catch (e) { _swallow(e); } });
          clearInterval(L.ping); L.ping = setInterval(() => { try { ws.send(new Uint8Array([0xc0, 0])); } catch (e) { _swallow(e); } }, 30000);
        } else if (p.type === 0x30) { try { onMsg(p.topic, p.text); } catch (e) { _swallow(e); } }
      }
    };
    ws.onclose = () => { const was = L.ready; L.ready = false; clearInterval(L.ping); if (!L.closed && was) setTimeout(go, 3000); };
    ws.onerror = () => { try { ws.close(); } catch (e) { _swallow(e); } };
  };
  go();
  return L;
}
// 세 곳 모두에 잇는다(한 곳이 남겨 둔 글을 잃어도 다른 곳에 있게)
function _fbLinks() {
  if (fb.links.length) return fb.links;
  const on = (t, x) => _fbRx(t, x);
  fb.links = FB_RELAYS.map(u => _fbMqOpen(u, on));
  return fb.links;
}
function _fbLinksClose() { fb.links.forEach(L => { try { L.close(); } catch (e) { _swallow(e); } }); fb.links = []; fb.listen = false; }
const _fbReady = () => fb.links.filter(L => L.ready).length;
function _fbPub(t, text) { _fbLinks().forEach(L => { try { L.pub(t, text, true); } catch (e) { _swallow(e); } }); }
function _fbSub(t) { _fbLinks().forEach(L => { try { L.sub(t); } catch (e) { _swallow(e); } }); }
// 잇고 나서 — 한 곳이라도 이어지면(최대 ms) 이어진 곳 수
function _fbWaitReady(ms = 6000) {
  return new Promise(res => { const t0 = Date.now(), k = () => { const n = _fbReady(); if (n || Date.now() - t0 > ms) res(n); else setTimeout(k, 200); }; k(); });
}

// ── 받기 — 의견(관리자만 모은다) · 상태(서명이 맞는 것만) ──
function _fbRx(topic, text) {
  if (typeof topic !== 'string' || !topic.startsWith(FB_T + '/') || (text && text.length > 40000)) return;
  const [kind, id] = topic.slice(FB_T.length + 1).split('/');
  if (!_fbId(id)) return;
  if (kind === 'm') {
    if (!fb.adm) return;
    if (!text) { _fbForget(id); return; }   // 정리됨
    let m = null; try { m = JSON.parse(text); } catch (e) { return; }
    if (!m || m.v !== 1 || m.id !== id || typeof m.e !== 'string' || typeof m.c !== 'string' || typeof m.i !== 'string') return;
    if (fb.sts[id] && fb.sts[id].st === 'del') return;   // 정리한 것이 보낸 기기에서 다시 왔다
    if (fb.raw[id] === text) return;
    fb.raw[id] = text; _fbCacheSave(); _fbDecrypt(id);
  } else if (kind === 's' && text) {
    let m = null; try { m = JSON.parse(text); } catch (e) { return; }
    if (!m || m.v !== 1 || m.id !== id || !FB_ST[m.st] || !Number.isFinite(+m.t)) return;
    _fbVerify(m).then(ok => { if (ok) _fbStatus(id, m.st, +m.t, text); });
  }
}
function _fbStatus(id, st, t, text) {
  const mine = _fbMine(), x = mine.find(q => q.id === id);
  if (x && (x.stT || 0) < t) { x.st = st; x.stT = t; _fbMineSave(mine); }
  if (fb.adm && (!fb.sts[id] || fb.sts[id].t < t)) {
    fb.sts[id] = { st, t, raw: text };
    if (st === 'del') { delete fb.raw[id]; delete fb.list[id]; }
    _fbCacheSave();
  }
  _fbRenderParts();
}
function _fbForget(id) { delete fb.raw[id]; delete fb.list[id]; _fbCacheSave(); _fbRenderParts(); }
async function _fbDecrypt(id) {
  const raw = fb.raw[id]; if (!raw || !fb.adm) return;
  try {
    const m = JSON.parse(raw), p = await fbUnseal(m, fb.adm.e), s = (v, n) => String(v == null ? '' : v).slice(0, n);
    if (p.id !== id) throw new Error('id');   // 남의 의견을 다른 id 로 옮겨 남긴 것
    fb.list[id] = { id, t: +m.t || +p.t || 0, text: s(p.text, FB_MAX), cat: FB_CATS.includes(p.cat) ? p.cat : '기타', nm: s(p.nm, 40), ed: s(p.ed, 10), ver: s(p.ver, 20), dev: s(p.dev, 10) };
  } catch (e) { fb.list[id] = { id, t: 0, bad: true }; }
  _fbRenderParts();
}

// ── 저장 — 내가 보낸 의견(fbMine — 보낸 기기에만) · 관리자가 받은 의견(fbAdmin — 암호 그대로) ──
function _fbMine() { const L = appStore.get('fbMine', []); return Array.isArray(L) ? L.filter(x => x && _fbId(x.id)) : []; }
function _fbMineSave(L) { appStore.set('fbMine', L.slice(0, 100)); }
function _fbCacheLoad() {
  const c = appStore.get('fbAdmin', {}) || {};
  fb.raw = Object.assign({}, c.m || {}); fb.sts = {};
  Object.entries(c.s || {}).forEach(([id, s]) => { if (s && FB_ST[s.st]) fb.sts[id] = s; });
}
function _fbCacheSave() {
  if (!fb.adm) return;
  const ids = Object.keys(fb.raw).sort((a, b) => ((fb.list[b] || {}).t || 0) - ((fb.list[a] || {}).t || 0)).slice(0, FB_CACHE_N);
  const m = {}; ids.forEach(id => { m[id] = fb.raw[id]; });
  appStore.set('fbAdmin', { m, s: fb.sts });
}

// ── 보내기 · 다시 남기기 ──
function _fbDev() {
  try { return matchMedia('(pointer: coarse)').matches ? (Math.min(screen.width, screen.height) >= 600 ? '태블릿' : '휴대폰') : 'PC'; } catch (e) { return '?'; }
}
async function fbSend() {
  const w = _fbWrap(), ta = w.querySelector('[data-fbv="text"]'), text = String(ta ? ta.value : '').trim();
  if (fb.busy) return false;
  if (text.length < 4) { _fbSay('의견을 조금 더 적어 주십시오(4글자 이상)', 'warn'); return false; }
  if (text.length > FB_MAX) { _fbSay(`${FB_MAX}글자까지 적을 수 있습니다`, 'warn'); return false; }
  const mine = _fbMine(), now = Date.now();
  if (mine.filter(x => now - x.t < 600000).length >= 5) { _fbSay('잠시 뒤에 다시 보내 주십시오(10분에 5건까지)', 'warn'); return false; }
  if (!(window.crypto && crypto.subtle)) { _fbSay('이 주소에서는 암호화를 쓸 수 없습니다 — https 주소에서 여십시오', 'warn'); return false; }
  const catEl = w.querySelector('[data-fbv="cat"]'), nmEl = w.querySelector('[data-fbv="nm"]');
  const cat = FB_CATS.includes(catEl && catEl.value) ? catEl.value : FB_CATS[0], nm = String(nmEl ? nmEl.value : '').trim().slice(0, 40);
  fb.busy = true; _fbSay('암호화해 보내는 중…', '');
  try {
    const id = (Math.random().toString(36).slice(2, 10) + now.toString(36)).replace(/[^a-z0-9]/g, '').slice(0, 20);
    const cv = await appCacheVer();
    const p = { id, text, cat, nm, ed: _fbEdition(), ver: APP_VERSION + (cv ? ' ' + cv : ''), dev: _fbDev(), t: now };
    const raw = JSON.stringify(Object.assign({ v: 1, id, t: now }, await fbSeal(p)));
    mine.unshift({ id, t: now, cat, text, m: raw, st: '', stT: 0, pubT: 0 }); _fbMineSave(mine);
    appStore.set('fbName', nm);
    _fbSub(`${FB_T}/s/${id}`); _fbPub(`${FB_T}/m/${id}`, raw);
    if (ta) { ta.value = ''; _fbCount(); }
    _fbSay('보냈습니다 — 관리자만 읽을 수 있게 암호화해 남겼습니다. 고맙습니다!', 'ok');
    _fbRenderParts();
    _fbWaitReady().then(n => {
      if (n) { const L = _fbMine(), x = L.find(q => q.id === id); if (x) { x.pubT = Date.now(); _fbMineSave(L); } }
      else _fbSay('인터넷 중계에 아직 닿지 않았습니다 — 이 기기에 두었다가 다음에 앱을 열 때 다시 보냅니다', 'warn');
      _fbRenderParts();
    });
    return true;
  } catch (e) { _swallow(e); _fbSay('보내지 못했습니다 — 잠시 뒤 다시 해 주십시오', 'warn'); return false; }
  finally { fb.busy = false; }
}
// 보낸 기기가 제 의견을 다시 남긴다(12시간에 한 번 · 180일 · 정리되면 그친다) · 상태를 듣는다
async function fbRefresh(force) {
  const now = Date.now(), all = _fbMine();
  const keep = all.filter(x => now - x.t < FB_KEEP), live = keep.filter(x => x.st !== 'del');
  if (keep.length !== all.length) _fbMineSave(keep);
  const due = live.filter(x => force || now - (x.pubT || 0) > FB_REPUB);
  if (!due.length && !(fb.open && live.length)) return 0;
  live.forEach(x => _fbSub(`${FB_T}/s/${x.id}`));
  due.forEach(x => _fbPub(`${FB_T}/m/${x.id}`, x.m));
  const n = await _fbWaitReady();
  if (n && due.length) { const L = _fbMine(); due.forEach(d => { const x = L.find(q => q.id === d.id); if (x) x.pubT = Date.now(); }); _fbMineSave(L); }
  if (!fb.open) _fbLinksCloseSoon();
  return due.length;
}

// ── 관리자 — 열기 · 듣기 · 상태 바꾸기 · 내보내기 ──
async function _fbAdminGo() {
  const w = _fbWrap(), i = w.querySelector('[data-fbv="apw"]'), pw = i ? i.value : '';
  if (i) i.value = '';
  if (!pw) { _fbASay('관리자 비밀번호를 넣으십시오', 'warn'); return false; }
  if (!(window.crypto && crypto.subtle)) { _fbASay('이 주소에서는 암호를 풀 수 없습니다 — https 주소에서 여십시오', 'warn'); return false; }
  _fbASay('여는 중…', '');
  const ok = await fbAdminUnlock(pw);
  if (!ok) { _fbASay('비밀번호가 다릅니다', 'warn'); return false; }
  _fbCacheLoad(); fb.list = {};
  Object.keys(fb.raw).forEach(id => _fbDecrypt(id));
  _fbAdminListen();
  fb.drawn = ''; _fbRender();
  return true;
}
function _fbAdminListen() {
  if (!fb.adm || fb.listen) return;
  fb.listen = true; _fbSub(`${FB_T}/m/+`); _fbSub(`${FB_T}/s/+`);
}
async function fbAdminSet(id, st) {
  if (!fb.adm || !_fbId(id) || !FB_ST[st]) return false;
  const m = await _fbSign(id, st), text = JSON.stringify(m);
  _fbPub(`${FB_T}/s/${id}`, text);
  if (st === 'del') _fbPub(`${FB_T}/m/${id}`, '');   // 남겨 둔 의견을 지운다(빈 글)
  _fbStatus(id, st, m.t, text);
  return true;
}
function fbAdminLock() { fb.adm = null; fb.list = {}; fb.raw = {}; fb.sts = {}; fb.delAsk = ''; if (fb.listen) _fbLinksClose(); fb.drawn = ''; if (fb.open) _fbRender(); }   // 다시 열면 새로 이어 남겨 둔 글을 다시 받는다
const _fbTime = t => { const d = new Date(t); return isNaN(d) ? '?' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${d.toTimeString().slice(0, 5)}`; };
function _fbItems() { return Object.values(fb.list).filter(x => !x.bad).sort((a, b) => b.t - a.t); }
function fbAdminExport() {
  const L = _fbItems(); if (!L.length) return false;
  const txt = L.map(x => `[${_fbTime(x.t)}] ${x.cat} · ${x.ed} · ${x.dev} · ${x.ver}${x.nm ? ' · ' + x.nm : ''} · ${FB_ST[(fb.sts[x.id] || {}).st || ''][0]}\n${x.text}\n`).join('\n---\n\n');
  const d = new Date();
  _trkDownload(`SkyCompass-건의사항-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.txt`, '﻿' + txt, 'text/plain;charset=utf-8');
  return true;
}

// ── 화면 ──
function _fbWrap() {
  let w = document.getElementById('fb-wrap'); if (w) return w;
  w = document.createElement('div'); w.id = 'fb-wrap'; document.body.appendChild(w);
  w.addEventListener('click', e => {
    if (e.target === w) { fbClose(); return; }
    const b = e.target.closest && e.target.closest('[data-fb]'); if (!b) return;
    const k = b.dataset.fb;
    if (k === 'x') fbClose();
    else if (k === 'send') fbSend();
    else if (k.startsWith('v:')) { fb.view = k.slice(2); _fbRender(); }
    else if (k === 'ago') _fbAdminGo();
    else if (k === 'alock') fbAdminLock();
    else if (k === 'aexp') { if (!fbAdminExport()) _fbASay('내보낼 의견이 없습니다', 'warn'); }
    else if (k.startsWith('f:')) { fb.filter = k.slice(2); _fbRenderParts(); }
    else if (k.startsWith('st:')) {
      const [, st, id] = k.split(':');
      if (st === 'del' && fb.delAsk !== id) { fb.delAsk = id; _fbRenderParts(); return; }   // 지우기는 한 번 더 눌러야
      fb.delAsk = ''; fbAdminSet(id, st);
    }
  });
  w.addEventListener('input', e => { if (e.target.dataset && e.target.dataset.fbv === 'text') _fbCount(); });
  // 창 안 글쇠는 창에서 끝낸다 — 의견을 치는 동안 앱 단축키(5 · 6 CRS)나 시작 화면의 Enter · 스페이스(START)가 듣지 않게
  //   Enter(관리자 비밀번호) · Esc(닫기)
  w.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); fbClose(); }
    else if (e.key === 'Enter' && !e.isComposing && e.target.dataset && e.target.dataset.fbv === 'apw') { e.preventDefault(); _fbAdminGo(); }
  });
  ['keyup', 'keypress'].forEach(k => w.addEventListener(k, e => e.stopPropagation()));
  return w;
}
function fbOpen(view) {
  const w = _fbWrap(); fb.open = true; if (view === 'write' || view === 'admin') fb.view = view;
  w.style.display = 'flex'; fb.drawn = ''; _fbRender();
  fbRefresh(false).catch(_swallow); if (fb.adm) _fbAdminListen();
  setTimeout(() => { const t = w.querySelector(fb.view === 'admin' ? '[data-fbv="apw"]' : '[data-fbv="text"]'); if (t) try { t.focus({ preventScroll: true }); } catch (e) { _swallow(e); } }, 50);
}
function fbIsOpen() { return fb.open; }
function fbClose() {
  const w = document.getElementById('fb-wrap'); if (w) w.style.display = 'none';
  fb.open = false; fb.delAsk = '';
  if (fb.adm) fbAdminLock();   // 관리자는 창을 닫으면 잠근다(같이 쓰는 기기)
  _fbLinksCloseSoon();
}
// 보낸 글 · 상태가 나갈 짬을 두고 끊는다(이어지기를 8초까지 기다린 뒤 3초)
function _fbLinksCloseSoon() {
  if (!fb.links.length) return;
  _fbWaitReady(8000).then(() => setTimeout(() => { if (!fb.open) _fbLinksClose(); }, 3000));
}
function _fbSay(t, kind) { const e = document.querySelector('#fb-wrap [data-fbv="msg"]'); if (e) { e.textContent = t; e.className = 'fb-msg ' + (kind || ''); } }
function _fbASay(t, kind) { const e = document.querySelector('#fb-wrap [data-fbv="amsg"]'); if (e) { e.textContent = t; e.className = 'fb-msg ' + (kind || ''); } }
function _fbCount() { const w = _fbWrap(), t = w.querySelector('[data-fbv="text"]'), c = w.querySelector('[data-fbv="cnt"]'); if (t && c) c.textContent = `${t.value.length} / ${FB_MAX}`; }
function _fbMineHtml() {
  const L = _fbMine(); if (!L.length) return '<div class="fb-none">아직 보낸 의견이 없습니다</div>';
  return L.slice(0, 20).map(x => { const s = FB_ST[x.st || ''] || FB_ST['']; return `<div class="fb-item"><div class="fb-meta">${_fbTime(x.t)} · ${escHtml(x.cat)} · <b class="fb-st st-${x.st || 'new'}">${s[1]} ${s[0]}</b>${x.pubT ? '' : ' · ⏳ 아직 못 보냄(다음에 다시)'}</div><div class="fb-text">${escHtml(x.text)}</div></div>`; }).join('');
}
function _fbAdminHtml() {
  const L = _fbItems(), st = x => (fb.sts[x.id] || {}).st || '';
  const n = { all: L.length, new: L.filter(x => !st(x)).length, read: L.filter(x => st(x) === 'read').length, done: L.filter(x => st(x) === 'done').length };
  const show = L.filter(x => fb.filter === 'all' || (fb.filter === 'new' ? !st(x) : st(x) === fb.filter));
  const tabs = [['all', '전체'], ['new', '🆕 새 의견'], ['read', '👀 읽음'], ['done', '✅ 반영']].map(([k, t]) => `<button type="button" class="fb-btn${fb.filter === k ? ' on' : ''}" data-fb="f:${k}">${t} ${n[k]}</button>`).join('');
  const items = show.length ? show.map(x => {
    const s = st(x), lab = FB_ST[s] || FB_ST[''];
    return `<div class="fb-item${s ? '' : ' new'}"><div class="fb-meta">${_fbTime(x.t)} · <b>${escHtml(x.cat)}</b> · ${escHtml(x.ed)} · ${escHtml(x.dev)} · ${escHtml(x.ver)}${x.nm ? ` · 👤 ${escHtml(x.nm)}` : ''} · <span class="fb-st st-${s || 'new'}">${s ? lab[1] + ' ' + lab[0] : '🆕 새 의견'}</span></div>
      <div class="fb-text">${escHtml(x.text)}</div>
      <div class="fb-acts"><button type="button" class="fb-btn" data-fb="st:read:${x.id}">👀 읽음</button><button type="button" class="fb-btn" data-fb="st:done:${x.id}">✅ 반영</button><button type="button" class="fb-btn fb-del" data-fb="st:del:${x.id}">${fb.delAsk === x.id ? '한 번 더 누르면 지웁니다' : '🗂 정리(지우기)'}</button></div></div>`;
  }).join('') : `<div class="fb-none">${L.length ? '이 분류의 의견이 없습니다' : '아직 받은 의견이 없습니다 — 열어 둔 동안 새 의견이 오면 바로 보입니다'}</div>`;
  return `<div class="fb-tools">${tabs}<span class="fb-sp"></span><button type="button" class="fb-btn" data-fb="aexp">⬇ 내보내기</button><button type="button" class="fb-btn" data-fb="alock">🔒 잠그기</button></div><div class="fb-list">${items}</div>`;
}
function _fbRender() {
  const w = _fbWrap();
  if (fb.drawn !== fb.view + (fb.adm ? '+' : '')) {
    fb.drawn = fb.view + (fb.adm ? '+' : '');
    const tab = (k, t) => `<button type="button" class="fb-tab${fb.view === k ? ' on' : ''}" data-fb="v:${k}">${t}</button>`;
    const nm = escHtml(appStore.get('fbName', '') || '');
    const body = fb.view === 'admin'
      ? (fb.adm ? `<div data-fbv="alist">${_fbAdminHtml()}</div><div class="fb-msg" data-fbv="amsg"></div>`
        : `<div class="fb-note">관리자만 — 받은 의견은 관리자 비밀번호로만 풀립니다.</div>
          <div class="fb-row"><input type="password" data-fbv="apw" maxlength="64" autocomplete="off" spellcheck="false" placeholder="관리자 비밀번호"><button type="button" class="fb-btn fb-go" data-fb="ago">열기</button></div>
          <div class="fb-msg" data-fbv="amsg"></div>`)
      : `<div class="fb-note">SkyCompass 를 더 좋게 만들 의견을 적어 주십시오 — 불편한 점 · 고장 · 바라는 기능 무엇이든 좋습니다. 적은 글은 관리자만 읽을 수 있게 암호화해 공개 중계로 보냅니다(위치는 담지 않습니다).</div>
        <div class="fb-row"><label>분류 <select data-fbv="cat">${FB_CATS.map(c => `<option>${c}</option>`).join('')}</select></label><input type="text" data-fbv="nm" maxlength="40" value="${nm}" placeholder="이름 · 연락처(적지 않아도 됩니다)"></div>
        <textarea data-fbv="text" maxlength="${FB_MAX}" rows="7" placeholder="예) 지도에서 … 할 때 … 되면 좋겠습니다"></textarea>
        <div class="fb-row"><span class="fb-cnt" data-fbv="cnt">0 / ${FB_MAX}</span><span class="fb-sp"></span><button type="button" class="fb-btn fb-go" data-fb="send">📨 보내기</button></div>
        <div class="fb-msg" data-fbv="msg"></div>
        <div class="fb-sub">내가 보낸 의견 <i>(이 기기)</i></div><div class="fb-list" data-fbv="mine">${_fbMineHtml()}</div>`;
    w.innerHTML = `<div class="fb-box" role="dialog" aria-modal="true" aria-label="건의사항"><div class="fb-head"><b>💡 건의사항</b><span class="fb-sp"></span><button type="button" class="fb-btn" data-fb="x" title="닫기">✕</button></div>
      <div class="fb-tabs">${tab('write', '✍ 의견 쓰기')}${tab('admin', '🔑 관리자')}</div>${body}</div>`;
    return;
  }
  _fbRenderParts();
}
let _fbRT = 0;
function _fbRenderParts() {
  if (!fb.open) return;
  clearTimeout(_fbRT);
  _fbRT = setTimeout(() => {
    const w = document.getElementById('fb-wrap'); if (!w) return;
    const a = w.querySelector('[data-fbv="mine"]'); if (a) a.innerHTML = _fbMineHtml();
    const b = w.querySelector('[data-fbv="alist"]'); if (b) b.innerHTML = _fbAdminHtml();
  }, 30);
}

// 여는 단추(시작 화면 · 설정 → 앱 · 사용 안내)는 data-act="feedbackOpen" · 앱을 열고 10초 뒤 내 의견 다시 남기기
appRegister({ feedbackOpen: () => fbOpen('write') });
setTimeout(() => { fbRefresh(false).catch(_swallow); }, 10000);
