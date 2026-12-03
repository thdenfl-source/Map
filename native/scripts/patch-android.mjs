// `npx cap add android` 뒤에 한 번 — 앱이 더 필요로 하는 권한 · 설정을 넣는다.
// 위치 · 포그라운드 서비스 · 알림 권한은 background-geolocation 플러그인이 스스로 넣는다.
//   · Wi-Fi 수신기(GDL90 UDP 4000): ACCESS_WIFI_STATE · CHANGE_WIFI_MULTICAST_STATE(방송으로 뿌리는 수신기)
//   · 백그라운드 알림 이름(strings.xml): 알림줄 채널 이름 · 아이콘 색
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const AND = path.resolve(here, '..', 'android', 'app', 'src', 'main');
const manifest = path.join(AND, 'AndroidManifest.xml');
if (!fs.existsSync(manifest)) { console.error('android/ 가 없습니다 — 먼저 npx cap add android'); process.exit(1); }

let m = fs.readFileSync(manifest, 'utf8');
const PERMS = ['android.permission.ACCESS_WIFI_STATE', 'android.permission.CHANGE_WIFI_MULTICAST_STATE'];
const add = PERMS.filter(p => !m.includes(`"${p}"`)).map(p => `    <uses-permission android:name="${p}" />`).join('\n');
if (add) m = m.replace(/<\/manifest>\s*$/, `${add}\n</manifest>\n`);
// 화면을 켜 둔 채 비행하는 앱 — 세로 · 가로 모두
fs.writeFileSync(manifest, m);

const strings = path.join(AND, 'res', 'values', 'strings.xml');
if (fs.existsSync(strings)) {
  let s = fs.readFileSync(strings, 'utf8');
  const kv = {
    capacitor_background_geolocation_notification_channel_name: '위치 사용 중(비행 기록)',
    capacitor_background_geolocation_notification_icon: 'drawable/ic_tracking',
  };
  for (const [k, v] of Object.entries(kv)) {
    if (!s.includes(`name="${k}"`)) s = s.replace(/<\/resources>\s*$/, `    <string name="${k}">${v}</string>\n</resources>\n`);
  }
  fs.writeFileSync(strings, s);
}
// UDP 플러그인(capacitor-udp-socket)이 minSdk 24 를 요구한다 — Capacitor 7 기본(23)을 올린다
const vars = path.resolve(here, '..', 'android', 'variables.gradle');
if (fs.existsSync(vars)) {
  const v = fs.readFileSync(vars, 'utf8');
  fs.writeFileSync(vars, v.replace(/minSdkVersion\s*=\s*(\d+)/, (m, n) => `minSdkVersion = ${Math.max(24, +n)}`));
}
// 알림줄 아이콘 — 투명 바탕 흰 그림이어야 한다(플러그인 안내). 나침반 바늘 모양 벡터.
const dr = path.join(AND, 'res', 'drawable');
fs.mkdirSync(dr, { recursive: true });
fs.writeFileSync(path.join(dr, 'ic_tracking.xml'), `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFFFF" android:pathData="M12,2L17,20L12,16L7,20Z"/>
</vector>
`);
console.log('AndroidManifest · strings.xml 을 고쳤습니다' + (add ? ` (+ ${PERMS.length} 권한)` : ''));
