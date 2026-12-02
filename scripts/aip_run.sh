#!/usr/bin/env bash
# eAIP 수집 한 번 — .github/workflows/aip.yml 이 돌린다(NOTAM 의 scripts/notam_loop.sh 와 같은 꼴).
#
# ① 'aip-data' 가지에 올라 있는 앞 aip.json 을 가져와 수집기에 넘긴다 — 같은 AIRAC 판이고
#    7일 안에 만든 것이면 수집기는 판 목록 한 번만 보고 끝낸다(사이트 부담을 줄인다).
# ② 새로 받은 것이 쓸 만할 때만(비행장 절반 이상 · UA 10곳 이상) 올린다 —
#    그렇지 않으면 멀쩡한 앞 자료를 그대로 둔다.
# ③ 'aip-data' 가지는 늘 커밋 하나만 둔다(매번 새로 만들어 덮어쓴다). main 은 건드리지 않는다.
#
#   AIP_REMOTE — 올릴 곳(기본: 이 저장소). 시험할 때 바꾼다.
#   AIP_FORCE=1 — 같은 판이어도 다시 받는다(수동 실행에서)
set -u
cd "$(dirname "$0")/.."

remote=${AIP_REMOTE:-"https://x-access-token:${TOKEN}@github.com/${GITHUB_REPOSITORY}.git"}

rm -f aip.prev.json
if [ "${AIP_FORCE:-0}" != "1" ] && git fetch -q --depth=1 "$remote" aip-data 2>/dev/null; then
  git show FETCH_HEAD:aip.json > aip.prev.json 2>/dev/null || rm -f aip.prev.json
fi

prev=()
[ -s aip.prev.json ] && prev=(--prev aip.prev.json)

timeout 900 python3 scripts/aip_scrape.py "${prev[@]}" > aip.new.json
rc=$?
if [ "$rc" -eq 3 ]; then
  echo "바뀐 것 없음 — 앞 자료가 같은 AIRAC 판이다. 올리지 않는다."
  exit 0
fi
if [ "$rc" -ne 0 ]; then
  echo "수집 실패(코드 $rc) — 앞 자료를 그대로 둔다."
  [ -s aip.new.json ] && python3 -c 'import json,sys; d=json.load(open("aip.new.json")); print(d.get("published"), d.get("status"))' || true
  exit 1
fi

python3 - <<'PY' || exit 1
import json, sys
d = json.load(open("aip.new.json"))
p = d.get("patches", {})
print(d.get("published"), d.get("status"),
      "AD", len(p.get("AIRFIELD_INFO", [])), "VRP", len(d.get("add", {}).get("VFR_POINTS", [])),
      "UA", len(d.get("replace", {}).get("UA_AREAS", [])))
ok = d.get("format") == 1 and d.get("published") and p.get("AIRFIELD_INFO")
sys.exit(0 if ok else 1)
PY

rm -rf out && mkdir out && cp aip.new.json out/aip.json
if ( cd out && git init -q -b aip-data && git add aip.json \
     && git -c user.name="github-actions[bot]" \
            -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
            commit -q -m "eAIP $(python3 -c 'import json; print(json.load(open("aip.json"))["published"])') · $(date -u +%Y-%m-%dT%H:%MZ)" \
     && git push -q -f "$remote" aip-data ); then
  echo "올림"
else
  echo "올리기 실패 — 다음 차례에 다시"
  exit 1
fi
