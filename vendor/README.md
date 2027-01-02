# vendor — 외부 라이브러리 사본

종전에는 이 파일들을 CDN(unpkg · jsDelivr · cdnjs)에서 받아 썼다.
그런데 CDN 이 안 받아지면 앱이 통째로 죽는다. 실제로 네트워크가 없는 환경에서
확인하면 `L is not defined` → `leafMap is not defined` 순으로 무너져 흰 화면이 된다.

서비스워커가 CDN 응답을 캐시하긴 했지만 **한 번은 성공적으로 받아야** 한다.
새 기기·새 브라우저·캐시 정리 직후에 음영지역이면 그대로 먹통이다.
비행 중에 쓰는 도구에 맞지 않는 위험이라 저장소에 직접 넣는다.

| 파일 | 버전 | 용도 |
|---|---|---|
| leaflet.js · leaflet.css · images/ | 1.9.4 | 2D 지도 |
| leaflet-velocity.min.js · .css | 2.1.0 | 바람 입자 레이어 |
| maplibre-gl.mjs · maplibre-gl-worker.mjs · .css | 6.23.1 | 3D 지형 — ES 모듈(import()로 읽음) · WebGL2 필요 · 시험 브라우저는 `--allow-file-access-from-files` |
| jszip.min.js | 3.10.1 | AIRAC ZIP 가져오기 |
| pdf.min.js · pdf.worker.min.js | 3.11.174 | 차트 PDF 뷰어 |
| jsQR.js | 1.4.0 | QR 읽기(카메라 · 사진) — 받기 화면을 열 때만 불러온다 |
| qrcode.js | 1.4.4 | QR 그리기(npm `qrcode-generator` · 라이선스 MIT 는 파일 머리에) |

각 라이선스는 `licenses/` 에 원본 그대로 두었다(전부 BSD-2/MIT/Apache-2.0 계열).

## 갱신 방법

버전을 올릴 때는 npm 배포본에서 그대로 꺼내 온다. 손으로 고치지 않는다.

    npm pack leaflet@<버전>
    tar xf leaflet-<버전>.tgz
    cp package/dist/leaflet.js package/dist/leaflet.css vendor/

maplibre-gl(6 판부터 ES 모듈)은 세 파일을 꺼낸다 — 모듈 · 작업 스레드 · 꾸미기.

    cp package/dist/maplibre-gl.mjs package/dist/maplibre-gl-worker.mjs package/dist/maplibre-gl.css vendor/

작업 스레드 주소는 앱이 `setWorkerUrl`로 정해 준다(`js/00-app.js` VENDOR_LIBS) — 라이브러리가 붙이는 `?v=판` 꼬리 없이,
오프라인 캐시(`sw.js` STATIC)의 주소와 같게. 큰 판(메이저)을 올릴 때는 앱이 쓰는 API 가 없어지지 않았는지 CHANGELOG 의 ⚠️ 항목을 본다.

바꾼 뒤에는 `sw.js` 의 CACHE 버전을 올려야 사용자 기기에 반영된다.
판을 바꾸면 `scripts/vendor-check.mjs` 의 `VENDOR` 목록과 `licenses/` 도 함께 고친다.

## 판 점검(한 달에 한 번쯤)

    node scripts/vendor-check.mjs

새 판이 있는지(↑), npm 보안 공지가 걸렸는지(✗ · △)를 본다. 알고도 그대로 두는 공지는 그 파일의 `ACCEPTED` 에 까닭을 적는다.
CI 는 인터넷 없이 `--offline`(이 표 · 목록 · 라이선스 파일이 맞는지)만 본다.
