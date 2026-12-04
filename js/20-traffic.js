// ══════════════════════════════════════════════════════════════════
//  20-traffic — 주변 항공기(ADS-B) · 드론·초경량 비행구역 · 경로 비상 착륙 후보
// ══════════════════════════════════════════════════════════════════
//  · ADS-B: 공개 수신망(adsb.lol → airplanes.live)에서 둘레 항공기를 10초마다 받는다.
//    인터넷이 있어야 하고, 지연 · 누락이 있다 — 보는 눈을 대신하지 않는 참고용이다.
//  · 드론·초경량: AIP ENR 5.5 초경량비행장치 비행구역(UA_AREAS — 자료 갱신으로 들어온다).
//  · 비상 착륙 후보: 경로 양옆 ELC_NM 안의 공항 · 헬기장(OSM) · 넓은 공터(골프장 · 경기장 ·
//    운동장, OSM). 받아 둔 칸만 쓰므로 출발 전에 '후보 받기'를 한 번 해 둔다.

const _trOn = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch (e) { return d; } };
const _trSave = (k, on) => { try { localStorage.setItem(k, on ? '1' : '0'); } catch (e) { _swallow(e); } };
const _trFlying = () => { try { return (typeof gpsMode !== 'undefined' && gpsMode) || S.running; } catch (e) { return false; } };

// ══════════════════════════════════════════════════════════════════
//  8. 주변 항공기(ADS-B)
// ══════════════════════════════════════════════════════════════════
const ADSB_SRC = [
  (lat, lon, nm) => `https://api.adsb.lol/v2/point/${lat.toFixed(4)}/${lon.toFixed(4)}/${nm}`,
  (lat, lon, nm) => `https://api.airplanes.live/v2/point/${lat.toFixed(4)}/${lon.toFixed(4)}/${nm}`,
];
const ADSB_NM = 25, ADSB_EVERY_MS = 10000, ADSB_STALE_S = 60;
const TFC_WARN_NM = 2, TFC_WARN_FT = 1000, TFC_CAUTION_NM = 5;
let adsbOn = _trOn('adsbOn', false), _adsb = { list: [], t: 0, err: '', src: '' }, _adsbLayer = null, _adsbBusy = false;
const _tfcWarned = new Map();
// 수신기(26-rx)가 채워 넣는 항공기 — 같은 코드(hex)면 수신기 것이 이긴다(실시간 · 지연 없음)
let adsbExtra = () => [];
// 인터넷 자료 중 아직 쓸 만한 것 — 각 항공기의 마지막 위치 시각(at = 받은 때 − 그때의 나이)이
// ADSB_STALE_S 안인 것만. 종전에는 받지 못하거나 오프라인이어도 옛 목록을 그대로 두고
// 시각만 '지금' 으로 바꿔, 사라진 항공기가 지도 · 경고에 끝없이 남았다.
function _adsbAt(a, now) { return a.at != null ? a.at : (_adsb.t || now) - (+a.age || 0) * 1000; }
function adsbNet(now) {
  now = now || Date.now();
  return _adsb.list.filter(a => (now - _adsbAt(a, now)) / 1000 <= ADSB_STALE_S);
}
// 인터넷 자료가 묵었는가(받은 지 ADSB_STALE_S 넘음 · 받지 못함) — 표에 알린다
function adsbNetStale(now) {
  now = now || Date.now();
  return !_adsb.t || now - _adsb.t > ADSB_STALE_S * 1000;
}
function adsbList() {
  const ext = adsbExtra(), net = adsbNet();
  if (!ext.length) return net;
  const m = new Map(net.map(a => [a.hex, a]));
  ext.forEach(a => m.set(a.hex, a));
  return [...m.values()];
}
let adsbOwnHex = '';
try { adsbOwnHex = (localStorage.getItem('adsbOwnHex') || '').toLowerCase(); } catch (e) { _swallow(e); }
// ── 높이 기준 맞추기 ──────────────────────────────────────────────
// 내 고도(S.alt)는 GPS 해면 고도다. 다른 항공기의 높이는
//   · alt_baro(기압고도, 1013.25hPa 기준 — GDL90 수신기도 이것)를 그대로 쓰면 QNH 만큼 어긋난다
//     (QNH 1000hPa 면 약 360ft). 지금 QNH 를 알면 (QNH − 1013.25) × 27ft 를 더해 해면 고도로 바꾼다.
//   · QNH 를 모르면 alt_geom(GPS 타원체 높이)에서 한국의 지오이드 높이만큼 빼서 해면 고도로 쓴다.
//   · 둘 다 없으면 기압고도 그대로(보정 없음 — 수백 ft 어긋날 수 있다).
// 어느 것을 썼는지 altSrc('qnh' · 'geom' · 'baro')로 남겨 팝업에 ± 를 적는다.
const TFC_FT_PER_HPA = 27;
const TFC_GEOID_FT = 85;          // 한국의 지오이드 높이(타원체 − 해면) 약 26m
const TFC_QNH_NM = 60;            // 이만큼 안의 공항 METAR QNH 만 쓴다
let _tfcQnhC = null;
// 지금 쓸 QNH — 가까운 공항(60NM 안)의 묵지 않은 METAR(공식 중계 · 비행계획 기상)에서. { hPa, icao } | null
function tfcQnh() {
  const now = Date.now();
  if (_tfcQnhC && now - _tfcQnhC.t < 60000 && Math.abs(_tfcQnhC.lat - S.lat) < 0.2 && Math.abs(_tfcQnhC.lon - S.lon) < 0.2) return _tfcQnhC.v;
  let best = null;
  const look = (icao, raw, obs) => {
    if (!raw) return;
    const a = AIRPORTS_KR.find(x => x.icao === icao);
    if (!a) return;
    const om = obs || (typeof metarObsMs === 'function' ? metarObsMs(raw, now) : null);
    if (typeof metarStale === 'function' ? metarStale(om, now) : !(om > 0)) return;
    const q = typeof metarTempQnh === 'function' ? metarTempQnh(raw).qnh : null;
    if (!(q > 900 && q < 1100)) return;
    const d = distance(S.lat, S.lon, a.lat, a.lon);
    if (d <= TFC_QNH_NM && (!best || d < best.d)) best = { hPa: q, icao, d };
  };
  try { const M = typeof _metarRelay !== 'undefined' && _metarRelay.map; if (M) Object.keys(M).forEach(k => look(k, M[k].raw, M[k].obs)); } catch (e) { _swallow(e); }
  try { if (typeof _fpWx !== 'undefined') Object.keys(_fpWx).forEach(k => { const w = _fpWx[k]; if (w && !w.err && !w.stale) look(k, w.raw, w.obsMs); }); } catch (e) { _swallow(e); }
  const v = best ? { hPa: best.hPa, icao: best.icao } : null;
  _tfcQnhC = { t: now, lat: S.lat, lon: S.lon, v };
  return v;
}
// 기압고도(ft) · GPS 타원체 높이(ft) → { alt: 해면 고도(ft), src }
function tfcAltMsl(baro, geom) {
  const q = Number.isFinite(baro) ? tfcQnh() : null;
  if (Number.isFinite(baro) && q) return { alt: Math.round(baro + (q.hPa - 1013.25) * TFC_FT_PER_HPA), src: 'qnh', qnh: q };
  if (Number.isFinite(geom)) return { alt: Math.round(geom - TFC_GEOID_FT), src: 'geom' };
  if (Number.isFinite(baro)) return { alt: Math.round(baro), src: 'baro' };
  return { alt: null, src: '' };
}
// readsb 형식({ ac:[…] }) → [{ hex, cs, lat, lon, alt(ft 해면), altSrc, gs, trk, vs, type, reg, age(s), at(ms) }]
// fetchT — 받은 때(ms). at = 마지막 위치 시각
function adsbParse(j, fetchT) {
  fetchT = fetchT || Date.now();
  const ac = j && (Array.isArray(j.ac) ? j.ac : Array.isArray(j.aircraft) ? j.aircraft : []);
  return ac.map(a => {
    const lat = +a.lat, lon = +a.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const am = a.alt_baro === 'ground' ? { alt: 0, src: '' }
      : tfcAltMsl(a.alt_baro != null && Number.isFinite(+a.alt_baro) ? +a.alt_baro : NaN, a.alt_geom != null && Number.isFinite(+a.alt_geom) ? +a.alt_geom : NaN);
    const alt = am.alt, age = Number.isFinite(+a.seen_pos) ? +a.seen_pos : Number.isFinite(+a.seen) ? +a.seen : 0;
    return { hex: String(a.hex || '').toLowerCase(), cs: String(a.flight || a.r || a.hex || '').trim(), lat, lon, alt, altSrc: am.src, at: fetchT - age * 1000,
             gnd: a.alt_baro === 'ground', gs: Number.isFinite(+a.gs) ? Math.round(+a.gs) : null,
             trk: Number.isFinite(+a.track) ? +a.track : Number.isFinite(+a.true_heading) ? +a.true_heading : null,
             vs: Number.isFinite(+a.baro_rate) ? +a.baro_rate : Number.isFinite(+a.geom_rate) ? +a.geom_rate : 0,
             type: a.t || '', reg: a.r || '', age };
  }).filter(a => a && a.age < ADSB_STALE_S && a.hex !== adsbOwnHex);
}
// 내 기준 — 거리 · 방위 · 높이차(+ 위) · 위협 수준(warn: 2NM·±1,000ft · caution: 5NM·±2,000ft)
function trafficRel(a, lat, lon, altFt) {
  const d = distance(lat, lon, a.lat, a.lon), brg = bearing(lat, lon, a.lat, a.lon);
  const dAlt = a.alt != null && altFt != null ? Math.round(a.alt - altFt) : null;
  const lv = a.gnd ? '' : d <= TFC_WARN_NM && (dAlt == null || Math.abs(dAlt) <= TFC_WARN_FT) ? 'warn'
    : d <= TFC_CAUTION_NM && (dAlt == null || Math.abs(dAlt) <= TFC_WARN_FT * 2) ? 'caution' : '';
  return { d, brg, dAlt, lv };
}
async function adsbFetch() {
  if (_adsbBusy) return _adsb;
  _adsbBusy = true;
  try {
    for (let i = 0; i < ADSB_SRC.length; i++) {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 6000);
      try {
        const r = await fetch(ADSB_SRC[i](S.lat, S.lon, ADSB_NM), { signal: ctl.signal, cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const ft = Date.now();
        _adsb = { list: adsbParse(await r.json(), ft), t: ft, err: '', src: i ? 'airplanes.live' : 'adsb.lol' };
        return _adsb;
      } catch (e) { _swallow(e); } finally { clearTimeout(tm); }
    }
    // 받지 못했다 — 옛 목록은 두되(항공기마다 제 나이로 사라진다) 받은 시각(t)은 그대로 둔다
    _adsb = Object.assign({}, _adsb, { err: '받지 못함', tryT: Date.now() });
    return _adsb;
  } finally { _adsbBusy = false; _adsbDraw(); }
}
// 많은 교통 — 기호는 hex 마다 한 번 만들어 두고 위치만 옮긴다(매번 다 지우고 새로 만들면 수백 대에서 끊긴다).
// 가까운 TFC_FULL_MAX 대만 기호 · 그보다 먼 것은 캔버스 점 하나씩(가볍다). 글자는 가까운 TFC_LABEL_MAX 대와
// 경고 · 주의 대상만, 지도를 멀리 볼 때(줌 TFC_LABEL_ZOOM 미만)는 경고 · 주의만.
const TFC_FULL_MAX = 60, TFC_LABEL_MAX = 30, TFC_LABEL_ZOOM = 9;
const _adsbMk = new Map();          // hex → { m, sig }
let _adsbDots = null, _tfcCanvas = null;
function _tfcCol(a, rel) { return rel.lv === 'warn' ? '#ff5252' : rel.lv === 'caution' ? '#ffab40' : a.gnd ? '#78909c' : '#4fc3f7'; }
function _tfcAlt(a, rel) { return rel.dAlt == null ? '' : `${rel.dAlt >= 0 ? '+' : '−'}${String(Math.round(Math.abs(rel.dAlt) / 100)).padStart(2, '0')}${a.vs > 300 ? '↑' : a.vs < -300 ? '↓' : ''}`; }
function _tfcIcon(a, rel, label = true) {
  const col = _tfcCol(a, rel), alt = _tfcAlt(a, rel);
  return L.divIcon({ className: 'tfc-ic', iconSize: [28, 28], iconAnchor: [14, 14],
    html: `<svg viewBox="0 0 24 24" width="22" height="22" style="transform:rotate(${a.trk || 0}deg)"><path d="M12 2l5 18-5-4-5 4z" fill="${col}" stroke="#000" stroke-width="1.2"/></svg>` +
      (label ? `<span class="tfc-l" style="color:${col}">${escHtml(a.cs || a.hex)}${alt ? '<br>' + alt : ''}</span>` : '') });
}
// 높이를 어떻게 맞췄는가 — 믿을 수 있는 정도
function _tfcAltNote(a) {
  if (a.gnd || a.alt == null) return '';
  if (a.altSrc === 'qnh') return ' (기압고도 보정 · ±100ft)';
  if (a.altSrc === 'geom') return ' (GPS 고도 · ±150ft)';
  if (a.altSrc === 'baro') return ' (기압고도 보정 없음 · ±수백 ft)';
  return '';
}
function _tfcPopup(a, rel) {
  return `<b>${escHtml(a.cs || a.hex)}</b> ${escHtml(a.type)} ${escHtml(a.reg)}<br>` +
    `${a.gnd ? '지상' : a.alt != null ? a.alt.toLocaleString() + 'ft' + _tfcAltNote(a) : '고도 모름'}${a.gs != null ? ' · ' + a.gs + 'kt' : ''}${a.trk != null ? ' · ' + Math.round(a.trk) + '°' : ''}<br>` +
    `내 위치에서 ${Math.round(rel.brg)}° ${rel.d.toFixed(1)}NM${rel.dAlt != null ? ` · ${rel.dAlt >= 0 ? '위' : '아래'} ${Math.abs(rel.dAlt).toLocaleString()}ft` : ''}` +
    `<br><small>${escHtml(a.src || _adsb.src)} · ${Math.round(a.age)}초 전 · 참고용</small>`;
}
function _adsbClear() {
  if (_adsbLayer) { try { leafMap.removeLayer(_adsbLayer); } catch (e) { _swallow(e); } _adsbLayer = null; }
  if (_adsbDots) { try { leafMap.removeLayer(_adsbDots); } catch (e) { _swallow(e); } _adsbDots = null; }
  _adsbMk.clear();
}
function _adsbDraw() {
  if (typeof leafMap === 'undefined') return;
  _adsbTag();
  const list = adsbOn ? adsbList() : [];
  if (!list.length) { _adsbClear(); return; }
  if (!_adsbLayer) _adsbLayer = L.layerGroup().addTo(leafMap);
  const rows = list.map(a => ({ a, rel: trafficRel(a, S.lat, S.lon, S.alt) })).sort((x, y) => x.rel.d - y.rel.d);
  const far = leafMap.getZoom() < TFC_LABEL_ZOOM, keep = new Set();
  rows.slice(0, TFC_FULL_MAX).forEach(({ a, rel }, i) => {
    const label = !!rel.lv || (!far && i < TFC_LABEL_MAX);
    const sig = `${_tfcCol(a, rel)}|${Math.round(a.trk || 0)}|${label ? (a.cs || a.hex) + _tfcAlt(a, rel) : ''}`;
    let e = _adsbMk.get(a.hex);
    if (!e) {
      e = { m: L.marker([a.lat, a.lon], { icon: _tfcIcon(a, rel, label), keyboard: false, zIndexOffset: 400 }).bindPopup('').addTo(_adsbLayer), sig };
      _adsbMk.set(a.hex, e);
    } else {
      e.m.setLatLng([a.lat, a.lon]);
      if (e.sig !== sig) { e.m.setIcon(_tfcIcon(a, rel, label)); e.sig = sig; }
    }
    e.m.setZIndexOffset(rel.lv === 'warn' ? 600 : rel.lv ? 500 : 400);
    e.m.setPopupContent(_tfcPopup(a, rel));
    keep.add(a.hex);
  });
  _adsbMk.forEach((e, hex) => { if (!keep.has(hex)) { _adsbLayer.removeLayer(e.m); _adsbMk.delete(hex); } });
  // 먼 것 — 캔버스 점(눌러도 아무 일 없다. 가까워지면 기호가 된다)
  const rest = rows.slice(TFC_FULL_MAX);
  if (!rest.length) { if (_adsbDots) { leafMap.removeLayer(_adsbDots); _adsbDots = null; } return; }
  if (!_tfcCanvas) _tfcCanvas = L.canvas({ padding: 0.2 });
  if (_adsbDots) _adsbDots.clearLayers(); else _adsbDots = L.layerGroup().addTo(leafMap);
  rest.forEach(({ a, rel }) => L.circleMarker([a.lat, a.lon], { renderer: _tfcCanvas, radius: 2.5, weight: 0, fillColor: _tfcCol(a, rel), fillOpacity: 0.85, interactive: false }).addTo(_adsbDots));
}
function _adsbTag() {
  let el = document.getElementById('tfc-tag');
  const wrap = document.getElementById('map-wrap');
  const ais = typeof aisOn !== 'undefined' && aisOn;
  if (!adsbOn && !ais) { if (el) el.remove(); return; }
  if (!el && wrap) { el = document.createElement('div'); el.id = 'tfc-tag'; wrap.appendChild(el); }
  if (!el) return;
  if (!adsbOn) { el.className = ''; el.innerHTML = '⛴'; try { _rxTagSync(); } catch (e) { _swallow(e); } return; }
  const list = adsbList(), near = list.map(a => trafficRel(a, S.lat, S.lon, S.alt)).filter(r => r.lv);
  // 인터넷 자료가 묵었으면(받지 못함 · 오프라인) 늘 알린다 — 수신기가 살아 있으면 인터넷은 쉬는 것이라 빼고
  const rx = typeof rxLive === 'function' && rxLive();
  let stale = '';
  if (!rx && adsbNetStale()) {
    const why = navigator.onLine === false ? '오프라인' : _adsb.err || '받는 중';
    stale = _adsb.t ? `ADS-B ${why} · ${Math.round((Date.now() - _adsb.t) / 1000)}초 전 자료` : `ADS-B ${why}`;
  }
  el.className = near.some(r => r.lv === 'warn') ? 'warn' : near.length ? 'caution' : stale ? 'stale' : '';
  el.innerHTML = `${icon('plane', 's')} ${stale && !list.length ? stale : `주변 ${list.length}대${near.length ? ` · 가까움 ${near.length}` : ''}${stale ? ' · ' + stale : ''}`}`;
  try { if (typeof _rxTagSync === 'function') _rxTagSync(); } catch (e) { _swallow(e); }
}
// 가까운 항공기 TRAFFIC 경고(한 대에 1분에 한 번) — 인터넷 자료(10초) · 수신기(1초) 둘 다 여기로
function trafficAlertsCheck() {
  if (!_trFlying()) return;
  const now = Date.now();
  adsbList().forEach(a => {
    const rel = trafficRel(a, S.lat, S.lon, S.alt);
    if (rel.lv !== 'warn' || now - (_tfcWarned.get(a.hex) || 0) < 60000) return;
    _tfcWarned.set(a.hex, now);
    const clock = Math.round(((rel.brg - S.hdg + 360) % 360) / 30) || 12;
    uiToast(`TRAFFIC ${clock}시 방향 ${rel.d.toFixed(1)}NM${rel.dAlt != null ? ` · ${rel.dAlt >= 0 ? '위' : '아래'} ${Math.abs(rel.dAlt).toLocaleString()}ft` : ''} (${a.cs || a.hex})`, 'warn', 8000);
    try { voiceSay(`트래픽, ${clock}시 방향.`, 'traffic', 20000); } catch (e) { _swallow(e); }
  });
}
function trafficTick() {
  if (!adsbOn || appHidden()) return;
  // 수신기가 살아 있으면 인터넷으로 받지 않는다(수신기가 1초마다 그리고 경고한다)
  if (typeof rxLive === 'function' && rxLive()) return;
  // 오프라인 — 받지는 못해도 묵은 항공기는 지우고 표에 알린다
  if (navigator.onLine === false) { _adsbDraw(); return; }
  if (typeof batSaverOn === 'function' && batSaverOn() && Date.now() - _adsb.t < 19000) return;   // 절전 — 20초마다
  adsbFetch().then(trafficAlertsCheck).catch(_swallow);
}
appEvery('adsb', ADSB_EVERY_MS, trafficTick);
function adsbToggle(on) {
  adsbOn = typeof on === 'boolean' ? on : !adsbOn;
  _trSave('adsbOn', adsbOn);
  if (adsbOn) { uiToast('주변 항공기 — 공개 ADS-B 자료(지연 · 누락 있음, 참고용)', '', 4000); trafficTick(); }
  _adsbDraw(); _lyPanelSync();
}
async function adsbOwnHexSet() {
  const v = await uiPrompt('내 기체의 ADS-B 코드(16진수 6자리, 예: 71c123) — 지도에서 내 기체를 뺍니다. 비우면 지웁니다.', adsbOwnHex);
  if (v == null) return;
  const h = String(v).trim().toLowerCase();
  if (h && !/^[0-9a-f]{6}$/.test(h)) { uiAlert('16진수 6자리로 넣어 주세요 (예: 71c123)'); return; }
  adsbOwnHex = h;
  try { localStorage.setItem('adsbOwnHex', h); } catch (e) { _swallow(e); }
  uiToast(h ? `내 기체 ${h} 를 뺍니다` : '내 기체 코드를 지웠습니다');
}

// ══════════════════════════════════════════════════════════════════
//  9. 드론 · 초경량비행장치 비행구역
// ══════════════════════════════════════════════════════════════════
// UA_AREAS = [{ id, name, alt, poly:[[lat,lon],…] }] — AIP ENR 5.5(자료 갱신으로 들어온다).
// 그 구역 둘레에서는 드론 · 패러글라이더 · 초경량기가 많이 뜬다. 지도에 초록 빗금으로 그리고,
// 날 때 들어가거나 1NM 안으로 다가가면 한 번 알린다. 금지(P) · 제한(R) · 관제권은 공역 층에 있다
// (국내에서 드론은 그곳에서 승인을 받아야 날 수 있다).
const UA_NEAR_NM = 1;
let droneOn = _trOn('droneOn', true), _droneLayer = null;
const _uaWarned = new Map();
function uaAreas() { return typeof UA_AREAS !== 'undefined' && Array.isArray(UA_AREAS) ? UA_AREAS.filter(a => a && Array.isArray(a.poly) && a.poly.length >= 3) : []; }
function _uaDist(a, lat, lon) { try { return _aspcDistNM(a, lat, lon); } catch (e) { return Infinity; } }
function _droneDraw() {
  if (typeof leafMap === 'undefined') return;
  if (_droneLayer) { try { leafMap.removeLayer(_droneLayer); } catch (e) { _swallow(e); } _droneLayer = null; }
  const A = uaAreas();
  if (!droneOn || !A.length) return;
  _droneLayer = L.layerGroup();
  A.forEach(a => L.polygon(a.poly, { color: '#66bb6a', weight: 1.5, dashArray: '2 4', fillColor: '#66bb6a', fillOpacity: 0.14 })
    .bindPopup(`<b style="color:#66bb6a">${escHtml(a.id || '')} ${escHtml(a.name || '')}</b><br>초경량비행장치 비행구역${a.alt ? ' · ' + escHtml(a.alt) : ''}<br>드론 · 패러글라이더 · 초경량기 주의`)
    .addTo(_droneLayer));
  _droneLayer.addTo(leafMap);
}
function droneToggle(on) {
  droneOn = typeof on === 'boolean' ? on : !droneOn;
  _trSave('droneOn', droneOn);
  _droneDraw(); _lyPanelSync();
}
function uaRouteHits() {
  const A = uaAreas();
  if (!A.length || !S.wps || S.wps.length < 2) return [];
  const pts = _routeSamples(0.5);
  return A.filter(a => pts.some(p => _uaDist(a, p.lat, p.lon) <= 0.3));
}
function droneTick() {
  if (!droneOn || !_trFlying()) return;
  const now = Date.now();
  uaAreas().forEach(a => {
    const d = _uaDist(a, S.lat, S.lon);
    if (d > UA_NEAR_NM || now - (_uaWarned.get(a.id || a.name) || 0) < 15 * 60e3) return;
    _uaWarned.set(a.id || a.name, now);
    uiToast(`${d <= 0 ? '들어옴' : d.toFixed(1) + 'NM 앞'} — 초경량비행장치 비행구역 ${a.id || ''} ${a.name || ''}: 드론 · 패러글라이더 주의`, 'warn', 8000);
    try { voiceSay('초경량 비행구역, 주의.', 'uaarea', 300000); } catch (e) { _swallow(e); }
  });
}
appEvery('droneUa', 3000, droneTick, { flying: true });

// ══════════════════════════════════════════════════════════════════
//  10. 경로 따라 비상 착륙 후보
// ══════════════════════════════════════════════════════════════════
const ELC_NM = 5, ELC_CELL = 0.5, ELC_TTL_MS = 60 * 86400e3, ELC_GAP_NM = 5;
const ELC_KO = { apt: '공항', heli: '헬기장', golf: '골프장', stadium: '경기장', pitch: '운동장', park: '공원 잔디' };
const ELC_RANK = { apt: 0, heli: 1, golf: 2, stadium: 3, pitch: 4, park: 5 };
let elcLayerOn = _trOn('elcOn', false), _elcLayer = null;
const _elcMem = new Map();      // 칸 → [[lat, lon, kind, name], …]
const _elcKey = (i, j) => `elc:${i}:${j}`;
function _elcCellOf(lat, lon) { return [Math.floor(lat / ELC_CELL), Math.floor(lon / ELC_CELL)]; }
function _elcGet(k) {
  if (_elcMem.has(k)) return _elcMem.get(k);
  try { const v = JSON.parse(localStorage.getItem(k) || 'null'); if (v && Date.now() - v.t < ELC_TTL_MS) { _elcMem.set(k, v.p); return v.p; } } catch (e) { _swallow(e); }
  return null;
}
function _elcPut(k, p) { _elcMem.set(k, p); try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), p })); } catch (e) { _swallow(e); } }
function elcQuery(b) {
  const bb = b.map(v => v.toFixed(3)).join(',');
  return `[out:json][timeout:25];(nwr["leisure"="golf_course"](${bb});nwr["leisure"="stadium"](${bb});` +
    `nwr["leisure"="pitch"]["sport"~"soccer|baseball|multi|athletics"](${bb});nwr["leisure"="track"]["sport"="athletics"](${bb}););out tags center;`;
}
function elcParse(j) {
  return ((j && j.elements) || []).map(e => {
    const t = e.tags || {}, lat = e.lat != null ? e.lat : e.center && e.center.lat, lon = e.lon != null ? e.lon : e.center && e.center.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const k = t.leisure === 'golf_course' ? 'golf' : t.leisure === 'stadium' ? 'stadium' : 'pitch';
    return [+lat.toFixed(5), +lon.toFixed(5), k, String(t['name:ko'] || t.name || '').slice(0, 40)];
  }).filter(Boolean);
}
function _elcCellsOnRoute() {
  const set = new Map();
  if (!S.wps || S.wps.length < 2) return [];
  _routeSamples(2).forEach(p => {
    const dLat = ELC_NM / 60, dLon = ELC_NM / 60 / Math.cos(p.lat * D2R);
    [[-dLat, -dLon], [-dLat, dLon], [dLat, -dLon], [dLat, dLon], [0, 0]].forEach(([a, b]) => {
      const [i, j] = _elcCellOf(p.lat + a, p.lon + b); set.set(_elcKey(i, j), [i, j]);
    });
  });
  return [...set.entries()];
}
// 경로 칸들의 공터와 헬기장을 받아 둔다(이미 받은 칸은 건너뛴다)
async function elcPrefetch(quiet) {
  const cells = _elcCellsOnRoute();
  if (!cells.length) { if (!quiet) uiAlert('비행계획이 없습니다 — 출발 · 도착을 먼저 넣어 주세요.'); return { done: 0, fail: 0 }; }
  // 헬기장은 13-hazard 의 칸(1°)으로 받는다
  try { cells.forEach(([, [i, j]]) => hzWant(hzCellKey('h', (i + 0.5) * ELC_CELL, (j + 0.5) * ELC_CELL))); } catch (e) { _swallow(e); }
  const todo = cells.filter(([k]) => !_elcGet(k));
  let done = 0, fail = 0;
  const bar = !quiet && todo.length ? uiToast(`비상 착륙 후보 받는 중 0/${todo.length}`, '', 600000) : null;
  for (const [k, [i, j]] of todo) {
    const q = elcQuery([i * ELC_CELL, j * ELC_CELL, (i + 1) * ELC_CELL, (j + 1) * ELC_CELL]);
    let ok = false;
    for (const src of HZ_SRC) {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 25000);
      try {
        const r = await fetch(src, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        _elcPut(k, elcParse(await r.json())); ok = true; break;
      } catch (e) { _swallow(e); } finally { clearTimeout(tm); }
    }
    ok ? done++ : fail++;
    const sp = bar && bar.querySelector('span'); if (sp) sp.textContent = `비상 착륙 후보 받는 중 ${done + fail}/${todo.length}`;
  }
  try { bar && bar.remove(); } catch (e) { _swallow(e); }
  if (!quiet) uiToast(todo.length ? `비상 착륙 후보 — ${done}칸 받음${fail ? ` · 실패 ${fail}` : ''}` : '비상 착륙 후보 — 이미 받아 두었습니다', fail ? 'warn' : '');
  _elcDraw();
  return { done, fail, total: todo.length };
}
// 모든 후보(받아 둔 것) — { lat, lon, kind, name, ident }
function elcAll(lat, lon, nm) {
  const out = [], seen = new Set();
  const push = (la, lo, kind, name, ident) => { const k = `${kind}${la.toFixed(3)}${lo.toFixed(3)}`; if (seen.has(k)) return; seen.add(k); out.push({ lat: la, lon: lo, kind, name, ident }); };
  AIRPORTS_KR.forEach(a => push(a.lat, a.lon, 'apt', a.name, a.icao));
  try { hzHelis().forEach(h => push(h.lat, h.lon, 'heli', h.name || '헬기장', h.icao || 'H')); } catch (e) { _swallow(e); }
  const cells = new Set();
  if (lat != null) { const r = Math.ceil((nm || ELC_NM) / 60 / ELC_CELL) + 1, [ci, cj] = _elcCellOf(lat, lon); for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) cells.add(_elcKey(ci + a, cj + b)); }
  else _elcCellsOnRoute().forEach(([k]) => cells.add(k));
  cells.forEach(k => (_elcGet(k) || []).forEach(p => push(p[0], p[1], p[2], p[3] || ELC_KO[p[2]], ELC_KO[p[2]])));
  return out;
}
// 경로 따라 — 후보 목록(경로에서 떨어진 거리 · 경로 위치)과 후보가 없는 구간
function elcRoute(nm) {
  const R = nm || ELC_NM;
  if (!S.wps || S.wps.length < 2) return null;
  const pts = _routeSamples(1);
  let along = 0; pts.forEach((p, i) => { if (i) along += distance(pts[i - 1].lat, pts[i - 1].lon, p.lat, p.lon); p.at = along; });
  const all = elcAll();
  const cands = [];
  all.forEach(c => {
    let best = null;
    pts.forEach(p => { const d = distance(p.lat, p.lon, c.lat, c.lon); if (d <= R && (!best || d < best.d)) best = { d, at: p.at }; });
    if (best) cands.push(Object.assign({}, c, { off: best.d, at: best.at }));
  });
  // 0.5NM 마다 가장 가까운 후보까지 — R 넘게 비는 구간
  const gaps = [];
  let g0 = null;
  pts.forEach((p, i) => {
    const near = cands.some(c => distance(p.lat, p.lon, c.lat, c.lon) <= R);
    if (!near && g0 == null) g0 = p.at;
    if ((near || i === pts.length - 1) && g0 != null) { const end = near ? p.at : along; if (end - g0 >= 1) gaps.push({ from: g0, to: end, nm: end - g0 }); g0 = null; }
  });
  cands.sort((a, b) => a.at - b.at || ELC_RANK[a.kind] - ELC_RANK[b.kind]);
  return { cands, gaps, total: along, loaded: _elcCellsOnRoute().filter(([k]) => _elcGet(k)).length, cells: _elcCellsOnRoute().length };
}
// 지금 위치에서 가까운 후보(앞쪽 먼저)
function elcNearest(n) {
  return elcAll(S.lat, S.lon, 15).map(c => {
    const d = distance(S.lat, S.lon, c.lat, c.lon), brg = bearing(S.lat, S.lon, c.lat, c.lon);
    const off = Math.abs(((brg - S.hdg + 540) % 360) - 180);
    return Object.assign({}, c, { d, brg, ahead: off <= 90 });
  }).filter(c => c.d <= 15).sort((a, b) => (a.d * (a.ahead ? 1 : 1.3)) - (b.d * (b.ahead ? 1 : 1.3)) || ELC_RANK[a.kind] - ELC_RANK[b.kind]).slice(0, n || 6);
}
function elcDirect(i) {
  const c = (window._elcLast || [])[+i];
  if (!c) return;
  mapDirectToPoint(c.kind === 'apt' ? c.ident : (ELC_KO[c.kind] || '후보').slice(0, 5), c.lat, c.lon);
}
const ELC_COL = { apt: '#00e5ff', heli: '#4fc3f7', golf: '#7cb342', stadium: '#aed581', pitch: '#c5e1a5', park: '#c5e1a5' };
function _elcDraw() {
  if (typeof leafMap === 'undefined') return;
  if (_elcLayer) { try { leafMap.removeLayer(_elcLayer); } catch (e) { _swallow(e); } _elcLayer = null; }
  if (!elcLayerOn) return;
  const R = elcRoute();
  if (!R) return;
  _elcLayer = L.layerGroup();
  R.cands.filter(c => c.kind !== 'apt').forEach(c => L.circleMarker([c.lat, c.lon], { radius: 6, color: '#0b1a10', weight: 1.5, fillColor: ELC_COL[c.kind], fillOpacity: 0.95 })
    .bindTooltip(`${ELC_KO[c.kind]} ${escHtml(c.name || '')} · 경로에서 ${c.off.toFixed(1)}NM`).addTo(_elcLayer));
  _elcLayer.addTo(leafMap);
}
function elcLayerToggle(on) {
  elcLayerOn = typeof on === 'boolean' ? on : !elcLayerOn;
  _trSave('elcOn', elcLayerOn);
  if (elcLayerOn && navigator.onLine !== false) elcPrefetch(true).catch(_swallow);
  _elcDraw(); _lyPanelSync();
}
appOn('plan:list', () => { if (elcLayerOn) _elcDraw(); });
function elcListHtml(list, from) {
  window._elcLast = list;
  return list.map((c, i) => `<div class="elc-row"><span class="elc-k" style="border-color:${ELC_COL[c.kind]};color:${ELC_COL[c.kind]}">${ELC_KO[c.kind]}</span>` +
    `<span class="elc-n"><b>${escHtml(c.kind === 'apt' ? c.ident : c.name || ELC_KO[c.kind])}</b>${c.kind === 'apt' ? ' ' + escHtml(c.name) : ''}` +
    `<small>${from === 'here' ? `${Math.round(toMag(c.brg))}° ${c.d.toFixed(1)}NM${c.ahead ? '' : ' (뒤쪽)'}` : `경로 ${c.at.toFixed(0)}NM 지점 · 옆 ${c.off.toFixed(1)}NM`}</small></span>` +
    `<span ${act('elcDirect', i)} class="ui-btn sm">D→</span></div>`).join('');
}
// 비상 화면 — 가까운 착륙 후보
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'EMERG') return;
  const L6 = elcNearest(6);
  const box = document.createElement('div');
  box.className = 'elc-box';
  box.innerHTML = `<div class="elc-h">가까운 착륙 후보 <small>공항 · 헬기장 · 공터(OSM, 받아 둔 곳)</small></div>` +
    (L6.length ? elcListHtml(L6, 'here') : `<div class="elc-none">15NM 안에 받아 둔 후보가 없습니다</div>`);
  const ref = container.querySelector('.em-card');
  if (ref) ref.before(box); else container.appendChild(box);
});
// 브리핑 — 후보 수와 빈 구간
appOn('brief:data', B => {
  const R = elcRoute();
  if (R) B.elc = { n: R.cands.length, heli: R.cands.filter(c => c.kind === 'heli').length, open: R.cands.filter(c => !/apt|heli/.test(c.kind)).length,
                   gaps: R.gaps, loaded: R.loaded, cells: R.cells };
  B.ua = uaRouteHits();
});
appOn('brief:text', B => {
  const L = [];
  if (B.elc) L.push(`비상 착륙 후보(경로 ${ELC_NM}NM 안) ${B.elc.n}곳 — 헬기장 ${B.elc.heli} · 공터 ${B.elc.open}` +
    (B.elc.gaps.length ? ` · 후보 없는 구간: ${B.elc.gaps.map(g => `${g.from.toFixed(0)}~${g.to.toFixed(0)}NM`).join(', ')}` : ''));
  if (B.ua && B.ua.length) L.push(`초경량비행장치 비행구역 통과: ${B.ua.map(a => a.id || a.name).join(', ')} — 드론·패러글라이더 주의`);
  return L.length ? '\n' + L.join('\n') : '';
});
appOn('brief:secs', (B, sec, li) => {
  if (!B.elc) return '';
  const E = B.elc;
  return sec('elc', `비상 착륙 후보 ${E.n}곳`,
    li(`경로 양옆 ${ELC_NM}NM — 공항 · 헬기장 ${E.heli} · 공터(골프장 · 경기장 · 운동장) ${E.open}`) +
    (E.gaps.length ? E.gaps.map(g => li(`${g.from.toFixed(0)}~${g.to.toFixed(0)}NM 구간 ${g.nm.toFixed(0)}NM 동안 후보 없음`, g.nm >= ELC_GAP_NM * 2 ? 'bad' : 'warn')).join('') : li('후보 없는 구간 없음')) +
    (E.loaded < E.cells ? li(`공터 자료 ${E.loaded}/${E.cells}칸만 받음 — <span class="ui-btn sm" ${act('elcPrefetch')}>후보 받기</span>`, 'dim') : '') +
    (B.ua && B.ua.length ? li(`초경량비행장치 비행구역 통과 — ${B.ua.map(a => escHtml(a.id || a.name)).join(', ')} (드론·패러글라이더 주의)`, 'warn') : ''));
});

// ── 레이어 패널 줄 ───────────────────────────────────────────────
appOn('layers:rows', () => `<div class="aspc-grp" style="color:#4fc3f7;">교통 · 비상</div>` +
  `<label class="aspc-item"><input type="checkbox" ${adsbOn ? 'checked' : ''} data-onchange="adsbToggle()"><span style="color:#4fc3f7;">▲</span> 주변 항공기 ADS-B <span style="color:#8a97a5;font-size:11px;">공개 수신망 · 참고용</span></label>` +
  `<label class="aspc-item"><input type="checkbox" ${droneOn ? 'checked' : ''} data-onchange="droneToggle()"><span style="color:#66bb6a;">▨</span> 드론 · 초경량 비행구역 <span style="color:#8a97a5;font-size:11px;">${uaAreas().length ? `UA ${uaAreas().length}곳` : '자료 받기 전'}</span></label>` +
  `<label class="aspc-item"><input type="checkbox" ${elcLayerOn ? 'checked' : ''} data-onchange="elcLayerToggle()"><span style="color:#7cb342;">●</span> 경로 비상 착륙 후보 <span style="color:#8a97a5;font-size:11px;">헬기장 · 공터(OSM)</span></label>`);
_SETTINGS_EXTRA.push({ grp: 'alert', fn: (TOG, ACT) => ACT(act('adsbOwnHexSet'), `내 기체 ADS-B 코드 ${adsbOwnHex || '없음'}`, '주변 항공기 표시에서 내 기체를 뺍니다(트랜스폰더 16진수 6자리)') });

(function trCss() {
  const st = document.createElement('style');
  st.textContent = `
.tfc-ic { background:none; border:0; } .tfc-ic svg { display:block; margin:3px; }
.tfc-l { position:absolute; left:24px; top:0; font:700 10px/1.1 -apple-system,Segoe UI,Roboto,sans-serif; white-space:nowrap; text-shadow:0 0 3px #000,0 0 2px #000; }
#tfc-tag { position:absolute; right:8px; bottom:calc(env(safe-area-inset-bottom,0px) + 96px); z-index:1100; background:rgba(8,14,20,.88); border:1px solid #3a4653;
  border-radius:8px; color:#9fd8f7; font:600 11px/1.3 -apple-system,Segoe UI,Roboto,sans-serif; padding:4px 8px; display:flex; align-items:center; gap:4px; }
#tfc-tag.caution { border-color:#ffab40; color:#ffcc80; } #tfc-tag.warn { border-color:#ff5252; color:#ff8a80; background:rgba(40,8,8,.92); }
.elc-box { border:1px solid #2e4a2e; border-radius:6px; padding:6px; margin:6px 0; background:#0a120c; }
.elc-h { color:#9ccc65; font-weight:700; font-size:12px; margin-bottom:4px; } .elc-h small { color:#6b7a88; font-weight:400; }
.elc-row { display:flex; align-items:center; gap:6px; padding:4px 0; border-top:1px solid #16241a; }
.elc-k { border:1px solid; border-radius:4px; font-size:10px; padding:1px 4px; flex-shrink:0; min-width:38px; text-align:center; }
.elc-n { flex:1; min-width:0; color:#cdd6df; font-size:12px; overflow:hidden; text-overflow:ellipsis; } .elc-n small { display:block; color:#8a97a5; font-size:10px; }
.elc-none { color:#6b7a88; font-size:11px; padding:4px 0; }`;
  document.head.appendChild(st);
})();

appRegister({ adsbToggle, adsbOwnHexSet, droneToggle, elcLayerToggle, elcPrefetch, elcDirect });
try { _droneDraw(); if (adsbOn) trafficTick(); if (elcLayerOn) _elcDraw(); } catch (e) { _swallow(e); }
window.addEventListener('load', () => { try { _droneDraw(); } catch (e) { _swallow(e); } });   // 자료 파일이 뒤에 읽혀도
