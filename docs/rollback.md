# 배포 · 되돌리기 절차

앱은 **한 주소** `https://map.skycompass.workers.dev/` 로 낸다(Cloudflare Workers · 이 저장소 main 이 바뀌면 저절로 배포).
GitHub Pages(`thdenfl-source.github.io/Map/`)는 저장소가 공개일 때만 켜지는 예비 주소다 — 그 주소로 연 기기에는
'공식 주소로 옮기기' 안내가 14일에 한 번 뜬다(`js/35-manage.js` `addrNotice` · 설정 → 기기 · 주소 옮기기).
두 주소는 저장 공간이 따로다 — 옮길 때는 백업 파일(📤 내보내기 → 📥 가져오기)이나 QR 동기화로 자료를 옮긴다.

## 1. 새 판이 기기에 닿는 길

1. main 에 머지 → Cloudflare 'Workers Builds: map' 이 배포(1~2분) · GitHub Pages 도(공개일 때).
2. 앱은 30분마다 · 화면을 다시 볼 때 `sw.js` 를 확인한다. `CACHE` 번호가 바뀌었으면 새 판을 받아 둔다.
3. **비행 중이면 바꾸지 않는다** — GPS 지상속도 30kt 넘음 또는 비행 시간 기록 중(`_o2Flying`).
   - 새 서비스 워커는 열린 화면에 '비행 중?'을 묻고(`sw.js` `_anyFlying`), 하나라도 비행 중이면 기다린다.
   - 착륙하면(1분마다 확인) 바꾸고 '새 판 — 다시 열기' 줄을 띄운다.
4. 다시 연 뒤 한 번 '🆕 새 판 vNNN' 줄이 18초 뜬다(`APP_CHANGES` 맨 위). 설정 → 바뀐 점 에서 다시 본다.

`CACHE` 번호와 `APP_CHANGES` 맨 위 판은 같아야 한다 — `node tests/check-swver.mjs`(CI)가 본다.

## 2. 새 판이 잘못됐을 때 — 빨리 되돌리기

### A. Cloudflare 에서 앞 배포로(가장 빠름 · 1분)

1. Cloudflare 대시보드 → Workers & Pages → `map` → **Deployments**.
2. 잘 되던 배포의 `⋯` → **Rollback to this deployment**.
3. 주의: 앞 배포의 `sw.js` 는 `CACHE` 번호가 **더 낮다**. 이미 새 판을 받은 기기는 번호가 낮아지면
   이름만 다른 캐시로 보고 다시 받긴 하지만, 곧바로 아래 B 로 '번호를 올린 되돌림 판'을 내는 것이 안전하다.
   (A 는 B 가 나갈 때까지 잠깐 막아 두는 것)

### B. git 으로 되돌린 판 내기(정식 · 10~15분)

1. 잘못된 PR 의 머지 커밋을 되돌린다:

   ```bash
   git fetch origin main && git checkout -B claude/revert-vNNN origin/main
   ```

   ```bash
   git revert -m 1 <머지 커밋>
   ```

2. **`sw.js` 의 `CACHE` 번호는 낮추지 않고 하나 더 올린다**(늘 올리기만 — 기기가 새 판으로 알아보게).
3. `js/35-manage.js` `APP_CHANGES` 맨 위에 그 번호로 '되돌림 — vNNN 의 ○○ 을 뺐습니다' 를 더한다.
4. `node tests/run.mjs --jobs=3` → `node scripts/verify.mjs` → PR → '테스트' 통과 → 머지.
5. 확인:

   ```bash
   curl -s https://map.skycompass.workers.dev/sw.js | grep -o "navaid-app-v[0-9]*"
   ```

### C. 자료(skydata)가 잘못됐을 때

- 자료 가지(`…-data`)는 늘 커밋 하나라 '앞 커밋으로' 되돌릴 수 없다. 수집기를 고쳐 다시 돌린다.
  - skydata → Actions → 그 작업(atis · wx · notam · aip · chart) → **Run workflow**.
  - 차트가 크게 줄었다고 멈췄는데(chart-status 상태 `failed` · 까닭 '차트 수가 앞 판보다 크게 줄었습니다…') 실제로 줄어든 것이 맞으면 'Run workflow' 에서 **차트가 크게 줄어도 올리기** 를 켠다.
- 앱 쪽에서 나쁜 자료가 기기에 남았으면: 설정 → 자료 유효기간(DATAV)에서 그 자료를 새로 받는다.

## 3. PR 미리보기 주소(확인 결과)

- PR 가지에서는 'Workers Builds: map' 검사가 늘 실패로 보인다. main 머지 뒤에는 성공한다.
  - 까닭(추정): 이 Worker 에 **Durable Object(중계 `RelayTopic`)** 가 있어, Cloudflare 가 가지별 미리보기 판을 만들지 않는다
    (Cloudflare 문서: Durable Object 를 쓰는 Worker 는 preview URL 을 만들 수 없다). 검사 기록에 자세한 까닭이 없어
    Cloudflare 대시보드 → `map` → Deployments · Builds 에서 확인한다.
- 미리보기를 쓰려면(사용자가 Cloudflare 에서 해야 한다):
  1. 중계를 따로 된 Worker(예: `map-relay`)로 나누고, 앱 Worker `map` 은 화면 파일만 낸다 — 그러면 `map` 에 미리보기가 생긴다.
     앱의 `SYNC_RELAY` 주소도 바꿔야 해 두 기기 흐름을 다시 시험한다(큰 작업).
  2. 또는 Cloudflare → `map` → Settings → Builds → **Non-production branch builds** 를 꺼서 PR 가지의 실패 표시만 없앤다.
- 지금은 PR 의 '테스트'(CI 전체 시험)가 문지기이고, 'Workers Builds' 실패는 PR 가지에서는 무시한다.

## 4. 감시 — 어디를 보나

| 무엇 | 어디서 |
|---|---|
| 서버 자료 · 수집 작업 · 저장소 크기 | 앱 관리자 모드 → 📡 수집 상태(서버) |
| 사용자 기기에서 난 오류(보고를 켠 기기만 · 14일) | 앱 관리자 모드 → 🐞 오류 모음 → 📋 요약 복사 |
| 이 기기의 자료 나이 | 설정 → 자료 유효기간(DATAV) |
| 비행 전 이 기기 점검 | 설정 → 비행 전 앱 점검 · BRIEF 화면 맨 위 |
| Cloudflare 사용량 | Cloudflare → Workers & Pages → Overview(요청 · Durable Object) · Notifications 에서 사용량 알림 |

**오류 모음 검토**: 2주에 한 번(AIRAC 주기 중간쯤) 🐞 오류 모음을 연다.
같은 오류가 여러 기기 · 여러 판에서 오면 고칠 것 목록에 올린다. 📋 요약 복사로 붙여 넣어 맡기면 된다.
