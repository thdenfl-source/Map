// ─────────────────────────────────────────────────────────────
// 05-gps-map.js — 간이 HTAWS · 1인칭 따라가기 · 지도 가운데 좌표 · HDG↑ 모서리 · 레인지 링 · 홀딩 진입
// 05-gps.js(GPS · 헤딩 · 자세 · HDG↑ 끌기 · 속도 벡터 · 지형 단면 · VNAV)를 이어받는다 — 86 KB 한 파일을
// 둘로 나눴다(차례 그대로). 05-gps.js 맨 위 코드는 이 파일 것을 쓰지 않는다(실행 중에만 부른다).
// ─────────────────────────────────────────────────────────────

// ── 간이 HTAWS — 전방 10NM 안에 여유고도 100ft 미만 지형이 있으면 경고 ──
// 종전에는 이 판정이 T-CUT 그림을 그리는 함수 안에 있어, 지형 단면 패널을 접어 두면
// (기본값) 경보가 아예 울리지 않았다. 그림과 떼어 내 늘 돈다.
// 날고 있을 때만 본다 — 땅에 앉아 있으면 고도와 지형이 같아 늘 울린다.
//   · 0.1NM 마다 본다(종전 0.4NM — 그 사이의 봉우리를 놓쳤다).
//   · 고도를 모르면(ALT N/A) 셈하지 않고 '고도 없음' 주의를 띄운다 — 남은 옛 고도로 '안전' 이라 하지 않는다.
//   · 표고를 모르는 칸이 있으면 '지형 자료 없음' 주의를 띄운다(아는 칸의 경고는 그대로 울린다).
//   · 이·착륙 억제(TCF 와 같은 생각): 비행장 · 헬기장 1.5NM 안, 그 표고 +500ft 아래에서는
//     비행장 표고 +150ft 를 넘지 않는 땅(비행장 바닥과 그 언저리)으로는 울리지 않는다.
//     그보다 높이 솟은 땅(활주로 끝의 언덕 등)은 그대로 경고한다.
const TAWS_CLEAR_FT = 100, TAWS_AHEAD_NM = 10, TAWS_STEP_NM = 0.1;
const TCF_NM = 1.5, TCF_AGL_FT = 500, TCF_RISE_FT = 150;
let tawsStatus = { lv: '', field: null };   // lv: '' | 'warn' | 'alt' | 'terr'
function tawsFlying() {
  try {
    if (S.running && !gpsMode) return true;
    return gpsFresh(GPS_LIVE_MS) && S.spd >= 30;
  } catch (e) { return false; }
}
function tawsCheck(prof) {
  const ta = document.getElementById('terrain-alert');
  let inh = false; try { inh = inhibTaws; } catch (e) { _swallow(e); }
  let danger = false, na = '', tcf = null;
  if (!inh && tawsFlying()) {
    if (!altValid()) na = 'alt';
    else {
      const p = prof || terrainProfile(Math.round(TAWS_AHEAD_NM / TAWS_STEP_NM), TAWS_AHEAD_NM);
      const acFt = S.alt || 0, n = p.elevs.length - 1;
      try { const f = nearField(S.lat, S.lon, TCF_NM); if (f && acFt - f.elevFt < TCF_AGL_FT) tcf = f; } catch (e) { _swallow(e); }
      for (let i = 0; i < n; i++) {
        const eMax = Math.max(p.elevs[i], p.elevs[i + 1]);
        if (!(eMax > 0 && acFt - eMax < TAWS_CLEAR_FT)) continue;
        if (tcf && eMax <= tcf.elevFt + TCF_RISE_FT) continue;   // 이·착륙 — 비행장 높이 언저리 땅
        danger = true; break;
      }
      if (!danger && p.miss > 0) na = 'terr';
    }
  }
  tawsStatus = { lv: danger ? 'warn' : na, field: tcf ? tcf.id : null };
  if (ta) {
    const was = ta.classList.contains('on');
    ta.classList.toggle('on', danger);
    if (danger && !was) {
      try { navigator.vibrate && navigator.vibrate([300, 100, 300]); } catch (e) { _swallow(e); }
      try { if (typeof voiceAlert === 'function') voiceAlert('terrain'); } catch (e) { _swallow(e); }
    }
  }
  _tawsNaShow(danger ? '' : na);
  return danger;
}
// 지형 경보를 셈할 수 없을 때의 주의 띠(주황) — 경보 띠(#alert-stack) 맨 위
function _tawsNaShow(na) {
  let el = document.getElementById('taws-na');
  if (!el) {
    if (!na) return;
    const st = document.getElementById('alert-stack');
    if (!st) return;
    el = document.createElement('div'); el.id = 'taws-na'; st.appendChild(el);
  }
  const txt = na === 'alt' ? '⛰ 고도 없음 (ALT N/A) — 지형 경보를 셈하지 못합니다'
    : na === 'terr' ? '⛰ 지형 자료 없음 (TERR N/A) — 전방 지형을 다 보지 못합니다' : '';
  if (el.textContent !== txt) el.textContent = txt;
  const css = txt ? 'display:block;order:1;background:var(--c-warn-bg);border-color:var(--c-warn);color:var(--c-warn-fg);' : '';
  if (el.style.cssText !== css) el.style.cssText = css;
  el.className = na ? 'na-' + na : '';
}
appEvery('taws', 2000, () => tawsCheck(), { flying: true });

// 패널을 다시 그린다 — 누가 대신 그리겠다고 하면(경로 단면 13-vsd) 그쪽이 그리고, 아니면 전방 단면
function updateTerrainCut() {
  if (!appCollect('tcut:draw').length) _drawTerrainCutFwd();
  appEmit('tcut:drawn');
}
function _drawTerrainCutFwd() {
  const cv = document.getElementById('tcut-canvas');
  if (!cv || cv.clientWidth === 0) return;   // 맵 페이지 숨김 상태 등
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d');
  const N = 50, DIST = 20;   // 전방 20NM, 0.4NM 간격 샘플
  const { elevs, maxFt, miss } = terrainProfile(N, DIST);
  const acFt = S.alt || 0;
  // ── 항공기 고도 중심 표시: 현재고도를 화면 중앙(H/2)에 고정, 반경 VR(ft) 내 상대 표시 ──
  let _vn = null; try { _vn = vnavCalc(); } catch(e) { _swallow(e); }
  let maxDelta = 1000;
  for (let i = 0; i <= N; i++) { const dd = Math.abs(elevs[i] - acFt); if (dd > maxDelta) maxDelta = dd; }
  if (_vn && !_vn.err) maxDelta = Math.max(maxDelta, Math.min(Math.abs(_vn.tgtAlt - acFt), 6000));
  const VR = Math.min(maxDelta * 1.2, 9000);           // 화면 상/하 반경(ft)
  const Y = a => H / 2 - (a - acFt) / VR * (H / 2);    // 고도→y (acFt=중앙)
  g.fillStyle = '#06090d'; g.fillRect(0, 0, W, H);
  // 지형 세그먼트: 여유고도별 색(적: <100ft, 황: <500ft, 녹: 그 이상)
  for (let i = 0; i < N; i++) {
    const eMax = Math.max(elevs[i], elevs[i + 1]);
    const clr = acFt - eMax < 100 ? '#c62828' : (acFt - eMax < 500 ? '#c9a227' : '#4e6b3a');
    const x0 = W * i / N, x1 = W * (i + 1) / N;
    const y0 = Math.max(0, Math.min(H, Y(elevs[i])));
    const y1 = Math.max(0, Math.min(H, Y(elevs[i + 1])));
    g.fillStyle = clr;
    g.beginPath();
    g.moveTo(x0, H); g.lineTo(x0, y0); g.lineTo(x1, y1); g.lineTo(x1, H);
    g.closePath(); g.fill();
  }
  // 항공기 고도선(중앙) + 심볼(좌측)
  const ay = H / 2;
  g.strokeStyle = '#00e5ff'; g.lineWidth = 1.5; g.setLineDash([6, 4]);
  g.beginPath(); g.moveTo(0, ay); g.lineTo(W, ay); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#00e5ff';
  g.beginPath(); g.moveTo(14, ay); g.lineTo(3, ay - 5); g.lineTo(3, ay + 5); g.closePath(); g.fill();
  // 거리 눈금·라벨
  g.font = 'bold 11px -apple-system, Segoe UI, Roboto, sans-serif';
  g.fillStyle = '#a9c8e0'; g.strokeStyle = '#33475a'; g.lineWidth = 1;
  [0.25, 0.5, 0.75].forEach(f => { g.beginPath(); g.moveTo(W * f, H); g.lineTo(W * f, H - 6); g.stroke(); });
  g.textAlign = 'center';
  g.fillText('5', W * 0.25, H - 3); g.fillText('10NM', W * 0.5, H - 3); g.fillText('15', W * 0.75, H - 3);
  g.textAlign = 'right'; g.fillText('20NM', W - 3, H - 3);
  // 고도 라벨: 중앙(현재고도) + 상/하단(±VR)
  g.textAlign = 'left';
  g.fillStyle = '#00e5ff'; g.fillText(uAlt(acFt), 18, ay - 5);
  g.fillStyle = '#8aa3b8';
  g.fillText('+' + uAlt(VR), 4, 11);
  g.fillText('-' + uAlt(VR), 4, H - 16);
  g.textAlign = 'right'; g.fillStyle = '#e0c097'; g.fillText('MAX ' + uAlt(maxFt), W - 4, 11); g.textAlign = 'left';
  if (miss > N / 2) {
    g.fillStyle = '#889'; g.textAlign = 'center';
    g.fillText('지형 데이터 로딩 중…', W / 2, H / 2 + 16); g.textAlign = 'left';
  }
  // ── VNAV 강하/상승선(마젠타) : 현재→타깃 거리 기준 경로 ──
  try {
    const vn = _vn;
    if (vn && !vn.err) {
      const xt = W * Math.min(vn.d, DIST) / DIST;
      const yNow = Y(vn.reqAlt);
      const yTgt = Y(vn.tgtAlt);
      g.save();
      g.beginPath(); g.rect(0, 0, W, H); g.clip();
      g.strokeStyle = '#ff4dd2'; g.lineWidth = 2; g.setLineDash([]);
      g.beginPath(); g.moveTo(0, yNow); g.lineTo(xt, yTgt); g.stroke();
      g.restore();
      g.fillStyle = '#ff4dd2';
      g.beginPath(); g.arc(xt, Math.max(0, Math.min(H, yTgt)), 3.5, 0, Math.PI * 2); g.fill();
      if (vn.todDist > 0 && vn.todDist <= DIST) {
        const xi = W * vn.todDist / DIST, yi = ay;
        g.strokeStyle = '#ff4dd2'; g.lineWidth = 1; g.setLineDash([3, 3]);
        g.beginPath(); g.moveTo(xi, yi); g.lineTo(xi, H); g.stroke(); g.setLineDash([]);
        g.fillStyle = '#ff4dd2'; g.beginPath(); g.arc(xi, yi, 4, 0, Math.PI * 2); g.fill();
        g.font = 'bold 9px -apple-system, Segoe UI, Roboto, sans-serif';
        g.textAlign = 'center'; g.fillStyle = '#ff9de8'; g.fillText('TOD', xi, yi - 6); g.textAlign = 'left';
      }
      g.font = 'bold 11px -apple-system, Segoe UI, Roboto, sans-serif';
      g.textAlign = 'left'; g.fillStyle = '#ff9de8';
      const devTxt = (vn.dev >= 0 ? '+' : '') + Math.round(vn.dev);
      g.fillText(`VNAV ${vn.ang.toFixed(1)}°  Δ${devTxt}ft`, 4, H / 2 + 16);
    }
  } catch(e) { _swallow(e); }
}
// 발열 저감: GPS 모드에서는 지형 단면을 4초 주기로 완화(시뮬은 1초 유지)
let _tcTick = 0;
appEvery('tcut', 1000, () => {
  _tcTick++;
  if (gpsMode && _tcTick % 4 !== 0) return;
  updateTerrainCut();
}, { visual: true });

// T-CUT 버튼: vertical situation(지형 단면) 패널 표시/숨김 토글.
// 지도 높이가 --tcut-h 만큼 바뀌므로 Leaflet/3D 리사이즈 필수 —
// 리사이즈가 끝나야 십자마크(40%↔50%)와 getCenter() 좌표가 정확히 일치한다.
function toggleTcut() {
  const wrap = document.getElementById('map-wrap');
  const hidden = wrap.classList.toggle('tcut-off');
  document.getElementById('map-tcut-btn').classList.toggle('active', !hidden);
  setTimeout(() => {
    // T-CUT 은 #map 의 높이를 바꾼다(80%↔100%). 감싸는 상자는 그대로라
    // ResizeObserver 가 울지 않으므로 여기서 직접 다시 잰다.
    try { hdgUpResize(); } catch(e) { _swallow(e); }
    try { leafMap.invalidateSize(); } catch(e) { _swallow(e); }
    try { if (_ml3d) _ml3d.resize(); } catch(e) { _swallow(e); }
    try { updateCenterCoord(); } catch(e) { _swallow(e); }
    if (!hidden) { try { updateTerrainCut(); } catch(e) { _swallow(e); } }
  }, 60);
}
// 지도 영역이 80%로 바뀌었으므로 Leaflet 리사이즈 강제(초기 렌더 보정)
setTimeout(() => { try { leafMap.invalidateSize(); } catch(e) { _swallow(e); } try { updateTerrainCut(); } catch(e) { _swallow(e); } }, 300);

// ── 지도 BRG 선·이름표는 내렸다 ──────────────────────────────────
// 종전에는 항공기에서 BRG1(항법시설)·BRG2(활성 웨이포인트)로 선을 긋고 그
// 가운데에 방위·거리를 적었다. 켜고 끄는 자리는 지도 툴바의 #1BDP·#2BDP
// 였는데, 기본이 꺼짐이라 대개는 아무것도 없는 채로 버튼 두 칸만 차지했다.
// 같은 값(방위·거리)은 나침반 모서리 글자판이 늘 보여 주고, 어느 쪽인지는
// 나침반의 BRG1(파랑)·BRG2(초록) 니들이 가리킨다 — 지도에 선과 글자를
// 겹쳐 그리면 지형과 항로를 가릴 뿐이었다.
// (니들과 BRG 버튼은 그대로다. 내린 것은 지도 시현뿐이다)

let vorStationMarker = null;
let wpMarkers = [];

// 비행계획에 정의된 모든 홀딩 패턴을 지도에 그린다(무장 여부와 무관).
function updateHoldLine() {
  try {
    if (typeof holdLine === 'undefined' || !holdLine) return;
    const segs = [];
    S.wps.forEach(wp => { if (wp && wp.hold) segs.push(holdPatternLatLngs(wp, wp.hold)); });
    holdLine.setLatLngs(segs);
  } catch(e) { _swallow(e); }
}

// 골라 놓은 NAV 소스(FMS·NAV1·NAV2)로 가는 코스 점선은 지도에 긋지 않는다
// — CDI(HSI)가 이미 편차를 보여 주고, 지도까지 선을 그으면 지형·항로와
// 겹쳐 오히려 어수선했다. VOR/LOC 을 튜닝했을 때 그 국의 위치만 마름모
// 아이콘으로 남긴다(어디를 잡고 있는지는 여전히 눈으로 확인할 수 있게).
function updateCrsLine() {
  updateHoldLine();
  updateDtoLine();
  if (navSrc !== 'FMS' && navLat !== null) {
    if (vorStationMarker) { leafMap.removeLayer(vorStationMarker); vorStationMarker = null; }
    const stIcon = L.divIcon({
      html: `<div style="position:relative;">
        <div style="width:10px;height:10px;background:#44aaff;border:2px solid #fff;box-shadow:0 0 4px rgba(0,0,0,0.7);transform:rotate(45deg);"></div>
        <div style="position:absolute;left:13px;top:-3px;color:#44aaff;font-size:var(--fs-xs);font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;white-space:nowrap;text-shadow:1px 1px 2px #000;">${navSrc}${navIcao?':'+navIcao:''}</div>
      </div>`,
      iconSize:[10,10], iconAnchor:[5,5], className:''
    });
    vorStationMarker = L.marker([navLat, navLon], {icon: stIcon}).addTo(leafMap);
  } else if (vorStationMarker) {
    leafMap.removeLayer(vorStationMarker); vorStationMarker = null;
  }
}

// Direct-To 구간 선 — 지금 자리(지도에 보이는 항공기) → 활성 지점.
// 계획 선(updateWpMarkers)은 지점끼리만 잇는다. 그래서 빈 계획에 지도 · NRST · 포인트에서 D→ 로 한 점을
// 넣으면 선이 하나도 없었고, 계획 중간 지점으로 D→ 하면 실제로 가는 길(지금 자리에서 곧장) 대신
// 앞 지점에서 오는 선만 보였다. D→ 코스는 항공기를 따라 다시 잡히므로(06-nav updateNav) 선 끝도 항공기를 따라간다.
// 그리는 조건은 updateNav 가 코스를 지금 자리 기준으로 잡는 조건과 같다(CDI · 지도 선이 어긋나지 않게).
function _dtoLegOn() {
  if (typeof navSrc !== 'undefined' && navSrc !== 'FMS') return false;
  if (typeof obsOn !== 'undefined' && obsOn) return false;
  if (!S.dtoLive || S.fwp >= 0 || S.awp < 0 || S.awp >= S.wps.length) return false;
  const wp = S.wps[S.awp];
  return !!wp && !Number.isFinite(wp.inCrs) && Number.isFinite(wp.lat) && Number.isFinite(wp.lon);
}
function updateDtoLine(P) {
  try { if (!dtoLine) return; } catch (e) { return; }   // 선(05-gps)이 아직 없다 — 불러오는 중
  if (!_dtoLegOn()) {
    if (dtoLine.getLatLngs().length) { dtoLine.setLatLngs([]); dtoCasing.setLatLngs([]); }
    return;
  }
  P = P || (typeof acPos2d === 'function' ? acPos2d() : S);
  if (!Number.isFinite(P.lat) || !Number.isFinite(P.lon)) return;
  const wp = S.wps[S.awp], c = [[P.lat, P.lon], [wp.lat, wp.lon]];
  dtoLine.setLatLngs(c); dtoCasing.setLatLngs(c);
}

// 지점을 넣고 빼거나 순서를 바꾸면(updateWpMarkers → route:changed) 활성 지점이 바뀌었을 수 있다
appOn('route:changed', () => updateDtoLine());

function updateTrail(){
  trailLine.setLatLngs(S.trail.map(t=>[t[0],t[1]]));
  _update3dTrail();
}
// 지나온 자리(S.trail) 한 점 — 10m 넘게 움직였을 때만, TRAIL_MAX 점까지. GPS(05-gps) · 추측 항법(14-navaid)이 함께 쓴다.
// 지도 선은 이어 그린다 — 종전에는 점 하나마다 600점을 새 배열로 만들어 통째로 다시 깔았다.
// (선이 자리와 어긋나 있으면 — 되살림 · 지움 뒤 — 통째로 다시 깐다)
const TRAIL_MAX = 600;
function trailPush(lat, lon) {
  const tr = S.trail, last = tr[tr.length - 1];
  if (last && distance(last[0], last[1], lat, lon) <= 0.01) return false;
  const ll = trailLine.getLatLngs(), inStep = ll.length === tr.length;
  tr.push([lat, lon]);
  if (tr.length > TRAIL_MAX) { tr.shift(); if (inStep) ll.shift(); }
  if (inStep) { trailLine.addLatLng([lat, lon]); _update3dTrail(); }
  else updateTrail();
  return true;
}

// Returns the id of the first symbol layer (labels etc.) in the current style,
// so we can insert the trail layer just below it — rendered ON terrain tiles.
function _firstSymbolLayerId() {
  if (!_ml3d) return undefined;
  const layers = _ml3d.getStyle().layers;
  for (const l of layers) { if (l.type === 'symbol') return l.id; }
  return undefined; // insert at top if no symbols
}

function _update3dTrail() {
  if (!_ml3d || !_ml3d.loaded() || !_ml3d.getSource('ac-trail')) return;
  // Coordinates are [lon, lat] with NO altitude so maplibre drapes the
  // line flat on the terrain surface — matching the 2D Leaflet appearance.
  _ml3d.getSource('ac-trail').setData({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: S.trail.map(t => [t[1], t[0]]) }
  });
}
// ── 1인칭 Follow Mode ────────────────────────────────────────────────────
// When active: 2D map centres on aircraft every frame;
//              3D map additionally tracks heading and scales zoom with altitude.
// Dragging is disabled while following (like HDG-UP) to avoid fighting snaps.
let followMode = false;

function toggleFollow() {
  followMode = !followMode;
  const btn = document.getElementById('follow-btn');
  btn.classList.toggle('active', followMode);
  try { updateCenterCoord(); } catch(e) { _swallow(e); }   // 좌표 기준(중앙↔항공기) 즉시 전환
  // 1인칭 모드에서는 중앙 십자마크 숨김(항공기 기준 좌표 표시 중)
  const ch = document.getElementById('map-crosshair');
  if (ch) ch.style.display = followMode ? 'none' : '';
  if (followMode) {
    // Disable Leaflet dragging while following
    leafMap.dragging.disable();
    _applyFollow();
  } else {
    // Re-enable Leaflet dragging unless HDG-UP also needs it disabled
    if (!mapHdgUp) leafMap.dragging.enable();
    // Clear any 3D camera padding so manual exploration recentres normally
    if (_ml3d) { try { _ml3d.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); } catch (e) { _swallow(e); } }
  }
}

// ── 지도 중앙(1인칭: 항공기 위치) 좌표 표시 ──
// 지도를 옮겨 십자가 항공기에서 비켜 있으면 그 자리까지의 방위·거리도 붙인다 —
// GPS 좌표와 한 묶음(#map-dock)이라, 옮긴 동안에만 이 줄이 대신 보인다(15-mapui.js).
function updateCenterCoord() {
  const el = document.getElementById('center-coord');
  if (!el) return;
  let lat, lon, tag;
  // 무엇의 좌표인지 이름표로 — 따라가기면 내 위치, 지도를 옮겼으면 지도 중심(＋ 십자)
  const panned = !followMode && typeof mapPanned === 'function' && mapPanned();
  if (followMode) { lat = S.lat; lon = S.lon; tag = '✈ 내 위치'; }
  else { const c = leafMap.getCenter(); lat = c.lat; lon = c.lng; tag = panned ? '＋ 지도 중심' : '✈ 내 위치'; }
  // 추적기(29-team)로 그룹 항공기를 따라가는 중이면 — 가운데는 그 항공기다
  try { const tl = panned && typeof teamTrackLabel === 'function' ? teamTrackLabel() : ''; if (tl) tag = tl; } catch (e) { _swallow(e); }
  let h = _gsPart(`${tag} ${coordFmt(lat, lon)}`);   // 북위·동경 한 벌은 끊지 않는다
  try {
    if (panned) {
      const d = distance(S.lat, S.lon, lat, lon);
      h += ` · ${_gsPart(`${brg3(toMag(bearing(S.lat, S.lon, lat, lon)))}° ${uDistC(d)}`)}`;
    }
  } catch (e) { _swallow(e); }
  if (el.innerHTML !== h) el.innerHTML = h;
}
// 따라가기면 updateAcOnMap 이 GPS 마다 고친다 — 화면마다(초당 30번) 움직이는 지도를 따라 다시 쓰지 않는다
leafMap.on('move', () => { if (!followMode) updateCenterCoord(); });

// ── 지도 보기가 바뀌었다(map:view) — 옮기기 · 확대 · 크기 바뀜을 한 신호로 ──
// 장애물 · 랜드마크 · 화살표 · 축척 · 정리(declutter) 같은 층은 이 신호만 듣는다.
// 따라가기면 지도가 화면마다 움직인다 — 그때는 MAP_VIEW_MIN_MS 에 한 번, 거의 안 움직였으면
// (MAP_VIEW_MIN_PX 아래) 건너뛰고, 멈추면 마지막 자리로 한 번 더 알린다.
// 손으로 옮기거나 확대하면 곧장 알린다. 확대는 zoomend · moveend 가 함께 오니 같은 자리면 한 번만.
const MAP_VIEW_MIN_MS = 500, MAP_VIEW_MIN_PX = 8;
let _mvLast = null, _mvT = 0, _mvTimer = 0, _mvPair = false;
function _mapViewKey() {
  const z = leafMap.getZoom(), s = leafMap.getSize();
  return { p: leafMap.project(leafMap.getCenter(), z), z, w: s.x, h: s.y };
}
function _mapViewFire(kind, k) {
  clearTimeout(_mvTimer); _mvTimer = 0;
  _mvLast = k || _mapViewKey(); _mvT = Date.now();
  appEmit('map:view', kind);
}
function _mapViewChanged(e) {
  const k = _mapViewKey(), o = _mvLast, pair = _mvPair;
  _mvPair = e.type === 'zoomend';
  const same = o && k.z === o.z && k.w === o.w && k.h === o.h, px = same ? Math.hypot(k.p.x - o.p.x, k.p.y - o.p.y) : Infinity;
  if (pair && e.type === 'moveend' && px < 0.5) return;   // 확대의 짝 moveend — 방금 같은 자리로 알렸다
  if (!followMode || !same) return _mapViewFire(e.type, k);
  if (px < MAP_VIEW_MIN_PX) return;                    // 거의 안 움직였다(제자리 비행)
  const wait = MAP_VIEW_MIN_MS - (Date.now() - _mvT);
  if (wait <= 0) return _mapViewFire(e.type, k);
  if (!_mvTimer) _mvTimer = setTimeout(() => { try { _mapViewFire('moveend'); } catch (er) { _swallow(er); } }, wait);
}
leafMap.on('zoomend moveend resize', _mapViewChanged);
try { updateCenterCoord(); } catch(e) { _swallow(e); }

// In 1인칭, place the aircraft a quarter of the way up from the bottom of the
// screen (vertical position ≈ 0.75 H from top) so the forward view is larger.
const FOLLOW_FWD_FRAC = 0.25; // fraction of screen height the aircraft sits above the bottom

// 3D 카메라 방위 — HDG↑ 면 기수 위로 맞춘다.
// 추종(1인칭)과는 별개다. 추종을 꺼 두고 지도를 손으로 옮겨 보는 중에도
// HDG↑ 는 살아 있어야 한다(2D 는 그렇게 동작한다). 중심·줌·틸트는 건드리지
// 않고 방위만 맞춘다 — 그래야 손으로 옮겨 둔 자리가 유지된다.
// N↑ 에서는 매 프레임 강제하지 않는다. 3D 는 손으로 돌려 볼 수 있는 화면이고,
// 매번 북쪽으로 되돌리면 그 조작을 빼앗는다. (N↑ 로 되돌리는 그 순간에만
// 한 번 북쪽으로 맞춘다 — toggleMapOrient 참고)
function _apply3dBearing() {
  if (!mapHdgUp || !_view3dOn || !_ml3d || !_ml3dReady) return;
  if (Math.abs(normAS(_ml3d.getBearing() - S.hdg)) < 0.3) return;
  _ml3d.easeTo({ bearing: S.hdg, duration: 0, easing: t => t });
}

// Called every frame from updateAcOnMap() to keep the view locked to the aircraft.
// P: 2D 에서 보일 항공기 자리(32-smooth 가 GPS 측정 사이를 이어 준 값) — 없으면 S
function _applyFollow(P) {
  if (!followMode) return;
  P = P || { lat: S.lat, lon: S.lon, hdg: S.hdg };

  if (_view3dOn && _ml3d && _ml3dReady) {
    // 조종석 · 외부 시점(31-view3d.js)이면 그쪽이 카메라를 잡는다
    if (typeof v3CamApply === 'function' && v3CamApply()) return;
    // ── 3D follow ──
    // Altitude-based zoom: camera feels proportional to S.alt each frame.
    // S.alt is in feet; 500 ft → zoom≈14, 10000 ft → zoom≈10.
    const altFt = Math.max(100, S.alt);
    const zoom  = Math.max(4, Math.min(16, 16 - Math.log2(altFt / 100)));
    // Aircraft should sit at 1/4 from the bottom (75% from top).
    // easeTo (duration:0) honours the offset param unlike jumpTo.
    // offset [x,y]: positive y shifts the focal point DOWN → aircraft moves DOWN.
    const H      = _ml3d.getContainer().clientHeight || 600;
    const offsetY = H * FOLLOW_FWD_FRAC; // 0.25 * H → aircraft at 75% from top
    const opt = {
      center:   [S.lon, S.lat],
      zoom,
      pitch:    _ml3dPitch,
      offset:   [0, offsetY],
      duration: 0,
      easing:   t => t
    };
    // 방위는 N↑/HDG↑ 버튼을 따른다 — 2D 와 같은 규칙이다. 종전에는 추종 중이면
    // N↑ 를 골라 놔도 3D 만 늘 기수 위로 돌아, 버튼이 3D 에서는 없는 것과 같았다.
    // N↑ 에서는 bearing 을 넣지 않는다(사용자가 손으로 돌려 둔 각도를 지운다).
    if (mapHdgUp) opt.bearing = S.hdg;
    _ml3d.easeTo(opt);
  } else {
    // ── 2D follow ──
    // Shift the map centre forward (along heading when HDG-UP, else north) so
    // the aircraft appears ~1/4 up from the bottom, showing more ahead.
    const z = leafMap.getZoom();
    const acP = leafMap.project([P.lat, P.lon], z);
    const ang = (mapHdgUp ? P.hdg : 0) * D2R;
    // HDG↑ 에서 지도 엘리먼트는 보이는 영역보다 크다(대각선 정사각형). 화면에서
    // 원하는 위치에 놓으려면 보이는 높이를 기준으로 계산해야 한다.
    const visH = (mapHdgUp && _hdgBox) ? _hdgBox.h : leafMap.getSize().y;
    const k = visH * FOLLOW_FWD_FRAC;
    const cP = L.point(acP.x + Math.sin(ang) * k, acP.y - Math.cos(ang) * k);
    leafMap.setView(leafMap.unproject(cP, z), z, { animate: false });
    // HDG-UP CSS rotation (rotate(-hdg)) is re-applied by updateAcOnMap below,
    // so the map already shows the aircraft heading at the top.
  }
}

let mapHdgUp = false;

// ── HDG↑ 에서 모서리를 채우는 방법 ──
// 종전에는 지도를 scale(1.42) 로 키워 덮었다. 그런데 그건 축척이 바뀌는 일이라
// 모드를 바꾸는 순간 지도가 확대돼 버렸고, 게다가 √2 배는 정사각형에서만 충분해서
// 세로로 긴 화면에서는 여전히 모서리에 검은 삼각형이 남았다.
//
// 크기로 덮는다. 보이는 영역의 대각선 길이를 한 변으로 하는 정사각형으로 #map 을
// 키우고 그 중심을 보이는 영역 중심에 맞추면, 어느 각도로 돌려도 모서리가 채워진다
// (정사각형은 회전해도 내접원이 그대로다). 축척은 그대로 — scale 을 쓰지 않는다.
let _hdgBox = null;   // { w, h } — 보이는 지도 영역(회전 전 크기)
function _hdgUpApplySize() {
  const el = document.getElementById('map');
  const wrap = document.getElementById('map-wrap');
  if (!el || !wrap) return;
  if (!mapHdgUp) {
    el.classList.remove('hdg-rot');
    el.style.width = el.style.height = el.style.left = el.style.top = '';
    _hdgBox = null;
    // 되돌릴 때도 반드시 알려야 한다. 이걸 빠뜨리면 Leaflet 은 커진 크기를
    // 그대로 기억한 채 계산해서, 1인칭(추종)이 항공기를 화면 밖에 놓는다.
    try { leafMap.invalidateSize({ animate: false }); } catch (e) { _swallow(e); }
    return;
  }
  // 보이는 크기는 회전을 걸기 전(=클래스가 없을 때)에 재야 한다
  if (!_hdgBox) {
    el.classList.remove('hdg-rot');
    el.style.width = el.style.height = el.style.left = el.style.top = '';
    _hdgBox = { w: el.clientWidth, h: el.clientHeight };
  }
  const { w, h } = _hdgBox;
  if (!w || !h) { _hdgBox = null; return; }
  const d = Math.ceil(Math.hypot(w, h));
  el.classList.add('hdg-rot');
  el.style.width = d + 'px';
  el.style.height = d + 'px';
  el.style.left = Math.round(w / 2 - d / 2) + 'px';
  el.style.top  = Math.round(h / 2 - d / 2) + 'px';
  // 줌 버튼 등은 커진 지도의 모서리로 밀려난다. 보이는 사각형 위로 되돌리고
  // 부모의 회전을 상쇄해 세워 둔다(둘의 중심이 같아 정확히 겹친다).
  const ctrl = wrap.querySelector('.leaflet-control-container');
  if (ctrl) {
    ctrl.style.position = 'absolute';
    ctrl.style.left = Math.round(d / 2 - w / 2) + 'px';
    ctrl.style.top  = Math.round(d / 2 - h / 2) + 'px';
    ctrl.style.width = w + 'px';
    ctrl.style.height = h + 'px';
    ctrl.style.transformOrigin = 'center center';
  }
  try { leafMap.invalidateSize({ animate: false }); } catch (e) { _swallow(e); }
}
// 화면이 바뀌면(분할↔전체, T-CUT 등) 다시 잰다
function hdgUpResize() {
  if (!mapHdgUp) return;
  _hdgBox = null;
  _hdgUpApplySize();
  updateAcOnMap();
}
try {
  new ResizeObserver(() => { try { hdgUpResize(); } catch (e) { _swallow(e); } })
    .observe(document.getElementById('map-wrap'));
} catch (e) { _swallow(e); }

function toggleMapOrient() {
  mapHdgUp = !mapHdgUp;
  const btn = document.getElementById('orient-btn');
  if (mapHdgUp) {
    btn.textContent = 'HDG↑'; btn.classList.add('hdg-up');
    leafMap.dragging.disable();
    _hdgUpApplySize();
    _apply3dBearing();          // 3D 도 즉시 기수 위로
  } else {
    btn.textContent = 'N↑'; btn.classList.remove('hdg-up');
    document.getElementById('map').style.transform = ''; _mapRotDeg = 0;
    const ctrl = document.querySelector('.leaflet-control-container');
    if (ctrl) {
      ctrl.style.transform = '';
      ctrl.style.position = ctrl.style.left = ctrl.style.top = '';
      ctrl.style.width = ctrl.style.height = '';
    }
    _hdgUpApplySize();          // 크기·위치를 원래대로
    // 3D 는 N↑ 로 돌아오는 이 순간에만 북쪽으로 맞춘다(이후 손 조작은 그대로 둔다)
    try {
      if (_view3dOn && _ml3d && _ml3dReady)
        _ml3d.easeTo({ bearing: 0, duration: 250 });
    } catch (e) { _swallow(e); }
    // Only re-enable dragging if follow mode is also off
    if (!followMode) leafMap.dragging.enable();
  }
  updateAcOnMap();
  appEmit('map:rotate', _mapRotDeg);
  try { if (typeof orientBtnRender === 'function') orientBtnRender(); } catch (e) { _swallow(e); }
}
// ── 레인지 링(거리·방위 링) ──
// 반지름은 축척에 맞춰 저절로 고른다 — 바깥 링이 화면 짧은 변의 4할쯤에 오도록
// 0.5 · 1 · 2 · 5 · 10 · 20 · 50NM(km 단위면 km 로 떨어지는 값) 가운데서. 처음엔 켜 둔다.
let rangeRingsOn = true, ringRadii = [5, 10];   // NM
try { rangeRingsOn = appStore.str('rangeRingsOn') !== '0'; } catch(e) { _swallow(e); }
let _ringLayer = null;
const RING_STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100];
function ringAutoRadii() {
  try {
    const sz = leafMap.getSize();
    if (!sz.x || !sz.y) return ringRadii;
    const y = sz.y / 2;
    const mpp = leafMap.distance(leafMap.containerPointToLatLng([0, y]), leafMap.containerPointToLatLng([100, y])) / 100;
    const outerNM = Math.min(sz.x, sz.y) * 0.42 * mpp / 1852;
    const km = typeof unitDist !== 'undefined' && unitDist === 'km';
    const unit = km ? 1 / 1.852 : 1;               // 한 눈금(km 또는 NM)이 몇 NM 인가
    let r = RING_STEPS[0];
    RING_STEPS.forEach(v => { if (2 * v * unit <= outerNM) r = v; });
    return [r * unit, 2 * r * unit];
  } catch (e) { return ringRadii; }
}
function _ringLbl(nm) {
  if (unitDist === 'km') return +(nm * 1.852).toFixed(1) + 'km';
  return +nm.toFixed(1) + 'NM';
}
function _updateRangeRings() {
  if (_ringLayer) { leafMap.removeLayer(_ringLayer); _ringLayer = null; }
  if (!rangeRingsOn) return;
  ringRadii = ringAutoRadii();
  const g = L.layerGroup();
  ringRadii.forEach(nm => {
    L.circle([S.lat, S.lon], { radius: nm * 1852, color: '#00e5ff', weight: 1, opacity: 0.6, fill: false, dashArray: '4 5', interactive: false }).addTo(g);
    const edge = destPoint(S.lat, S.lon, mapHdgUp ? S.hdg : 0, nm);   // 상단(기수/북) 라벨
    L.marker(edge, { interactive: false, icon: L.divIcon({ className: '', html: `<div class="ring-lbl" style="color:#00e5ff;font-size:var(--fs-xs);font-weight:bold;text-shadow:1px 1px 2px #000;transform:translate(-50%,-50%);white-space:nowrap;">${_ringLbl(nm)}</div>`, iconSize: [0,0] }) }).addTo(g);
  });
  // 방위 눈금(외곽 링에 30°마다)
  const rOut = ringRadii[ringRadii.length - 1];
  for (let b = 0; b < 360; b += 30) {
    const p = destPoint(S.lat, S.lon, b, rOut);
    L.circleMarker(p, { radius: 1.5, color: '#00e5ff', opacity: 0.5, fill: true, fillOpacity: 0.5, interactive: false }).addTo(g);
  }
  _ringLayer = g.addTo(leafMap);
}
function toggleRangeRings() {
  rangeRingsOn = !rangeRingsOn;
  appStore.setFlag('rangeRingsOn', rangeRingsOn);
  _ringLastLat = null;   // 즉시 갱신 강제
  _updateRangeRings();
}
// 확대·축소하면 링 반지름을 다시 고른다
leafMap.on('zoomend resize', () => { if (rangeRingsOn) { _ringLastLat = null; try { _updateRangeRings(); } catch (e) { _swallow(e); } } });
// 매 프레임 재생성은 부담 → 이동/회전 시에만 재구성
let _ringLastLat = null, _ringLastLon = null, _ringLastHdg = null;
function _maybeUpdateRings() {
  if (!rangeRingsOn) { if (_ringLayer) { leafMap.removeLayer(_ringLayer); _ringLayer = null; } return; }
  const moved = _ringLastLat === null || !_ringLayer ||
    distance(_ringLastLat, _ringLastLon, S.lat, S.lon) > 0.02 ||
    (mapHdgUp && Math.abs(normAS((_ringLastHdg ?? 0) - S.hdg)) > 1);   // 359°↔1° 는 2° 차이다
  if (!moved) return;
  _ringLastLat = S.lat; _ringLastLon = S.lon; _ringLastHdg = S.hdg;
  _updateRangeRings();
}

function updateAcOnMap(){
  // 2D 에 보일 자리 — GPS 가 켜져 있으면 측정 사이를 속도 · 항적으로 이어 매끄럽게(32-smooth)
  const P = typeof acPos2d === 'function' ? acPos2d() : { lat: S.lat, lon: S.lon, hdg: S.hdg };
  if (!acDragging) {
    acMarker.setLatLng([P.lat,P.lon]);
    _acRotate(P.hdg);
  }
  _maybeUpdateRings();   // 레인지 링 위치 갱신(이동 시에만)
  updateSpeedVector(P);  // 헤딩 방향 속도 벡터(1분 예상위치) 갱신
  updateDtoLine(P);      // D→ 구간 선 끝도 항공기와 같이
  if (followMode) updateCenterCoord();   // 1인칭: 항공기 기준 좌표 갱신
  _update3dMarker();
  _applyFollow(P);   // 1인칭: centre map / 3D view on aircraft every frame
  _apply3dBearing(); // HDG↑: 3D 카메라도 기수 위로(추종을 꺼도 동작)
  _hdgUpRotate(P.hdg);
  if (typeof ac2Run === 'function') ac2Run();   // 다음 측정까지 화면마다 이어 그린다
}
// 지도가 지금 몇 도 돌아가 있는가 — 돌릴 때 적어 둔다(화면에서 되읽지 않는다)
let _mapRotDeg = 0;
function _hdgUpRotate(h) {
  if (!mapHdgUp) return;
  // 확대하지 않는다 — 크기(정사각형)로 모서리를 덮으므로 축척이 그대로다
  document.getElementById('map').style.transform = `rotate(${-h}deg)`;
  const ctrl = document.querySelector('.leaflet-control-container');
  if (ctrl) { ctrl.style.transformOrigin='center center'; ctrl.style.transform=`rotate(${h}deg)`; }
  _mapRotDeg = normAS(-h);
  appEmit('map:rotate', _mapRotDeg);   // 북쪽 화살표 · 설명창 — 돌 때만 고친다
}
// 항공기 기수 — 그림(표식)은 한 번 만들고 돌리기만 한다. 종전에는 측정마다 표식을 새로 만들어
// DOM 을 갈아 끼우고 누름 감지도 다시 걸었다. 같은 각도(0.1° 안)면 건드리지 않는다.
function _acRotate(hdg) {
  const el = acMarker.getElement && acMarker.getElement(), m = el && el.querySelector('.ac-marker');
  if (!m) { acMarker.setIcon(makeAircraftIcon(hdg)); _bindAcPointerDown(); return; }
  const r = `rotate(${(+hdg || 0).toFixed(1)}deg)`;
  if (m._acRot !== r) { m._acRot = r; m.style.transform = r; }   // 브라우저는 글을 고쳐 적어(90.0→90) 되읽어 견주지 않는다
}
// 측정 사이의 한 화면(32-smooth 가 부른다) — 표식 자리 · 기수, 속도 벡터, 따라가기, HDG↑ 만 가볍게
function acDraw2d(P) {
  if (!acDragging) {
    acMarker.setLatLng([P.lat, P.lon]);
    _acRotate(P.hdg);
  }
  updateSpeedVector(P);
  updateDtoLine(P);
  if (!_view3dOn) _applyFollow(P);
  _hdgUpRotate(P.hdg);
}
function updateWpMarkers(){
  wpMarkers.forEach(m=>leafMap.removeLayer(m));
  wpMarkers=[];
  const coords=[];
  S.wps.forEach((wp,i)=>{
    const isA=i===S.awp;
    // 웨이포인트 점도 경로와 같은 노랑. 활성 지점은 주홍으로 갈라 둔다(노랑과 헷갈리지 않게)
    const bg=isA?'#ff5a1f':ROUTE_COLOR;
    const icon=L.divIcon({
      html:`<div style="position:relative;">
        <div style="width:10px;height:10px;border-radius:50%;background:${bg};border:2px solid #000;box-shadow:0 0 0 1px rgba(255,255,255,0.7),0 0 4px rgba(0,0,0,0.6);"></div>
        <div class="wp-lbl" style="position:absolute;left:12px;top:-2px;color:#fff;font-size:var(--fs-xs);font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;white-space:nowrap;text-shadow:1px 1px 2px #000;">${escHtml(wp.ident)}</div>
      </div>`,
      iconSize:[10,10],iconAnchor:[5,5],className:'',
    });
    const m=L.marker([wp.lat,wp.lon],{icon}).addTo(leafMap);
    // 공항·VOR 처럼 설명창을 연다. 종전에는 누르는 즉시 활성 웨이포인트가 되어
    // 좌표를 확인할 방법도, 되돌릴 방법도 없었다(비행계획 목록과 같은 문제였다).
    m.bindPopup(() => _mapSymPopup({
      title: (isA ? '◉ ' : '● ') + escHtml(wp.ident || 'WPT'),
      color: isA ? '#c47a00' : '#1f5fa9',
      sub: `비행계획 ${i + 1}번째` + (isA ? ' · 활성' : '')
           + (wp.hold ? ' · HOLD' : '')
           + (Number.isFinite(wp.vnavAlt) ? ` · VNAV ${Math.round(wp.vnavAlt).toLocaleString()}ft` : ''),
      name: escArg(wp.ident || 'WPT'), lat: wp.lat, lon: wp.lon,   // 지점 이름은 공유 링크 · QR · 파일에서도 온다
      noAdd: true,
      extra: [{ label: 'ℹ 정보', onclick: `_mapOpenWpt(${i})`, bg: '#e8eefb', fg: '#1f5fa9' },
              { label: '📍 포인트 저장', onclick: `_mapSaveWptPt(${i})`, bg: '#fff6dc', fg: '#8a6a00' }],
    }), { maxWidth: 260 });
    wpMarkers.push(m);
    if (i > 0 && wp.arc) {
      const prev = S.wps[i - 1];
      arcPoints(prev.lat, prev.lon, wp.lat, wp.lon,
                wp.arc.clat, wp.arc.clon, wp.arc.dir, 48)
        .forEach(p => coords.push(p));
    } else {
      coords.push([wp.lat, wp.lon]);
    }
  });
  routeLine.setLatLngs(coords);
  routeCasing.setLatLngs(coords);
  appEmit('route:changed');          // 선회 호(13-turn) · 지도 경로 편집(13-route) 이 듣는다
}


// ══════════════════════════════════════════════════════════════
// HOLD ENTRY — 홀딩 진입 판정 레이어
// ══════════════════════════════════════════════════════════════
// 홀딩 픽스에 다 와서 "직진이냐 평행이냐 눈물방울이냐"를 머릿속으로 그리는
// 일이 실기에서 제일 자주 틀리는 대목이다. 그 그림을 그대로 띄운다.
//
// 판정은 _holdEntryType 하나만 쓴다. 그림을 위해 규칙을
// 다시 적으면 둘이 어긋나는 순간 그림이 거짓말을 하게 된다.
//
// 구역을 어느 각도에 칠하느냐 — 화면의 각 방향 θ 는 "픽스에서 본 방위",
// 즉 항공기가 어느 방향에서 들어오는가이고, 그것이 곧 판정 기준이다.
// 그래서 항공기 기호는 언제나 자기 진입 구역 안에 놓인다.
// 나침반은 자북 위쪽(°M) — 패널의 숫자와 눈금이 같은 기준이어야 읽힌다.
let holdEntryOn = false;

const HOLD_ENTRY_COLOR = {
  DIRECT:   { fill: 'rgba(196,110,42,0.32)',  line: '#e08a3c', label: 'DIRECT',   ko: '직진' },
  PARALLEL: { fill: 'rgba(38,132,80,0.32)',   line: '#3fbf7f', label: 'PARALLEL', ko: '평행' },
  TEARDROP: { fill: 'rgba(48,110,190,0.32)',  line: '#5aa7f0', label: 'TEARDROP', ko: '눈물방울' },
};

// 그릴 홀딩을 고른다 — 활성 지점의 홀딩, 없으면 그 뒤로 처음 나오는 홀딩.
// (아직 활성 웨이포인트가 아니어도 미리 보고 준비할 수 있어야 한다)
// 종전에는 계획의 첫 홀딩을 골라, 이미 지나온 홀딩의 그림이 남았다.
// 앞에 홀딩이 없으면(모두 지나왔으면) 종전처럼 첫 홀딩을 보인다.
function _holdEntryTarget() {
  const wps = S.wps || [], a = Math.max(0, S.awp | 0);
  let wp = null;
  for (let i = a; i < wps.length && !wp; i++) if (wps[i] && wps[i].hold) wp = wps[i];
  if (!wp) wp = wps.find(w => w && w.hold);
  if (!wp) return null;
  const h = wp.hold;
  return { fix: { lat: wp.lat, lon: wp.lon, ident: wp.ident || 'WPT' },
           right: h.dir !== 'L', crs: +h.crs,
           legType: h.legType === 'DIST' ? 'DIST' : 'TIME',
           legVal: +h.legVal || (h.legType === 'DIST' ? 5 : 60) };
}

// 진입 구역의 경계를 _holdEntryType 에서 되읽는다(규칙을 베끼지 않는다).
// 반환: [{type, from, to}] — 진방위 기준, from→to 는 시계방향.
function holdEntrySectors(crs, right) {
  const at = θ => _holdEntryType(normA(θ + 180), crs, right);
  const runs = [];
  for (let θ = 0; θ < 360; θ += 0.5) {
    const t = at(θ);
    const last = runs[runs.length - 1];
    if (last && last.type === t) last.to = θ + 0.5;
    else runs.push({ type: t, from: θ, to: θ + 0.5 });
  }
  // 0° 를 걸쳐 이어지는 구역은 하나로 잇는다
  if (runs.length > 1 && runs[0].type === runs[runs.length - 1].type) {
    const first = runs.shift();
    runs[runs.length - 1].to = first.to + 360;
  }
  return runs;
}

function drawHoldEntry() {
  const wrap = document.getElementById('map-wrap');
  const cv = document.getElementById('hold-entry-canvas');
  if (!wrap || !cv || !wrap.classList.contains('hold-entry-on')) return;
  const info = document.getElementById('hold-entry-info');
  const T = _holdEntryTarget();
  const fixEl = document.getElementById('hold-entry-fix');

  const W = cv.clientWidth || 210, H = cv.clientHeight || 210;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);

  if (!T) {
    if (fixEl) fixEl.textContent = '—';
    g.fillStyle = '#4a5866';
    g.font = '10px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText('설정된 홀딩이 없습니다', W / 2, H / 2 - 6);
    g.fillText('FPL → 웨이포인트 → HOLD', W / 2, H / 2 + 10);
    if (info) info.innerHTML = '비행계획의 웨이포인트에 홀딩을 넣으면 여기에 진입 구역이 그려집니다.';
    return;
  }

  const cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 12;
  const P = m => [cx + R * Math.sin(m * D2R), cy - R * Math.cos(m * D2R)];   // 자방위 → 원둘레
  const at = (m, r) => [cx + r * Math.sin(m * D2R), cy - r * Math.cos(m * D2R)];

  // ── 진입 구역 ──
  const sectors = holdEntrySectors(T.crs, T.right);
  sectors.forEach(s => {
    const c = HOLD_ENTRY_COLOR[s.type];
    if (!c) return;
    // 캔버스 각은 3시 방향 0°·시계방향. 자방위 m 은 12시 0° 이므로 m − 90.
    const a0 = (toMag(s.from) - 90) * D2R, a1 = a0 + (s.to - s.from) * D2R;
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, a0, a1); g.closePath();
    g.fillStyle = c.fill; g.fill();
    g.strokeStyle = c.line; g.lineWidth = 1; g.stroke();
  });
  // 구역 이름 — 부채꼴 한가운데
  g.font = 'bold 9px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  sectors.forEach(s => {
    const c = HOLD_ENTRY_COLOR[s.type];
    if (!c) return;
    const [lx, ly] = at(toMag((s.from + s.to) / 2), R * 0.7);
    // 밑에 부채꼴·눈금·패턴이 깔려 있어 글자만 얹으면 읽히지 않는다
    g.lineWidth = 3; g.strokeStyle = 'rgba(6,10,14,0.85)';
    g.strokeText(c.label, lx, ly);
    g.fillStyle = c.line;
    g.fillText(c.label, lx, ly);
  });

  // ── 나침반 눈금 ──
  g.strokeStyle = '#3d4a58'; g.lineWidth = 1;
  for (let m = 0; m < 360; m += 10) {
    const long = m % 30 === 0;
    const [x0, y0] = at(m, R), [x1, y1] = at(m, R - (long ? 8 : 4));
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  }
  g.fillStyle = '#8fa6bb'; g.font = '8px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Arial, sans-serif';
  for (let m = 0; m < 360; m += 30) {
    const [lx, ly] = at(m, R - 16);
    g.fillText(m === 0 ? 'N' : String(m / 10).padStart(2, '0'), lx, ly);
  }

  // ── 홀딩 패턴 ──
  // 픽스에서 본 방위·거리로 놓는다. 부채꼴·눈금·기준선과 같은 at() 을 쓰므로
  // 인바운드 레그가 기준선 위에 정확히 얹힌다. (종전에는 좌표 오프셋을 편차만큼
  // 직접 돌렸는데 방향이 반대라 패턴만 18° 어긋나 있었다 — 각도 변환을 두 벌
  // 두면 이런 일이 난다)
  const pts = holdPatternLatLngs(T.fix, { dir: T.right ? 'R' : 'L', crs: T.crs,
                                          legType: T.legType, legVal: T.legVal });
  const pol = pts.map(p => ({ m: toMag(bearing(T.fix.lat, T.fix.lon, p[0], p[1])),
                              d: distance(T.fix.lat, T.fix.lon, p[0], p[1]) }));
  let ext = 0.5;
  pol.forEach(q => { ext = Math.max(ext, q.d); });
  const pxPerNM = (R * 0.62) / ext;
  g.beginPath();
  pol.forEach((q, i) => {
    const [x, y] = at(q.m, q.d * pxPerNM);
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  });
  g.strokeStyle = '#d0d6dd'; g.lineWidth = 1.6; g.stroke();

  // ── 인바운드 코스 기준선 ──
  // 구역은 이 선에서 각도를 재어 나눈다. 종전에는 픽스로 들어오는 쪽(반대편)
  // 반쪽만 그려서, 정작 평행·눈물방울을 가르는 연장선 쪽에는 아무 선이 없었다.
  // 눈에 띄는 선이 기준이 아닌 쪽에 있으니 거꾸로 읽기 딱 좋았다.
  // 지도의 홀딩 인바운드 연장선처럼 픽스를 지나 반대편까지 긋는다.
  const inbM = toMag(T.crs);
  const [hx, hy] = at(normA(inbM + 180), R);   // 인바운드 레그가 들어오는 쪽
  const [ex, ey] = at(inbM, R);                // 픽스 너머 — 연장선
  g.strokeStyle = '#ffd54f'; g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(hx, hy); g.lineTo(cx, cy); g.stroke();
  g.setLineDash([5, 4]);
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(ex, ey); g.stroke();
  g.setLineDash([]);
  // 픽스로 향하는 방향 화살표 — 어느 쪽이 인바운드인지 선만으로는 모른다
  const [px, py] = at(normA(inbM + 180), R * 0.45);
  g.save(); g.translate(px, py); g.rotate(inbM * D2R);
  g.fillStyle = '#ffd54f';
  g.beginPath(); g.moveTo(0, -6); g.lineTo(4, 4); g.lineTo(-4, 4); g.closePath(); g.fill();
  g.restore();
  // 기준선 각도 — 연장선 끝에 적는다(구역 경계가 이 각도다)
  g.font = 'bold 8px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // 항공기가 연장선 위로 들어오면 글자와 겹치므로 선에서 살짝 비켜 놓는다
  const [qx0, qy0] = at(inbM, R * 0.86);
  const qx = qx0 + 9 * Math.sin((inbM + 90) * D2R), qy = qy0 - 9 * Math.cos((inbM + 90) * D2R);
  g.lineWidth = 3; g.strokeStyle = 'rgba(6,10,14,0.85)';
  g.strokeText(fmtA(inbM), qx, qy);
  g.fillStyle = '#ffd54f'; g.fillText(fmtA(inbM), qx, qy);

  // ── 픽스 ──
  g.fillStyle = '#fff';
  g.beginPath(); g.arc(cx, cy, 3, 0, 2 * Math.PI); g.fill();

  // ── 항공기 — 픽스에서 본 실제 방위·거리에 놓는다 ──
  const brgT = bearing(T.fix.lat, T.fix.lon, S.lat, S.lon);   // 픽스 → 항공기
  const dist = distance(S.lat, S.lon, T.fix.lat, T.fix.lon);
  const apprT = normA(brgT + 180);                            // 픽스로 향하는 접근방향
  const entry = _holdEntryType(apprT, T.crs, T.right);
  const rAc = Math.min(R * 0.9, Math.max(6, dist * pxPerNM));
  const [ax, ay] = at(toMag(brgT), rAc);
  g.save();
  g.translate(ax, ay); g.rotate(toMag(apprT) * D2R);
  g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath();
  g.fill(); g.stroke();
  g.restore();
  // 접근방향 화살(항공기 → 픽스)
  const ec = HOLD_ENTRY_COLOR[entry];
  g.strokeStyle = ec ? ec.line : '#fff'; g.lineWidth = 2;
  g.setLineDash([4, 3]);
  g.beginPath(); g.moveTo(ax, ay); g.lineTo(cx, cy); g.stroke();
  g.setLineDash([]);

  // ── 글자 ──
  if (fixEl) fixEl.textContent = (T.fix.ident || 'WPT');
  if (info) {
    const outHdg = fmtA(toMag(normA(T.crs + 180)));
    const inHdg  = fmtA(toMag(T.crs));
    const leg = T.legType === 'DIST' ? T.legVal + ' NM'
              : (T.legVal >= 60 ? (T.legVal / 60) + ':' + String(T.legVal % 60).padStart(2, '0')
                                : T.legVal + 's');
    info.innerHTML =
      `<div style="color:${ec ? ec.line : '#fff'};font-weight:bold;font-size:12px;">` +
      `${ec ? ec.label : entry} <span style="font-size:var(--fs-xs);">${ec ? ec.ko : ''} 진입</span></div>` +
      `픽스 기준 <b>${fmtA(toMag(brgT))}°M</b> 에서 접근 · <b>${uDist(dist)}</b><br>` +
      `<span style="color:var(--c-text-3);">기수 ${fmtA(toMag(apprT))}°</span> · ` +
      `인바운드 <b>${fmtA(inbM)}°M</b> · ${T.right ? '우선회' : '좌선회'} · 레그 ${leg}<br>` +
      `<span style="color:var(--c-text-3);">바람 보정 기수 — 인바운드 ${inHdg}° / 아웃바운드 ${outHdg}°</span>`;
  }
}

// HOLD 버튼 — 진입 판정 레이어 표시/숨김
function toggleHoldEntry() {
  const wrap = document.getElementById('map-wrap');
  if (!wrap) return;
  if (!holdEntryOn && !_holdEntryTarget()) {
    uiToast('설정된 홀딩이 없습니다 — FPL 에서 웨이포인트를 골라 HOLD 를 넣어 주세요.', 'warn');
    return;
  }
  holdEntryOn = wrap.classList.toggle('hold-entry-on');
  const b = document.getElementById('map-hold-btn');
  if (b) b.classList.toggle('active', holdEntryOn);
  if (holdEntryOn) { try { drawHoldEntry(); } catch (e) { _swallow(e); } }
}

// 항공기가 움직이는 동안 계속 다시 그린다(꺼져 있으면 첫 줄에서 곧장 빠진다)
appEvery('holdEntry', 500, drawHoldEntry, { visual: true });

// 좌표 체계(설정 — 도 · 도분 · 도분초 · MGRS)를 바꾸면 지도 아래 좌표 줄을 곧장 다시 쓴다
appOn('coord:changed', () => { try { updateCenterCoord(); } catch (e) { _swallow(e); } });
