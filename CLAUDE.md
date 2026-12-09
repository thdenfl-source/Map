# Map(개발판) — Claude 작업 지침

이 저장소는 **SkyCompass 개발판**이다. 배포판은 `thdenfl-source/sky-compass`이며, 두 저장소의 앱 코드는 같게 유지한다.

## 항상 따를 규칙

### 배포판과 함께 PR 만들기
- 앱을 고치는 작업은 **배포판(sky-compass)과 개발판(Map) 두 저장소에 같은 변경을 넣고 PR을 하나씩 함께 만든다.**
- 한쪽에서 먼저 고치고 테스트한 뒤, 같은 변경을 다른 쪽에 옮긴다(`git diff | git apply`). 그쪽 점검은 아래 '시험 · 점검 절차'를 따른다.
- 아래 '개발판만의 차이'는 옮길 때 덮어쓰지 않는다.
- `js/app.bundle.js`(묶음)는 옮기지 말고 이쪽에서 `node scripts/bundle.mjs`로 다시 묶는다(`git diff origin/main -- . ':!sw.js' ':!js/app.bundle.js'`). `js/` 파일을 고치면 묶음도 함께 올린다(CI 가 `--check`로 본다).
- 옮긴 뒤 `node scripts/fingerprint.mjs --compare <다른 저장소 폴더>`로 두 저장소의 앱 코드(index.html · js · css · vendor · tests)가 같은지 확인한다.
  - 지문 목록 `tests/fingerprint.json`은 `node tests/run.mjs`가 새로 써 둔다(손으로는 `--write`). CI 는 맞는지 본다.

### 작업 단위 완료 시 Push + PR 생성 + 머지
**하나의 작업 단위(기능/수정 요청)가 끝났을 때** 아래 순서를 실행한다.

1. 변경 파일을 `git add` → `git commit`(의미 있는 단위로 커밋)
2. `git push -u origin claude/keen-darwin-9c4ek`
3. PR 생성(REST): `gh api repos/thdenfl-source/Map/pulls -f title=… -f head=claude/keen-darwin-9c4ek -f base=main -F body=@파일`
4. **PR 머지는 Claude가 묻지 않고 한다**(2026-12-06 사용자가 맡겼다).
   - 머지 조건: 로컬 시험 통과 + 그 PR의 '테스트' 검사(Actions) 성공. 실패하면 머지하지 않고 고친다.
   - 짝 PR(sky-compass · Map)은 둘 다 검사가 통과한 뒤 함께 머지한다.
   - 머지: `gh api -X PUT repos/thdenfl-source/Map/pulls/{번호}/merge -f merge_method=merge`
   - 머지한 뒤 main 에 'pages build and deployment' · '테스트'(push) 실행이 생겼는지 확인한다
     (`gh api "repos/thdenfl-source/Map/actions/runs?branch=main&per_page=5"`). 생기지 않으면 사용자에게 알린다.

#### PR 분할 기준(남발 방지)
- **한 작업 요청 = 1 PR**을 원칙으로 한다.
  - 같은 요청에 대한 후속 미세 수정(오타·색상·굵기 조정 등)은 **새 PR을 만들지 말고 같은 브랜치에 커밋을 추가**한다.
- 직전 PR이 아직 머지되지 않았다면, 이어지는 수정은 그 PR에 커밋을 쌓는다.
- 서로 무관한 별개 기능일 때만 새 PR로 나눈다.

#### 후속 커밋 주의(반영 누락 방지)
- 새 커밋을 푸시하기 전에 **직전 PR이 이미 머지·종료됐는지 먼저 확인**한다.
- 머지됐으면 브랜치를 `origin/main`으로 되돌린 뒤(force-with-lease) **새 PR을 만든다.**

### 시험 · 점검 절차(빠르게 — 정확도는 그대로)
문지기는 **두 저장소 PR 의 CI 전체 시험**이다(세 대로 나눠 약 4분). 로컬에서는 같은 일을 두 번 하지 않는다.
1. **고치는 동안**: `CHROMIUM_PATH=/opt/pw-browsers/chromium node tests/run.mjs --changed --jobs=3`
   - origin/main 뒤로 고친 곳과 이어진 묶음만 돌린다(보통 1분 안쪽). 고르는 법은 `tests/lib/changed.mjs`.
   - 러너 · 시험 도구 · 자료 · vendor 가 바뀌었거나 고른 것이 절반을 넘으면 저절로 전체를 돌린다.
2. **PR 전 한 번**: 먼저 고친 저장소에서 전체 `node tests/run.mjs --jobs=3`(약 3분 · 묶기 · 지문은 저절로).
3. **짝 저장소로 옮기기**: 옮기고 캐시 번호를 올린 뒤 `node scripts/verify.mjs --other=<먼저 고친 저장소 폴더>`.
   - 문법 · 묶기 · 지문 · 캐시 버전 · 두 저장소 같음을 몇 초에 본다.
   - '같습니다'면 그쪽 로컬 전체 시험은 다시 돌리지 않는다. 앱 코드와 시험이 글자까지 같고, 그쪽 전체는 CI 가 돌린다.
4. **커밋 바로 전 두 저장소 모두 `node scripts/verify.mjs`**(먼저 고친 쪽은 `--other=<짝 저장소>`도). 전체 시험 뒤에 무엇이든 고쳤으면 지문 목록이 낡아 CI 가 떨어진다.
   **그리고 두 저장소를 바로 푸시하고 PR 을 함께 만든다.** 두 CI 가 동시에 돈다. 기다리는 동안 보고를 준비한다.
5. **머지 조건**: 2 의 로컬 전체 통과 + 두 PR 의 '테스트' 검사 통과. 짝 PR 은 함께 머지한다.
6. **흔들림**: 러너는 실패한 묶음을 새 창에서 한 번 더 돌린다.
   - 두 번째에 통과하면 `↻ 흔들림`으로 알리고 통과로 센다(CI 에는 경고 표시). 보고에 적고, 자주 보이면 그 시험을 손본다.
   - 두 번 다 실패하면 진짜 고장이다 — 머지하지 않고 고친다. 다시 돌리지 않으려면 `NO_RETRY=1`.
7. **시험만 고친 후속 커밋**(tests/ 만 바뀜): `--changed` 로 그 묶음만 돌리고 CI 에 맡긴다.

### 개발판만의 차이(배포판에서 옮겨 올 때 지킬 것)
- **서비스 워커 앱 캐시 이름**은 `navaid-app-vNNN`이다(배포판은 `skycompass-app-`).
  - 같은 주소(thdenfl-source.github.io)에 두 앱이 있어, 이름이 같으면 서로의 오프라인 캐시를 지운다.
  - 이 이름은 `sw.js`(`CACHE` · `APP_PREFIX`), `js/00-app.js`, `js/28-check.js`, `tests/cases/flight.mjs`에서 쓴다.
- **라이브러리 · 아이콘 캐시**는 따로 `navaid-static-<지문>`이다(배포판은 `skycompass-static-`). 앱 판이 바뀌어도 그대로라 다시 받지 않는다.
  - `sw.js`의 `STATIC_VER`(vendor · 아이콘 파일 지문)는 `node scripts/verify.mjs`가 새로 써 둔다. 손으로 고치지 않는다.
- **자료 수집은 배포판이 주인이다.** 이 저장소의 예약 수집(atis · wx · notam)은 매 차례 먼저 배포판 자료가 신선한지 보고(`scripts/partner_mirror.sh`, 워크플로의 `PARTNER_REPO`), 신선하면 바깥 서버를 두드리지 않고 그대로 옮긴다. 배포판 수집이 멈추면 스스로 수집한다. 손 실행 · 푸시 실행은 늘 스스로 수집한다.
- 앱 파일을 바꾸면 `sw.js`의 `CACHE` 번호를 올린다. 번호는 저장소마다 따로 센다(늘 올리기만 한다).
- **자료 중계 순서**: `js/00-app.js`의 `DATA_RELAY_REPOS`는 Map → sky-compass 차례다(배포판은 반대).
- **설치 ID**: `manifest.json`의 `"id"`는 `/Map/`이다(배포판은 `/index.html`). 스크린샷 항목은 두지 않는다.
- **저장 공간**: 주소가 `/Map/`이면 `js/00-storage.js`가 `navaid-dev:` · IndexedDB 이름 `-dev`를 쓴다(코드는 같음).
- 배포판의 `native/`(안드로이드), `docs/store`, `tests/cases/native.mjs`는 두지 않는다.
- 화면 글은 한국어로 쓴다.

### 보안 정책(CSP)
- `index.html`에 Content-Security-Policy가 있다. **HTML 글에 `onclick="…"` · `onchange="…"` 같은 인라인 스크립트를 쓰지 않는다**(막혀서 버튼이 죽는다).
  - 버튼은 `act('함수', 인자…)`(`data-act` 위임) 또는 `data-onclick="함수(인자)"` · `data-onchange="…"`로 잇는다.
  - `data-onclick`으로 부르는 새 전역 함수는 `js/00-app.js`의 허용 목록(`INLINE_FNS`)에 넣는다.
- 새 외부 스크립트를 붙이지 않는다(`vendor/`에 사본을 둔다).

### 테스트
- 전체: `CHROMIUM_PATH=/opt/pw-browsers/chromium node tests/run.mjs --jobs=3` (약 3분) · 고친 곳만: `--changed` · 일부: 뒤에 묶음 이름(`export const name`) 일부를 적는다.
- 절차는 위 '시험 · 점검 절차'.
- 문법: `node tests/check-syntax.mjs`
