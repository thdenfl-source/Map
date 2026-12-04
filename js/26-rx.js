// ══════════════════════════════════════════════════════════════════
//  26-rx — 수신기 연동(ADS-B · AIS) · 주변 선박(AIS) · 통합 교통 목록
// ══════════════════════════════════════════════════════════════════
// 들어오는 길
//   · USB 수신기(Web Serial — 크롬 · 엣지): GDL90(ADS-B 수신기 — 0x7E 틀) 과 NMEA AIS(!AIVDM — dAISy 등)
//     를 한 줄에서 함께 알아본다. 항공기는 20-traffic 의 ADS-B 표시 · 경고에 그대로 섞인다(수신기 우선).
//   · 인터넷 AIS: Open Waters(ais.openwaters.io — 키 없이 쓰는 열린 AIS 망, aisstream.io 와 같은 꼴의 스트림).
//     둘레 약 30NM 상자만 받는다(규약은 aiscast 소스로 확인). aisstream.io 는 브라우저 직접 연결을 막고 새 키도 막아 뺐다.
//   · 인터넷 ADS-B: 20-traffic(adsb.lol → airplanes.live) 그대로.
// 못 하는 것: Wi-Fi 수신기(Stratux · SkyEcho · pingStation)는 GDL90 을 UDP 로 뿌리는데, 웹앱(브라우저)은
//   UDP 를 받을 수 없고 https 페이지에서 장치의 ws:// 주소로도 붙지 못한다 — 설치형(네이티브) 앱이 있어야 한다.
// 모두 참고용 — 보는 눈과 관제를 대신하지 않는다.

const RX_BAUDS = { ais: 38400, gdl90: 115200 };
const AIS_STALE_MS = 15 * 60e3, AIS_BOX_DEG = 0.5, AIS_RESUB_NM = 10, AIS_VEC_MIN = 6;
const RX_AC_STALE_MS = 30e3;
const RX = { port: null, reader: null, kind: '', baud: 0, bytes: 0, gdl: 0, nmea: 0, bad: 0, err: '', t: 0, ownHex: '' };
const VESSELS = new Map();                   // mmsi → { mmsi, name, type, lat, lon, sog, cog, hdg, t, src }
const RX_AC = new Map();                     // hex → 20-traffic 의 항공기 꼴 + t
let aisOn = (() => { try { return localStorage.getItem('aisOn') === '1'; } catch (e) { return false; } })();
let _aisLayer = null;

// ══════════════════════════════════════════════════════════════════
//  GDL90 — 0x7E 틀 · 0x7D 이스케이프 · CRC-CCITT(낮은 바이트 먼저)
// ══════════════════════════════════════════════════════════════════
const _GDL_CRC = (() => { const t = new Uint16Array(256); for (let i = 0; i < 256; i++) { let c = i << 8; for (let b = 0; b < 8; b++) c = ((c << 1) ^ (c & 0x8000 ? 0x1021 : 0)) & 0xffff; t[i] = c; } return t; })();
function gdl90Crc(bytes) { let c = 0; for (const b of bytes) c = (_GDL_CRC[c >> 8] ^ ((c << 8) & 0xffff) ^ b) & 0xffff; return c; }
const _s24 = v => (v & 0x800000 ? v - 0x1000000 : v);
// 교통 보고(20) · 자기 보고(10) → { hex, cs, lat, lon, alt, gs, trk, vs, gnd, own }
function gdl90Traffic(m) {
  if (!m || m.length < 28 || (m[0] !== 20 && m[0] !== 10)) return null;
  const hex = ((m[2] << 16) | (m[3] << 8) | m[4]).toString(16).padStart(6, '0');
  const lat = _s24((m[5] << 16) | (m[6] << 8) | m[7]) * 180 / 0x800000;
  const lon = _s24((m[8] << 16) | (m[9] << 8) | m[10]) * 180 / 0x800000;
  const altRaw = (m[11] << 4) | (m[12] >> 4), misc = m[12] & 0x0f;
  const hv = (m[14] << 4) | (m[15] >> 4);
  let vv = ((m[15] & 0x0f) << 8) | m[16]; if (vv & 0x800) vv -= 0x1000;
  const cs = String.fromCharCode(...m.slice(19, 27)).replace(/[^\x20-\x7e]/g, '').trim();
  if (lat === 0 && lon === 0) return null;     // 위치 없음
  // GDL90 의 높이는 기압고도(1013.25hPa 기준)다 — 내 GPS 해면 고도와 견줄 수 있게 QNH 로 고친다(20-traffic tfcAltMsl)
  const pa = altRaw === 0xfff ? null : altRaw * 25 - 1000;
  const am = pa != null && typeof tfcAltMsl === 'function' ? tfcAltMsl(pa, NaN) : { alt: pa, src: pa != null ? 'baro' : '' };
  return { hex, cs: cs || hex, lat, lon, alt: am.alt, altSrc: am.src,
    gs: hv === 0xfff ? null : hv, trk: m[17] * 360 / 256, vs: vv === -2048 ? 0 : vv * 64, gnd: !(misc & 0x08),
    type: '', reg: '', age: 0, own: m[0] === 10 };
}
const _gdl = { buf: [], esc: false, inFrame: false };
function _gdlByte(b) {
  if (b === 0x7e) {
    if (_gdl.inFrame && _gdl.buf.length >= 3) _gdlFrame(Uint8Array.from(_gdl.buf));
    _gdl.buf = []; _gdl.esc = false; _gdl.inFrame = true; return;
  }
  if (!_gdl.inFrame) return;
  if (b === 0x7d) { _gdl.esc = true; return; }
  _gdl.buf.push(_gdl.esc ? b ^ 0x20 : b); _gdl.esc = false;
  if (_gdl.buf.length > 600) { _gdl.buf = []; _gdl.inFrame = false; }
}
function _gdlFrame(f) {
  const body = f.subarray(0, f.length - 2), crc = f[f.length - 2] | (f[f.length - 1] << 8);
  if (gdl90Crc(body) !== crc) { RX.bad++; return; }
  RX.gdl++; RX.t = Date.now();
  const a = gdl90Traffic(body);
  if (!a) return;
  if (a.own) { RX.ownHex = a.hex; RX_AC.delete(a.hex); return; }
  if (a.hex === RX.ownHex || a.hex === (typeof adsbOwnHex !== 'undefined' ? adsbOwnHex : '')) return;
  a.t = Date.now(); a.src = '수신기'; RX_AC.set(a.hex, a);
}

// ══════════════════════════════════════════════════════════════════
//  NMEA AIS(!AIVDM · !AIVDO) — 여러 조각 이어 붙이기 · 6비트 풀기
// ══════════════════════════════════════════════════════════════════
function nmeaChecksumOk(line) {
  const m = /^[!$]([^*]*)\*([0-9A-Fa-f]{2})\s*$/.exec(line);
  if (!m) return false;
  let c = 0; for (const ch of m[1]) c ^= ch.charCodeAt(0);
  return c === parseInt(m[2], 16);
}
function _ais6(payload) {
  const bits = [];
  for (const ch of payload) { let v = ch.charCodeAt(0) - 48; if (v > 40) v -= 8; for (let i = 5; i >= 0; i--) bits.push((v >> i) & 1); }
  return bits;
}
const _aisU = (b, s, n) => { let v = 0; for (let i = s; i < s + n; i++) v = v * 2 + (b[i] || 0); return v; };
const _aisI = (b, s, n) => { const v = _aisU(b, s, n); return b[s] ? v - 2 ** n : v; };
const _aisT = (b, s, n) => { let o = ''; for (let i = 0; i < n; i++) { const v = _aisU(b, s + i * 6, 6); o += String.fromCharCode(v < 32 ? v + 64 : v); } return o.replace(/@.*$/, '').trim(); };
// 한 메시지(이어 붙인 6비트) → { mmsi, lat?, lon?, sog?, cog?, hdg?, name?, type?, own? }
function aisDecode(payload) {
  const b = _ais6(payload), t = _aisU(b, 0, 6), mmsi = _aisU(b, 8, 30);
  const pos = (sogS, lonS, latS, cogS, hdgS) => {
    const sog = _aisU(b, sogS, 10), lon = _aisI(b, lonS, 28) / 600000, lat = _aisI(b, latS, 27) / 600000, cog = _aisU(b, cogS, 12), hdg = _aisU(b, hdgS, 9);
    return { lat: Math.abs(lat) > 90 ? null : lat, lon: Math.abs(lon) > 180 ? null : lon, sog: sog === 1023 ? null : sog / 10, cog: cog >= 3600 ? null : cog / 10, hdg: hdg === 511 ? null : hdg };
  };
  if (t >= 1 && t <= 3) return Object.assign({ t, mmsi }, pos(50, 61, 89, 116, 128));
  if (t === 18) return Object.assign({ t, mmsi }, pos(46, 57, 85, 112, 124));
  if (t === 19) return Object.assign({ t, mmsi, name: _aisT(b, 143, 20), type: _aisU(b, 263, 8) }, pos(46, 57, 85, 112, 124));
  if (t === 5) return { t, mmsi, name: _aisT(b, 112, 20), type: _aisU(b, 232, 8) };
  if (t === 24) return _aisU(b, 38, 2) === 0 ? { t, mmsi, name: _aisT(b, 40, 20) } : { t, mmsi, type: _aisU(b, 40, 8) };
  return { t, mmsi };
}
const _aisFrag = new Map();
function nmeaLine(line, src) {
  line = String(line).trim();
  if (!/^!AIVD[MO],/.test(line) || !nmeaChecksumOk(line)) { if (/^[!$]/.test(line)) RX.bad += nmeaChecksumOk(line) ? 0 : 1; return null; }
  if (!src) { RX.nmea++; RX.t = Date.now(); }
  const f = line.split('*')[0].split(','), n = +f[1], k = +f[2], seq = f[3] || '', payload = f[5] || '', own = f[0] === '!AIVDO';
  let full = payload;
  if (n > 1) {
    const key = seq + '|' + f[4];
    const g = _aisFrag.get(key) || { n, parts: [], t: Date.now() };
    g.parts[k - 1] = payload; _aisFrag.set(key, g);
    if (g.parts.filter(Boolean).length < n) return null;
    _aisFrag.delete(key); full = g.parts.join('');
  }
  const d = aisDecode(full);
  if (!own) aisUpsert(d, src || '수신기');
  return d;
}
function aisUpsert(d, src) {
  if (!d || !d.mmsi) return null;
  const v = VESSELS.get(d.mmsi) || { mmsi: d.mmsi, name: '', type: 0 };
  ['name', 'type'].forEach(k => { if (d[k]) v[k] = d[k]; });
  if (d.lat != null && d.lon != null) {
    Object.assign(v, { lat: d.lat, lon: d.lon, sog: d.sog, cog: d.cog, hdg: d.hdg, t: Date.now(), src });
  }
  VESSELS.set(d.mmsi, v);
  return v;
}
// 받은 바이트 — GDL90 과 NMEA 를 함께 본다(둘 중 맞는 쪽만 남는다)
let _nmeaBuf = '';
function rxFeed(bytes) {
  RX.bytes += bytes.length;
  for (const b of bytes) {
    _gdlByte(b);
    if (b === 10 || b === 13) { if (_nmeaBuf) nmeaLine(_nmeaBuf); _nmeaBuf = ''; }
    // '!' · '$' 는 NMEA 문장의 첫 글자 — 앞에 남은 것(GDL90 이진 바이트 중 글자로 보이는 것 등)은 버리고 새로 시작한다
    else if (b === 0x21 || b === 0x24) _nmeaBuf = String.fromCharCode(b);
    else if (b >= 32 && b < 127) { _nmeaBuf += String.fromCharCode(b); if (_nmeaBuf.length > 200) _nmeaBuf = ''; }
  }
  for (const [k, g] of _aisFrag) if (Date.now() - g.t > 10000) _aisFrag.delete(k);
}

// ══════════════════════════════════════════════════════════════════
//  USB 수신기(Web Serial)
// ══════════════════════════════════════════════════════════════════
const rxSerialOk = () => typeof navigator !== 'undefined' && !!navigator.serial;
async function rxConnect(kind) {
  if (!rxSerialOk()) { uiAlert('이 브라우저는 USB 장치(Web Serial)를 열 수 없습니다.\nPC · 맥의 크롬 · 엣지에서 열어 주세요. 휴대폰은 기종 · 크롬 버전에 따라 됩니다.'); return false; }
  const baud = kind === 'other' ? Math.round(+(await uiPrompt('통신 속도(baud)', '9600')) || 0) : RX_BAUDS[kind] || 38400;
  if (!(baud >= 1200 && baud <= 921600)) return false;
  let port;
  try { port = await navigator.serial.requestPort(); } catch (e) { return false; }    // 고르지 않고 닫음
  try { await port.open({ baudRate: baud }); } catch (e) { uiAlert('장치를 열지 못했습니다 — 다른 앱이 쓰고 있거나 속도가 맞지 않습니다.'); return false; }
  await rxDisconnect(true);
  Object.assign(RX, { port, kind, baud, bytes: 0, gdl: 0, nmea: 0, bad: 0, err: '', t: Date.now() });
  if (kind === 'ais' && !aisOn) aisToggle(true);
  if (kind === 'gdl90' && typeof adsbOn !== 'undefined' && !adsbOn) adsbToggle(true);
  uiToast(`수신기 연결 — ${baud}bps`);
  _rxRead(port);
  _rxSheetRefresh();
  return true;
}
async function _rxRead(port) {
  while (port.readable && RX.port === port) {
    const reader = port.readable.getReader(); RX.reader = reader;
    try { for (;;) { const { value, done } = await reader.read(); if (done) break; if (value) rxFeed(value); } }
    catch (e) { RX.err = '읽기 오류 — 선을 확인하세요'; break; }
    finally { try { reader.releaseLock(); } catch (e) { _swallow(e); } }
  }
}
async function rxDisconnect(quiet) {
  const p = RX.port; if (!p) return;
  RX.port = null;
  try { if (RX.reader) await RX.reader.cancel(); } catch (e) { _swallow(e); }
  try { await p.close(); } catch (e) { _swallow(e); }
  RX.reader = null;
  if (!quiet) { uiToast('수신기 연결을 끊었습니다'); _rxSheetRefresh(); }
}
try { navigator.serial && navigator.serial.addEventListener('disconnect', e => { if (e.target === RX.port) { RX.port = null; uiToast('수신기가 빠졌습니다', 'warn'); _rxSheetRefresh(); } }); } catch (e) { _swallow(e); }
const rxLive = () => !!RX.port && Date.now() - RX.t < 15000;

// 20-traffic 에 섞이는 수신기 항공기(30초 안에 받은 것)
function rxAircraft() {
  const now = Date.now(), out = [];
  RX_AC.forEach((a, k) => { if (now - a.t > RX_AC_STALE_MS) RX_AC.delete(k); else out.push(Object.assign({}, a, { age: (now - a.t) / 1000 })); });
  return out;
}
if (typeof adsbExtra !== 'undefined') adsbExtra = rxAircraft;
// 수신기가 살아 있으면 1초마다 지도 · 경고를 갱신한다(인터넷 10초를 기다리지 않는다)
appEvery('rxTraffic', 1000, () => {
  if (!RX.port || typeof adsbOn === 'undefined' || !adsbOn || !RX_AC.size) return;
  try { _adsbDraw(); trafficAlertsCheck(); } catch (e) { _swallow(e); }
});

// ══════════════════════════════════════════════════════════════════
//  인터넷 AIS — Open Waters(aiscast · 키 없음 · 열린 수신망)
// ══════════════════════════════════════════════════════════════════
// 규약(aiscast 소스 server/stream.go 로 확인):
//   wss://ais.openwaters.io/v1/stream — 어느 출처(Origin)든 받는다. 키 없이 구독:
//     → { type:'subscribe', bbox:[[남,서,북,동]], snapshot:true }   (새 구독은 앞 구독을 바꾼다)
//     ← { type:'welcome', limits:{…} } · { type:'error', error } ·
//       { type:'event', time, source, license, attribution, station, nmea:[…], mmsi, msg_type, lat, lon,
//         message:{ Sog, Cog, TrueHeading, Name, Type, ReportA:{Name}, ReportB:{ShipType} … }, synthesized }
//   익명 한도: 주소당 동시 2개 · 초당 20건 · 구독 면적 100제곱도 · 다시 붙기 분당 20번.
// 자료는 출처마다 조건이 있다 — 각 사건의 attribution(출처 표기)을 반드시 보여야 한다(README 'Licensing and attribution').
const AIS_WS = 'wss://ais.openwaters.io/v1/stream';
const AIS_SRC = 'Open Waters';
const AIS_ATTR = new Map();          // 출처(source) → 표기 글
const AISS = { ws: null, box: null, err: '', n: 0, t: 0, retry: 0, timer: 0, wait: 0, limits: null };
function aisBox(lat, lon) { const d = AIS_BOX_DEG, e = d / Math.max(0.3, Math.cos(lat * D2R)); return [[lat - d, lon - e], [lat + d, lon + e]]; }
function aisSubMsg(lat, lon) { const b = aisBox(lat, lon); return { type: 'subscribe', bbox: [[b[0][0], b[0][1], b[1][0], b[1][1]]], snapshot: true }; }
const _owNum = (v, bad) => (v == null || !Number.isFinite(+v) || +v >= bad ? null : +v);
const _owTxt = v => String(v || '').replace(/@+/g, '').trim();
// 사건 하나 → 선박(못 쓰면 null). 풀어 둔 message 를 먼저 — 되살린 사건(snapshot)에는 원문이 없다
function aisEvent(m) {
  if (!m || m.type !== 'event' || !+m.mmsi) return null;
  const P = m.message || {}, mmsi = +m.mmsi;
  if (m.attribution) AIS_ATTR.set(m.source || '', String(m.attribution));
  const d = { mmsi };
  const name = _owTxt(P.Name || (P.ReportA && P.ReportA.Valid !== false && P.ReportA.Name));
  const type = +(P.Type || (P.ReportB && P.ReportB.ShipType)) || 0;
  if (name) d.name = name;
  if (type) d.type = type;
  const lat = m.lat != null ? +m.lat : P.Latitude != null ? +P.Latitude : null, lon = m.lon != null ? +m.lon : P.Longitude != null ? +P.Longitude : null;
  if (lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) Object.assign(d, { lat, lon, sog: _owNum(P.Sog, 102.3), cog: _owNum(P.Cog, 360), hdg: _owNum(P.TrueHeading, 360) });
  if (d.lat == null && !d.name && !d.type && Array.isArray(m.nmea) && m.nmea.length) {      // 풀어 둔 값이 비었으면 원문으로
    let v = null; m.nmea.forEach(r => { const x = nmeaLine(r, AIS_SRC); if (x && x.mmsi === mmsi) v = VESSELS.get(mmsi); });
    if (v) { v.attr = m.attribution || v.attr; return v; }
  }
  const v = aisUpsert(d, AIS_SRC);
  if (v) v.attr = m.attribution || v.attr;
  return v;
}
// 보이는 출처 표기 — 지금 지도에 있는 배들의 출처만
function aisAttribution() {
  const seen = new Set(); aisList().forEach(v => { if (v.src === AIS_SRC && v.attr) seen.add(v.attr); });
  return [...seen];
}
function aisStreamConnect() {
  if (!aisOn || AISS.ws || appHidden() || navigator.onLine === false || rxLive()) return;
  let ws;
  try { ws = new WebSocket(AIS_WS); } catch (e) { AISS.err = '연결 못 함'; return; }
  AISS.ws = ws; AISS.box = [S.lat, S.lon];
  ws.onopen = () => { AISS.retry = 0; AISS.err = ''; _aisSubscribe(); };
  ws.onmessage = ev => {
    const handle = txt => {
      let m = null; try { m = JSON.parse(txt); } catch (e) { return; }
      if (!m) return;
      if (m.type === 'welcome') { AISS.limits = m.limits || null; return; }
      if (m.type === 'error') { AISS.err = String(m.error || '오류').slice(0, 120); return; }
      if (aisEvent(m)) { AISS.n++; AISS.t = Date.now(); if (AISS.wait) { clearTimeout(AISS.wait); AISS.wait = 0; } }
    };
    if (typeof ev.data === 'string') handle(ev.data); else if (ev.data && ev.data.text) ev.data.text().then(handle);
  };
  ws.onclose = ev => {
    if (AISS.ws === ws) AISS.ws = null;
    clearTimeout(AISS.wait); AISS.wait = 0;
    if (ev && ev.reason) AISS.err = String(ev.reason).slice(0, 120);
    if (!aisOn) return;
    // 다시 붙기는 분당 20번까지 — 4초 · 8초 … 2분으로 늦춘다
    AISS.retry = Math.min(AISS.retry + 1, 5);
    clearTimeout(AISS.timer); AISS.timer = setTimeout(aisStreamConnect, 2000 * 2 ** AISS.retry);
  };
  ws.onerror = () => { AISS.err = AISS.err || '연결 오류 — 인터넷을 확인하세요'; };
}
function _aisSubscribe() {
  if (!AISS.ws || AISS.ws.readyState !== 1) return;
  AISS.box = [S.lat, S.lon];
  AISS.ws.send(JSON.stringify(aisSubMsg(S.lat, S.lon)));
  const ws = AISS.ws;
  clearTimeout(AISS.wait);
  AISS.wait = AISS.n ? 0 : setTimeout(() => { AISS.wait = 0; if (!AISS.n && AISS.ws === ws && !AISS.err) AISS.err = '둘레에서 받은 배가 아직 없습니다 — 바다에서 멀거나 수신국이 닿지 않는 곳일 수 있습니다'; }, 20000);
}
function aisStreamClose() { clearTimeout(AISS.timer); clearTimeout(AISS.wait); AISS.wait = 0; const w = AISS.ws; AISS.ws = null; try { if (w) w.close(); } catch (e) { _swallow(e); } }
appEvery('aisStream', 5000, () => {
  if (!aisOn || appHidden() || rxLive()) { if (AISS.ws && (appHidden() || rxLive())) aisStreamClose(); return; }
  if (!AISS.ws) return aisStreamConnect();
  if (AISS.box && distance(AISS.box[0], AISS.box[1], S.lat, S.lon) > AIS_RESUB_NM) _aisSubscribe();   // 움직이면 상자를 다시
});

// ══════════════════════════════════════════════════════════════════
//  선박 그리기 · 목록
// ══════════════════════════════════════════════════════════════════
// 선종(AIS 형식 번호) → 이름 · 색
function aisKind(t) {
  t = +t || 0;
  if (t === 30) return ['어선', '#ffab40'];
  if (t === 36 || t === 37) return ['요트 · 레저', '#ce93d8'];
  if (t === 51) return ['수색구조', '#ff5252'];
  if (t === 35) return ['군함', '#90a4ae'];
  if (t === 31 || t === 32 || t === 52) return ['예인선', '#ffd54f'];
  if (t >= 40 && t <= 49) return ['고속선', '#4dd0e1'];
  if (t >= 60 && t <= 69) return ['여객선', '#40c4ff'];
  if (t >= 70 && t <= 79) return ['화물선', '#69f0ae'];
  if (t >= 80 && t <= 89) return ['유조선', '#ff8a80'];
  return ['선박', '#b0bec5'];
}
function aisList() {
  const now = Date.now(), out = [];
  VESSELS.forEach((v, k) => { if (v.t && now - v.t > AIS_STALE_MS) VESSELS.delete(k); else if (v.lat != null) out.push(v); });
  return out;
}
const aisCount = () => aisList().length;
function _aisIcon(v, label = true) {
  const [, col] = aisKind(v.type), rot = v.hdg != null ? v.hdg : v.cog != null ? v.cog : 0, moving = (v.sog || 0) >= 0.5;
  return L.divIcon({ className: 'ais-ic', iconSize: [24, 24], iconAnchor: [12, 12],
    html: `<svg viewBox="0 0 24 24" width="20" height="20" style="transform:rotate(${moving ? rot : 0}deg)">` +
      (moving ? `<path d="M12 2c3 3 4 7 4 11v8H8v-8c0-4 1-8 4-11z" fill="${col}" stroke="#000" stroke-width="1.2"/>`
              : `<circle cx="12" cy="12" r="5" fill="${col}" stroke="#000" stroke-width="1.2"/>`) + `</svg>` +
      (label ? `<span class="ais-l" style="color:${col}">${escHtml(v.name || v.mmsi)}${moving ? `<br>${v.sog.toFixed(0)}kt` : ''}</span>` : '') });
}
// 선박도 MMSI 마다 기호 하나를 두고 옮긴다 — 가까운 AIS_FULL_MAX 척만 기호, 나머지는 캔버스 점
const AIS_FULL_MAX = 80, AIS_LABEL_MAX = 30;
const _aisMk = new Map();           // mmsi → { m, v(진행 벡터), sig }
let _aisDots = null, _aisCanvas = null;
function _aisPopup(v, d, brg) {
  const [kname] = aisKind(v.type);
  return `<b>${escHtml(v.name || '이름 모름')}</b> · ${kname}<br>MMSI ${v.mmsi}<br>` +
    `${v.sog != null ? v.sog.toFixed(1) + 'kt' : '속도 모름'}${v.cog != null ? ' · 침로 ' + Math.round(v.cog) + '°' : ''}${v.hdg != null ? ' · 선수 ' + v.hdg + '°' : ''}<br>` +
    `내 위치에서 ${Math.round(brg)}° ${d.toFixed(1)}NM<br><small>${escHtml(v.src)} · ${Math.round((Date.now() - v.t) / 60000)}분 전 · 참고용</small>` +
    (v.attr ? `<br><small class="ais-attr">${escHtml(v.attr)}</small>` : '');
}
function _aisDraw() {
  if (typeof leafMap === 'undefined') return;
  if (!_aisLayer) _aisLayer = L.layerGroup().addTo(leafMap);
  try { _adsbTag(); } catch (e) { _swallow(e); }      // 교통 칩(선박 수 포함)
  if (!aisOn) { _aisLayer.clearLayers(); _aisMk.clear(); if (_aisDots) _aisDots.clearLayers(); return; }
  const rows = aisList().map(v => ({ v, d: distance(S.lat, S.lon, v.lat, v.lon) })).sort((a, b) => a.d - b.d);
  const far = leafMap.getZoom() < TFC_LABEL_ZOOM, keep = new Set();
  rows.slice(0, AIS_FULL_MAX).forEach(({ v, d }, i) => {
    const brg = bearing(S.lat, S.lon, v.lat, v.lon), moving = (v.sog || 0) >= 0.5 && v.cog != null;
    const label = !far && i < AIS_LABEL_MAX;
    const sig = `${v.type}|${Math.round(v.hdg != null ? v.hdg : v.cog || 0)}|${(v.sog || 0).toFixed(0)}|${v.name}|${label}`;
    let e = _aisMk.get(v.mmsi);
    if (!e) { e = { m: L.marker([v.lat, v.lon], { icon: _aisIcon(v, label), keyboard: false, zIndexOffset: 350 }).bindPopup('').addTo(_aisLayer), sig }; _aisMk.set(v.mmsi, e); }
    else { e.m.setLatLng([v.lat, v.lon]); if (e.sig !== sig) { e.m.setIcon(_aisIcon(v, label)); e.sig = sig; } }
    e.m.setPopupContent(_aisPopup(v, d, brg));
    // 진행 벡터(AIS_VEC_MIN 분 뒤 자리)
    if (moving) {
      const p = destPoint(v.lat, v.lon, v.cog, v.sog * AIS_VEC_MIN / 60);
      if (e.v) e.v.setLatLngs([[v.lat, v.lon], p]);
      else e.v = L.polyline([[v.lat, v.lon], p], { color: aisKind(v.type)[1], weight: 1.5, opacity: 0.8, dashArray: '4 4', interactive: false }).addTo(_aisLayer);
    } else if (e.v) { _aisLayer.removeLayer(e.v); e.v = null; }
    keep.add(v.mmsi);
  });
  _aisMk.forEach((e, k) => { if (!keep.has(k)) { _aisLayer.removeLayer(e.m); if (e.v) _aisLayer.removeLayer(e.v); _aisMk.delete(k); } });
  const rest = rows.slice(AIS_FULL_MAX);
  if (!rest.length) { if (_aisDots) _aisDots.clearLayers(); return; }
  if (!_aisCanvas) _aisCanvas = L.canvas({ padding: 0.2 });
  if (_aisDots) _aisDots.clearLayers(); else _aisDots = L.layerGroup().addTo(leafMap);
  rest.forEach(({ v }) => L.circleMarker([v.lat, v.lon], { renderer: _aisCanvas, radius: 2.5, weight: 0, fillColor: aisKind(v.type)[1], fillOpacity: 0.8, interactive: false }).addTo(_aisDots));
}
appEvery('aisDraw', 5000, () => { if (aisOn) _aisDraw(); }, { visual: true });

function aisToggle(on) {
  aisOn = typeof on === 'boolean' ? on : !aisOn;
  try { localStorage.setItem('aisOn', aisOn ? '1' : '0'); } catch (e) { _swallow(e); }
  if (aisOn) {
    if (!RX.port) uiToast('주변 선박 — 인터넷(Open Waters, 열린 수신망)으로 받습니다. 바다 · 수신국에 따라 비어 있을 수 있어요(USB AIS 수신기가 가장 확실)', '', 6000);
    aisStreamConnect();
  } else aisStreamClose();
  _aisDraw();
  try { _lyPanelSync(); } catch (e) { _swallow(e); }
}
// 지도 오른쪽 아래 교통 칩에 선박 수를 덧붙이고, 누르면 통합 목록
function _rxTagSync() {
  const el = document.getElementById('tfc-tag');
  if (!el) return;
  el.setAttribute('data-act', 'trafficListOpen');
  let s = el.querySelector('.ais-n');
  if (!aisOn) { if (s) s.remove(); return; }
  if (!s) { s = document.createElement('span'); s.className = 'ais-n'; el.appendChild(s); }
  s.textContent = `${typeof adsbOn !== 'undefined' && adsbOn ? ' · ' : ' '}선박 ${aisCount()}척`;
}
function trafficListOpen() {
  const rows = [];
  const ac = typeof adsbList === 'function' ? adsbList() : [];
  ac.forEach(a => { const r = trafficRel(a, S.lat, S.lon, S.alt); rows.push({ d: r.d, html:
    `<div class="tl-row ${r.lv}"><span class="tl-k" style="color:#4fc3f7">✈</span><b>${escHtml(a.cs || a.hex)}</b>` +
    `<span>${Math.round(r.brg)}° ${r.d.toFixed(1)}NM${r.dAlt != null ? ` · ${r.dAlt >= 0 ? '+' : '−'}${Math.abs(r.dAlt).toLocaleString()}ft` : ''}${a.gs != null ? ` · ${a.gs}kt` : ''}${a.trk != null ? ` · ${Math.round(a.trk)}°` : ''}</span><i>${escHtml(a.src || '')}</i></div>` }); });
  if (aisOn) aisList().forEach(v => { const d = distance(S.lat, S.lon, v.lat, v.lon), [kn, col] = aisKind(v.type); rows.push({ d, html:
    `<div class="tl-row"><span class="tl-k" style="color:${col}">⛴</span><b>${escHtml(v.name || v.mmsi)}</b>` +
    `<span>${Math.round(bearing(S.lat, S.lon, v.lat, v.lon))}° ${d.toFixed(1)}NM · ${kn}${v.sog != null ? ` · ${v.sog.toFixed(1)}kt` : ''}${v.cog != null ? ` · ${Math.round(v.cog)}°` : ''}</span><i>${escHtml(v.src || '')}</i></div>` }); });
  rows.sort((a, b) => a.d - b.d);
  uiSheetOpen('tfclist', '주변 교통 — 항공기 · 선박', `<div class="sh-sub">가까운 순 · 방위/거리는 내 위치 기준 · 참고용(보는 눈을 대신하지 않습니다)</div>` +
    (rows.length ? rows.map(r => r.html).join('') : `<div class="sh-sub">받은 교통이 없습니다.</div>`) +
    (aisOn && aisAttribution().length ? `<div class="rm-note ais-attr">선박 자료: ${aisAttribution().map(escHtml).join(' · ')}</div>` : '') +
    `<div class="ui-btns" style="margin-top:8px;"><div class="ui-btn block" ${act('rxOpen')}>수신기 · 자료 받기</div></div>`);
  return rows.length;
}

// ══════════════════════════════════════════════════════════════════
//  수신기 창(설정 → 수신기 · 레이어 · 교통 목록에서)
// ══════════════════════════════════════════════════════════════════
function _rxStatusHtml() {
  const ago = t => t ? `${Math.max(0, Math.round((Date.now() - t) / 1000))}초 전` : '—';
  return RX.port
    ? `<b style="color:#5cf0a8">연결됨</b> · ${RX.kind === 'wifi' ? 'Wi-Fi UDP' : RX.baud + 'bps'} · 받은 ${RX.bytes.toLocaleString()}B · ADS-B ${RX.gdl} · AIS ${RX.nmea}${RX.bad ? ` · 깨짐 ${RX.bad}` : ''} · 마지막 ${ago(RX.t)}${RX.err ? `<br><span style="color:#ff8a80">${escHtml(RX.err)}</span>` : ''}`
    : '연결 안 됨';
}
function rxOpen() {
  uiSheetOpen('rx', '수신기 · 주변 교통 자료', `<div class="sh-sec">USB 수신기</div>` +
    `<div class="sh-sub" id="rx-st">${_rxStatusHtml()}</div>` +
    (rxSerialOk()
      ? (RX.port
        ? `<div class="ui-btns"><div class="ui-btn block danger" ${act('rxDisconnect')}>연결 끊기</div></div>`
        : `<div class="ui-btns two"><div class="ui-btn block primary" ${act('rxConnect', 'ais')}>AIS 수신기(38400)</div><div class="ui-btn block primary" ${act('rxConnect', 'gdl90')}>ADS-B 수신기 GDL90(115200)</div></div>` +
          `<div class="ui-btns"><div class="ui-btn block sm" ${act('rxConnect', 'other')}>다른 속도로 연결</div></div>`)
      : `<div class="sh-sub" style="color:#ffcc80">이 브라우저는 USB 장치를 열 수 없습니다(Web Serial). PC · 맥의 크롬 · 엣지에서 됩니다.</div>`) +
    `<div class="rm-note">AIS: NMEA !AIVDM 을 내보내는 수신기(dAISy 등). ADS-B: GDL90 을 USB 로 내보내는 수신기. 받은 항공기는 지도 · TRAFFIC 경고에 그대로 섞입니다(수신기 우선, 1초마다).</div>` +
    `<div class="sh-sec">인터넷</div>` +
    `<div class="sh-row" ${act('adsbToggle')}><span class="rm-chk${typeof adsbOn !== 'undefined' && adsbOn ? ' on' : ''}"></span><span><b>주변 항공기 ADS-B</b><small>공개 수신망(adsb.lol) · 10초마다 · 지연 · 누락 있음</small></span></div>` +
    `<div class="sh-row" ${act('aisToggle')}><span class="rm-chk${aisOn ? ' on' : ''}"></span><span><b>주변 선박 AIS</b><small>Open Waters(키 없음 · 열린 수신망) · ${aisOn ? (AISS.n ? `받는 중 ${AISS.n}건` : AISS.ws ? '연결됨 — 기다리는 중' : '대기') : '꺼짐'}${AISS.err ? ` · ${escHtml(AISS.err)}` : ''}</small></span></div>` +
    `<div class="ui-btns"><div class="ui-btn block sm" ${act('trafficListOpen')}>주변 교통 목록</div></div>` +
    `<div class="rm-note">인터넷 AIS 는 Open Waters(노르웨이 · 핀란드 공공 자료 · 자원봉사 수신국 · AISHub 전 세계 육상 수신)를 모은 열린 자료입니다 — AISHub 분은 1분쯤 늦고, 바다 · 지역에 따라 비어 있을 수 있습니다. 자료마다 출처 표기를 함께 보입니다. 하늘에서는 USB AIS 수신기가 수십 NM 밖까지 잡아 가장 확실합니다.</div>` +
    `<div class="sh-sec">Wi-Fi 수신기(Stratux · SkyEcho · pingStation 등)</div>` +
    (typeof nativeRxHtml === 'function' && nativeRxHtml() ? nativeRxHtml() +
      `<div class="rm-note">휴대폰을 수신기의 Wi-Fi 에 붙인 뒤 누르세요. 수신기는 붙은 기기의 UDP ${typeof NATIVE_GDL90_PORT !== 'undefined' ? NATIVE_GDL90_PORT : 4000} 으로 GDL90 을 보냅니다.</div>`
      : `<div class="rm-note">이 수신기들은 GDL90 을 Wi-Fi(UDP)로 뿌립니다. 웹앱(브라우저)은 UDP 를 받을 수 없고, https 로 열린 앱은 장치의 http/ws 주소에도 붙지 못합니다 — 설치형 앱에서 받을 수 있습니다.</div>`));
}
function _rxSheetRefresh() { try { if (uiSheetIsOpen('rx')) rxOpen(); } catch (e) { _swallow(e); } }
appEvery('rxStatus', 1000, () => { const el = document.getElementById('rx-st'); if (el) el.innerHTML = _rxStatusHtml(); }, { visual: true });

// ── 레이어 · 설정 ────────────────────────────────────────────────
appOn('layers:rows', () =>
  `<label class="aspc-item"><input type="checkbox" ${aisOn ? 'checked' : ''} data-onchange="aisToggle()"><span style="color:#69f0ae;">⛴</span> 주변 선박 AIS <span style="color:#8a97a5;font-size:11px;">수신기 · Open Waters · 참고용</span></label>`);
_SETTINGS_EXTRA.push({ grp: 'alert', fn: (TOG, ACT) => ACT(act('rxOpen'), `수신기 · 주변 교통 ${RX.port ? '(연결됨)' : ''}`, 'USB ADS-B(GDL90) · AIS 수신기 연결, 인터넷 AIS(Open Waters), 주변 항공기 · 선박 목록') });

(function rxCss() {
  const st = document.createElement('style');
  st.textContent = `
.ais-ic { background:none; border:0; } .ais-ic svg { display:block; margin:2px; }
.ais-l { position:absolute; left:22px; top:0; font:700 10px/1.1 -apple-system,Segoe UI,Roboto,sans-serif; white-space:nowrap; text-shadow:0 0 3px #000,0 0 2px #000; }
#tfc-tag[data-act] { cursor:pointer; }
.tl-row { display:grid; grid-template-columns:22px auto 1fr; grid-template-rows:auto auto; column-gap:6px; padding:7px 4px; border-top:1px solid rgba(255,255,255,.06); align-items:center; }
.tl-row b { color:#eef3f8; font-size:13px; } .tl-row span:not(.tl-k) { grid-column:2 / 4; color:#a6b3c1; font-size:12px; }
.tl-row i { grid-column:3; grid-row:1; justify-self:end; color:#6c7b8b; font-size:10px; font-style:normal; }
.tl-row .tl-k { grid-row:1 / 3; font-size:16px; text-align:center; }
.tl-row.warn b { color:#ff8a80; } .tl-row.caution b { color:#ffcc80; }
.ais-attr { color:#7c8fa2; font-size:10px; }`;
  document.head.appendChild(st);
})();

appRegister({ rxOpen, rxConnect, rxDisconnect, aisToggle, trafficListOpen });
