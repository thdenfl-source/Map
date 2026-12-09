# 회귀 테스트

수동으로 화면을 보며 찾아내던 버그(조용히 죽은 버튼, 좌표 파싱 오류, 홀딩 진입
오판 등)를 자동으로 잡기 위한 스위트입니다. 실제 브라우저에서 `index.html` 을
띄우고 앱의 내부 함수를 그대로 호출해 검증합니다.

## 준비

```bash
npm i -D playwright leaflet@1.9.4
npx playwright install chromium
```

이미 설치된 크로미움을 쓰려면:

```bash
CHROMIUM_PATH=/path/to/chrome node tests/run.mjs
```

## 실행

```bash
node tests/run.mjs                # 전체
node tests/run.mjs 홀딩 NAV       # 이름으로 일부만
VERBOSE=1 node tests/run.mjs      # 통과 항목까지 출력
```

실패가 있으면 종료코드 1 을 돌려줍니다(CI 연결용).

## 스위트

| 파일 | 내용 |
|---|---|
| `cases/smoke.mjs` | 로드 오류, 핵심 전역, **죽은 버튼 검출**(인라인 onclick·data-act), CDU 11개 화면 렌더, Back 동작 |
| `cases/coords.mjs` | 차트 PDF 좌표 토큰 파싱 12종, 오인식 좌표 정제 |
| `cases/chartcal.mjs` | 위치보정 변환 모델(반전 포함), 3점 정확도, 품질 게이트·이상점 지목 |
| `cases/hold.mjs` | 진입 구역 좌우 대칭(5,760건), 진입 3종 비행, 트랙 추종 이탈, NAV 유지 |
| `cases/vfr.mjs` | VFR 보고지점 · 회랑 · UA 자료 꼴(비행장 14곳 AD 2 · 25NM 안), 레이어 · 비행장마다 켜고 끄기(INFO 창), 검색, 관제권 진입 전 안내, eAIP 자동 갱신(aip.json) 적용 · 실패 시 앞 자료 지키기 |
| `cases/mission.mjs` | 임무 도구 — PNR · ETP 셈(바람 · 연료 · 날고 있을 때), 지도 표 · PLAN 요약 · 브리핑, 수색 패턴(SS · VS · PS · CS) 모양과 PLAN 넣기, 기체 종류(헬기 · 고정익)에 맞는 VFR 보고지점 고도 |
| `cases/sea.mjs` | 해상 기상 — marine.json(파고 격자 · 해상 특보) 받기 · 다시 받지 않기, 칸 고르기, 지도 숫자(줌) · 색, 특보 창 차례 · 바깥 글 막기, 브리핑, 오래된 자료 · 받지 못함 |
| `cases/vfrbrief.mjs` | P73 회랑 안내(진입점 · 회랑 고도 · 호출 주파수 · 칩 · 메모) · 회랑을 PLAN 으로(거꾸로 · 겹침 빼기), 근처만 40 NM(기억 · 지도 옮기면 다시), 브리핑 출발 · 도착 VFR · 지나는 회랑 · 경로 NOTAM(5 NM · 공항 · 예정 · 미리 받기), INFO 찾기 칸 |
| `cases/opsdata.mjs` | 운영 — 자료 받기 · 저장 오류 모으기(어디 · 연결 끊김 · 횟수 · 30가지 · 진단 화면 · 오류 보고), 수집 상태(새 AIRAC 미반영 · 부분 실패 · 멈춘 수집기 · 이 기기가 못 받음), 두 저장소 지문(scripts/fingerprint.mjs) |
| `cases/bundle.mjs` | 한 파일로 묶기 — js/app.bundle.js 가 지금 파일과 같은지, 따로 읽을 때와 같은 뜻(앞 파일에서 뒤 파일 것은 없음 · 함수 끌어올림 · async 전역 · 한 파일 오류는 그 파일만 · 바꿔 끼운 함수), 오류 위치 '파일:줄' 되찾기, 묶지 않은 꼴(APP_SPLIT=1) |
| `cases/aipobst.mjs` | AIP 장애물(ENR 5.4 · AD 2.10) — 자료 꼴, OSM 같은 것 빼기, 꼭대기 해발로 전방 여유 · MSA, 지도 기호(줌 · 등화 · 이름표) · 팝업, 브리핑, 자동 갱신(replace) |

수집기 단위 검사(사이트를 부르지 않는다): `python3 -m unittest scripts/test_notam_scrape.py scripts/test_aip_scrape.py`

## 새 케이스 추가

`cases/` 에 `export const name` 과 `export async function run(page, t)` 를 가진
모듈을 만들면 됩니다 — `run.mjs` 가 `cases/*.mjs` 를 모두 읽어 저절로 돌립니다(따로 적는 목록 없음). `t.ok(cond, msg)` 와
`t.eq(a, b, msg)` 만 쓰면 되고, `page.errors` 로 페이지 오류를 확인할 수 있습니다.
