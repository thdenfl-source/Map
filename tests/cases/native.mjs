// 설치형 앱(Capacitor) 다리 — 백그라운드 위치 · Wi-Fi 수신기(29-native.js) · native/ 뼈대 · 스토어 자료
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/env.mjs';
export const name = '설치형 앱 · 스토어 자료';

export async function run(page, t) {
  await page.setViewportSize({ width: 390, height: 844 });
  const r = await page.evaluate(async () => {
    const out = { webNative: nativeOn(), webRx: nativeRxHtml() };
    // ── 가짜 플러그인 ──
    const cbs = new Map(); let wid = 0; const removed = [];
    const BG = {
      addWatcher: async (opts, cb) => { const id = 'w' + (++wid); cbs.set(id, { opts, cb }); return id; },
      removeWatcher: async ({ id }) => { removed.push(id); cbs.delete(id); },
      openSettings: async () => {},
    };
    const realGeo = { w: navigator.geolocation.watchPosition, c: navigator.geolocation.clearWatch, g: navigator.geolocation.getCurrentPosition };
    out.installed = nativeGeoInstall(BG);
    const got = [];
    const id = navigator.geolocation.watchPosition(p => got.push(p), e => got.push({ err: e }));
    await new Promise(r => setTimeout(r, 20));
    const w = [...cbs.values()][0];
    out.opts = w && w.opts;
    w.cb({ latitude: 37.55, longitude: 126.8, accuracy: 6, altitude: 120, altitudeAccuracy: 4, bearing: 145, speed: 30, time: 1700000000000 });
    w.cb(null, { code: 'NOT_AUTHORIZED', message: 'no' });
    out.pos = got[0]; out.err = got[1] && got[1].err;
    navigator.geolocation.clearWatch(id);
    await new Promise(r => setTimeout(r, 20));
    out.removed = removed.length === 1;
    // 한 번 받기
    const one = new Promise(res => navigator.geolocation.getCurrentPosition(p => res(p), e => res({ err: e }), { timeout: 2000 }));
    await new Promise(r => setTimeout(r, 20));
    [...cbs.values()].pop().cb({ latitude: 1, longitude: 2, accuracy: 9, altitude: null, bearing: null, speed: null, time: 5 });
    out.one = await one;
    await new Promise(r => setTimeout(r, 20));
    out.oneRemoved = cbs.size === 0;
    // ── Wi-Fi 수신기(UDP) ──
    const L = {}; const closed = [];
    const UDP = {
      create: async () => ({ socketId: 7 }),
      bind: async o => { out.bind = o; },
      addListener: async (ev, fn) => { L[ev] = fn; return { remove: async () => { delete L[ev]; } }; },
      close: async o => { closed.push(o.socketId); },
    };
    window.Capacitor = { isNativePlatform: () => true, Plugins: { UdpSocket: UDP, BackgroundGeolocation: BG } };
    out.native = nativeOn(); out.rxBtn = nativeRxHtml();
    RX_AC.clear();
    const ok = await rxWifiConnect();
    // GDL90 교통 보고 한 틀(base64)
    const m = new Uint8Array(28); m[0] = 20; const h = 0x71c777; m[2] = h >> 16; m[3] = (h >> 8) & 255; m[4] = h & 255;
    const s24 = v => (Math.round(v) + 0x1000000) % 0x1000000, la = s24(37.6 * 0x800000 / 180), lo = s24(127.1 * 0x800000 / 180);
    m[5] = la >> 16; m[6] = (la >> 8) & 255; m[7] = la & 255; m[8] = lo >> 16; m[9] = (lo >> 8) & 255; m[10] = lo & 255;
    const alt = Math.round((2500 + 1000) / 25); m[11] = alt >> 4; m[12] = ((alt & 15) << 4) | 0x08; m[13] = 0x88; m[14] = 100 >> 4; m[15] = (100 & 15) << 4; m[18] = 1;
    for (let i = 0; i < 8; i++) m[19 + i] = 'HLWIFI  '.charCodeAt(i);
    const crc = gdl90Crc(m), body = [...m, crc & 255, crc >> 8], fr = [0x7e];
    body.forEach(b => { if (b === 0x7e || b === 0x7d) fr.push(0x7d, b ^ 0x20); else fr.push(b); }); fr.push(0x7e);
    L.receive({ socketId: 7, buffer: btoa(String.fromCharCode(...fr)), remoteAddress: '192.168.10.1', remotePort: 4000 });
    L.receive({ socketId: 9, buffer: btoa('zzz') });                // 다른 소켓은 무시
    const a = RX_AC.get('71c777');
    out.wifi = { ok, kind: RX.kind, live: rxLive(), a: a && { cs: a.cs, lat: +a.lat.toFixed(2), alt: a.alt }, st: _rxStatusHtml() };
    await rxDisconnect(true);
    out.closed = closed; out.listenerGone = !L.receive && !RX.port;
    delete window.Capacitor;
    navigator.geolocation.watchPosition = realGeo.w; navigator.geolocation.clearWatch = realGeo.c; navigator.geolocation.getCurrentPosition = realGeo.g; delete navigator.geolocation.__native;
    return out;
  });
  t.ok(!r.webNative && r.webRx === '', '브라우저에서는 아무것도 바꾸지 않는다');
  t.ok(r.installed && /위치 사용 중/.test(r.opts.backgroundTitle) && r.opts.backgroundMessage && r.opts.distanceFilter === 0 && r.opts.stale === false, '설치형 앱 — 위치를 백그라운드 플러그인으로(알림줄 문구)');
  t.ok(r.pos && r.pos.coords.latitude === 37.55 && r.pos.coords.speed === 30 && r.pos.coords.heading === 145 && r.pos.timestamp === 1700000000000, 'GPS 처리(05-gps)가 그대로 받는 꼴로 바꿔 준다');
  t.ok(r.err && r.err.code === 1 && r.removed, '권한 없음 → 거부(1) · clearWatch 는 플러그인 watcher 를 지운다');
  t.ok(r.one && r.one.coords && r.one.coords.altitude === null && r.oneRemoved, '한 번 받기(getCurrentPosition) — 받고 나면 watcher 를 지운다');
  t.ok(r.native && /Wi-Fi 수신기 받기/.test(r.rxBtn) && r.bind && r.bind.port === 4000, 'Wi-Fi 수신기 — UDP 4000');
  t.ok(r.wifi.ok && r.wifi.kind === 'wifi' && r.wifi.live && r.wifi.a && r.wifi.a.cs === 'HLWIFI' && r.wifi.a.lat === 37.6 && /Wi-Fi UDP/.test(r.wifi.st), `받은 GDL90 이 USB 수신기와 같은 길로 — ${JSON.stringify(r.wifi.a)}`);
  t.ok(r.closed.includes(7) && r.listenerGone, '끊으면 소켓 · 듣기를 닫는다');
  // native/ 뼈대
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'native/package.json'), 'utf8'));
  const cap = JSON.parse(fs.readFileSync(path.join(ROOT, 'native/capacitor.config.json'), 'utf8'));
  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/android.yml'), 'utf8');
  t.ok(pkg.dependencies['@capacitor-community/background-geolocation'] && pkg.dependencies['capacitor-udp-socket'] && /^\^7\./.test(pkg.dependencies['@capacitor/core']), 'native/ — Capacitor 7 · 두 플러그인');
  t.ok(cap.webDir === 'www' && cap.android.useLegacyBridge === true, '백그라운드 5분 뒤 멈춤을 막는 설정(useLegacyBridge)');
  t.ok(/java-version: 21/.test(wf) && /assembleDebug/.test(wf) && /upload-artifact/.test(wf) && /workflow_dispatch/.test(wf), 'CI 에서 디버그 APK 를 만들어 올린다');
  // 스토어 자료
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const png = f => { const b = fs.readFileSync(path.join(ROOT, f)); return [b.readUInt32BE(16), b.readUInt32BE(20)].join('x'); };
  t.ok(Array.isArray(man.screenshots) && man.screenshots.length >= 4 && man.screenshots.every(s => fs.existsSync(path.join(ROOT, s.src)) && png(s.src) === s.sizes && s.form_factor === 'narrow' && s.label), `앱 화면 사진 ${man.screenshots.length}장(1080×1920) — 설치 창에 보인다`);
  t.eq(png('docs/store/screens/feature-1024x500.png'), '1024x500', 'Google Play 대표 그림 1024×500');
  const ko = fs.readFileSync(path.join(ROOT, 'docs/store/listing-ko.md'), 'utf8');
  const short = (/## 짧은 설명[^\n]*\n([^\n]+)/.exec(ko) || [])[1] || '';
  t.ok(short.length > 20 && short.length <= 80 && /공식 항법장비가 아닙니다/.test(ko) && /데이터 보안/.test(ko), `등록 문구 — 짧은 설명 ${short.length}자 · 면책 · 데이터 보안`);
  t.ok(page.errors.length === 0, '페이지 오류 없음' + (page.errors.length ? ': ' + page.errors.join(' | ') : ''));
}
