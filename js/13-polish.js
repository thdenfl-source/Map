// ══════════════════════════════════════════════════════════════════
//  13-polish — 화면 다듬기(기능이 늘며 붐빈 곳)
//    · 지도 상태 칩: 중요한 3개만 한 줄, 나머지는 '⋯ +n' 로 접기
//    · 경보 띠: 가장 위험한 2개만, 나머지는 '+n' — 누르면 모두
//    · 지도 기호 보기(범례 한 장)            · T-CUT [전방 | 경로] 전환 단추
// ══════════════════════════════════════════════════════════════════

// ── 색 규칙(경보 띠 · 칩 · 기호 공통) ────────────────────────────────
//   빨강 = 경고(지금 바로 행동: 지형·장애물·공역 진입·위치 상실·GPS 오차 큼)
//   주황 = 주의(곧 문제: 공역 접근·장애물 여유 부족·DR·정확도 낮음·개인 기준 미달)
//   청록 = 안내(VNAV·선회 예고·통과) — 띠는 이 순서로, 같은 색이면 종류 순서로 쌓는다.

// ── 상태 칩 ─────────────────────────────────────────────────────────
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
// 그리기는 12-design.js _mapStatusTick 이 mapStatusCompact 로 접어서 한다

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

// ── 지도 기호 보기 ──────────────────────────────────────────────────
const _lgSvg = (w, h, body) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block">${body}</svg>`;
const LEGEND = [
  ['경로 · 항법', [
    [_lgSvg(46, 14, '<line x1="2" y1="7" x2="44" y2="7" stroke="#000" stroke-opacity=".35" stroke-width="4.5"/><line x1="2" y1="7" x2="44" y2="7" stroke="#ffee00" stroke-width="2.5" stroke-dasharray="8 5"/>'), '비행계획 경로(노랑 점선)'],
    [_lgSvg(46, 22, '<path d="M2 20 L18 20 Q30 20 30 8 L30 2" fill="none" stroke="#ffee00" stroke-width="2.5" stroke-dasharray="8 5"/>'), '선회 호 — 지금 속도의 선회 반경'],
    [_lgSvg(46, 14, '<circle cx="12" cy="7" r="5" fill="#ffee00" stroke="#000" stroke-width="2"/><circle cx="34" cy="7" r="5" fill="#ff5a1f" stroke="#000" stroke-width="2"/>'), '웨이포인트 · 활성 지점(주홍)'],
    [_lgSvg(46, 14, '<line x1="2" y1="7" x2="44" y2="7" stroke="#ff6e6e" stroke-width="1.5" stroke-dasharray="3 5"/><circle cx="16" cy="7" r="3" fill="#ff6e6e" stroke="#000"/><circle cx="38" cy="7" r="3" fill="#ff6e6e" stroke="#000"/>'), '진행 예측선 — 1·2·5분 뒤 위치'],
    [_lgSvg(46, 22, '<circle cx="23" cy="11" r="9" fill="#00e5ff" fill-opacity=".1" stroke="#00e5ff"/><circle cx="23" cy="11" r="2" fill="#00e5ff"/>'), 'GPS 오차 원(정확도 반경)'],
  ]],
  ['장애물 · 안전', [
    [_lgSvg(46, 14, '<line x1="2" y1="7" x2="44" y2="7" stroke="#ff7043" stroke-width="2.2"/><path d="M10 10 L14 4 L18 10 M28 10 L32 4 L36 10" fill="none" stroke="#ff7043" stroke-width="2"/>'), '송전선 — 실선 + 철탑 ㅅ 눈금'],
    [_lgSvg(46, 14, '<line x1="4" y1="7" x2="42" y2="7" stroke="#e040fb" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="0.1 7"/>'), '삭도 · 케이블카(굵은 점)'],
    [_lgSvg(46, 18, '<path d="M23 2 L28.5 16 M23 2 L17.5 16 M19.6 10.5 H26.4" stroke="#ff7043" stroke-width="1.8" fill="none" stroke-linecap="round"/><circle cx="23" cy="3" r="1.6" fill="#ffccbc"/>'), '안테나 · 철탑 · 굴뚝 (394′ = 높이 ft, ? = 추정)'],
    ['<div class="msa-lbl lg"><b>2</b><small>3</small></div>', 'MSA 격자 2,300ft — 옅으면 먼 칸, 주황은 지금 고도보다 높은 칸, 빨강은 지금 칸보다 낮게 남'],
  ]],
  ['시설', [
    ['<div class="heli-sym lg">H</div>', '헬기장 · 헬리패드(OSM)'],
    ['<div class="heli-sym hosp lg">H</div>', '병원 헬리패드'],
    [_lgSvg(46, 16, '<circle cx="23" cy="8" r="6" fill="none" stroke="#c77dff" stroke-dasharray="1.5 2"/><circle cx="23" cy="8" r="2.5" fill="#c77dff"/>'), 'NDB'],
  ]],
  ['경보 색', [
    ['<span class="lg-al red">빨강</span>', '경고 — 지금 바로: 지형 · 장애물 · 공역 진입 · 위치 상실'],
    ['<span class="lg-al amber">주황</span>', '주의 — 곧 문제: 공역 접근 · 여유 부족 · DR · GPS 정확도'],
    ['<span class="lg-al cyan">청록</span>', '안내 — VNAV · 선회 예고 · 공역 위/아래 통과'],
  ]],
];
function legendHtml() {
  return `<div class="lg-head">지도 기호<span data-act="legendClose">✕</span></div>` +
    LEGEND.map(([h, rows]) => `<div class="lg-sec"><div class="lg-h">${h}</div>` +
      rows.map(([sym, txt]) => `<div class="lg-row"><div class="lg-sym">${sym}</div><div class="lg-t">${txt}</div></div>`).join('') + `</div>`).join('') +
    `<div class="lg-note">장애물 · 헬기장은 OpenStreetMap 자료(참고용)입니다.</div>`;
}
function legendOpen() {
  let bg = document.getElementById('legend-back');
  if (!bg) {
    bg = document.createElement('div'); bg.id = 'legend-back';
    bg.innerHTML = '<div id="legend-sheet" role="dialog" aria-label="지도 기호"></div>';
    bg.addEventListener('click', e => { if (e.target === bg) legendClose(); });
    document.body.appendChild(bg);
  }
  bg.querySelector('#legend-sheet').innerHTML = legendHtml();
  bg.classList.add('open');
}
function legendClose() { const bg = document.getElementById('legend-back'); if (bg) bg.classList.remove('open'); }
appOn('layers:rows', () => `<div class="lg-open" data-act="legendOpen">🔣 지도 기호 보기</div>`);
if (typeof _SETTINGS_EXTRA !== 'undefined')
  _SETTINGS_EXTRA.push({ grp: 'display', fn: (TOG, ACT) => ACT(act('legendOpen'), '🔣 지도 기호 보기', '경로 · 장애물 · 헬기장 · MSA · 경보 색이 무엇인지 한 장에') });

// ── T-CUT [전방 | 경로] ─────────────────────────────────────────────
// 종전에는 제목을 눌러야 바뀌어 알기 어려웠다 — 패널 왼쪽 위에 두 칸 단추
(function tcutSeg() {
  const tc = document.getElementById('terrain-cut');
  if (!tc || document.getElementById('tcut-seg')) return;
  const seg = document.createElement('div');
  seg.id = 'tcut-seg';
  seg.innerHTML = `<button data-act="vsdSetMode" data-arg='["fwd"]'>전방</button><button data-act="vsdSetMode" data-arg='["route"]'>경로</button>`;
  tc.appendChild(seg);
  const t = document.getElementById('tcut-title');
  if (t) { t.removeAttribute('data-act'); t.removeAttribute('title'); }
  _tcutSegSync();
})();
function _tcutSegSync() {
  document.querySelectorAll('#tcut-seg button').forEach(b => b.classList.toggle('on', b.getAttribute('data-arg').includes(vsdMode)));
}
function vsdSetMode(m) {
  if (m !== vsdMode) vsdToggleMode();
  _tcutSegSync();
}
appOn('tcut:drawn', _tcutSegSync);

appRegister({ mapStatusMore, alertMoreToggle, legendOpen, legendClose, vsdSetMode });
