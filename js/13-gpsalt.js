// ══════════════════════════════════════════════════════════════════
//  13-gpsalt — GPS 고도를 해면 기준으로
// ══════════════════════════════════════════════════════════════════
// 표준(W3C Geolocation)이 말하는 altitude 는 WGS84 '타원체' 높이다. 해면(지오이드)과의
// 차이(지오이드고 N)가 한국에서는 약 +21~+32m — 그대로 쓰면 고도가 25m(80ft) 남짓 높게
// 나와 지형·장애물 여유 판정이 그만큼 낙관적이 된다.
//   해면 고도 = 타원체 높이 − N
// 다만 애플 기기(iPhone·iPad·Mac Safari)는 브라우저가 이미 해면 고도를 준다(CoreLocation).
// 그래서 '자동' 은 애플 기기면 그대로, 아니면 N 을 뺀다. 지역 지오이드 모델을 싣는 대신
// 한국 안에서는 대표값 26m(±5m)를 쓰고, 정확히 맞추고 싶으면 '공항 표고에 맞추기'로
// 땅에 있을 때 한 번 보정한다(그 차이를 사용자 보정으로 남긴다).

const GEOID_KR_M = 26;                                       // 남한 대표 지오이드고(대략 21~32m)
const GEOID_KR_BOX = [32.5, 124.0, 39.0, 131.5];             // 이 안에서만 대표값을 쓴다
function gpsAltMode() { try { return localStorage.getItem('gpsAltMode') || 'auto'; } catch (e) { return 'auto'; } }
function gpsAltOffsetFt() { const v = +(localStorage.getItem('gpsAltOffsetFt') || 0); return Number.isFinite(v) ? v : 0; }
// 애플 기기의 브라우저는 해면 고도를 준다(모든 iOS 브라우저는 WebKit + CoreLocation)
function gpsAltIsMsl() {
  try {
    const ua = navigator.userAgent || '';
    const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const macSafari = /Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua);
    return ios || macSafari;
  } catch (e) { return false; }
}
function geoidN(lat, lon) {
  const b = GEOID_KR_BOX;
  return lat >= b[0] && lat <= b[2] && lon >= b[1] && lon <= b[3] ? GEOID_KR_M : 0;
}
// 타원체 높이(m) → 해면 고도(m). 사용자 보정(ft)을 더한다
function gpsAltMsl(ellM, lat, lon) {
  const mode = gpsAltMode();
  let n = 0;
  if (mode === 'auto') n = gpsAltIsMsl() ? 0 : geoidN(lat, lon);
  return ellM - n + gpsAltOffsetFt() / 3.28084;
}
function gpsAltInfo() {
  const mode = gpsAltMode();
  const n = mode === 'auto' && !gpsAltIsMsl() ? geoidN(S.lat, S.lon) : 0;
  return { mode, n, msl: gpsAltIsMsl(), offFt: gpsAltOffsetFt(), rawM: typeof _gpsRawAltM !== 'undefined' ? _gpsRawAltM : null };
}
function gpsAltSetMode(m) {
  try { localStorage.setItem('gpsAltMode', m); } catch (e) { _swallow(e); }
  switchMode('GPSALT');
}
function gpsAltNudge(ft) {
  try { localStorage.setItem('gpsAltOffsetFt', String(Math.round(gpsAltOffsetFt() + ft))); } catch (e) { _swallow(e); }
  switchMode('GPSALT');
}
// 초기화 — 바로 지우되 되돌리기를 준다(잘못 눌러 보정을 잃지 않게)
function gpsAltReset() {
  let keep = null; try { keep = localStorage.getItem('gpsAltOffsetFt'); } catch (e) { _swallow(e); }
  try { localStorage.removeItem('gpsAltOffsetFt'); } catch (e) { _swallow(e); }
  switchMode('GPSALT');
  if (keep != null) uiUndoToast('GPS 고도 보정을 초기화했습니다', () => { try { localStorage.setItem('gpsAltOffsetFt', keep); } catch (e) { _swallow(e); } if (window.currentMode === 'GPSALT') switchMode('GPSALT'); });
}
// 땅에 있을 때(지상속도 5kt 미만) 1NM 안 공항의 표고에 맞춘다
function gpsAltCalibrate() {
  const I = gpsAltInfo();
  if (I.rawM == null || typeof gpsMode === 'undefined' || !gpsMode) { uiAlert('GPS 고도가 아직 없습니다 — GPS 를 켜고 잠시 기다려 주십시오.'); return; }
  if (_flGsKt() >= 5) { uiAlert('땅에 서 있을 때만 맞출 수 있습니다(지상속도 5kt 미만).'); return; }
  let best = null;
  (typeof RUNWAYS !== 'undefined' ? RUNWAYS : []).forEach(r => {
    const a = AIRPORTS_KR.find(x => x.icao === r.apt);
    if (!a || !Number.isFinite(r.elev)) return;
    const d = distance(S.lat, S.lon, a.lat, a.lon);
    if (d <= 1 && (!best || d < best.d)) best = { d, icao: a.icao, elev: r.elev };
  });
  if (!best) { uiAlert('1NM 안에 표고를 아는 공항이 없습니다. +/− 단추로 직접 맞추십시오.'); return; }
  const before = (I.rawM - I.n) * 3.28084;                    // 사용자 보정 전 해면 고도(ft)
  const off = Math.round(best.elev - before);
  try { localStorage.setItem('gpsAltOffsetFt', String(off)); } catch (e) { _swallow(e); }
  uiToast(`고도 보정 ${off >= 0 ? '+' : ''}${off}ft — ${best.icao} 표고 ${best.elev}ft 에 맞췄습니다`);
  switchMode('GPSALT');
  return off;
}
function renderGpsAltScreen(container, footer, title) {
  title.innerText = 'GPS Altitude';
  const I = gpsAltInfo();
  const rawFt = I.rawM == null ? null : I.rawM * 3.28084;
  const fixed = rawFt == null ? null : rawFt - I.n * 3.28084 + I.offFt;
  const seg = (m, t) => `<b ${act('gpsAltSetMode', m)} class="${I.mode === m ? 'on' : ''}">${t}</b>`;
  container.innerHTML =
    `<div class="br-sec"><div class="br-h">지금</div>` +
      `<div class="br-li">GPS 원래 값 ${rawFt == null ? '—' : uAlt(rawFt)} ${I.msl ? '(이 기기는 해면 기준)' : '(타원체 기준)'}</div>` +
      `<div class="br-li">해면 보정 −${Math.round(I.n * 3.28084)}ft${I.n ? ` (지오이드 ${I.n}m)` : ''} · 사용자 보정 ${I.offFt >= 0 ? '+' : ''}${Math.round(I.offFt)}ft</div>` +
      `<div class="br-li"><b>쓰는 고도 ${fixed == null ? '—' : uAlt(fixed)}</b></div></div>` +
    `<div class="br-sec"><div class="br-h">해면 보정</div><div class="wpt-fly">${seg('auto', '자동')}${seg('off', '끔')}</div>` +
      `<div class="br-li dim">자동: iPhone·iPad·Mac Safari 는 이미 해면 기준이라 그대로, 그 밖(안드로이드 등)은 한국 대표 지오이드고 ${GEOID_KR_M}m(±5m)를 뺍니다.</div></div>` +
    `<div class="br-sec"><div class="br-h">사용자 보정</div>` +
      `<div class="ui-btns"><div ${act('gpsAltNudge', -50)} class="ui-btn sm">−50ft</div><div ${act('gpsAltNudge', -10)} class="ui-btn sm">−10</div>` +
      `<div ${act('gpsAltNudge', 10)} class="ui-btn sm">+10</div><div ${act('gpsAltNudge', 50)} class="ui-btn sm">+50ft</div></div>` +
      `<div class="ui-btns" style="margin-top:5px;"><div ${act('gpsAltCalibrate')} class="ui-btn block sm primary">🛬 공항 표고에 맞추기(땅에서)</div>` +
      `<div ${act('gpsAltReset')} class="ui-btn block sm">초기화</div></div></div>`;
  footer.innerHTML = cduFooter("switchMode('SETTINGS')");
}
CDU_SCREENS.GPSALT = renderGpsAltScreen;
if (typeof _SETTINGS_EXTRA !== 'undefined')
  _SETTINGS_EXTRA.push({ grp: 'nav', fn: (TOG, ACT) => { const I = gpsAltInfo();
    return ACT(act('switchMode', 'GPSALT'), '📏 GPS 고도 보정', `${I.mode === 'auto' ? (I.msl ? '자동 — 이 기기는 해면 기준' : `자동 — 해면 보정 −${I.n}m`) : '보정 끔'}${I.offFt ? ` · 사용자 ${I.offFt >= 0 ? '+' : ''}${Math.round(I.offFt)}ft` : ''}`); } });

appRegister({ gpsAltSetMode, gpsAltNudge, gpsAltReset, gpsAltCalibrate });
