// ══════════════════════════════════════════════════════════════════
//  26-dark — 화면 끄기(기록 계속)
// ══════════════════════════════════════════════════════════════════
// 웹앱은 화면이 정말 꺼지면(전원 단추 · 화면 자동 꺼짐) 브라우저가 멈춰 GPS 도 기록도 멈춘다 —
// 브라우저가 허락하지 않는 일이라 앱이 막을 수 없다. 그래서 '꺼진 것처럼' 둔다:
//   · 화면 전체를 완전한 검정으로 덮는다 — OLED 화면은 검은 점이 꺼져 있어 화면이 꺼진 것과 거의 같다
//     (LCD 는 뒷불이 켜져 있어 덜 아낀다)
//   · 화면 꺼짐 막기(Wake Lock)를 잡아 OS 가 화면을 끄지 않게 한다 — 그래서 GPS · 항적 기록 · 경보 · 음성은 그대로 돈다
//   · 지도 · 계기 그리기는 멈춘다(그리는 일이 배터리를 가장 많이 먹는다)
//   · 두 번 누르면 켜진다. 경고 · 주의 알림이 뜨면 저절로 켜진다
// 전원 단추로 화면을 끄면 그 동안은 기록되지 않는다 — 돌아오면 비었던 시간을 알린다.
let _darkOn = false, _darkTapT = 0, _darkHintTm = 0, _darkHiddenAt = 0, _darkLastTouch = Date.now();
let darkAuto = (() => { try { return localStorage.getItem('darkAuto') === '1'; } catch (e) { return false; } })();
const DARK_AUTO_MS = 3 * 60e3, DARK_TAP_MS = 2500;
function appDark() { return _darkOn; }

async function darkStart() {
  if (_darkOn) return true;
  if (!('wakeLock' in navigator) && !(await uiConfirm('이 브라우저는 화면 꺼짐을 막지 못합니다 — 기기가 화면을 끄면 기록이 멈출 수 있습니다.\n그래도 검은 화면으로 둘까요?', { okText: '그래도', cancelText: '그만' }))) return false;
  _darkOn = true; _darkTapT = 0;
  const ov = document.createElement('div');
  ov.id = 'dark-ov';
  ov.setAttribute('role', 'button');
  ov.setAttribute('aria-label', '화면 꺼짐(기록 계속) — 두 번 누르면 켜집니다');
  ov.innerHTML = `<div class="dk-hint"></div>`;
  ov.addEventListener('pointerdown', _darkTap);
  document.body.appendChild(ov);
  document.documentElement.classList.add('dark-on');
  try { _wakeAcquire(); } catch (e) { _swallow(e); }
  _darkHint(true);
  return true;
}
function darkStop(why) {
  if (!_darkOn) return;
  _darkOn = false;
  clearTimeout(_darkHintTm);
  const ov = document.getElementById('dark-ov'); if (ov) ov.remove();
  document.documentElement.classList.remove('dark-on');
  _darkLastTouch = Date.now();
  try { simWake(); } catch (e) { _swallow(e); }
  try { leafMap.invalidateSize(); } catch (e) { _swallow(e); }
  if (why) setTimeout(() => uiToast(`화면을 켰습니다 — ${why}`, '', 3000), 50);
}
function _darkTap(e) {
  e.preventDefault(); e.stopPropagation();
  const now = Date.now();
  if (now - _darkTapT < DARK_TAP_MS) { darkStop(); return; }
  _darkTapT = now;
  _darkHint(false);
}
// 잠깐 흐린 글자 — 자리를 바꿔 가며(한 자리에 오래 두면 OLED 가 탄다)
function _darkHint(first) {
  const el = document.querySelector('#dark-ov .dk-hint'); if (!el) return;
  const rec = typeof _trkRec !== 'undefined' && _trkRec;
  const n = rec && typeof _trkPts !== 'undefined' ? _trkPts.length : 0;
  el.innerHTML = `${rec ? `<b>● 기록 중</b> · ${n}점` : `<b>기록 중이 아닙니다</b> — 비행 시작을 먼저 누르세요`}<br>` +
    (first ? '화면을 끈 것처럼 둡니다 · GPS · 기록 · 경보는 그대로<br>두 번 누르면 화면을 켭니다' : '한 번 더 누르면 화면을 켭니다');
  el.style.top = `${20 + Math.random() * 55}%`;
  el.classList.add('on');
  clearTimeout(_darkHintTm);
  _darkHintTm = setTimeout(() => el.classList.remove('on'), first ? 4000 : DARK_TAP_MS);
}

// 경고 · 주의 알림이 뜨면 화면을 켠다(보아야 할 것이 생겼다)
(function () {
  if (typeof uiToast !== 'function') return;
  const base = uiToast;
  uiToast = function (msg, kind) {
    if (_darkOn && (kind === 'warn' || kind === 'err')) darkStop('알림');
    return base.apply(this, arguments);
  };
})();

// 손대지 않으면 화면 끄기(설정 — 기본 꺼짐: 지도를 보기만 하는 동안 꺼지면 곤란하다)
document.addEventListener('pointerdown', () => { _darkLastTouch = Date.now(); }, { capture: true, passive: true });
appEvery('darkAuto', 10000, () => {
  if (!darkAuto || _darkOn || appHidden() || !(typeof _trkRec !== 'undefined' && _trkRec)) return;
  if (Date.now() - _darkLastTouch > DARK_AUTO_MS) darkStart();
});
function darkAutoToggle() {
  darkAuto = !darkAuto;
  try { localStorage.setItem('darkAuto', darkAuto ? '1' : '0'); } catch (e) { _swallow(e); }
  _darkLastTouch = Date.now();
  return darkAuto;
}

// 전원 단추로 정말 꺼졌다가 돌아오면 — 그 동안 비었다고 알린다
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { _darkHiddenAt = Date.now(); return; }
  const gap = _darkHiddenAt ? Date.now() - _darkHiddenAt : 0;
  _darkHiddenAt = 0;
  if (gap > 90e3 && typeof _trkRec !== 'undefined' && _trkRec)
    uiToast(`화면이 꺼졌던 ${Math.round(gap / 60000)}분은 기록되지 않았습니다 — 다음에는 ⋯ 더보기 → 화면 끄기(기록 계속)`, '', 9000,
      { action: { label: '지금 끄기', fn: darkStart } });
});

// ── 들어가는 곳 — 지도 ⋯ 더보기 · 설정 → 기록 · 비행 시작 직후 ─────
(function darkBtn() {
  const more = document.getElementById('map-more');
  if (!more || document.getElementById('dark-btn')) return;
  const b = document.createElement('button');
  b.id = 'dark-btn'; b.className = 'sim-btn'; b.setAttribute('data-act', 'darkStart');
  b.title = '화면 끄기 — 검은 화면으로 두고 GPS · 기록 · 경보는 계속(두 번 누르면 켜짐)';
  b.innerHTML = `${icon('moon', 'cat-' + iconCat('moon'))}<span>화면 끄기</span>`;
  const fs = document.getElementById('flight-start-btn');
  if (fs && fs.nextSibling) more.insertBefore(b, fs.nextSibling); else more.appendChild(b);
})();
if (typeof flightStart === 'function') {
  const base = flightStart;
  flightStart = async function () {
    const r = await base.apply(this, arguments);
    try { if (typeof _trkRec !== 'undefined' && _trkRec) uiToast('기록 중 — 화면을 꺼도 계속 기록하려면 전원 단추 대신 "화면 끄기"', '', 6000, { action: { label: '화면 끄기', fn: darkStart } }); } catch (e) { _swallow(e); }
    return r;
  };
}
SET_TOGGLES.darkAuto = darkAutoToggle;
_SETTINGS_EXTRA.push({ grp: 'log', fn: (TOG, ACT) => ACT(act('darkStart'), '화면 끄기(기록 계속)', '검은 화면으로 두고 GPS · 항적 기록 · 경보 · 음성은 그대로 — 두 번 누르면 켜짐(OLED 화면은 꺼진 것과 거의 같은 전력)') +
  TOG('darkAuto', '손대지 않으면 화면 끄기', `기록 중 ${DARK_AUTO_MS / 60000}분 동안 손대지 않으면 위와 같이 검은 화면으로(경고 · 주의는 켜서 알림)`, darkAuto) });

(function darkCss() {
  const st = document.createElement('style');
  st.textContent = `
#dark-ov { position:fixed; inset:0; z-index:2147483000; background:#000; cursor:none; touch-action:none; }
#dark-ov .dk-hint { position:absolute; left:0; right:0; text-align:center; color:#3a4350; font:600 13px/1.6 -apple-system,Segoe UI,Roboto,sans-serif;
  opacity:0; transition:opacity .4s; pointer-events:none; } #dark-ov .dk-hint.on { opacity:1; } #dark-ov .dk-hint b { color:#6b2a2a; }
html.dark-on #app, html.dark-on #phone-bar { visibility:hidden; }`;
  document.head.appendChild(st);
})();

appRegister({ darkStart, darkStop, darkAutoToggle });
