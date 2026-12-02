# SkyCompass 설치형 앱(Capacitor)

이 폴더는 저장소 맨 위의 웹 앱을 **그대로 감싸** 안드로이드·iOS 앱으로 만듭니다. 웹 코드는 따로 고치지 않습니다. 설치형 앱에서만 되는 일은 `js/29-native.js`가 맡습니다.

| 기능 | 웹앱(브라우저) | 설치형 앱 |
|---|---|---|
| 화면이 꺼지거나 다른 앱으로 가도 위치·기록 계속 | ✗(화면 끄기로 대신) | ✓ 백그라운드 위치(알림줄에 '위치 사용 중') |
| Wi-Fi ADS-B 수신기(Stratux·SkyEcho 등, GDL90 UDP 4000) | ✗ | ✓ 수신기 창 → "Wi-Fi 수신기 받기" |
| USB 수신기(Web Serial) | 크롬(안드로이드·PC) | ✗(안드로이드 WebView는 Web Serial이 없음) |

쓰는 플러그인:
- [`@capacitor-community/background-geolocation`](https://github.com/capacitor-community/background-geolocation): 백그라운드 위치
- [`capacitor-udp-socket`](https://github.com/gee1k/capacitor-udp-socket): UDP 수신. minSdk 24, Java 21이 필요합니다.

## 시험용 APK 받기(가장 쉬운 길)

1. GitHub의 **Actions → 안드로이드 APK → Run workflow**를 누릅니다.
2. 끝나면 실행 화면 아래 **Artifacts**의 `skycompass-debug-apk`를 받습니다.
3. 휴대폰에 옮겨 설치합니다("출처를 알 수 없는 앱" 허용이 필요합니다).

디버그 서명 APK라 시험용입니다. 마켓에는 아래의 출시 빌드로 올리십시오.

## 내 컴퓨터에서 만들기

준비할 것:
- Node 20 이상
- JDK 21
- Android Studio(Android SDK 35)
- iOS 빌드는 macOS와 Xcode

```bash
cd native
npm install
npm run android:init     # 웹 파일 복사 → android/ 만들기 → 권한 패치 → 동기화(처음 한 번)
npm run android:apk      # 디버그 APK: android/app/build/outputs/apk/debug/app-debug.apk
npx cap open android     # Android Studio로 열기
```

웹 코드를 바꾼 뒤에는 `npm run android:sync`만 실행하면 됩니다.

### 출시 빌드(서명)

Android Studio에서 **Build → Generate Signed Bundle / APK → Android App Bundle**을 고르고, 업로드 키로 서명합니다.

- 키 파일(.jks)과 비밀번호는 **저장소에 올리지 마십시오.**
- `capacitor.config.json`의 `appId`(지금은 `com.example.skycompass`)를 출시 전에 **내 도메인 기준 이름**으로 바꾸십시오(예: `kr.내도메인.skycompass`). 마켓에 한 번 올린 뒤에는 바꿀 수 없습니다.

### iOS

```bash
npm run ios:init
npx cap open ios
```

Xcode에서 `ios/App/App/Info.plist`에 다음을 넣습니다.

```xml
<key>NSLocationWhenInUseUsageDescription</key>
<string>계기 · 지도 · 비행 기록에 현재 위치를 씁니다.</string>
<key>NSLocationAlwaysAndWhenInUseUsageDescription</key>
<string>화면이 꺼져도 비행 기록을 이어 가려고 위치를 씁니다.</string>
<key>UIBackgroundModes</key>
<array><string>location</string></array>
<key>NSLocalNetworkUsageDescription</key>
<string>Wi-Fi ADS-B 수신기(GDL90)의 교통 자료를 받습니다.</string>
```

iOS에서 UDP를 받으려면 로컬 네트워크 권한이 필요합니다. 처음 연결할 때 iOS가 묻습니다.

## 안드로이드 권한(자동으로 들어감)

**플러그인이 넣는 것**
- `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`
- `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`
- `POST_NOTIFICATIONS`(안드로이드 13 이상에서 알림줄 표시)

**`scripts/patch-android.mjs`가 넣는 것**
- `ACCESS_WIFI_STATE`, `CHANGE_WIFI_MULTICAST_STATE`(Wi-Fi 수신기)
- 알림 채널 이름과 알림 아이콘
- minSdk 24

`capacitor.config.json`의 `android.useLegacyBridge: true`는 꺼야 하는 설정이 아닙니다. 이 설정이 없으면 백그라운드에서 5분이 지난 뒤 위치 갱신이 멈춥니다(플러그인 안내).

## Google Play 정책 메모

- **백그라운드 위치:** 이 앱은 `ACCESS_BACKGROUND_LOCATION`을 쓰지 않습니다. 포그라운드 서비스와 상시 알림으로 기록을 이어 갑니다. 다만 Play Console의 **포그라운드 서비스 유형(location)** 신고에는 "비행 중 항적 기록·항법" 용도를 적고, 동영상 시연을 준비하십시오.
- **데이터 보안 양식:** `docs/store/listing-ko.md`의 요약을 따르십시오.
- **위치정보법:** `docs/legal-review.md`를 참고하십시오.
