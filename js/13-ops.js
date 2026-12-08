// ══════════════════════════════════════════════════════════════════
//  13-ops — 비행 운용 보조
//    · 개인 최저 기상 기준(시정·운고·바람·측풍) — PLAN 기상에 미달을 표시
//    · GPS 위치 오차 원 + 정확도 경고          · 목적지 10NM 접근 카드
//    · 원터치 회항(Divert)                      · 방위·거리 지점(SEL270/15)
//    · 거리 측정 자: 소요 시간 · 기체에서 재기  · 공역 관제 주파수 제안
//    · 이·착륙 시각 자동 기록                   · 출발 전 브리핑 한 장
//    · 자료 기준일 · AIRAC 주기
// ══════════════════════════════════════════════════════════════════

const _op3 = d => String(Math.round(((d % 360) + 360) % 360) || 360).padStart(3, '0');
const _opHm = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const _opDur = min => { const m = Math.max(0, Math.round(min)); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`; };
function _opFlying() { try { return (typeof gpsMode !== 'undefined' && gpsMode) || S.running; } catch (e) { return false; } }
// 뒤 파일이 설정 화면에 보태는 켜고 끄기(09-cdu.js _setToggle 이 찾는다)
const SET_TOGGLES = {};
// 묶음(display · alert · nav · log · app) 마다 보탠 줄 — 09-cdu.js 설정 화면이 묶음 끝에 붙인다
const _SETTINGS_EXTRA = [];
function settingsExtraRows(grp, TOG, ACT) {
  return _SETTINGS_EXTRA.filter(x => x.grp === grp).map(x => { try { return x.fn(TOG, ACT); } catch (e) { _swallow(e); return ''; } }).join('');
}

// ══════════════════════════════════════════════════════════════════
//  개인 최저 기상 기준
// ══════════════════════════════════════════════════════════════════
const MINS_DEF = { vis: 5000, ceil: 1500, wind: 25, xwind: 15 };
const MINS_STEP = { vis: 500, ceil: 100, wind: 1, xwind: 1 };
const MINS_LIM = { vis: [800, 10000], ceil: [300, 5000], wind: [5, 60], xwind: [3, 40] };
function wxMins() {
  try { const m = JSON.parse(localStorage.getItem('wxMins') || 'null'); if (m) return Object.assign({}, MINS_DEF, m); } catch (e) { _swallow(e); }
  return Object.assign({}, MINS_DEF);
}
function wxMinsSet(k, v) {
  const m = wxMins();
  const [lo, hi] = MINS_LIM[k];
  m[k] = Math.max(lo, Math.min(hi, v));
  appStore.set('wxMins', m);
  return m;
}
function wxMinsStep(k, dir) { wxMinsSet(k, wxMins()[k] + MINS_STEP[k] * dir); switchMode('MINS'); try { _fpWxPaint(); } catch (e) { _swallow(e); } }
// METAR 바람 — 08014G25KT · VRB03KT · 27008MPS
function metarWind(raw) {
  const t = String(raw || '').toUpperCase().split(/\s+/).find(x => /^(\d{3}|VRB)\d{2,3}(G\d{2,3})?(KT|MPS)$/.test(x));
  if (!t) return null;
  const m = t.match(/^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)$/);
  const k = m[4] === 'MPS' ? 1.94384 : 1;
  return { dir: m[1] === 'VRB' ? null : +m[1], kt: Math.round(+m[2] * k), gust: m[3] ? Math.round(+m[3] * k) : null };
}
// METAR 바람은 13-route.js metarParse 가 metarWind 를 불러 붙인다
// 활주로 번호(자방위) — '14R/32L' → [140, 320]
function rwyHeadings(id) { return String(id || '').split('/').map(x => parseInt(x, 10) * 10).filter(n => n > 0 && n <= 360); }
// 공항의 가장 좋은 활주로와 정풍·측풍(kt). 바람은 진방위 → 자방위로
function rwyWind(icao, wind) {
  if (!wind || wind.dir == null) return null;
  const rw = RUNWAYS.find(r => r.apt === icao);
  if (!rw || !rw.rwys) return null;
  const wm = toMag(wind.dir), spd = Math.max(wind.kt, wind.gust || 0);
  let best = null;
  rw.rwys.forEach(r => rwyHeadings(r.id).forEach((h, k) => {
    const a = (wm - h) * D2R, head = spd * Math.cos(a), cross = Math.abs(spd * Math.sin(a));
    const end = r.id.split('/')[k];
    if (!best || head > best.head) best = { rwy: end, head: Math.round(head), cross: Math.round(cross), left: Math.sin(a) < 0 };
  }));
  return best;
}
function wxMinsCheck(icao, w) {
  if (!w || w.err || (fpWxStale(w))) return null;   // 오래된 관측으로는 기준 충족을 판단하지 않는다
  const M = wxMins(), bad = [];
  if (w.vis != null && w.vis < M.vis) bad.push(`시정 ${w.vis >= 9999 ? '10km+' : w.vis + 'm'} < ${M.vis}m`);
  if (w.ceil != null && w.ceil < M.ceil) bad.push(`운고 ${uAltC(w.ceil)} < ${uAltC(M.ceil)}`);
  const wd = w.wind;
  if (wd && Math.max(wd.kt, wd.gust || 0) > M.wind) bad.push(`바람 ${wd.kt}${wd.gust ? 'G' + wd.gust : ''}kt > ${M.wind}kt`);
  const rw = rwyWind(icao, wd);
  if (rw && rw.cross > M.xwind) bad.push(`측풍 ${rw.cross}kt(RWY ${rw.rwy}) > ${M.xwind}kt`);
  return { ok: !bad.length, bad, rw };
}
appOn('wx:rows', ap => ap.map(i => {
  const c = wxMinsCheck(i, _fpWx[i]);
  if (!c) return '';
  return c.ok
    ? `<div class="fp-wx-row mins ok"><span class="wx-cat" style="border-color:#2e7d55;color:#7fe0b0;">✓ 기준</span><span>${i} 개인 최저 기상 충족${c.rw ? ` · RWY ${c.rw.rwy} 측풍 ${c.rw.cross}kt` : ''}</span></div>`
    : `<div class="fp-wx-row mins bad"><span class="wx-cat" style="border-color:#ff5252;color:#ff8a80;">✖ 미달</span><span>${i} 개인 기준 미달 — ${c.bad.join(' · ')}</span></div>`;
}).join(''));
appOn('wx:mini', ap => ap.some(i => { const c = wxMinsCheck(i, _fpWx[i]); return c && !c.ok; }) ? ' <b class="wx-mins-bad" title="개인 기준 미달">⚠</b>' : '');
function renderMinsScreen(container, footer, title) {
  title.innerText = 'Personal Minimums';
  const M = wxMins();
  const row = (k, label, val, unit) =>
    `<div class="mins-row"><div class="mins-l">${label}</div>` +
    `<div ${act('wxMinsStep', k, -1)} class="ui-btn sm">−</div><div class="mins-v">${val}<span>${unit}</span></div>` +
    `<div ${act('wxMinsStep', k, 1)} class="ui-btn sm">＋</div></div>`;
  container.innerHTML =
    `<div style="color:#7d8a97;font-size:11px;line-height:1.45;margin:2px 2px 8px;">PLAN 의 출발·도착 METAR 를 이 기준과 견줘, 못 미치면 빨갛게 표시합니다(브리핑·접근 카드에도).</div>` +
    row('vis', '최저 시정', M.vis.toLocaleString(), 'm') +
    row('ceil', '최저 운고', Math.round(altFromFt(M.ceil)).toLocaleString(), unitAlt === 'm' ? 'm' : 'ft') +
    row('wind', '최대 바람(돌풍 포함)', M.wind, 'kt') +
    row('xwind', '최대 측풍', M.xwind, 'kt') +
    `<div ${act('wxMinsReset')} class="ui-btn block sm" style="margin-top:8px;">기본값으로 (5,000m · 1,500ft · 25kt · 15kt)</div>`;
  footer.innerHTML = cduFooter("switchMode('SETTINGS')");
}
// 기본값으로 — 곧장 되돌리되, 6초 동안 되돌릴 수 있게 한다(종전에는 묻지도 되돌리지도 못했다)
function wxMinsReset() {
  let keep = null; try { keep = localStorage.getItem('wxMins'); } catch (e) { _swallow(e); }
  appStore.del('wxMins');
  switchMode('MINS');
  if (keep != null) uiUndoToast('개인 최저 기상을 기본값으로 되돌렸습니다', () => {
    appStore.setStr('wxMins', keep);
    if (window.currentMode === 'MINS') switchMode('MINS');
  });
}
CDU_SCREENS.MINS = renderMinsScreen;
_SETTINGS_EXTRA.push({ grp: 'alert', fn: (TOG, ACT) => { const M = wxMins();
  return ACT(act('switchMode', 'MINS'), '🌦 개인 최저 기상 기준', `시정 ${M.vis.toLocaleString()}m · 운고 ${uAltC(M.ceil)} · 바람 ${M.wind}kt · 측풍 ${M.xwind}kt`); } });

// ══════════════════════════════════════════════════════════════════
//  GPS 위치 오차 원 · 정확도 경고
// ══════════════════════════════════════════════════════════════════
// 브라우저가 알려 주는 정확도(m, 68%)를 기체 둘레 원으로 그린다.
//   ≤ 50m 옅은 청록 · ≤ 100m 노랑 · 그 위로 주황/빨강. 100m 를 넘으면 띠로 알린다.
const ACC_WARN_M = 100, ACC_BAD_M = 500;
let _accCircle = null;
function gpsAccLevel(m) { return m == null ? '' : m > ACC_BAD_M ? 'bad' : m > ACC_WARN_M ? 'warn' : m > 50 ? 'fair' : 'good'; }
function gpsAccTick() {
  const fresh = typeof gpsMode !== 'undefined' && gpsMode && lastGpsMs && Date.now() - lastGpsMs < 8000;
  const acc = fresh && typeof _gpsLastAcc !== 'undefined' ? _gpsLastAcc : null;
  const lvl = gpsAccLevel(acc);
  try {
    if (!acc) { if (_accCircle) { leafMap.removeLayer(_accCircle); _accCircle = null; } }
    else {
      const col = { good: '#00e5ff', fair: '#ffd54f', warn: '#ffab40', bad: '#ff5252' }[lvl];
      if (!_accCircle) _accCircle = L.circle([S.lat, S.lon], { radius: acc, interactive: false, weight: 1, className: 'gps-acc' }).addTo(leafMap);
      _accCircle.setLatLng([S.lat, S.lon]); _accCircle.setRadius(acc);
      _accCircle.setStyle({ color: col, fillColor: col, fillOpacity: lvl === 'good' ? 0.06 : 0.12, opacity: 0.7 });
    }
  } catch (e) { _swallow(e); }
  const el = document.getElementById('acc-alert');
  if (!el) return;
  let cls = '', txt = '';
  const dr = typeof drActive !== 'undefined' && drActive;
  if (!dr && (lvl === 'warn' || lvl === 'bad')) {
    cls = lvl === 'bad' ? 'on' : 'near';
    txt = lvl === 'bad' ? `GPS 오차 큼 ±${uDist(acc / 1852)} — 위치를 믿지 마십시오` : `GPS 정확도 낮음 ±${Math.round(acc)}m`;
  }
  if (el.className !== cls) el.className = cls;
  if (el.textContent !== txt) el.textContent = txt;
}
(function accAlertInit() {
  const st = document.getElementById('alert-stack');
  if (!st || document.getElementById('acc-alert')) return;
  const el = document.createElement('div'); el.id = 'acc-alert'; st.appendChild(el);
})();
appEvery('gpsAcc', 1000, gpsAccTick, { flying: true });

// ══════════════════════════════════════════════════════════════════
//  목적지 접근 카드 — 10NM 안으로 들어서는 순간 한 번
// ══════════════════════════════════════════════════════════════════
const APPR_NM = 10;
let _apprShown = '';
// 목적지와 가장 가까운 공항(3NM 안)
function apprAirport(w) {
  if (!w) return null;
  const ex = AIRPORTS_KR.find(a => a.icao === String(w.ident).toUpperCase());
  if (ex) return ex;
  let best = null, bd = 3;
  AIRPORTS_KR.forEach(a => { const d = distance(w.lat, w.lon, a.lat, a.lon); if (d < bd) { bd = d; best = a; } });
  return best;
}
function _aptFreqs(icao) {
  const out = {};
  try {
    const i = _afldIndexOf(icao);
    const inf = i >= 0 ? AIRFIELD_INFO[i] : null;
    if (inf && (inf.pub || window._afldUnlocked)) {
      const vhf = s => (String(s || '').match(/\b1[1-3]\d\.\d{1,3}\b/g) || []).filter(f => +f >= 118 && +f < 137);
      if (vhf(inf.twr).length) out.TWR = vhf(inf.twr);
      if (vhf(inf.gnd).length) out.GND = vhf(inf.gnd);
      if (vhf(inf.app).length) out.APP = vhf(inf.app);
    }
  } catch (e) { _swallow(e); }
  try {   // 차트 탭에서 AIP TEXT 를 읽어 둔 공항은 ATIS 도
    const c = JSON.parse(localStorage.getItem('aptInfoDB2') || '{}')[icao];
    if (c && c.freqs && c.freqs.ATIS) out.ATIS = c.freqs.ATIS;
  } catch (e) { _swallow(e); }
  return out;
}
function apprInfo() {
  if (!S.wps || S.wps.length < 2) return null;
  const w = S.wps[S.wps.length - 1];
  const d = distance(S.lat, S.lon, w.lat, w.lon);
  const ap = apprAirport(w);
  const gs = _flGsKt();
  const info = { ident: w.ident, d, eteMin: gs > 20 ? d / gs * 60 : null, icao: ap ? ap.icao : null, name: ap ? ap.name : '' };
  if (ap) {
    info.freqs = _aptFreqs(ap.icao);
    const rw = RUNWAYS.find(r => r.apt === ap.icao);
    info.rwys = rw && rw.rwys ? rw.rwys.map(r => r.id) : [];
    info.elev = rw ? rw.elev : null;
    const wx = _fpWx[ap.icao];
    if (wx && !wx.err && !(fpWxStale(wx))) { info.metar = wx.raw; info.mins = wxMinsCheck(ap.icao, wx); }
  } else {
    try { const h = hzNearestHelis(1, w.lat, w.lon)[0]; if (h && h.d < 0.5) info.name = h.name || '헬기장'; } catch (e) { _swallow(e); }
  }
  return info;
}
function apprCardHtml(i) {
  const f = i.freqs || {};
  const fr = ['ATIS', 'TWR', 'GND', 'APP'].filter(k => f[k] && f[k].length)
    .map(k => `<span class="ap-f"><b>${k}</b> ${f[k].slice(0, 2).map(x => `<u ${act('apprPutCom', x)}>${x}</u>`).join(' ')}</span>`).join('');
  const m = i.mins;
  const f1 = ['TWR', 'ATIS', 'APP'].find(k => f[k] && f[k].length);
  // 접힌 모양 — 한 줄 칩(누르면 다시 펼친다)
  const mini = `<div class="ap-mini" ${act('apprExpand')}>🛬 <b>${escHtml(i.icao || i.ident)}</b> ${uDist(i.d)}` +
    `${f1 ? ` · ${f1} ${f[f1][0]}` : ''}${m && !m.ok ? ' · <em>⚠ 기준 미달</em>' : ''} <i>▴</i></div>`;
  return mini + `<div class="ap-h">🛬 목적지 ${escHtml(i.icao || i.ident)} ${escHtml(i.name)} <span>${uDist(i.d)}${i.eteMin != null ? ' · ' + Math.round(i.eteMin) + '분' : ''}</span></div>` +
    (fr ? `<div class="ap-r">${fr}</div>` : `<div class="ap-r dim">주파수 자료 없음 — CDU INFO 를 확인하십시오</div>`) +
    (i.rwys && i.rwys.length ? `<div class="ap-r">RWY ${i.rwys.map(escHtml).join(' · ')}${i.elev != null ? ` · 표고 ${uAltC(i.elev)}` : ''}</div>` : '') +
    (m && m.rw ? `<div class="ap-r">바람 → RWY ${m.rw.rwy} 정풍 ${m.rw.head}kt · 측풍 ${m.rw.cross}kt${m.rw.cross ? (m.rw.left ? '(좌)' : '(우)') : ''}</div>` : '') +
    (m && !m.ok ? `<div class="ap-r bad">⚠ 개인 기준 미달 — ${m.bad.map(escHtml).join(' · ')}</div>` : '') +
    `<div class="ap-b"><span ${act('apprMini')} class="ui-btn sm">▾ 접기</span><span ${act('apprClose')} class="ui-btn sm">닫기</span></div>`;
}
function apprShow(info) {
  let el = document.getElementById('appr-card');
  if (!el) {
    const wrap = document.getElementById('map-wrap'); if (!wrap) return;
    el = document.createElement('div'); el.id = 'appr-card'; wrap.appendChild(el);
  }
  el.innerHTML = apprCardHtml(info);
  el.classList.add('open');
  el.classList.remove('mini');
  // 지도를 오래 가리지 않게 — 잠시 뒤 한 줄 칩으로 접힌다
  clearTimeout(apprShow._t);
  apprShow._t = setTimeout(apprMini, APPR_MINI_MS);
}
const APPR_MINI_MS = 12000;
function apprMini() { const el = document.getElementById('appr-card'); if (el && el.classList.contains('open')) el.classList.add('mini'); }
function apprExpand() {
  const el = document.getElementById('appr-card'); if (!el) return;
  try { const i = apprInfo(); if (i) el.innerHTML = apprCardHtml(i); } catch (e) { _swallow(e); }
  el.classList.remove('mini');
  clearTimeout(apprShow._t);
  apprShow._t = setTimeout(apprMini, APPR_MINI_MS);
}
function apprClose() { const el = document.getElementById('appr-card'); clearTimeout(apprShow._t); if (el) el.classList.remove('open', 'mini'); }
function apprPutCom(f) {
  if (typeof comMemoAdd === 'function') comMemoAdd(f, (apprInfo() || {}).icao || '');
}
function apprTick() {
  if (!_opFlying() || !S.wps || S.wps.length < 2) return;
  const w = S.wps[S.wps.length - 1];
  const key = `${w.ident}:${w.lat.toFixed(4)},${w.lon.toFixed(4)}`;
  const d = distance(S.lat, S.lon, w.lat, w.lon);
  if (d > APPR_NM * 1.5 && _apprShown === key) _apprShown = '';     // 멀어졌다 다시 오면 또
  if (d > APPR_NM || d < 0.5 || _apprShown === key) return;
  _apprShown = key;
  const info = apprInfo();
  if (info && info.icao && navigator.onLine !== false) {
    fpWxRefresh().then(() => { try { if (document.getElementById('appr-card')?.classList.contains('open')) apprShow(apprInfo()); } catch (e) { _swallow(e); } }).catch(_swallow);
  }
  apprShow(info);
  try { if (voiceEnabled()) voiceSay(`목적지 ${voiceIdent(info.icao || info.ident)}, ${APPR_NM} 마일. 착륙 준비.`, 'appr:' + key, 600000); } catch (e) { _swallow(e); }
}
appEvery('approach', 2000, apprTick, { flying: true });

// ══════════════════════════════════════════════════════════════════
//  회항(Divert) — 지금 자리에서 그곳으로 곧장, 계획은 되돌릴 수 있게
// ══════════════════════════════════════════════════════════════════
function divertTo(ident, lat, lon) {
  lat = +lat; lon = +lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  const snap = _reSnapshot();
  S.wps = [{ ident: 'PPOS', lat: S.lat, lon: S.lon }, { ident: String(ident).slice(0, 12), lat, lon }];
  S.awp = 1; S.fwp = -1; S.dtoLive = true;
  try { if (typeof obsOn === 'undefined' || !obsOn) S.crs = bearing(S.lat, S.lon, lat, lon); } catch (e) { _swallow(e); }
  try { dtoMarkOrigin(); } catch (e) { _swallow(e); }
  updateWpMarkers(); updateNav();
  try { _fplPersist(); fpRender(); } catch (e) { _swallow(e); }
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
  const d = distance(S.lat, S.lon, lat, lon), gs = _flGsKt() > 20 ? _flGsKt() : fpPlanKt();
  const min = d / gs * 60;
  let fuel = '';
  // 도착 연료 — fpFuel().fob 는 넣은 양이 아니라 '지금 실린 양'(비행 중 쓴 만큼 뺀 값)이다
  try { const F = fpFuel(); if (F) { const left = F.fob - F.burn * min / 60; fuel = ` · 도착 연료 ${Math.round(left)} ${F.unit}${left < F.burn * F.reserveMin / 60 ? ' ⚠예비 부족' : ''}`; } } catch (e) { _swallow(e); }
  const msg = `↪ 회항 ${ident} · ${_op3(toMag(bearing(S.lat, S.lon, lat, lon)))}° ${uDist(d)} · ${_opDur(min)}${fuel}`;
  const undo = () => { if (typeof _reRestore === 'function') _reRestore(snap); else { S.wps = snap.wps; S.awp = snap.awp; S.fwp = snap.fwp; updateWpMarkers(); updateNav(); } uiToast('원래 계획으로 되돌렸습니다'); };
  if (typeof uiUndoToast === 'function') uiUndoToast(msg, undo); else uiToast(msg);
  try { setSolo('map'); } catch (e) { _swallow(e); }
  return { d, min };
}
// NRST 공항 줄에도 ↪ 회항
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'NRST') return;
  container.querySelectorAll('.nrst-row [data-act="nrstDirect"]').forEach(b => {
    const icao = JSON.parse(b.getAttribute('data-arg') || '[]')[0];
    const a = AIRPORTS_KR.find(x => x.icao === icao);
    if (!a) return;
    b.closest('.nrst-row').classList.add('div');
    b.insertAdjacentHTML('beforebegin', `<div ${act('divertTo', a.icao, a.lat, a.lon)} class="ui-btn danger sm nrst-div" title="회항 — 지금 자리에서 이 공항으로 곧장(비행계획을 바꾼다)">↪ 회항</div>`);
  });
});

// ══════════════════════════════════════════════════════════════════
//  방위·거리 지점 — SEL270/15 · SEL/270/15 · SEL270015
// ══════════════════════════════════════════════════════════════════
function pbdParse(s) {
  const v = String(s || '').trim().toUpperCase();
  let m = v.match(/^([A-Z][A-Z0-9]{1,5})\/?(\d{3})\/(\d{1,3}(?:\.\d)?)$/);
  if (!m) m = v.match(/^([A-Z][A-Z0-9]{1,5}?)(\d{3})(\d{3})$/);
  if (!m) return null;
  const brg = +m[2], dist = +m[3];
  if (brg > 360 || !(dist > 0) || dist > 250) return null;
  return { base: m[1], brgM: brg % 360, dist };
}
function pbdBase(id) {
  const w = S.wps.find(x => String(x.ident).toUpperCase() === id); if (w) return { lat: w.lat, lon: w.lon };
  const a = AIRPORTS_KR.find(x => x.icao === id); if (a) return { lat: a.lat, lon: a.lon };
  if (typeof ENR_VORS !== 'undefined') { const v = ENR_VORS.find(x => x.id === id); if (v) return { lat: v.lat, lon: v.lon }; }
  if (IFR_FIXES[id]) return { lat: IFR_FIXES[id].lat, lon: IFR_FIXES[id].lon };
  if (TERMINAL_FIXES[id]) return { lat: TERMINAL_FIXES[id][0], lon: TERMINAL_FIXES[id][1] };
  if (typeof NAVAID_NDB !== 'undefined') { const n = NAVAID_NDB.find(x => x.id === id); if (n) return { lat: n.lat, lon: n.lon }; }
  return null;
}
function pbdResolve(s) {
  const p = pbdParse(s); if (!p) return null;
  const b = pbdBase(p.base); if (!b) return { err: `"${p.base}" 를 찾지 못했습니다(공항 ICAO · VOR · 픽스 · NDB · 계획 지점)` };
  const q = destPoint(b.lat, b.lon, toTrue(p.brgM), p.dist);
  return { ident: `${p.base}${_op3(p.brgM)}/${p.dist}`, lat: q[0], lon: q[1], base: p.base };
}
// PLAN 이름 입력의 방위·거리 지점은 06-nav.js fpConfirmIdent 가 identResolve(13-search.js) 로 찾는다

// ══════════════════════════════════════════════════════════════════
//  거리 측정 자 — 소요 시간 · 기체에서 재기
// ══════════════════════════════════════════════════════════════════
function rulerFromAc() {
  if (!Number.isFinite(S.lat)) return;
  _rulerPts = [[S.lat, S.lon]];
  _rulerRender();
}
appOn('ruler:render', (el, P, total) => {
  const live = _flGsKt();
  const kt = live > 20 ? live : fpPlanKt();
  const btns = el.querySelector('.rr-btns');
  if (P.length >= 2 && btns) btns.insertAdjacentHTML('beforebegin',
    `<div class="rr-row"><span class="rr-lbl">소요 시간</span><span class="rr-val">${_opDur(total / kt * 60)} <small>(${Math.round(kt)}kt ${live > 20 ? '지상속도' : '계획'})</small></span></div>`);
  if (btns && !btns.querySelector('[data-act="rulerFromAc"]')) btns.insertAdjacentHTML('afterbegin', `<button data-act="rulerFromAc">✈ 기체에서</button>`);
});

// ══════════════════════════════════════════════════════════════════
//  공역 관제 주파수 제안
// ══════════════════════════════════════════════════════════════════
// 관제권 → 그 공항 TWR · APP 교신권 → 그 APP · TMA → 그 지역 APP.
// 주파수는 CDU INFO(AIRFIELD_INFO)에서 찾는다 — 공개 비행장만(군 비행장은 INFO 잠금을 푼 때만).
const TMA_KO = { Seoul: '서울', OSAN: '오산', Jungwon: '중원', Daegu: '대구', Gangneung: '강릉', Gimhae: '김해', Gunsan: '군산',
                 Gwangju: '광주', Haemi: '해미', Jeju: '제주', Pohang: '포항', Sacheon: '사천', Wonju: '원주', Yecheon: '예천' };
const FREQ_GRPS = /^(관제권|APP 교신권|TMA |제주 Class B|ATZ)/;
function _vhf(s) { return (String(s || '').match(/\b1[1-3]\d\.\d{1,3}\b/g) || []).filter(f => +f >= 118 && +f < 137); }
function _infoOk(inf) { return inf && (inf.pub || window._afldUnlocked); }
function _appFreqByName(ko) {
  // 'XXAPP 120.1, ...' 처럼 이름이 붙은 APP 를 INFO 전체에서 찾는다
  for (const inf of AIRFIELD_INFO) {
    if (!_infoOk(inf)) continue;
    const m = String(inf.app || '').match(new RegExp(ko + '\\s*APP\\s*([\\d.,\\s/]+)'));
    if (m && _vhf(m[1]).length) return _vhf(m[1]);
  }
  return null;
}
function aspcFreqFor(a) {
  if (!a || !FREQ_GRPS.test(a.grp)) return null;
  const icao = (String(a.name).match(/\((RK[A-Z]{2})\)/) || [])[1];
  const infOf = ic => { try { const i = _afldIndexOf(ic); return i >= 0 ? AIRFIELD_INFO[i] : null; } catch (e) { return null; } };
  if (a.grp === '관제권' && icao) {
    const inf = infOf(icao);
    if (_infoOk(inf) && _vhf(inf.twr).length) return { unit: `${inf.name} TWR`, freqs: _vhf(inf.twr) };
  }
  if (a.grp === '제주 Class B') {
    const inf = infOf('RKPC');
    if (_infoOk(inf) && _vhf(inf.app).length) return { unit: '제주 APP', freqs: _vhf(inf.app) };
  }
  if (a.grp === 'APP 교신권 20NM') {
    const ko = String(a.name).split(/\s/)[0];
    const f = _appFreqByName(ko) || (icao && _infoOk(infOf(icao)) ? _vhf(infOf(icao).app) : null);
    if (f && f.length) return { unit: `${ko} APP`, freqs: f };
  }
  if (/^TMA /.test(a.grp)) {
    const ko = TMA_KO[a.grp.slice(4)];
    const f = ko && _appFreqByName(ko);
    if (f && f.length) return { unit: `${ko} APP`, freqs: f };
  }
  return null;
}
// 지금 있는 곳(안) 또는 2분 뒤 들어설 곳 — 좁은 것(관제권)이 먼저, 같은 종류면 반경이 작은 것(5NM < 20NM)
const FREQ_RANK = g => g === '관제권' ? 0 : g === '제주 Class B' ? 1 : /^APP/.test(g) ? 2 : /^TMA/.test(g) ? 3 : 4;
const _freqSize = a => { const m = String(a.name).match(/(\d+)\s*NM/); return m ? +m[1] : 99; };
const _freqBetter = (x, y) => !y || FREQ_RANK(x.a.grp) < FREQ_RANK(y.a.grp) || (FREQ_RANK(x.a.grp) === FREQ_RANK(y.a.grp) && _freqSize(x.a) < _freqSize(y.a));
let freqSuggest = null;
function freqSuggestCalc(lat, lon, trk, gs) {
  lat = lat == null ? S.lat : lat; lon = lon == null ? S.lon : lon;
  const ahead = gs > 20 ? destPoint(lat, lon, trk == null ? (S.hdg || 0) : trk, gs * 2 / 60) : null;
  let inside = null, next = null;
  AIRSPACE_DB.forEach(a => {
    if (!FREQ_GRPS.test(a.grp)) return;
    const fr = aspcFreqFor(a); if (!fr) return;
    const c = { a, fr };
    if (_aspcDistNM(a, lat, lon) <= 0.001) { if (_freqBetter(c, inside)) inside = c; }
    else if (ahead && _aspcDistNM(a, ahead[0], ahead[1]) <= 0.001) { if (_freqBetter(c, next)) next = c; }
  });
  // 같은 관제 기관이거나 더 넓은 곳으로 나가는 것은 제안하지 않는다
  if (next && inside && (next.fr.unit === inside.fr.unit || !_freqBetter(next, inside))) next = null;
  const pick = next || inside;
  return pick ? { next: !!next, name: pick.a.name, unit: pick.fr.unit, freq: pick.fr.freqs[0], all: pick.fr.freqs } : null;
}
let _freqSaid = '';
function freqTick() {
  freqSuggest = _opFlying() ? freqSuggestCalc(null, null, S.hdg, _flGsKt()) : null;
  if (freqSuggest && freqSuggest.next && _freqSaid !== freqSuggest.name) {
    _freqSaid = freqSuggest.name;
    uiToast(`📻 곧 ${freqSuggest.name} — ${freqSuggest.unit} ${freqSuggest.freq} (상태줄을 누르면 주파수 메모에)`, 'info', 6000);
  }
}
function freqChipTap() {
  if (!freqSuggest) return;
  if (typeof comMemoAdd === 'function') comMemoAdd(freqSuggest.freq, `${freqSuggest.name} ${freqSuggest.unit}`);
}
appOn('status:chips', () => freqSuggest
  ? _stChip(freqSuggest.next ? 'warn' : '', `📻 ${freqSuggest.next ? '→ ' : ''}${freqSuggest.unit} ${freqSuggest.freq}`, `${freqSuggest.name} — 누르면 주파수 메모에 남긴다`, 'freqChipTap') : '');
appEvery('freq', 3000, freqTick, { flying: true });

// ══════════════════════════════════════════════════════════════════
//  이·착륙 시각 자동 기록
// ══════════════════════════════════════════════════════════════════
// 지상속도 30kt 를 15초 넘기거나(또는 땅에서 200ft 넘게 15초 떠 있으면) 이륙(넘긴 첫 순간),
// 10kt 아래로 30초 머물고 땅 가까이(AGL 100ft 아래)면 착륙(내려간 첫 순간).
// REC 를 켜지 않아도 남는다. 장소는 3NM 안 공항 → 1NM 안 헬기장 → 좌표.
//   · 새 위치가 15초 넘게 안 들어오면(GPS 끊김) 그동안은 이륙도 착륙도 세지 않는다 —
//     종전에는 끊긴 위치를 0kt 로 보아 30초면 가짜 착륙을 적었다.
//   · 헬기는 공중에서 멈춘다(호버링) — 속도만으로는 착륙이 아니다. 고도가 살아 있고 땅 높이(지형 ·
//     1NM 안 비행장 표고)를 알면 AGL 100ft 아래일 때만 착륙이다. 고도나 땅 높이를 모르면
//     10분을 머물러야 착륙으로 본다(연료 셈이 비행 중인 동안 이어지므로 섣불리 끝내지 않는다).
//   · 감지는 늘 돈다(연료 셈 06-nav 가 쓴다). '자동 기록' 을 끄면 기록부에 남기지만 않는다.
const FT_OFF_KT = 30, FT_OFF_S = 15, FT_ON_KT = 10, FT_ON_S = 30, FT_KEEP = 300;
const FT_ON_AGL_FT = 100, FT_OFF_AGL_FT = 200, FT_ON_UNK_S = 600, FT_FIELD_NM = 1, FT_FIX_MS = 15000;
let ftAutoOn = true;
try { ftAutoOn = localStorage.getItem('ftAuto') !== '0'; } catch (e) { _swallow(e); }
const _ft = { fastSince: 0, slowSince: 0 };
function ftLog() { try { const a = JSON.parse(localStorage.getItem('ftLog') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
function _ftSave(a) { appStore.set('ftLog', a.slice(0, FT_KEEP)); }
function ftCurrent() { try { return JSON.parse(localStorage.getItem('ftCur') || 'null'); } catch (e) { return null; } }
function _ftSetCur(c) { try { if (c) localStorage.setItem('ftCur', JSON.stringify(c)); else localStorage.removeItem('ftCur'); } catch (e) { _swallow(e); } }
function ftPlace(lat, lon) {
  let best = null, bd = 3;
  AIRPORTS_KR.forEach(a => { const d = distance(lat, lon, a.lat, a.lon); if (d < bd) { bd = d; best = a; } });
  if (best) return best.icao;
  try { const h = hzNearestHelis(1, lat, lon)[0]; if (h && h.d < 1) return h.name || 'Ⓗ'; } catch (e) { _swallow(e); }
  return `${lat.toFixed(3)},${lon.toFixed(3)}`;
}
// 땅에서의 높이(ft) — 고도를 믿을 수 없거나 땅 높이를 모르면 null.
// 땅 높이는 지형(DEM)과 1NM 안 비행장 · 헬기장 표고 중 높은 쪽(옥상 헬기장 · 비행장 위에서 낮게 잡히게)
function ftAglFt() {
  if (!altValid()) return null;
  const alt = S.alt || 0;
  let agl = null;
  try { const e = _tcElev(S.lat, S.lon); if (e != null) agl = alt - Math.max(0, e) * 3.28084; } catch (e) { _swallow(e); }
  try {
    const f = nearField(S.lat, S.lon, FT_FIELD_NM);
    if (f) agl = agl == null ? alt - f.elevFt : Math.min(agl, alt - f.elevFt);
  } catch (e) { _swallow(e); }
  return agl;
}
function ftTick(nowMs) {
  const now = nowMs || Date.now();
  if (typeof gpsMode === 'undefined' || !gpsMode) { _ft.fastSince = _ft.slowSince = 0; return; }
  // 새 위치가 없는 동안은 세지 않는다 — 끊긴 GPS 는 0kt 가 아니라 '모름' 이다
  if (!(lastGpsMs && Date.now() - lastGpsMs < FT_FIX_MS)) { _ft.fastSince = _ft.slowSince = 0; return; }
  const gs = Number.isFinite(S.spd) ? S.spd : 0, cur = ftCurrent(), agl = ftAglFt();
  if (!cur) {
    if (gs >= FT_OFF_KT || (agl != null && agl >= FT_OFF_AGL_FT)) {
      if (!_ft.fastSince) _ft.fastSince = now;
      if (now - _ft.fastSince >= FT_OFF_S * 1000) {
        const c = { off: _ft.fastSince, from: ftPlace(S.lat, S.lon) };
        _ftSetCur(c); _ft.fastSince = 0;
        if (ftAutoOn) uiToast(`🛫 이륙 ${_opHm(c.off)} · ${c.from}`);
      }
    } else _ft.fastSince = 0;
    return;
  }
  // 느려도 땅에서 높이 떠 있으면(호버링) 착륙이 아니다
  if (gs < FT_ON_KT && !(agl != null && agl >= FT_ON_AGL_FT)) {
    if (!_ft.slowSince) _ft.slowSince = now;
    const need = (agl == null ? FT_ON_UNK_S : FT_ON_S) * 1000;
    if (now - _ft.slowSince >= need) {
      try { fuelBurnTick(); } catch (e) { _swallow(e); }   // 착륙을 적기 전에 연료 셈을 마무리
      const rec = { id: cur.off, off: cur.off, on: _ft.slowSince, from: cur.from, to: ftPlace(S.lat, S.lon) };
      rec.min = Math.round((rec.on - rec.off) / 60000);
      _ftSetCur(null); _ft.slowSince = 0;
      if (ftAutoOn) {
        const a = ftLog(); a.unshift(rec); _ftSave(a);
        uiToast(`🛬 착륙 ${_opHm(rec.on)} · ${rec.to} · 비행 ${_opDur(rec.min)}`);
      }
    }
  } else _ft.slowSince = 0;
}
appEvery('flightTimes', 1000, ftTick);
function ftToggle() {
  ftAutoOn = !ftAutoOn;
  appStore.setFlag('ftAuto', ftAutoOn);
}
SET_TOGGLES.ftauto = ftToggle;
function ftToggleHere() { ftToggle(); switchMode('FTIMES'); }
function ftDelete(id) {
  const a = ftLog(), i = a.findIndex(r => r.id === +id);
  if (i < 0) return;
  const [r] = a.splice(i, 1); _ftSave(a); switchMode('FTIMES');
  uiUndoToast('기록 하나를 지웠습니다', () => { const b = ftLog(); b.splice(i, 0, r); _ftSave(b); switchMode('FTIMES'); });
}
// 덧붙는 열 — appOn('ftcsv:cols', () => ({ head: [...], row: r => [...] })) (20-ops2: 착륙 · 야간)
function ftCsv() {
  const ext = appCollect('ftcsv:cols');
  const rows = [['날짜', '이륙', '착륙', '출발', '도착', '비행(분)'].concat(...ext.map(x => x.head))].concat(ftLog().map(r => {
    const d = new Date(r.off);
    return [`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, _opHm(r.off), _opHm(r.on), r.from, r.to, r.min]
      .concat(...ext.map(x => x.row(r)));
  }));
  return '﻿' + rows.map(r => r.map(c => /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c).join(',')).join('\n');
}
function ftExportCsv() { _trkDownload(`flight_times_${new Date().toISOString().slice(0, 10)}.csv`, ftCsv(), 'text/csv'); }
function renderFtimesScreen(container, footer, title) {
  title.innerText = 'Flight Times';
  const a = ftLog(), cur = ftCurrent();
  const tot = a.reduce((s, r) => s + (r.min || 0), 0);
  const d30 = Date.now() - 30 * 86400e3, m30 = a.filter(r => r.off >= d30).reduce((s, r) => s + (r.min || 0), 0);
  container.innerHTML =
    `<div class="ft-sum"><div><b>${a.length}</b><span>비행</span></div><div><b>${(tot / 60).toFixed(1)}</b><span>총 시간(h)</span></div><div><b>${(m30 / 60).toFixed(1)}</b><span>최근 30일(h)</span></div></div>` +
    (cur ? `<div class="ft-cur">🛫 비행 중 — ${_opHm(cur.off)} ${escHtml(cur.from)} 이륙 · ${_opDur((Date.now() - cur.off) / 60000)}</div>` : '') +
    `<div style="color:#6b7a88;font-size:10px;line-height:1.4;margin:4px 2px 6px;">GPS 로 날 때 지상속도 ${FT_OFF_KT}kt 를 ${FT_OFF_S}초 넘기면 이륙, ${FT_ON_KT}kt 아래로 땅 가까이(${FT_ON_AGL_FT}ft 아래) ${FT_ON_S}초 머물면 착륙으로 적습니다(항적 녹화와 따로). 공중에서 멈춘 호버링은 착륙이 아닙니다.</div>` +
    `<div class="ui-btns" style="margin-bottom:6px;"><div ${act('ftExportCsv')} class="ui-btn block sm">📊 CSV</div>` +
    `<div ${act('ftToggleHere')} class="ui-btn block sm">${ftAutoOn ? '자동 기록 켬 ✓' : '자동 기록 꺼짐'}</div></div>` +
    (a.length ? a.slice(0, 60).map(r =>
      `<div class="ft-row"><div class="ft-m"><b>${escHtml(r.from)} → ${escHtml(r.to)}</b>` +
      `<span>${new Date(r.off).toLocaleDateString()} · ${_opHm(r.off)}–${_opHm(r.on)}</span></div>` +
      `<div class="ft-d">${_opDur(r.min)}</div><div ${act('ftDelete', r.id)} class="ui-btn sm">✕</div></div>`).join('')
      : `<div class="ui-empty tight"><div class="ui-empty-ic">🛫</div><div class="ui-empty-t">아직 기록이 없습니다</div><div class="ui-empty-d">GPS 를 켜고 날면 저절로 남습니다.</div></div>`);
  footer.innerHTML = cduFooter("switchMode('FLIGHTLOG')");
}
CDU_SCREENS.FTIMES = renderFtimesScreen;
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'FLIGHTLOG') return;
  const row = container.firstElementChild;
  // .ui-btn.block 은 flex:1 1 0 — 세로로 쌓인 화면에서는 남는 높이를 다 먹어 136~215px 로 늘어났다. 제 높이로 둔다
  if (row) row.insertAdjacentHTML('afterend', `<div ${act('switchMode', 'FTIMES')} class="ui-btn block sm" style="flex:0 0 auto;margin-bottom:6px;">🛫 이·착륙 시각 기록 (${ftLog().length})</div>`);
});
_SETTINGS_EXTRA.push({ grp: 'log', fn: (TOG, ACT) => TOG('ftauto', '이·착륙 자동 기록', `지상속도로 이륙·착륙 시각과 장소를 남김 · 기록 ${ftLog().length}건`, ftAutoOn) });

// ══════════════════════════════════════════════════════════════════
//  출발 전 브리핑 — 한 장
// ══════════════════════════════════════════════════════════════════
// 경로 · 연료 · 기상(개인 기준) · 일몰 · 지나는 공역(높이·주파수) · 경로 최고 지형/MSA ·
// 경로 가까이의 장애물(받아 둔 구간) · 자료 기준일. 글로 복사하거나 공유할 수 있다.
function _routeSamples(stepNm) {
  const out = [];
  for (let i = 1; i < S.wps.length; i++) {
    const a = S.wps[i - 1], b = S.wps[i];
    const d = distance(a.lat, a.lon, b.lat, b.lon), crs = bearing(a.lat, a.lon, b.lat, b.lon);
    const n = Math.max(1, Math.ceil(d / stepNm));
    for (let k = 0; k <= n; k++) { const p = destPoint(a.lat, a.lon, crs, d * k / n); out.push({ lat: p[0], lon: p[1], leg: i }); }
  }
  return out;
}
function briefData() {
  if (!S.wps || S.wps.length < 2) return null;
  const B = { dep: S.wps[0].ident, dest: S.wps[S.wps.length - 1].ident, n: S.wps.length };
  try {
    const LT = fpLegTimes();
    B.nm = LT.totalNm; B.min = LT.totalMin; B.kt = LT.kt; B.live = LT.live;
    if (LT.fuel) { B.fuel = LT.fuel; B.fuelEnd = LT.fuelEnd; B.reserve = LT.reserve; B.fuelLow = LT.fuelLow; }
  } catch (e) { _swallow(e); B.nm = 0; for (let i = 1; i < S.wps.length; i++) B.nm += distance(S.wps[i - 1].lat, S.wps[i - 1].lon, S.wps[i].lat, S.wps[i].lon); }
  try { B.wind = fpPlanWind(); } catch (e) { _swallow(e); }
  B.wx = fpWxAirports().map(i => ({ icao: i, w: _fpWx[i] || null, mins: wxMinsCheck(i, _fpWx[i]) }));
  try {
    const eta = Date.now() + (B.min || 0) * 60000, st = sunState(eta);
    if (st) B.sun = { set: st.set, dusk: st.dusk, etaAfterSet: eta > st.set, etaAfterDusk: eta > st.dusk };
    // 밤에 걸치면 달 — 도착 때 달 높이 · 밝은 쪽 · 조도 어림(02-math)
    const end = S.wps[S.wps.length - 1], now = Date.now();
    const nDep = nightLight(now, S.wps[0].lat, S.wps[0].lon), nArr = nightLight(eta, end.lat, end.lon);
    if (nDep.lux != null || nArr.lux != null) {
      const mt = moonTimes(end.lat, end.lon, new Date(eta));
      B.moon = { frac: nArr.frac, age: nArr.age, waxing: nArr.waxing, alt: nArr.moonAlt, lux: nArr.lux != null ? nArr.lux : nDep.lux,
                 lv: nArr.lux != null ? nArr.lv : nDep.lv, rise: mt.rise, set: mt.set, up: mt.up, down: mt.down };
    }
  } catch (e) { _swallow(e); }
  // 공역 · 지형 · MSA — 0.5NM 마다
  const pts = _routeSamples(0.5);
  const seen = new Map();
  let maxTerr = 0, terrMiss = 0, maxMsa = 0;
  pts.forEach(p => {
    AIRSPACE_DB.forEach(a => {
      if (a.grp === 'FIR' || a.grp === 'KADIZ' || seen.has(a.id)) return;
      if (_aspcDistNM(a, p.lat, p.lon) <= 0.001) seen.set(a.id, a);
    });
    const e = _tcElev(p.lat, p.lon);
    if (e == null) terrMiss++; else maxTerr = Math.max(maxTerr, Math.max(0, e) * 3.28084);
    try { const c = msaCell(p.lat, p.lon); if (c.v != null) maxMsa = Math.max(maxMsa, c.v); } catch (er) { _swallow(er); }
  });
  B.aspc = [...seen.values()].map(a => {
    let rng = ''; try { const r = aspcAltRange(a.alt, null); rng = a.alt ? `${_aspcFmtFt(r.lo)} ~ ${_aspcFmtFt(r.hi)}` : ''; } catch (e) { _swallow(e); }
    const fr = aspcFreqFor(a);
    return { name: a.name, grp: a.grp, alt: rng, freq: fr ? `${fr.unit} ${fr.freqs[0]}` : '' };
  });
  B.maxTerrFt = Math.round(maxTerr); B.terrPartial = terrMiss > 0; B.maxMsa = maxMsa || null;
  // 경로 0.3NM 안 장애물(받아 둔 칸만)
  try {
    const { lines, obs } = hzObstacles();
    const near = [];
    const chk = (o, lat, lon) => { for (const p of pts) if (distance(p.lat, p.lon, lat, lon) < 0.3) { near.push(o); return true; } return false; };
    const bx = pts.length ? hzBoxOf(pts, 0.5) : null;
    obs.forEach(o => { if (hzInBox(o.lat, o.lon, bx)) chk(o, o.lat, o.lon); });
    lines.forEach(l => { l.pts.some(q => chk(l, q[0], q[1])); });
    B.obst = { n: near.length, lines: near.filter(o => o.k === 'line' || o.k === 'aerial').length,
               maxH: near.reduce((m, o) => Math.max(m, o.h || 0), 0),
               aip: near.filter(o => o.aip).length, maxTop: near.reduce((m, o) => Math.max(m, o.top || 0), 0) || null };
  } catch (e) { _swallow(e); }
  B.data = dataValidity();
  appEmit('brief:data', B);
  return B;
}
// 장애물 한 줄의 '최고' — AIP 꼭대기 해발을 알면 그것, 아니면 OSM 높이(m)
function _briefObstTop(o) {
  if (!o || !o.n) return '';
  return o.maxTop ? ` · 최고 꼭대기 해발 ${uAlt(o.maxTop)}` : o.maxH ? ` · 최고 높이 ${Math.round(o.maxH)}m` : '';
}
function briefText(B) {
  if (!B) return '';
  const L = [`[출발 전 브리핑] ${new Date().toLocaleString()}`, `경로 ${B.dep} → ${B.dest} (${B.n}개 지점) · ${uDist(B.nm || 0)}${B.min ? ' · ' + _opDur(B.min) : ''}${B.kt ? ` @${Math.round(B.kt)}kt` : ''}`];
  if (B.wind) L.push(`계획 바람 ${_op3(B.wind.dir)}°/${B.wind.kt}kt`);
  if (B.fuel) L.push(`연료 도착 시 ${Math.round(B.fuelEnd)} ${B.fuel.unit} (예비 ${Math.round(B.reserve)})${B.fuelLow ? ' — 예비 부족!' : ''}`);
  B.wx.forEach(x => {
    if (!x.w) L.push(`${x.icao} METAR 없음(받기 전)`);
    else if (x.w.err) L.push(`${x.icao} METAR 를 받지 못함`);
    else L.push(`${x.icao} ${fpWxCatTxt(x.w)}${fpWxStale(x.w) ? ' (오래된 관측 — 판단하지 않음)' : ''} — ${x.w.raw}${x.mins && !x.mins.ok ? ` [개인 기준 미달: ${x.mins.bad.join(', ')}]` : ''}`);
    const tafT = fpTafText(x.icao); if (tafT) L.push(tafT);
  });
  if (B.sun) L.push(`일몰 ${_opHm(B.sun.set)} · 시민박명 끝 ${_opHm(B.sun.dusk)}${B.sun.etaAfterDusk ? ' — 도착이 박명 뒤!' : B.sun.etaAfterSet ? ' — 도착이 일몰 뒤' : ''}`);
  if (B.moon) L.push(_briefMoonTxt(B.moon));
  L.push(`경로 최고 지형 ${uAlt(B.maxTerrFt)}${B.terrPartial ? '(일부 자료 없음)' : ''}${B.maxMsa ? ` · 경로 MSA 최고 ${uAltC(B.maxMsa)}` : ''}`);
  if (B.obst) L.push(`경로 0.3NM 안 장애물 ${B.obst.n}건(AIP ${B.obst.aip || 0} · 송전선·삭도 ${B.obst.lines})${_briefObstTop(B.obst)} — AIP · OSM(받아 둔 구간)`);
  L.push(`지나는 공역 ${B.aspc.length}곳`);
  B.aspc.forEach(a => L.push(` · ${a.name}${a.alt ? ` (${a.alt})` : ''}${a.freq ? ` — ${a.freq}` : ''}`));
  B.data.sets.filter(s => s.warn).forEach(s => L.push(`⚠ 자료: ${s.name} — ${s.note}`));
  (B.data.collect || []).filter(r => r.warn).forEach(r => L.push(`⚠ 수집: ${r.name} — ${r.note}`));
  return L.join('\n') + appCollect('brief:text', B).join('');
}
function renderBriefScreen(container, footer, title) {
  title.innerText = 'Preflight Briefing';
  const B = briefData();
  if (!B) {
    container.innerHTML = `<div class="ui-empty" style="padding:24px 6px;"><div class="ui-empty-ic">📝</div><div class="ui-empty-t">비행계획이 없습니다</div><div class="ui-empty-d">PLAN 에서 출발·도착을 넣으면 브리핑을 만듭니다.</div></div>`;
    footer.innerHTML = cduFooter("switchMode('HOME')");
    return;
  }
  // 맨 위 한눈 요약 — 다섯 칸 신호등. 문제 있는 묶음만 펼쳐 둔다
  const S5 = briefStatus(B);
  const sec = (id, h, body) => `<details class="br-sec lv-${S5[id] ? S5[id].lv : 'ok'}" id="br-${id}"${id === 'route' || !S5[id] || S5[id].lv !== 'ok' ? ' open' : ''}>` +
    `<summary class="br-h">${h}</summary>${body}</details>`;
  const li = (t, cls) => `<div class="br-li${cls ? ' ' + cls : ''}">${t}</div>`;
  const wx = B.wx.map(x => (!x.w ? li(`${x.icao} — METAR 받는 중…`, 'dim') : x.w.err ? li(`${x.icao} — METAR 를 받지 못했습니다`, 'warn')
    : li(`<b style="color:${fpWxCol(x.w)}">${x.icao} ${fpWxCatTxt(x.w)}</b> ${escHtml(x.w.raw)}${x.w.src || x.w.obsMs ? ` <small>출처: ${escHtml(x.w.src || '알 수 없음')}${x.w.obsMs ? ' · ' + escHtml(metarAgeTxt(x.w.obsMs)) : ''}</small>` : ''}`)
      + (fpWxStale(x.w) ? li(`⚠ ${x.icao} METAR 관측이 오래됐습니다 — 판단하지 않음`, 'warn') : '') + (x.mins && !x.mins.ok ? li(`⚠ 개인 기준 미달 — ${x.mins.bad.map(escHtml).join(' · ')}`, 'bad') : ''))
      + (fpTafBriefHtml(x.icao))).join('');
  // 공역은 종류별로 묶는다 — 펼치면 이름 · 높이 · 주파수
  const byGrp = {};
  B.aspc.forEach(a => { (byGrp[a.grp] = byGrp[a.grp] || []).push(a); });
  const grpOrder = g => /금지/.test(g) ? 0 : /제한|위험/.test(g) ? 1 : g === '관제권' ? 2 : /^TMA|Class B|APP/.test(g) ? 3 : 4;
  const grpHtml = g => `<details class="br-grp"><summary>${escHtml(g)} <b>${byGrp[g].length}</b></summary>` +
    byGrp[g].map(a => li(`${escHtml(a.name)}${a.alt ? ` · ${escHtml(a.alt)}` : ''}${a.freq ? ` · 📻 ${escHtml(a.freq)}` : ''}`)).join('') + `</details>`;
  const grps = Object.keys(byGrp).sort((x, y) => grpOrder(x) - grpOrder(y) || byGrp[y].length - byGrp[x].length);
  // 금지 · 제한 · 위험만 먼저 — 관제권 · TMA … 는 '그 밖에' 하나로 접는다(27곳이 길게 펼쳐지지 않게)
  const hot = grps.filter(g => grpOrder(g) <= 1), rest = grps.filter(g => grpOrder(g) > 1);
  const restN = rest.reduce((s, g) => s + byGrp[g].length, 0);
  const aspc = hot.map(grpHtml).join('') +
    (rest.length ? `<details class="br-grp br-more"${hot.length ? '' : ' open'}><summary>그 밖에 <b>${restN}</b>곳 <small>${rest.map(escHtml).slice(0, 3).join(' · ')}${rest.length > 3 ? ' …' : ''}</small></summary>` + rest.map(grpHtml).join('') + `</details>` : '');
  container.innerHTML =
    `<div class="br-sum">` + BRIEF_ITEMS.map(k => `<div class="br-cell lv-${S5[k].lv}" data-act="briefJump" data-arg='["${k}"]'>` +
      `<b>${S5[k].label}</b><span><i>${{ ok: '✓', warn: '▲', bad: '✖', none: '–' }[S5[k].lv]}</i>${escHtml(S5[k].txt)}</span></div>`).join('') + `</div>` +
    sec('route', '경로', li(`<b>${escHtml(B.dep)} → ${escHtml(B.dest)}</b> · ${B.n}개 지점 · ${uDist(B.nm || 0)}${B.min ? ' · ' + _opDur(B.min) : ''}${B.kt ? ` @${Math.round(B.kt)}kt` : ''}`) +
      (B.wind ? li(`계획 바람 ${_op3(B.wind.dir)}°/${B.wind.kt}kt`) : '')) +
    sec('fuel', '연료', B.fuel ? li(`도착 시 ${Math.round(B.fuelEnd)} ${B.fuel.unit} · 예비 ${Math.round(B.reserve)}${B.fuelLow ? ' — 부족!' : ''}`, B.fuelLow ? 'bad' : '') : li('PLAN 에서 연료를 넣으면 계산합니다', 'dim')) +
    sec('wx', '기상 · 개인 기준', wx || li('출발·도착 공항을 찾지 못했습니다', 'dim')) +
    sec('sun', '일몰', (B.sun ? li(`일몰 ${_opHm(B.sun.set)} · 박명 끝 ${_opHm(B.sun.dusk)}${B.sun.etaAfterDusk ? ' — 도착이 박명 뒤!' : B.sun.etaAfterSet ? ' — 도착이 일몰 뒤' : ''}`, B.sun.etaAfterDusk ? 'bad' : B.sun.etaAfterSet ? 'warn' : '') : li('계산할 수 없습니다', 'dim')) +
      (B.moon ? li(escHtml(_briefMoonTxt(B.moon)), B.moon.lv === 'dark' ? 'warn' : '') : '')) +
    sec('obst', '지형 · 장애물', li(`경로 최고 지형 ${uAlt(B.maxTerrFt)}${B.terrPartial ? ' (일부 자료 받는 중)' : ''}${B.maxMsa ? ` · MSA 최고 ${uAltC(B.maxMsa)}` : ''}`) +
      (B.obst ? li(`경로 0.3NM 안 장애물 ${B.obst.n}건 (AIP ${B.obst.aip || 0} · 송전선·삭도 ${B.obst.lines})${_briefObstTop(B.obst)} — AIP · OSM(받아 둔 구간)`, B.obst.n ? 'warn' : 'dim') : '')) +
    sec('aspc', `지나는 공역 ${B.aspc.length}곳`, aspc || li('없음', 'dim')) +
    appCollect('brief:secs', B, sec, li).join('') +     // 바람 · 밀도고도 · SIGMET · 비상 착륙 후보 …(20-*)
    sec('data', '자료', B.data.sets.map(s => li(`${escHtml(s.name)} — ${escHtml(s.asOf)}${s.note ? ` · ${escHtml(s.note)}` : ''}`, s.warn ? 'warn' : '')).join('') + li(`지금 AIRAC ${B.data.airac.id} (${B.data.airac.start}~${B.data.airac.end})`, 'dim')) +
    `<div class="ui-btns mt6"><div ${act('briefCopy')} class="ui-btn block sm primary">📋 글로 복사</div>` +
    (navigator.share ? `<div ${act('briefShare')} class="ui-btn block sm">공유</div>` : '') +
    `<div ${act('briefRefresh')} class="ui-btn block sm">↻ 기상 새로</div></div>`;
  footer.innerHTML = cduFooter("switchMode('HOME')");
}
CDU_SCREENS.BRIEF = renderBriefScreen;
// 달 한 줄 — '달: 밝은 쪽 54%(차는 중) · 도착 때 높이 31° · 조도 보통 ≈0.011 lux · 월출 12:26 · 월몰 00:02'
function _briefMoonTxt(m) {
  const lux = m.lux == null ? '' : ` · 조도 ${MOON_LV[m.lv]} ≈${m.lux < 0.01 ? m.lux.toFixed(3) : m.lux.toFixed(2)} lux`;
  const rs = m.up ? ' · 종일 떠 있음' : m.down ? ' · 뜨지 않음' : `${m.rise ? ' · 월출 ' + _opHm(m.rise) : ''}${m.set ? ' · 월몰 ' + _opHm(m.set) : ''}`;
  return `달: 밝은 쪽 ${Math.round(m.frac * 100)}%(${m.waxing ? '차는 중' : '기우는 중'}) · 도착 때 ${m.alt > 0 ? `높이 ${Math.round(m.alt)}°` : '지평선 아래'}${lux}${rs}`;
}
// 한눈 요약 — 다섯 칸(기상 · 연료 · 일몰 · 공역 · 장애물), lv: ok · warn · bad · none
const BRIEF_ITEMS = ['wx', 'fuel', 'sun', 'aspc', 'obst'];
function briefStatus(B) {
  const o = {};
  const wxBad = B.wx.some(x => x.mins && !x.mins.ok), wxNone = !B.wx.length || B.wx.some(x => !x.w || x.w.err || fpWxStale(x.w));
  const worst = B.wx.reduce((m, x) => x.w && x.w.cat === 'IFR' ? 'IFR' : (m !== 'IFR' && x.w && x.w.cat === 'MVFR') ? 'MVFR' : m, 'VFR');
  o.wx = { label: '기상', lv: wxBad || worst === 'IFR' ? 'bad' : worst === 'MVFR' ? 'warn' : wxNone ? 'none' : 'ok',
           txt: wxBad ? '기준 미달' : wxNone ? '자료 없음' : worst };
  o.fuel = { label: '연료', lv: !B.fuel ? 'none' : B.fuelLow ? 'bad' : 'ok', txt: !B.fuel ? '입력 전' : B.fuelLow ? '예비 부족' : `${Math.round(B.fuelEnd)} ${B.fuel.unit}` };
  o.sun = { label: '일몰', lv: !B.sun ? 'none' : B.sun.etaAfterDusk ? 'bad' : B.sun.etaAfterSet ? 'warn' : 'ok', txt: !B.sun ? '—' : B.sun.etaAfterDusk ? '박명 뒤 도착' : B.sun.etaAfterSet ? '일몰 뒤 도착' : _opHm(B.sun.set) };
  const nP = B.aspc.filter(a => /금지/.test(a.grp)).length, nR = B.aspc.filter(a => /제한|위험/.test(a.grp)).length;
  o.aspc = { label: '공역', lv: nP ? 'bad' : nR ? 'warn' : 'ok', txt: nP ? `금지 ${nP}` : nR ? `제한·위험 ${nR}` : `${B.aspc.length}곳` };
  const on = B.obst ? B.obst.n : 0;
  o.obst = { label: '장애물', lv: on ? 'warn' : B.terrPartial ? 'none' : 'ok', txt: on ? `${on}건` : B.terrPartial ? '자료 받는 중' : '없음' };
  o.route = { lv: 'ok' }; o.data = { lv: B.data.warnN ? 'warn' : 'ok' };
  appEmit('brief:status', o, B);   // 칸 올리기(20-wx: 밀도고도 · SIGMET · 낙뢰)
  return o;
}
function briefJump(k) {
  const el = document.getElementById('br-' + k);
  if (!el) return;
  el.open = true;
  try { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); }
}
function briefOpen() {
  try { setSolo('cdu'); } catch (e) { _swallow(e); }
  switchMode('BRIEF');
  // 기상 · 경로 NOTAM(10-notam)을 받아 오면 다시 그린다
  try { Promise.all([fpWxRefresh(), notamPrefetch()]).then(() => { if (window.currentMode === 'BRIEF') switchMode('BRIEF'); }).catch(_swallow); } catch (e) { _swallow(e); }
}
function briefRefresh() { fpWxRefresh(true).then(() => { if (window.currentMode === 'BRIEF') switchMode('BRIEF'); }).catch(_swallow); }
async function briefCopy() {
  const t = briefText(briefData());
  try { await navigator.clipboard.writeText(t); uiToast('브리핑을 복사했습니다'); }
  catch (e) { uiAlert(t); }
}
function briefShare() { try { navigator.share({ title: '출발 전 브리핑', text: briefText(briefData()) }).catch(() => {}); } catch (e) { _swallow(e); } }

// ══════════════════════════════════════════════════════════════════
//  자료 기준일 · AIRAC
// ══════════════════════════════════════════════════════════════════
// 앱에 담긴 항공 자료가 언제 기준인지(각 파일 머리말의 출처), 지금 AIRAC 주기와 견준다.
// 기준일이 오래됐거나 모르면 '대조 필요' 로 표시한다 — 실제 비행 전에는 AIP 최신판을 본다.
const DATA_SETS = [
  { name: '공항 주파수 · INFO', file: 'airfield-info', asOf: '2022-01', src: 'AIP(2022.1)' },
  { name: '계기 절차 SID·STAR·접근', file: 'ifr-procedures', asOf: '2025~2026 AMDT', src: 'AIP AD 2 코딩 테이블', ym: '2025-01' },
  { name: '활주로 좌표', file: 'runways', asOf: '2025-09', src: 'OurAirports · 태안 비행절차(2025-09-01)', ym: '2025-09' },
  { name: 'VFR 보고지점 · 회랑', file: 'vfr-points', asOf: '2026-11', src: 'AIP AD 2 · ENR 1.2 (AIRAC 2026-11-25)' },
  { name: '초경량비행장치 비행구역(UA)', file: 'ua-areas', asOf: '2026-11', src: 'AIP ENR 5.5 (AIRAC 2026-11-25)' },
  { name: '공역(TMA·관제권·제한구역 등)', file: 'airspace', asOf: '2026-11-25 (금지·제한·위험 · 관제권) · TMA·CTA 는 대조 전', src: 'AIP ENR 5.1 · AD 2.17 · ENR 2.1', ym: '2026-11' },
  { name: '항로 · VOR · 픽스', file: 'enr-routes', asOf: '2026-11-25', src: 'AIP ENR 3 · 4.1 · 4.4 (AIRAC 2026-11-25 대조)', ym: '2026-11' },
  { name: 'NDB', file: 'ndbs', asOf: '기준일 미상', src: 'AIP ENR 4.1' },
  { name: 'AIP 장애물', file: 'aip-obst', asOf: '2026-11-25', src: 'AIP ENR 5.4 · AD 2.10 (AIRAC 2026-11-25)', ym: '2026-11' },
  { name: '장애물 · 헬기장', file: 'osm', asOf: '받은 날 기준(30일마다 새로)', src: 'OpenStreetMap', live: true },
];
const DATA_OLD_MONTHS = 13;      // 13번 주기(약 1년)
function _ymAge(ym) { const [y, m] = ym.split('-').map(Number); const n = new Date(); return (n.getFullYear() - y) * 12 + (n.getMonth() + 1 - m); }
function dataValidity() {
  let airac = null;
  try { airac = getAiracInfo_charts(); } catch (e) { airac = { id: '—', start: '', end: '', daysLeft: 0 }; }
  const sets = DATA_SETS.map(d => {
    // data/updates.json · eAIP 자동 갱신(aip.json)이 기준일을 새로 알려 주면 그것을 쓴다(13-dataupd.js)
    const upd = typeof dataUpdAsOf === 'function' ? dataUpdAsOf(d.file) : null;
    if (upd) d = Object.assign({}, d, { asOf: upd, ym: /^\d{4}-\d{2}/.test(upd) ? upd.slice(0, 7) : d.ym, src: d.src + ' · 자료 갱신' });
    const ym = d.ym || (/^\d{4}-\d{2}$/.test(d.asOf) ? d.asOf : null);
    let warn = false, note = '';
    if (d.live) note = '';
    else if (!ym) { warn = true; note = 'AIP 최신판과 대조 필요'; }
    else { const age = _ymAge(ym); if (age >= DATA_OLD_MONTHS) { warn = true; note = `${Math.floor(age / 12)}년 ${age % 12}개월 지남 — 주파수·절차 변경 확인`; } }
    const wd = typeof aipWatchFor === 'function' ? aipWatchFor(d.file) : '';     // 그림 · 큰 표에서 온 자료가 AIP 에서 바뀜(13-dataupd)
    if (wd) { warn = true; note = note ? note + ' · ' + wd : wd; }
    return Object.assign({}, d, { warn, note });
  });
  const collect = dataCollect();
  return { airac, sets, collect, warnN: sets.filter(s => s.warn).length + collect.filter(r => r.warn).length };
}
// ── 수집 상태 ─────────────────────────────────────────────────────
// 중계 자료(eAIP · NOTAM · METAR · TAF · ATIS · 해상특보)를 수집기가 언제 만들었는지 — 이 기기가 받아 본 것으로.
// 수집기가 며칠 이어서 실패하면 자료가 그대로 멈춰 있으므로 '만든 때'가 오래되면 눈에 띄게 알린다.
// 줄은 각 파일이 'data:collect' 갈고리로 낸다: { name, gen(ms|null), maxH(시간 — 넘으면 멈춘 것), warn, note }
function _dcAgo(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  return m < 60 ? `${m}분` : m < 48 * 60 ? `${Math.round(m / 60)}시간` : `${Math.floor(m / 1440)}일`;
}
function dataCollect() {
  const now = Date.now();
  return appCollect('data:collect').flat().filter(Boolean).map(r => {
    const age = Number.isFinite(r.gen) && r.gen > 0 ? now - r.gen : null;
    const stale = age != null && r.maxH && age > r.maxH * 3600e3;
    const notes = [];
    if (stale) notes.push(`수집이 멈춘 것 같습니다 — ${r.maxH < 48 ? `${r.maxH}시간` : `${Math.round(r.maxH / 24)}일`} 넘게 새 자료가 없습니다`);
    if (r.note) notes.push(r.note);
    return Object.assign({}, r, { age, warn: !!(r.warn || stale), note: notes.join(' · '),
      when: age == null ? '이 기기에서 아직 받지 않음' : `${_dcAgo(age)} 전에 만듦` });
  });
}
function renderDataScreen(container, footer, title) {
  title.innerText = 'Data Validity';
  const V = dataValidity(), a = V.airac;
  container.innerHTML =
    `<div class="br-sec"><div class="br-h">AIRAC 주기</div>` +
      `<div class="br-li"><b>지금 ${escHtml(a.id)}</b> · ${escHtml(a.start)} ~ ${escHtml(a.end)} · ${a.daysLeft}일 남음</div>` +
      `<div class="br-li dim">다음 주기에 차트·절차가 바뀔 수 있습니다. 차트는 CHART 화면에서 새 AIRAC 으로 가져오십시오.</div></div>` +
    `<div class="br-sec"><div class="br-h">앱에 담긴 자료</div>` +
      V.sets.map(s => `<div class="br-li${s.warn ? ' warn' : ''}"><b>${escHtml(s.name)}</b> — ${escHtml(s.asOf)}<br><span class="dim">${escHtml(s.src)}${s.note ? ' · ' + escHtml(s.note) : ''}</span></div>`).join('') + `</div>` +
    (V.collect.length ? `<div class="br-sec"><div class="br-h">수집 상태${V.collect.some(r => r.warn) ? ' ⚠' : ''}</div>` +
      V.collect.map(r => `<div class="br-li${r.warn ? ' warn' : ''}"><b>${escHtml(r.name)}</b> — ${escHtml(r.when)}${r.note ? `<br><span class="dim">${escHtml(r.note)}</span>` : ''}</div>`).join('') +
      `<div class="br-li dim">수집기는 이 저장소의 Actions 가 돌립니다. 멈춘 것 같으면 위의 [자료 새로 받기]를 눌러 보고, 그래도 그대로면 개발자에게 알려 주세요.</div></div>` : '') +
    `<div class="br-li dim" style="margin-top:6px;">이 앱의 자료는 참고용입니다. 비행 전에는 AIM Korea 의 최신 AIP · NOTAM 을 확인하십시오.</div>`;
  footer.innerHTML = cduFooter("switchMode('SETTINGS')");
}
CDU_SCREENS.DATAV = renderDataScreen;
_SETTINGS_EXTRA.push({ grp: 'nav', fn: (TOG, ACT) => { const V = dataValidity();
  return ACT(act('switchMode', 'DATAV'), `📅 자료 유효기간${V.warnN ? ` <span style="color:#ffab40">⚠${V.warnN}</span>` : ''}`, `AIRAC ${V.airac.id} · ${V.airac.daysLeft}일 남음 · 자료별 기준일`); } });
// 새 AIRAC 주기가 시작되면 한 번 알린다
(function airacNotice() {
  try {
    const id = getAiracInfo_charts().id, seen = localStorage.getItem('airacSeen');
    if (seen && seen !== id) setTimeout(() => uiToast(`📅 새 AIRAC ${id} 주기 — 차트·절차 변경을 확인하십시오`, 'info', 7000), 4000);
    localStorage.setItem('airacSeen', id);
  } catch (e) { _swallow(e); }
})();

// ── 설정: 이 파일과 앞 파일(13-turn · 13-hazard)의 켜고 끄기 ─────────
SET_TOGGLES.turns = () => routeTurnsToggle();
SET_TOGGLES.trend = () => trendToggle();
SET_TOGGLES.obstwarn = () => obstWarnToggle();
_SETTINGS_EXTRA.unshift({ grp: 'nav', fn: (TOG) =>
  TOG('turns', '선회를 그린 항로선', `꺾이는 지점마다 지금 속도의 선회 반경으로 호를 그림(표준율 · 경사 ≤${TURN_MAX_BANK}°)`, routeTurnsOn) +
  TOG('trend', '진행 예측선 1·2·5분', '지금 진로·선회율 그대로 갈 때의 위치 눈금', trendOn) });
_SETTINGS_EXTRA.push({ grp: 'alert', fn: (TOG) =>
  TOG('obstwarn', '장애물 · 송전선 경고', `진행 방향 ${uDistC(1)}~${uDistC(3)} · 고도 여유 ${uAltC(300)} 미만이면 경고(OSM 자료, 참고용)`, obstWarnOn) });

appRegister({ wxMinsStep, wxMinsReset, apprClose, apprPutCom, divertTo, rulerFromAc, freqChipTap,
              ftDelete, ftExportCsv, ftToggle, ftToggleHere, briefOpen, briefRefresh, briefCopy, briefShare, briefJump, apprMini, apprExpand });
