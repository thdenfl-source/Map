// ══════════════════════════════════════════════════════════════════
//  16-iconui — 아이콘 마무리: 위쪽 탭 · 지도 기호 보기 · 이름표 · 홈 화면 바로가기
// ══════════════════════════════════════════════════════════════════
//   · 위쪽 탭 — 창(PFD · MAP · CDU)과 AHRS · GPS 는 글자만(검은 바탕 · 흰 글자, 켜진 것은 밑줄 ·
//     AHRS · GPS 는 점등 점), 나눠 보기 · ⟳ 는 아이콘
//   · 지도 기호 보기에 새 기호(내 항공기 · 거리 링 · 십자 · 경보 세 단계 모양)
//   · 아이콘만 있는 단추에 이름(aria-label) — 길게 누르면 그 이름을 잠깐 띄운다
//   · 홈 화면 바로가기(지도 · NRST · PLAN) — manifest shortcuts 의 ?go= 를 받는다

// ── 위쪽 탭 ─────────────────────────────────────────────────────────
const TAB_ICONS = { pfd: 'gauge', map: 'map', plan: 'route', cdu: 'keypad' };
// 그림은 뺐다 — 글자만(검은 바탕 · 흰 글자). 나눠 보기 · 새로고침만 아이콘으로 둔다
function tabLabel(btn, ic, txt) {
  if (!btn) return;
  const h = `<span class="tab-t">${txt}</span>`;
  if (btn._tabH !== h) { btn._tabH = h; btn.innerHTML = h; }
}
(function tabsInit() {
  document.querySelectorAll('#phone-bar [data-nav]').forEach(b => {
    const n = b.dataset.nav;
    if (TAB_ICONS[n]) tabLabel(b, TAB_ICONS[n], b.textContent.trim());
    b.setAttribute('aria-label', `${b.textContent.trim()} 화면`);
  });
  const a = document.getElementById('phone-ahrs-btn');
  if (a) { tabLabel(a, 'attitude', 'AHRS'); a.setAttribute('aria-label', 'AHRS 자세 시현 켜기/끄기'); }
  const g = document.getElementById('phone-gps-btn');
  if (g) { tabLabel(g, 'gps', 'GPS'); g.setAttribute('aria-label', 'GPS 켜기/끄기'); }
  const r = document.getElementById('phone-reload-btn');
  if (r) { r.innerHTML = icon('refresh'); r.setAttribute('aria-label', '새로고침(상태 초기화)'); }
  const sp = document.getElementById('phone-split-btn');
  if (sp) { sp.innerHTML = icon('split'); sp.setAttribute('aria-label', '나눠 보기'); }
})();
// AHRS 는 'on' 으로 켜짐을 표시한다 — GPS('active')와 같은 점등이 되게 맞춘다
(function ahrsLit() {
  const a = document.getElementById('phone-ahrs-btn');
  if (!a) return;
  const sync = () => { const on = a.classList.contains('on'); if (a.classList.contains('active') !== on) a.classList.toggle('active', on); };
  try { new MutationObserver(sync).observe(a, { attributes: true, attributeFilter: ['class'] }); } catch (e) { _swallow(e); }
  sync();
})();

// ── 지도 기호 보기 — 새로 생긴 기호 ───────────────────────────────────
(function legendMore() {
  if (typeof LEGEND === 'undefined') return;
  const ac = (() => { try { const h = makeAircraftIcon(0).options.html; const m = h.match(/<svg[\s\S]*<\/svg>/); return m ? m[0].replace(/width="\d+" height="\d+"/, 'width="30" height="30"') : ''; } catch (e) { return ''; } })();
  const sv = (w, h, body) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block">${body}</svg>`;
  LEGEND.unshift(['내 위치 · 지도 가운데', [
    [ac, '내 항공기 — 흰 헬기 · 청록 점이 기수'],
    [sv(46, 22, '<circle cx="23" cy="11" r="5" fill="none" stroke="#00e5ff" stroke-dasharray="2 2.5"/><circle cx="23" cy="11" r="10" fill="none" stroke="#00e5ff" stroke-dasharray="2 2.5"/><circle cx="33" cy="11" r="1.5" fill="#00e5ff"/>'), '거리 링 — 축척에 맞춰 반지름을 저절로 고른다(이름표가 반지름)'],
    [sv(46, 22, '<path d="M23 3v16M15 11h16" stroke="#000" stroke-width="4"/><path d="M23 3v16M15 11h16" stroke="#fff" stroke-width="2"/>'), '지도 가운데(십자) — 지도를 손으로 옮겼을 때만 보인다'],
    [sv(46, 14, '<line x1="4" y1="7" x2="42" y2="7" stroke="#ff1744" stroke-width="2.5"/><path d="M42 7l-6-4v8z" fill="#ff1744"/>'), '속도 벡터 — 1분 뒤 자리'],
  ]]);
  const sec = LEGEND.find(s => s[0] === '경보 색');
  if (sec) {
    sec[0] = '경보 세 단계 — 색 · 모양 · 이름표';
    sec[1] = [
      [`<span class="lg-al red">${icon('warn', 's')} 경고</span>`, '지금 바로: 지형 · 장애물 · 공역 진입 · 위치 상실 (깜빡임)'],
      [`<span class="lg-al amber">${icon('caution', 's')} 주의</span>`, '곧 문제: 공역 접근 · 여유 부족 · DR · GPS 정확도'],
      [`<span class="lg-al cyan">${icon('info', 's')} 안내</span>`, 'VNAV · 선회 예고 · 공역 위/아래 통과 — 누르면 확인(작게)'],
    ];
  }
})();

// ── 아이콘만 있는 단추에 이름 ───────────────────────────────────────
// 화면 낭독기(VoiceOver · TalkBack)는 그림만 있는 단추를 '단추' 라고만 읽는다.
// title · 아이콘 종류 · 기호로 이름을 붙이고, 길게 누르면 그 이름을 잠깐 띄운다(장갑 · 처음 쓰는 사람).
const ARIA_BY_IC = {
  x: '닫기', more: '더 보기', plus: '추가', back: '뒤로', refresh: '새로고침', speaker: '음성 알림 켜기/끄기', mute: '음성 알림 켜기/끄기',
  home: '홈', gear: '설정', edit: '고치기', trash: '지우기', copy: '복사', search: '찾기', grip: '끌어서 순서 변경', hold: '홀딩 패턴',
  direct: '바로 가기(D→)', nrst: '가까운 공항', layers: '레이어', ruler: '거리 자', folder: '보관함', save: '저장', qr: 'QR 로 보내기',
};
const ARIA_BY_TXT = { '✕': '닫기', '×': '닫기', '⋯': '더 보기', '＋': '추가', '+': '추가', '−': '빼기', '-': '빼기', '▲': '위로', '▼': '아래로',
  '▴': '접기', '▾': '펼치기', '↕': '맞바꾸기', '◀': '이전', '▶': '다음', '⟳': '새로고침', '↻': '새로고침', '✎': '고치기', '⬆': '위로', '⬇': '아래로' };
const ARIA_SEL = 'button, [data-act], [data-onclick], .nav-btn, .fp-nav-btn';
function _ariaText(el) {
  // 아이콘(svg)을 뺀 글
  let t = '';
  el.childNodes.forEach(n => { if (n.nodeType === 3) t += n.nodeValue; else if (n.nodeType === 1 && n.tagName !== 'svg' && !n.classList.contains('sr-only')) t += n.textContent; });
  return t.replace(/\s+/g, ' ').trim();
}
function ariaLabelPass(root) {
  let n = 0;
  (root || document).querySelectorAll(ARIA_SEL).forEach(el => {
    if (el.hasAttribute('aria-label') && !el.dataset.icOnly) return;
    const t = _ariaText(el);
    const glyph = t && t.length <= 2 && !/[0-9A-Za-z가-힣]/.test(t);
    if (t && !glyph) return;                                    // 글이 있으면 그 글이 이름이다
    const svg = el.querySelector(':scope > svg.ic, :scope > span > svg.ic');
    if (!svg && !glyph) return;                                 // 빈 칸(자리 채움) 등
    const name = el.getAttribute('title') || (svg && ARIA_BY_IC[svg.dataset.ic]) || (glyph && ARIA_BY_TXT[t]) || '';
    if (!name) return;
    if (el.getAttribute('aria-label') !== name) el.setAttribute('aria-label', name);
    if (!el.dataset.icOnly) el.dataset.icOnly = '1';
    if (!el.hasAttribute('role') && el.tagName !== 'BUTTON' && el.tagName !== 'A') el.setAttribute('role', 'button');
    n++;
  });
  return n;
}
(function ariaObserve() {
  let t = 0;
  const run = () => { t = 0; try { ariaLabelPass(document); } catch (e) { _swallow(e); } };
  try {
    new MutationObserver(muts => {
      if (t) return;
      if (!muts.some(m => m.target && m.target.closest && !m.target.closest('.leaflet-marker-pane, .leaflet-tile-pane, .leaflet-overlay-pane, #map-databar'))) return;
      t = setTimeout(run, 400);
    }).observe(document.body, { childList: true, subtree: true });
  } catch (e) { _swallow(e); }
  setTimeout(run, 0);
})();
// 길게 누르면 이름을 잠깐 — 누르는 일은 그대로 한다
(function icTipInit() {
  let timer = 0, tip = null, x0 = 0, y0 = 0;
  const hide = () => { clearTimeout(timer); timer = 0; if (tip) { const t = tip; tip = null; setTimeout(() => t.remove(), 900); } };
  document.addEventListener('pointerdown', e => {
    const el = e.target.closest && e.target.closest('[data-ic-only]');
    if (!el) return;
    x0 = e.clientX; y0 = e.clientY;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const r = el.getBoundingClientRect();
      tip = document.createElement('div');
      tip.className = 'ic-tip'; tip.setAttribute('role', 'tooltip');
      tip.textContent = el.getAttribute('aria-label') || '';
      document.body.appendChild(tip);
      const w = tip.offsetWidth, h = tip.offsetHeight;
      tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)) + 'px';
      tip.style.top = (r.top - h - 8 > 4 ? r.top - h - 8 : r.bottom + 8) + 'px';
    }, 450);
  }, true);
  document.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) hide(); }, true);
  ['pointerup', 'pointercancel'].forEach(n => document.addEventListener(n, hide, true));
})();

// ── 홈 화면 바로가기(manifest shortcuts) — index.html?go=map | nrst | plan ──
(function shortcutGo() {
  let go = null;
  try { go = new URLSearchParams(location.search).get('go'); } catch (e) { _swallow(e); }
  if (!go) return;
  setTimeout(() => {
    try {
      if (go === 'nrst' && typeof nrstOpen === 'function') nrstOpen();
      else if (['map', 'plan', 'pfd', 'cdu'].includes(go)) navGo(go);
    } catch (e) { _swallow(e); }
  }, 300);
})();

// ── CDU 도구(Utilities) — 글씨를 흰색으로(어두운 칸 위 흐린 글씨가 읽기 어려웠다) ──
appOn('cdu:screen', (mode, container) => {
  try { if (container) container.classList.toggle('util-white', mode === 'UTIL'); } catch (e) { _swallow(e); }
});
