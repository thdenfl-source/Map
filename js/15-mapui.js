// ══════════════════════════════════════════════════════════════════
//  15-mapui — 지도 화면의 정보 배치 · 조작 · 상황 맞춤
// ══════════════════════════════════════════════════════════════════
//   · 비행 단계(지상 · 순항 · 접근) — 정보 줄 칸과 화면을 단계에 맞춘다
//   · 상단 정보 줄 — GS · 고도 · TRK · 거리 · ETE … (칸을 길게 눌러 바꾼다)
//   · 아래 묶음(#map-dock) — 다음 지점 카드 + 좌표 한 줄
//   · 버튼 줄 '⋯ 더 보기' 서랍 · D→ 바로 가기 시트
//   · 아래에서 올라오는 시트(공통) — 지도 하위 창 · D→ · 경보 기록 · 칸 고르기
//   · 두 손가락 돌리기 → 진행 방향 위   · 글자 크기 배율   · 마지막 화면 되살리기
// 이 파일은 맨 마지막에 읽힌다 — 앞 파일의 함수·이벤트를 쓴다.

function _muGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
function _muSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { _swallow(e); } }
function _muAuto() { return !navigator.webdriver; }   // 자동 검사 중에는 저절로 화면을 바꾸지 않는다

// ── 경로 계산 몇 가지 ─────────────────────────────────────────────
function _muAwp() { return (S.awp >= 0 && S.awp < S.wps.length) ? S.wps[S.awp] : null; }
// 목적지까지 남은 길(활성 지점까지 + 그 뒤 구간들)
function routeRemainNM() {
  const w = _muAwp();
  if (!w) return null;
  let d = Number.isFinite(S.dtw) ? S.dtw : distance(S.lat, S.lon, w.lat, w.lon);
  for (let i = S.awp; i < S.wps.length - 1; i++) d += distance(S.wps[i].lat, S.wps[i].lon, S.wps[i + 1].lat, S.wps[i + 1].lon);
  return d;
}
// 걸리는 시간 — '7:05'(분:초) · '1:12h'
function fmtEteMin(nm, kt) {
  if (!(nm >= 0) || !(kt > 3)) return '--:--';
  const s = Math.round(nm / kt * 3600);
  if (s >= 3600) return `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}h`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function _hhmm(d, utc) { return utc ? `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}` : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }

// ══════════════════════════════════════════════════════════════════
//  비행 단계
// ══════════════════════════════════════════════════════════════════
//   gnd = 지상(대지속도 20kt 미만)   app = 접근(목적지까지 남은 길 8NM 이내)   cru = 그 밖의 비행
// 10초 동안 같은 단계여야 넘어간다(경계에서 오락가락하지 않게).
const PHASE_GND_KT = 20, PHASE_APP_NM = 8, PHASE_HOLD_MS = 10000;
const PHASE_NAME = { gnd: '지상', cru: '순항', app: '접근' }, PHASE_TAG = { gnd: 'GND', cru: 'CRZ', app: 'APP' };
let flightPhase = null, _phaseCand = null, _phaseCandAt = 0, phaseForce = false;
function phaseRaw() {
  if ((S.spd || 0) < PHASE_GND_KT) return 'gnd';
  const rem = routeRemainNM();
  return rem != null && rem <= PHASE_APP_NM ? 'app' : 'cru';
}
function phaseAutoOn() { return _muGet('phaseAuto', true) !== false; }
function phaseTick(now) {
  now = now || Date.now();
  const raw = phaseRaw();
  if (flightPhase == null) { flightPhase = raw; return; }
  if (raw === flightPhase) { _phaseCand = null; return; }
  if (raw !== _phaseCand) { _phaseCand = raw; _phaseCandAt = now; return; }
  if (now - _phaseCandAt < PHASE_HOLD_MS) return;
  const old = flightPhase;
  flightPhase = raw; _phaseCand = null;
  appEmit('phase:changed', raw, old);
}
// 단계가 바뀌면 화면을 맞춘다 — 실제 비행(GPS)일 때만, 끌 수 있다
appOn('phase:changed', (ph, old) => {
  try { databarRender(true); } catch (e) { _swallow(e); }
  if (!phaseAutoOn() || !(phaseForce || (_muAuto() && typeof gpsMode !== 'undefined' && gpsMode))) return;
  const split = typeof splitActive === 'function' && splitActive();
  const toMap = () => { if (!split && _soloCurrent !== 'map') { try { navGo('map'); } catch (e) { _swallow(e); } } };
  if (old === 'gnd' && ph !== 'gnd') {
    toMap();
    if (!followMode) { try { toggleFollow(); } catch (e) { _swallow(e); } }
    uiToast('이륙 — 지도와 정보 줄로');
  } else if (ph === 'app') {
    toMap();
    try { if (leafMap.getZoom() < 12) leafMap.setZoom(12, { animate: false }); } catch (e) { _swallow(e); }
    uiToast('접근 — 지도를 키웠습니다 · 정보 줄은 강하율 · 옆 벗어남');
  } else if (ph === 'gnd') {
    uiToast('착륙 — 수고하셨습니다');
  }
});
function phaseAutoToggle() {
  const on = !phaseAutoOn();
  _muSet('phaseAuto', on);
  uiToast(on ? '비행 단계에 따라 화면을 맞춥니다' : '비행 단계 자동 전환을 껐습니다');
  try { if (window.currentMode === 'SETTINGS') switchMode('SETTINGS'); } catch (e) { _swallow(e); }
}

// ══════════════════════════════════════════════════════════════════
//  상단 정보 줄
// ══════════════════════════════════════════════════════════════════
const DB_FIELDS = {
  GS:  { l: 'GS', d: '대지속도', v: () => uSpd(S.spd) },
  ALT: { l: 'ALT', d: '고도', v: () => uAlt(S.alt) },
  TRK: { l: 'TRK', d: '진행 방향(자북)', v: () => fmtA(toMag(S.hdg || 0)) + '°' },
  DTK: { l: 'DTK', d: '가야 할 방향(자북)', v: () => _muAwp() ? fmtA(toMag(S.crs || 0)) + '°' : '---' },
  BRG: { l: 'BRG', d: '다음 지점 방위(자북)', v: () => _muAwp() ? fmtA(toMag(S.brg || 0)) + '°' : '---' },
  DIS: { l: 'DIS', d: '다음 지점까지 거리', v: () => _muAwp() ? uDist(S.dtw) : '---' },
  ETE: { l: 'ETE', d: '다음 지점까지 시간', v: () => _muAwp() ? fmtEteMin(S.dtw, S.spd) : '--:--' },
  ETA: { l: 'ETA', d: '다음 지점 도착 시각', v: () => _muAwp() && S.spd > 3 ? _hhmm(new Date(Date.now() + S.dtw / S.spd * 3600e3)) : '--:--' },
  DST: { l: 'DEST', d: '목적지까지 남은 길', v: () => { const r = routeRemainNM(); return r == null ? '---' : uDist(r); } },
  DTE: { l: 'D·ETE', d: '목적지까지 시간', v: () => { const r = routeRemainNM(); return r == null ? '--:--' : fmtEteMin(r, S.spd); } },
  XTK: { l: 'XTK', d: '항로에서 벗어난 거리', v: () => _muAwp() ? uDist(Math.abs(S.xtk || 0), 2) : '---' },
  VS:  { l: 'VS', d: '승강률', v: () => `${Math.round((S.vs || 0) / 10) * 10} fpm` },
  LCL: { l: 'LCL', d: '지금 시각', v: () => _hhmm(new Date()) },
  UTC: { l: 'UTC', d: '세계시', v: () => _hhmm(new Date(), true) + 'Z' },
};
const DB_DEFAULT = {
  gnd: ['GS', 'ALT', 'DIS', 'DST', 'LCL', 'UTC'],
  cru: ['GS', 'ALT', 'TRK', 'DIS', 'ETE', 'ETA'],
  app: ['GS', 'ALT', 'VS', 'DIS', 'XTK', 'ETE'],
};
function databarSets() {
  const s = _muGet('dbFields', null) || {};
  const out = {};
  Object.keys(DB_DEFAULT).forEach(ph => {
    const a = Array.isArray(s[ph]) ? s[ph].filter(k => DB_FIELDS[k]) : [];
    out[ph] = a.length === 6 ? a : DB_DEFAULT[ph].slice();
  });
  return out;
}
function databarCount() {
  const w = (document.getElementById('map-wrap') || {}).clientWidth || 0;
  return w < 480 ? 4 : w < 760 ? 5 : 6;
}
// '82 kt' → 큰 숫자 + 작은 단위
function _dbVal(s) {
  const m = String(s).match(/^(.*?)\s*(kt|km\/h|ft|m|NM|km|fpm|h|Z)$/);
  return m ? `${escHtml(m[1])}<small>${m[2]}</small>` : escHtml(s);
}
let _dbLast = '';
function databarHtml() {
  const ph = flightPhase || 'gnd';
  const keys = databarSets()[ph].slice(0, databarCount());
  return `<span class="db-ph ${ph}" data-act="dbPhaseInfo" title="비행 단계 — 누르면 설명"><b>${PHASE_TAG[ph]}</b><small>${PHASE_NAME[ph]}</small></span>` +
    keys.map((k, i) => {
      const f = DB_FIELDS[k];
      let v = '---'; try { v = f.v(); } catch (e) { _swallow(e); }
      return `<div class="db-cell" data-slot="${i}" title="${f.d} — 길게 눌러 바꾸기"><span class="db-l">${f.l}</span><span class="db-v">${_dbVal(v)}</span></div>`;
    }).join('');
}
function databarRender(force) {
  const el = document.getElementById('map-databar');
  if (!el) return;
  const h = databarHtml();
  if (force || h !== _dbLast) { _dbLast = h; el.innerHTML = h; }
}
function dbPhaseInfo() {
  const ph = flightPhase || 'gnd';
  const next = { gnd: `지상속도 ${PHASE_GND_KT}kt 를 넘으면 '순항'`, cru: `목적지 ${PHASE_APP_NM}NM 안으로 들어오면 '접근'`, app: `속도가 ${PHASE_GND_KT}kt 아래로 줄면 '지상'` }[ph];
  uiToast(`비행 단계: ${PHASE_NAME[ph]}(${PHASE_TAG[ph]}) — ${next}. 위 정보 칸은 단계마다 따로 고릅니다(칸을 길게 누르기)${phaseAutoOn() ? ' · 단계가 바뀌면 화면도 맞춥니다' : ''}`);
}
// 칸 고르기 — 길게 누른 칸 자리에 무엇을 둘지
let _dbPickSlot = 0;
function databarPick(slot) {
  _dbPickSlot = slot;
  const ph = flightPhase || 'gnd', cur = databarSets()[ph][slot];
  uiSheetOpen('dbpick', `정보 줄 ${slot + 1}번째 칸 — ${PHASE_NAME[ph]}`,
    `<div class="sh-note">고른 칸은 지금 단계(${PHASE_NAME[ph]})에만 들어갑니다. 단계마다 따로 고를 수 있습니다.</div>` +
    `<div class="db-pick">${Object.keys(DB_FIELDS).map(k => `<div class="db-opt${k === cur ? ' on' : ''}" ${act('databarSet', k)}><b>${DB_FIELDS[k].l}</b><span>${DB_FIELDS[k].d}</span></div>`).join('')}</div>` +
    `<div class="ui-btns" style="margin-top:8px"><div class="ui-btn block sm" ${act('databarReset')}>이 단계 기본값으로</div></div>`);
}
function databarSet(k) {
  const ph = flightPhase || 'gnd', sets = databarSets();
  sets[ph][_dbPickSlot] = k;
  _muSet('dbFields', sets);
  uiSheetClose();
  databarRender(true);
}
function databarReset() {
  const ph = flightPhase || 'gnd', sets = databarSets();
  sets[ph] = DB_DEFAULT[ph].slice();
  _muSet('dbFields', sets);
  uiSheetClose();
  databarRender(true);
}
// 길게 누르기(0.55초) — 지도를 끄는 손짓과 겹치지 않게 10px 넘게 움직이면 그만둔다
function _longPress(el, sel, fn) {
  let t = 0, x0 = 0, y0 = 0, tgt = null;
  const stop = () => { clearTimeout(t); t = 0; tgt = null; };
  el.addEventListener('pointerdown', e => {
    tgt = e.target.closest(sel); if (!tgt) return;
    x0 = e.clientX; y0 = e.clientY;
    const hit = tgt;
    t = setTimeout(() => { t = 0; try { fn(hit); } catch (err) { _swallow(err); } }, 550);
  });
  el.addEventListener('pointermove', e => { if (t && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => el.addEventListener(n, stop));
  el.addEventListener('contextmenu', e => { if (e.target.closest(sel)) e.preventDefault(); });
}

// ══════════════════════════════════════════════════════════════════
//  아래 묶음 — 다음 지점 카드 + 좌표 한 줄
// ══════════════════════════════════════════════════════════════════
let _nwNextUntil = 0, _nwLast = '';
function nextWpHtml() {
  const w = _muAwp();
  let h = '';
  if (w) {
    const brg = fmtA(toMag(S.brg || bearing(S.lat, S.lon, w.lat, w.lon))) + '°';
    h += `<div class="nw-row"><span class="nw-ar">${icon('direct')}</span><b class="nw-id">${escHtml(w.ident || 'WPT')}</b>` +
      `<span class="nw-v">${uDistC(S.dtw)}</span><span class="nw-v">${fmtEteMin(S.dtw, S.spd)}</span><span class="nw-v">${brg}</span></div>`;
    const n = S.wps[S.awp + 1];
    if (n && Date.now() < _nwNextUntil) {
      const d = distance(w.lat, w.lon, n.lat, n.lon), b = fmtA(toMag(bearing(w.lat, w.lon, n.lat, n.lon)));
      h += `<div class="nw-next">이후 → <b>${escHtml(n.ident || 'WPT')}</b> ${b}° · ${uDistC(d)}</div>`;
    }
  }
  if ((flightPhase || 'gnd') === 'gnd' && S.wps.length)
    h += `<div class="nw-gnd"><span>출발 전</span><b ${act('briefOpen')}>${icon('brief')} 브리핑</b><b ${act('navGo', 'plan')}>PLAN</b></div>`;
  return h;
}
function nextWpTap(e) {
  if (e && e.target.closest('[data-act]')) return;
  _nwNextUntil = Date.now() + 6000;
  dockRender();
}
// 지도 가운데(십자)가 항공기에서 비켜 있는가 — 그때만 십자 좌표를 보인다
function mapPanned() {
  try {
    if (followMode) return false;
    const a = leafMap.latLngToContainerPoint([S.lat, S.lon]), sz = leafMap.getSize();
    const c = leafMap.latLngToContainerPoint(leafMap.getCenter());
    return Math.hypot(a.x - c.x, a.y - c.y) > Math.max(40, Math.min(sz.x, sz.y) * 0.08);
  } catch (e) { return false; }
}
function dockRender() {
  const dock = document.getElementById('map-dock');
  if (!dock) return;
  const nw = document.getElementById('map-nextwp');
  const h = nextWpHtml();
  if (nw && h !== _nwLast) { _nwLast = h; nw.innerHTML = h; nw.classList.toggle('on', !!h); }
  const st = document.getElementById('gps-status');
  const gsVis = !!(st && st.style.display === 'block' && st.innerHTML);
  const gsOk = gsVis && /^\s*●/.test(st.textContent || '');
  const panned = mapPanned();
  dock.classList.toggle('panned', panned);
  // 지도 가운데가 곧 내 항공기면 십자는 그 위에 겹쳐 기호만 가린다 — 옮겼을 때만 보인다
  const wrap = document.getElementById('map-wrap');
  if (wrap) wrap.classList.toggle('ac-centered', !panned);
  dock.classList.toggle('gs-vis', gsVis);
  dock.classList.toggle('gs-ok', gsOk);
  // 축척 막대가 좌표·카드 밑에 깔리면 그 위로 올린다
  try {
    const sc = document.getElementById('map-scale');
    if (sc) {
      sc.style.bottom = '';
      const a = sc.getBoundingClientRect(), b = dock.getBoundingClientRect();
      if (b.height && a.width && a.right > b.left && a.bottom > b.top && a.top < b.bottom) {
        const W = document.getElementById('map-wrap').getBoundingClientRect();
        sc.style.bottom = Math.round(W.bottom - b.top + 6) + 'px';
      }
    }
  } catch (e) { _swallow(e); }
}

// ══════════════════════════════════════════════════════════════════
//  시트 — 아래에서 올라오는 창 하나로
// ══════════════════════════════════════════════════════════════════
// (1) 화면 전체 시트(#ui-sheet): D→ · 경보 기록 · 칸 고르기 — 뒤를 어둡게 덮는다.
// (2) 지도 하위 창(WX · FIX · AWY · 공역 · ＋ · 주소 검색)도 같은 모양으로 지도 아래에서 올라온다
//     (mapSheetDock — 10-mappanel.js anchorMapPanel 이 부른다). 지도는 위쪽 반이 그대로 보이고 만져진다.
// 위 손잡이를 끌어 올리면 크게, 끌어 내리면 닫힌다. 손잡이를 누르면 반 ↔ 크게.
let _sheetId = null, _sheetOnClose = null;
function uiSheetOpen(id, title, html, opts) {
  opts = opts || {};
  let bg = document.getElementById('ui-sheet-back');
  if (!bg) {
    bg = document.createElement('div'); bg.id = 'ui-sheet-back';
    bg.innerHTML = '<div id="ui-sheet" class="sheet" role="dialog"><div class="sh-grip"></div><div class="sh-head"><span class="sh-title"></span><span class="sh-x" data-act="uiSheetClose" title="닫기">' + icon('x') + '</span></div><div class="sh-body"></div></div>';
    bg.addEventListener('click', e => { if (e.target === bg) uiSheetClose(); });
    document.body.appendChild(bg);
    _sheetDrag(bg.querySelector('#ui-sheet'), () => uiSheetClose());
  }
  if (_sheetId && _sheetId !== id && _sheetOnClose) { try { _sheetOnClose(); } catch (e) { _swallow(e); } }
  _sheetId = id; _sheetOnClose = opts.onClose || null;
  const sh = bg.querySelector('#ui-sheet');
  sh.dataset.id = id;
  sh.dataset.size = opts.size || 'half';
  sh.querySelector('.sh-title').innerHTML = title;
  sh.querySelector('.sh-body').innerHTML = html;
  bg.classList.add('open');
  return sh;
}
function uiSheetClose() {
  const bg = document.getElementById('ui-sheet-back');
  if (bg) bg.classList.remove('open');
  const f = _sheetOnClose; _sheetId = null; _sheetOnClose = null;
  if (f) { try { f(); } catch (e) { _swallow(e); } }
}
function uiSheetIsOpen(id) { return !!(_sheetId && (!id || _sheetId === id) && document.querySelector('#ui-sheet-back.open')); }
// 손잡이 끌기 — 위 24px 띠에서만 잡는다(안의 목록은 그대로 굴러간다)
function _sheetDrag(sh, onClose) {
  let y0 = null, dy = 0, moved = false;
  sh.addEventListener('pointerdown', e => {
    const r = sh.getBoundingClientRect();
    if (e.clientY - r.top > 24 || e.target.closest('[data-act], input, button, select, a')) return;
    y0 = e.clientY; dy = 0; moved = false;
    try { sh.setPointerCapture(e.pointerId); } catch (err) { _swallow(err); }
  });
  sh.addEventListener('pointermove', e => {
    if (y0 == null) return;
    dy = e.clientY - y0;
    if (Math.abs(dy) > 5) moved = true;
    if (moved) sh.style.transform = `translateY(${Math.max(-60, dy)}px)`;
  });
  const end = () => {
    if (y0 == null) return;
    y0 = null; sh.style.transform = '';
    if (!moved) sh.dataset.size = sh.dataset.size === 'full' ? 'half' : 'full';
    else if (dy > 70) onClose();
    else if (dy < -40) sh.dataset.size = 'full';
    else if (dy > 30 && sh.dataset.size === 'full') sh.dataset.size = 'half';
  };
  sh.addEventListener('pointerup', end);
  sh.addEventListener('pointercancel', end);
}
// 지도 하위 창을 시트로 — 10-mappanel.js anchorMapPanel 이 부른다
function mapSheetDock(panel, panelId) {
  if (!panel) return false;
  panel.classList.add('as-sheet');
  if (!panel.dataset.size) panel.dataset.size = 'half';
  panel.style.left = ''; panel.style.top = ''; panel.style.right = ''; panel.style.bottom = ''; panel.style.maxWidth = '';
  panel.style.removeProperty('--branch-y');
  delete panel.dataset.branch;
  try {
    const W = document.getElementById('map-wrap').getBoundingClientRect();
    const rail = document.getElementById('map-lsk').getBoundingClientRect();
    // 버튼 줄 오른쪽에서 — 줄은 가리지 않는다(같은 버튼을 다시 눌러 닫을 수 있게)
    if (rail.width) panel.style.setProperty('--sh-l', Math.round(rail.right - W.left + 6) + 'px');
    else panel.style.removeProperty('--sh-l');
  } catch (e) { _swallow(e); }
  if (!panel._sheetBound) {
    panel._sheetBound = true;
    _sheetDrag(panel, () => { try { _mapPanelClose(panelId); } catch (e) { _swallow(e); } });
  }
  return true;
}
function mapSheetUndock(panel) {
  if (!panel) return;
  panel.classList.remove('as-sheet');
  delete panel.dataset.size;
  panel.style.transform = '';
  panel.style.removeProperty('--sh-l');
}

// ══════════════════════════════════════════════════════════════════
//  버튼 줄 — 자주 쓰는 것만, 나머지는 '⋯ 더 보기' 서랍
// ══════════════════════════════════════════════════════════════════
const MORE_IDS = ['map-ruler-btn', 'map-tcut-btn', 'map-hold-btn', 'inhib-btn', 'layer-btn', 'layer-btn-3d'];
const MORE_ON = { 'map-ruler-btn': 'ruler-active', 'map-tcut-btn': 'active', 'map-hold-btn': 'active', 'inhib-btn': 'inhib-active', 'layer-btn': 'sat', 'layer-btn-3d': 'active' };
let mapMoreOpen = false;
function mapMoreToggle(force) {
  mapMoreOpen = typeof force === 'boolean' ? force : !mapMoreOpen;
  const m = document.getElementById('map-more'), b = document.getElementById('more-btn');
  if (!m || !b) return;
  m.classList.toggle('open', mapMoreOpen);
  b.classList.toggle('branch-open', mapMoreOpen);
  if (mapMoreOpen) {
    const W = document.getElementById('map-wrap').getBoundingClientRect(), B = b.getBoundingClientRect();
    const rail = document.getElementById('map-lsk').getBoundingClientRect();
    // 위 정보 줄(#map-databar) 밑으로는 올라가지 않는다 — 가로로 눕힌 폰에서 서랍 맨 윗줄이
    // 정보 줄 아래로 깔려 누를 수 없었다. 칸이 낮으면 줄 수를 줄이고 칸(열)을 늘린다.
    // 경보 띠(#alert-stack)가 떠 있으면 그 아래로도 — 경보가 서랍 윗줄을 덮지 않게(경보도 가리지 않게)
    let top0 = 6;
    ['map-databar', 'alert-stack'].forEach(id => {
      const el = document.getElementById(id);
      if (!el || !el.offsetHeight) return;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.bottom > W.top) top0 = Math.max(top0, Math.round(r.bottom - W.top + 6));
    });
    const avail = Math.max(60, W.height - top0 - 6);
    const left = Math.round(rail.right - W.left + 8);
    const n = [...m.children].filter(c => getComputedStyle(c).display !== 'none').length;
    const CELL = 72, ROW = 44, GAP = 5, PAD = 14;
    const maxRows = Math.max(1, Math.floor((avail - PAD + GAP) / (ROW + GAP)));
    const maxCols = Math.max(2, Math.floor((W.width - left - 6 - PAD + GAP) / (CELL + GAP)));
    const cols = Math.min(maxCols, Math.max(2, Math.ceil(n / maxRows)));
    m.style.gridTemplateColumns = `repeat(${cols}, ${CELL}px)`;
    m.style.maxHeight = avail + 'px';
    m.style.overflowY = 'auto';
    const h = m.offsetHeight;
    m.style.left = left + 'px';
    m.style.top = Math.round(Math.max(top0, Math.min(W.height - h - 6, B.top - W.top + B.height / 2 - h / 2))) + 'px';
  }
}
function _moreRender() {
  const b = document.getElementById('more-btn');
  if (!b) return;
  // 위성/지도 바탕은 켜짐·꺼짐이 아니라 고르는 것이라 세지 않는다
  const n = MORE_IDS.filter(id => { const x = document.getElementById(id); return id !== 'layer-btn' && x && x.classList.contains(MORE_ON[id]); }).length;
  const h = `${icon('more')}<span>더보기</span>${n ? `<span class="more-n">${n}</span>` : ''}`;
  if (b._h !== h) { b._h = h; b.innerHTML = h; }
  b.classList.toggle('active', n > 0);
}
// 서랍 밖을 누르면 닫는다 · 서랍의 버튼을 누르면 그 일을 하고 닫는다
document.addEventListener('pointerdown', e => {
  if (!mapMoreOpen) return;
  if (e.target.closest('#map-more, #more-btn')) return;
  mapMoreToggle(false);
}, true);
document.addEventListener('click', e => {
  if (!mapMoreOpen) return;
  const btn = e.target.closest('#map-more button');
  if (btn) setTimeout(() => { mapMoreToggle(false); _moreRender(); }, 0);
});

// 방향 버튼 — 지금 무엇이 위인지 그림과 글로
function orientBtnRender() {
  const b = document.getElementById('orient-btn');
  if (!b) return;
  const up = typeof mapHdgUp !== 'undefined' && mapHdgUp;
  const h = up ? `${icon('heading')}<span>HDG↑</span>` : `${icon('north')}<span>N↑</span>`;
  if (b._h !== h) { b._h = h; b.innerHTML = h; }
  b.classList.toggle('hdg-up', up);
  b.title = up ? '지금: 진행 방향이 위 — 누르면 북쪽 위로' : '지금: 북쪽이 위 — 누르면 진행 방향 위로 (두 손가락으로 돌려도 됩니다)';
}
// 두 손가락으로 지도를 돌리면 진행 방향 위 ↔ 북쪽 위
const ROT_TRIGGER_DEG = 28;
(function rotateGesture() {
  const wrap = document.getElementById('map-wrap');
  if (!wrap) return;
  let a0 = null, done = false;
  const ang = t => Math.atan2(t[1].clientY - t[0].clientY, t[1].clientX - t[0].clientX) * 180 / Math.PI;
  wrap.addEventListener('touchstart', e => { if (e.touches.length === 2) { a0 = ang(e.touches); done = false; } }, { passive: true });
  wrap.addEventListener('touchmove', e => {
    if (a0 == null || done || e.touches.length !== 2) return;
    let d = ang(e.touches) - a0;
    d = ((d + 540) % 360) - 180;
    if (Math.abs(d) < ROT_TRIGGER_DEG) return;
    done = true;
    try { toggleMapOrient(); orientBtnRender(); } catch (err) { _swallow(err); }
    uiToast(mapHdgUp ? '진행 방향이 위(HDG↑)' : '북쪽이 위(N↑)');
  }, { passive: true });
  wrap.addEventListener('touchend', e => { if (e.touches.length < 2) a0 = null; }, { passive: true });
})();

// ══════════════════════════════════════════════════════════════════
//  D→ 바로 가기
// ══════════════════════════════════════════════════════════════════
const DTO_KIND = { apt: '공항', vor: 'VOR', fix: '픽스', tfix: '터미널 픽스', ndb: 'NDB', heli: '헬기장', user: '내 포인트', plan: '비행계획' };
function _dtoFrom(lat, lon) {
  const d = distance(S.lat, S.lon, lat, lon), b = Math.round(toMag(bearing(S.lat, S.lon, lat, lon))) % 360;
  return `${String(b || 360).padStart(3, '0')}° ${uDistC(d)}`;
}
function _dtoRow(ident, lat, lon, sub, on) {
  return `<div class="dto-row${on ? ' on' : ''}" ${act('dtoPick', ident, lat, lon)}><b>${escHtml(ident)}</b><span>${escHtml(sub)}</span><i>${_dtoFrom(lat, lon)}</i></div>`;
}
// ── 좌표로 곧장 — 수색·구조(SAR)에서 받은 좌표나 'VOR 래디얼 거리' 로 ────────────
// 받는 꼴:
//   십진 도   37.2, 125.8 · 37.2 125.8 · N37.2 E125.8 · 37.2N 125.8E · -33.9 151.2
//   도·분     3712.5N 12548.3E · 37 12.5N 125 48.3E · 37°12.5'N 125°48.3'E
//   도·분·초  37°12'30"N 125°48'18"E · 371230N 1254818E
//   VOR 래디얼·거리  SEL 270 20 · SEL270020 · SEL270/20 (래디얼은 자북 — toTrue 로 진북으로 바꿔 잰다)
// 돌려줌: { lat, lon, ident, label } 또는 null
function _cpAxis(txt, isLon) {
  const t = String(txt || '').trim();
  const nums = t.match(/\d+(?:\.\d+)?/g);
  if (!nums || !nums.length || nums.length > 3) return NaN;
  if (t.replace(/[\d.\s-]/g, '')) return NaN;
  let d, mi = 0, se = 0;
  if (nums.length === 1) {
    const [ip, fp] = nums[0].split('.');
    const n = ip.length, fr = fp ? '.' + fp : '';
    const dd = isLon ? (n === 4 || n === 6 ? 2 : 3) : 2;   // 경도 넉·여섯 자리는 두 자리 도(예: 9530.0W)
    if (n <= (isLon ? 3 : 2)) d = parseFloat(nums[0]);
    else if (n === dd + 2) { d = +ip.slice(0, dd); mi = parseFloat(ip.slice(dd) + fr); }
    else if (n === dd + 4) { d = +ip.slice(0, dd); mi = +ip.slice(dd, dd + 2); se = parseFloat(ip.slice(dd + 2) + fr); }
    else return NaN;
  } else {
    d = parseFloat(nums[0]); mi = parseFloat(nums[1]); se = nums[2] ? parseFloat(nums[2]) : 0;
    if (/\./.test(nums[0]) || (nums[2] && /\./.test(nums[1]))) return NaN;   // 소수는 맨 끝 자리에만
  }
  if (!(mi < 60) || !(se < 60)) return NaN;
  const v = d + mi / 60 + se / 3600;
  return v <= (isLon ? 180 : 90) ? v : NaN;
}
function _cpFmt(v, isLon) {
  const a = Math.abs(v); let d = Math.floor(a), m = Math.round((a - d) * 600) / 10;
  if (m >= 60) { d += 1; m = 0; }
  return `${d}°${m.toFixed(1)}′${isLon ? (v < 0 ? 'W' : 'E') : (v < 0 ? 'S' : 'N')}`;
}
function coordFmtDdm(lat, lon) { return `${_cpFmt(lat, false)} ${_cpFmt(lon, true)}`; }
function coordParse(input) {
  const raw = String(input || '').trim().toUpperCase();
  if (!raw || !/\d/.test(raw)) return null;
  const ok = (lat, lon, extra) => (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
    ? Object.assign({ lat, lon, label: coordFmtDdm(lat, lon) }, extra || {}) : null;
  // ① VOR(또는 공항·픽스) 래디얼 · 거리
  let m = raw.match(/^([A-Z][A-Z0-9]{1,4})[\s\/]*(\d{3})[\s\/]+(\d{1,3}(?:\.\d)?)$/) || raw.match(/^([A-Z][A-Z0-9]{1,4}?)(\d{3})(\d{3})$/);
  if (m) {
    const id = m[1], rad = +m[2], dist = +m[3];
    if (rad > 360 || !(dist > 0) || dist > 250) return null;
    let b = null;
    if (typeof ENR_VORS !== 'undefined') { const v = ENR_VORS.find(x => x.id === id); if (v) b = { lat: v.lat, lon: v.lon }; }
    if (!b && typeof pbdBase === 'function') b = pbdBase(id);
    if (!b) return null;
    const q = destPoint(b.lat, b.lon, toTrue(rad % 360), dist);
    const r3 = String(rad % 360).padStart(3, '0');
    return ok(q[0], q[1], { ident: `${id}${r3}/${dist}`, via: `${id} R${r3} ${dist}NM` });
  }
  if (/[A-DF-MO-RT-VX-Z]/.test(raw)) return null;   // N·S·E·W 말고 다른 글자가 있으면 좌표가 아니다
  const s = raw.replace(/[°º˚]/g, ' ').replace(/[′'’`´]/g, ' ').replace(/[″"”]/g, ' ').replace(/\s+/g, ' ').trim();
  // ② 반구 글자가 있는 꼴 — 위도 쪽 N/S 하나, 경도 쪽 E/W 하나
  m = s.match(/^([NS])?\s*([\d.\s]+?)\s*([NS])?\s*[,/]?\s*([EW])?\s*([\d.\s]+?)\s*([EW])?$/);
  if (m && (!!m[1] + !!m[3]) === 1 && (!!m[4] + !!m[6]) === 1) {
    const la = _cpAxis(m[2], false), lo = _cpAxis(m[5], true);
    return ok((m[1] || m[3]) === 'S' ? -la : la, (m[4] || m[6]) === 'W' ? -lo : lo);
  }
  if (/[NSEW]/.test(s)) return null;
  // ③ 글자 없이 숫자만 — 쉼표로 나눴으면 그대로, 아니면 둘 · 넷 · 여섯 개를 반으로
  const sg = x => /^\s*-/.test(x) ? -1 : 1;
  let parts = s.split(',');
  if (parts.length === 1) {
    const toks = s.split(' ');
    if (![2, 4, 6].includes(toks.length)) return null;
    parts = [toks.slice(0, toks.length / 2).join(' '), toks.slice(toks.length / 2).join(' ')];
  }
  if (parts.length !== 2) return null;
  const la = _cpAxis(parts[0].replace('-', ''), false), lo = _cpAxis(parts[1].replace('-', ''), true);
  return ok(sg(parts[0]) * la, sg(parts[1]) * lo);
}
function _dtoCoordRow(c) {
  return `<div class="dto-row dto-coord" ${act('dtoCoordPick', c.lat, c.lon, c.ident || '')}><b>📍 ${escHtml(c.label)} — D→</b>` +
    `<span>${escHtml(c.via ? c.via + ' · 좌표로 곧장' : '좌표로 곧장 · 계획 끝에 붙이지 않음')}</span><i>${_dtoFrom(c.lat, c.lon)}</i></div>`;
}
// 좌표로 곧장 — 계획 끝에 붙이지 않는다. 지금 가는 지점 바로 앞에 끼워 넣어 그리로 곧장 가고,
// 닿으면 원래 가던 지점으로 이어 간다(계획이 비었으면 그 한 점이 계획이 된다). 6초 안에 되돌릴 수 있다.
function dtoCoordPick(lat, lon, ident) {
  lat = +lat; lon = +lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  uiSheetClose();
  const snap = { wps: JSON.parse(JSON.stringify(S.wps)), awp: S.awp, fwp: S.fwp, dtoLive: S.dtoLive, crs: S.crs };
  let id = String(ident || '').trim();
  if (!id) id = typeof _reNextWpIdent === 'function' ? _reNextWpIdent() : 'WP' + (S.wps.length + 1);
  const wp = { ident: id, name: coordFmtDdm(lat, lon), lat: +lat.toFixed(6), lon: +lon.toFixed(6), dtoCoord: true };
  const at = S.awp >= 0 && S.awp < S.wps.length ? S.awp : S.wps.length;
  S.wps.splice(at, 0, wp);
  if (S.fwp >= at) S.fwp++;
  mapDirectToPoint(wp.ident, wp.lat, wp.lon);   // 이미 계획에 있으니 새로 넣지 않고 그리로 D→ 만 건다
  try { if (typeof dtoMarkOrigin === 'function') dtoMarkOrigin(); } catch (e) { _swallow(e); }
  try { leafMap.panTo([lat, lon]); } catch (e) { _swallow(e); }
  uiUndoToast(`D→ ${wp.ident} · ${wp.name}`, () => {
    S.wps = snap.wps; S.awp = snap.awp; S.fwp = snap.fwp; S.dtoLive = snap.dtoLive; S.crs = snap.crs;
    try { updateWpMarkers(); updateNav(); _fplPersist(); fpRender(); } catch (e) { _swallow(e); }
  });
}
// 주소 검색(10-geo.js · #geo-q)도 같은 좌표 해석을 쓴다 — 도·분 · 도·분·초 · VOR 래디얼까지.
// 좌표면 인터넷을 부르지 않으므로 '연결을 확인하십시오' 가 뜨지 않는다.
if (typeof geoParseLatLon === 'function' && !geoParseLatLon._cp) {
  const _gpl0 = geoParseLatLon;
  geoParseLatLon = function (q) {
    const r = _gpl0(q); if (r) return r;
    const c = coordParse(q);
    return c ? { name: c.label, detail: c.via ? `${c.via} · 좌표 입력` : '좌표 입력', lat: c.lat, lon: c.lon } : null;
  };
  geoParseLatLon._cp = true;
}
function dtoListHtml(q) {
  q = String(q || '').trim();
  if (q) {
    const r = typeof identSearch === 'function' ? identSearch(q, 14) : [];
    const c = coordParse(q);
    const top = c ? _dtoCoordRow(c) : '';
    return top + (r.length ? r.map(x => _dtoRow(x.ident, x.lat, x.lon, [DTO_KIND[x.kind] || x.kind, x.name].filter(Boolean).join(' · '))).join('')
      : (c ? '' : `<div class="sh-note">'${escHtml(q)}' — 찾지 못했습니다</div>`));
  }
  let h = '';
  if (mapPanned()) {
    const c = leafMap.getCenter();
    h += `<div class="sh-sec">지도 가운데</div>` + _dtoRow('+', c.lat, c.lng, '십자 표시 자리');
  }
  if (S.wps.length) {
    h += `<div class="sh-sec">비행계획</div>` + S.wps.map((w, i) => _dtoRow(w.ident || 'WPT', w.lat, w.lon, `${i + 1}번째${i === S.awp ? ' · 지금 가는 곳' : ''}`, i === S.awp)).join('');
  }
  try {
    const apts = identIndex().filter(x => x.kind === 'apt' || x.kind === 'heli')
      .map(x => Object.assign({ d: distance(S.lat, S.lon, x.lat, x.lon) }, x)).sort((a, b) => a.d - b.d).slice(0, 6);
    if (apts.length) h += `<div class="sh-sec">가까운 공항 · 헬기장</div>` + apts.map(x => _dtoRow(x.ident, x.lat, x.lon, [DTO_KIND[x.kind], x.name].filter(Boolean).join(' · '))).join('');
  } catch (e) { _swallow(e); }
  return h || `<div class="sh-note">비행계획이 비어 있습니다 — 위에서 찾아 고르세요</div>`;
}
function dtoOpen() {
  const sh = uiSheetOpen('dto', `${icon('direct')} 바로 가기 (D→)`,
    `<input id="dto-q" type="search" placeholder="공항 · VOR · 픽스 · 좌표(37 12.5N 125 48.3E) · SEL 270 20" autocomplete="off" autocapitalize="characters" spellcheck="false">` +
    `<div id="dto-res">${dtoListHtml('')}</div>`);
  const inp = sh.querySelector('#dto-q');
  if (inp) inp.addEventListener('input', () => { const r = document.getElementById('dto-res'); if (r) r.innerHTML = dtoListHtml(inp.value); });
}
function dtoPick(ident, lat, lon) {
  uiSheetClose();
  if (ident === '+') ident = 'WP' + (S.wps.filter(w => /^WP\d*$/.test(w.ident)).length + 1);
  mapDirectToPoint(ident, lat, lon);
}

// ══════════════════════════════════════════════════════════════════
//  경보 기록
// ══════════════════════════════════════════════════════════════════
const ALOG_MAX = 100, ALOG_LV = ['경고', '주의', '안내'];
let alertLog = _muGet('alertLog', []) || [];
function alertLogPush(id, lv, txt) {
  alertLog.push({ t: Date.now(), id, lv, txt: String(txt || '').trim().slice(0, 90) });
  if (alertLog.length > ALOG_MAX) alertLog = alertLog.slice(-ALOG_MAX);
  _muSet('alertLog', alertLog);
}
function alertLogHtml() {
  if (!alertLog.length) return '<div class="sh-note">아직 기록된 경보가 없습니다</div>';
  return alertLog.slice().reverse().map(a => {
    const d = new Date(a.t);
    return `<div class="al-row"><span class="al-t">${d.toLocaleDateString(undefined, { month: '2-digit', day: '2-digit' })} ${_hhmm(d)}:${String(d.getSeconds()).padStart(2, '0')}</span>` +
      `<span class="al-lv lv${a.lv}">${ALOG_LV[a.lv] || ''}</span><span class="al-x">${escHtml(a.txt || a.id)}</span></div>`;
  }).join('');
}
function alertLogOpen() {
  uiSheetOpen('alog', `${icon('list')} 경보 기록`,
    `<div class="sh-note">경보가 뜬 때와 내용 — 최근 ${ALOG_MAX}개까지 기기에 남습니다.</div><div id="al-list">${alertLogHtml()}</div>` +
    `<div class="ui-btns" style="margin-top:8px"><div class="ui-btn block sm danger" ${act('alertLogClear')}>기록 지우기</div></div>`);
}
function alertLogClear() {
  const keep = alertLog;
  alertLog = []; _muSet('alertLog', alertLog);
  const el = document.getElementById('al-list'); if (el) el.innerHTML = alertLogHtml();
  uiUndoToast('경보 기록을 지웠습니다', () => { alertLog = keep; _muSet('alertLog', alertLog); });
}

// ══════════════════════════════════════════════════════════════════
//  글자 크기 배율
// ══════════════════════════════════════════════════════════════════
const UI_SCALES = [0.9, 1, 1.15, 1.3];
function uiScaleGet() { const v = +_muGet('uiScale', 1); return UI_SCALES.includes(v) ? v : 1; }
function uiScaleApply() {
  const v = uiScaleGet();
  document.documentElement.style.setProperty('--ui-z', String(v));
  document.body.classList.toggle('ui-scaled', v !== 1);
}
function uiScaleSet(v) {
  if (!UI_SCALES.includes(+v)) return;
  _muSet('uiScale', +v);
  uiScaleApply();
  try { databarRender(true); } catch (e) { _swallow(e); }
  uiToast(`글자 크기 ${Math.round(v * 100)}%`);
}
function uiScaleCycle() {
  const i = UI_SCALES.indexOf(uiScaleGet());
  uiScaleSet(UI_SCALES[(i + 1) % UI_SCALES.length]);
  try { if (window.currentMode === 'SETTINGS') switchMode('SETTINGS'); } catch (e) { _swallow(e); }
}

// ══════════════════════════════════════════════════════════════════
//  마지막 화면 되살리기 · 지도 자리 표시
// ══════════════════════════════════════════════════════════════════
// 탭은 14-navaid 가(phoneScreen), 비행 상태는 09-session 이(6시간 안) 되살린다. 여기서는
// 지도 축척 · 자리 · 1인칭 · 방향 · 열어 둔 하위 창을 — 시간 제한 없이 — 되살린다.
const UI_PANEL_OPEN = { 'awy-panel': 'toggleAwyLayer' };   // INFO 창
const UI_PANEL_OLD = { 'fix-panel': 'awy-panel', 'aspc-panel': 'awy-panel' };   // 예전 FIX · 공역 창은 INFO 로 합쳤다
function uiStateNow() {
  let p = null;
  try { p = Object.keys(UI_PANEL_OPEN).find(id => isMapPanelOpen(id)) || null; } catch (e) { _swallow(e); }
  const c = leafMap.getCenter();
  return { z: leafMap.getZoom(), c: [+c.lat.toFixed(5), +c.lng.toFixed(5)], f: !!followMode, h: !!mapHdgUp, p };
}
let _uiStLast = '';
function uiStateSave() {
  try {
    const s = uiStateNow(), k = JSON.stringify(s);
    if (k === _uiStLast) return;
    _uiStLast = k;
    _muSet('uiState', s);
  } catch (e) { _swallow(e); }
}
function uiStateRestore() {
  const s = _muGet('uiState', null);
  if (!s || typeof s !== 'object') return false;
  let sess = false;
  try { const x = JSON.parse(localStorage.getItem('flightSession') || 'null'); sess = !!(x && Date.now() - x.ts < 6 * 3600e3); } catch (e) { _swallow(e); }
  try {
    if (!sess) {
      if (!!s.f !== !!followMode) toggleFollow();
      if (!!s.h !== !!mapHdgUp) toggleMapOrient();
    }
    const z = Number.isFinite(s.z) ? Math.max(3, Math.min(18, s.z)) : leafMap.getZoom();
    if (!followMode && Array.isArray(s.c) && Number.isFinite(s.c[0]) && Number.isFinite(s.c[1])) leafMap.setView(s.c, z, { animate: false });
    else leafMap.setZoom(z, { animate: false });
    const pid = UI_PANEL_OLD[s.p] || s.p;
    if (pid && UI_PANEL_OPEN[pid] && _soloCurrent === 'map')
      setTimeout(() => { try { if (!isMapPanelOpen(pid)) window[UI_PANEL_OPEN[pid]](); } catch (e) { _swallow(e); } }, 700);
    return true;
  } catch (e) { _swallow(e); return false; }
}
// 지도 조각을 받는 동안 — 빈 회색 대신 격자 + '지도 불러오는 중'
let _tileLoading = 0, _tileFailAt = 0;
function _tileWatch(layer) {
  if (!layer || !(layer instanceof L.TileLayer) || layer._muWatch) return;
  layer._muWatch = true;
  layer.on('loading', () => { _tileLoading++; _tileShow(); });
  layer.on('load', () => { _tileLoading = Math.max(0, _tileLoading - 1); _tileShow(); });
  layer.on('tileerror', () => { _tileFailAt = Date.now(); _tileShow(); });
  layer.on('remove', () => { _tileLoading = 0; _tileShow(); });
}
function _tileShow() {
  const el = document.getElementById('map-loading');
  if (!el) return;
  const fail = Date.now() - _tileFailAt < 6000 && navigator.onLine === false;
  const on = _tileLoading > 0 || fail;
  el.classList.toggle('on', on);
  el.textContent = fail ? '오프라인 — 받아 둔 지도만 보입니다' : '지도 불러오는 중…';
}

// ══════════════════════════════════════════════════════════════════
//  자리 잡기 · 일 걸기
// ══════════════════════════════════════════════════════════════════
(function mapUiInit() {
  const wrap = document.getElementById('map-wrap');
  if (!wrap) return;
  // 정보 줄
  const db = document.createElement('div');
  db.id = 'map-databar';
  wrap.appendChild(db);
  wrap.classList.add('db-on');
  _longPress(db, '.db-cell', el => databarPick(+el.dataset.slot || 0));
  // 다음 지점 카드 — 누르면 그다음 구간도 잠깐
  const nw = document.getElementById('map-nextwp');
  if (nw) nw.addEventListener('click', nextWpTap);
  // 지도 자리 표시
  const ld = document.createElement('div');
  ld.id = 'map-loading';
  wrap.appendChild(ld);
  leafMap.eachLayer(_tileWatch);
  leafMap.on('layeradd', e => _tileWatch(e.layer));
  // 버튼 줄 아이콘
  const lab = (id, ic, txt) => { const b = document.getElementById(id); if (b) b.innerHTML = `${icon(ic)}<span>${txt}</span>`; };
  lab('map-tcut-btn', 'terrain', 'T-CUT');
  lab('map-hold-btn', 'hold', 'HOLD');
  lab('map-ruler-btn', 'ruler', '거리 자');
  lab('dto-btn', 'direct', 'D→');
  lab('nrst-btn', 'nrst', 'NRST');
  lab('follow-btn', 'follow', '따라가기');
  lab('pp-btn', 'plus', '지점 추가');
  uiScaleApply();
  orientBtnRender();
  _moreRender();
  phaseTick();
  databarRender(true);
  dockRender();
  // 마지막 화면 — 다른 초기화가 끝난 뒤에
  setTimeout(() => { try { uiStateRestore(); } catch (e) { _swallow(e); } dockRender(); }, 0);
  leafMap.on('moveend zoomend', () => { clearTimeout(mapUiInit._t); mapUiInit._t = setTimeout(uiStateSave, 800); });
  // 손으로 옮기는 동안만 따라 그린다(한 화면에 한 번) — 1인칭이면 지도가 늘 움직이니 1초 일에 맡긴다
  let raf = 0;
  leafMap.on('move', () => {
    if (followMode || raf) return;
    raf = requestAnimationFrame(() => { raf = 0; try { dockRender(); } catch (e) { _swallow(e); } });
  });
  window.addEventListener('pagehide', uiStateSave);
  window.addEventListener('online', _tileShow); window.addEventListener('offline', _tileShow);
})();
appEvery('phase', 1000, phaseTick);
appEvery('databar', 1000, () => databarRender(), { visual: true });   // 값은 GPS(3초) · 추측항법(1초)으로 바뀐다
appEvery('dock', 1000, dockRender, { visual: true });
appEvery('railIcons', 1000, () => { orientBtnRender(); _moreRender(); }, { visual: true });
appEvery('uiState', 5000, uiStateSave);
window.addEventListener('resize', () => { try { databarRender(true); if (mapMoreOpen) mapMoreToggle(true); } catch (e) { _swallow(e); } });

// 거리 링 · 경보 기록 · 단계 · 글자 크기 — 레이어 창과 Setting 에서
function ringsToggle() { toggleRangeRings(); try { if (typeof _lyPanelSync === 'function') _lyPanelSync(); } catch (e) { _swallow(e); } }
appOn('layers:rows', () => `<label class="aspc-item"><input type="checkbox" ${rangeRingsOn ? 'checked' : ''} data-onchange="ringsToggle()">` +
  `<span style="color:#00e5ff;">◎</span> 거리 링 <span style="color:#8a97a5;font-size:11px;">축척에 맞춰 저절로</span></label>`);
if (typeof _SETTINGS_EXTRA !== 'undefined') {
  _SETTINGS_EXTRA.push({ grp: 'display', fn: (TOG, ACT) => ACT(act('uiScaleCycle'), `🔠 글자 크기 ${Math.round(uiScaleGet() * 100)}%`, '지도 화면의 버튼 · 칩 · 정보 줄 · 좌표 · 시트 — 누를 때마다 90 → 100 → 115 → 130%') });
  _SETTINGS_EXTRA.push({ grp: 'nav', fn: (TOG, ACT) => ACT(act('phaseAutoToggle'), `✈ 비행 단계 자동 전환 ${phaseAutoOn() ? '켜짐' : '꺼짐'}`, '이륙하면 지도 · 1인칭으로, 접근(목적지 8NM)에서 지도를 키운다 (GPS 비행일 때)') });
  _SETTINGS_EXTRA.push({ grp: 'alert', fn: (TOG, ACT) => ACT(act('alertLogOpen'), '📋 경보 기록 보기', '언제 어떤 경보가 떴는지 — 최근 100개') });
}

// 새로 생긴 것 — 처음 볼 때 한 번씩 짚어 준다(13-tips.js)
if (typeof TIPS !== 'undefined') TIPS.push(
  { key: 'databar', sel: '#map-databar .db-cell', text: '정보 줄 칸을 길게 누르면 다른 값으로 바꿉니다 — 지상 · 순항 · 접근마다 따로 고릅니다.' },
  { key: 'more', sel: '#more-btn', text: '⋯ 덜 쓰는 지도 단추(거리 자 · T-CUT · HOLD · INHIB · 위성 · 3D · 경보 기록)는 여기에 모았습니다.' },
  { key: 'dto', sel: '#dto-btn', text: 'D→ — 계획 지점 · 가까운 공항 · 검색에서 골라 곧장 갑니다.' },
  { key: 'alack', sel: '#alert-stack > div[data-lv]', text: '경보를 누르면 확인 — 작게 줄고 깜빡임이 멎습니다. 다시 누르면 경보 기록.' },
);

appRegister({
  dbPhaseInfo, databarSet, databarReset, uiSheetClose, mapMoreToggle, dtoOpen, dtoPick, dtoCoordPick,
  alertLogOpen, alertLogClear, uiScaleCycle, phaseAutoToggle, ringsToggle,
});
