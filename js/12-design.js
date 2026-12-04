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
function _drAlertTick() {
  const el = document.getElementById('dr-alert');
  if (!el) return;
  let cls = '', txt = '';
  try {
    if (typeof drLost !== 'undefined' && drLost) { cls = 'lost'; txt = '위치 상실 — 표시 위치를 믿지 마십시오'; }
    else if (typeof drActive !== 'undefined' && drActive) {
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
function mapStatusHtml() {
  const out = [];
  try {
    if (typeof gpsMode === 'undefined' || !gpsMode) out.push(_stChip('dim', '📡 GPS 꺼짐', 'GPS 를 켜지 않았습니다'));
    else if (!lastGpsMs) out.push(_stChip('warn', '📡 찾는 중', '첫 위치를 기다리는 중'));
    else if (Date.now() - lastGpsMs > 8000) out.push(_stChip('warn', '📡 두절', 'GPS 신호가 끊겼습니다'));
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
    if (typeof voiceEnabled === 'function') out.push(_stChip(voiceEnabled() ? '' : 'dim', voiceEnabled() ? '🔊' : '🔇', '음성 알림 켜기/끄기', 'voiceToggle'));
    // 뒤 파일이 보태는 칩(MSA · 공역 주파수 · 바람 추정 …)
    appCollect('status:chips').forEach(h => out.push(h));
  } catch (e) { _swallow(e); }
  return out.join('');
}
let _mapStatusLast = '';
function _mapStatusTick() {
  const el = document.getElementById('map-status');
  if (!el) return;
  // 넘치면 중요한 몇 개만 남기고 접는다(13-polish.js mapStatusCompact — 폰 3개 · 넓은 화면 6개)
  const wrap = document.getElementById('map-wrap');
  let h = mapStatusHtml();
  if (typeof mapStatusCompact === 'function') h = mapStatusCompact(h, wrap && wrap.clientWidth >= 700 ? 6 : 3);
  if (typeof iconize === 'function') h = iconize(h);   // 이모지 → 한 벌의 선 아이콘(00-icons.js)
  if (h !== _mapStatusLast) { _mapStatusLast = h; el.innerHTML = h; }
  // 칩이 두 줄이 되면 경보 띠를 그 아래로 내린다
  try {
    const al = document.getElementById('alert-stack');
    // 화면 좌표로 재고, 글자 배율(zoom)만큼 나눠 경보 띠 자신의 좌표로 바꾼다
    if (al && wrap) {
      const W = wrap.getBoundingClientRect(), r = el.getBoundingClientRect();
      const z = parseFloat(getComputedStyle(al).zoom) || 1;
      const top = Math.round(Math.max(40, r.bottom - W.top + 6) / z) + 'px';
      if (al.style.top !== top) al.style.top = top;
    }
  } catch (e) { _swallow(e); }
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
// 지도가 지금 몇 도 돌아가 있는가(HDG↑ 에서 #map 을 돌린다)
function mapRotationDeg() {
  try {
    const tr = getComputedStyle(document.getElementById('map')).transform;
    if (!tr || tr === 'none') return 0;
    const m = tr.match(/matrix\(([^)]+)\)/);
    if (!m) return 0;
    const [a, b] = m[1].split(',').map(Number);
    return Math.atan2(b, a) * 180 / Math.PI;
  } catch (e) { return 0; }
}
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
function _mapNorthRender() {
  const el = document.getElementById('map-north');
  if (!el) return;
  const on = typeof mapHdgUp !== 'undefined' && mapHdgUp;
  el.classList.toggle('on', on);
  if (on) el.querySelector('.nr-rose').style.transform = `rotate(${mapRotationDeg().toFixed(1)}deg)`;
  _popupUpright();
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
  leafMap.on('zoomend moveend resize', () => { try { _mapScaleRender(); } catch (e) { _swallow(e); } });
  setTimeout(() => { try { _mapScaleRender(); } catch (e) { _swallow(e); } }, 200);
})();
appEvery('drAlert', 1000, _drAlertTick, { visual: true });
appEvery('mapStatus', 1000, _mapStatusTick, { visual: true });
appEvery('mapNorth', 300, _mapNorthRender, { visual: true });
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
leafMap.on('zoomend moveend resize layeradd', mapDeclutterSoon);

// ── 버튼 줄의 '레이어' 묶음 ─────────────────────────────────────────
// WIND · NOTAM · INFO(픽스 · 항로 · 공역)를 '레이어' 하나로 접어 둔다.
// 누르면 그 자리에서 펼쳐진다(하위 창은 종전처럼 자기 버튼에서 가지를 뻗는다).
// 켜 둔 레이어가 있으면 '레이어' 단추에 그 수를 띄운다.
const LYR_IDS = ['wind-btn', 'notam-btn', 'awy-btn'];
let lyrGroupOpen = false;
try { lyrGroupOpen = localStorage.getItem('lyrGroupOpen') === '1'; } catch (e) { _swallow(e); }
function _lyrRender() {
  const g = document.getElementById('lyr-group'), b = document.getElementById('lyr-btn');
  if (!g || !b) return;
  g.classList.toggle('open', lyrGroupOpen);
  const on = LYR_IDS.filter(id => { const x = document.getElementById(id); return x && (x.classList.contains('active') || x.classList.contains('branch-open')); }).length
    + (document.querySelector('#ds-obst-btn.on') ? 1 : 0);   // Obstacle(18-design)
  b.classList.toggle('active', on > 0);
  b.innerHTML = `${typeof icon === 'function' ? icon('layers') : ''}<span>레이어 ${lyrGroupOpen ? '▴' : '▾'}</span>${on ? `<span class="lyr-n">${on}</span>` : ''}`;
}
function toggleLayerGroup(force) {
  lyrGroupOpen = (typeof force === 'boolean') ? force : !lyrGroupOpen;
  try { localStorage.setItem('lyrGroupOpen', lyrGroupOpen ? '1' : '0'); } catch (e) { _swallow(e); }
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
