// ══════════════════════════════════════════════════════════════════
//  17-ux — 쓰기 편하게 · 한눈에(편의성 · 직관성 다듬기)
// ══════════════════════════════════════════════════════════════════
// · GPS 가 없으면 숫자를 흐리게 — 마지막 값을 지금 값으로 착각하지 않게
// · ⟳ 새로 시작은 물어본 뒤에 · 지도 버튼 줄 줄이기 · 길게 누르기 안내
// · PLAN 목록 끝에서 바로 검색해 넣기 · '비행 시작 / 종료' 한 번에
// · 일몰 뒤 야간 모드 제안 · Setting 찾기 · 누름 진동
// 다른 파일이 부르는 것: uxGpsStaleTag()(03-pfd 맨 위 값 줄) · GPS 상태는 12-design gpsState()

// ── 1. GPS 상태 — 값이 지금 것인가 ────────────────────────────────
let uxGpsDimForce = false;           // 자동 검사가 GPS 없이 흐림을 확인할 때
// 흐리게 할까 — 자동 검사 화면은 정해 둔 값을 그대로 본다(검사가 켜면 흐린다)
function _uxDimOn() { return uxGpsDimForce || !navigator.webdriver; }
const UX_GPS_TAG = { off: 'GPS 꺼짐 · 마지막 값', search: 'GPS 찾는 중 · 마지막 값', stale: 'GPS 두절 · 마지막 값', lost: '위치 상실 · 믿지 마십시오' };
function uxGpsStaleTag() {
  if (!_uxDimOn()) return '';
  return UX_GPS_TAG[gpsState()] || '';
}
function uxGpsTick(g) {
  const st = _uxDimOn() ? (g && g.st) || gpsState() : 'ok';
  const dim = !!UX_GPS_TAG[st];
  document.body.classList.toggle('gps-nofix', dim);
  document.body.classList.toggle('gps-dr', st === 'dr');
  const db = document.getElementById('map-databar');
  if (db) {
    const t = dim ? UX_GPS_TAG[st] : st === 'dr' ? '추측항법(DR) · 추정 값' : '';
    if (db.getAttribute('data-gps') !== t) db.setAttribute('data-gps', t);
  }
}
appOn('map:tick', uxGpsTick);   // 지도 화면의 1초 일(12-design mapTick)

// ── 2. ⟳ 새로 시작 — 물어본 뒤에 ──────────────────────────────────
async function hardReloadAsk() {
  const ok = await uiConfirm('앱을 새로 시작할까요?\n지금 화면 상태(보던 창 · 지도 위치)가 처음으로 돌아갑니다.\n비행계획 · 기록 · 설정은 그대로 남습니다.',
    { okText: '새로 시작', cancelText: '취소' });
  if (ok) hardReload();
}

// ── 3. 좌표 줄 — 누르면 내 위치로 ──────────────────────────────────
function uxRecenter() {
  try { leafMap.setView([S.lat, S.lon], leafMap.getZoom(), { animate: true }); } catch (e) { _swallow(e); }
}

// ── 5 · 16. 지도 버튼 줄 정리 — 덜 쓰는 것은 '⋯ 더 보기' 로 ───────────
// 버튼 줄에는 비행 중 자주 누르는 것만(레이어 · NRST · D→ · 방향 · 따라가기 · 더 보기).
// 지점 추가와 REC 은 더 보기로 옮긴다. REC 이 켜져 있으면 더 보기 단추에 빨간 점.
(function uxRailInit() {
  const more = document.getElementById('map-more');
  if (!more) return;
  const fs = document.createElement('button');
  fs.id = 'flight-start-btn'; fs.className = 'sim-btn'; fs.setAttribute('data-act', 'flightToggle');
  more.insertBefore(fs, more.firstChild);
  const pp = document.getElementById('pp-btn'); if (pp) more.insertBefore(pp, fs.nextSibling);
  const cc = document.getElementById('center-coord');
  if (cc) { cc.setAttribute('data-act', 'uxRecenter'); cc.title = '누르면 지도를 내 위치로'; }
})();
appOn('map:tick', () => {
  const mb = document.getElementById('more-btn');
  if (mb) mb.classList.toggle('rec-on', typeof _trkRec !== 'undefined' && _trkRec);
  flightBtnRender();
});

// ── 16. 비행 시작 / 종료 ─────────────────────────────────────────
// 시작: GPS 켜기 · 항적 기록(REC) · 지도 따라가기 · 지도 창 — 화면 꺼짐 막기는 GPS 가 켜지면 저절로.
//       비행계획이 있으면 브리핑에서 걸리는 것(연료 · 일몰 · 기상)을 먼저 짚어 준다.
// 종료: 기록을 멈춰 비행 기록에 저장하고 따라가기를 푼다(GPS 는 그대로 — 끄는 것은 손으로).
let uxFlightOn = false;
try { uxFlightOn = appStore.flag('uxFlightOn', false); } catch (e) { _swallow(e); }
function _uxFlightSet(on) {
  uxFlightOn = !!on;
  appStore.setFlag('uxFlightOn', uxFlightOn);
  flightBtnRender();
}
// 브리핑에서 짚을 것 — 짧은 글 목록
function uxBriefIssues() {
  const out = [];
  let B = null; try { B = briefData(); } catch (e) { _swallow(e); }
  if (!B) return out;
  if (B.fuelLow) out.push('연료 — 도착 시 예비 연료 부족');
  if (B.sun && B.sun.etaAfterDusk) out.push('일몰 — 도착 예정이 시민박명 뒤');
  else if (B.sun && B.sun.etaAfterSet) out.push('일몰 — 도착 예정이 일몰 뒤');
  (B.wx || []).forEach(x => {
    if (x.mins && x.mins.ok === false) out.push(`기상 — ${x.icao} 개인 최저 기준 미달`);
    else if (x.w && x.w.cat === 'IFR') out.push(`기상 — ${x.icao} IFR`);
  });
  return out;
}
async function flightStart() {
  const iss = uxBriefIssues();
  if (iss.length) {
    const go = await uiConfirm(`출발 전에 확인할 것 ${iss.length}가지\n· ${iss.join('\n· ')}\n\n그대로 시작할까요?`,
      { okText: '비행 시작', cancelText: '브리핑 보기' });
    if (!go) { try { briefOpen(); } catch (e) { _swallow(e); } return false; }
  }
  const did = [];
  try { if (!gpsMode) { startGPS(); did.push('GPS'); } } catch (e) { _swallow(e); }
  try { if (!_trkRec) { toggleTrackRec(); did.push('기록(REC)'); } } catch (e) { _swallow(e); }
  try { navGo('map'); } catch (e) { _swallow(e); }
  try { if (!followMode) { toggleFollow(); did.push('따라가기'); } } catch (e) { _swallow(e); }
  _uxFlightSet(true);
  uiToast(`✈ 비행 시작${did.length ? ' — ' + did.join(' · ') + ' 켬' : ''} · 화면이 꺼지지 않습니다`);
  appEmit('flight:started');   // 26-dark: 화면 끄기 안내
  return true;
}
async function flightEnd() {
  if (!(await uiConfirm('비행을 끝낼까요?\n항적 기록을 멈춰 비행 기록에 저장합니다(GPS 는 켜 둡니다).', { okText: '비행 종료', cancelText: '취소' }))) return false;
  try { if (followMode) toggleFollow(); } catch (e) { _swallow(e); }
  _uxFlightSet(false);
  try { if (_trkRec) await _trkStop(); } catch (e) { _swallow(e); }
  uiToast('비행 종료 — 기록은 CDU → 포인트·트랙 → ✈ 비행 기록에');
  appEmit('flight:ended');     // 23-logpdf: 비행 요약
  return true;
}
function flightToggle() { return uxFlightOn ? flightEnd() : flightStart(); }
function flightBtnRender() {
  const h = uxFlightOn ? `${icon('landing')}<span>비행 종료</span>` : `${icon('takeoff')}<span>비행 시작</span>`;
  // PFD 조작부는 폭이 좁다 — 짧은 글자(좁으면 그림만: 14-navaid fitPfdRecBtn)
  const hp = uxFlightOn ? `${icon('landing')}<span class="rec-txt">종료</span>` : `${icon('takeoff')}<span class="rec-txt">시작</span>`;
  document.querySelectorAll('#flight-start-btn, .flight-start-btn').forEach(b => {
    const x = b.classList.contains('pfd-flight') ? hp : h;
    if (b._h !== x) { b._h = x; b.innerHTML = x; }
    b.classList.toggle('on', uxFlightOn);
  });
}
flightBtnRender();

// ── 15. PLAN 목록 끝에서 바로 찾아 넣기 · 비행 시작 단추 ──────────────
let _uxPlanQ = '';
appOn('plan:list', area => {
  const root = area || document.getElementById('fp-content-area');
  if (!root) return;
  const list = root.querySelector('.fp-section-hdr:last-of-type') || null;
  const box = document.createElement('div');
  box.className = 'fp-quick';
  box.innerHTML = `<div class="fp-quick-row">${icon('search', 's')}<input id="fp-quick-q" type="search" autocomplete="off" ` +
    `placeholder="＋ 지점 찾아 넣기 (공항·VOR·픽스)" value="${String(_uxPlanQ).replace(/"/g, '&quot;')}"></div><div id="fp-quick-list"></div>`;
  const sum = root.querySelector('.fp-sum');
  if (sum) sum.parentNode.insertBefore(box, sum);
  else if (list) list.parentNode.insertBefore(box, list.nextSibling);
  else root.appendChild(box);
  const q = box.querySelector('input');
  q.addEventListener('input', () => { _uxPlanQ = q.value; _uxQuickPaint(); });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); uxQuickPick(0); } });
  if (_uxPlanQ) _uxQuickPaint();
  // 비행 시작 — 계획 아래 단추 줄 위에 한 줄 통째로(크게)
  const btns = root.querySelector('.ui-btns');
  if (btns && !root.querySelector('.flight-start-btn')) {
    const row = document.createElement('div');
    row.className = 'ui-btns'; row.style.marginTop = '5px';
    row.innerHTML = `<button class="ui-btn block flight-start-btn" data-act="flightToggle"></button>`;
    btns.parentNode.insertBefore(row, btns);
    flightBtnRender();
  }
});
let _uxQuick = [];
function _uxQuickPaint() {
  const el = document.getElementById('fp-quick-list');
  if (!el) return;
  const v = String(_uxPlanQ || '').trim();
  _uxQuick = v && typeof identSearch === 'function' ? identSearch(v, 5).filter(x => x.kind !== 'plan') : [];
  el.innerHTML = !v ? '' : !_uxQuick.length
    ? `<div class="id-sugg none">찾는 지점이 없습니다</div>`
    : `<div class="id-sugg">` + _uxQuick.map((x, k) =>
        `<div class="id-row" ${act('uxQuickPick', k)}><b>${x.ident}</b><span class="id-k k-${x.kind}">${ID_KIND[x.kind]}</span>` +
        `<span class="id-n">${String(x.name || '').replace(/[<>&]/g, '')}</span><span class="id-d">${Number.isFinite(x.d) ? uDist(x.d) : ''}</span></div>`).join('') + `</div>`;
}
function uxQuickPick(k) {
  const x = _uxQuick[+k]; if (!x) return;
  _uxPlanQ = '';
  pushWP({ ident: x.ident, lat: x.lat, lon: x.lon });
  try { uiToast(`＋ ${x.ident} 넣음 — 비행계획 끝에`); } catch (e) { _swallow(e); }
}

// ── 17. 일몰 뒤 야간 모드 제안 ─────────────────────────────────────
// 일몰이 지났는데 낮 화면이면 한 번 묻는다(하루 한 번). Setting 에서 끌 수 있다.
let uxNightAsk = true;
try { uxNightAsk = localStorage.getItem('uxNightAsk') !== '0'; } catch (e) { _swallow(e); }
let _uxNightAsking = false;
async function uxNightTick(now) {
  if (!uxNightAsk || nightMode || _uxNightAsking || navigator.webdriver) return;
  const t = now || Date.now();
  let st = null; try { st = sunState(t); } catch (e) { _swallow(e); }
  if (!st || !st.set || t < st.set) return;
  const day = new Date(t).toDateString();
  try { if (localStorage.getItem('uxNightAsked') === day) return; localStorage.setItem('uxNightAsked', day); } catch (e) { _swallow(e); }
  _uxNightAsking = true;
  try {
    if (await uiConfirm('일몰이 지났습니다. 야간 모드(어두운 화면 · 붉은 딤)로 바꿀까요?', { okText: '야간 모드', cancelText: '그대로' })) toggleNightMode();
  } finally { _uxNightAsking = false; }
}
appEvery('uxNight', 60000, () => uxNightTick());

// ── 20. 누름 진동 ────────────────────────────────────────────────
// 흔들리는 기내에서는 눌렸는지 손끝으로 알기 어렵다. 단추를 누르면 짧게 떤다(지원하는 기기만).
let uxHaptic = true;
try { uxHaptic = localStorage.getItem('uxHaptic') !== '0'; } catch (e) { _swallow(e); }
let uxHapticCount = 0;                 // 검사용 — 떨게 한 횟수
const UX_HAPTIC_SEL = 'button, [data-act], .ui-btn, .home-icon-wrapper, .rd-nav, .db-cell';
document.addEventListener('pointerdown', e => {
  if (!uxHaptic) return;
  const el = e.target && e.target.closest && e.target.closest(UX_HAPTIC_SEL);
  if (!el || el.closest('.leaflet-container:not(#map-wrap)')) return;
  uxHapticCount++;
  try { if (navigator.vibrate) navigator.vibrate(12); } catch (er) { _swallow(er); }
}, { passive: true, capture: true });

// ── 21. 터치음 ───────────────────────────────────────────────────
// 단추를 누르면 짧게 '딸깍' — 누름 진동과 같은 단추에만(지도 끌기 · 스크롤에는 내지 않는다). 처음에는 꺼져 있다.
// 소리는 파일 없이 만든다(Web Audio): 아이폰 키보드 딸깍 소리처럼 아주 짧은 잡음 머리 + 금방 사라지는 맑은 음.
// 높이 2.5kHz(사용자 요청) — 귀가 가장 예민한 2~5kHz 안이라 기내 소음 속에서도 또렷하다.
// 크기 TAP_VOL(맑은 음) + 그 절반 남짓(잡음 머리)을 더해도 1 을 넘지 않게 — 넘으면 소리가 찢어진다.
const TAP_HZ = 2500, TAP_NOISE = 0.4;
const TAP_MS = 35, TAP_VOL = 0.7;
let uxTapSnd = false;
try { uxTapSnd = localStorage.getItem('uxTapSnd') === '1'; } catch (e) { _swallow(e); }
let uxTapCount = 0;                    // 검사용 — 소리 낸 횟수
let _tapCtx = null, _tapNoise = null;
function uxTapPlay() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    if (!_tapCtx) _tapCtx = new AC();
    const c = _tapCtx;
    if (c.state === 'suspended' && c.resume) c.resume().catch(e => _swallow(e));   // 처음 누를 때 깨운다(브라우저 규칙)
    const t = c.currentTime, end = t + TAP_MS / 1000;
    // 맑은 음 — 2ms 에 올라 TAP_MS 안에 사라진다
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(TAP_HZ, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(TAP_VOL, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(end + 0.01);
    // 딸깍 머리 — 4ms 잡음(한 번 만들어 둔다)
    if (!_tapNoise) {
      const n = Math.max(1, Math.round(c.sampleRate * 0.004));
      _tapNoise = c.createBuffer(1, n, c.sampleRate);
      const d = _tapNoise.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    }
    const s = c.createBufferSource(), sg = c.createGain();
    s.buffer = _tapNoise; sg.gain.value = TAP_VOL * TAP_NOISE;
    s.connect(sg); sg.connect(c.destination); s.start(t);
    uxTapCount++;
    return true;
  } catch (e) { _swallow(e); return false; }
}
document.addEventListener('pointerdown', e => {
  if (!uxTapSnd) return;
  const el = e.target && e.target.closest && e.target.closest(UX_HAPTIC_SEL);
  if (!el || el.closest('.leaflet-container:not(#map-wrap)')) return;
  uxTapPlay();
}, { passive: true, capture: true });

// ── 7 · 8. 숨은 손짓 안내(새 기능 말풍선에 보탠다 — 13-tips.js) ──────────
if (typeof TIPS !== 'undefined') {
  TIPS.unshift(
    { key: 'maplp', sel: '#map-wrap .leaflet-container', text: '지도를 길게 누르면 그 자리로 D→ · 지점 추가 · 거리 재기를 할 수 있습니다.' },
    { key: 'dbcell', sel: '#map-databar .db-cell', text: '위 정보 칸을 길게 누르면 다른 값(ETA · XTK · 목적지 거리 …)으로 바꿉니다.' });
  TIPS.push({ key: 'flight', sel: '#flight-start-btn, .flight-start-btn', text: '✈ 비행 시작 — GPS · 항적 기록 · 따라가기를 한 번에 켭니다. 끝나면 비행 종료.' });
}

// ── 19. Setting — 찾기 · 자주 쓰는 것 ─────────────────────────────
let _uxSetQ = '';
appOn('cdu:screen', (mode, container) => {
  if (mode !== 'SETTINGS' || !container) return;
  const back = container.firstElementChild;
  const top = document.createElement('div');
  top.className = 'set-top';
  const chip = (attrs, label, on) => `<span class="set-qk${on ? ' on' : ''}" ${attrs}>${label}</span>`;
  const voice = voiceEnabled();
  top.innerHTML = `<input id="set-q" type="search" autocomplete="off" placeholder="설정 찾기 — 예: 단위, 경보, 백업" value="${String(_uxSetQ).replace(/"/g, '&quot;')}">` +
    `<div class="set-quick"><span class="set-qh">자주 쓰는 것</span>` +
      chip(`data-act="_setToggle" data-arg='["night"]'`, `${icon('moon', 's')} 야간`, nightMode) +
      chip(`data-act="_setToggle" data-arg='["voice"]'`, `${icon('speaker', 's')} 음성`, voice) +
      chip(`data-act="_setToggle" data-arg='["haptic"]'`, `${icon('phone', 's')} 진동`, uxHaptic) +
      chip(act('setUnitSet', 'alt', unitAlt === 'm' ? 'ft' : 'm'), `고도 ${unitAlt} ⇄`, false) +
      chip(act('setUnitSet', 'dist', unitDist === 'km' ? 'NM' : 'km'), `거리 ${unitDist} ⇄`, false) +
      chip(act('setUnitSet', 'coord', _coordNext()), `좌표 ${COORD_SYS[coordSys]} ⇄`, false) +
    `</div>`;
  if (back && back.nextSibling) container.insertBefore(top, back.nextSibling); else container.prepend(top);
  const q = top.querySelector('input');
  q.addEventListener('input', () => { _uxSetQ = q.value; _uxSetFilter(container); });
  if (_uxSetQ) _uxSetFilter(container);
});
function _uxSetFilter(container) {
  const v = String(_uxSetQ || '').trim().toLowerCase();
  container.querySelectorAll('.set-grp').forEach(g => {
    let any = false;
    g.querySelectorAll('.set-gb > div').forEach(r => {
      const hit = !v || (r.textContent || '').toLowerCase().includes(v);
      r.style.display = hit ? '' : 'none';
      if (hit && v) any = true;
    });
    g.classList.toggle('set-hit', !!v && any);
    g.style.display = v && !any ? 'none' : '';
  });
}
if (typeof SET_TOGGLES !== 'undefined') {
  SET_TOGGLES.haptic = () => { uxHaptic = !uxHaptic; appStore.setFlag('uxHaptic', uxHaptic); };
  // 켜면 한 번 들려준다(어떤 소리인지)
  SET_TOGGLES.tapsnd = () => { uxTapSnd = !uxTapSnd; appStore.setFlag('uxTapSnd', uxTapSnd); if (uxTapSnd) uxTapPlay(); };
  SET_TOGGLES.nightask = () => { uxNightAsk = !uxNightAsk; appStore.setFlag('uxNightAsk', uxNightAsk); };
}
if (typeof _SETTINGS_EXTRA !== 'undefined') {
  _SETTINGS_EXTRA.push({ grp: 'display', fn: (TOG, ACT) =>
    TOG('nightask', '일몰 뒤 야간 모드 묻기', '일몰이 지났는데 낮 화면이면 하루 한 번 묻습니다', uxNightAsk) +
    ACT(act('databarResetAll'), '상단 정보 줄 처음대로', '지도 위 값 칸(단계마다)을 기본값으로 — 칸을 길게 누르면 하나씩 바꿉니다') });
  _SETTINGS_EXTRA.push({ grp: 'app', fn: (TOG, ACT) =>
    TOG('haptic', '누름 진동', '단추를 누르면 짧게 떨림(지원하는 기기만) — 흔들리는 기내에서 눌렸는지 손끝으로', uxHaptic) +
    TOG('tapsnd', '터치음', '단추를 누르면 짧고 또렷하게 딸깍(2.5kHz) — 지도 끌기 · 스크롤에는 소리 없음', uxTapSnd) });
}
// 단위 고르기(설정 화면) — 바꾸고 화면을 다시 그린다
// (종전에는 인자에 switchMode 를 끼워 넣는 꼴이라 단위 값이 깨진 글자로 들어갔다)
// 좌표 체계 차례(자주 쓰는 것 단추) — 도 → 도분 → 도분초 → MGRS → 도
function _coordNext() { const k = Object.keys(COORD_SYS); return k[(k.indexOf(coordSys) + 1) % k.length]; }
function setUnitSet(kind, val) {
  if (setUnit(kind, val)) settingsRedraw();
}
function databarResetAll() {
  appStore.del('dbFields');
  try { databarRender(true); } catch (e) { _swallow(e); }
  uiToast('상단 정보 줄을 기본값으로 돌렸습니다');
}

appRegister({ setUnitSet, hardReloadAsk, uxRecenter, flightToggle, flightStart, flightEnd, uxQuickPick, databarResetAll, rnpCycle });
