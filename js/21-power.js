// ══════════════════════════════════════════════════════════════════
//  21-power — 배터리 절약
// ══════════════════════════════════════════════════════════════════
// 화면 · GPS 가 가장 많이 먹는다(둘 다 비행에 꼭 필요하다). 그 밖에 앱이 쓰는 몫을 줄인다.
//   · 늘(07-loop · 10-tools · 15-mapui): PFD 루프는 그릴 때만 깬다(종전 60번/초 → 4~10번/초),
//     항적 선은 새 점만 잇고, 항적 백업은 10초마다, 값 줄은 1초마다
//   · 절전 모드: 자동(배터리 30% 이하 · 충전 중 아님) · 켬 · 끔
//       PFD 10 → 5fps(센서) · 4 → 2fps, 화면 표시만 하는 일은 반으로, ADS-B 는 20초마다
//   · 착륙한 뒤 GPS 만 켜진 채 10분 서 있으면 'GPS 끄기' 를 권한다
//   · 소모 빠르기(%/시간)를 재서 설정에 보여 준다
const BAT_AUTO_LEVEL = 0.3, GPS_IDLE_MIN = 10;
let batMode = 'auto';
try { const v = appStore.str('batMode'); if (['auto', 'on', 'off'].includes(v)) batMode = v; } catch (e) { _swallow(e); }
const BAT = { level: null, charging: null, samples: [], saver: false, idleSince: 0, idleAsked: 0 };
function batSaverOn() {
  if (batMode === 'on') return true;
  if (batMode === 'off') return false;
  return BAT.level != null && BAT.charging === false && BAT.level <= BAT_AUTO_LEVEL;
}
// 최근 소모 빠르기 — 충전하지 않은 동안 10분 넘게 잰 것만(%/시간)
function batDrainPerHour() {
  const s = BAT.samples.filter(x => !x.charging);
  if (s.length < 2) return null;
  const a = s[0], b = s[s.length - 1], h = (b.t - a.t) / 3600e3;
  if (h < 1 / 6 || a.level <= b.level) return h >= 1 / 6 ? 0 : null;
  return Math.round((a.level - b.level) * 100 / h);
}
function _batSample(bat) {
  BAT.level = bat.level; BAT.charging = bat.charging;
  const now = Date.now(), last = BAT.samples[BAT.samples.length - 1];
  if (last && last.charging !== bat.charging) BAT.samples = [];        // 충전을 꽂거나 뽑으면 새로 잰다
  BAT.samples.push({ t: now, level: bat.level, charging: bat.charging });
  BAT.samples = BAT.samples.filter(x => now - x.t <= 3600e3);          // 최근 1시간
  const on = batSaverOn();
  if (on !== BAT.saver) {
    BAT.saver = on;
    appEmit('bat:saver', on);
    if (on && batMode === 'auto') uiToast(`배터리 ${Math.round(bat.level * 100)}% — 절전 모드: 계기 그리기를 줄이고 화면 표시를 덜 자주 바꿉니다`, 'warn', 7000);
    try { if (on && typeof _view3dOn !== 'undefined' && _view3dOn) uiToast('3D 지도는 배터리를 많이 씁니다 — 2D 로 돌리기를 권합니다', 'warn', 7000); } catch (e) { _swallow(e); }
  }
}
(function batWatch() {
  if (!navigator.getBattery) return;
  navigator.getBattery().then(bat => {
    const f = () => { try { _batSample(bat); } catch (e) { _swallow(e); } };
    f();
    bat.addEventListener('levelchange', f);
    bat.addEventListener('chargingchange', f);
  }).catch(_swallow);
})();
function batModeCycle() {
  batMode = { auto: 'on', on: 'off', off: 'auto' }[batMode];
  appStore.setStr('batMode', batMode);
  BAT.saver = batSaverOn();
  appEmit('bat:saver', BAT.saver);
  uiToast(`절전 모드 — ${batModeLabel()}`);
  if (window.currentMode === 'SETTINGS') switchMode('SETTINGS');
}
function batModeLabel() { return { auto: `자동(배터리 ${Math.round(BAT_AUTO_LEVEL * 100)}% 이하)`, on: '켬', off: '끔' }[batMode]; }
function batStatusText() {
  const p = [];
  if (BAT.level != null) p.push(`배터리 ${Math.round(BAT.level * 100)}%${BAT.charging ? ' 충전 중' : ''}`);
  const r = batDrainPerHour();
  if (r != null) p.push(`최근 소모 ${r}%/시간`);
  p.push(batSaverOn() ? '지금 절전 중' : '지금 보통');
  return p.join(' · ');
}
_SETTINGS_EXTRA.push({ grp: 'display', fn: (TOG, ACT) => ACT(act('batModeCycle'), `절전 모드 ${batModeLabel()}`,
  `${batStatusText()} — 계기 · 화면 표시를 덜 자주 그립니다(경보 · GPS · 녹화는 그대로). 화면 밝기와 3D 지도가 가장 크게 먹습니다`) });

// 착륙한 뒤 GPS 만 켜진 채 서 있으면 — GPS 끄기를 권한다(묻기만 한다)
function gpsIdleTick(nowMs) {
  const now = nowMs || Date.now();
  const on = typeof gpsMode !== 'undefined' && gpsMode;
  const flying = (typeof uxFlightOn !== 'undefined' && uxFlightOn) || (!!ftCurrent()) || (typeof _trkRec !== 'undefined' && _trkRec);
  let gs = 0; try { gs = _flGsKt(); } catch (e) { _swallow(e); }
  if (!on || flying || gs >= 5) { BAT.idleSince = 0; return; }
  if (!BAT.idleSince) { BAT.idleSince = now; return; }
  if (now - BAT.idleSince < GPS_IDLE_MIN * 60e3 || now - BAT.idleAsked < 60 * 60e3) return;
  BAT.idleAsked = now;
  uiToast(`GPS 가 ${GPS_IDLE_MIN}분째 켜진 채 서 있습니다 — 배터리를 아끼려면 끄세요`, 'warn', 20000,
    { action: { label: 'GPS 끄기', fn: () => { try { if (gpsMode) toggleGPS(); } catch (e) { _swallow(e); } } } });
}
appEvery('gpsIdle', 30000, gpsIdleTick);

appRegister({ batModeCycle });

// ── 절전 중 화면 — body.bat-saver (css/theme.css 가 시트 · 알림 · 대화상자 뒤의 흐림(GPU)을 끈다) ──
// (예전 25-polish.js — 절전과 한 몸이라 여기로 옮겼다)
// (누름 진동은 17-ux.js 가 맡는다)
function _thBatClass() {
  try { document.body.classList.toggle('bat-saver', batSaverOn()); } catch (e) { _swallow(e); }
}
_thBatClass();
appOn('bat:saver', _thBatClass);   // 절전이 켜지고 꺼질 때만(21-power) — 30초마다 들여다보지 않는다
