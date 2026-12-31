// ══════════════════════════════════════════════════════════════════
//  12-design — 지도 화면 다듬기
//    · 경보 띠 한 자리(#alert-stack)       · 상태 칩(GPS · REC · 오프라인 · 음성)
//    · 축척 막대 · 북쪽 화살표(HDG↑)        · 설명창이 버튼 줄·좌표창을 비켜 열리게
//    · 지도 이름표 겹침 숨기기              · 버튼 줄의 '레이어' 묶음
//    · 상태 칩 접기(중요한 것만 한 줄)       · 경보 띠 순위(가장 위험한 2개 · 누르면 확인)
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

// ── 색 규칙(경보 띠 · 칩 · 기호 공통) ────────────────────────────────
//   빨강 = 경고(지금 바로 행동: 지형·장애물·공역 진입·위치 상실·GPS 오차 큼)
//   주황 = 주의(곧 문제: 공역 접근·장애물 여유 부족·DR·정확도 낮음·개인 기준 미달)
//   청록 = 안내(VNAV·선회 예고·통과) — 띠는 이 순서로, 같은 색이면 종류 순서로 쌓는다.

// ── 상태 칩 접기 — 중요한 것만 한 줄, 나머지는 '⋯ +n' ───────────────────────────
let _stExpanded = false, _stExpT = 0, _stLast = '';
function _stPriority(el, k) {
  const c = el.className || '';
  if (/\brec\b/.test(c)) return 0;
  if (/\btm-chip\b/.test(c)) return 1;                 // 비행 위치 공유 중 — 늘 보인다
  if (/\bwarn\b/.test(c)) return 1;
  if (k === 0) return 2;                                   // GPS 칩(맨 앞)
  if (/COM1|MSA|바람/.test(el.getAttribute('title') || '')) return 3;
  if (el.getAttribute('data-act') === 'voiceToggle') return 6;
  return 4;
}
// 칩 HTML → 접은 HTML. maxVis 개만 남기고 '⋯ +n' 칩을 붙인다(펼친 상태면 모두 + '▴')
function mapStatusCompact(html, maxVis) {
  const t = document.createElement('template');
  t.innerHTML = html;
  const chips = [...t.content.children];
  if (chips.length <= maxVis) return html;
  if (_stExpanded) return html + `<span class="st-chip more" data-act="mapStatusMore" title="접기">▴</span>`;
  const keep = new Set(chips.map((el, k) => ({ el, k, p: _stPriority(el, k) }))
    .sort((a, b) => a.p - b.p || a.k - b.k).slice(0, maxVis).map(x => x.el));
  const hidden = chips.filter(el => !keep.has(el));
  const warnHidden = hidden.some(el => /\b(warn|rec)\b/.test(el.className));
  return chips.filter(el => keep.has(el)).map(el => el.outerHTML).join('') +
    `<span class="st-chip more${warnHidden ? ' warn' : ''}" data-act="mapStatusMore" title="${hidden.length}개 더 보기">⋯ +${hidden.length}</span>`;
}
function mapStatusMore() {
  _stExpanded = !_stExpanded;
  clearTimeout(_stExpT);
  if (_stExpanded) _stExpT = setTimeout(() => { _stExpanded = false; try { _mapStatusTick(); } catch (e) { _swallow(e); } }, 8000);
  _mapStatusTick();
}
// 그리기는 위의 _mapStatusTick 이 mapStatusCompact 로 접어서 한다

// ── 경보 띠 — 가장 위험한 2개만 ─────────────────────────────────────
// 세 단계를 한 규칙으로: 경고(빨강 · 깜빡임) > 주의(주황) > 안내(청록). 앞에 단계 이름표를 단다.
// 경보를 누르면 확인(ACK) — 작게 줄고 깜빡임이 멎는다. 더 위험해지거나, 사라졌다 다시 뜨면 새 경보다.
// 줄어든 것을 다시 누르면 경보 기록(15-mapui.js). 뜬 경보는 때·내용을 기록에 남긴다.
const ALERT_MAX = 2, AL_LVT = ['경고', '주의', '안내'];
let _alExpanded = false, _alKey = '';
const _alAck = {}, _alPrev = {};
function _alSeverity(el) {
  const c = getComputedStyle(el).borderLeftColor;
  return c === 'rgb(255, 82, 82)' ? 0 : c === 'rgb(255, 171, 64)' ? 1 : 2;
}
function alertAcked(el, sev) { return _alAck[el.id] != null && sev >= _alAck[el.id]; }
function alertStackTick() {
  const st = document.getElementById('alert-stack');
  if (!st) return;
  let more = document.getElementById('alert-more');
  if (!more) { more = document.createElement('div'); more.id = 'alert-more'; more.setAttribute('data-act', 'alertMoreToggle'); st.appendChild(more); }
  const items = [...st.children].filter(el => el !== more);
  // 가린 것(al-hide)도 display 는 그대로라(보이지 않게만 한다) 클래스를 건드리지 않고 잰다 —
  // 건드리면 지켜보는 MutationObserver 가 다시 불려 끝없이 돈다
  const act = items.map((el, k) => ({ el, k, on: getComputedStyle(el).display !== 'none' })).filter(x => x.on);
  act.forEach(x => { x.sev = _alSeverity(x.el); x.ord = parseInt(x.el.dataset.ord || getComputedStyle(x.el).order, 10) || 0; x.ack = alertAcked(x.el, x.sev); });
  // 기록 · 확인 풀기 — 새로 떴거나 더 위험해진 것
  const onIds = new Set(act.map(x => x.el.id));
  act.forEach(x => {
    if (_alPrev[x.el.id] == null || x.sev < _alPrev[x.el.id]) {
      try { if (typeof alertLogPush === 'function') alertLogPush(x.el.id, x.sev, x.el.textContent); } catch (e) { _swallow(e); }
    }
    _alPrev[x.el.id] = x.sev;
  });
  Object.keys(_alPrev).forEach(id => { if (!onIds.has(id)) { delete _alPrev[id]; delete _alAck[id]; } });
  act.sort((a, b) => (a.ack - b.ack) || a.sev - b.sev || a.ord - b.ord || a.k - b.k);
  if (act.length <= ALERT_MAX) _alExpanded = false;
  const hide = new Set(_alExpanded ? [] : act.slice(ALERT_MAX).map(x => x.el));
  const key = act.map(x => x.el.id + ':' + x.sev + (x.ack ? 'a' : '')).join(',') + '|' + [...hide].map(e => e.id).join(',') + '|' + _alExpanded;
  if (key === _alKey) return;
  _alKey = key;
  const actBy = new Map(act.map(x => [x.el, x]));
  items.forEach(el => {
    if (!el.dataset.ord) el.dataset.ord = getComputedStyle(el).order;          // 종류 순서(CSS) — 한 번만 기억
    const want = hide.has(el);
    if (el.classList.contains('al-hide') !== want) el.classList.toggle('al-hide', want);
    const x = actBy.get(el);
    const ack = !!(x && x.ack);
    if (el.classList.contains('al-ack') !== ack) el.classList.toggle('al-ack', ack);
    // 단계 이름표(data-* 는 지켜보지 않는 속성이라 바꿔도 다시 불리지 않는다)
    if (x) { if (el.dataset.lv !== String(x.sev)) { el.dataset.lv = String(x.sev); el.dataset.lvt = AL_LVT[x.sev]; } }
    else if (el.dataset.lv != null) { delete el.dataset.lv; delete el.dataset.lvt; }
  });
  act.forEach((x, i) => { if (x.el.style.order !== String(i + 1)) x.el.style.order = String(i + 1); });
  const n = act.length - ALERT_MAX;
  more.className = n > 0 ? (_alExpanded ? 'on open' : 'on') : '';
  more.textContent = n > 0 ? (_alExpanded ? '▴ 접기' : `+${n} 경보 더 보기`) : '';
}
// 누르면 확인 — 확인한 것을 다시 누르면 경보 기록
function alertTap(el) {
  if (!el || !el.id || el.id === 'alert-more' || el.dataset.lv == null) return;
  const sev = +el.dataset.lv;
  if (alertAcked(el, sev)) { if (typeof alertLogOpen === 'function') alertLogOpen(); return; }
  _alAck[el.id] = sev;
  _alKey = '';
  alertStackTick();
}
(function alertTapInit() {
  const st = document.getElementById('alert-stack');
  if (!st) return;
  st.addEventListener('click', e => {
    if (e.target.closest('[data-act]')) return;          // 경보 안의 단추(되돌리기 등)는 그 일을 한다
    const el = e.target.closest('#alert-stack > div');
    if (el) alertTap(el);
  });
})();
function alertMoreToggle() { _alExpanded = !_alExpanded; _alKey = ''; alertStackTick(); }
(function alertStackWatch() {
  const st = document.getElementById('alert-stack');
  if (!st) return;
  let q = false;
  const run = () => { q = false; try { alertStackTick(); } catch (e) { _swallow(e); } };
  try {
    new MutationObserver(() => { if (!q) { q = true; Promise.resolve().then(run); } })
      .observe(st, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], characterData: true });
  } catch (e) { _swallow(e); }
  // 띠는 class · 글 · 자식이 바뀔 때 지켜보기로 곧장 고친다 — 주기 확인은 놓친 것이 없나 보는 안전망(5초)
  appEvery('alertStack', 5000, run, { visual: true });
  run();
})();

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
let _mapStatusLast = '', _mapStatusKey = '';
// 지도 폭(칩을 몇 개 보일지) — 크기가 바뀔 때 ResizeObserver 가 알려 준다(매초 재지 않는다)
let _mapWrapW = 0, _mapStatusRO = null;
function _mapStatusTick(g) {
  const el = document.getElementById('map-status');
  if (!el) return;
  // 넘치면 중요한 몇 개만 남기고 접는다(아래 mapStatusCompact — 폰 3개 · 넓은 화면 6개)
  const wrap = document.getElementById('map-wrap');
  if (!_mapStatusRO) _alertStackWatchSize(wrap, el);
  const w = _mapWrapW || (wrap ? wrap.clientWidth : 0);
  let h = mapStatusHtml(g && g.fix);
  // 칩 글 · 폭 단계 · 펼침이 그대로면 접기(틀 만들어 읽기) · 그림 바꾸기를 다시 하지 않는다 — 매초 도는 일 중 가장 무거웠다
  const key = h + '|' + (w >= 700) + '|' + _stExpanded;
  if (key === _mapStatusKey) return;
  _mapStatusKey = key;
  h = mapStatusCompact(h, w >= 700 ? 6 : 3);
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
// 중요한 것부터 남기고 나머지는 숨긴다 — 다른 항공기(팀원 · 주변 항공기) > 비행계획 지점 · 장애물 높이 >
// 내 포인트 > 선박 · 공항 > VOR·LOC · VFR 보고지점 · 헬기장 > 활주로 번호 · NDB > 픽스.
// 기호는 그대로 두고 글자만 숨긴다 — 확대하면 다시 나온다. 다른 항공기 이름표는 다른 항공기 이름표에만 가린다.
const LBL_PRIO = [['.team-l', 8], ['.tfc-l', 7], ['.wp-lbl', 6], ['.hz-lbl', 6], ['.tp-lbl', 5], ['.ais-l', 4], ['.apt-lbl', 4],
  ['.vor-lbl', 3], ['.vfr-lbl', 3], ['.heli-lbl', 3], ['.rwy-num', 2], ['.ndb-lbl', 2], ['.fix-lbl', 1]];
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

// 버튼 줄을 접으면 레이어 묶음도 접어 둔다(다시 펴면 짧은 줄로 돌아온다) — 줄을 그릴 때 알려 준다(10-mappanel)
appOn('maprail:toggle', open => { if (!open && lyrGroupOpen) toggleLayerGroup(false); });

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

appRegister({ toggleLayerGroup, mapStatusMore, alertMoreToggle });
