// ══════════════════════════════════════════════════════════════════
//  16-navauto — NAV AUTO TUNE: GPS 위치로 NAV1 · NAV2 를 가까운 VOR 에 저절로 맞춘다
// ══════════════════════════════════════════════════════════════════
// 보조 항법장치에서 VOR 주파수를 손으로 찾아 넣는 일은 비행 중에 번거롭다.
//   NAV1 = 가장 가까운 비행장 VOR (40NM 안에 없으면 가장 가까운 VOR)
//   NAV2 = 가장 가까운 항로 VOR (NAV1 과 다른 국)
// 오락가락하지 않게 — 지금 국보다 3NM 넘게 가까운 국이 생길 때만 바꾸고,
// 지금 국이 수신 범위(130NM)를 벗어나면 바로 바꾼다.
// 손으로 튜닝하거나(CDU · 비행장 정보 · 지도 VOR) 접근 절차가 NAV 를 맞추면 자동 튜닝은 꺼진다
// — 고른 국을 덮어쓰지 않는다. PFD 아래 NAV [AUTO TUNE] 버튼으로 다시 켠다.
// 자료: ENR_VORS(항로 VOR · 비행장 VOR). 공개되지 않은 군 비행장 VOR 은 고르지 않는다.

const NAV_AUTO_APT_NM = 40, NAV_AUTO_HYST_NM = 3, NAV_AUTO_MAX_NM = 130, NAV_AUTO_EVERY_MS = 5000;
let navAutoOn = true;
try { navAutoOn = localStorage.getItem('navAutoTune') !== '0'; } catch (e) { _swallow(e); }
let navAutoForce = false;            // 자동 검사에서 GPS 없이 돌려 볼 때
let navAutoLast = { NAV1: '', NAV2: '' };

function _navAutoList() {
  try {
    return (ENR_VORS || []).filter(v => v.freq && Number.isFinite(v.lat) && Number.isFinite(v.lon) && (!v.apt || v.pub))
      .map(v => ({ v, d: distance(S.lat, S.lon, v.lat, v.lon) })).sort((a, b) => a.d - b.d);
  } catch (e) { return []; }
}
// 지금 자리에서 고를 국 — { NAV1: {v,d}, NAV2: {v,d} }
function navAutoPick() {
  const all = _navAutoList().filter(x => x.d <= NAV_AUTO_MAX_NM);
  if (!all.length) return { NAV1: null, NAV2: null };
  const apt = all.find(x => x.v.apt && x.d <= NAV_AUTO_APT_NM);
  const n1 = apt || all[0];
  const n2 = all.find(x => !x.v.apt && x.v.id !== n1.v.id) || all.find(x => x.v.id !== n1.v.id) || null;
  return { NAV1: n1, NAV2: n2 };
}
// 지금 국을 두고 새 국으로 바꿀 만한가(3NM 넘게 가깝거나, 지금 국이 범위 밖)
function _navAutoShould(navId, cand) {
  const r = navRadios[navId];
  if (!cand || !r) return false;
  if (r.id === cand.v.id) return false;
  if (r.loc) return false;                          // 로컬라이저는 접근 중 — 건드리지 않는다
  if (!Number.isFinite(r.lat) || !Number.isFinite(r.lon)) return true;
  const cur = distance(S.lat, S.lon, r.lat, r.lon);
  if (cur > NAV_AUTO_MAX_NM) return true;
  // 같은 종류(비행장 ↔ 항로)가 바뀌는 것은 규칙 자체가 바뀐 것 — 거리 차이를 따지지 않는다
  const curV = (ENR_VORS || []).find(v => v.id === r.id);
  if (curV && !!curV.apt !== !!cand.v.apt) return true;
  return cur - cand.d > NAV_AUTO_HYST_NM;
}
function navAutoActive() {
  if (!navAutoOn) return false;
  if (navAutoForce) return true;
  if (navigator.webdriver) return false;            // 자동 검사가 NAV 를 정해 둔 화면을 흔들지 않게
  return typeof gpsMode !== 'undefined' && gpsMode && lastGpsMs && Date.now() - lastGpsMs < 15000;
}
// 한 번 맞춘다 — 바뀐 무선 목록을 돌려준다
function navAutoTick() {
  if (!navAutoActive()) return [];
  const pick = navAutoPick(), changed = [];
  ['NAV1', 'NAV2'].forEach(k => {
    const c = pick[k];
    if (!_navAutoShould(k, c)) return;
    setNavRadio(k, c.v.freq, c.v.id);
    navAutoLast[k] = c.v.id;
    changed.push(`${k} ${c.v.id} ${c.v.freq}`);
  });
  if (changed.length) {
    try { if (typeof cduNavSync === 'function') cduNavSync(); } catch (e) { _swallow(e); }
    try { uiToast(`${changed.join(' · ')} — 자동 튜닝`); } catch (e) { _swallow(e); }
    navAutoRender();
  }
  return changed;
}
function navAutoSet(on) {
  navAutoOn = !!on;
  try { localStorage.setItem('navAutoTune', navAutoOn ? '1' : '0'); } catch (e) { _swallow(e); }
  navAutoRender();
}
function navAutoToggle() {
  navAutoSet(!navAutoOn);
  if (navAutoOn) {
    const ch = navAutoTick();
    if (!ch.length) uiToast(navAutoActive() ? 'NAV AUTO TUNE 켬 — 이미 가장 가까운 국입니다' : 'NAV AUTO TUNE 켬 — GPS 위치가 잡히면 맞춥니다');
  } else uiToast('NAV AUTO TUNE 끔 — 지금 주파수 그대로');
}
// 손으로(또는 접근 절차가) NAV 를 맞췄다 — 자동 튜닝은 물러난다
function navAutoManual(why) {
  if (!navAutoOn) return;
  navAutoSet(false);
  try { uiToast(why === 'approach' ? '접근 절차 튜닝 — NAV AUTO TUNE 을 껐습니다' : '수동 튜닝 — NAV AUTO TUNE 을 껐습니다'); } catch (e) { _swallow(e); }
}
// PFD 아래 버튼 — 켜짐(녹색) · 지금 맞춘 두 국
function navAutoRender() {
  const b = document.getElementById('nav-auto-btn');
  if (!b) return;
  const id = k => (navRadios[k] && navRadios[k].id) || '---';
  const sub = navAutoOn ? `${id('NAV1')} · ${id('NAV2')}` : 'OFF';
  // 폰에서는 'AUTO' 만(조작부 두 줄을 지키려고) — 이름 전체는 title · aria-label 에
  const h = `<span class="nav-auto-t"><span class="nav-w">NAV </span>AUTO<span class="nav-w"> TUNE</span></span><span class="susp-auto">${sub}</span>`;
  if (b._h !== h) { b._h = h; b.innerHTML = h; }
  b.classList.toggle('on', navAutoOn);
  b.title = navAutoOn ? 'NAV AUTO TUNE 켜짐 — NAV1 = 가까운 비행장 VOR · NAV2 = 가까운 항로 VOR (누르면 끔)'
                      : 'NAV AUTO TUNE 꺼짐 — 누르면 GPS 위치로 가까운 VOR 에 맞춘다';
  b.setAttribute('aria-pressed', navAutoOn ? 'true' : 'false');
  b.setAttribute('aria-label', `NAV AUTO TUNE ${navAutoOn ? '켜짐' : '꺼짐'}`);
}
appEvery('navAuto', NAV_AUTO_EVERY_MS, navAutoTick, { flying: true });
appEvery('navAutoBtn', 2000, navAutoRender, { visual: true });
navAutoRender();
if (typeof _SETTINGS_EXTRA !== 'undefined')
  _SETTINGS_EXTRA.push({ grp: 'nav', fn: (TOG, ACT) => ACT(act('navAutoToggle'), `📻 NAV AUTO TUNE ${navAutoOn ? '켜짐' : '꺼짐'}`, 'GPS 위치로 NAV1 = 가까운 비행장 VOR · NAV2 = 가까운 항로 VOR (PFD 아래 버튼과 같다)') });
appRegister({ navAutoToggle });
