// ══════════════════════════════════════════════════════════════════
//  12-design — 지도 화면 다듬기
//    · 경보 띠 한 자리(#alert-stack)       · 상태 칩(GPS · REC · 오프라인 · 음성)
//    · 축척 막대 · 북쪽 화살표(HDG↑)        · 설명창이 버튼 줄·좌표창을 비켜 열리게
//    · 지도 이름표 겹침 숨기기              · 버튼 줄의 '레이어' 묶음
// ══════════════════════════════════════════════════════════════════

// ── 경보 띠 — 지형 · 공역 · DR · VNAV 를 한 곳에, 위험한 것이 위로 ──────────
// 종전에는 셋이 각자 46·78·110px 에 떠서, 하나만 떠도 자리가 들쭉날쭉했다.
// 색은 위험도로만 쓴다: 빨강(지형·공역 진입·위치 상실) > 주황(공역 접근·DR) > 청록(VNAV).
(function alertStackInit() {
  const wrap = document.getElementById('map-wrap');
  if (!wrap) return;
  const st = document.createElement('div');
  st.id = 'alert-stack';
  st.setAttribute('role', 'alert');
  ['terrain-alert', 'aspc-alert', 'dr-alert', 'vnav-alert'].forEach(id => {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('div'); el.id = id; }
    st.appendChild(el);
  });
  wrap.appendChild(st);
})();
// ── GPS 상태 하나 — 상태 칩 · DR 경보 · 숫자 흐림(17-ux) · PFD 맨 윗줄이 함께 쓴다 ──
// gpsFixState: 수신기만 본 상태(off · search · stale · ok) — 상태 칩
// gpsState:    DR 을 얹은 상태(lost · dr 가 먼저) — 경보 · 흐림
function gpsFixState() {   // GPS_FRESH_MS — 01-events
  try {
    if (typeof gpsMode === 'undefined' || !gpsMode) return 'off';
    if (!lastGpsMs) return 'search';
    return Date.now() - lastGpsMs > GPS_FRESH_MS ? 'stale' : 'ok';
  } catch (e) { return 'ok'; }
}
function gpsState(fix) {
  try {
    if (typeof drLost !== 'undefined' && drLost) return 'lost';
    if (typeof drActive !== 'undefined' && drActive) return 'dr';
  } catch (e) { _swallow(e); }
  return fix || gpsFixState();
}
function _drAlertTick(g) {
  const el = document.getElementById('dr-alert');
  if (!el) return;
  g = g || gpsState();
  let cls = '', txt = '';
  try {
    if (g === 'lost') { cls = 'lost'; txt = '위치 상실 — 표시 위치를 믿지 마십시오'; }
    else if (g === 'dr') {
      const s = Math.round((Date.now() - lastGpsMs) / 1000);
      cls = 'dr'; txt = `GPS 두절 · 추측항법 ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
  } catch (e) { _swallow(e); }
  if (el.className !== cls) el.className = cls;
  if (el.textContent !== txt) el.textContent = txt;
}

// ── 상태 칩 — 지도 오른쪽 위 한 줄 ─────────────────────────────────
// GPS 정확도 · 녹화 · 오프라인 · 음성 알림이 흩어져 있거나 아예 안 보였다.
function _stChip(cls, txt, title, act) {
  return `<span class="st-chip ${cls}"${title ? ` title="${title}"` : ''}${act ? ` data-act="${act}"` : ''}>${txt}</span>`;
}
function mapStatusHtml(fix) {
  const out = [];
  try {
    fix = fix || gpsFixState();
    if (fix === 'off') out.push(_stChip('dim', '📡 GPS 꺼짐', 'GPS 를 켜지 않았습니다'));
    else if (fix === 'search') out.push(_stChip('warn', '📡 찾는 중', '첫 위치를 기다리는 중'));
    else if (fix === 'stale') out.push(_stChip('warn', '📡 두절', 'GPS 신호가 끊겼습니다'));
    else {
      const acc = (typeof _gpsLastAcc !== 'undefined' && _gpsLastAcc != null) ? Math.round(_gpsLastAcc) : null;
      out.push(_stChip(acc == null || acc <= 20 ? 'ok' : acc <= 50 ? '' : 'warn', acc == null ? '📡 GPS' : `📡 ±${acc}m`, 'GPS 위치 정확도'));
    }
    if (typeof _trkRec !== 'undefined' && _trkRec) {
      const t0 = _trkPts && _trkPts.length ? _trkPts[0].t : Date.now();
      const s = Math.max(0, Math.round((Date.now() - t0) / 1000));
      const hms = s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      out.push(_stChip('rec', `● REC ${hms}`, '항적 녹화 중'));
    }
    if (navigator.onLine === false) out.push(_stChip('warn', '⚡ 오프라인', '인터넷이 끊겼습니다 — 저장된 지도만 보입니다'));
    if (typeof sunChipHtml === 'function') { const s = sunChipHtml(); if (s) out.push(s); }
    out.push(_stChip(voiceEnabled() ? '' : 'dim', voiceEnabled() ? '🔊' : '🔇', '음성 알림 켜기/끄기', 'voiceToggle'));
    // 뒤 파일이 보태는 칩(MSA · 공역 주파수 · 바람 추정 …)
    appCollect('status:chips').forEach(h => out.push(h));
  } catch (e) { _swallow(e); }
  return out.join('');
}
let _mapStatusLast = '';
// 지도 폭(칩을 몇 개 보일지) — 크기가 바뀔 때 ResizeObserver 가 알려 준다(매초 재지 않는다)
let _mapWrapW = 0, _mapStatusRO = null;
function _mapStatusTick(g) {
  const el = document.getElementById('map-status');
  if (!el) return;
  // 넘치면 중요한 몇 개만 남기고 접는다(13-polish.js mapStatusCompact — 폰 3개 · 넓은 화면 6개)
  const wrap = document.getElementById('map-wrap');
  if (!_mapStatusRO) _alertStackWatchSize(wrap, el);
  const w = _mapWrapW || (wrap ? wrap.clientWidth : 0);
  let h = mapStatusHtml(g && g.fix);
  if (typeof mapStatusCompact === 'function') h = mapStatusCompact(h, w >= 700 ? 6 : 3);
  h = iconize(h);   // 이모지 → 한 벌의 선 아이콘(00-icons.js)
  if (h !== _mapStatusLast) { _mapStatusLast = h; el.innerHTML = h; }
}
// 칩이 두 줄이 되면 경보 띠를 그 아래로 내린다 — 칩 줄 · 지도 · 정보 줄의 크기가 바뀔 때만 잰다.
// (ResizeObserver 는 배치가 끝난 뒤 불려 재도 다시 배치하지 않는다 — 종전에는 매초 강제로 쟀다)
function alertStackPlace() {
  const el = document.getElementById('map-status'), al = document.getElementById('alert-stack'), wrap = document.getElementById('map-wrap');
  if (!el || !al || !wrap) return;
  // 화면 좌표로 재고, 글자 배율(zoom)만큼 나눠 경보 띠 자신의 좌표로 바꾼다
  const W = wrap.getBoundingClientRect(), r = el.getBoundingClientRect();
  if (!W.width) return;                                   // 지도가 안 보인다 — 다시 보이면 크기가 바뀌어 불린다
  const z = parseFloat(getComputedStyle(al).zoom) || 1;
  const top = Math.round(Math.max(40, r.bottom - W.top + 6) / z) + 'px';
  if (al.style.top !== top) al.style.top = top;
}
function _alertStackWatchSize(wrap, el) {
  try {
    _mapStatusRO = new ResizeObserver(es => {
      es.forEach(e => { if (e.target === wrap) _mapWrapW = Math.round(e.contentRect.width); });
      try { alertStackPlace(); } catch (er) { _swallow(er); }
    });
    [wrap, el, document.getElementById('map-databar')].forEach(x => { if (x) _mapStatusRO.observe(x); });
  } catch (e) { _mapStatusRO = { none: true }; _swallow(e); }
}

// ── 지도 화면의 1초 일 하나 ──────────────────────────────────────────
// DR 경보 · 상태 칩 · 숫자 흐림 · 정보 줄 · 아래 띠 · 버튼 줄이 저마다 1초 일이었고, GPS 상태도
// 세 곳에서 따로 셈했다. 한 일에서 GPS 상태를 한 번 셈해 차례로 그린다.
// 뒤 파일은 appOn('map:tick', fn(g)) 로 붙는다 — g = { fix, st }(gpsFixState · gpsState).
// 지도가 보이지 않으면(PFD · CDU · PLAN 한 창) 그리기는 쉰다 — 다시 보이면 곧장 그린다.
// DR 경보는 경보 기록(13-polish)에 남아야 하니 늘 고친다.
function mapShown() {
  try { return splitActive() ? _splitLeft === 'map' : (_soloCurrent || 'map') === 'map'; } catch (e) { return true; }
}
function mapTick() {
  const fix = gpsFixState(), g = { fix, st: gpsState(fix) };
  _drAlertTick(g.st);
  if (!mapShown()) return;
  _mapStatusTick(g);
  appEmit('map:tick', g);
}

// ── 축척 막대 · 북쪽 화살표 ─────────────────────────────────────────
const SCALE_STEPS_NM = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];
const SCALE_STEPS_KM = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
const SCALE_MAX_PX = 96;
// 지금 축척에서 막대 하나 — { px, label }
function mapScaleBar() {
  const sz = leafMap.getSize();
  if (!sz.x || !sz.y) return null;
  const y = sz.y / 2, x0 = sz.x / 2 - 50, x1 = sz.x / 2 + 50;
  const m = leafMap.distance(leafMap.containerPointToLatLng([x0, y]), leafMap.containerPointToLatLng([x1, y])) / 100;  // m/px
  if (!(m > 0)) return null;
  const km = typeof unitDist !== 'undefined' && unitDist === 'km';
  const unitM = km ? 1000 : 1852;
  const steps = km ? SCALE_STEPS_KM : SCALE_STEPS_NM;
  let pick = steps[0];
  steps.forEach(v => { if (v * unitM / m <= SCALE_MAX_PX) pick = v; });
  return { px: Math.round(pick * unitM / m), label: `${pick} ${km ? 'km' : 'NM'}` };
}
function _mapScaleRender() {
  const el = document.getElementById('map-scale');
  if (!el) return;
  const s = mapScaleBar();
  if (!s) return;
  el.querySelector('.sc-bar').style.width = s.px + 'px';
  el.querySelector('.sc-lbl').textContent = s.label;
}
// 지도가 지금 몇 도 돌아가 있는가(HDG↑ 에서 #map 을 돌린다) — 돌릴 때 적어 둔 값
function mapRotationDeg() { return (typeof mapHdgUp !== 'undefined' && mapHdgUp) ? _mapRotDeg : 0; }
// HDG↑ 에서는 지도째 돌아가 설명창도 비스듬히 누웠다 — 창만 거꾸로 돌려 바로 세운다.
// 꼭지(가리키는 자리)를 축으로 돌리므로 창은 그 자리에 붙은 채 똑바로 선다.
function _popupUpright() {
  const deg = (typeof mapHdgUp !== 'undefined' && mapHdgUp) ? -mapRotationDeg() : 0;
  document.querySelectorAll('#map .leaflet-popup').forEach(p => {
    const w = p.querySelector('.leaflet-popup-content-wrapper'), tip = p.querySelector('.leaflet-popup-tip-container');
    if (!w) return;
    w.style.transformOrigin = '50% calc(100% + 20px)';
    w.style.transform = Math.abs(deg) > 0.5 ? `rotate(${deg.toFixed(1)}deg)` : '';
    if (tip) tip.style.visibility = Math.abs(deg) > 0.5 ? 'hidden' : '';
  });
}
leafMap.on('popupopen', () => { try { _popupUpright(); } catch (e) { _swallow(e); } });
// 북쪽 화살표 — 지도가 돌 때(map:rotate)만 고친다. 0.1° 아래 차이는 건너뛴다(같은 글이면 다시 쓰지 않는다)
let _mnLast = '';
function _mapNorthRender() {
  const el = document.getElementById('map-north');
  if (!el) return;
  const on = typeof mapHdgUp !== 'undefined' && mapHdgUp, deg = mapRotationDeg().toFixed(1), k = on + deg;
  if (k === _mnLast) return;
  _mnLast = k;
  el.classList.toggle('on', on);
  if (on) el.querySelector('.nr-rose').style.transform = `rotate(${deg}deg)`;
  if (document.querySelector('#map .leaflet-popup')) _popupUpright();
}

(function mapChromeInit() {
  const wrap = document.getElementById('map-wrap');
  if (!wrap) return;
  const stat = document.createElement('div');
  stat.id = 'map-status';
  wrap.appendChild(stat);
  const sc = document.createElement('div');
  sc.id = 'map-scale';
  sc.innerHTML = '<div class="sc-lbl"></div><div class="sc-bar"></div>';
  wrap.appendChild(sc);
  const nr = document.createElement('div');
  nr.id = 'map-north';
  nr.title = '북쪽 — 누르면 북쪽 위(N↑)로';
  nr.setAttribute('data-act', 'toggleMapOrient');
  nr.innerHTML = '<div class="nr-rose"><svg width="30" height="30" viewBox="0 0 30 30"><polygon points="15,3 19.5,15 15,13 10.5,15" fill="#ff5252"/>' +
    '<polygon points="15,27 19.5,15 15,17 10.5,15" fill="#cfd8dc"/></svg>' +
    '<span class="nr-n">N</span></div>';
  wrap.appendChild(nr);
  appOn('map:view', _mapScaleRender);
  setTimeout(() => { try { _mapScaleRender(); } catch (e) { _swallow(e); } }, 200);
})();
appEvery('mapStatus', 1000, mapTick, { visual: true });
appOn('screen:changed', () => { if (mapShown()) mapTick(); });
appOn('map:rotate', _mapNorthRender);
window.addEventListener('online', () => { try { _mapStatusTick(); } catch (e) { _swallow(e); } });
window.addEventListener('offline', () => { try { _mapStatusTick(); } catch (e) { _swallow(e); } });

// ── 설명창 — 버튼 줄·좌표창 밑에 깔리지 않게 비켜서 연다 ──────────────
// 설명창은 지도 안에서 열리는데 왼쪽 버튼 줄(61px)·오른쪽 아래 좌표창은 지도 위에
// 떠 있다. 열 때 지도를 그만큼 밀어 창이 그 바깥에 오게 한다(Leaflet autoPan).
try {
  L.Popup.prototype.options.autoPanPaddingTopLeft = L.point(84, 112);   // 위 정보 줄(44px) + 상태 칩
  L.Popup.prototype.options.autoPanPaddingBottomRight = L.point(12, 56);
} catch (e) { _swallow(e); }

// ── 지도 이름표 겹침 숨기기 ─────────────────────────────────────────
// 줌을 빼면 NDB·VOR·픽스 이름표가 서로 겹쳐 아무것도 읽히지 않았다. 겹치면
// 중요한 것(비행계획 지점 > 내 포인트 > 공항 > VOR·LOC > NDB > 픽스)만 남기고 나머지는 숨긴다.
// 기호는 그대로 두고 글자만 숨긴다 — 확대하면 다시 나온다.
const LBL_PRIO = [['.wp-lbl', 6], ['.tp-lbl', 5], ['.apt-lbl', 4], ['.vor-lbl', 3], ['.rwy-num', 2], ['.ndb-lbl', 2], ['.fix-lbl', 1]];
function mapDeclutter() {
  const mapEl = document.getElementById('map');
  if (!mapEl || !mapEl.offsetWidth) return { shown: 0, hidden: 0 };
  const W = document.getElementById('map-wrap').getBoundingClientRect();
  const items = [];
  LBL_PRIO.forEach(([sel, p]) => mapEl.querySelectorAll(sel).forEach(el => {
    el.style.visibility = '';
    const r = el.getBoundingClientRect();
    if (!r.width || r.right < W.left || r.left > W.right || r.bottom < W.top || r.top > W.bottom) return;
    items.push({ el, p, r });
  }));
  items.sort((a, b) => b.p - a.p);
  const kept = [];
  let hidden = 0;
  const PAD = 2;
  items.forEach(it => {
    const r = it.r;
    const hit = kept.some(k => r.left < k.right + PAD && r.right + PAD > k.left && r.top < k.bottom + PAD && r.bottom + PAD > k.top);
    if (hit) { it.el.style.visibility = 'hidden'; hidden++; }
    else kept.push(r);
  });
  return { shown: kept.length, hidden };
}
let _dcT = null;
function mapDeclutterSoon() { clearTimeout(_dcT); _dcT = setTimeout(() => { try { mapDeclutter(); } catch (e) { _swallow(e); } }, 120); }
appOn('map:view', mapDeclutterSoon); leafMap.on('layeradd', mapDeclutterSoon);

// ── 버튼 줄의 '레이어' 묶음 ─────────────────────────────────────────
// WIND · NOTAM · INFO(픽스 · 항로 · 공역)를 '레이어' 하나로 접어 둔다.
// 누르면 그 자리에서 펼쳐진다(하위 창은 종전처럼 자기 버튼에서 가지를 뻗는다).
// 켜 둔 레이어가 있으면 '레이어' 단추에 그 수를 띄운다.
const LYR_IDS = ['wind-btn', 'notam-btn', 'awy-btn'];
let lyrGroupOpen = false;
try { lyrGroupOpen = appStore.flag('lyrGroupOpen', false); } catch (e) { _swallow(e); }
function _lyrRender() {
  const g = document.getElementById('lyr-group'), b = document.getElementById('lyr-btn');
  if (!g || !b) return;
  g.classList.toggle('open', lyrGroupOpen);
  const on = LYR_IDS.filter(id => { const x = document.getElementById(id); return x && (x.classList.contains('active') || x.classList.contains('branch-open')); }).length
    + (document.querySelector('#ds-obst-btn.on') ? 1 : 0);   // Obstacle(18-design)
  b.classList.toggle('active', on > 0);
  b.innerHTML = `${icon('layers')}<span>레이어 ${lyrGroupOpen ? '▴' : '▾'}</span>${on ? `<span class="lyr-n">${on}</span>` : ''}`;
}
function toggleLayerGroup(force) {
  lyrGroupOpen = (typeof force === 'boolean') ? force : !lyrGroupOpen;
  appStore.setFlag('lyrGroupOpen', lyrGroupOpen);
  _lyrRender();
}
(function lyrInit() {
  const bar = document.getElementById('map-top-bar');
  if (!bar) return;
  const btn = document.createElement('button');
  btn.id = 'lyr-btn';
  btn.setAttribute('data-act', 'toggleLayerGroup');
  btn.title = '지도 레이어(바람 · NOTAM · INFO · Obstacle)';
  const g = document.createElement('div');
  g.id = 'lyr-group';
  const first = document.getElementById(LYR_IDS[0]);
  bar.insertBefore(btn, first);
  bar.insertBefore(g, first);
  LYR_IDS.forEach(id => { const x = document.getElementById(id); if (x) g.appendChild(x); });
  // 레이어 단추들의 켜짐 표시가 바뀌면 숫자도 바꾼다
  try {
    const mo = new MutationObserver(() => _lyrRender());
    LYR_IDS.forEach(id => { const x = document.getElementById(id); if (x) mo.observe(x, { attributes: true, attributeFilter: ['class'] }); });
  } catch (e) { _swallow(e); }
  _lyrRender();
})();
// 지도의 공항을 눌러 WX 를 여는 것처럼 단추를 거치지 않고 하위 창이 열리면,
// 그 단추가 접힌 묶음 안에 있어 창이 붙을 데가 없다 — 그때는 묶음을 먼저 편다.
appOn('panel:opening', panelId => {
  if (lyrGroupOpen) return;
  const pair = MAP_PANELS.find(p => p[0] === panelId);
  if (pair && LYR_IDS.includes(pair[1])) toggleLayerGroup(true);
});

// 버튼 줄을 접으면 레이어 묶음도 접어 둔다(다시 펴면 짧은 줄로 돌아온다).
// 접기 단추는 액션 표(APP_ACT)에 함수째 등록돼 있어 감쌀 수 없다 — 줄의 class 를 지켜본다.
(function lyrWatchRail() {
  const rail = document.getElementById('map-lsk');
  if (!rail) return;
  try {
    new MutationObserver(() => {
      if (rail.classList.contains('collapsed') && lyrGroupOpen) toggleLayerGroup(false);
    }).observe(rail, { attributes: true, attributeFilter: ['class'] });
  } catch (e) { _swallow(e); }
})();

// CDU·PLAN 화면이 바뀔 때(제목이 바뀔 때)만 살짝 떠오르게 — 같은 화면을 다시 그릴 때는 그대로
(function screenFade() {
  [['modeTitle', 'mainContentArea'], ['fp-mode-title', 'fp-content-area']].forEach(([tid, aid]) => {
    const t = document.getElementById(tid), a = document.getElementById(aid);
    if (!t || !a) return;
    let last = t.textContent;
    try {
      new MutationObserver(() => {
        if (t.textContent === last) return;
        last = t.textContent;
        a.classList.remove('ui-fade'); void a.offsetWidth; a.classList.add('ui-fade');
      }).observe(t, { childList: true, characterData: true, subtree: true });
    } catch (e) { _swallow(e); }
  });
})();

appRegister({ toggleLayerGroup });
