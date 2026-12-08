// ══════════════════════════════════════════════════════════════════
//  32-maritime — 해상 경계선(영해 · 접속수역 · 직선기선) · 경계 넘나듦 알림
// ══════════════════════════════════════════════════════════════════
// 자료: js/data/maritime.js(MARITIME — scripts/maritime_build.py 가 만든다)
//   영해 및 접속수역법 시행령 [표 1] 직선기선 기점 · [표 2] 대한해협 3해리 + Marine Regions(CC BY 4.0)
// 지도(층을 켰을 때) — 영해 12해리(빨강) · 접속수역 24해리(파랑 점선) · 직선기선(회색) · 기점(줌 7+) ·
//   1974 한일 대륙붕 북부 경계(보라) · 남부 공동개발구역(주황). 선은 누르지 않는다(길게 누르면 그 자리 구역).
// 길게 누르기 — 그 자리가 영해 · 접속수역 · 바깥 바다 · 기선 안쪽(내수 · 육지)인지, 12 · 24해리 선까지 거리.
// 날 때 — 영해 ↔ 접속수역 ↔ 바깥 바다를 넘으면 알림(토스트 · 진동)과 기록(최근 200, 창에서 복사).
//   해안(기선 안쪽 · 육지)을 드나드는 것은 알리지 않는다. 두 번 잇달아(약 6초) 같은 구역이어야 넘은 것으로 친다.
// 브리핑 — 경로가 구역을 드나드는 곳.
// 어업협정 수역(한일 중간수역 · 한중 잠정조치수역 등)과 북한 쪽 경계(NLL)는 그리지 않는다.
// 경기만 · 서해 5도 둘레는 Marine Regions 가 내수로 두고 12해리 선을 긋지 않았다 — 그대로 따른다(해도 확인).
// ※ 항해 · 단속 판단은 국립해양조사원 해도가 우선이다(참고용).
const MT_TICK_MS = 3000, MT_LOG_MAX = 200, MT_PT_MIN_Z = 7;
let mtOn = appStore.flag('mtLayerOn', false);
let mtAlertOn = appStore.flag('mtAlertOn', true);
let _mtG = null, _mtLayer = null, _mtPts = null;

// 구글 폴리라인 부호(1e-5°) → [[위도, 경도], …]
function _mtDec(s) {
  const out = [];
  let i = 0, la = 0, lo = 0;
  while (i < s.length) {
    for (let k = 0; k < 2; k++) {
      let r = 0, sh = 0, b;
      do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
      const d = r & 1 ? ~(r >> 1) : r >> 1;
      if (k) lo += d; else la += d;
    }
    out.push([la / 1e5, lo / 1e5]);
  }
  return out;
}
// 풀어 둔 꼴 — 처음 쓸 때 한 번
function mtGeo() {
  if (_mtG) return _mtG;
  if (typeof MARITIME === 'undefined') return null;
  const M = MARITIME;
  const ring = s => {
    const p = _mtDec(s), bb = [90, -90, 180, -180];
    p.forEach(q => { bb[0] = Math.min(bb[0], q[0]); bb[1] = Math.max(bb[1], q[0]); bb[2] = Math.min(bb[2], q[1]); bb[3] = Math.max(bb[3], q[1]); });
    return { p, bb };
  };
  _mtG = {
    ts: { lines: M.ts.lines.map(_mtDec), rings: M.ts.rings.map(ring) },
    cz: { lines: M.cz.lines.map(_mtDec), rings: M.cz.rings.map(ring) },
    iw: (M.iw || []).map(ring),
    kj74: (M.kj74 || []).map(_mtDec), jdz: (M.jdz || []).map(_mtDec),
    tsEdge: null,
    base: M.baseRuns.map(([a, b]) => M.base.filter(x => x[0] >= a && x[0] <= b).map(x => [x[3], x[4]])),
  };
  _mtG.tsEdge = _mtG.ts.rings.concat(_mtG.iw).map(r => r.p);
  return _mtG;
}
function _mtIn(lat, lon, r) {
  if (lat < r.bb[0] || lat > r.bb[1] || lon < r.bb[2] || lon > r.bb[3]) return false;
  const p = r.p;
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i][0] > lat) !== (p[j][0] > lat) && lon < (p[j][1] - p[i][1]) * (lat - p[i][0]) / (p[j][0] - p[i][0]) + p[i][1]) c = !c;
  }
  return c;
}
// 선들까지 가장 가까운 거리(NM)와 그 점 — 자리 둘레를 평면으로 펴서 잰다(수십 해리 안에서 충분)
function _mtNear(lat, lon, lines) {
  const kx = Math.cos(lat * D2R) * 60, ky = 60;
  let best = Infinity, bp = null;
  for (const L of lines) {
    for (let i = 1; i < L.length; i++) {
      const ax = (L[i - 1][1] - lon) * kx, ay = (L[i - 1][0] - lat) * ky, bx = (L[i][1] - lon) * kx, by = (L[i][0] - lat) * ky;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const x = ax + t * dx, y = ay + t * dy, d = x * x + y * y;
      if (d < best) { best = d; bp = [lat + y / ky, lon + x / kx]; }
    }
  }
  return { d: Math.sqrt(best), lat: bp ? bp[0] : null, lon: bp ? bp[1] : null };
}
// 그 자리의 구역 — 'ts' 영해 · 'cz' 접속수역 · 'out' 바깥 바다 · 'in' 기선 안쪽(내수) · 육지 · null 자료 없음
//   내수(기선 안쪽 바다 — 경기만은 Marine Regions 가 내수로 둔다)면 'in'.
//   어디에도 들지 않으면 가장 가까운 테두리로 가른다 — 24해리 선이 영해 띠 · 내수(해안 · 기선 · 12해리 선)보다 가까우면
//   바깥 바다, 아니면 기선 안쪽. 바다 쪽 점은 영해 띠가 24해리 선보다 12해리 더 멀고, 뭍 쪽 점은 해안이 늘 더 가깝다.
//   (섬은 영해 띠 안에 든다 — 섬 위를 날면 영해로 센다)
function mtZone(lat, lon) {
  const G = mtGeo();
  if (!G || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (G.ts.rings.some(r => _mtIn(lat, lon, r))) return 'ts';
  if (G.cz.rings.some(r => _mtIn(lat, lon, r))) return 'cz';
  if (G.iw.some(r => _mtIn(lat, lon, r))) return 'in';
  if (lat < 31 || lat > 40 || lon < 122 || lon > 134) return 'out';
  return _mtNear(lat, lon, G.cz.lines).d < _mtNear(lat, lon, G.tsEdge).d ? 'out' : 'in';
}
const MT_NAME = { ts: '영해', cz: '접속수역', out: '접속수역 밖', in: '기선 안쪽(내수 · 육지)' };
const MT_COLOR = { ts: '#e53935', cz: '#1e88e5', out: '#7d8a97', in: '#7d8a97' };
// 그 자리 구역과 두 한계선까지 거리 — { zone, d12, d24 }
function mtInfo(lat, lon) {
  const G = mtGeo();
  if (!G) return null;
  return { zone: mtZone(lat, lon), d12: _mtNear(lat, lon, G.ts.lines).d, d24: _mtNear(lat, lon, G.cz.lines).d };
}
const _mtNm = d => !Number.isFinite(d) ? '—' : d < 10 ? d.toFixed(1) : String(Math.round(d));
function mtInfoText(I) {
  if (!I || !I.zone) return '';
  const far = 60;
  const a = I.d12 < far ? `12해리 선까지 ${_mtNm(I.d12)} NM` : '', b = I.d24 < far ? `24해리 선까지 ${_mtNm(I.d24)} NM` : '';
  return [a, b].filter(Boolean).join(' · ');
}

// ── 지도 ─────────────────────────────────────────────────────────
function mtDraw() {
  if (_mtLayer) { try { leafMap.removeLayer(_mtLayer); } catch (e) { _swallow(e); } _mtLayer = null; }
  if (_mtPts) { try { leafMap.removeLayer(_mtPts); } catch (e) { _swallow(e); } _mtPts = null; }
  const G = mtOn && mtGeo();
  if (!G) return;
  if (!leafMap.getPane('mtPane')) { const p = leafMap.createPane('mtPane'); p.style.zIndex = 390; p.style.pointerEvents = 'none'; }
  const o = (color, weight, dash) => ({ pane: 'mtPane', color, weight, opacity: 0.9, dashArray: dash, interactive: false });
  _mtLayer = L.layerGroup();
  G.base.forEach(r => L.polyline(r, o('#9e9e9e', 1.5, '2 4')).addTo(_mtLayer));
  G.ts.lines.forEach(l => L.polyline(l, o(MT_COLOR.ts, 2)).addTo(_mtLayer));
  G.cz.lines.forEach(l => L.polyline(l, o(MT_COLOR.cz, 1.5, '7 5')).addTo(_mtLayer));
  G.kj74.forEach(l => L.polyline(l, o('#ab47bc', 1.5, '9 4 2 4')).addTo(_mtLayer));
  G.jdz.forEach(l => L.polyline(l, o('#fb8c00', 1.5, '4 4')).addTo(_mtLayer));
  _mtLayer.addTo(leafMap);
  mtDrawPts();
}
// 직선기선 기점 — 줌 7 이상에서만(누르면 이름 · 좌표)
function mtDrawPts() {
  if (_mtPts) { try { leafMap.removeLayer(_mtPts); } catch (e) { _swallow(e); } _mtPts = null; }
  if (!mtOn || typeof MARITIME === 'undefined' || leafMap.getZoom() < MT_PT_MIN_Z) return;
  _mtPts = L.layerGroup();
  MARITIME.base.forEach(([n, ko, en, la, lo]) => {
    L.circleMarker([la, lo], { radius: 4, color: '#616161', weight: 1.5, fillColor: '#eeeeee', fillOpacity: 0.95 })
      .bindPopup(`<b>직선기선 기점 ${n} · ${escHtml(ko)}</b><br><span style="color:#777">${escHtml(en)}</span><br>` +
        `${decToDMS(la, true)} ${decToDMS(lo, false)}<br><small style="color:#888">영해 및 접속수역법 시행령 [표 1]</small>`)
      .addTo(_mtPts);
  });
  _mtPts.addTo(leafMap);
}
function mtToggle() {
  mtOn = !mtOn;
  appStore.setFlag('mtLayerOn', mtOn);
  mtDraw();
  try { _lyPanelSync(); } catch (e) { _swallow(e); }
  _mtSheetRefresh();
}
leafMap.on('zoomend', () => { try { if (mtOn) mtDrawPts(); } catch (e) { _swallow(e); } });

// ── 넘나듦 알림 · 기록 ─────────────────────────────────────────────
let _mtCur = null, _mtCand = null, _mtCandN = 0;
function mtLog() { return appStore.get('mtCrossLog', []) || []; }
function mtTick() {
  if (!mtAlertOn || !_opFlying() || !Number.isFinite(S.lat) || !Number.isFinite(S.lon) || !mtGeo()) { _mtCur = null; _mtCand = null; return; }
  const z = mtZone(S.lat, S.lon);
  if (_mtCur == null) { _mtCur = z; return; }                  // 처음 잡은 자리는 알리지 않는다
  if (z === _mtCur) { _mtCand = null; return; }
  if (z !== _mtCand) { _mtCand = z; _mtCandN = 1; return; }
  if (++_mtCandN < 2) return;
  const from = _mtCur;
  _mtCur = z; _mtCand = null;
  if (from === 'in' || z === 'in') return;                     // 해안을 드나드는 것은 알리지 않는다
  mtCrossed(from, z, S.lat, S.lon);
}
// 넘은 선 — 영해 ↔ 접속수역 은 12해리 선, 접속수역 ↔ 바깥 은 24해리 선
function _mtLine(a, b) { const s = [a, b].sort().join(); return s === 'cz,ts' ? '12해리 선' : s === 'cz,out' ? '24해리 선' : '영해 한계선'; }
function mtCrossed(from, to, lat, lon) {
  const rank = { ts: 0, cz: 1, out: 2 };
  const outward = rank[to] > rank[from];
  const msg = `⚓ ${MT_NAME[from]} → ${MT_NAME[to]} — ${_mtLine(from, to)} ${outward ? '밖으로' : '안으로'}`;
  const e = { t: Date.now(), from, to, lat: +lat.toFixed(5), lon: +lon.toFixed(5) };
  try { if (Number.isFinite(S.alt)) e.alt = Math.round(S.alt); } catch (er) { _swallow(er); }
  const L0 = mtLog();
  L0.unshift(e);
  appStore.set('mtCrossLog', L0.slice(0, MT_LOG_MAX));
  uiToast(msg, outward ? 'warn' : '', 6000);
  try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (er) { _swallow(er); }
  _mtSheetRefresh();
}
function _mtLogLine(e, utc) {
  const d = new Date(e.t);
  const md = `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  return `${md} ${_hhmm(d)}(${_hhmm(d, true)}Z) ${MT_NAME[e.from]} → ${MT_NAME[e.to]} · ${coordFmtDdm(e.lat, e.lon)}` +
    (utc ? ` · MGRS ${coordFmtMgrs(e.lat, e.lon, 4)}` : '');
}
function mtLogCopy() {
  const L0 = mtLog();
  if (!L0.length) { uiToast('넘나든 기록이 없습니다'); return; }
  shareText('해상 경계 넘나듦 기록\n' + L0.map(e => _mtLogLine(e, true)).join('\n'), '해상 경계 기록');
}
async function mtLogClear() {
  if (!(await uiConfirm('해상 경계 넘나듦 기록을 모두 지울까요?'))) return;
  appStore.set('mtCrossLog', []);
  _mtSheetRefresh();
}
function mtAlertToggle() {
  mtAlertOn = !mtAlertOn;
  appStore.setFlag('mtAlertOn', mtAlertOn);
  _mtCur = null;
  _mtSheetRefresh();
}

// ── 창 ───────────────────────────────────────────────────────────
function _mtSheetHtml() {
  const li = (t, cls) => `<div class="br-li${cls ? ' ' + cls : ''}">${t}</div>`;
  if (!mtGeo()) return li('해상 경계 자료가 없습니다', 'warn');
  let h = '';
  if (Number.isFinite(S.lat) && Number.isFinite(S.lon)) {
    const I = mtInfo(S.lat, S.lon);
    h += li(`지금 자리 <b style="color:${MT_COLOR[I.zone] || '#ccc'}">${MT_NAME[I.zone] || '—'}</b>${mtInfoText(I) ? ' · ' + mtInfoText(I) : ''}`);
  }
  h += `<div class="sea-hd">선</div>` +
    li(`<span style="color:${MT_COLOR.ts}">━</span> 영해 12해리(대한해협은 3해리) · <span style="color:${MT_COLOR.cz}">┅</span> 접속수역 24해리 · <span style="color:#9e9e9e">┈</span> 직선기선(기점 23곳, 줌 ${MT_PT_MIN_Z}+)`) +
    li(`<span style="color:#ab47bc">━</span> 한일 대륙붕 북부 경계(1974) · <span style="color:#fb8c00">┅</span> 한일 남부 공동개발구역`, 'dim') +
    li('독도 12 · 24해리는 섬 둘레로 셈한 근사입니다. 경기만 · 서해 5도 둘레는 Marine Regions 가 내수로 두어 12해리 선이 없습니다. 어업협정 수역(중간수역 · 잠정조치수역)과 북한 쪽 경계(NLL)는 넣지 않았습니다', 'dim');
  h += `<div class="ui-btns mt6"><button class="ui-btn block sm${mtOn ? ' primary' : ''}" data-onclick="mtToggle()">⚓ 지도에 경계선 ${mtOn ? '끄기' : '켜기'}</button>` +
    `<button class="ui-btn block sm${mtAlertOn ? ' primary' : ''}" data-onclick="mtAlertToggle()">🔔 넘나듦 알림 ${mtAlertOn ? '켜짐' : '꺼짐'}</button></div>`;
  const L0 = mtLog();
  h += `<div class="sea-hd">넘나든 기록 ${L0.length}건 <small>날 때 · 12 · 24해리 선</small></div>`;
  h += L0.length ? L0.slice(0, 20).map(e => li(_mtLogLine(e), e.to === 'out' || (e.from === 'ts') ? 'warn' : '')).join('') + (L0.length > 20 ? li(`… 그 밖 ${L0.length - 20}건(복사하면 모두)`, 'dim') : '')
    : li('아직 없습니다 — 날면서 영해 · 접속수역 선을 넘으면 여기에 남습니다', 'dim');
  if (L0.length) h += `<div class="ui-btns mt6"><button class="ui-btn block sm" data-onclick="mtLogCopy()">📋 기록 복사</button><button class="ui-btn block sm" data-onclick="mtLogClear()">지우기</button></div>`;
  h += li(`출처: 영해 및 접속수역법 시행령(직선기선 · 대한해협) · Marine Regions Maritime Boundaries v12 (CC BY 4.0) — 참고용, 항해 · 단속 판단은 국립해양조사원 해도가 우선`, 'dim');
  return h;
}
function _mtSheetRefresh() {
  const b = document.querySelector('#ui-sheet[data-id="maritime"] .sh-body');
  if (b && uiSheetIsOpen('maritime')) b.innerHTML = _mtSheetHtml();
}
function mtOpen() { uiSheetOpen('maritime', '⚓ 해상 경계 — 영해 · 접속수역', _mtSheetHtml()); }

// ── 경로(브리핑) — 구역을 드나드는 곳 ──────────────────────────────────
function mtRouteCross() {
  if (!S.wps || S.wps.length < 2 || !mtGeo()) return null;
  const out = [];
  let prev = null;
  _routeSamples(1).forEach(p => {
    const z = mtZone(p.lat, p.lon);
    if (prev && z !== prev.z && z !== 'in' && prev.z !== 'in') {
      const a = S.wps[p.leg - 1], b = S.wps[p.leg];
      const last = out[out.length - 1];
      if (!(last && last.leg === p.leg && last.to === prev.z && last.from === z)) out.push({ from: prev.z, to: z, leg: p.leg, near: `${a.ident} → ${b.ident}`, lat: p.lat, lon: p.lon });
      else out.pop();                                          // 선을 따라 잠깐 넘었다 돌아온 것은 지운다
    }
    if (z !== 'in' || !prev) prev = { z };
  });
  const zs = new Set(_routeSamples(2).map(p => mtZone(p.lat, p.lon)));
  return { list: out, max: zs.has('out') ? 'out' : zs.has('cz') ? 'cz' : zs.has('ts') ? 'ts' : 'in' };
}

// ── 패널 · 길게 누르기 · 브리핑 · 상태 칩 ────────────────────────────
appOn('layers:rows', () =>
  `<label class="aspc-item"><input type="checkbox" ${mtOn ? 'checked' : ''} data-onchange="mtToggle()"><span style="color:${MT_COLOR.ts};">━</span> 영해 · 접속수역 ` +
  `<span class="aspc-sub">12 · 24해리 · 직선기선</span></label>` +
  `<div class="lg-open" data-act="mtOpen">⚓ 해상 경계 — 넘나듦 기록 ${mtLog().length}건</div>`);
appOn('lp:rows', (lat, lon) => {
  const I = mtInfo(lat, lon);
  if (!I || !I.zone || (I.zone === 'in' && I.d12 > 30) || (I.zone === 'out' && I.d24 > 60)) return '';
  const t = mtInfoText(I);
  return `<div class="map-lp-mt" style="font-size:11px;color:#555;">⚓ <b style="color:${MT_COLOR[I.zone]};">${MT_NAME[I.zone]}</b>${t ? ' · ' + t : ''}</div>`;
});
appOn('brief:data', B => { try { const r = mtRouteCross(); if (r && (r.list.length || r.max !== 'in')) B.mt = r; } catch (e) { _swallow(e); } });
appOn('brief:secs', (B, sec, li) => {
  if (!B.mt) return '';
  const r = B.mt;
  return sec('mt', `해상 경계 — ${r.list.length ? `드나듦 ${r.list.length}곳` : MT_NAME[r.max] + ' 안'}`,
    (r.list.length ? r.list.map(x => li(`${MT_NAME[x.from]} → ${MT_NAME[x.to]} — ${escHtml(x.near)} (${coordFmtDdm(x.lat, x.lon)})`, x.to === 'out' ? 'warn' : '')).join('')
      : li(`경로 전체가 ${MT_NAME[r.max]} 안입니다`, 'dim')) +
    (r.max === 'out' ? li('접속수역(24해리) 밖으로 나가는 경로 — 배타적 경제수역 · 공해', 'warn') : '') +
    li('Marine Regions · 시행령 기준 참고값 — 해도 확인', 'dim'));
});
appOn('brief:text', B => {
  if (!B.mt) return '';
  return `\n해상 경계: ${B.mt.list.length ? B.mt.list.map(x => `${MT_NAME[x.from]}→${MT_NAME[x.to]}(${x.near})`).join(' · ') : MT_NAME[B.mt.max] + ' 안'}`;
});
// 층을 켰을 때, 날면서 바다 위면 지금 구역
appOn('status:chips', () => {
  if (!mtOn || !_opFlying() || !Number.isFinite(S.lat)) return '';
  const z = mtZone(S.lat, S.lon);
  if (!z || z === 'in') return '';
  return _stChip(z === 'ts' ? 'ok' : z === 'cz' ? '' : 'dim', `⚓ ${MT_NAME[z]}`, '해상 경계 — 누르면 넘나듦 기록', 'mtOpen');
});

appEvery('maritime', MT_TICK_MS, mtTick, { flying: true });
if (mtOn) mtDraw();
appRegister({ mtToggle, mtOpen, mtAlertToggle, mtLogCopy, mtLogClear });
