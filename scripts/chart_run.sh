#!/usr/bin/env bash
# eAIP 차트 수집 한 번 — .github/workflows/chart.yml 이 돌린다(aip_run.sh 와 같은 꼴).
#
# ① 'chart-data' 가지의 앞 판(charts.json · PDF)을 가져와 풀어 둔다 — 주소가 같은 PDF 는
#    다시 받지 않고 그 파일을 옮긴다(사이트 부담 · 올리는 양을 줄인다).
# ② 새로 만든 것이 쓸 만할 때만(scripts/chart_scrape.py good_enough) 올린다.
# ③ 'chart-data' 가지는 늘 커밋 하나만 둔다. 다만 앞 커밋을 받아 둔 저장소에서 새 커밋을 만들어
#    올리므로, 안 바뀐 PDF 는 다시 올라가지 않는다(git 이 이미 있는 내용으로 안다). main 은 건드리지 않는다.
#
#   CHART_REMOTE — 올릴 곳(기본: 이 저장소). 시험할 때 바꾼다.
#   CHART_FORCE=1 — 같은 판이어도 다시 본다(수동 실행에서)
#   CHART_SCRAPE — 수집기 대신 돌릴 것(시험용)
set -u
cd "$(dirname "$0")/.."

remote=${CHART_REMOTE:-"https://x-access-token:${TOKEN}@github.com/${GITHUB_REPOSITORY}.git"}
G=(git --git-dir=chart.git)

rm -rf chart.git chart.prev chart.out chart.idx
git init -q --bare chart.git
mkdir -p chart.prev
prev=()
if "${G[@]}" fetch -q --depth=1 "$remote" "+chart-data:refs/prev" 2>/dev/null; then
  "${G[@]}" archive refs/prev | tar -x -C chart.prev
  [ -s chart.prev/charts.json ] && prev=(--prev chart.prev/charts.json --prev-dir chart.prev)
fi
force=()
[ "${CHART_FORCE:-0}" = "1" ] && force=(--force)

timeout 2400 python3 "${CHART_SCRAPE:-scripts/chart_scrape.py}" "${prev[@]}" "${force[@]}" --out chart.out
rc=$?
if [ "$rc" -eq 3 ]; then
  echo "바뀐 것 없음 — 앞 자료가 같은 AIRAC 판이다. 올리지 않는다."
  exit 0
fi
if [ "$rc" -ne 0 ]; then
  echo "쓸 만하지 않음 또는 수집 실패(코드 $rc) — 앞 자료를 그대로 둔다."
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
commit=$("${G[@]}" -c user.name="github-actions[bot]" \
                   -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
                   commit-tree "$tree" -m "$msg · $(date -u +%Y-%m-%dT%H:%MZ)")
unset GIT_INDEX_FILE
if "${G[@]}" push -q -f "$remote" "$commit:refs/heads/chart-data"; then
  echo "올림 — $msg"
else
  echo "올리기 실패 — 다음 차례에 다시"
  exit 1
fi
