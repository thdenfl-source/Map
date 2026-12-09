// ══════════════════════════════════════════════════════════════════
//  23-terrain — ATIS 요약 · 지형 색칠(TAWS) 레이어 · 경로 단면 전체 화면
// ══════════════════════════════════════════════════════════════════

// ══════════════════════════════════════════════════════════════════
//  10. ATIS 요약 — 원문 위에 큰 글씨로
// ══════════════════════════════════════════════════════════════════
// 정보 부호 · 사용 활주로(착륙/이륙) · 바람 · 시정 · 구름 · 기온/이슬점 · QNH · 전이고도(TRL)
function atisSummary(text) {
  const t = ' ' + String(text || '').toUpperCase().replace(/\s+/g, ' ') + ' ';
  const r = { code: '', arr: [], dep: [], rwy: [], wind: null, vis: null, clouds: [], temp: null, dp: null, qnh: null, trl: null, appr: '' };
  try { r.code = _atisMeta(text).code || ''; } catch (e) { _swallow(e); }
  if (!r.code) { const m = t.match(/\b(?:ATIS|INFO(?:RMATION)?)\s+([A-Z])\b/); if (m) r.code = m[1]; }
  const rwyList = s => (s.match(/\b\d{2}[LRC]?\b/g) || []).filter(x => +x.slice(0, 2) >= 1 && +x.slice(0, 2) <= 36);
  const RW = /\bR(?:UN)?WA?Y\S*\s*((?:\d{2}[LRC]?)(?:\s*(?:AND|&|,|\/|OR)\s*\d{2}[LRC]?)*)/g;
  let m;
  while ((m = RW.exec(t))) {
    const ids = rwyList(m[1]), before = t.slice(Math.max(0, m.index - 45), m.index);
    ids.forEach(x => { if (!r.rwy.includes(x)) r.rwy.push(x); });
    const isArr = /(ARR|ARRIVAL|LDG|LANDING|LAND|APCH|APPROACH|ILS|RNP|VOR)\b[^.]*$/.test(before);
    const isDep = /(DEP|DEPARTURE|TKOF|TAKE-?OFF)\b[^.]*$/.test(before);
    if (isArr) ids.forEach(x => { if (!r.arr.includes(x)) r.arr.push(x); });
    if (isDep) ids.forEach(x => { if (!r.dep.includes(x)) r.dep.push(x); });
  }
  if ((m = t.match(/\b(ILS|RNP|RNAV|VOR|LOC|VISUAL)(?:\s+[YZ])?\s+(?:APPROACH|APCH|APP)\b/))) r.appr = m[1];
  if ((m = t.match(/\b(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT\b/))) r.wind = { dir: m[1], kt: +m[2], gust: m[3] ? +m[3] : null };
  else if ((m = t.match(/\bWIND\S*\s+(\d{3}|VRB|CALM)\s*(?:DEG(?:REES)?)?\s*\/?\s*(\d{1,3})?\s*(?:KT|KTS|KNOTS)?(?:\s*(?:GUST(?:ING)?|MAX)\s*(\d{2,3}))?/))) {
    r.wind = m[1] === 'CALM' ? { dir: 'CALM', kt: 0, gust: null } : { dir: m[1], kt: +(m[2] || 0), gust: m[3] ? +m[3] : null };
  }
  if (/\bCAVOK\b/.test(t)) r.vis = 'CAVOK';
  else if ((m = t.match(/\bVIS(?:IBILITY)?\S*\s+(\d+(?:\.\d+)?)\s*(KM|M|SM)\b/))) r.vis = `${m[1]}${m[2].toLowerCase()}`;
  else if ((m = t.match(/\b(9999|\d{4})\b(?=[^/]*\b(?:FEW|SCT|BKN|OVC|NSC|SKC|CLR|NCD)\b)/))) r.vis = m[1] === '9999' ? '10km+' : `${+m[1]}m`;
  const CL = /\b(FEW|SCT|BKN|OVC)(\d{3})(CB|TCU)?\b/g;
  while ((m = CL.exec(t))) r.clouds.push(`${m[1]}${m[2]}${m[3] || ''}`);
  const num = s => s == null ? null : s[0] === 'M' || s[0] === '-' ? -(+s.slice(1)) : +s;
  if ((m = t.match(/\bT(?:EMP(?:ERATURE)?)?\S*\s*(M?-?\d{1,2})\s*(?:,|\/|DP|DEW\s*POINT|DEWPOINT)\S*\s*(M?-?\d{1,2})\b/))) { r.temp = num(m[1]); r.dp = num(m[2]); }
  else if ((m = t.match(/\s(M?\d{2})\/(M?\d{2})\s/))) { r.temp = num(m[1]); r.dp = num(m[2]); }
  if ((m = t.match(/\bQNH\S*\s*(\d{3,4})\b/)) || (m = t.match(/\sQ(\d{4})\s/))) r.qnh = `${+m[1]}hPa`;
  else if ((m = t.match(/\b(?:ALTIMETER|ALSTG|A)\s*(\d{4})\b/))) r.qnh = `${m[1].slice(0, 2)}.${m[1].slice(2)}inHg`;
  if ((m = t.match(/\bTRL\S*\s*(?:FL\s*)?(\d{2,3})\b/))) r.trl = `FL${m[1]}`;
  return r;
}
function atisSummaryHtml(text) {
  const s = atisSummary(text);
  const has = s.code || s.rwy.length || s.wind || s.qnh;
  if (!has) return '';
  const cell = (k, v, big) => v ? `<div class="as-c${big ? ' big' : ''}"><span>${k}</span><b>${escHtml(v)}</b></div>` : '';
  const rw = s.arr.length || s.dep.length
    ? [s.arr.length ? `착륙 ${s.arr.join('·')}` : '', s.dep.length ? `이륙 ${s.dep.join('·')}` : ''].filter(Boolean).join(' / ')
    : s.rwy.join('·');
  const w = s.wind ? (s.wind.dir === 'CALM' ? '무풍' : `${s.wind.dir}°/${s.wind.kt}${s.wind.gust ? 'G' + s.wind.gust : ''}kt`) : '';
  return `<div class="atis-sum">` +
    (s.code ? `<div class="as-code"><span>INFO</span><b>${escHtml(s.code)}</b></div>` : '') +
    `<div class="as-g">${cell('활주로', rw + (s.appr ? ` (${s.appr})` : ''), true)}${cell('바람', w, true)}${cell('QNH', s.qnh, true)}` +
    cell('시정', s.vis) + cell('구름', s.clouds.slice(0, 3).join(' ')) +
    cell('기온/이슬점', s.temp != null ? `${s.temp}/${s.dp != null ? s.dp : '—'}°C` : '') + cell('전이고도', s.trl) + `</div></div>`;
}
// ATIS 칸(08-ifrdb _atisBlock) 맨 위에 한눈 요약
appOn('atis:top', d => atisSummaryHtml(d && d.text));

// ══════════════════════════════════════════════════════════════════
//  17. 지형 색칠(TAWS) — 지도 레이어
// ══════════════════════════════════════════════════════════════════
// 지형 고도(Terrarium DEM, 3D · T-CUT 과 같은 자료)를 지도에 칠한다. 두 가지 중 고른다.
//   · TAWS — 내 고도 기준: 지형이 고도보다 높거나 100ft 안이면 빨강, 1,000ft 안이면 노랑.
//     GPS 로 날고 있으면 GPS 고도, 아니면 '기준 고도'(비행 전 점검용 — 고를 수 있다)
//   · 지형 높이 색 — 높이에 따라 초록 → 노랑 → 갈색 → 흰색(등고 띠)
// 높이 칸은 05-gps 의 한 곳(demTileGet · 한도 DEM_KEEP)에서 받아 두고, 고도가 100ft 단위로 바뀔 때만 다시 칠한다.
const TAWS_SRC_MAX_Z = 12, TAWS_RED_FT = 100, TAWS_YEL_FT = 1000;
let tawsMode = 'off';
try { const v = appStore.str('tawsMode'); if (['off', 'taws', 'hypso'].includes(v)) tawsMode = v; } catch (e) { _swallow(e); }
let tawsRefFt = 1500;
try { const v = +appStore.str('tawsRefFt'); if (v >= 0 && v <= 20000) tawsRefFt = v; } catch (e) { _swallow(e); }
let _tawsLayer = null, _tawsBand = null;
function tawsAltFt() {
  const live = gpsFresh(GPS_LIVE_MS);
  return live ? Math.round(S.alt || 0) : tawsRefFt;
}
// 한 픽셀의 색 — [r, g, b, a] (a=0 이면 칠하지 않는다)
function tawsColor(mode, elevM, altFt) {
  const ft = elevM * 3.28084;
  if (mode === 'taws') {
    if (ft >= altFt - TAWS_RED_FT) return [229, 35, 35, 150];
    if (ft >= altFt - TAWS_YEL_FT) return [255, 196, 0, 120];
    return [0, 0, 0, 0];
  }
  if (elevM <= 0) return [0, 0, 0, 0];
  const st = [[0, [70, 150, 70]], [300, [150, 190, 80]], [700, [230, 205, 90]], [1200, [190, 120, 60]], [1700, [150, 90, 70]], [2200, [235, 235, 235]]];
  for (let i = 1; i < st.length; i++) if (elevM <= st[i][0]) {
    const [a0, c0] = st[i - 1], [a1, c1] = st[i], f = (elevM - a0) / (a1 - a0);
    return [0, 1, 2].map(k => Math.round(c0[k] + (c1[k] - c0[k]) * f)).concat([110]);
  }
  return [235, 235, 235, 110];
}
function _tawsPaint(canvas, coords) {
  const z0 = coords.z, sz = Math.min(z0, TAWS_SRC_MAX_Z), sh = z0 - sz;
  const sx = coords.x >> sh, sy = coords.y >> sh, sub = 1 << sh;
  return demTileGet(`${sz}/${sx}/${sy}`).then(arr => {
    const g = canvas.getContext('2d');
    if (!arr) { g.clearRect(0, 0, 256, 256); return; }
    const img = g.createImageData(256, 256), d = img.data, alt = tawsAltFt();
    const ox = (coords.x - (sx << sh)) * 256 / sub, oy = (coords.y - (sy << sh)) * 256 / sub;
    // 같은 높이는 같은 색 — 미터 값별로 한 번만 계산한다
    const memo = new Map();
    for (let py = 0; py < 256; py++) {
      const srow = Math.min(255, Math.floor(oy + py / sub)) * 256;
      for (let px = 0; px < 256; px++) {
        const e = arr[srow + Math.min(255, Math.floor(ox + px / sub))];
        let c = memo.get(e); if (!c) { c = tawsColor(tawsMode, e, alt); memo.set(e, c); }
        const i = (py * 256 + px) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3];
      }
    }
    g.putImageData(img, 0, 0);
  });
}
function _tawsMake() {
  if (typeof L === 'undefined' || typeof leafMap === 'undefined') return null;
  if (!leafMap.getPane('tawsPane')) { const p = leafMap.createPane('tawsPane'); p.style.zIndex = 330; p.style.pointerEvents = 'none'; }
  const Lay = L.GridLayer.extend({
    createTile(coords, done) {
      const c = document.createElement('canvas'); c.width = c.height = 256;
      _tawsPaint(c, coords).then(() => done(null, c), e => done(e, c));
      return c;
    },
  });
  return new Lay({ pane: 'tawsPane', opacity: 1, updateWhenIdle: true, keepBuffer: 1, maxNativeZoom: 16, minZoom: 6 });
}
function tawsSet(mode) {
  tawsMode = ['off', 'taws', 'hypso'].includes(mode) ? mode : 'off';
  appStore.setStr('tawsMode', tawsMode);
  if (_tawsLayer) { try { leafMap.removeLayer(_tawsLayer); } catch (e) { _swallow(e); } _tawsLayer = null; }
  if (tawsMode !== 'off') { _tawsLayer = _tawsMake(); if (_tawsLayer) _tawsLayer.addTo(leafMap); _tawsBand = Math.round(tawsAltFt() / 100); }
  _tawsBtn(); _tawsLegend();
  if (uiSheetIsOpen('taws')) tawsOpen();
}
function tawsRefStep(d) {
  tawsRefFt = Math.max(0, Math.min(15000, tawsRefFt + (+d)));
  appStore.setStr('tawsRefFt', String(tawsRefFt));
  tawsRepaint(true);
  if (uiSheetIsOpen('taws')) tawsOpen();
}
// 고도가 100ft 넘게 바뀌면 다시 칠한다(TAWS 일 때만)
function tawsRepaint(force) {
  if (!_tawsLayer || tawsMode !== 'taws') return;
  const b = Math.round(tawsAltFt() / 100);
  if (!force && b === _tawsBand) return;
  _tawsBand = b;
  try { Object.values(_tawsLayer._tiles || {}).forEach(t => { if (t.el && t.coords) _tawsPaint(t.el, t.coords); }); } catch (e) { _swallow(e); }
  _tawsLegend();
}
appEvery('tawsRepaint', 3000, () => tawsRepaint(false), { visual: true });
function _tawsBtn() {
  const b = document.getElementById('taws-btn');
  if (!b) return;
  b.classList.toggle('active', tawsMode !== 'off');
  b.innerHTML = `${icon('terrain')}<span>${tawsMode === 'hypso' ? '지형색' : 'TAWS'}</span>`;
  try { _lyrRender(); } catch (e) { _swallow(e); }
}
function _tawsLegend() {
  let el = document.getElementById('taws-leg');
  const wrap = document.getElementById('map-wrap');
  if (tawsMode === 'off') { if (el) el.remove(); return; }
  if (!el && wrap) { el = document.createElement('div'); el.id = 'taws-leg'; el.setAttribute('data-act', 'tawsOpen'); wrap.appendChild(el); }
  if (!el) return;
  const live = typeof gpsMode !== 'undefined' && gpsMode;
  el.innerHTML = tawsMode === 'taws'
    ? `<i style="background:#e52323"></i>고도−${TAWS_RED_FT} 위 <i style="background:#ffc400"></i>−${TAWS_YEL_FT} 안 <b>${live ? 'GPS' : '기준'} ${tawsAltFt().toLocaleString()}ft</b>`
    : `<i style="background:#469646"></i>낮음 <i style="background:#e6cd5a"></i>2,300ft <i style="background:#be783c"></i>3,900ft <i style="background:#ebebeb"></i>7,200ft+`;
}
function tawsOpen() {
  const live = typeof gpsMode !== 'undefined' && gpsMode;
  const opt = (k, t, d) => `<div class="sh-row${tawsMode === k ? ' on' : ''}" ${act('tawsSet', k)}><span class="rm-chk${tawsMode === k ? ' on' : ''}"></span><span><b>${t}</b><small>${d}</small></span></div>`;
  uiSheetOpen('taws', '지형 색칠', `<div class="sh-sub">3D · T-CUT 과 같은 지형 자료(약 30m 칸)로 지도를 칠합니다. 장애물(송전선 · 철탑)은 장애물 레이어를 함께 켜세요.</div>` +
    opt('off', '끔', '지도만') +
    opt('taws', 'TAWS — 내 고도 기준', `지형이 내 고도보다 높거나 ${TAWS_RED_FT}ft 안이면 빨강, ${TAWS_YEL_FT}ft 안이면 노랑`) +
    opt('hypso', '지형 높이 색', '높이에 따라 초록 → 노랑 → 갈색 → 흰색') +
    `<div class="taws-ref"><span>기준 고도 <small>${live ? 'GPS 로 날 때는 GPS 고도를 씁니다' : '비행 전 점검용 — GPS 가 꺼져 있을 때'}</small></span>` +
    `<span class="ui-btn sm" ${act('tawsRefStep', -500)}>−500</span><b>${tawsRefFt.toLocaleString()}ft</b><span class="ui-btn sm" ${act('tawsRefStep', 500)}>＋500</span></div>` +
    `<div class="rm-note">참고용입니다 — 지형 자료의 오차 · 빠진 곳이 있을 수 있고, 장애물 높이는 들어 있지 않습니다.</div>`);
}
(function tawsInit() {
  const g = document.getElementById('lyr-group');
  if (g && !document.getElementById('taws-btn')) {
    const b = document.createElement('button');
    b.id = 'taws-btn'; b.className = 'ds-lyr'; b.setAttribute('data-act', 'tawsOpen'); b.title = '지형 색칠 — TAWS(내 고도 기준) · 지형 높이 색';
    g.appendChild(b);
    try { if (!LYR_IDS.includes('taws-btn')) LYR_IDS.push('taws-btn'); } catch (e) { _swallow(e); }
  }
  _tawsBtn();
  if (tawsMode !== 'off') setTimeout(() => tawsSet(tawsMode), 0);
})();
appOn('layers:rows', () => `<div class="lg-open" data-act="tawsOpen">${icon('terrain', 's')} 지형 색칠(TAWS) — ${{ off: '끔', taws: 'TAWS', hypso: '지형 높이 색' }[tawsMode]}</div>`);

// ══════════════════════════════════════════════════════════════════
//  18. 경로 단면 전체 화면 — 지형 · 장애물 · 공역 바닥/천장
// ══════════════════════════════════════════════════════════════════
// T-CUT(경로) 단면을 화면 가득 펼친다. 날고 있으면 지금 자리부터, 아니면 출발부터 끝까지(최대 200NM).
// 지나는 공역은 바닥~천장 띠로(금지 빨강 · 제한/위험 주황 · 관제권 파랑 · TMA/기타 청록),
// 손가락을 대고 움직이면 그 자리의 거리 · 지형 · 장애물 · 공역을 읽어 준다.
const VSDX_MAX_NM = 200, VSDX_N = 320;
const VSDX = { V: null, x: null };
// 경로 펴기 · 지형 · 장애물은 T-CUT 경로 단면과 한 벌(13-vsd vsdLine · vsdSample) — 같은 경로 · 같은 자료면
// 손가락을 움직여도 다시 셈하지 않고 그리기만 한다. 공역 띠만 여기서 덧붙인다.
const ASPC_BAND = g => /금지/.test(g) ? ['#ff1744', '금지'] : /제한|위험/.test(g) ? ['#ff9100', '제한·위험'] : g === '관제권' ? ['#2979ff', '관제권'] : /MOA|훈련/.test(g) ? ['#ab47bc', 'MOA·훈련'] : ['#26c6da', g];
// 공역 — 점마다 안에 드는 공역의 바닥 · 천장(이어진 구간을 띠 하나로)
function _vsdxBands(pts) {
  const bands = new Map();
  try {
    pts.forEach((p, i) => AIRSPACE_DB.forEach(a => {
      if (a.grp === 'FIR' || a.grp === 'KADIZ' || /APP 교신권|서산 반경권/.test(a.grp)) return;
      if (_aspcDistNM(a, p.lat, p.lon, 0) > 0) return;
      const r = aspcAltRange(a.alt, p.ft); if (!r) return;
      let b = bands.get(a.id);
      if (!b) { b = { name: a.name, grp: a.grp, lo: r.lo, hi: Math.min(r.hi, 20000), segs: [] }; bands.set(a.id, b); }
      const last = b.segs[b.segs.length - 1];
      if (last && last.i1 === i - 1) last.i1 = i; else b.segs.push({ i0: i, i1: i });
    }));
  } catch (e) { _swallow(e); }
  return { bands: [...bands.values()] };
}
function vsdxProfile() {
  const flying = (typeof gpsMode !== 'undefined' && gpsMode) && S.awp >= 0 && S.awp < (S.wps || []).length;
  const L = vsdLine(flying, VSDX_MAX_NM);
  if (!L) return null;
  return Object.assign({ flying }, vsdSample(L, VSDX_N, { tag: 'vsdx', ext: _vsdxBands }));
}
function vsdxDraw() {
  const cv = document.getElementById('vsdx-cv');
  if (!cv) return;
  const W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const V = VSDX.V = vsdxProfile();
  g.fillStyle = '#06090d'; g.fillRect(0, 0, W, H);
  g.font = '600 12px -apple-system, Segoe UI, Roboto, sans-serif';
  if (!V) { g.fillStyle = '#a9b6c3'; g.textAlign = 'center'; g.fillText('비행계획(지점 둘 이상)이 있어야 경로 단면을 그립니다', W / 2, H / 2); return; }
  const acFt = V.flying ? (S.alt || 0) : 0;
  const plan = V.wps.filter(w => w.alt != null).map(w => w.alt);
  const capBand = Math.max(V.maxFt + 3000, ...plan, acFt + 1500, 5000);
  const top = Math.ceil(Math.min(Math.max(capBand, ...V.obst.map(o => o.topFt + 500)), 15000) / 1000) * 1000;
  const PADL = 44, PADB = 22, PADT = 8;
  const X = d => PADL + (W - PADL - 8) * d / V.tot;
  const Y = a => (H - PADB) - (H - PADB - PADT) * Math.max(0, Math.min(a, top)) / top;
  g.strokeStyle = '#1e2c38'; g.fillStyle = '#8aa3b8'; g.lineWidth = 1; g.textAlign = 'right';
  const step = top > 8000 ? 2000 : top > 4000 ? 1000 : 500;
  for (let a = step; a < top; a += step) { const y = Y(a); g.beginPath(); g.moveTo(PADL, y); g.lineTo(W, y); g.stroke(); g.fillText(a.toLocaleString(), PADL - 4, y + 4); }
  // 공역 띠
  V.bands.forEach(b => {
    const [col, lab] = ASPC_BAND(b.grp);
    b.segs.forEach(s => {
      const x0 = X(V.pts[s.i0].d), x1 = X(V.pts[s.i1].d), y0 = Y(b.hi), y1 = Y(b.lo);
      g.fillStyle = col + '2a'; g.fillRect(x0, y0, Math.max(2, x1 - x0), y1 - y0);
      g.strokeStyle = col; g.lineWidth = 1.2; g.setLineDash([5, 3]); g.strokeRect(x0, y0, Math.max(2, x1 - x0), y1 - y0); g.setLineDash([]);
      if (x1 - x0 > 50) { g.fillStyle = col; g.textAlign = 'left'; g.fillText(String(b.name).slice(0, 14), x0 + 3, Math.max(PADT + 11, y0 + 12)); }
    });
  });
  // 지형
  for (let i = 0; i + 1 < V.pts.length; i++) {
    const a = V.pts[i], b = V.pts[i + 1], eMax = Math.max(a.ft, b.ft);
    g.fillStyle = V.flying ? (acFt - eMax < 100 ? '#c62828' : acFt - eMax < 500 ? '#c9a227' : '#4e6b3a') : '#4e6b3a';
    g.beginPath(); g.moveTo(X(a.d), H - PADB); g.lineTo(X(a.d), Y(a.ft)); g.lineTo(X(b.d), Y(b.ft)); g.lineTo(X(b.d), H - PADB); g.closePath(); g.fill();
  }
  // 장애물
  V.obst.forEach(o => {
    const x = X(o.d); g.strokeStyle = o.k === 'aerial' ? '#e040fb' : '#ff7043'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(x, Y(o.topFt)); g.lineTo(x, H - PADB); g.stroke();
    g.fillStyle = g.strokeStyle; g.beginPath(); g.moveTo(x, Y(o.topFt) - 5); g.lineTo(x - 4, Y(o.topFt) + 2); g.lineTo(x + 4, Y(o.topFt) + 2); g.closePath(); g.fill();
  });
  // 계획 고도 · 지금 고도
  const pl = (V.flying ? [{ d: 0, alt: acFt }] : []).concat(V.wps.filter(w => w.alt != null));
  if (pl.length > 1) { g.strokeStyle = '#ff4dd2'; g.lineWidth = 2; g.beginPath(); pl.forEach((p, i) => i ? g.lineTo(X(p.d), Y(p.alt)) : g.moveTo(X(p.d), Y(p.alt))); g.stroke(); }
  if (V.flying) { const ay = Y(acFt); g.strokeStyle = '#00e5ff'; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(PADL, ay); g.lineTo(W, ay); g.stroke(); g.setLineDash([]); g.fillStyle = '#00e5ff'; g.textAlign = 'left'; g.fillText(`▶ ${uAlt(acFt)}`, PADL + 4, ay - 4); }
  // 지점
  g.textAlign = 'center';
  V.wps.forEach(w => { const x = X(w.d); g.strokeStyle = '#ffee00'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, H - PADB); g.lineTo(x, PADT); g.globalAlpha = .25; g.stroke(); g.globalAlpha = 1; g.fillStyle = '#ffee00'; g.fillText(String(w.ident).slice(0, 8), Math.min(W - 24, Math.max(PADL + 20, x)), H - 6); });
  // 손가락 자리
  if (VSDX.x != null) {
    const x = Math.max(PADL, Math.min(W - 8, VSDX.x)), d = (x - PADL) / (W - PADL - 8) * V.tot;
    g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, PADT); g.lineTo(x, H - PADB); g.stroke();
    const r = vsdxReadAt(d);
    const el = document.getElementById('vsdx-read');
    if (el) el.innerHTML = r.html;
  }
}
// 단면 위 d(NM) 자리에서 읽기
function vsdxReadAt(d) {
  const V = VSDX.V; if (!V) return { html: '' };
  const p = V.pts.reduce((b, q) => Math.abs(q.d - d) < Math.abs(b.d - d) ? q : b, V.pts[0]);
  const i = V.pts.indexOf(p);
  const ob = V.obst.filter(o => Math.abs(o.d - p.d) <= V.tot / VSDX_N * 2).sort((a, b) => b.topFt - a.topFt)[0];
  const sp = V.bands.filter(b => b.segs.some(s => i >= s.i0 && i <= s.i1));
  return { d: p.d, ft: p.ft, ob, sp, html: `<b>${p.d.toFixed(1)}NM</b> · 지형 ${uAlt(p.ft)}${ob ? ` · 장애물 ${uAlt(ob.topFt)}` : ''}` +
    (sp.length ? ' · ' + sp.map(b => `${escHtml(b.name)} ${uAlt(b.lo)}~${uAlt(b.hi)}`).join(' · ') : ' · 공역 없음') };
}
function vsdxOpen() {
  vsdxClose();
  const ov = document.createElement('div');
  ov.id = 'vsdx';
  ov.innerHTML = `<div class="vx-h"><b>경로 단면</b><span id="vsdx-sub"></span><button data-act="vsdxClose" aria-label="닫기">${icon('x')}</button></div>` +
    `<canvas id="vsdx-cv"></canvas><div class="vx-read" id="vsdx-read">손가락을 대고 움직이면 그 자리를 읽습니다</div>` +
    `<div class="vx-leg"><i style="background:#4e6b3a"></i>지형 <i style="background:#ff7043"></i>장애물 <i style="background:#ff1744"></i>금지 <i style="background:#ff9100"></i>제한·위험 <i style="background:#2979ff"></i>관제권 <i style="background:#26c6da"></i>TMA 등 <i style="background:#ff4dd2"></i>계획 고도</div>`;
  document.body.appendChild(ov);
  const cv = ov.querySelector('canvas');
  const mv = e => { const r = cv.getBoundingClientRect(); VSDX.x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left; vsdxDraw(); };
  cv.addEventListener('pointerdown', mv); cv.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'touch') mv(e); });
  requestAnimationFrame(() => {
    vsdxDraw();
    const V = VSDX.V, s = document.getElementById('vsdx-sub');
    if (s && V) s.textContent = `${V.flying ? '지금 자리부터' : '출발부터'} ${uDist(V.tot)} · 공역 ${V.bands.length}곳 · 장애물 ${V.obst.length}건${V.miss > V.pts.length / 3 ? ' · 지형 받는 중' : ''}`;
  });
  // 지형 칸이 들어오면 다시 그린다(몇 초)
  // (주기 작업 한곳 appEvery — 화면이 꺼지거나 앱이 뒤에 있으면 쉰다)
  appEveryStop('vsdx');
  appEvery('vsdx', 2000, () => { if (!document.getElementById('vsdx')) { appEveryStop('vsdx'); return; } vsdxDraw(); }, { visual: true });
  return true;
}
function vsdxClose() { appEveryStop('vsdx'); VSDX.x = null; const o = document.getElementById('vsdx'); if (o) o.remove(); }
// T-CUT 패널에 '크게' 단추 · PLAN · 도우미에서도 연다
(function () {
  const tc = document.getElementById('terrain-cut');
  if (tc && !document.getElementById('vsdx-btn')) {
    const b = document.createElement('button');
    b.id = 'vsdx-btn'; b.setAttribute('data-act', 'vsdxOpen'); b.title = '경로 단면 크게 — 지형 · 장애물 · 공역';
    b.innerHTML = `${icon('terrain', 's')}<span>크게</span>`;
    tc.appendChild(b);
  }
})();
appOn('fp:screen', (mode, area) => {
  if (mode !== 'LIST' || !area || area.querySelector('[data-act="vsdxOpen"]')) return;
  const br = area.querySelector('[data-act="briefOpen"]');
  if (br) br.insertAdjacentHTML('beforebegin', `<button class="ui-btn block sm" data-act="vsdxOpen">${icon('terrain', 'cat-' + iconCat('terrain'))} 경로 단면</button>`);
});

appRegister({ tawsOpen, tawsSet, tawsRefStep, vsdxOpen, vsdxClose });
