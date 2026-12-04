// ══════════════════════════════════════════════════════════════════
//  20-wx — 기상 레이더 · 낙뢰 · SIGMET · 활주로별 정풍/측풍 · 밀도고도
// ══════════════════════════════════════════════════════════════════
//  · 레이더: RainViewer 공개 타일(무료 — 줌 7 까지 받아 그 위는 늘려 보인다).
//    'Weather data by RainViewer' 출처를 지도에 적는다.
//  · SIGMET · 낙뢰: 브라우저가 바로 못 받는 자료라(CORS) GitHub Actions 가 받아
//    'wx-data' 가지에 올린 것을 raw.githubusercontent.com 에서 읽는다(ATIS · NOTAM 과 같은 길).
//    SIGMET 은 그 길이 막히면 aviationweather.gov 를 공개 중계(프록시)로 한 번 더 시도한다.
//    낙뢰는 기상청 API 허브 인증키(저장소 비밀값 KMA_AUTHKEY)가 있어야 모인다.
//  · 활주로별 정풍 · 측풍, 밀도고도: METAR(13-route)에서 계산 — PLAN 기상 줄과 브리핑에.
// 모두 참고용이다. 공식 기상 브리핑을 대신하지 않는다.

const WXD_BRANCH = 'wx-data';   // 주소는 relayFetch(00-app.js)가 고른다(이 저장소 → 개발판 Map)
const _wxOn = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch (e) { return d; } };
const _wxSave = (k, on) => { try { localStorage.setItem(k, on ? '1' : '0'); } catch (e) { _swallow(e); } };
const _wxHm = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
// 'https://…' 이면 그 주소를, 아니면 중계 가지(wx-data)의 파일 이름으로 받는다
async function _wxJson(src, ms) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms || 8000);
  try {
    const init = { signal: ctl.signal, cache: 'no-cache' };
    let r;
    if (/^https?:\/\//.test(src)) { r = await fetch(src, init); if (!r.ok) throw new Error('HTTP ' + r.status); }
    else r = await relayFetch(WXD_BRANCH, src, init);
    return await r.json();
  } finally { clearTimeout(tm); }
}
// 지도 위 기상 층 — 경로·기호 아래, 바탕 지도 위
function _wxPane() {
  if (typeof leafMap === 'undefined') return null;
  if (!leafMap.getPane('wxPane')) { const p = leafMap.createPane('wxPane'); p.style.zIndex = 350; p.style.pointerEvents = 'none'; }
  return 'wxPane';
}

// ══════════════════════════════════════════════════════════════════
//  6. 활주로별 정풍 · 측풍
// ══════════════════════════════════════════════════════════════════
// 활주로 끝마다(14L · 32R …) 정풍(+) / 배풍(−) · 측풍(좌/우). 돌풍이 있으면 돌풍으로 본다.
function rwyWindAll(icao, wind) {
  if (!wind) return [];
  const rw = typeof RUNWAYS !== 'undefined' ? RUNWAYS.find(r => r.apt === icao) : null;
  if (!rw || !rw.rwys) return [];
  const spd = Math.max(wind.kt || 0, wind.gust || 0), out = [];
  rw.rwys.forEach(r => rwyHeadings(r.id).forEach((h, k) => {
    const end = r.id.split('/')[k];
    if (wind.dir == null) { out.push({ rwy: end, head: null, cross: spd, left: false, vrb: true }); return; }
    const a = (toMag(wind.dir) - h) * D2R;
    out.push({ rwy: end, head: Math.round(spd * Math.cos(a)), cross: Math.round(Math.abs(spd * Math.sin(a))), left: Math.sin(a) < 0 });
  }));
  return out.sort((x, y) => (y.head == null ? -99 : y.head) - (x.head == null ? -99 : x.head));
}
// 바람 글 — '000° 00kt'(돌풍 '000° 15G25kt', 변동 'VRB 03kt'). 활주로와 같은 자방위로 적는다.
function rwyWindText(wind) {
  if (!wind) return '';
  const p2 = n => String(Math.max(0, Math.round(n || 0))).padStart(2, '0');
  const spd = p2(wind.kt) + (wind.gust ? 'G' + p2(wind.gust) : '') + 'kt';
  if (wind.dir == null) return `VRB ${spd}`;
  if (!wind.kt && !wind.gust) return '000° 00kt';   // 무풍
  const m = ((Math.round(toMag(wind.dir)) % 360) + 360) % 360;
  return `${String(m === 0 && wind.dir ? 360 : m).padStart(3, '0')}° ${spd}`;
}
// PLAN 기상 줄의 RWY — 바람만 '000° 00kt' 로. 쓸 만한 활주로가 하나도 없으면(측풍 한계 · 배풍) 빨갛게.
function rwyWindHtml(icao, wind) {
  const L = rwyWindAll(icao, wind);
  if (!L.length) return '';
  const M = wxMins();
  const ok = L.some(r => r.cross <= M.xwind && !(r.head != null && r.head < -5));
  return `<div class="fp-wx-row rwx" data-rwx="${escHtml(icao)}"><span class="wx-cat rwx-h">RWY</span>` +
    `<span class="rwx-w${ok ? '' : ' bad'}" title="활주로 바람(자방위)${ok ? '' : ' — 측풍 한계 · 배풍으로 쓸 만한 활주로가 없다'}">${rwyWindText(wind)}</span></div>`;
}

// ══════════════════════════════════════════════════════════════════
//  7. 밀도고도
// ══════════════════════════════════════════════════════════════════
// METAR 의 기온 · QNH(Q1013 / A2992)와 공항 표고로.
//   기압고도 = 표고 + (1013.25 − QNH) × 30ft · ISA = 15 − 1.98 × 기압고도/1000
//   밀도고도 = 기압고도 + 120 × (기온 − ISA)
const DA_STEPS = [1500, 2000, 2500, 3000, 4000];
let daWarnFt = 2000;
try { const v = +localStorage.getItem('daWarnFt'); if (DA_STEPS.includes(v)) daWarnFt = v; } catch (e) { _swallow(e); }
function metarTempQnh(raw) {
  const r = { t: null, dp: null, qnh: null };
  String(raw || '').toUpperCase().split(/\s+/).forEach(x => {
    let m = x.match(/^(M?\d{2})\/(M?\d{2})?$/);
    const n = s => s ? (s[0] === 'M' ? -(+s.slice(1)) : +s) : null;
    if (m && r.t == null) { r.t = n(m[1]); r.dp = n(m[2]); return; }
    m = x.match(/^Q(\d{4})$/); if (m && r.qnh == null) { r.qnh = +m[1]; return; }
    m = x.match(/^A(\d{4})$/); if (m && r.qnh == null) r.qnh = Math.round(+m[1] / 100 * 33.8639 * 10) / 10;
  });
  return r;
}
function aptElevFt(icao) {
  const r = typeof RUNWAYS !== 'undefined' ? RUNWAYS.find(x => x.apt === icao) : null;
  return r && Number.isFinite(r.elev) ? r.elev : null;
}
function densityAlt(elevFt, tC, qnh) {
  if (!Number.isFinite(elevFt) || !Number.isFinite(tC)) return null;
  const pa = elevFt + (1013.25 - (Number.isFinite(qnh) ? qnh : 1013.25)) * 30;
  const isa = 15 - 1.98 * pa / 1000;
  return { pa: Math.round(pa), isa: +isa.toFixed(1), dev: +(tC - isa).toFixed(1), da: Math.round((pa + 120 * (tC - isa)) / 10) * 10 };
}
// 공항 METAR 로 — { icao, elev, t, qnh, da, lv: ok · warn · bad }
function aptDensityAlt(icao) {
  const w = typeof _fpWx !== 'undefined' ? _fpWx[icao] : null;
  if (!w || w.err || !w.raw) return null;
  if (typeof fpWxStale === 'function' && fpWxStale(w)) return null;      // 오래된 관측으로는 판단하지 않는다
  const tq = metarTempQnh(w.raw), elev = aptElevFt(icao);
  const d = densityAlt(elev, tq.t, tq.qnh);
  if (!d) return null;
  return Object.assign({ icao, elev, t: tq.t, qnh: tq.qnh, lv: d.da >= daWarnFt + 2000 ? 'bad' : d.da >= daWarnFt ? 'warn' : 'ok' }, d);
}
function daRowHtml(x) {
  if (!x) return '';
  const col = x.lv === 'bad' ? '#ff5252' : x.lv === 'warn' ? '#ffab40' : '#7fe0b0';
  return `<div class="fp-wx-row da ${x.lv}" data-da="${x.icao}"><span class="wx-cat" style="border-color:${col};color:${col};">DA</span>` +
    `<span>${x.icao} 밀도고도 <b>${x.da.toLocaleString()}ft</b> (기온 ${x.t}°C · QNH ${x.qnh != null ? x.qnh : '—'} · 표고 ${x.elev}ft)` +
    `${x.lv !== 'ok' ? ' — <b>호버 · 상승 성능 확인</b>' : ''}</span></div>`;
}
function daWarnCycle() {
  daWarnFt = DA_STEPS[(DA_STEPS.indexOf(daWarnFt) + 1) % DA_STEPS.length];
  try { localStorage.setItem('daWarnFt', String(daWarnFt)); } catch (e) { _swallow(e); }
  uiToast(`밀도고도 주의 기준 ${daWarnFt.toLocaleString()}ft (경고 ${(daWarnFt + 2000).toLocaleString()}ft)`);
  try { _fpWxPaint(); } catch (e) { _swallow(e); }
  if (window.currentMode === 'SETTINGS') switchMode('SETTINGS');
}
appOn('wx:rows', ap => ap.map(i => {
  const w = _fpWx[i];
  if (!w || w.err || (typeof fpWxStale === 'function' && fpWxStale(w))) return '';
  return (w.wind ? rwyWindHtml(i, w.wind) : '') + daRowHtml(aptDensityAlt(i));
}).join(''));
appOn('wx:mini', ap => ap.some(i => { const x = aptDensityAlt(i); return x && x.lv !== 'ok'; }) ? ' <b class="wx-mins-bad" title="밀도고도 높음">DA</b>' : '');
_SETTINGS_EXTRA.push({ grp: 'alert', fn: (TOG, ACT) => ACT(act('daWarnCycle'), `밀도고도 주의 ${daWarnFt.toLocaleString()}ft`, `METAR 기온·QNH 로 계산한 밀도고도가 이 값을 넘으면 주의(+2,000ft 경고) — 누를 때마다 바뀜`) });

// ══════════════════════════════════════════════════════════════════
//  5. SIGMET
// ══════════════════════════════════════════════════════════════════
const SIG_TTL_MS = 10 * 60e3, SIG_AWC = 'https://aviationweather.gov/api/data/isigmet?format=json';
const SIG_KR = { s: 30, n: 41, w: 120, e: 136 };            // 인천 FIR 둘레
const SIG_COL = { TS: '#ff5252', CB: '#ff5252', TURB: '#ffab40', ICE: '#4fc3f7', MTW: '#ce93d8', VA: '#9e9e9e', TC: '#ff4081', DS: '#d7a86e', SS: '#d7a86e', RDOACT: '#ffeb3b' };
const SIG_KO = { TS: '뇌우', CB: '적란운', TURB: '난류', ICE: '착빙', MTW: '산악파', VA: '화산재', TC: '태풍', DS: '먼지폭풍', SS: '모래폭풍', RDOACT: '방사능' };
// 중계 파일(generated)이 이보다 묵었으면 '오래됨' — 수집은 10분 간격이다. 오래됐거나 못 받은 자료로는
// '경로 SIGMET 없음' 이라 말하지 않는다(그 사이 새로 난 SIGMET 을 모른다).
const SIG_STALE_MS = 30 * 60e3;
// _sig — list: 받은 목록 · t: 마지막으로 받아진 때(못 받으면 그대로) · gen: 자료가 만들어진 때 · tryAt: 마지막으로 해 본 때
let sigmetOn = _wxOn('sigmetOn', false), _sig = { list: [], t: 0, gen: 0, tryAt: 0, src: '', err: '' }, _sigLayer = null, _sigP = null;
const _sigTime = v => v == null ? null : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : (Date.parse(v) || null);
function _sigHaz(h) { const k = String(h || '').toUpperCase(); return Object.keys(SIG_COL).find(x => k.includes(x)) || 'OTHER'; }
// aviationweather isigmet(JSON 배열 · GeoJSON) 또는 중계 파일({ list:[…] })을 한 모양으로
function sigmetParse(j, now) {
  const t = now || Date.now();
  let arr = Array.isArray(j) ? j : j && Array.isArray(j.list) ? j.list : j && Array.isArray(j.features) ? j.features : [];
  return arr.map(o => {
    const p = o.properties ? Object.assign({}, o.properties) : o;
    let poly = null;
    if (Array.isArray(p.poly)) poly = p.poly;
    else if (Array.isArray(p.coords)) poly = p.coords.map(c => [+c.lat, +c.lon]);
    else if (o.geometry && o.geometry.type === 'Polygon') poly = o.geometry.coordinates[0].map(c => [c[1], c[0]]);
    if (!poly || poly.length < 3 || poly.some(c => !Number.isFinite(c[0]) || !Number.isFinite(c[1]))) return null;
    const from = _sigTime(p.from != null ? p.from : p.validTimeFrom), to = _sigTime(p.to != null ? p.to : p.validTimeTo);
    return { id: String(p.id || p.seriesId || p.isigmetId || '') , fir: p.fir || p.firId || '', haz: _sigHaz(p.haz || p.hazard),
             qual: p.qual || p.qualifier || '', from, to, base: p.base != null ? +p.base : null, top: p.top != null ? +p.top : null,
             raw: String(p.raw || p.rawSigmet || '').slice(0, 1200), poly };
  }).filter(s => s && (!s.to || s.to > t) && s.poly.some(c => c[0] >= SIG_KR.s && c[0] <= SIG_KR.n && c[1] >= SIG_KR.w && c[1] <= SIG_KR.e));
}
async function sigmetFetch(force) {
  if (_sigP) return _sigP;
  if (!force && _sig.tryAt && Date.now() - _sig.tryAt < SIG_TTL_MS) return _sig;
  _sigP = (async () => {
    const tryAt = Date.now();
    let relay = null;
    try {
      const j = await _wxJson('sigmet.json');
      const gen = Date.parse(j && j.generated || '') || 0;
      relay = { list: sigmetParse(j), t: Date.now(), gen, tryAt, src: '중계', err: '' };
    } catch (e) { _swallow(e); }
    // 중계가 없거나 오래됐으면 aviationweather 를 공개 중계로 한 번 더
    if (!relay || !relay.gen || Date.now() - relay.gen > SIG_STALE_MS) {
      try {
        const body = await _wxGet(SIG_AWC, undefined, { ms: 8000 });
        relay = { list: sigmetParse(JSON.parse(body)), t: Date.now(), gen: Date.now(), tryAt, src: 'aviationweather', err: '' };
      } catch (e2) { _swallow(e2); }
    }
    // 못 받았으면 앞 목록 · 받은 때(t) · 자료 시각(gen)을 그대로 둔다 — 시각을 새로 찍지 않는다
    _sig = relay || Object.assign({}, _sig, { tryAt, err: '받지 못함' });
    return _sig;
  })();
  try { return await _sigP; } finally { _sigP = null; _sigDraw(); appEmit('wx:sigmet', _sig); }
}
// 지금 유효한 것만 — 받아 둔 목록이라도 그리고 · 견줄 때 끝난 것은 뺀다
function sigmetActive(now) {
  const t = now || Date.now();
  return _sig.list.filter(s => !s.to || s.to > t);
}
// 자료 상태 — { ok: 새 자료로 '없음'까지 말할 수 있다, age(ms), txt: 'SIGMET 자료 12분 전' · '… 오래됨' · '… 받지 못함' }
function sigmetStatus(now) {
  const t = now || Date.now();
  const age = _sig.gen ? t - _sig.gen : NaN;
  const ago = isFinite(age) ? _wxAgo(age) : '';
  if (!_sig.t && !_sig.tryAt) return { ok: false, none: true, age, txt: 'SIGMET 받는 중…' };
  if (!_sig.t || !_sig.gen) return { ok: false, age, txt: 'SIGMET 자료를 받지 못함' };
  if (age > SIG_STALE_MS) return { ok: false, age, txt: `SIGMET 자료가 오래됨(${ago} 전)${_sig.err ? ' · 새로 받지 못함' : ''}` };
  return { ok: true, age, txt: `SIGMET 자료 ${ago} 전` };
}
function _wxAgo(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return m + '분';
  const h = Math.floor(m / 60);
  return h < 48 ? h + '시간' + (m % 60 && h < 6 ? ' ' + (m % 60) + '분' : '') : Math.floor(h / 24) + '일';
}
function sigmetText(s) {
  const alt = s.base != null || s.top != null ? ` ${s.base != null ? 'FL' + Math.round(s.base / 100) : 'SFC'}–${s.top != null ? 'FL' + Math.round(s.top / 100) : '?'}` : '';
  return `${SIG_KO[s.haz] || s.haz}${s.qual ? ' ' + s.qual : ''}${alt}${s.to ? ` · ~${_wxHm(s.to)}` : ''}`;
}
function _sigDraw() {
  if (typeof leafMap === 'undefined') return;
  if (_sigLayer) { try { leafMap.removeLayer(_sigLayer); } catch (e) { _swallow(e); } _sigLayer = null; }
  try { _radTag(); } catch (e) { _swallow(e); }
  const list = sigmetActive();
  if (!sigmetOn || !list.length) return;
  _sigLayer = L.layerGroup();
  list.forEach(s => {
    const col = SIG_COL[s.haz] || '#ffeb3b';
    L.polygon(s.poly, { color: col, weight: 2, dashArray: '6 4', fillColor: col, fillOpacity: 0.12, interactive: true })
      .bindPopup(`<b style="color:${col}">SIGMET ${escHtml(s.id)} — ${escHtml(sigmetText(s))}</b><div style="font:11px/1.4 monospace;white-space:pre-wrap;max-width:260px;">${escHtml(s.raw)}</div>`)
      .addTo(_sigLayer);
  });
  _sigLayer.addTo(leafMap);
}
function _pip(poly, lat, lon) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const yi = poly[i][0], xi = poly[i][1], yj = poly[j][0], xj = poly[j][1];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// 비행 경로가 지나는 SIGMET
function sigmetOnRoute() {
  const list = sigmetActive();
  if (!S.wps || S.wps.length < 2 || !list.length) return [];
  const pts = _routeSamples(2);
  return list.filter(s => pts.some(p => _pip(s.poly, p.lat, p.lon)));
}
function sigmetToggle(on) {
  sigmetOn = typeof on === 'boolean' ? on : !sigmetOn;
  _wxSave('sigmetOn', sigmetOn);
  if (sigmetOn) sigmetFetch().then(() => {
    if (!sigmetOn) return;
    const st = sigmetStatus(), n = sigmetActive().length;
    uiToast(st.ok ? `SIGMET ${n}건 (인천 FIR 둘레)` : n ? `SIGMET ${n}건 — ${st.txt}` : st.txt, st.ok ? '' : 'warn');
  });
  _sigDraw(); _lyPanelSync();
}

// ══════════════════════════════════════════════════════════════════
//  4. 기상 레이더 · 낙뢰
// ══════════════════════════════════════════════════════════════════
const RADAR_IDX = 'https://api.rainviewer.com/public/weather-maps.json', RADAR_TTL_MS = 5 * 60e3;
let radarOn = _wxOn('radarOn', false), _rad = { host: '', frames: [], t: 0, err: '' }, _radLayer = null, _radIdx = -1, _radPlay = null;
async function radarIndex(force) {
  if (!force && _rad.t && Date.now() - _rad.t < RADAR_TTL_MS && _rad.frames.length) return _rad;
  try {
    const j = await _wxJson(RADAR_IDX);
    const fr = ((j.radar && j.radar.past) || []).concat((j.radar && j.radar.nowcast) || []).filter(f => f && f.path && f.time);
    _rad = { host: j.host || 'https://tilecache.rainviewer.com', frames: fr.slice(-12), t: Date.now(), err: fr.length ? '' : '자료 없음' };
  } catch (e) { _rad = Object.assign({}, _rad, { t: Date.now(), err: '받지 못함' }); }
  return _rad;
}
function radarTileUrl(f) { return `${_rad.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`; }
function _radShow(i) {
  if (typeof leafMap === 'undefined' || !_rad.frames.length) return;
  _radIdx = (i + _rad.frames.length) % _rad.frames.length;
  const f = _rad.frames[_radIdx];
  const lay = L.tileLayer(radarTileUrl(f), { pane: _wxPane(), opacity: 0.6, maxNativeZoom: 7, maxZoom: 19, attribution: 'Weather data by <a href="https://www.rainviewer.com" target="_blank" rel="noopener">RainViewer</a>' });
  lay.addTo(leafMap);
  const old = _radLayer; _radLayer = lay;
  if (old) setTimeout(() => { try { leafMap.removeLayer(old); } catch (e) { _swallow(e); } }, 250);
  _radTag();
}
function _radTag() {
  let el = document.getElementById('wxr-tag');
  const wrap = document.getElementById('map-wrap');
  if (!radarOn && !lgtOn && !sigmetOn) { if (el) el.remove(); return; }
  if (!el && wrap) { el = document.createElement('div'); el.id = 'wxr-tag'; wrap.appendChild(el); }
  if (!el) return;
  const f = _rad.frames[_radIdx];
  const parts = [];
  if (radarOn) parts.push(_rad.err && !f ? `레이더 ${_rad.err}` : f ? `레이더 ${_wxHm(f.time * 1000)} <small>(${Math.max(0, Math.round((Date.now() - f.time * 1000) / 60000))}분 전)</small>` : '레이더 받는 중…');
  if (lgtOn) parts.push(lightningTagHtml());
  if (sigmetOn) { const st = sigmetStatus(); parts.push(st.ok ? `SIGMET ${sigmetActive().length}건 <small>(${escHtml(st.txt.replace(/^SIGMET /, ''))})</small>` : `<span class="wxr-bad">${escHtml(st.txt)}</span>`); }
  el.innerHTML = parts.join(' · ') + (radarOn && _rad.frames.length > 1 ? ` <button data-act="radarPlay" aria-label="레이더 움직여 보기">${icon(_radPlay ? 'pause' : 'play')}</button>` : '') +
    (radarOn ? `<a class="wxr-src" href="https://www.rainviewer.com" target="_blank" rel="noopener">RainViewer</a>` : '');
}
function radarPlay() {
  if (_radPlay) { clearInterval(_radPlay); _radPlay = null; _radShow(_rad.frames.length - 1); return; }
  let k = 0;
  _radPlay = setInterval(() => { if (!radarOn) { clearInterval(_radPlay); _radPlay = null; return; } _radShow(k++); if (k > _rad.frames.length * 3) radarPlay(); }, 700);
  _radTag();
}
async function radarRefresh(force) {
  if (!radarOn) return;
  await radarIndex(force);
  if (!radarOn) return;
  if (_rad.frames.length && !_radPlay) _radShow(_rad.frames.length - 1); else _radTag();
}
function radarToggle(on) {
  radarOn = typeof on === 'boolean' ? on : !radarOn;
  _wxSave('radarOn', radarOn);
  if (!radarOn) {
    if (_radPlay) { clearInterval(_radPlay); _radPlay = null; }
    if (_radLayer) { try { leafMap.removeLayer(_radLayer); } catch (e) { _swallow(e); } _radLayer = null; }
  } else radarRefresh(true);
  _radTag(); _lyPanelSync();
}
appEvery('wxRadar', 5 * 60e3, () => { if (radarOn && navigator.onLine !== false) radarRefresh(true); if (sigmetOn && navigator.onLine !== false) sigmetFetch(true); }, { visual: true });

// 낙뢰 — 중계 파일 lightning.json { generated, strikes:[[lat, lon, t(ms), kA?], …] }
const LGT_TTL_MS = 5 * 60e3, LGT_WARN_NM = 10, LGT_WARN_MIN = 15;
const LGT_STALE_MS = 30 * 60e3;   // 중계 파일이 이보다 묵었으면 '오래됨' — 0건이라 말하지 않는다
// _lgt — t: 마지막으로 해 본 때 · t0: 마지막으로 받아진 때 · gen: 자료가 만들어진 때 · err: 못 받음 · note: 수집기 알림
let lgtOn = _wxOn('lgtOn', false), _lgt = { list: [], t: 0, t0: 0, gen: 0, err: '', note: '' }, _lgtLayer = null, _lgtWarned = 0;
function lightningParse(j, now) {
  const t = now || Date.now();
  const a = j && Array.isArray(j.strikes) ? j.strikes : [];
  return a.map(s => Array.isArray(s) ? { lat: +s[0], lon: +s[1], t: +s[2], ka: s[3] != null ? +s[3] : null } : { lat: +s.lat, lon: +s.lon, t: +s.t, ka: s.ka != null ? +s.ka : null })
    .filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon) && Number.isFinite(s.t) && t - s.t < 3600e3 && t - s.t > -600e3);
}
async function lightningFetch(force) {
  if (!force && _lgt.t && Date.now() - _lgt.t < LGT_TTL_MS) return _lgt;
  try {
    const j = await _wxJson('lightning.json');
    const note = j && j.note ? String(j.note) : '';
    _lgt = { list: lightningParse(j), t: Date.now(), t0: Date.now(), gen: Date.parse(j && j.generated || '') || 0, err: note, note };
  } catch (e) {
    // 못 받았으면 앞 자료와 그 받은 때(t0)는 그대로 — 지금 시각으로 1시간 넘은 낙뢰만 걷어 낸다
    const now = Date.now();
    _lgt = Object.assign({}, _lgt, { t: now, err: '받지 못함', list: _lgt.list.filter(s => now - s.t < 3600e3) });
  }
  _lgtDraw(); _radTag();
  return _lgt;
}
// 지도 태그의 낙뢰 글 — 건수와 함께 자료 나이 · 수집기 알림(인증키 없음 등) · 못 받음을 적는다
function lightningTagHtml(now) {
  const t = now || Date.now();
  const age = _lgt.gen ? t - _lgt.gen : NaN;
  if (!_lgt.t0) return `<span class="wxr-bad">낙뢰 ${escHtml(_lgt.err || (_lgt.t ? '받지 못함' : '받는 중…'))}</span>`;
  if (_lgt.note && !_lgt.list.length) return `<span class="wxr-bad">낙뢰 — ${escHtml(_lgt.note)}</span>`;
  const n = _lgt.list.filter(s => t - s.t < 3600e3).length;
  if (!_lgt.gen || age > LGT_STALE_MS) return `<span class="wxr-bad">낙뢰 자료가 오래됨${isFinite(age) ? `(${_wxAgo(age)} 전)` : ''}</span>${n ? ` · ${n}건` : ''}`;
  return `낙뢰 ${n}건 <small>(1시간 · 자료 ${_wxAgo(age)} 전)</small>` + (_lgt.err ? ` <small class="wxr-bad">${escHtml(_lgt.err)}</small>` : '');
}
function _lgtDraw() {
  if (typeof leafMap === 'undefined') return;
  if (_lgtLayer) { try { leafMap.removeLayer(_lgtLayer); } catch (e) { _swallow(e); } _lgtLayer = null; }
  if (!lgtOn || !_lgt.list.length) return;
  _lgtLayer = L.layerGroup();
  const now = Date.now();
  _lgt.list.forEach(s => {
    const age = (now - s.t) / 60000, col = age < 10 ? '#ff1744' : age < 30 ? '#ff9100' : '#ffea00';
    L.circleMarker([s.lat, s.lon], { radius: age < 10 ? 5 : 4, color: '#000', weight: 1, fillColor: col, fillOpacity: 0.9, pane: _wxPane() })
      .bindTooltip(`낙뢰 ${_wxHm(s.t)} (${Math.round(age)}분 전)${s.ka != null ? ` · ${s.ka}kA` : ''}`).addTo(_lgtLayer);
  });
  _lgtLayer.addTo(leafMap);
}
// 가까운 낙뢰 — 지금 위치 둘레(날 때) · 경로 둘레(브리핑)
function lightningNear(lat, lon, nm, min) {
  const now = Date.now();
  return _lgt.list.filter(s => now - s.t < (min || LGT_WARN_MIN) * 60e3 && distance(lat, lon, s.lat, s.lon) <= (nm || LGT_WARN_NM));
}
function lightningOnRoute(nm, min) {
  if (!S.wps || S.wps.length < 2 || !_lgt.list.length) return [];
  const pts = _routeSamples(2), now = Date.now();
  return _lgt.list.filter(s => now - s.t < (min || 30) * 60e3 && pts.some(p => distance(p.lat, p.lon, s.lat, s.lon) <= (nm || LGT_WARN_NM)));
}
function lightningTick() {
  if (!lgtOn) return;
  lightningFetch().then(() => {
    if (!(typeof gpsMode !== 'undefined' && gpsMode)) return;
    const near = lightningNear(S.lat, S.lon);
    if (near.length && Date.now() - _lgtWarned > 10 * 60e3) {
      _lgtWarned = Date.now();
      const n = near.reduce((b, s) => { const d = distance(S.lat, S.lon, s.lat, s.lon); return !b || d < b.d ? { d, s } : b; }, null);
      uiToast(`낙뢰 ${near.length}건 — 가장 가까운 것 ${n.d.toFixed(1)}NM (${Math.round(bearing(S.lat, S.lon, n.s.lat, n.s.lon))}°)`, 'warn', 8000);
      try { voiceSay('낙뢰 주의.', 'lightning', 600000); } catch (e) { _swallow(e); }
    }
  }).catch(_swallow);
}
appEvery('wxLightning', 60e3, lightningTick, { flying: true });
function lightningToggle(on) {
  lgtOn = typeof on === 'boolean' ? on : !lgtOn;
  _wxSave('lgtOn', lgtOn);
  if (lgtOn) lightningFetch(true).then(l => {
    if (!lgtOn) return;
    const old = l.t0 && (!l.gen || Date.now() - l.gen > LGT_STALE_MS);
    if (l.err && !l.list.length) uiToast(`낙뢰 자료: ${l.err}`, 'warn', 6000);
    else if (old) uiToast(`낙뢰 자료가 오래됐습니다${l.gen ? `(${_wxAgo(Date.now() - l.gen)} 전)` : ''} — 0건이 '낙뢰 없음'은 아닙니다`, 'warn', 6000);
  });
  _lgtDraw(); _radTag(); _lyPanelSync();
}

// ── 레이어 패널 줄 ───────────────────────────────────────────────
appOn('layers:rows', () => `<div class="aspc-grp" style="color:#ffcc44;">기상</div>` +
  `<label class="aspc-item"><input type="checkbox" ${radarOn ? 'checked' : ''} data-onchange="radarToggle()"><span style="color:#4fc3f7;">■</span> 기상 레이더 <span style="color:#8a97a5;font-size:11px;">RainViewer · 5분마다</span></label>` +
  `<label class="aspc-item"><input type="checkbox" ${lgtOn ? 'checked' : ''} data-onchange="lightningToggle()"><span style="color:#ff9100;">●</span> 낙뢰 <span style="color:#8a97a5;font-size:11px;">기상청 · 최근 1시간</span></label>` +
  `<label class="aspc-item"><input type="checkbox" ${sigmetOn ? 'checked' : ''} data-onchange="sigmetToggle()"><span style="color:#ff5252;">▨</span> SIGMET <span style="color:#8a97a5;font-size:11px;">인천 FIR · 뇌우·난류·착빙</span></label>`);

// ── 브리핑 · PLAN ─────────────────────────────────────────────────
appOn('brief:data', B => {
  B.da = (B.wx || []).map(x => aptDensityAlt(x.icao)).filter(Boolean);
  B.rwx = (B.wx || []).filter(x => x.w && x.w.wind).map(x => ({ icao: x.icao, list: rwyWindAll(x.icao, x.w.wind) })).filter(x => x.list.length);
  B.sigmet = sigmetOnRoute();
  B.lgt = lightningOnRoute();
});
appOn('brief:text', B => {
  const L = [];
  (B.rwx || []).forEach(r => L.push(`${r.icao} 활주로별: ` + r.list.map(x => x.vrb ? `${x.rwy} 측풍≤${x.cross}` : `${x.rwy} ${x.head < 0 ? '배풍' + (-x.head) : '정풍' + x.head}/측풍${x.cross}`).join(', ')));
  (B.da || []).forEach(d => L.push(`${d.icao} 밀도고도 ${d.da}ft (기온 ${d.t}°C, 표고 ${d.elev}ft)${d.lv !== 'ok' ? ' — 호버·상승 성능 확인' : ''}`));
  const sst = sigmetStatus();
  if (!sst.none) {
    if (B.sigmet.length) L.push(`경로 SIGMET ${B.sigmet.length}건: ` + B.sigmet.map(sigmetText).join(' / ') + ` (${sst.txt})`);
    else L.push(sst.ok ? `경로 SIGMET 없음 (${sst.txt})` : `${sst.txt} — 경로 SIGMET 여부를 확인하지 못함`);
  }
  if (B.lgt && B.lgt.length) L.push(`경로 ${LGT_WARN_NM}NM 안 낙뢰 ${B.lgt.length}건(30분)`);
  return L.length ? '\n' + L.join('\n') : '';
});
appOn('brief:secs', (B, sec, li) => {
  const rows = (B.rwx || []).map(r => li(`<b>${r.icao}</b> ` + r.list.map(x => `<span class="rwx-i${x.cross > wxMins().xwind || (x.head != null && x.head < -5) ? ' bad' : ''}">${escHtml(x.rwy)} ${x.vrb ? '측풍≤' + x.cross : (x.head < 0 ? '배풍 ' + (-x.head) : '정풍 ' + x.head) + ' · 측풍 ' + x.cross}</span>`).join(' '))).join('') +
    (B.da || []).map(d => li(`${d.icao} 밀도고도 <b>${d.da.toLocaleString()}ft</b> — 기온 ${d.t}°C · 표고 ${d.elev}ft${d.lv !== 'ok' ? ' · 호버 · 상승 성능 확인' : ''}`, d.lv === 'ok' ? '' : d.lv)).join('') +
    (() => {
      const st = sigmetStatus();
      if (B.sigmet.length) return B.sigmet.map(s => li(`SIGMET ${escHtml(s.id)} — ${escHtml(sigmetText(s))}`, 'bad')).join('') + li(escHtml(st.txt), st.ok ? 'dim' : 'warn');
      if (st.none) return li('SIGMET 받는 중…', 'dim');
      return st.ok ? li(`경로에 걸친 SIGMET 없음 · ${escHtml(st.txt)}`, 'dim') : li(`${escHtml(st.txt)} — 경로 SIGMET 여부를 확인하지 못했습니다`, 'warn');
    })() +
    (B.lgt && B.lgt.length ? li(`경로 ${LGT_WARN_NM}NM 안 낙뢰 ${B.lgt.length}건 (30분)`, 'bad') : '');
  return sec('wx2', '바람 · 밀도고도 · SIGMET', rows);
});
// 브리핑을 열면 SIGMET 도 받아 다시 그린다
appOn('cdu:screen', mode => {
  if (mode !== 'BRIEF' || navigator.onLine === false) return;
  if (!_sig.tryAt || Date.now() - _sig.tryAt > SIG_TTL_MS) sigmetFetch().then(() => { if (window.currentMode === 'BRIEF') switchMode('BRIEF'); }).catch(_swallow);
});
// 한눈 요약 칸 — 밀도고도 · SIGMET 이 있으면 기상 칸을 올린다
(function () {
  const base = briefStatus;
  briefStatus = function (B) {
    const o = base(B);
    const rank = { none: 0, ok: 1, warn: 2, bad: 3 };
    const up = (lv, txt) => { if (rank[lv] > rank[o.wx.lv]) { o.wx.lv = lv; o.wx.txt = txt; } };
    (B.da || []).forEach(d => { if (d.lv !== 'ok') up(d.lv, `DA ${d.da}ft`); });
    if (B.sigmet && B.sigmet.length) up('bad', `SIGMET ${B.sigmet.length}`);
    else { const st = sigmetStatus(); if (!st.ok && !st.none) up('warn', 'SIGMET 확인 못함'); }
    if (B.lgt && B.lgt.length) up('bad', '낙뢰');
    return o;
  };
})();

(function wxCss() {
  const st = document.createElement('style');
  st.textContent = `
.fp-wx-row.rwx .rwx-l { display:flex; flex-wrap:wrap; gap:3px; }
.rwx-c { display:inline-flex; gap:4px; align-items:baseline; border:1px solid #2a3a48; border-radius:4px; padding:1px 5px; font-size:11px; color:#cdd6df; }
.rwx-c b { color:#fff; } .rwx-c i { font-style:normal; color:#9fb3c8; }
.rwx-c.best { border-color:#2e7d55; } .rwx-c.best b { color:#7fe0b0; }
.rwx-c.bad { border-color:#ff5252; } .rwx-c.bad i { color:#ff8a80; }
.rwx-w { font-size:13px; font-weight:800; color:#e8f1f8; font-variant-numeric:tabular-nums; letter-spacing:.3px; } .rwx-w.bad { color:#ff8a80; }
.rwx-i { display:inline-block; margin:1px 4px 1px 0; color:#cdd6df; } .rwx-i.bad { color:#ff8a80; }
#wxr-tag { position:absolute; left:8px; bottom:calc(env(safe-area-inset-bottom,0px) + 96px); z-index:1100; background:rgba(8,14,20,.88);
  border:1px solid #3a4653; border-radius:8px; color:#cdd6df; font:600 11px/1.3 -apple-system,Segoe UI,Roboto,sans-serif; padding:4px 8px;
  display:flex; align-items:center; gap:6px; pointer-events:auto; max-width:calc(100% - 100px); }
#wxr-tag small { color:#8a97a5; font-weight:400; }
#wxr-tag button { background:#16222e; border:1px solid #3a4653; color:#fff; border-radius:5px; width:26px; height:22px; padding:0; display:inline-flex; align-items:center; justify-content:center; }
#wxr-tag button svg { width:13px; height:13px; }
#wxr-tag .wxr-src { color:#6b7a88; font-size:10px; text-decoration:none; }
#wxr-tag .wxr-bad { color:#ffab40; }
.fp-wx-src { display:block; color:#7fb8a0; font-size:10px; font-weight:400; }
.fp-wx-src.old { color:#ff8a65; }
.fp-wx-row.stale > span:last-child { opacity:.85; }`;
  document.head.appendChild(st);
})();

appRegister({ daWarnCycle, sigmetToggle, radarToggle, radarPlay, lightningToggle });
try { if (radarOn) radarRefresh(true); if (lgtOn) lightningFetch(true); if (sigmetOn) sigmetFetch(true); } catch (e) { _swallow(e); }
