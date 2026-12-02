// ══════════════════════════════════════════════════════════════════
//  29-native — 설치형 앱(Capacitor)에서만: 백그라운드 위치 · Wi-Fi 수신기(GDL90 UDP)
// ══════════════════════════════════════════════════════════════════
// 같은 웹 파일을 설치형 앱(native/ — Capacitor)으로 감싸면 브라우저가 못 하는 두 가지가 된다.
//   1) 백그라운드 위치 — 화면이 꺼지거나 다른 앱으로 가도 위치가 계속 온다(@capacitor-community/background-geolocation).
//      navigator.geolocation 의 watchPosition/clearWatch/getCurrentPosition 을 플러그인으로 바꿔 끼워,
//      GPS 처리(05-gps · 항적 기록)는 그대로 둔다. 안드로이드는 알림줄에 '위치 사용 중'이 뜬다(OS 규칙).
//   2) Wi-Fi 수신기 — Stratux · SkyEcho 등이 UDP 포트 4000 으로 뿌리는 GDL90 을 받아 USB 수신기와 같은 길(rxFeed)로.
// 브라우저(웹앱)에서는 아무것도 하지 않는다.
const NATIVE_GDL90_PORT = 4000;
function nativeOn() {
  try { return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()); } catch (e) { return false; }
}
function nativePlugin(name) { try { return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) || null; } catch (e) { return null; } }

// ── 1) 백그라운드 위치 ──────────────────────────────────────────────
// 플러그인 위치 → 브라우저 Position 꼴
function nativePos(l) {
  return { coords: { latitude: l.latitude, longitude: l.longitude, accuracy: l.accuracy, altitude: l.altitude == null ? null : l.altitude,
    altitudeAccuracy: l.altitudeAccuracy == null ? null : l.altitudeAccuracy, heading: l.bearing == null ? null : l.bearing, speed: l.speed == null ? null : l.speed },
    timestamp: l.time || Date.now() };
}
const _natErr = e => ({ code: e && e.code === 'NOT_AUTHORIZED' ? 1 : 2, message: (e && e.message) || String(e) });
function nativeGeoInstall(BG) {
  const geo = navigator.geolocation;
  if (!BG || !geo || geo.__native) return false;
  const W = new Map();      // 우리 번호 → 플러그인 watcher id(없으면 아직 만드는 중)
  let seq = 1;
  const add = (opts, cb) => BG.addWatcher(opts, cb);
  geo.watchPosition = function (ok, err) {
    const id = seq++;
    W.set(id, null);
    add({ backgroundTitle: 'SkyCompass — 위치 사용 중', backgroundMessage: '항법 · 비행 기록을 위해 위치를 씁니다. 앱에서 GPS 를 끄면 멈춥니다.',
          requestPermissions: true, stale: false, distanceFilter: 0 },
      (l, e) => { if (e) { if (err) err(_natErr(e)); if (e.code === 'NOT_AUTHORIZED') nativeAskSettings(BG); return; } if (l && ok) ok(nativePos(l)); })
      .then(wid => { if (W.has(id)) W.set(id, wid); else BG.removeWatcher({ id: wid }); })
      .catch(e => { W.delete(id); if (err) err(_natErr(e)); });
    return id;
  };
  geo.clearWatch = function (id) {
    const wid = W.get(id);
    W.delete(id);
    if (wid) BG.removeWatcher({ id: wid }).catch(_swallow);
  };
  geo.getCurrentPosition = function (ok, err, opts) {
    let done = false, wid = null;
    const tm = setTimeout(() => { if (done) return; done = true; if (wid) BG.removeWatcher({ id: wid }).catch(_swallow); if (err) err({ code: 3, message: 'timeout' }); }, (opts && opts.timeout) || 15000);
    add({ requestPermissions: true, stale: false }, (l, e) => {
      if (done) return;
      if (e) { done = true; clearTimeout(tm); if (err) err(_natErr(e)); return; }
      if (!l) return;
      done = true; clearTimeout(tm);
      if (wid) BG.removeWatcher({ id: wid }).catch(_swallow);
      if (ok) ok(nativePos(l));
    }).then(id => { wid = id; if (done) BG.removeWatcher({ id }).catch(_swallow); }).catch(e => { if (!done) { done = true; clearTimeout(tm); if (err) err(_natErr(e)); } });
  };
  geo.__native = true;
  return true;
}
async function nativeAskSettings(BG) {
  if (await uiConfirm('위치 권한이 없습니다 — 설정에서 위치를 "항상 허용"(또는 "앱 사용 중")으로 바꿔 주세요.\n지금 설정을 열까요?', { okText: '설정 열기' })) {
    try { await BG.openSettings(); } catch (e) { _swallow(e); }
  }
}

// ── 2) Wi-Fi 수신기(GDL90 · UDP 4000) ─────────────────────────────
function _natB64(s) {
  const bin = atob(String(s || '').replace(/\s+/g, ''));
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}
async function rxWifiConnect() {
  const U = nativePlugin('UdpSocket');
  if (!U) { uiAlert('Wi-Fi 수신기는 설치형 앱에서만 받을 수 있습니다.'); return false; }
  await rxDisconnect(true);
  let socketId = null, h = null;
  try {
    socketId = (await U.create({ properties: { name: 'gdl90', bufferSize: 8192 } })).socketId;
    await U.bind({ socketId, port: NATIVE_GDL90_PORT });
    h = await U.addListener('receive', ev => {
      if (!ev || ev.socketId !== socketId || RX.port !== port) return;
      try { rxFeed(_natB64(ev.buffer)); } catch (e) { _swallow(e); }
    });
  } catch (e) {
    try { if (socketId != null) await U.close({ socketId }); } catch (er) { _swallow(er); }
    uiAlert(`UDP ${NATIVE_GDL90_PORT} 를 열지 못했습니다 — ${(e && e.message) || e}`);
    return false;
  }
  // rxDisconnect 가 부르는 close() 를 갖춘 '포트'
  const port = { udp: socketId, close: async () => { try { if (h) await h.remove(); } catch (e) { _swallow(e); } await U.close({ socketId }); } };
  Object.assign(RX, { port, reader: null, kind: 'wifi', baud: 0, bytes: 0, gdl: 0, nmea: 0, bad: 0, err: '', t: Date.now() });
  if (typeof adsbOn !== 'undefined' && !adsbOn) adsbToggle(true);
  uiToast(`Wi-Fi 수신기 — UDP ${NATIVE_GDL90_PORT} 에서 GDL90 을 기다립니다(수신기 Wi-Fi 에 붙어 있어야 합니다)`, '', 6000);
  _rxSheetRefresh();
  return true;
}
// 수신기 창(26-rx)의 Wi-Fi 칸 — 설치형 앱이면 연결 단추
function nativeRxHtml() {
  if (!nativeOn() || !nativePlugin('UdpSocket')) return '';
  return RX.port && RX.kind === 'wifi'
    ? `<div class="ui-btns"><div class="ui-btn block danger" ${act('rxDisconnect')}>Wi-Fi 수신기 끊기</div></div>`
    : `<div class="ui-btns"><div class="ui-btn block primary" ${act('rxWifiConnect')}>Wi-Fi 수신기 받기(GDL90 · UDP ${NATIVE_GDL90_PORT})</div></div>`;
}

(function nativeInit() {
  if (!nativeOn()) return;
  document.documentElement.classList.add('native-app');
  try { nativeGeoInstall(nativePlugin('BackgroundGeolocation')); } catch (e) { _swallow(e); }
})();
appRegister({ rxWifiConnect });
