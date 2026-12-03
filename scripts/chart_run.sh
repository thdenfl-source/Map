#!/usr/bin/env bash
# eAIP 차트 수집 한 번 — .github/workflows/chart.yml 이 돌린다(aip_run.sh 와 같은 꼴).
#
# ① 'chart-data' 가지의 앞 판(charts.json · PDF)을 가져와 풀어 둔다 — 주소가 같은 PDF 는
#    다시 받지 않고 그 파일을 옮긴다(사이트 부담 · 올리는 양을 줄인다).
# ② 새로 만든 것이 쓸 만할 때만(scripts/chart_scrape.py good_enough) 올린다.
# ③ 'chart-data' 가지는 늘 커밋 하나만 둔다. 다만 앞 커밋을 받아 둔 저장소에서 새 커밋을 만들어
#    올리므로, 안 바뀐 PDF 는 다시 올라가지 않는다(git 이 이미 있는 내용으로 안다). main 은 건드리지 않는다.
# ④ 진행 상황을 'chart-status' 가지(status.json 한 장)에 30초마다 올린다 — 앱이 '서버가 모으는 중 44%' ·
#    '이번 수집 실패(사유)' 를 보여 준다. 상태: starting → listing → fetching → done | failed
#
#   CHART_REMOTE — 올릴 곳(기본: 이 저장소). 시험할 때 바꾼다.
#   CHART_FORCE=1 — 같은 판이어도 다시 본다(수동 실행에서)
#   CHART_SCRAPE — 수집기 대신 돌릴 것(시험용) · CHART_TICK — 진행 올리는 간격(초, 기본 30)
set -u
cd "$(dirname "$0")/.."

remote=${CHART_REMOTE:-"https://x-access-token:${TOKEN}@github.com/${GITHUB_REPOSITORY}.git"}
G=(git --git-dir=chart.git)
BOT=(-c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com")

rm -rf chart.git chart.prev chart.out chart.idx chart.progress.json chart.progress.json.tmp chart.st.json
git init -q --bare chart.git
mkdir -p chart.prev

# status.json 한 장을 'chart-status' 가지에 올린다(커밋 하나 · 덮어쓰기)
push_status() {
  local blob tree c
  blob=$("${G[@]}" hash-object -w "$1") || return 1
  tree=$(printf '100644 blob %s\tstatus.json\n' "$blob" | "${G[@]}" mktree) || return 1
  c=$("${G[@]}" "${BOT[@]}" commit-tree "$tree" -m "차트 수집 상태 · $(date -u +%Y-%m-%dT%H:%MZ)") || return 1
  "${G[@]}" push -q -f "$remote" "$c:refs/heads/chart-status" 2>/dev/null
}
# 끝 상태 — state(done|failed) · 사유. 앱이 쓸 수 있는 차트 판(published)과 개수도 적는다
final_status() {
  python3 - "$1" "${2:-}" <<'PY' > chart.st.json
import datetime as dt, json, os, sys
state, reason = sys.argv[1], sys.argv[2]
d = {"state": state, "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
if reason:
    d["reason"] = reason
for f in ("chart.out/charts.json", "chart.prev/charts.json"):     # 새로 올린 것 → 없으면 앞 판(그대로 쓸 수 있다)
    if state == "failed" and f.startswith("chart.out"):
        continue
    if os.path.isfile(f):
        try:
            c = json.load(open(f, encoding="utf-8"))
            d.update({"published": c.get("published"), "charts": len(c.get("charts", [])), "generated": c.get("generated")})
            break
        except Exception:
            pass
print(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
PY
  push_status chart.st.json || echo "상태 올리기 실패(차트 자료와는 상관없다)"
}

printf '{"state":"starting","updated":"%s"}' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > chart.st.json
push_status chart.st.json || true

prev=()
if "${G[@]}" fetch -q --depth=1 "$remote" "+chart-data:refs/prev" 2>/dev/null; then
  "${G[@]}" archive refs/prev | tar -x -C chart.prev
  [ -s chart.prev/charts.json ] && prev=(--prev chart.prev/charts.json --prev-dir chart.prev)
fi
force=()
[ "${CHART_FORCE:-0}" = "1" ] && force=(--force)

# 진행 상황을 바뀔 때마다(최대 CHART_TICK 초에 한 번) 올린다
(
  last=""
  while sleep "${CHART_TICK:-30}"; do
    [ -s chart.progress.json ] || continue
    h=$(cksum < chart.progress.json)
    [ "$h" = "$last" ] && continue
    last=$h
    cp chart.progress.json chart.tick.json && push_status chart.tick.json
  done
) &
ticker=$!

timeout 2400 python3 "${CHART_SCRAPE:-scripts/chart_scrape.py}" "${prev[@]}" "${force[@]}" --out chart.out --progress chart.progress.json
rc=$?
kill "$ticker" 2>/dev/null; wait "$ticker" 2>/dev/null
rm -f chart.tick.json

if [ "$rc" -eq 3 ]; then
  echo "바뀐 것 없음 — 앞 자료가 같은 AIRAC 판이다. 올리지 않는다."
  final_status done
  exit 0
fi
if [ "$rc" -ne 0 ]; then
  case "$rc" in
    2) why="받은 차트가 너무 적어 올리지 않았습니다(사이트 응답 이상)" ;;
    124) why="시간 안에 끝나지 않았습니다(사이트가 느림)" ;;
    *) why="사이트에 연결하지 못했습니다" ;;
  esac
  echo "쓸 만하지 않음 또는 수집 실패(코드 $rc) — 앞 자료를 그대로 둔다."
  final_status failed "$why"
  exit 1
fi

msg=$(python3 - <<'PY'
import json
d = json.load(open("chart.out/charts.json"))
s = d["status"]
print("차트 %s · %s개(새로 %s · 그대로 %s · 실패 %s)" % (d["published"], s["charts"], s["fetched"], s["kept"], s["failed"]))
PY
)
export GIT_INDEX_FILE="$PWD/chart.idx"
"${G[@]}" --work-tree=chart.out add -A
tree=$("${G[@]}" write-tree)
commit=$("${G[@]}" "${BOT[@]}" commit-tree "$tree" -m "$msg · $(date -u +%Y-%m-%dT%H:%MZ)")
unset GIT_INDEX_FILE
if "${G[@]}" push -q -f "$remote" "$commit:refs/heads/chart-data"; then
  echo "올림 — $msg"
  final_status done
else
  echo "올리기 실패 — 다음 차례에 다시"
  final_status failed "차트를 올리지 못했습니다(다음 수집 때 다시)"
  exit 1
fi
