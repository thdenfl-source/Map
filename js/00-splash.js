// ══════════════════════════════════════════════════════════════════
//  00-splash — 시작 화면(SkyCompass)
// ══════════════════════════════════════════════════════════════════
// 그림은 index.html 에 바로 들어 있다(스크립트를 기다리지 않고 곧바로 보이게).
// 앱이 다 읽히면(load) START 가 켜지고, 누르면 사라지며 앱 화면이 드러난다.
// 건너뛰는 때: 설정에서 끈 경우 · 받은 링크(#nx= · #fpl= · #tpf=)나 홈 화면 바로가기(?go=)로 연 경우 ·
// 자동 검사(navigator.webdriver).
let splashOn = false;
function splashOffSet() { try { return localStorage.getItem('splashOff') === '1'; } catch (e) { return false; } }
function _splashReady() {
  const b = document.getElementById('splash-start');
  if (!b) return;
  b.disabled = false; b.textContent = 'START'; b.classList.add('ready');
  try { b.focus({ preventScroll: true }); } catch (e) { /* 초점은 없어도 된다 */ }
}
function splashShow() {
  const el = document.getElementById('splash');
  if (!el) return false;
  el.classList.remove('off', 'bye');
  splashOn = true;
  document.documentElement.classList.add('splash-on');
  if (document.readyState === 'complete') _splashReady();
  return true;
}
function splashStart() {
  const el = document.getElementById('splash');
  if (!el || !splashOn) return false;
  splashOn = false;
  el.classList.add('bye');
  document.documentElement.classList.remove('splash-on');
  setTimeout(() => { el.classList.add('off'); el.classList.remove('bye'); }, 460);
  // 가려져 있던 동안 잡힌 크기를 다시 잰다
  setTimeout(() => {
    try { fitAppViewport(); } catch (e) { /* 아직 없으면 그대로 */ }
    try { leafMap.invalidateSize(); } catch (e) { /* 위와 같다 */ }
  }, 60);
  return true;
}
function splashToggle() {
  const off = !splashOffSet();
  try { localStorage.setItem('splashOff', off ? '1' : '0'); } catch (e) { /* 저장 못 해도 이번엔 그대로 */ }
}
(function splashInit() {
  const el = document.getElementById('splash');
  if (!el) return;
  const b = document.getElementById('splash-start');
  if (b) b.addEventListener('click', splashStart);
  // 엔터 · 스페이스로도
  document.addEventListener('keydown', e => { if (splashOn && (e.key === 'Enter' || e.key === ' ') && !document.getElementById('splash-start').disabled) { e.preventDefault(); splashStart(); } });
  const skip = splashOffSet() || navigator.webdriver ||
    /[#&](nx|fpl|tpf|sync)=/.test(location.hash || '') || /[?&]go=/.test(location.search || '');
  if (skip) { el.classList.add('off'); return; }
  splashShow();
  window.addEventListener('load', _splashReady);
})();
// 설정 — 앱 묶음에 켜고 끄기(앞 파일이 다 읽힌 뒤에 붙인다)
window.addEventListener('load', () => {
  try {
    SET_TOGGLES.splash = splashToggle;
    _SETTINGS_EXTRA.push({ grp: 'app', fn: (TOG) => TOG('splash', '시작 화면(SkyCompass)', '앱을 열 때 시작 화면을 보이고 START 로 들어갑니다', !splashOffSet()) });
    appRegister({ splashStart, splashShow });
  } catch (e) { /* 설정 줄이 없어도 시작 화면은 돈다 */ }
});
