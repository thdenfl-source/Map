// ══════════════════════════════════════════════════════════════════
//  25-polish — 테마 보조(css/theme.css 와 짝)
// ══════════════════════════════════════════════════════════════════
// 배터리 절약 중이면 body.bat-saver — theme.css 가 시트 · 알림 · 대화상자 뒤의 흐림(GPU)을 끈다.
// (누름 진동은 17-ux.js 가 맡는다)
function _thBatClass() {
  try { document.body.classList.toggle('bat-saver', typeof batSaverOn === 'function' && batSaverOn()); } catch (e) { _swallow(e); }
}
_thBatClass();
appEvery('themeBat', 30000, _thBatClass);
