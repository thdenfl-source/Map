// ══════════════════════════════════════════════════════════════════
//  32-mission — 해상 임무 도구: PNR · ETP, 수색 패턴(IAMSAR)
// ══════════════════════════════════════════════════════════════════
// ① PNR(귀환불능점) · ETP(등시점)
//    PLAN 경로 · 계획 TAS · 계획 바람 · 연료(실린 양 · 시간당 소모 · 예비)로 셈한다.
//    · PNR — 경로를 따라 나가다가 출발지(PLAN 첫 지점)로 곧장 돌아와도 예비 연료가 남는 가장 먼 곳.
//            '나간 시간 + 돌아올 시간 = 쓸 수 있는 시간(실린 양 − 예비)' 인 자리다.
//    · ETP — 출발지로 곧장 돌아가는 시간과 경로를 따라 도착지까지 가는 시간이 같은 자리
//            (출발지와 도착지가 같은 순찰 경로에는 없다).
//    날고 있으면 지금 자리에서부터 남은 경로로 다시 셈한다(연료도 지금 실린 양).
//    지도에 PNR · ETP 표시, PLAN 요약 한 줄, 브리핑, 그리고 이미 PNR 을 지났으면 상태 칩.
// ② 수색 패턴 — IAMSAR 의 확대 사각(SS) · 섹터(VS) · 평행(PS) · 크리핑 라인(CS).
//    데이텀(지도를 길게 누른 자리 · 지금 자리) · 첫 방향(°M) · 간격 · 길이를 넣으면 지점을 만들어
//    지도에 미리 보이고, PLAN 을 바꾸거나 뒤에 붙인다.

// ──────────────────────────────────────────────────────────────────
//  ① PNR · ETP
// ──────────────────────────────────────────────────────────────────
const MS_STEP_NM = 0.25;                      // 경로를 이만큼씩 짚어 가며 찾는다(그다음 반 나누기로 다듬는다)
let msLayerOn = appStore.flag('msPnrOn', true);
let _msLayer = null, _msSig = '', _msLast = null;

// 곧장 가는 지상속도(바람 삼각형) — 바람이 너무 세 코스를 못 지키면 0
function _msGs(crsT, tas, wind) { const t = windTriangle(crsT, tas, wind); return t ? t.gs : 0; }
function _msLegMin(a, b, tas, wind) {
  const d = distance(a.lat, a.lon, b.lat, b.lon);
  if (d < 0.01) return 0;
  const gs = _msGs(bearing(a.lat, a.lon, b.lat, b.lon), tas, wind);
  return gs > 0 ? d / gs * 60 : Infinity;
}
// 경로(점 목록)를 따라 거리 s(NM)인 자리
function _msAt(path, cum, s) {
  for (let i = 1; i < path.length; i++) {
    if (s <= cum[i] || i === path.length - 1) {
      const a = path[i - 1], b = path[i], seg = cum[i] - cum[i - 1];
      const f = seg > 0 ? Math.max(0, Math.min(1, (s - cum[i - 1]) / seg)) : 0;
      const p = destPoint(a.lat, a.lon, bearing(a.lat, a.lon, b.lat, b.lon), seg * f);
      return { lat: p[0], lon: p[1], leg: i };
    }
  }
  return { lat: path[0].lat, lon: path[0].lon, leg: 1 };
}
// 경로를 따라 s 까지 가는 시간(분) — 구간마다 그 코스의 지상속도
function _msOutMin(path, cum, legMin, s) {
  let t = 0;
  for (let i = 1; i < path.length; i++) {
    if (s >= cum[i]) { t += legMin[i]; continue; }
    const seg = cum[i] - cum[i - 1];
    if (seg > 0 && s > cum[i - 1]) t += legMin[i] * (s - cum[i - 1]) / seg;
    break;
  }
  return t;
}
// 셈 — opts 로 시험에서 값을 바로 넣을 수 있다 { wps, from, tas, wind, fuel }
function pnrCalc(opts) {
  opts = opts || {};
  const wps = opts.wps || S.wps;
  const fuel = opts.fuel !== undefined ? opts.fuel : fpFuel();
  if (!fuel || !(wps && wps.length >= 2)) return null;
  const tas = opts.tas || fpPlanKt(), wind = opts.wind !== undefined ? opts.wind : fpPlanWind();
  const home = wps[0], dest = wps[wps.length - 1];
  // 날고 있으면 지금 자리 → 활성 지점부터 남은 경로
  let path = wps.map(w => ({ lat: +w.lat, lon: +w.lon })), live = false;
  const from = opts.from !== undefined ? opts.from
    : (_opFlying() && S.awp >= 1 && Number.isFinite(S.lat) ? { lat: S.lat, lon: S.lon, awp: S.awp } : null);
  if (from) { path = [{ lat: from.lat, lon: from.lon }].concat(wps.slice(from.awp || 1).map(w => ({ lat: +w.lat, lon: +w.lon }))); live = true; }
  const cum = [0], legMin = [0];
  for (let i = 1; i < path.length; i++) {
    cum.push(cum[i - 1] + distance(path[i - 1].lat, path[i - 1].lon, path[i].lat, path[i].lon));
    legMin.push(_msLegMin(path[i - 1], path[i], tas, wind));
  }
  const totalNm = cum[cum.length - 1], totalMin = legMin.reduce((s, v) => s + v, 0);
  const reserve = fuel.burn * fuel.reserveMin / 60;
  const E = (fuel.fob - reserve) / fuel.burn * 60;          // 쓸 수 있는 시간(분)
  const back = p => _msLegMin(p, home, tas, wind);
  const sum = s => { const p = _msAt(path, cum, s); return _msOutMin(path, cum, legMin, s) + back(p); };
  const refine = (f, lo, hi) => { for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (f(m)) hi = m; else lo = m; } return hi; };
  const out = { E, tas, wind, live, totalNm, totalMin, reserve, unit: fuel.unit, pnr: null, beyond: false, allOk: false, etp: null };
  if (!(E > 0)) { out.beyond = true; return out; }
  // PNR — 처음으로 '나간 시간 + 돌아올 시간' 이 E 를 넘는 자리
  if (sum(0) > E) out.beyond = true;
  else {
    let prev = 0, hit = null;
    for (let s = MS_STEP_NM; ; s += MS_STEP_NM) {
      const ss = Math.min(s, totalNm);
      if (sum(ss) > E) { hit = refine(x => sum(x) > E, prev, ss); break; }
      if (ss >= totalNm) break;
      prev = ss;
    }
    if (hit == null) out.allOk = true;
    else {
      const p = _msAt(path, cum, hit), om = _msOutMin(path, cum, legMin, hit);
      out.pnr = { lat: p.lat, lon: p.lon, nm: hit, min: om, backMin: back(p) };
    }
  }
  // ETP — 출발지로 곧장 돌아가는 시간 = 경로를 따라 도착지까지 남은 시간
  if (distance(home.lat, home.lon, dest.lat, dest.lon) >= 2 && Number.isFinite(totalMin)) {
    const g = s => back(_msAt(path, cum, s)) - (totalMin - _msOutMin(path, cum, legMin, s));
    if (g(0) < 0) {
      let prev = 0, hit = null;
      for (let s = MS_STEP_NM; ; s += MS_STEP_NM) {
        const ss = Math.min(s, totalNm);
        if (g(ss) >= 0) { hit = refine(x => g(x) >= 0, prev, ss); break; }
        if (ss >= totalNm) break;
        prev = ss;
      }
      if (hit != null) {
        const p = _msAt(path, cum, hit), om = _msOutMin(path, cum, legMin, hit);
        out.etp = { lat: p.lat, lon: p.lon, nm: hit, min: om, toMin: back(p) };
      }
    }
  }
  return out;
}
const _msHm = m => !Number.isFinite(m) ? '—' : `${Math.floor(m / 60)}:${String(Math.round(m % 60) % 60).padStart(2, '0')}`;
// 한 줄 글 — PLAN 요약 · 브리핑 · 상태 칩이 함께 쓴다
function pnrText(r) {
  if (!r) return '';
  const from = r.live ? '지금 자리에서' : '출발 후';
  const pnr = r.beyond ? '⚠ 이미 PNR 을 지났습니다 — 출발지로 돌아갈 연료(예비 포함)가 모자랍니다'
    : r.allOk ? 'PNR 없음 — 경로 어디서든 출발지로 돌아갈 수 있습니다'
    : `PNR ${from} ${_msHm(r.pnr.min)} · ${uDist(r.pnr.nm)}(돌아오기 ${_msHm(r.pnr.backMin)})`;
  const etp = r.etp ? ` · ETP ${from} ${uDist(r.etp.nm)} · ${_msHm(r.etp.min)}(양쪽 ${_msHm(r.etp.toMin)})` : '';
  return pnr + etp;
}
// ── 지도 표시 ──
function _msIcon(t, col) {
  return L.divIcon({ className: '', iconSize: [34, 16], iconAnchor: [17, 8],
    html: `<div class="ms-tag" style="border-color:${col};color:${col};">${t}</div>` });
}
function msDraw(force) {
  let r = null;
  try { r = pnrCalc(); } catch (e) { _swallow(e); }
  _msLast = r;                                   // 상태 칩이 쓴다(층을 꺼도 경고는 한다)
  if (!msLayerOn) r = null;
  const sig = r ? [r.pnr && r.pnr.lat.toFixed(3), r.pnr && r.pnr.lon.toFixed(3), r.etp && r.etp.lat.toFixed(3), r.etp && r.etp.lon.toFixed(3), r.beyond].join() : '';
  if (!force && sig === _msSig) return r;
  _msSig = sig;
  if (_msLayer) { try { leafMap.removeLayer(_msLayer); } catch (e) { _swallow(e); } _msLayer = null; }
  if (!r || (!r.pnr && !r.etp)) return r;
  _msLayer = L.layerGroup();
  const add = (p, t, col, tip) => {
    const m = L.marker([p.lat, p.lon], { icon: _msIcon(t, col), keyboard: false, zIndexOffset: 500 });
    m.bindTooltip(tip, { direction: 'top' });
    m._ms = t;
    _msLayer.addLayer(m);
  };
  if (r.pnr) add(r.pnr, 'PNR', '#ff5252', `PNR — ${r.live ? '지금부터' : '출발 후'} ${_msHm(r.pnr.min)} · 돌아오기 ${_msHm(r.pnr.backMin)}`);
  if (r.etp) add(r.etp, 'ETP', '#ffb74d', `ETP — 출발지 · 도착지 모두 ${_msHm(r.etp.toMin)}`);
  _msLayer.addTo(leafMap);
  return r;
}
function msToggle(on) {
  msLayerOn = typeof on === 'boolean' ? on : !msLayerOn;
  appStore.setFlag('msPnrOn', msLayerOn);
  msDraw(true);
  _lyPanelSync();
}
// 자세히 — 셈한 바탕과 함께
function pnrInfo() {
  const r = pnrCalc();
  if (!r) { uiAlert('PNR · ETP 는 PLAN 에 지점이 둘 이상 있고 연료(⛽)를 넣어야 셈합니다.'); return; }
  const w = r.wind ? `${fmtA(toMag(r.wind.dir))}°/${Math.round(r.wind.kt)}kt` : '없음';
  const li = t => `<div class="br-li">${t}</div>`;
  uiSheetOpen('pnr', '⛽ PNR · ETP', li(escHtml(pnrText(r))) +
    li(`쓸 수 있는 시간 ${_msHm(r.E)}(실린 양 − 예비 ${Math.round(r.reserve)} ${escHtml(r.unit)})`) +
    li(`계획 TAS ${Math.round(r.tas)}kt · 계획 바람 ${w} · 경로 ${uDist(r.totalNm)} · ${_msHm(r.totalMin)}`) +
    li('돌아오기는 출발지(PLAN 첫 지점)로 곧장 · 바람은 계획 바람 하나로 셈합니다.') +
    `<div class="br-li dim">참고용 — 실제 연료 계획은 기체 교범과 운항 규정을 따르십시오.</div>`);
}
appOn('route:changed', () => { try { msDraw(); } catch (e) { _swallow(e); } });
appEvery('pnr', 5000, () => msDraw(), { visual: true, flying: true });
appOn('plan:list', area => {
  const r = pnrCalc();
  if (!r || !area) return;
  const d = document.createElement('div');
  d.className = 'ms-sum' + (r.beyond ? ' bad' : '');
  d.setAttribute('data-act', 'pnrInfo');
  d.textContent = '⛽ ' + pnrText(r);
  const at = area.querySelector('.fp-sum2');
  if (at) at.after(d); else area.appendChild(d);
});
appOn('status:chips', () => {
  if (!_opFlying()) return '';
  const r = _msLast;
  return r && r.live && r.beyond ? _stChip('rec', '⛽ PNR 지남', '출발지로 돌아갈 연료(예비 포함)가 모자랍니다 — 누르면 자세히', 'pnrInfo') : '';
});
appOn('layers:rows', () => `<label class="aspc-item"><input type="checkbox" ${msLayerOn ? 'checked' : ''} data-onchange="msToggle()">` +
  `<span style="color:#ff5252;">◆</span> PNR · ETP <span class="aspc-sub">PLAN · 연료 · 계획 바람으로</span></label>`);

// ──────────────────────────────────────────────────────────────────
//  ② 수색 패턴(IAMSAR)
// ──────────────────────────────────────────────────────────────────
const SAR_KINDS = {
  SS: { name: '확대 사각(SS)', note: '데이텀에서 시작해 90° 씩 오른쪽으로 돌며 S · S · 2S · 2S … 로 넓힌다' },
  VS: { name: '섹터(VS)', note: '데이텀을 지나는 세 갈래 — 120° 오른쪽 선회, 반경 R' },
  PS: { name: '평행(PS)', note: '데이텀을 가운데 둔 네모를 첫 방향과 나란히 오간다' },
  CS: { name: '크리핑 라인(CS)', note: '첫 방향으로 나아가며 그와 직각으로 오간다' },
};
let _sar = { kind: 'SS', lat: null, lon: null, crs: 0, s: 1, n: 12, r: 3, len: 10 };
let _sarPrev = null;
// 지점 만들기 — 방향은 진북 기준(°T). 지점 [{ ident, lat, lon }]
function sarPattern(kind, datum, o) {
  const D = [+datum.lat, +datum.lon], t = normA(+o.crsT || 0);
  const go = (p, brg, nm) => destPoint(p[0], p[1], normA(brg), nm);
  const pts = [];
  const put = (p, id) => pts.push({ ident: id, lat: +p[0].toFixed(6), lon: +p[1].toFixed(6) });
  if (kind === 'SS') {
    const s = +o.s, n = Math.max(2, Math.min(40, Math.round(+o.n || 12)));
    let p = D; put(p, 'DATUM');
    for (let k = 1; k <= n; k++) { p = go(p, t + 90 * (k - 1), Math.ceil(k / 2) * s); put(p, `SS${k}`); }
  } else if (kind === 'VS') {
    const r = +o.r;
    // 데이텀 → θ → θ+60 → 데이텀 → θ+240 → θ+300 → 데이텀 → θ+120 → θ+180 → 데이텀(반경 r 의 정삼각형 셋)
    put(D, 'DATUM');
    [[0, 60], [240, 300], [120, 180]].forEach(([a, b], k) => {
      put(go(D, t + a, r), `VS${2 * k + 1}`); put(go(D, t + b, r), `VS${2 * k + 2}`); put(D, k < 2 ? `DATUM${k + 2}` : 'DATUM-E');
    });
  } else {
    // PS — 길이 len 의 줄이 첫 방향과 나란히, CS — 첫 방향과 직각(첫 방향으로 나아간다). 데이텀이 가운데.
    const s = +o.s, len = +o.len, n = Math.max(2, Math.min(40, Math.round(+o.n || 6)));
    const along = kind === 'PS' ? t : t + 90, step = kind === 'PS' ? t + 90 : t;
    let c = go(go(D, along + 180, len / 2), step + 180, (n - 1) * s / 2);   // 첫 줄의 시작(CSP)
    for (let i = 0; i < n; i++) {
      const a = c, b = go(c, i % 2 ? along + 180 : along, len);
      put(a, `${kind}${2 * i + 1}`); put(b, `${kind}${2 * i + 2}`);
      c = go(b, step, s);
    }
  }
  return pts;
}
// 패턴의 길이 · 시간(계획 TAS · 바람)
function sarStats(pts) {
  const tas = fpPlanKt(), wind = fpPlanWind();
  let nm = 0, min = 0;
  for (let i = 1; i < pts.length; i++) { nm += distance(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon); min += _msLegMin(pts[i - 1], pts[i], tas, wind); }
  return { nm, min, tas };
}
function _sarOpts() { return { crsT: toTrue(_sar.crs), s: _sar.s, n: _sar.n, r: _sar.r, len: _sar.len }; }
function _sarPoints() { return Number.isFinite(_sar.lat) ? sarPattern(_sar.kind, _sar, _sarOpts()) : []; }
function _sarPreviewDraw() {
  if (_sarPrev) { try { leafMap.removeLayer(_sarPrev); } catch (e) { _swallow(e); } _sarPrev = null; }
  const pts = _sarPoints(); if (pts.length < 2) return;
  _sarPrev = L.layerGroup([
    L.polyline(pts.map(p => [p.lat, p.lon]), { color: '#ffea00', weight: 3, opacity: 0.9, dashArray: '8 6', interactive: false }),
    L.circleMarker([pts[0].lat, pts[0].lon], { radius: 6, color: '#000', weight: 2, fillColor: '#ffea00', fillOpacity: 1, interactive: false }),
  ]).addTo(leafMap);
}
function _sarClearPreview() { if (_sarPrev) { try { leafMap.removeLayer(_sarPrev); } catch (e) { _swallow(e); } _sarPrev = null; } }
function _sarFormHtml() {
  const k = _sar.kind, pts = _sarPoints(), st = sarStats(pts);
  const num = (id, label, v, step, unit) => `<label class="ms-row"><span>${label}</span><input class="ms-in" type="number" inputmode="decimal" step="${step}" id="sar-${id}" value="${v}" data-onchange="sarSet('${id}',this.value)"><small>${unit}</small></label>`;
  const tabs = Object.keys(SAR_KINDS).map(x => `<button class="ui-btn sm${x === k ? ' primary' : ''}" data-onclick="sarSet('kind','${x}')">${SAR_KINDS[x].name}</button>`).join('');
  return `<div class="ms-form">` +
    `<div class="ui-btns" style="flex-wrap:wrap;">${tabs}</div>` +
    `<div class="br-li dim">${SAR_KINDS[k].note}</div>` +
    `<div class="br-li">데이텀 ${coordFmt(_sar.lat, _sar.lon)} <u data-onclick="sarDatumHere()">지금 자리로</u> · <u data-act="sarDatumAsk">좌표 넣기</u>` +
      (typeof _drDatum === 'function' && _drDatum() ? ` · <u data-onclick="drToSar()">표류 데이텀</u>` : '') +
      ` · <u data-onclick="drOpen(${_sar.lat},${_sar.lon})">여기서 표류 예측</u></div>` +
    num('crs', '첫 방향', fmtA(_sar.crs), 1, '°M') +
    (k === 'VS' ? num('r', '반경 R', _sar.r, 0.1, 'NM')
      : num('s', '간격 S', _sar.s, 0.1, 'NM') + num('n', k === 'SS' ? '다리 수' : '줄 수', _sar.n, 1, '개') +
        (k === 'SS' ? '' : num('len', '줄 길이', _sar.len, 0.5, 'NM'))) +
    `<div class="br-li">지점 ${pts.length}개 · ${uDist(st.nm)} · 계획 TAS ${Math.round(st.tas)}kt 로 약 ${_msHm(st.min)}</div>` +
    `<div class="ui-btns"><button class="ui-btn block primary" data-onclick="sarApply('replace')">PLAN 을 이 패턴으로</button>` +
    `<button class="ui-btn block" data-onclick="sarApply('append')">PLAN 뒤에 붙이기</button></div>` +
    `<div class="br-li dim">참고용 — 간격(S)은 탐색 대상 · 시정 · 고도에 맞춰 정하고, 실제 수색은 조정관(SMC) 지시를 따르십시오.</div></div>`;
}
function _sarRender() {
  const sh = document.querySelector('#ui-sheet[data-id="sar"] .sh-body');
  if (sh) sh.innerHTML = _sarFormHtml();
  _sarPreviewDraw();
}
// 열기 — 데이텀을 넘기지 않으면 지금 자리(없으면 지도 가운데)
function sarOpen(lat, lon) {
  try { leafMap.closePopup(); } catch (e) { _swallow(e); }
  if (lat != null && lon != null && Number.isFinite(+lat) && Number.isFinite(+lon)) { _sar.lat = +lat; _sar.lon = +lon; }
  else if (!Number.isFinite(_sar.lat)) sarDatumHere(true);
  uiSheetOpen('sar', '🔍 수색 패턴', _sarFormHtml(), { onClose: _sarClearPreview });
  _sarPreviewDraw();
}
// 데이텀을 좌표로 — 무전으로 받은 자리(고른 좌표 체계로 채워 두고, 어느 꼴이든 읽는다)
async function sarDatumAsk() {
  const c = await coordAsk('수색 데이텀 좌표', _sar.lat, _sar.lon);
  if (!c) return;
  _sar.lat = c.lat; _sar.lon = c.lon;
  if (uiSheetIsOpen('sar')) _sarRender(); else sarOpen(c.lat, c.lon);
}
function sarDatumHere(quiet) {
  let p = Number.isFinite(S.lat) ? { lat: S.lat, lon: S.lon } : null;
  if (!p) { const c = leafMap.getCenter(); p = { lat: c.lat, lon: c.lng }; }
  _sar.lat = p.lat; _sar.lon = p.lon;
  if (!quiet) _sarRender();
}
function sarSet(k, v) {
  if (k === 'kind') { if (SAR_KINDS[v]) _sar.kind = v; }
  else {
    const n = parseFloat(v);
    if (Number.isFinite(n)) {
      if (k === 'crs') _sar.crs = normA(n);
      else if (k === 'n') _sar.n = Math.max(2, Math.min(40, Math.round(n)));
      else if (n > 0 && n <= 100) _sar[k] = n;
    }
  }
  _sarRender();
}
async function sarApply(mode) {
  const pts = _sarPoints(); if (pts.length < 2) return;
  if (mode === 'replace' && S.wps.length && !(await uiConfirm(`지금 PLAN(${S.wps.length}개 지점)을 수색 패턴 ${pts.length}개 지점으로 바꿀까요?`))) return;
  if (mode === 'replace') clearFP();
  // 같은 이름이 이미 있으면 뒤에 번호를 붙인다(DATUM 이 둘이 되지 않게)
  const have = new Set(S.wps.map(w => w.ident));
  pts.forEach(p => { let id = p.ident, k = 2; while (have.has(id)) id = `${p.ident}.${k++}`; have.add(id); pushWP({ ident: id, lat: p.lat, lon: p.lon }); });
  uiSheetClose();
  uiToast(`🔍 ${SAR_KINDS[_sar.kind].name} ${pts.length}개 지점을 PLAN 에 ${mode === 'replace' ? '넣었습니다' : '붙였습니다'}`, 'ok');
}


// 브리핑 — 출발 전(PLAN 처음부터)으로 셈해 한 칸
appOn('brief:data', B => { try { B.pnr = pnrCalc({ from: null }); } catch (e) { _swallow(e); } });
appOn('brief:secs', (B, sec, li) => B.pnr ? sec('pnr', 'PNR · ETP', li(escHtml(pnrText(B.pnr)), B.pnr.beyond ? 'bad' : '') +
  li('출발지(PLAN 첫 지점)로 곧장 돌아오는 것으로 · 계획 TAS 와 계획 바람으로 셈했습니다', 'dim')) : '');
appOn('brief:text', B => B.pnr ? '\n' + pnrText(B.pnr) : '');

try { msDraw(true); } catch (e) { _swallow(e); }
appRegister({ msToggle, pnrInfo, sarOpen, sarSet, sarApply, sarDatumHere, sarDatumAsk });
