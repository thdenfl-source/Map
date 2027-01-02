# 비밀값 · 열쇠 바꾸기(교체 절차)

이 문서에는 **값을 적지 않는다** — 어디에 있고 어떻게 바꾸는지만 적는다.
열쇠가 새어 나갔다고 의심되면(기기 분실 · 화면 공유 · 잘못 붙여 넣기) 아래 순서대로 바로 바꾼다.

| 무엇 | 어디에 | 누가 쓰나 | 새어 나가면 |
|---|---|---|---|
| 1. 기상청 API 허브 인증키 `KMA_AUTHKEY` | skydata 저장소 Settings → Secrets → Actions | skydata `wx` 작업(낙뢰) | 남이 내 몫(호출 한도)을 쓴다 |
| 2. 🛡 관리자 열쇠(`ADM_KEYS`) · 관리자 비밀번호 | `js/34-admin.js` — 공개 열쇠 + 비밀번호로 잠근 개인 열쇠만 | 관리자 모드(모든 위치 공유 방) | 비밀번호를 아는 사람이 모든 방에 들어온다(이름 앞 🛡 는 붙는다) |
| 3. 💡 건의사항 관리자 열쇠(`FB_KEYS`) | `js/33-feedback.js` — Flight Simulator 와 같은 열쇠 | 건의사항 읽기 | 남이 건의사항을 읽는다 |
| 4. VWorld 인증키 | 앱 설정(기기마다 · `vworldKey`) · 기본 키는 `js/10-geo.js` | 주소 · 지명 검색, 위성 · 지도 | 남이 내 몫을 쓴다(도메인에 묶여 있어 다른 주소에서는 안 된다) |
| 5. GitHub · Cloudflare 계정 | 각 사이트 | 배포 · 수집 | 저장소 · 배포를 남이 바꾼다 |

## 1. `KMA_AUTHKEY`(기상청 API 허브)

1. [기상청 API 허브](https://apihub.kma.go.kr) → 마이페이지 → 인증키 **재발급**(옛 키는 바로 멈춘다).
2. GitHub `thdenfl-source/skydata` → Settings → Secrets and variables → Actions → `KMA_AUTHKEY` → **Update**.
3. 다음 `wx` 작업(10분 안)에서 `wx-data` 가지의 `lightning.json` 이 새로 생기는지 본다.
   - 앱: 관리자 화면 → 📡 수집 상태(서버) → METAR · TAF · SIGMET 줄이 '몇 분 전'이면 된다.
4. 키를 코드 · 로그 · PR · 채팅에 적지 않는다(워크플로는 `${{ secrets.KMA_AUTHKEY }}` 로만 읽는다).

## 2. 🛡 관리자 열쇠 · 비밀번호

관리자 비밀번호는 어디에도 두지 않는다. 코드에는 **공개 열쇠**와 **비밀번호로 잠근 개인 열쇠**만 있다.
그래서 비밀번호를 바꾸려면 열쇠쌍을 통째로 새로 만든다.

1. 믿을 수 있는 컴퓨터에서(공용 PC 아님):

   ```bash
   node scripts/admin-key.mjs
   ```

   - 새 비밀번호를 두 번 묻는다(화면에 보이지 않는다 · 영문 자판으로 · 12자 이상).
   - 찍힌 `const ADM_KEYS = { … }` 덩이를 `js/34-admin.js` 의 `ADM_KEYS` 자리에 붙인다.
2. `sw.js` 의 `CACHE` 번호를 올리고, `js/35-manage.js` 의 `APP_CHANGES` 맨 위에 '관리자 열쇠 바꿈' 한 줄을 더한다.
3. 시험 · PR · 머지(평소와 같다).
4. 바꾼 뒤:
   - 옛 열쇠로 봉해 맡긴 상자는 새 열쇠로 열리지 않는다. 그룹을 쓰는 기기가 새 판을 받은 뒤 하루 안에 새로 맡긴다
     (`ADM_ESC_MS` 24시간). 그동안 '모든 방' 목록이 비어 보일 수 있다.
   - 관리자 모드를 켜 둔 기기는 '관리자 모드 끄기' 뒤 새 비밀번호로 다시 켠다(`admKey` 는 그 기기에만 있다).
5. 비밀번호를 코드 · 시험 · 커밋 · PR · 문서에 적지 않는다(틀린 비밀번호를 넣어 보는 시험에도 진짜 비밀번호를 쓰지 않는다).

## 3. 💡 건의사항 관리자 열쇠(`FB_KEYS`)

- Flight Simulator 와 **같은 열쇠 · 같은 비밀번호**다. 바꾸려면 두 앱을 함께 바꾼다.
- `FB_KEYS` 에는 관리자 상태에 붙이는 **서명 열쇠(`sig`, ECDSA P-256)** 도 들어 있어 2 의 도구로는 만들 수 없다.
  Flight Simulator 저장소의 `tools/fb-admin-key.mjs` 로 만들어 두 앱(`js/33-feedback.js` `FB_KEYS`)에 같이 넣는다.
- 바꾸기 전에 온 건의사항은 옛 열쇠로 봉해져 있다 — 바꾸기 전에 관리자 화면에서 한 번 모두 읽어 둔다.

## 4. VWorld 인증키

- VWorld 인증키는 **등록한 도메인에서만** 동작한다.
  - 기본 키는 `thdenfl-source.github.io` 에 묶여 있다(`js/10-geo.js` `VW_SERVICE_DOMAIN`).
  - 공식 주소 `map.skycompass.workers.dev` 에서 정밀 주소 검색 · VWorld 지도를 쓰려면
    [VWorld](https://www.vworld.kr) → 인증키 관리 → 서비스 URL 에 `map.skycompass.workers.dev` 를 더한다.
- 바꾸기: VWorld 에서 새 키 발급 → 앱 설정 → VWorld 키(기기마다) 또는 `js/10-geo.js` 기본 키를 바꿔 PR.

## 5. GitHub · Cloudflare 계정

- 두 계정 모두 **2단계 인증(2FA)** 을 켠다. 복구 코드는 종이 · 비밀번호 관리자에 둔다.
  - GitHub: Settings → Password and authentication → Two-factor authentication.
  - Cloudflare: My Profile → Authentication → Two-Factor Authentication.
- 새어 나갔다고 의심되면: 비밀번호 변경 → 모든 세션 로그아웃 → GitHub Settings → Applications · Personal access tokens 에서 모르는 것 지우기 →
  저장소 Settings → Deploy keys · Webhooks 확인 → Cloudflare Workers 의 배포 기록(Deployments)에서 모르는 배포 확인.

## 6. main 가지 보호(두 저장소 · 사용자가 GitHub 에서 한 번)

Claude 세션의 GitHub 권한으로는 보호 규칙을 만들 수 없다(막혀 있다). 저장소마다 한 번 만든다.

1. 저장소 → Settings → Rules → Rulesets → **New branch ruleset**.
2. 이름 `main 보호` · Enforcement **Active** · Target branches → **Include default branch**.
3. 켜는 규칙:
   - **Restrict deletions**(main 을 지우지 못하게)
   - **Block force pushes**(기록을 덮어쓰지 못하게)
   - **Require status checks to pass** → `test` 를 더한다(Map · skydata 모두 검사 이름이 `test`).
     'Require branches to be up to date' 는 끈다.
4. 켜지 않는 규칙: 'Require a pull request before merging' 의 **승인(Required approvals)** — 혼자 쓰는 저장소라 머지가 막힌다.
5. Bypass list 는 비워 둔다. skydata 의 수집 작업은 main 이 아니라 자료 가지(`…-data`)에만 올리므로 걸리지 않는다.
   (자료 가지는 늘 커밋 하나로 강제로 덮어쓰므로 **자료 가지에는 규칙을 걸지 않는다**.)

비공개 저장소는 무료 요금제에서 Rulesets 가 강제되지 않는다(만들어는 둔다 — 공개로 바꾸면 곧바로 걸린다).
