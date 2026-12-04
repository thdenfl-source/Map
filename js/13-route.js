// ══════════════════════════════════════════════════════════════════
//  13-route — 경로 기상 · 연료 경고 · 지도에서 경로 고치기
// ══════════════════════════════════════════════════════════════════

// ──────────────────────────────────────────────────────────────────
//  출발·도착 기상(METAR) — PLAN 요약 아래
// ──────────────────────────────────────────────────────────────────
// 시정·운고로 VFR(초록) · 주의(주황, 시정 5km 미만 또는 운고 1,500ft 미만) ·
// IFR(빨강, 시정 1.5km 미만 또는 운고 500ft 미만) 을 가른다.
const WX_TTL_MS = 10 * 60 * 1000;
const _fpWx = {};                 // icao → { raw, cat, vis, ceil, t(받은 때), obsMs(관측), stale, src, official } | { err, t }
let _fpWxP = null;               // 받는 중인 일(겹쳐 받지 않는다)
const _fpTaf = {};                // icao → TAF(09-session tafGet) | null(없음)

function metarParse(raw) {
  const r = { vis: null, ceil: null };
  const toks = String(raw || '').toUpperCase().split(/\s+/);
  if (toks.includes('CAVOK')) r.vis = 10000;
  for (const t of toks) {
    if (r.vis == null && /^\d{4}$/.test(t) && !/^\d{4}Z$/.test(t)) r.vis = +t;
    let m = t.match(/^(P?)(\d{1,2})SM$/);
    if (r.vis == null && m) r.vis = Math.round(+m[2] * 1609);
    m = t.match(/^(BKN|OVC|VV)(\d{3})/);
    if (m) { const ft = +m[2] * 100; if (r.ceil == null || ft < r.ceil) r.ceil = ft; }
  }
  const v = r.vis == null ? 10000 : r.vis, c = r.ceil == null ? Infinity : r.ceil;
  r.cat = (v < 1500 || c < 500) ? 'IFR' : (v < 5000 || c < 1500) ? 'MVFR' : 'VFR';
  if (typeof metarWind === 'function') r.wind = metarWind(raw);   // 바람(13-ops — 개인 기준 · 측풍)
  return r;
}
// 비행계획의 출발·도착 — 공항이면 그 공항, 아니면 15NM 안의 가장 가까운 공항
function _fpWxPick(w) {
  const exact = AIRPORTS_KR.find(a => a.icao === String(w.ident).toUpperCase());
  if (exact) return exact.icao;
  let best = null, bd = 15;
  AIRPORTS_KR.forEach(a => { const d = distance(w.lat, w.lon, a.lat, a.lon); if (d < bd) { bd = d; best = a; } });
  return best ? best.icao : null;
}
function fpWxAirports() {
  if (!S.wps.length) return [];
  const out = [_fpWxPick(S.wps[0]), S.wps.length > 1 ? _fpWxPick(S.wps[S.wps.length - 1]) : null].filter(Boolean);
  return [...new Set(out)];
}
// 그 공항에 닿는 때 — 도착 공항이면 ETA(06-nav fpLegTimes), 출발 공항이면 지금. { ms, label }
function fpWxEta(icao) {
  const now = Date.now();
  if (S.wps.length > 1 && _fpWxPick(S.wps[S.wps.length - 1]) === icao && _fpWxPick(S.wps[0]) !== icao) {
    try {
      const LT = fpLegTimes();
      const ms = LT.etaEnd || (LT.totalMin > 0 ? now + LT.totalMin * 60000 : null);
      if (ms > 0 && isFinite(ms)) return { ms, label: 'ETA' };
    } catch (e) { _swallow(e); }
    return { ms: now, label: '지금' };
  }
  return { ms: now, label: '출발(지금)' };
}
// TAF — PLAN 기상 줄 · 브리핑이 함께 쓴다(09-session tafBlockHtml · tafLineText)
function fpTafHtml(icao, fs) {
  const t = _fpTaf[icao];
  if (!t || typeof tafBlockHtml !== 'function') return '';
  const e = fpWxEta(icao);
  return tafBlockHtml(t, { eta: e.ms, etaLabel: e.label, fs });
}
function fpTafText(icao) {
  const t = _fpTaf[icao];
  if (!t || typeof tafLineText !== 'function') return '';
  const e = fpWxEta(icao);
  return tafLineText(t, { eta: e.ms, etaLabel: e.label });
}
// 브리핑 화면 한 줄(13-ops renderBriefScreen 의 li 와 같은 꼴)
function fpTafBriefHtml(icao) {
  const h = fpTafHtml(icao, 12);
  return h ? `<div class="br-li br-taf">${h}</div>` : '';
}
const WX_COL = { VFR: '#00e07a', MVFR: '#ffab40', IFR: '#ff5252' };
const WX_STALE_COL = '#8a97a5';
// 관측이 오래된 METAR 인가 — 받은 때(t)가 아니라 관측 시각(obsMs)으로 잰다(09-session METAR_STALE_MS).
// 관측 시각을 모르는 것(손으로 넣은 것 등)은 오래됐다고 하지 않는다.
function fpWxStale(w, now) {
  if (!w || w.err) return false;
  if (w.stale) return true;
  return w.obsMs > 0 && (now || Date.now()) - w.obsMs > (typeof METAR_STALE_MS === 'number' ? METAR_STALE_MS : 90 * 60e3);
}
// 등급 색 — 오래된 관측이면 VFR(초록)을 주지 않는다. 나쁜 쪽(주의 · IFR)은 오래됐어도 그 색을 둔다(경고는 남긴다).
function fpWxCol(w) {
  if (!w || !w.cat) return '#3a4653';
  return fpWxStale(w) && w.cat === 'VFR' ? WX_STALE_COL : WX_COL[w.cat];
}
function fpWxCatTxt(w) {
  const c = w.cat === 'MVFR' ? '주의' : w.cat;
  return fpWxStale(w) ? c + '?' : c;
}
function fpWxMini() {
  const ap = fpWxAirports();
  if (!ap.length) return '—';
  // 점의 모양도 등급마다 다르다(VFR 동그라미 · MVFR 마름모 · IFR 네모) — 색만으로 가르지 않게
  return ap.map(i => { const w = _fpWx[i], old = fpWxStale(w);
    const tip = w && w.cat ? w.cat + (old ? ` — ${typeof metarAgeTxt === 'function' ? metarAgeTxt(w.obsMs) : '오래된 관측'}(오래됨)` : '') : '기상 없음';
    return `${i}<i class="wx-dot${w && w.cat ? ' wx-' + w.cat : ''}${old ? ' wx-stale' : ''}" title="${escHtml(tip)}" style="background:${fpWxCol(w)}"></i>`; }).join(' ') +
    appCollect('wx:mini', ap).join('');      // 개인 기준 미달 ⚠(13-ops)
}
function fpWxHtml() {
  const ap = fpWxAirports();
  // 받지 못한 공항은 한 줄로 묶는다 — 공항마다 같은 말이 길게 이어지면 목록이 밀려 내려간다
  const errs = ap.filter(i => _fpWx[i] && _fpWx[i].err);
  const errRow = errs.length ? `<div class="fp-wx-row fp-wx-err" data-act="fpWxRefresh" data-arg='[true]' title="다시 받기"><span class="wx-cat" style="border-color:#3a4653;color:#6b7a88;" title="받지 못함">${icon('offline', 's')}</span>` +
    `<span>${errs.join(' · ')} 기상(METAR) 받지 못함 <b class="fp-wx-retry">↻ 다시</b></span></div>` : '';
  const taf = i => { const h = fpTafHtml(i, 10); return h ? `<div class="fp-wx-row fp-taf" style="display:block;padding-left:8px;">${h}</div>` : ''; };
  return errRow + ap.map(i => {
    const w = _fpWx[i];
    if (!w || w.err) return taf(i);
    const col = fpWxCol(w), old = fpWxStale(w);
    const src = w.src || w.obsMs ? `<small class="fp-wx-src${old ? ' old' : ''}">출처: ${escHtml(w.src || '알 수 없음')}` +
      `${w.obsMs && typeof metarAgeTxt === 'function' ? ' · ' + escHtml(metarAgeTxt(w.obsMs)) : ''}${old ? ' — 오래된 관측, 판단하지 않음' : ''}</small>` : '';
    return `<div class="fp-wx-row${old ? ' stale' : ''}"><span class="wx-cat" style="border-color:${col};color:${col};"${old ? ' title="관측이 오래됐습니다"' : ''}>${fpWxCatTxt(w)}</span>` +
      `<span>${escHtml(w.raw)}${src ? ' ' + src : ''}</span></div>` + taf(i);
  }).join('') + appCollect('wx:rows', ap).join('');   // 개인 기준 충족·미달 줄(13-ops)
}
async function fpWxFetchOne(icao) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), 7000);
  try {
    // TAF(공식 중계만) — METAR 와 함께 받는다. 못 받아도 METAR 는 그대로
    const tp = typeof tafGet === 'function' ? tafGet(icao).then(t => { _fpTaf[icao] = t; }, () => { _fpTaf[icao] = null; }) : null;
    // 공식(aviationweather.gov 중계) 먼저 — 없거나 오래됐으면 IVAO · VATSIM(09-session metarGet)
    const m = await metarGet(icao, ctl.signal).finally(() => tp);
    _fpWx[icao] = Object.assign({ raw: m.raw, t: Date.now(), obsMs: m.obsMs, stale: m.stale, src: m.src, official: m.official }, metarParse(m.raw));
  } catch (e) {
    _fpWx[icao] = { err: true, t: Date.now() };
  } finally { clearTimeout(tm); }
}
async function fpWxRefresh(force) {
  // 받는 중이면 그 일이 끝나기를 기다린다 — 새로 받으라는 것이면 그다음에 다시 받는다
  if (_fpWxP) { try { await _fpWxP; } catch (e) { _swallow(e); } if (force !== true) { _fpWxPaint(); return; } }
  const ap = fpWxAirports().filter(i => force === true || !_fpWx[i] || Date.now() - _fpWx[i].t > WX_TTL_MS);
  if (!ap.length) { _fpWxPaint(); return; }
  const job = _fpWxP = Promise.all(ap.map(fpWxFetchOne));
  try { await job; } finally { if (_fpWxP === job) _fpWxP = null; }
  _fpWxPaint();
}
function _fpWxPaint() {
  const a = document.getElementById('fp-wx'), b = document.getElementById('fp-wx-mini');
  if (a) a.innerHTML = fpWxHtml();
  if (b) b.innerHTML = fpWxMini();
}
// PLAN 목록이 그려질 때 오래된 기상은 뒤에서 새로 받는다(화면은 기다리지 않는다)
appOn('plan:list', () => { if (S.wps.length && navigator.onLine !== false) fpWxRefresh(); });

// ──────────────────────────────────────────────────────────────────
//  연료 예비량 경고 — 날고 있을 때, 도착 시 연료가 예비량 아래로 떨어질 것 같으면
// ──────────────────────────────────────────────────────────────────
let _fuelWarned = '';
function fuelWarnTick() {
  const flying = (typeof gpsMode !== 'undefined' && gpsMode) || S.running;
  if (!flying || !S.wps.length) return;
  const LT = fpLegTimes();
  if (!LT.fuel || !LT.fuelLow) { _fuelWarned = ''; return; }
  // 남은 연료(fob)는 날면서 줄어든다 — 입력한 때(at) · 처음 실은 양(fob0)으로 묶어야 같은 알림이 30초마다 되풀이되지 않는다
  const key = S.wps.map(w => w.ident).join('>') + ':' + (LT.fuel.at || LT.fuel.fob0 || LT.fuel.fob);
  if (_fuelWarned === key) return;
  _fuelWarned = key;
  uiToast(`⛽ 도착 시 연료 ${Math.round(LT.fuelEnd)}${LT.fuel.unit} — 예비 ${Math.round(LT.reserve)} 부족 예상`, 'warn', 6000);
  try { if (typeof voiceSay === 'function') voiceSay('연료 예비량 부족 예상', 'fuel-low', 300000, { urgent: true }); } catch (e) { _swallow(e); }
}
appEvery('fuelWarn', 30000, fuelWarnTick, { flying: true });

// ──────────────────────────────────────────────────────────────────
//  지도에서 경로 고치기
// ──────────────────────────────────────────────────────────────────
//   · 경로 선을 눌러 끌면 그 구간 가운데에 새 지점(WPn)이 생기고 손을 뗀 자리에 놓인다
//   · 웨이포인트 점을 눌러 끌면 그 지점이 옮겨진다(이름 있는 지점이면 WPn 으로 바뀐다)
// 살짝 누르기만 하면(8px 안) 종전처럼 설명창이 열린다. 놓은 뒤 6초 동안 되돌릴 수 있다.
const RE_DRAG_PX = 8;
let _reLegLayer = null, _reDrag = null;
function _reNextWpIdent() {
  let n = 0;
  S.wps.forEach(w => { const m = /^WP(\d+)$/.exec(w.ident || ''); if (m) n = Math.max(n, +m[1]); });
  return 'WP' + (n + 1);
}
function _reSnapshot() { return { wps: JSON.parse(JSON.stringify(S.wps)), awp: S.awp, fwp: S.fwp }; }
function _reRestore(s) {
  S.wps = s.wps; S.awp = s.awp; S.fwp = s.fwp;
  updateWpMarkers(); updateNav();
  try { _fplPersist(); fpRender(); } catch (e) { _swallow(e); }
}
// 구간 i(지점 i-1 → i) 사이에 새 지점을 넣는다
function routeInsertAt(i, lat, lon) {
  if (i < 1 || i > S.wps.length - 1 + 1) return null;
  const snap = _reSnapshot();
  const wp = { ident: _reNextWpIdent(), lat: +lat.toFixed(6), lon: +lon.toFixed(6) };
  S.wps.splice(i, 0, wp);
  if (S.awp >= i) S.awp++;
  if (S.fwp >= i) S.fwp++;
  updateWpMarkers(); updateNav();
  try { _fplPersist(); fpRender(); } catch (e) { _swallow(e); }
  uiUndoToast(`${wp.ident} 을(를) 경로에 넣었습니다`, () => _reRestore(snap));
  return wp;
}
function routeMoveWp(i, lat, lon) {
  const w = S.wps[i]; if (!w) return null;
  const snap = _reSnapshot();
  const old = w.ident;
  w.lat = +lat.toFixed(6); w.lon = +lon.toFixed(6);
  // 이름 있는 지점(공항·VOR·픽스)을 옮기면 더는 그 지점이 아니다 — 이름을 바꾼다
  if (!/^WP\d+$/.test(old || '')) { w.ident = _reNextWpIdent(); delete w.phase; }
  delete w.arc;
  updateWpMarkers(); updateNav();
  try { _fplPersist(); fpRender(); } catch (e) { _swallow(e); }
  uiUndoToast(old !== w.ident ? `${old} → ${w.ident} 로 옮겼습니다` : `${w.ident} 을(를) 옮겼습니다`, () => _reRestore(snap));
  return w;
}
function _reGhost(ll) {
  const d = _reDrag; if (!d) return;
  const pts = [];
  if (d.kind === 'insert') pts.push([S.wps[d.i - 1].lat, S.wps[d.i - 1].lon], ll, [S.wps[d.i].lat, S.wps[d.i].lon]);
  else {
    if (d.i > 0) pts.push([S.wps[d.i - 1].lat, S.wps[d.i - 1].lon]);
    pts.push(ll);
    if (d.i < S.wps.length - 1) pts.push([S.wps[d.i + 1].lat, S.wps[d.i + 1].lon]);
  }
  if (!d.line) {
    d.line = L.polyline(pts, { color: '#ffee00', weight: 2.5, dashArray: '4 6', opacity: 0.95, interactive: false }).addTo(leafMap);
    d.dot = L.circleMarker(ll, { radius: 8, color: '#000', weight: 2, fillColor: '#ffee00', fillOpacity: 0.9, interactive: false }).addTo(leafMap);
  } else { d.line.setLatLngs(pts); d.dot.setLatLng(ll); }
}
function _reEnd(ev, cancel) {
  const d = _reDrag; if (!d) return;
  _reDrag = null;
  document.removeEventListener('pointermove', _reMove, true);
  document.removeEventListener('pointerup', _reUp, true);
  document.removeEventListener('pointercancel', _reCancel, true);
  if (d.line) { leafMap.removeLayer(d.line); leafMap.removeLayer(d.dot); }
  try { if (!(typeof mapHdgUp !== 'undefined' && mapHdgUp) && !(typeof followMode !== 'undefined' && followMode)) leafMap.dragging.enable(); } catch (e) { _swallow(e); }
  if (cancel || !d.moved) return;
  const ll = mapClientToLatLng(ev.clientX, ev.clientY);
  if (d.kind === 'insert') routeInsertAt(d.i, ll.lat, ll.lng);
  else routeMoveWp(d.i, ll.lat, ll.lng);
  // 끌기 끝에 따라오는 click 하나가 지도에서 설명창을 열지 않게 — 지도 안의 click 하나만,
  // 잠깐만 삼킨다(문서 전체를 막으면 바로 뒤 '되돌리기' 같은 다른 단추가 먹통이 된다)
  const box = leafMap.getContainer();
  const sw = e => { e.stopPropagation(); e.preventDefault(); box.removeEventListener('click', sw, true); };
  box.addEventListener('click', sw, true);
  setTimeout(() => box.removeEventListener('click', sw, true), 350);
}
function _reMove(ev) {
  const d = _reDrag; if (!d) return;
  if (!d.moved && Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < RE_DRAG_PX) return;
  if (!d.moved) { d.moved = true; try { leafMap.dragging.disable(); leafMap.closePopup(); } catch (e) { _swallow(e); } }
  ev.preventDefault();
  _reGhost(mapClientToLatLng(ev.clientX, ev.clientY));
}
function _reUp(ev) { _reEnd(ev, false); }
function _reCancel(ev) { _reEnd(ev, true); }
function _reStart(kind, i, ev) {
  if (_reDrag || (ev.button != null && ev.button !== 0)) return;
  _reDrag = { kind, i, x0: ev.clientX, y0: ev.clientY, moved: false };
  document.addEventListener('pointermove', _reMove, true);
  document.addEventListener('pointerup', _reUp, true);
  document.addEventListener('pointercancel', _reCancel, true);
}
// 지도가 아래에서 끌기·길게 누르기를 시작하지 않게 — click 은 막지 않는다(설명창)
function _reGuard(el, kind, i) {
  if (!el || el._reBound) return;
  el._reBound = true;
  L.DomEvent.on(el, 'mousedown touchstart', L.DomEvent.stopPropagation);
  el.addEventListener('pointerdown', ev => { ev.stopPropagation(); _reStart(kind, i, ev); });
}
function routeEditBind() {
  if (_reLegLayer) { try { leafMap.removeLayer(_reLegLayer); } catch (e) { _swallow(e); } _reLegLayer = null; }
  const g = L.layerGroup();
  for (let i = 1; i < S.wps.length; i++) {
    const a = S.wps[i - 1], b = S.wps[i];
    if (b.arc) continue;                                    // DME 호 구간은 끌어 고치지 않는다
    const hit = L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: '#000', weight: 22, opacity: 0.001, interactive: true, className: 're-leg' });
    hit._reI = i;
    g.addLayer(hit);
  }
  _reLegLayer = g.addTo(leafMap);
  _reLegLayer.eachLayer(l => _reGuard(l.getElement(), 'insert', l._reI));
  (typeof wpMarkers !== 'undefined' ? wpMarkers : []).forEach((m, i) => _reGuard(m.getElement(), 'move', i));
}
appOn('route:changed', routeEditBind);
try { routeEditBind(); } catch (e) { _swallow(e); }

appRegister({ fpSetWind, fpSetFuel, fpWxRefresh: () => fpWxRefresh(true) });
