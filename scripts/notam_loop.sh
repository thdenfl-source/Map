#!/usr/bin/env bash
# NOTAM 수집 반복 — .github/workflows/notam.yml 이 돌린다(ATIS 의 scripts/atis_loop.sh 와 같은 꼴).
#
# GitHub 예약은 걸어 둔 간격대로 깨우지 않는다(몇 시간씩 건너뛴다). 그래서 한 번
# 깨면 그 작업 안에서 2시간 간격으로 받아 올린다. 작업 한도(6시간) 안에서 끝내고,
# 그동안 들어온 다음 예약은 대기열에서 기다렸다가 이어받는다(같은 concurrency).
#
#   PARTNER_REPO — 짝 저장소. 있으면 매 차례 그쪽 자료부터 본다(scripts/partner_mirror.sh)
#   RUN_SEC      — 이만큼 돌고 끝낸다(기본 335분)
#   EVERY_SEC    — 수집 간격(기본 7200초 = 2시간 — 남의 서버라 자주 두드리지 않는다)
#   NOTAM_REMOTE — 올릴 곳(기본: 이 저장소). 시험할 때 바꾼다.
set -u
cd "$(dirname "$0")/.."

run_sec=${RUN_SEC:-$((335 * 60))}
every=${EVERY_SEC:-7200}
remote=${NOTAM_REMOTE:-"https://x-access-token:${TOKEN}@github.com/${GITHUB_REPOSITORY}.git"}
end=$(( $(date +%s) + run_sec ))
n=0

while :; do
  t0=$(date +%s); n=$((n + 1))
  # 한 건도 못 받았으면(사이트나 네트워크가 막힌 것) 올리지 않는다 —
  # 그대로 올리면 멀쩡한 앞 자료를 '빈 자료' 로 덮어쓴다.
  # 짝 저장소(PARTNER_REPO)에 갓 받은 자료가 있으면 바깥 서버를 두드리지 않고 그것을 옮긴다
  if bash scripts/partner_mirror.sh notam-data $(( every * 3 / 2 )) "$remote"; then
    echo "#$n 짝 저장소 자료"
  elif timeout 600 python3 scripts/notam_scrape.py > notam.new.json && python3 - <<'PY'
import json, sys
d = json.load(open("notam.new.json"))
print(d.get("generated"), d.get("count"), "/", d.get("total"), d.get("status"))
ok = (d.get("count") or 0) > 0 and str(d.get("status", {}).get("list", "")).startswith("ok")
sys.exit(0 if ok else 1)
PY
  then
    rm -rf out && mkdir out && cp notam.new.json out/notam.json
    if ( cd out && git init -q -b notam-data && git add notam.json \
         && git -c user.name="github-actions[bot]" \
                -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
                commit -q -m "NOTAM $(date -u +%Y-%m-%dT%H:%MZ)" \
         && git push -q -f "$remote" notam-data ); then
      echo "#$n 올림"
    else
      echo "#$n 올리기 실패 — 다음 차례에 다시"
    fi
  else
    echo "#$n 수집 실패 — 이번 차례는 건너뛴다(앞 자료를 그대로 둔다)"
  fi

  next=$(( t0 + every ))
  if [ "$next" -ge "$end" ]; then echo "끝 (${n}회)"; break; fi
  now=$(date +%s)
  [ "$next" -gt "$now" ] && sleep $(( next - now ))
done
