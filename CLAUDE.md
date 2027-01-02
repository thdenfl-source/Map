# Map — Claude 작업 지침

이 저장소는 **SkyCompass 앱 저장소**다. 배포판 `thdenfl-source/sky-compass` 저장소는 2026-12 에 없앴다 — 앱은 이 저장소에서만 고친다(짝 PR · 다른 저장소로 옮기기 없음).
자료 수집기(ATIS · NOTAM · 기상 · eAIP · 차트)는 공개 저장소 **`thdenfl-source/skydata`**에 있다(그 저장소의 `CLAUDE.md`를 따른다).

## 항상 따를 규칙

### 저장소 하나로 작업하기
- 앱 · 시험은 이 저장소에서 고치고 PR 하나로 올린다. 수집기를 고칠 때만 skydata 에 PR 을 낸다(가지 · 파일 이름 · JSON 형식을 바꾸면 두 저장소를 함께).
- `js/` 파일을 고치면 묶음(`js/app.bundle.js`)도 함께 올린다(`node scripts/bundle.mjs` — `node tests/run.mjs`가 저절로 묶는다. CI 가 `--check`로 본다).
- 지문 목록 `tests/fingerprint.json`은 `node tests/run.mjs`가 새로 써 둔다(손으로는 `node scripts/fingerprint.mjs --write`). CI 는 지금 파일과 맞는지 본다.
- **이 저장소는 비공개로 두어도 된다** — 자료는 공개 저장소 skydata 에서 읽는다(`raw.githubusercontent.com`은 공개 저장소만 열린다).
  - 이 저장소에는 예약 · 수집 워크플로를 두지 않는다. 비공개면 Actions 사용 시간이 한 달 무료 한도(2,000분)로 계산된다 — PR 시험(한 번에 약 15분)만 쓴다. 수집 반복을 여기 두면 며칠 만에 한도를 다 써 작업이 멈춘다(2026-12 에 그랬다). 'CSP · 시험' 묶음이 본다.
  - 화면(앱)은 Cloudflare(workers.dev)로 낸다. GitHub Pages(`thdenfl-source.github.io/Map/`)는 저장소가 공개일 때만 쓸 수 있다(무료 요금제).

### 작업 단위 완료 시 Push + PR 생성 + 머지
**하나의 작업 단위(기능/수정 요청)가 끝났을 때** 아래 순서를 실행한다.

1. 변경 파일을 `git add` → `git commit`(의미 있는 단위로 커밋)
2. `git push -u origin claude/keen-darwin-9c4ek`
3. PR 생성(REST): `gh api repos/thdenfl-source/Map/pulls -f title=… -f head=claude/keen-darwin-9c4ek -f base=main -F body=@파일`
4. **PR 머지는 Claude가 묻지 않고 한다**(2026-12-06 사용자가 맡겼다).
   - 머지 조건: 로컬 시험 통과 + 그 PR의 '테스트' 검사(Actions) 성공. 실패하면 머지하지 않고 고친다.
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
문지기는 **PR 의 CI 전체 시험**이다(세 대로 나눠 약 4분).
1. **고치는 동안**: `CHROMIUM_PATH=/opt/pw-browsers/chromium node tests/run.mjs --changed --jobs=3`
   - origin/main 뒤로 고친 곳과 이어진 묶음만 돌린다(보통 1분 안쪽). 고르는 법은 `tests/lib/changed.mjs`.
   - 러너 · 시험 도구 · 자료 · vendor 가 바뀌었거나 고른 것이 절반을 넘으면 저절로 전체를 돌린다.
2. **PR 전 한 번**: 전체 `node tests/run.mjs --jobs=3`(약 3분 · 묶기 · 지문은 저절로).
3. **커밋 바로 전 `node scripts/verify.mjs`** — 문법 · 묶기 · 지문 · 캐시 버전을 몇 초에 본다. 전체 시험 뒤에 무엇이든 고쳤으면 지문 목록이 낡아 CI 가 떨어진다.
   **그리고 바로 푸시하고 PR 을 만든다.** CI 가 도는 동안 보고를 준비한다.
4. **머지 조건**: 2 의 로컬 전체 통과 + PR 의 '테스트' 검사 통과.
5. **흔들림**: 러너는 실패한 묶음을 새 창에서 한 번 더 돌린다.
   - 두 번째에 통과하면 `↻ 흔들림`으로 알리고 통과로 센다(CI 에는 경고 표시). 보고에 적고, 자주 보이면 그 시험을 손본다.
   - 두 번 다 실패하면 진짜 고장이다 — 머지하지 않고 고친다. 다시 돌리지 않으려면 `NO_RETRY=1`.
6. **시험만 고친 후속 커밋**(tests/ 만 바뀜): `--changed` 로 그 묶음만 돌리고 CI 에 맡긴다.

### 이 저장소의 정해진 값
- **서비스 워커 앱 캐시 이름**은 `navaid-app-vNNN`이다(옛 배포판은 `skycompass-app-`이었다 — 같은 주소에 있던 때 서로 지우지 않게 나눈 이름이라 그대로 둔다).
  - 이 이름은 `sw.js`(`CACHE` · `APP_PREFIX`), `js/00-app.js`, `js/28-check.js`, `tests/cases/flight.mjs`에서 쓴다.
- **라이브러리 · 아이콘 캐시**는 따로 `navaid-static-<지문>`이다. 앱 판이 바뀌어도 그대로라 다시 받지 않는다.
  - `sw.js`의 `STATIC_VER`(vendor · 아이콘 파일 지문)는 `node scripts/verify.mjs`가 새로 써 둔다. 손으로 고치지 않는다.
- **남이 지운 캐시 다시 채우기**: 같은 주소의 시뮬레이터(shinesong) 워커는 새 판으로 올릴 때 제 것이 아닌 캐시를 모두 지운다(앱 · 라이브러리 · 지도 타일). `sw.js`의 `_heal`이 화면을 열 때와 앱이 알릴 때(`js/20-ops2.js`) 한 벌이 온전한지 보고 다시 받는다 — 없애지 않는다.
- 앱 파일을 바꾸면 `sw.js`의 `CACHE` 번호를 올린다(늘 올리기만 한다).
  - 그때 `js/35-manage.js`의 `APP_CHANGES` 맨 위에 **같은 번호**로 바뀐 점(사용자가 알아볼 말로 한두 줄)을 더한다 — `tests/check-swver.mjs`가 본다.
    새 판은 비행 중에 자리를 잡지 않는다(`sw.js` `_anyFlying` · `js/20-ops2.js`). 되돌리기는 `docs/rollback.md`.
- 비밀값 · 열쇠를 바꾸는 법은 `docs/secrets.md`(값은 어디에도 적지 않는다). 라이브러리 판 점검은 `node scripts/vendor-check.mjs`.
- **자료 수집**은 공개 저장소 `thdenfl-source/skydata`의 워크플로(atis · notam · wx · aip · chart)가 맡는다.
  - ATIS · 기상은 10분, NOTAM 은 2시간 간격(한 작업 안에서 약 5시간 35분 이어 돈다). eAIP 는 하루 두 번, 차트는 하루 한 번.
  - 앱은 `js/00-app.js`의 `relayFetch(가지, 파일)`로 skydata 의 `…-data` 가지를 읽는다. 자료 주소를 코드에 직접 적지 않는다.
  - `DATA_RELAY_REPOS`(같은 파일 맨 위)는 skydata 하나다. 자료를 다른 저장소에도 두게 되면 뒤에 더한다(앞에 없으면 차례로 본다).
  - ATIS 를 모을 공항은 skydata 의 `data/airports_kr.json`이다 — `js/04-map.js`의 `AIRPORTS_KR`를 바꾸면 그것도 고친다.
  - 앱 시험에 쓰는 자료 견본(`tests/fixtures/notam` · `wx` · `charts`)은 이 저장소에도 둔다. `scripts/maritime_build.py`(해상 경계 자료 만들기)는 이 저장소에 남는다.
- **Cloudflare 배포 · 앱 전용 중계**: `wrangler.jsonc`(Worker 이름 `map` — 바꾸지 않는다) · `worker/index.js` · `.assetsignore`.
  - 화면 파일은 저장소 그대로 낸다(`.assetsignore`의 시험 · 도구 · worker 는 빼고). 파일이 없는 주소만 Worker 로 온다.
  - 위치 공유(29-team) · 기기 동기화(24-sync) · 오류 모으기(28-check)는 `https://map.skycompass.workers.dev/relay/`(`SYNC_RELAY`)를 쓴다 — GitHub Pages 판도 같은 주소.
    ntfy 와 같은 꼴(POST `/relay/주제` · `/주제/json?poll=1&since=` · `/주제/ws` 실시간 · `/주제/file/id`). 주제마다 Durable Object(SQLite) 하나 · 글 12시간 · 파일 3시간.
  - 2026-12 까지는 공개 중계 ntfy.sh 였다 — ntfy.sh 가 다른 웹사이트에서 올리는 글(Origin 이 붙은 요청)을 모두 막아(403 blocked) 옮겼다. 다시 ntfy.sh 로 돌리지 않는다.
  - VWorld 정밀 주소 검색(10-geo)도 `/relay/v1/vworld/<search|address>`를 거친다 — 브라우저에서 바로 부르면 VWorld 가 CORS 를 주지 않고 JSONP 도 파일로 내려 Safari 가 막는다(2027-01).
    중계는 `VW_KEYS`(키 → 등록 주소)에 있는 이 앱의 키만 전한다. 앱의 키(`VW_DEFAULT_KEY` · `VW_HOST_KEYS`)를 바꾸면 거기도 고친다('주소 검색' 묶음이 본다). VWorld 는 나라 밖 IP 를 끊어 이 컨테이너에서는 실제로 불러 볼 수 없다.
  - 중계를 고쳤으면 `npx wrangler dev`로 띄워 두 기기 흐름(만들기 · 들어가기 · 위치 · 메시지 · 사진)을 실제로 돌려 본다. 'CSP · 시험' 묶음이 설정 · 주소를 본다.
- **설치 ID**: `manifest.json`의 `"id"`는 `/Map/`이다. 스크린샷 항목은 두지 않는다.
- **저장 공간**: 주소가 `/Map/`이면 `js/00-storage.js`가 `navaid-dev:` · IndexedDB 이름 `-dev`를 쓰고, 그 밖의 주소(Cloudflare 등)는 `navaid:` 그대로다(코드는 같음). 쓰던 자료를 잃지 않도록 이 이름을 바꾸지 않는다.
- 안드로이드 앱(`native/`)은 두지 않는다 — 사용자가 따로 말하지 않으면 만들지 않는다.
- 화면 글은 한국어로 쓴다.

### 보안 정책(CSP)
- `index.html`에 Content-Security-Policy가 있다. **HTML 글에 `onclick="…"` · `onchange="…"` 같은 인라인 스크립트를 쓰지 않는다**(막혀서 버튼이 죽는다).
  - 버튼은 `act('함수', 인자…)`(`data-act` 위임) 또는 `data-onclick="함수(인자)"` · `data-onchange="…"`로 잇는다.
  - `data-onclick` · `data-onchange`로 부르는 함수도 `appRegister`로 등록한다(따로 둔 허용 목록은 없다 — `docs/js-structure.md` 7).
- 새 외부 스크립트를 붙이지 않는다(`vendor/`에 사본을 둔다).

### 테스트
- 전체: `CHROMIUM_PATH=/opt/pw-browsers/chromium node tests/run.mjs --jobs=3` (약 3분) · 고친 곳만: `--changed` · 일부: 뒤에 묶음 이름(`export const name`) 일부를 적는다.
- 절차는 위 '시험 · 점검 절차'.
- 문법: `node tests/check-syntax.mjs`
