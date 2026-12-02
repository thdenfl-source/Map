// ══════════════════════════════════════════════════════════════════
//  24-route — 선회 예측 지형 · 송전선 횡단 · 저고도 구간 · 바람 급변 · 도로/강 따라가기 · 랜드마크
// ══════════════════════════════════════════════════════════════════
const _rtEsc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const _rtGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const _rtSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { _swallow(e); } };
const _rtFlying = () => { try { return typeof tawsFlying === 'function' ? tawsFlying() : (gpsMode && S.spd >= 30); } catch (e) { return false; } };
const RT_FT = 3.28084;
// 평면 근사(NM) — lat0/lon0 기준
const _rtXY = (lat0, lat, lon) => [lon * 60 * Math.cos(lat0 * D2R), lat * 60];
function _rtSegX(a, b, c, d) {       // 선분 ab · cd 교차 → ab 위 비율 u (없으면 null)
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const q = [c[0] - a[0], c[1] - a[1]], u = (q[0] * s[1] - q[1] * s[0]) / den, v = (q[0] * r[1] - q[1] * r[0]) / den;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? u : null;
}

// ══════════════════════════════════════════════════════════════════
//  2. 선회 예측 — 지금 선회율로 2분 동안 갈 길의 지형 여유를 색으로 · 몇 초 뒤인지
// ══════════════════════════════════════════════════════════════════
// 지형 경보(05-gps)와 장애물 경보(13-hazard)는 이미 선회 중이면 휘어 갈 길을 따라 본다.
// 여기서는 그 길을 지도에 여유고도 색(초록 · 노랑 · 빨강)으로 그리고, 여유가 300ft 아래로
// 줄어드는 곳이 몇 초 뒤인지 알린다(선회를 멈추거나 높이를 잡을 시간을 주려고).
const TT_SEC = 120, TT_N = 24, TT_CAUTION_FT = 300, TT_WARN_FT = 100, TT_MIN_RATE = 1.5;
let _ttLayer = null, _ttSaid = 0;
function turnTerrainPredict(opts) {
  const o = opts || {};
  const rate = o.rate != null ? o.rate : (typeof _trendTurnRate === 'function' ? _trendTurnRate() : 0);
  const gs = o.gs != null ? o.gs : _flGsKt(), alt = o.alt != null ? o.alt : (S.alt || 0);
  if (Math.abs(rate) < TT_MIN_RATE || !(gs > 20)) return null;
  const dist = gs * TT_SEC / 3600, path = lookaheadPath(dist, TT_N, { rate, gs, lat: o.lat, lon: o.lon, trk: o.trk });
  let obs = []; try { obs = obstThreats({ rate, gs, lat: o.lat, lon: o.lon, trk: o.trk, alt }).filter(t => t.topFt != null); } catch (e) { _swallow(e); }
  const pts = path.map((p, i) => {
    const e = _tcElev(p[0], p[1]), d = dist * i / TT_N;
    let top = e == null ? null : Math.max(0, e) * RT_FT;
    obs.forEach(t => { if (Math.abs(t.nm - d) <= dist / TT_N && (top == null || t.topFt > top)) top = t.topFt; });
    return { lat: p[0], lon: p[1], s: TT_SEC * i / TT_N, clr: top == null ? null : alt - top };
  });
  const first = pts.find((p, i) => i > 0 && p.clr != null && p.clr < TT_CAUTION_FT);
  return { pts, first, rate };
}
function turnTerrainTick() {
  const flying = _rtFlying();
  const R = flying ? turnTerrainPredict() : null;
  if (typeof leafMap === 'undefined') return R;
  if (_ttLayer) { _ttLayer.clearLayers(); } else { _ttLayer = L.layerGroup().addTo(leafMap); }
  if (!R) return null;
  for (let i = 0; i + 1 < R.pts.length; i++) {
    const a = R.pts[i], b = R.pts[i + 1], c = [a.clr, b.clr].filter(v => v != null);
    const m = c.length ? Math.min(...c) : null;
    const col = m == null ? '#8a97a5' : m < TT_WARN_FT ? '#ff1744' : m < TT_CAUTION_FT ? '#ffc400' : '#00e07a';
    L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: col, weight: 5, opacity: 0.75, interactive: false, lineCap: 'butt' }).addTo(_ttLayer);
  }
  if (R.first && Date.now() - _ttSaid > 30000) {
    _ttSaid = Date.now();
    const s = Math.max(5, Math.round(R.first.s / 5) * 5);
    uiToast(`선회를 계속하면 약 ${s}초 뒤 지형 · 장애물 여유 ${Math.round(R.first.clr)}ft`, R.first.clr < TT_WARN_FT ? 'err' : 'warn', 7000);
    try { if (R.first.clr < TT_WARN_FT) voiceSay('선회 지형 주의.', 'turnterr', 30000, { urgent: true }); } catch (e) { _swallow(e); }
  }
  return R;
}
appEvery('turnTerrain', 2000, turnTerrainTick, { flying: true, visual: true });

// ══════════════════════════════════════════════════════════════════
//  7 · 8. 경로 위험 — 송전선 횡단 · 저고도 구간(계획 고도 기준)
// ══════════════════════════════════════════════════════════════════
// 다리마다 계획 고도(지점의 VNAV 고도, 없으면 'PLAN 계획 고도')로 날 때
//   · 송전선을 가로지르는 곳(OSM — 받아 둔 칸) — 지도에 번개 표시 · 높이
//   · 지형 · 장애물에서 500ft 안으로 나는 구간 — 지도에 빨간 띠 · PLAN · 브리핑에 목록
const LOW_FT = 500;
let planAltFt = +_rtGet('planAltFt', 1500) || 1500;
let routeHazOn = _rtGet('routeHazOn', true) !== false;
let _rhLayer = null, _rhLast = null;
function legAltFt(i) {          // i = 다리 끝 지점
  for (let k = i; k < S.wps.length; k++) if (Number.isFinite(S.wps[k].vnavAlt)) return S.wps[k].vnavAlt;
  return planAltFt;
}
function _rhCellsWanted() {     // 경로를 따라 장애물 칸을 받아 두게 한다
  try { _routeSamples(0.15).forEach(p => hzWant(hzCellKey('o', p.lat, p.lon))); } catch (e) { _swallow(e); }
}
function routeHazards() {
  if (!S.wps || S.wps.length < 2) return null;
  let lines = [], obs = [];
  try { ({ lines, obs } = hzObstacles()); } catch (e) { _swallow(e); }
  const cross = [], low = [];
  let along0 = 0;
  for (let i = 1; i < S.wps.length; i++) {
    const A = S.wps[i - 1], B = S.wps[i], len = distance(A.lat, A.lon, B.lat, B.lon), alt = legAltFt(i), lat0 = (A.lat + B.lat) / 2;
    const a = _rtXY(lat0, A.lat, A.lon), b = _rtXY(lat0, B.lat, B.lon);
    // 송전선 · 삭도 횡단
    lines.forEach(l => {
      for (let k = 0; k + 1 < l.pts.length; k++) {
        const c = _rtXY(lat0, l.pts[k][0], l.pts[k][1]), d = _rtXY(lat0, l.pts[k + 1][0], l.pts[k + 1][1]);
        const u = _rtSegX(a, b, c, d);
        if (u == null) continue;
        const lat = A.lat + (B.lat - A.lat) * u, lon = A.lon + (B.lon - A.lon) * u;
        const e = _tcElev(lat, lon), top = e == null ? null : (Math.max(0, e) + l.h) * RT_FT;
        cross.push({ leg: i, at: along0 + len * u, lat, lon, h: Math.round(l.h), hk: l.hk, k: l.k, v: l.v, name: l.name, topFt: top, clr: top == null ? null : Math.round(alt - top) });
        break;
      }
    });
    // 저고도 — 0.25NM 마다 지형 · 가까운(0.15NM) 장애물 꼭대기
    const n = Math.max(2, Math.ceil(len / 0.25));
    let run = null;
    for (let s = 0; s <= n; s++) {
      const f = s / n, p = destPoint(A.lat, A.lon, bearing(A.lat, A.lon, B.lat, B.lon), len * f);
      const e = _tcElev(p[0], p[1]);
      let top = e == null ? null : Math.max(0, e) * RT_FT;
      obs.forEach(o => { if (Math.abs(o.lat - p[0]) < 0.004 && distance(o.lat, o.lon, p[0], p[1]) < 0.15 && e != null) top = Math.max(top, (Math.max(0, e) + o.h) * RT_FT); });
      cross.forEach(c => { if (c.leg === i && c.topFt != null && Math.abs(c.at - (along0 + len * f)) < 0.15) top = Math.max(top == null ? 0 : top, c.topFt); });
      const clr = top == null ? null : alt - top;
      if (clr != null && clr < LOW_FT) {
        if (!run) run = { leg: i, from: along0 + len * f, to: along0 + len * f, minClr: clr, pts: [] };
        run.to = along0 + len * f; run.minClr = Math.min(run.minClr, clr); run.pts.push(p);
      } else if (run) { low.push(run); run = null; }
    }
    if (run) low.push(run);
    along0 += len;
  }
  _rhLast = { cross, low, total: along0, t: Date.now() };
  return _rhLast;
}
function _rhDraw() {
  if (typeof leafMap === 'undefined') return;
  if (_rhLayer) _rhLayer.clearLayers(); else _rhLayer = L.layerGroup().addTo(leafMap);
  if (!routeHazOn) return;
  const R = routeHazards(); if (!R) return;
  R.low.forEach(r => { if (r.pts.length > 1) L.polyline(r.pts, { color: '#ff1744', weight: 9, opacity: 0.38, interactive: true }).bindTooltip(`저고도 — 여유 최소 ${Math.round(r.minClr)}ft`).addTo(_rhLayer); });
  R.cross.forEach(c => L.marker([c.lat, c.lon], { keyboard: false, zIndexOffset: 300,
    icon: L.divIcon({ className: 'rh-pl', iconSize: [26, 26], iconAnchor: [13, 13],
      html: `${icon('bolt')}<b>${c.h}m</b>` }) })
    .bindTooltip(`${c.k === 'aerial' ? '삭도·케이블카' : '송전선'} 횡단${c.v ? ' ' + _rtEsc(c.v.split(';')[0] / 1000 + 'kV') : ''} · 높이 ${c.h}m${c.hk ? '' : '(어림)'}${c.clr != null ? ` · 계획 고도 여유 ${c.clr}ft` : ''}`).addTo(_rhLayer));
}
function routeHazToggle() { routeHazOn = !routeHazOn; _rtSet('routeHazOn', routeHazOn); _rhDraw(); _lyPanelSync(); }
async function planAltSet() {
  const v = await uiPrompt('계획 고도(ft, MSL) — 지점에 VNAV 고도가 없는 다리에 씁니다', String(planAltFt));
  if (v == null) return;
  const n = Math.round(+String(v).replace(/[^\d.]/g, ''));
  if (!(n >= 0 && n <= 20000)) { uiAlert('0~20,000ft 로 넣어 주세요.'); return; }
  planAltFt = n; _rtSet('planAltFt', n);
  _rhDraw(); try { fpRender(); } catch (e) { _swallow(e); }
}
function routeHazHtml(R) {
  if (!R) return '';
  const lowNm = R.low.reduce((s, r) => s + (r.to - r.from), 0), minC = R.low.length ? Math.min(...R.low.map(r => r.minClr)) : null;
  const hiPl = R.cross.reduce((m, c) => Math.max(m, c.h), 0);
  return `<div class="rh-box"><div class="rh-h">경로 위험 <span class="ui-btn sm" ${act('planAltSet')}>계획 고도 ${planAltFt.toLocaleString()}ft</span></div>` +
    `<div class="rh-r ${R.cross.length ? 'warn' : ''}">${icon('bolt', 's')} 송전선 · 삭도 횡단 <b>${R.cross.length}곳</b>${R.cross.length ? ` · 최고 ${hiPl}m` : ''}${R.cross.some(c => c.clr != null && c.clr < LOW_FT) ? ' · <b>여유 500ft 미만 있음</b>' : ''}</div>` +
    `<div class="rh-r ${R.low.length ? 'bad' : ''}">${icon('terrain', 's')} 저고도(여유 ${LOW_FT}ft 미만) <b>${R.low.length}구간</b>${R.low.length ? ` · ${lowNm.toFixed(1)}NM · 최소 ${Math.round(minC)}ft` : ''}</div>` +
    R.low.slice(0, 4).map(r => `<div class="rh-s">${_rtEsc(S.wps[r.leg - 1].ident)}→${_rtEsc(S.wps[r.leg].ident)} ${r.from.toFixed(1)}~${r.to.toFixed(1)}NM · 여유 ${Math.round(r.minClr)}ft</div>`).join('') +
    `<div class="rh-n">장애물은 받아 둔 칸(OSM)만 · 지형 약 30m 칸 — 참고용</div></div>`;
}
appOn('plan:list', area => {
  if (!area || !S.wps || S.wps.length < 2) return;
  _rhCellsWanted();
  const R = routeHazards();
  const el = document.createElement('div'); el.innerHTML = routeHazHtml(R);
  const anchor = area.querySelector('#fp-wx');
  if (anchor) anchor.after(el.firstChild); else area.appendChild(el.firstChild);
  _rhDraw();
});
appEvery('routeHaz', 15000, () => { if (routeHazOn && S.wps && S.wps.length > 1) { _rhCellsWanted(); _rhDraw(); } }, { visual: true });
appOn('brief:data', B => { B.rh = routeHazards(); });
appOn('brief:secs', (B, sec, li) => B.rh ? sec('rh', `송전선 ${B.rh.cross.length} · 저고도 ${B.rh.low.length}`,
  li(`계획 고도 ${planAltFt.toLocaleString()}ft(지점 VNAV 고도가 있으면 그것) 기준`) +
  li(`송전선 · 삭도 횡단 ${B.rh.cross.length}곳${B.rh.cross.length ? ' — ' + B.rh.cross.slice(0, 5).map(c => `${c.at.toFixed(1)}NM ${c.h}m`).join(', ') : ''}`, B.rh.cross.length ? 'warn' : '') +
  (B.rh.low.length ? B.rh.low.map(r => li(`저고도 ${_rtEsc(S.wps[r.leg - 1].ident)}→${_rtEsc(S.wps[r.leg].ident)} ${r.from.toFixed(1)}~${r.to.toFixed(1)}NM · 여유 ${Math.round(r.minClr)}ft`, 'bad')).join('') : li('저고도 구간 없음'))) : '');
appOn('brief:text', B => B.rh ? `\n송전선 횡단 ${B.rh.cross.length}곳 · 저고도(500ft 미만) ${B.rh.low.length}구간` : '');

// ══════════════════════════════════════════════════════════════════
//  9. 바람 급변
// ══════════════════════════════════════════════════════════════════
// 바람 추정(13-wind)이 2~5분 사이에 벡터로 12kt 넘게 바뀌면 알린다 — 난류 · 윈드시어 · 산악파 주의.
const WS_DIFF_KT = 12;
const _wsHist = [];
let _wsSaid = 0;
function windShiftCheck(w, now) {
  const t = now || Date.now();
  if (!w) return null;
  _wsHist.push({ t, dir: w.dir, kt: w.kt });
  while (_wsHist.length && t - _wsHist[0].t > 6 * 60e3) _wsHist.shift();
  const old = _wsHist.find(h => t - h.t >= 2 * 60e3);
  if (!old) return null;
  const v = (d, k) => [k * Math.sin(d * D2R), k * Math.cos(d * D2R)];
  const a = v(old.dir, old.kt), b = v(w.dir, w.kt), diff = Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (diff < WS_DIFF_KT) return { diff, alert: false };
  if (t - _wsSaid > 5 * 60e3) {
    _wsSaid = t;
    const f = (d, k) => `${String(Math.round(toMag(d)) % 360 || 360).padStart(3, '0')}°/${Math.round(k)}kt`;
    uiToast(`바람 급변 — ${f(old.dir, old.kt)} → ${f(w.dir, w.kt)} (${Math.round((t - old.t) / 60000)}분) · 난류 · 윈드시어 주의`, 'warn', 9000);
    try { voiceSay('바람 변화 주의.', 'windshift', 300000); } catch (e) { _swallow(e); }
  }
  return { diff, alert: true };
}
(function () {
  if (typeof windFeed !== 'function') return;
  const base = windFeed;
  windFeed = function (s, now) { const r = base.apply(this, arguments); try { if (r) windShiftCheck(r, now || s.t); } catch (e) { _swallow(e); } return r; };
})();

// ══════════════════════════════════════════════════════════════════
//  23. 도로 · 강 · 철길 따라가기
// ══════════════════════════════════════════════════════════════════
// 다리 하나를 골라, 그 사이를 따라 갈 고속도로 · 국도(간선) · 강 · 철길을 OSM 에서 찾아 후보로 보여 준다.
// 고르면 그 선을 따라가는 경유지(모양을 지키며 줄인 것)를 다리 사이에 넣는다.
const FOL_KIND = { motorway: '고속도로', trunk: '간선도로', river: '강', canal: '수로', rail: '철길' };
let _folCands = null, _folLeg = 0, _folPrev = null;
function folQuery(b) {
  const bb = b.map(v => v.toFixed(3)).join(',');
  return `[out:json][timeout:25];(way["highway"~"^(motorway|trunk)$"](${bb});way["waterway"~"^(river|canal)$"](${bb});way["railway"="rail"]["usage"~"main|branch"](${bb}););out tags geom;`;
}
// 같은 이름/번호끼리 묶어 그래프로 — A 근처 점에서 B 근처 점까지 가장 짧은 길
function folCandidates(json, A, B) {
  const groups = new Map();
  ((json && json.elements) || []).forEach(w => {
    if (w.type !== 'way' || !Array.isArray(w.geometry) || w.geometry.length < 2) return;
    const t = w.tags || {};
    const kind = t.highway || t.waterway || (t.railway ? 'rail' : '');
    const nm = t['name:ko'] || t.name || t.ref || '';
    if (!FOL_KIND[kind] || !nm) return;
    const key = `${kind}|${t.ref || nm}`;
    if (!groups.has(key)) groups.set(key, { kind, name: nm, ref: t.ref || '', ways: [] });
    groups.get(key).ways.push(w.geometry.map(p => [p.lat, p.lon]));
  });
  const legLen = distance(A.lat, A.lon, B.lat, B.lon), out = [];
  groups.forEach(g => {
    const node = new Map(), adj = new Map(), K = p => `${p[0].toFixed(5)},${p[1].toFixed(5)}`;
    const add = (a, b) => { const d = distance(a[0], a[1], b[0], b[1]); [[a, b], [b, a]].forEach(([x, y]) => { const kx = K(x); node.set(kx, x); node.set(K(y), y); if (!adj.has(kx)) adj.set(kx, []); adj.get(kx).push([K(y), d]); }); };
    g.ways.forEach(w => { for (let i = 1; i < w.length; i++) add(w[i - 1], w[i]); });
    // 끊긴 조각 잇기 — 끝점끼리 0.3NM 안
    const ends = g.ways.flatMap(w => [w[0], w[w.length - 1]]);
    for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) if (distance(ends[i][0], ends[i][1], ends[j][0], ends[j][1]) < 0.3) add(ends[i], ends[j]);
    const near = P => { let best = null; node.forEach((p, k) => { const d = distance(P.lat, P.lon, p[0], p[1]); if (!best || d < best.d) best = { k, d }; }); return best; };
    const s = near(A), e = near(B);
    if (!s || !e || s.d > 3 || e.d > 3 || s.k === e.k) return;
    // 다익스트라(점 수가 많지 않다 — 단순한 방식으로)
    const dist = new Map([[s.k, 0]]), prev = new Map(), done = new Set();
    while (true) {
      let u = null, du = Infinity;
      dist.forEach((d, k) => { if (!done.has(k) && d < du) { du = d; u = k; } });
      if (u == null || u === e.k) break;
      done.add(u);
      (adj.get(u) || []).forEach(([v, w]) => { const nd = du + w; if (nd < (dist.has(v) ? dist.get(v) : Infinity)) { dist.set(v, nd); prev.set(v, u); } });
    }
    if (!dist.has(e.k)) return;
    const path = []; for (let k = e.k; k; k = prev.get(k)) { path.unshift(node.get(k)); if (k === s.k) break; }
    const len = dist.get(e.k);
    if (len > legLen * 1.8 + 2) return;     // 너무 돌아가면 뺀다
    out.push({ kind: g.kind, name: g.name, ref: g.ref, path, len, gap: s.d + e.d });
  });
  return out.sort((a, b) => (a.len + a.gap * 2) - (b.len + b.gap * 2)).slice(0, 6);
}
function folWps(c, maxN) {
  const pts = c.path.map(p => ({ lat: p[0], lon: p[1] }));
  let tol = 0.12, out = trackSimplify(pts, tol);
  while (out.length > (maxN || 14) + 2 && tol < 5) { tol *= 1.5; out = trackSimplify(pts, tol); }
  const base = (c.ref || c.name).replace(/\s+/g, '').slice(0, 5);
  return out.slice(1, -1).map((p, i) => ({ ident: `${base}${i + 1}`.slice(0, 8), lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) }));
}
function folOpen() {
  if (!S.wps || S.wps.length < 2) { uiAlert('비행계획에 지점이 둘 이상 있어야 합니다.'); return; }
  uiSheetOpen('fol', '도로 · 강 따라가기', `<div class="sh-sub">어느 다리를 따라갈까요? 그 사이의 고속도로 · 간선도로 · 강 · 철길을 OSM 에서 찾습니다(인터넷 필요).</div>` +
    S.wps.slice(1).map((w, k) => { const a = S.wps[k], d = distance(a.lat, a.lon, w.lat, w.lon); return `<div class="sh-row${d > 80 ? ' off' : ''}" ${d > 80 ? '' : act('folFind', k + 1)}>${icon('route')}<span><b>${_rtEsc(a.ident)} → ${_rtEsc(w.ident)}</b><small>${d.toFixed(1)}NM${d > 80 ? ' — 너무 길어 나눠 주세요(80NM 까지)' : ''}</small></span></div>`; }).join(''));
}
async function folFind(i) {
  const A = S.wps[i - 1], B = S.wps[i]; if (!A || !B) return;
  _folLeg = i;
  uiSheetOpen('fol', '도로 · 강 따라가기', `<div class="sh-sub">${_rtEsc(A.ident)} → ${_rtEsc(B.ident)} 사이를 찾는 중…</div>`);
  const m = 0.05, b = [Math.min(A.lat, B.lat) - m, Math.min(A.lon, B.lon) - m, Math.max(A.lat, B.lat) + m, Math.max(A.lon, B.lon) + m];
  let json = null;
  for (const src of HZ_SRC) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 30000);
    try { const r = await fetch(src, { method: 'POST', body: 'data=' + encodeURIComponent(folQuery(b)), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); json = await r.json(); break; }
    catch (e) { /* 다음 서버로 */ } finally { clearTimeout(tm); }
  }
  if (!json) { uiSheetOpen('fol', '도로 · 강 따라가기', `<div class="sh-sub">OSM 에서 받지 못했습니다 — 인터넷을 확인하고 다시 해 주세요.</div>`); return null; }
  _folCands = folCandidates(json, A, B);
  uiSheetOpen('fol', '도로 · 강 따라가기', `<div class="sh-sub">${_rtEsc(A.ident)} → ${_rtEsc(B.ident)} (${distance(A.lat, A.lon, B.lat, B.lon).toFixed(1)}NM) — 고르면 지도에 미리 보이고, 한 번 더 누르면 경유지로 넣습니다.</div>` +
    (_folCands.length ? _folCands.map((c, k) => `<div class="sh-row" ${act('folPick', k)}>${icon(c.kind === 'river' || c.kind === 'canal' ? 'wind' : c.kind === 'rail' ? 'route' : 'direct')}<span><b>${_rtEsc(c.name)}${c.ref && c.ref !== c.name ? ` (${_rtEsc(c.ref)})` : ''}</b><small>${FOL_KIND[c.kind]} · 따라가면 ${c.len.toFixed(1)}NM · 끝에서 ${c.gap.toFixed(1)}NM 떨어짐</small></span></div>`).join('')
      : `<div class="sh-sub">이 다리를 따라가는 큰 도로 · 강 · 철길을 찾지 못했습니다.</div>`));
  return _folCands;
}
function folPick(k) {
  const c = _folCands && _folCands[+k]; if (!c) return;
  if (_folPrev && _folPrev.k === +k) return folApply(+k);
  try { if (_folPrev && _folPrev.layer) leafMap.removeLayer(_folPrev.layer); } catch (e) { _swallow(e); }
  try { navGo('map'); } catch (e) { _swallow(e); }
  const layer = L.polyline(c.path, { color: '#ff9800', weight: 5, opacity: 0.85, dashArray: '8 6', interactive: false }).addTo(leafMap);
  _folPrev = { k: +k, layer };
  try { leafMap.fitBounds(layer.getBounds(), { padding: [30, 30] }); } catch (e) { _swallow(e); }
  uiToast(`${c.name} — 지도에 주황 점선. 같은 줄을 한 번 더 누르면 넣습니다`, '', 5000);
}
function folApply(k) {
  const c = _folCands && _folCands[+k]; if (!c) return null;
  const add = folWps(c);
  S.wps.splice(_folLeg, 0, ...add);
  if (S.awp >= _folLeg) S.awp += add.length;
  try { if (_folPrev && _folPrev.layer) leafMap.removeLayer(_folPrev.layer); } catch (e) { _swallow(e); }
  _folPrev = null;
  try { updateWpMarkers(); updateNav(); _fplPersist(); fpRender(); } catch (e) { _swallow(e); }
  try { uiSheetClose(); } catch (e) { _swallow(e); }
  uiToast(`${c.name} 을(를) 따라가는 경유지 ${add.length}개를 넣었습니다`);
  return add;
}
appOn('fp:screen', (mode, area) => {
  if (mode !== 'LIST' || !area || area.querySelector('[data-act="folOpen"]') || !S.wps || S.wps.length < 2) return;
  const tf = area.querySelector('[data-act="trackFileToPlan"]');
  const b = `<button class="ui-btn block sm" data-act="folOpen">${icon('route', 'cat-' + iconCat('route'))} 도로 · 강 따라가기</button>`;
  if (tf) tf.insertAdjacentHTML('beforebegin', b); else area.insertAdjacentHTML('beforeend', `<div class="ui-btns">${b}</div>`);
  try { _btnRowsTwo(area); } catch (e) { _swallow(e); }
});

// ══════════════════════════════════════════════════════════════════
//  31. 랜드마크 — 공중에서 보이는 것
// ══════════════════════════════════════════════════════════════════
// IC · JC(고속도로 나들목) · 댐 · 저수지 · 호수 · 이름 있는 큰 다리 · 시 · 읍. OSM 에서 0.5° 칸으로 받아
// 기기에 두고(60일), 줌 9(도시) · 10(나머지) 부터 이름표로 크게 보인다.
const LM_CELL = 0.5, LM_TTL = 60 * 86400e3, LM_Z = 10, LM_TOWN_Z = 9;
const LM_KIND = { ic: ['IC·JC', '#ffd54f'], dam: ['댐', '#90caf9'], water: ['저수지·호수', '#4fc3f7'], bridge: ['다리', '#ffab91'], town: ['도시', '#ffffff'] };
let lmOn = _rtGet('lmOn', true) !== false, _lmLayer = null, _lmBusy = false;
const _lmMem = new Map(), _lmFail = new Map();   // 못 받은 칸은 5분 뒤에 다시
function lmQuery(b) {
  const bb = b.map(v => v.toFixed(3)).join(',');
  return `[out:json][timeout:25];(node["highway"="motorway_junction"]["name"](${bb});nwr["waterway"="dam"]["name"](${bb});` +
    `nwr["natural"="water"]["water"~"^(reservoir|lake)$"]["name"](${bb});way["man_made"="bridge"]["name"](${bb});node["place"~"^(city|town)$"](${bb}););out tags center;`;
}
function lmParse(j) {
  return ((j && j.elements) || []).map(e => {
    const t = e.tags || {}, lat = e.lat != null ? e.lat : e.center && e.center.lat, lon = e.lon != null ? e.lon : e.center && e.center.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const k = t.highway === 'motorway_junction' ? 'ic' : t.waterway === 'dam' ? 'dam' : t.natural === 'water' ? 'water' : t.man_made === 'bridge' ? 'bridge' : /^(city|town)$/.test(t.place || '') ? 'town' : null;
    if (!k) return null;
    return [+lat.toFixed(5), +lon.toFixed(5), k, String(t['name:ko'] || t.name || '').slice(0, 24)];
  }).filter(x => x && x[3]);
}
function _lmKey(i, j) { return `lm:${i}:${j}`; }
function _lmGet(k) {
  if (_lmMem.has(k)) return _lmMem.get(k);
  const v = _rtGet(k, null);
  if (v && Date.now() - v.t < LM_TTL) { _lmMem.set(k, v.p); return v.p; }
  return null;
}
async function lmLoad(i, j) {
  const k = _lmKey(i, j);
  if (_lmGet(k)) return _lmGet(k);
  const q = lmQuery([i * LM_CELL, j * LM_CELL, (i + 1) * LM_CELL, (j + 1) * LM_CELL]);
  for (const src of HZ_SRC) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 25000);
    try {
      const r = await fetch(src, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const p = lmParse(await r.json());
      _lmMem.set(k, p); _rtSet(k, { t: Date.now(), p });
      return p;
    } catch (e) { /* 망이 없거나 서버가 바쁨 — 다음 서버로(오류 기록에는 남기지 않는다) */ } finally { clearTimeout(tm); }
  }
  _lmFail.set(k, Date.now());
  return null;
}
async function lmTick() {
  if (!lmOn || typeof leafMap === 'undefined' || _lmBusy || navigator.onLine === false) return;
  if (leafMap.getZoom() < LM_TOWN_Z) return;
  const b = leafMap.getBounds(), cells = [];
  for (let i = Math.floor(b.getSouth() / LM_CELL); i <= Math.floor(b.getNorth() / LM_CELL); i++)
    for (let j = Math.floor(b.getWest() / LM_CELL); j <= Math.floor(b.getEast() / LM_CELL); j++) { const k = _lmKey(i, j); if (!_lmGet(k) && !(Date.now() - (_lmFail.get(k) || 0) < 5 * 60e3)) cells.push([i, j]); }
  if (!cells.length || cells.length > 6) return;
  _lmBusy = true;
  try { for (const [i, j] of cells) await lmLoad(i, j); } finally { _lmBusy = false; }
  lmDraw();
}
function lmDraw() {
  if (typeof leafMap === 'undefined') return;
  if (_lmLayer) _lmLayer.clearLayers(); else _lmLayer = L.layerGroup().addTo(leafMap);
  if (!lmOn) return;
  const z = leafMap.getZoom();
  if (z < LM_TOWN_Z) return;
  const b = leafMap.getBounds().pad(0.1);
  const seen = new Set();
  for (let i = Math.floor(b.getSouth() / LM_CELL); i <= Math.floor(b.getNorth() / LM_CELL); i++)
    for (let j = Math.floor(b.getWest() / LM_CELL); j <= Math.floor(b.getEast() / LM_CELL); j++)
      (_lmGet(_lmKey(i, j)) || []).forEach(p => {
        if ((p[2] !== 'town' && z < LM_Z) || !b.contains([p[0], p[1]])) return;
        const key = p[2] + p[3]; if (seen.has(key) && p[2] !== 'ic') return; seen.add(key);
        L.marker([p[0], p[1]], { interactive: false, keyboard: false,
          icon: L.divIcon({ className: `lm-ic lm-k-${p[2]}`, iconSize: [0, 0], html: `<span>${p[2] === 'ic' ? '⇆ ' : p[2] === 'dam' ? '▬ ' : p[2] === 'water' ? '≈ ' : p[2] === 'bridge' ? '⌒ ' : ''}${_rtEsc(p[3])}</span>` }) }).addTo(_lmLayer);
      });
}
function lmToggle() { lmOn = !lmOn; _rtSet('lmOn', lmOn); lmDraw(); if (lmOn) lmTick(); _lyPanelSync(); }
try { leafMap.on('moveend zoomend', () => { lmDraw(); setTimeout(lmTick, 400); }); } catch (e) { _swallow(e); }
appOn('layers:rows', () =>
  `<label class="aspc-item"><input type="checkbox" ${lmOn ? 'checked' : ''} onchange="lmToggle()"><span style="color:#ffd54f;">■</span> 랜드마크 <span style="color:#8a97a5;font-size:11px;">IC · 댐 · 저수지 · 다리 · 도시(OSM)</span></label>` +
  `<label class="aspc-item"><input type="checkbox" ${routeHazOn ? 'checked' : ''} onchange="routeHazToggle()"><span style="color:#ff1744;">■</span> 경로 위험 <span style="color:#8a97a5;font-size:11px;">송전선 횡단 · 저고도 구간</span></label>`);

(function rtCss() {
  const st = document.createElement('style');
  st.textContent = `
.rh-pl { background:none; border:0; } .rh-pl svg.ic { width:18px; height:18px; color:#ffd600; filter:drop-shadow(0 0 2px #000) drop-shadow(0 0 2px #000); position:absolute; left:4px; top:4px; }
.rh-pl b { position:absolute; left:22px; top:4px; color:#ffd600; font:800 11px sans-serif; white-space:nowrap; text-shadow:0 0 3px #000,0 0 3px #000; }
.rh-box { border:1px solid #3a2a2a; border-radius:6px; padding:6px 8px; margin:6px 0; background:#120a0a; }
.rh-h { display:flex; align-items:center; justify-content:space-between; color:#ff8a80; font-weight:800; font-size:12px; margin-bottom:3px; }
.rh-r { display:flex; align-items:center; gap:5px; color:#9fb3c8; font-size:12px; padding:2px 0; } .rh-r.warn { color:#ffd54f; } .rh-r.bad { color:#ff8a80; }
.rh-r svg.ic { width:14px; height:14px; } .rh-s { color:#cdd6df; font-size:11px; padding-left:20px; } .rh-n { color:#6b7a88; font-size:10px; margin-top:3px; }
.lm-ic span { position:absolute; transform:translate(-50%,-50%); white-space:nowrap; font:800 12px/1.1 -apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;
  padding:1px 5px; border-radius:4px; background:rgba(0,0,0,.55); text-shadow:0 0 2px #000; pointer-events:none; }
.lm-k-ic span { color:#ffd54f; border:1px solid #ffd54f88; } .lm-k-dam span { color:#90caf9; } .lm-k-water span { color:#4fc3f7; font-style:italic; }
.lm-k-bridge span { color:#ffab91; } .lm-k-town span { color:#fff; font-size:14px; letter-spacing:1px; background:rgba(0,0,0,.35); }`;
  document.head.appendChild(st);
})();

appRegister({ routeHazToggle, planAltSet, folOpen, folFind, folPick, lmToggle });
