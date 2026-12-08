// ══════════════════════════════════════════════════════════════════
//  18-design — 쓰기 편하게 · 보기 좋게(디자인 다듬기 20)
// ══════════════════════════════════════════════════════════════════
// · CDU · PLAN 제목과 아래 단추를 한국어로(항공 약어만 영어)
// · 화면 시트 — 일반 / 야간 / 햇빛(고대비) · 앱 밝기 · 글자 크기
// · 지도 ＋/− 확대 단추 · Obstacle 단추(안전고도 · 장애물을 골라 켠다) · 내 비행기 기호 크기
// · 비행장 정보 찾기 · 가까운 순 · 즐겨찾기(★) · 최근 공항
// · 내 기체(계획 속도 · 연료 소모 · 예비) · 처음 켤 때 1분 설정
// · 탭 줄을 아래로 · PLAN · CDU 에서 옆으로 밀어 앞뒤 화면


// ── 1. 제목 · 아래 단추 한국어 ─────────────────────────────────────
const DS_TITLE = {
  'Home': '홈', 'Settings': '설정', 'Airfield Info': '비행장 정보', 'Charts': '차트', 'Diagnostics': '진단 기록',
  'NRST': 'NRST · 가까운 공항', 'EMERGENCY': '비상', 'GPS Altitude': 'GPS 고도', 'Flight Log': '비행 기록',
  'Personal Minimums': '개인 최저 기상', 'Flight Times': '이착륙 시각', 'Preflight Briefing': '출발 전 브리핑',
  'Data Validity': '자료 유효기간', 'Track & Point': '포인트 · 트랙',
  'ACTIVE FLIGHT PLAN': '비행계획', 'ADD WAYPOINT': '지점 추가', 'IDENT ENTRY': '지점 이름 넣기',
  'LATITUDE ENTRY': '위도 넣기', 'LONGITUDE ENTRY': '경도 넣기', 'IFR PROCEDURES': 'IFR 절차', 'USER SID': '내 SID',
  'ADDRESS / PLACE': '주소 · 지명', 'FLIGHT PLAN LIBRARY': '비행계획 보관함', 'Utilities — Menu': '도구',
};
const DS_TITLE_PRE = [[/^Utilities — /, '도구 — '], [/^WAYPOINT — /, '지점 — '], [/^HOLDING — /, '홀딩 — '], [/^REF POINT\s*/, '기준점 '], [/^WPT — /, '지점 — ']];
const DS_FOOT = { Home: '홈', Setting: '설정', Settings: '설정', Back: '뒤로', Enter: '확인' };
function dsTitleKo(t) {
  const s = String(t || '').trim();
  if (DS_TITLE[s]) return DS_TITLE[s];
  for (const [re, ko] of DS_TITLE_PRE) if (re.test(s)) return s.replace(re, ko).trim();
  return s;
}
function _dsKoScreen(title, footer) {
  if (title) { const k = dsTitleKo(title.textContent); if (k !== title.textContent) title.textContent = k; }
  if (footer) footer.querySelectorAll('.nav-btn, .fp-nav-btn').forEach(b => {
    const n = [...b.childNodes].reverse().find(x => x.nodeType === 3 && x.textContent.trim());
    if (n && DS_FOOT[n.textContent.trim()]) n.textContent = DS_FOOT[n.textContent.trim()];
  });
}
appOn('cdu:screen', (mode, container, footer, title) => _dsKoScreen(title, footer));
appOn('fp:screen', (mode, area, title, footer) => _dsKoScreen(title, footer));

// ── 6 · 8 · 9. 화면 — 일반 / 야간 / 햇빛 · 밝기 · 글자 크기 ──────────────
// 햇빛(고대비): 낮 조종석 햇빛 아래 짙은 남색 바탕의 회색 글자는 날아간다 — 검정 바탕 · 흰 굵은 글자 · 대비 올리기.
// 밝기: 기기 설정까지 가지 않고 앱 위에 어두운 막을 깐다(0~70%).
let dsSunMode = appStore.get('dsSun', false) === true;
let dsDim = Math.max(0, Math.min(0.7, +appStore.get('dsDim', 0) || 0));
function dsApplyDisplay() {
  document.body.classList.toggle('sun-mode', dsSunMode && !nightMode);
  let ov = document.getElementById('ds-dim');
  if (!ov) { ov = document.createElement('div'); ov.id = 'ds-dim'; document.body.appendChild(ov); }
  ov.style.opacity = String(dsDim);
  ov.style.display = dsDim > 0 ? 'block' : 'none';
}
function dsMode(m) {
  if (m === 'night') { dsSunMode = false; if (!nightMode) toggleNightMode(); }
  else if (m === 'sun') { dsSunMode = true; if (nightMode) toggleNightMode(); }
  else { dsSunMode = false; if (nightMode) toggleNightMode(); }
  appStore.set('dsSun', dsSunMode);
  dsApplyDisplay();
  _dsSheetRefresh();
}
function dsDimSet(v) {
  dsDim = Math.max(0, Math.min(0.7, +v || 0));
  appStore.set('dsDim', dsDim);
  dsApplyDisplay();
}
function _dsCurMode() { return nightMode ? 'night' : dsSunMode ? 'sun' : 'day'; }
function dsDisplayHtml() {
  const m = _dsCurMode(), sc = uiScaleGet();
  const seg = (k, ic, t, sub) => `<div class="ds-seg${m === k ? ' on' : ''}" ${act('dsMode', k)}>${icon(ic, 's')}<b>${t}</b><span>${sub}</span></div>`;
  // 앞뒤 칸 — 글자 · 대비 한 번에 바꾸기 · 글자 굵게(23-help)
  return appCollect('ds:display:top').join('') +
    `<div class="ds-row">${seg('day', 'sun', '일반', '기본 화면')}${seg('night', 'moon', '야간', '어둡게 · 붉은 딤')}${seg('sun', 'bulb', '햇빛', '고대비 · 굵게')}</div>` +
    `<div class="ds-h">앱 밝기 <span id="ds-dim-v">${Math.round((1 - dsDim) * 100)}%</span></div>` +
    `<input id="ds-dim-r" type="range" min="0" max="70" step="5" value="${Math.round(dsDim * 100)}" aria-label="앱 밝기">` +
    `<div class="ds-h">글자 크기</div><div class="ds-row">` +
    UI_SCALES.map(v => `<div class="ds-seg sm${Math.abs(sc - v) < 0.01 ? ' on' : ''}" ${act('dsScale', v)}><b style="font-size:${Math.round(12 * v)}px">가</b><span>${Math.round(v * 100)}%</span></div>`).join('') + `</div>` +
    appCollect('ds:display:bottom').join('');
}
function dsDisplayOpen() {
  const sh = uiSheetOpen('display', `${icon('sun')} 화면 — 밝기 · 글자`, dsDisplayHtml());
  _dsBindRange(sh);
}
function _dsBindRange(root) {
  const r = (root || document).querySelector('#ds-dim-r');
  if (!r) return;
  r.addEventListener('input', () => { dsDimSet(+r.value / 100); const v = document.getElementById('ds-dim-v'); if (v) v.textContent = `${Math.round((1 - dsDim) * 100)}%`; });
}
function dsScale(v) { try { uiScaleSet(+v); } catch (e) { _swallow(e); } _dsSheetRefresh(); }
function _dsSheetRefresh() {
  const b = document.querySelector('.ui-sheet[data-sheet="display"] .ui-sheet-body, #ui-sheet[data-id="display"] .sh-body');
  if (b) { b.innerHTML = dsDisplayHtml(); _dsBindRange(b); }
  if (window.currentMode === 'SETTINGS') { try { switchMode('SETTINGS'); } catch (e) { _swallow(e); } }
}
// 야간 모드를 다른 곳(설정 · 일몰 제안)에서 바꿔도 햇빛 모드와 엇갈리지 않게
appOn('night:toggled', () => { if (nightMode && dsSunMode) { dsSunMode = false; appStore.set('dsSun', false); } dsApplyDisplay(); });
dsApplyDisplay();

// ── 10 · 11 · 13. 지도 — ＋/− · 레이어 묶음 · 내 비행기 기호 ───────────────
(function dsMapInit() {
  const wrap = document.getElementById('map-wrap');
  if (!wrap || document.getElementById('ds-zoom')) return;
  const z = document.createElement('div');
  z.id = 'ds-zoom';
  z.innerHTML = `<button data-act="dsZoom" data-arg='[1]' aria-label="확대" title="확대">＋</button><button data-act="dsZoom" data-arg='[-1]' aria-label="축소" title="축소">−</button>`;
  wrap.appendChild(z);
  // 더 보기 서랍에 '화면' 단추
  const more = document.getElementById('map-more');
  if (more && !document.getElementById('ds-display-btn')) {
    const b = document.createElement('button');
    b.id = 'ds-display-btn'; b.className = 'sim-btn'; b.setAttribute('data-act', 'dsDisplayOpen');
    b.innerHTML = `${icon('sun')}<span>화면</span>`;
    more.appendChild(b);
  }
  // 레이어 단추 — 아이콘과 이름(켜지면 색이 들어온다)
  const LB = { 'wind-btn': ['wind', '바람'], 'notam-btn': ['warn', 'NOTAM'], 'awy-btn': ['info', 'INFO'] };
  Object.keys(LB).forEach(id => { const b = document.getElementById(id); if (b) { b.innerHTML = `${icon(LB[id][0])}<span>${LB[id][1]}</span>`; b.classList.add('ds-lyr'); } });
  const g = document.getElementById('lyr-group');
  if (g && !document.getElementById('ds-obst')) {
    // Obstacle — 누르면 아래에 '안전고도 · 장애물(고압선)' 이 펼쳐지고, 각각 켜고 끈다
    const p = document.createElement('div');
    p.id = 'ds-obst';
    p.innerHTML = `<button id="ds-obst-btn" data-act="dsObstOpen" aria-expanded="false" title="장애물 — 안전고도 · 장애물(고압선) 표시 고르기">${icon('caution')}<span>장애물</span></button>` +
      `<div id="ds-obst-sub">` +
      `<button data-obst="msa" data-act="dsObstSet" data-arg='["msa"]' aria-pressed="false" title="최저 안전 고도 격자">안전고도</button>` +
      `<button data-obst="obst" data-act="dsObstSet" data-arg='["obst"]' aria-pressed="false" title="장애물 · 고압선(송전선) · 철탑">장애물<small>고압선</small></button>` +
      `</div>`;
    g.appendChild(p);
    setTimeout(dsObstSync, 0);
  }
})();
function dsZoom(d) {
  // 3D 화면에서는 3D 지도를 키운다(외부 보기에서는 이 단추 대신 카메라 손잡이 — 31-view3d)
  if (typeof _view3dOn !== 'undefined' && _view3dOn && _ml3d) { try { _ml3d.easeTo({ zoom: _ml3d.getZoom() + (d > 0 ? 1 : -1), duration: 250 }); } catch (e) { _swallow(e); } return; }
  try { leafMap.setZoom(leafMap.getZoom() + (d > 0 ? 1 : -1)); } catch (e) { _swallow(e); }
}
// Obstacle — 안전고도(MSA 격자) · 장애물(고압선 · 철탑)을 고른다. 하나라도 켜지면 단추에 불
let dsObstOpenNow = false;
function dsObstOn(k) {
  if (k === 'msa') return typeof msaGridOn !== 'undefined' && !!msaGridOn;
  if (k === 'obst') return typeof obstLayerOn !== 'undefined' && !!obstLayerOn;
  return false;
}
function dsObstSync() {
  const box = document.getElementById('ds-obst'); if (!box) return;
  const btn = document.getElementById('ds-obst-btn'), sub = document.getElementById('ds-obst-sub');
  box.querySelectorAll('button[data-obst]').forEach(b => {
    const on = dsObstOn(b.dataset.obst);
    b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  btn.classList.toggle('on', dsObstOn('msa') || dsObstOn('obst'));
  btn.classList.toggle('open', dsObstOpenNow);
  btn.setAttribute('aria-expanded', dsObstOpenNow ? 'true' : 'false');
  sub.classList.toggle('open', dsObstOpenNow);
  try { _lyrRender(); } catch (e) { _swallow(e); }
}
function dsObstOpen(force) {
  dsObstOpenNow = typeof force === 'boolean' ? force : !dsObstOpenNow;
  dsObstSync();
}
function dsObstSet(k) {
  try { if (k === 'msa') msaToggle(); else if (k === 'obst') obstToggle(); else return; } catch (e) { _swallow(e); }
  dsObstSync();
  const NM = { msa: '안전고도 격자', obst: '장애물 · 고압선' };
  uiToast(`${NM[k]} ${dsObstOn(k) ? '켬' : '끔'}`);
}
// 내 비행기 기호 크기 — 위성지도 위에서 묻히지 않게 검은 테두리는 늘, 크기는 고른다
const DS_AC_SIZES = { s: 0.85, m: 1, l: 1.3 };
let dsAcSize = appStore.get('dsAcSize', 'm');
function dsAcApply() {
  document.documentElement.style.setProperty('--ac-scale', String(DS_AC_SIZES[dsAcSize] || 1));
}
dsAcApply();
function dsAcSizeSet(k) { if (!DS_AC_SIZES[k]) return; dsAcSize = k; appStore.set('dsAcSize', k); dsAcApply(); if (window.currentMode === 'SETTINGS') switchMode('SETTINGS'); }

// ── 15. 즐겨찾기 · 최근 공항 ──────────────────────────────────────
let dsFav = appStore.get('dsFavApt', []) || [];
let dsRecent = appStore.get('dsRecentApt', []) || [];
function dsIsFav(icao) { return dsFav.includes(icao); }
function dsFavToggle(icao) {
  const k = String(icao || '').toUpperCase(); if (!k) return;
  dsFav = dsIsFav(k) ? dsFav.filter(x => x !== k) : [k].concat(dsFav).slice(0, 12);
  appStore.set('dsFavApt', dsFav);
  uiToast(dsIsFav(k) ? `★ ${k} 즐겨찾기` : `☆ ${k} 즐겨찾기 뺌`);
  try { if (['NRST', 'AIRFIELD'].includes(window.currentMode)) switchMode(window.currentMode); } catch (e) { _swallow(e); }
}
function dsRecentPush(icao) {
  const k = String(icao || '').toUpperCase();
  if (!k || !AIRPORTS_KR.some(a => a.icao === k)) return;
  dsRecent = [k].concat(dsRecent.filter(x => x !== k)).slice(0, 5);
  appStore.set('dsRecentApt', dsRecent);
}
// 공항으로 가는 길목에서 최근에 남긴다 — D→ · NRST · 기준 공항 · 비행장 정보
appOn('wp:select', () => { try { const w = S.wps[S.awp]; if (w) dsRecentPush(w.ident); } catch (e) { _swallow(e); } });
['nrstDirect', 'emergRefPick', 'mapDirectToPoint'].forEach(n => {
  const f = window[n];
  if (typeof f !== 'function' || f._dsWrapped) return;
  const w = function (a) { try { dsRecentPush(a); } catch (e) { _swallow(e); } return f.apply(this, arguments); };
  w._dsWrapped = true;
  window[n] = w;
  try { if (APP_ACT[n] === f) APP_ACT[n] = w; } catch (e) { _swallow(e); }
});
function dsQuickApts() {
  const seen = new Set(), out = [];
  dsFav.concat(dsRecent).forEach(k => { if (seen.has(k)) return; seen.add(k); const a = AIRPORTS_KR.find(x => x.icao === k); if (a) out.push({ a, fav: dsIsFav(k) }); });
  return out.slice(0, 8);
}
function dsQuickHtml(actName) {
  const L = dsQuickApts();
  if (!L.length) return '';
  return `<div class="ds-quick">` + L.map(x => `<span class="ds-qa${x.fav ? ' fav' : ''}" ${act(actName, x.a.icao, x.a.lat, x.a.lon)}>${x.fav ? '★' : '↺'} ${x.a.icao}<small>${escHtml(x.a.name)}</small></span>`).join('') + `</div>`;
}
function dsQuickDto(icao, lat, lon) { try { dtoPick(icao, lat, lon); } catch (e) { _swallow(e); } }
// D→ 시트 맨 위에(찾는 말이 없을 때 — 15-mapui dtoListHtml)
appOn('dto:top', () => dsQuickHtml('dsQuickDto'));
// NRST 줄 · 비행장 정보 줄에 ★
appOn('cdu:screen', (mode, container) => {
  if (mode === 'NRST') {
    container.querySelectorAll('.nrst-row').forEach(r => {
      const d = r.querySelector('[data-act="nrstDirect"]'); if (!d) return;
      let icao = ''; try { icao = JSON.parse(d.dataset.arg)[0]; } catch (e) { return; }
      const id = r.querySelector('.nrst-id');
      if (id && !r.querySelector('.ds-star')) id.insertAdjacentHTML('afterbegin', `<span class="ds-star${dsIsFav(icao) ? ' on' : ''}" ${act('dsFavToggle', icao)} title="즐겨찾기" aria-label="즐겨찾기">${dsIsFav(icao) ? '★' : '☆'}</span>`);
    });
  }
  if (mode === 'AIRFIELD') dsAfldEnhance(container);
  if (mode === 'SETTINGS') dsSettingsEnhance(container);
});

// ── 14. 비행장 정보 — 찾기 · 가까운 순 · 즐겨찾기 먼저 ──────────────────
let dsAfldQ = '', dsAfldSort = appStore.get('dsAfldSort', 'near');
function _dsAfldLatLon(i) {
  try { const a = AIRFIELD_INFO[i]; const ic = _afldIcao(a); const p = AIRPORTS_KR.find(x => x.icao === ic); return p ? { icao: ic, lat: p.lat, lon: p.lon } : { icao: ic }; } catch (e) { return {}; }
}
function dsAfldEnhance(container) {
  const rows = [...container.querySelectorAll('[data-act="openAirfield"]')];
  if (!rows.length) return;
  const box = rows[0].parentNode;
  const top = document.createElement('div');
  top.className = 'ds-afld-top';
  top.innerHTML = `<input id="ds-afld-q" type="search" autocomplete="off" placeholder="공항 이름 · ICAO 찾기" value="${escHtml(dsAfldQ)}">` +
    `<span class="ds-sort${dsAfldSort === 'near' ? ' on' : ''}" ${act('dsAfldSortSet', 'near')}>가까운 순</span>` +
    `<span class="ds-sort${dsAfldSort === 'name' ? ' on' : ''}" ${act('dsAfldSortSet', 'name')}>가나다</span>`;
  box.insertBefore(top, rows[0]);
  rows.forEach(r => {
    let i = -1; try { i = JSON.parse(r.dataset.arg)[0]; } catch (e) { _swallow(e); }
    const p = _dsAfldLatLon(i);
    r.dataset.icao = p.icao || '';
    r.dataset.d = Number.isFinite(p.lat) ? distance(S.lat, S.lon, p.lat, p.lon).toFixed(1) : '9999';
    const name = r.querySelector('span');
    if (name && p.icao) {
      name.insertAdjacentHTML('afterbegin', `<span class="ds-star${dsIsFav(p.icao) ? ' on' : ''}" ${act('dsFavToggle', p.icao)} title="즐겨찾기">${dsIsFav(p.icao) ? '★' : '☆'}</span>`);
      if (r.dataset.d !== '9999') name.insertAdjacentHTML('beforeend', ` <small class="ds-afld-d">${uDistC(+r.dataset.d)}</small>`);
    }
  });
  const order = rows.slice().sort((x, y) => {
    const fx = dsIsFav(x.dataset.icao) ? 0 : 1, fy = dsIsFav(y.dataset.icao) ? 0 : 1;
    if (fx !== fy) return fx - fy;
    return dsAfldSort === 'near' ? (+x.dataset.d - +y.dataset.d) : 0;
  });
  order.forEach(r => box.appendChild(r));
  const q = top.querySelector('input');
  const filt = () => {
    const v = String(dsAfldQ || '').trim().toUpperCase();
    rows.forEach(r => { r.style.display = !v || (r.textContent || '').toUpperCase().includes(v) ? '' : 'none'; });
  };
  q.addEventListener('input', () => { dsAfldQ = q.value; filt(); });
  filt();
}
function dsAfldSortSet(k) { dsAfldSort = k === 'name' ? 'name' : 'near'; appStore.set('dsAfldSort', dsAfldSort); switchMode('AIRFIELD'); }

// ── 16. 내 기체 — 계획 속도 · 연료 소모 · 예비 · 단위 ────────────────────
// 한 곳에 넣어 두면 PLAN(구간 시간 · 연료) · 브리핑이 그 값을 쓴다. 실린 연료(지금 양)만 비행마다 넣는다.
// 연료 단위는 lb(파운드) · L(리터) 둘 중 하나 — 그 밖의 옛 값은 L 로 본다
function fuelUnitNorm(u) { return /^\s*(lb|lbs|파운드)\s*$/i.test(String(u || '')) ? 'lb' : 'L'; }
// 단위를 바꾸면 양도 바꾼다 — 제트 연료(Jet A-1) 0.8kg/L = 1.764lb/L
const FUEL_LB_PER_L = 0.8 * 2.20462;
function fuelConv(v, from, to) { from = fuelUnitNorm(from); to = fuelUnitNorm(to); return from === to ? v : from === 'L' ? v * FUEL_LB_PER_L : v / FUEL_LB_PER_L; }
// 저장한 연료(fplFuel)를 다른 단위로 — 넣은 양 · 쓴 양 · 소모를 함께 바꾼다.
// 반올림하지 않는다: 바꿀 때마다 반올림하면 lb→L→lb 로 1lb 씩 어긋났다(500 → 283 → 499).
function _fuelStoredConv(f, u) {
  const fu = fuelUnitNorm(f.unit);
  if (fu === u) return false;
  f.fob = fuelConv(+f.fob, fu, u);
  f.burn = fuelConv(+f.burn, fu, u);
  if (+f.used > 0) f.used = fuelConv(+f.used, fu, u);
  f.unit = u;
  return true;
}
// 보이는 자리에서만 다듬는다
const _dsFuelR = v => Math.round(+v || 0);
function dsAircraft() {
  const p = appStore.get('dsAircraft', null) || {};
  return { name: p.name || '', tas: +p.tas || fpPlanKt(), burn: +p.burn || 0, reserve: +p.reserve || 30, unit: fuelUnitNorm(p.unit),
           kind: p.kind === 'fixed' ? 'fixed' : 'heli' };      // 헬기 · 고정익 — VFR 보고지점 고도가 갈린다(13-vfr vfrAltFor)
}
const dsKindTxt = k => k === 'fixed' ? '고정익' : '헬기';
// '헬기' · '고정익' 글 → 'heli' | 'fixed' (모르면 null)
function dsKindParse(t) {
  const s = String(t || '').trim();
  if (/^(고정익|비행기|fixed|fw|airplane|plane|a)$/i.test(s)) return 'fixed';
  if (/^(헬기|헬리콥터|회전익|heli|helicopter|rw|h)$/i.test(s)) return 'heli';
  return null;
}
// 설정 · 처음 설정의 연료 단위 고르기 — 소모량과 PLAN 에 넣은 연료도 같은 양으로 바꾼다
function dsFuelUnitSet(u) {
  u = fuelUnitNorm(u);
  const p = appStore.get('dsAircraft', null) || {}, from = fuelUnitNorm(p.unit);
  if (from === u) return false;
  if (+p.burn > 0) p.burn = fuelConv(+p.burn, from, u);   // 반올림은 보일 때만
  p.unit = u;
  appStore.set('dsAircraft', p);
  try {
    const f = JSON.parse(localStorage.getItem('fplFuel') || 'null');
    if (f && _fuelStoredConv(f, u)) localStorage.setItem('fplFuel', JSON.stringify(f));
  } catch (e) { _swallow(e); }
  try { fpRender(); } catch (e) { _swallow(e); }
  uiToast(`⛽ 연료 단위 ${u === 'lb' ? '파운드(lb)' : '리터(L)'}${+p.burn > 0 ? ` — 소모 ${_dsFuelR(p.burn)}${u}/h` : ''} · 제트 연료 0.8kg/L 로 바꿨습니다`);
  if (window.currentMode === 'SETTINGS') switchMode('SETTINGS');
  _dsSetupRefresh();
  return true;
}
function dsFuelUnitHtml(cur) {
  return `<div class="ds-set-ac">연료 단위 ${[['lb', '파운드(lb)'], ['L', '리터(L)']].map(([k, t]) => `<span class="set-qk${cur === k ? ' on' : ''}" ${act('dsFuelUnitSet', k)}>${t}</span>`).join('')}</div>`;
}
async function dsAircraftEdit() {
  const c = dsAircraft();
  const v = await uiPrompt('내 기체 — 이름 / 계획 속도(kt) / 시간당 연료 소모 / 예비(분) / 단위(lb 또는 L) / 종류(헬기 또는 고정익)\n예: AW139 / 140 / 500 / 30 / L / 헬기', `${c.name || '기체'} / ${c.tas} / ${c.burn ? _dsFuelR(c.burn) : ''} / ${c.reserve} / ${c.unit} / ${dsKindTxt(c.kind)}`);
  if (v == null) return false;
  const p = String(v).split('/').map(x => x.trim());
  const tas = parseFloat(p[1]), res = parseFloat(p[3]);
  let burn = parseFloat(p[2]);
  if (!(tas >= 20 && tas <= 400)) { uiAlert('계획 속도를 20~400kt 로 넣어 주세요.'); return false; }
  // kg · 갤런으로 넣으면 lb · L 로 바꿔 둔다(PLAN 연료 넣기와 같다)
  const U = _fuelUnitIn(p[4] || c.unit);
  if (U.k !== 1 && burn > 0) burn *= U.k;
  const prof = { name: (p[0] || '').slice(0, 20), tas, burn: burn > 0 ? burn : 0, reserve: res > 0 ? res : 30, unit: U.unit,
                 kind: dsKindParse(p[5]) || c.kind };
  appStore.set('dsAircraft', prof);
  appStore.setStr('fplPlanKt', String(tas));
  // 이미 넣어 둔 연료가 있으면 소모 · 예비 · 단위를 새 값으로(실린 양은 같은 양 — 단위가 바뀌면 숫자만 바꾼다)
  try {
    const f = JSON.parse(localStorage.getItem('fplFuel') || 'null');
    // 단위가 바뀌면 실린 양(넣은 양 · 쓴 양)도 같은 양으로 바꾼다 — 종전에는 숫자는 그대로 두고 단위만 바꿨다
    if (f && prof.burn > 0) { _fuelStoredConv(f, prof.unit); f.burn = prof.burn; f.reserveMin = prof.reserve; localStorage.setItem('fplFuel', JSON.stringify(f)); }
  } catch (e) { _swallow(e); }
  try { fpRender(); } catch (e) { _swallow(e); }
  uiToast(`✈ 내 기체 ${prof.name || ''}(${dsKindTxt(prof.kind)}) — ${tas}kt${prof.burn ? ` · ${_dsFuelR(prof.burn)}${prof.unit}/h · 예비 ${prof.reserve}분` : ''}${U.k !== 1 ? ` (${U.from === 'kg' ? 'kg → lb' : '갤런 → L'} 로 바꿔 넣었습니다)` : ''}`);
  if (window.currentMode === 'SETTINGS') switchMode('SETTINGS');
  return true;
}

// ── 17. 처음 켤 때 1분 설정 ────────────────────────────────────────
let dsSetupForce = false;
function dsSetupHtml() {
  const c = dsAircraft();
  const u = (kind, cur, opts) => `<div class="ds-row">${opts.map(([v, t]) => `<div class="ds-seg sm${cur === v ? ' on' : ''}" ${act('dsSetupUnit', kind, v)}><b>${t}</b></div>`).join('')}</div>`;
  return `<div class="sh-note">처음 한 번만 — 나중에 설정에서 언제든 바꿀 수 있습니다.</div>` +
    `<div class="ds-h">고도 · 거리 단위</div>` + u('alt', unitAlt, [['ft', 'ft'], ['m', 'm']]) + u('dist', unitDist, [['NM', 'NM'], ['km', 'km']]) +
    `<div class="ds-h">좌표 체계</div>` + u('coord', coordSys, Object.keys(COORD_SYS).map(k => [k, COORD_SYS[k]])) +
    `<div class="ds-h">내 기체</div><div class="ds-line" ${act('dsSetupAircraft')}>${escHtml(c.name || '기체')} · ${dsKindTxt(c.kind)} · ${c.tas}kt${c.burn ? ` · ${_dsFuelR(c.burn)}${c.unit}/h` : ''} <b>✎</b></div>` + dsFuelUnitHtml(c.unit) +
    `<div class="ds-h">기준 공항(비상 화면 · 관제 주파수)</div><div class="ds-line" ${act('dsSetupRef')}>${typeof emergRefIcao !== 'undefined' && emergRefIcao ? emergRefIcao : '고르기'} <b>✎</b></div>` +
    `<div class="ds-h">화면</div>` + dsDisplayHtml() +
    `<div class="ui-btns" style="margin-top:10px"><div class="ui-btn primary block" ${act('dsSetupDone')}>시작하기</div></div>`;
}
function dsSetupOpen() { const sh = uiSheetOpen('setup', '처음 설정 — 1분', dsSetupHtml()); _dsBindRange(sh); }
function _dsSetupRefresh() { const b = document.querySelector('.ui-sheet[data-sheet="setup"] .ui-sheet-body, #ui-sheet[data-id="setup"] .sh-body'); if (b) { b.innerHTML = dsSetupHtml(); _dsBindRange(b); } }
function dsSetupUnit(k, v) { try { setUnit(k, v); } catch (e) { _swallow(e); } _dsSetupRefresh(); }
async function dsSetupAircraft() { await dsAircraftEdit(); _dsSetupRefresh(); }
async function dsSetupRef() { try { await emergRefSet(); } catch (e) { _swallow(e); } _dsSetupRefresh(); }
function dsSetupDone() { appStore.set('dsSetupDone', true); try { uiSheetClose(); } catch (e) { _swallow(e); } uiToast('설정을 마쳤습니다 — 설정 화면에서 언제든 바꿀 수 있습니다'); }
setTimeout(() => {
  if ((navigator.webdriver && !dsSetupForce) || appStore.get('dsSetupDone', false)) return;
  // 이미 쓰던 기기(비행계획 · 기록이 있으면)는 묻지 않고 넘어간다
  let used = false; try { used = !!localStorage.getItem('fplSave') || !!localStorage.getItem('phoneScreen'); } catch (e) { _swallow(e); }
  if (used) { appStore.set('dsSetupDone', true); return; }
  try { dsSetupOpen(); } catch (e) { _swallow(e); }
}, 1500);

// ── 18. 탭 줄을 아래로 ─────────────────────────────────────────────
let dsTabsBottom = appStore.get('dsTabsBottom', false) === true;
function dsTabsApply() {
  document.body.classList.toggle('tabs-bottom', dsTabsBottom);
  try { fitAppViewport(); } catch (e) { _swallow(e); }
}
function dsTabsToggle() { dsTabsBottom = !dsTabsBottom; appStore.set('dsTabsBottom', dsTabsBottom); dsTabsApply(); }
dsTabsApply();

// ── 19. 비행계획 · CDU 에서 옆으로 밀어 앞뒤 화면(PFD ↔ MAP ↔ CDU) ──────────────────────────
// 지도는 끌기와 겹치므로 빼고, PLAN · CDU 에서만. 세로로 굴리는 손짓과 헷갈리지 않게
// 가로로 80px 넘게 · 세로 움직임의 두 배 넘게 · 0.6초 안에 민 것만 넘긴다.
// PLAN 탭은 뺐다 — 비행계획은 CDU 의 한 화면이라 CDU 자리로 센다
const DS_SWIPE_ORDER = ['pfd', 'map', 'cdu'];
let dsSwipeOn = appStore.get('dsSwipe', true) !== false;
function dsSwipeGo(dir) {
  const cur = typeof _soloCurrent !== 'undefined' ? _soloCurrent : 'map';
  const i = DS_SWIPE_ORDER.indexOf(cur === 'plan' ? 'cdu' : cur);
  if (i < 0) return;
  const n = DS_SWIPE_ORDER[i + (dir < 0 ? 1 : -1)];
  if (n) navGo(n);
}
['fp-wrap', 'cdu-wrap'].forEach(id => {
  const el = document.getElementById(id);
  if (!el) return;
  let x0 = 0, y0 = 0, t0 = 0, on = false;
  el.addEventListener('touchstart', e => {
    if (!dsSwipeOn || e.touches.length !== 1) { on = false; return; }
    const t = e.target;
    if (t && t.closest && t.closest('input, textarea, select, .ui-sheet, canvas, [data-noswipe]')) { on = false; return; }
    on = true; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
  }, { passive: true });
  el.addEventListener('touchend', e => {
    if (!on) return; on = false;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Date.now() - t0 < 600 && Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 2) dsSwipeGo(dx);
  }, { passive: true });
});

// ── 설정 화면에 보태기 ─────────────────────────────────────────────
function dsSettingsEnhance(container) {
  const quick = container.querySelector('.set-quick');
  if (quick && !quick.querySelector('[data-act="dsDisplayOpen"]')) {
    quick.insertAdjacentHTML('beforeend', `<span class="set-qk" data-act="dsDisplayOpen">${icon('sun', 's')} 화면 · 글자</span>`);
  }
}
if (typeof SET_TOGGLES !== 'undefined') {
  SET_TOGGLES.tabsbottom = dsTabsToggle;
  SET_TOGGLES.swipe = () => { dsSwipeOn = !dsSwipeOn; appStore.set('dsSwipe', dsSwipeOn); };
}
if (typeof _SETTINGS_EXTRA !== 'undefined') {
  _SETTINGS_EXTRA.push({ grp: 'display', fn: (TOG, ACT) =>
    ACT(act('dsDisplayOpen'), '☀ 화면 — 일반 · 야간 · 햇빛', `밝기 ${Math.round((1 - dsDim) * 100)}% · 글자 크기 · 햇빛(고대비)은 낮 조종석용`) +
    `<div class="ds-set-ac">내 비행기 기호 ${['s', 'm', 'l'].map(k => `<span class="set-qk${dsAcSize === k ? ' on' : ''}" ${act('dsAcSizeSet', k)}>${{ s: '작게', m: '보통', l: '크게' }[k]}</span>`).join('')}</div>` +
    TOG('tabsbottom', '탭 줄을 아래로', '큰 폰을 한 손으로 쥘 때 엄지가 닿는 자리에', dsTabsBottom) +
    TOG('swipe', '비행계획 · CDU 옆으로 밀기', '오른쪽으로 밀면 MAP → PFD 쪽으로, 왼쪽으로 밀면 CDU 쪽으로', dsSwipeOn) });
  _SETTINGS_EXTRA.push({ grp: 'nav', fn: (TOG, ACT) => { const c = dsAircraft();
    return ACT(act('dsAircraftEdit'), `✈ 내 기체${c.name ? ' — ' + escHtml(c.name) : ''}`, `${dsKindTxt(c.kind)} · 계획 ${c.tas}kt${c.burn ? ` · 소모 ${_dsFuelR(c.burn)}${c.unit}/h · 예비 ${c.reserve}분` : ' · 연료 소모를 넣으면 PLAN 연료 계산에'}`) + dsFuelUnitHtml(c.unit); } });
  _SETTINGS_EXTRA.push({ grp: 'app', fn: (TOG, ACT) => ACT(act('dsSetupOpen'), '처음 설정 다시 하기', '단위 · 내 기체 · 기준 공항 · 화면을 한 장에서') });
}

appRegister({ dsMode, dsDisplayOpen, dsScale, dsZoom, dsObstOpen, dsObstSet, dsAcSizeSet, dsFuelUnitSet, dsFavToggle, dsQuickDto, dsAfldSortSet,
              dsAircraftEdit, dsSetupOpen, dsSetupUnit, dsSetupAircraft, dsSetupRef, dsSetupDone });
