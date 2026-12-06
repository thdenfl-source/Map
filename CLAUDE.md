# Map(개발판) — Claude 작업 지침

이 저장소는 **SkyCompass 개발판**이다. 배포판은 `thdenfl-source/sky-compass`이며, 두 저장소의 앱 코드는 같게 유지한다.

## 항상 따를 규칙

### 배포판과 함께 PR 만들기
- 앱을 고치는 작업은 **배포판(sky-compass)과 개발판(Map) 두 저장소에 같은 변경을 넣고 PR을 하나씩 함께 만든다.**
- 한쪽에서 먼저 고치고 테스트한 뒤, 같은 변경을 다른 쪽에 옮겨(`git diff | git apply`) 그쪽 테스트도 돌린다.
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

### 개발판만의 차이(배포판에서 옮겨 올 때 지킬 것)
- **서비스 워커 앱 캐시 이름**은 `navaid-app-vNNN`이다(배포판은 `skycompass-app-`).
  - 같은 주소(thdenfl-source.github.io)에 두 앱이 있어, 이름이 같으면 서로의 오프라인 캐시를 지운다.
  - 이 이름은 `sw.js`(`CACHE` · `APP_PREFIX`), `js/00-app.js`, `js/28-check.js`, `tests/cases/flight.mjs`에서 쓴다.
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
- 전체: `CHROMIUM_PATH=/opt/pw-browsers/chromium node tests/run.mjs` (약 25분) · 일부: 뒤에 묶음 이름(`export const name`) 일부를 적는다.
- 문법: `node tests/check-syntax.mjs`
