#!/usr/bin/env bash
# 기상 중계 반복 — .github/workflows/wx.yml 이 돌린다(ATIS 와 같은 방식).
# 예약 실행은 몇 시간에 한 번만 깨우므로, 깬 작업 안에서 EVERY_SEC 간격으로 받아 올린다.
#   PARTNER_REPO — 짝 저장소(scripts/partner_mirror.sh) · RUN_SEC — 이만큼 돌고 끝낸다(기본 335분) · EVERY_SEC — 간격(기본 600초)
set -u
cd "$(dirname "$0")/.."
run_sec=${RUN_SEC:-$((335 * 60))}
every=${EVERY_SEC:-600}
remote=${WX_REMOTE:-"https://x-access-token:${TOKEN}@github.com/${GITHUB_REPOSITORY}.git"}
end=$(( $(date +%s) + run_sec ))
n=0
while :; do
  t0=$(date +%s); n=$((n + 1))
  # 짝 저장소(PARTNER_REPO)에 갓 받은 자료가 있으면 바깥 서버를 두드리지 않고 그것을 옮긴다
  if bash scripts/partner_mirror.sh wx-data $(( every * 3 / 2 )) "$remote"; then
    echo "#$n 짝 저장소 자료"
  elif rm -rf out && mkdir out && timeout 240 python3 scripts/wx_relay.py out; then
    if ( cd out && git init -q -b wx-data && git add -A \
         && git -c user.name="github-actions[bot]" \
                -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
                commit -q -m "WX $(date -u +%Y-%m-%dT%H:%MZ)" \
         && git push -q -f "$remote" wx-data ); then
      echo "#$n 올림"
    else
      echo "#$n 올리기 실패 — 다음 차례에 다시"
    fi
  else
    echo "#$n 수집 실패 — 이번 차례는 건너뛴다"
  fi
  next=$(( t0 + every ))
  if [ "$next" -ge "$end" ]; then echo "끝 (${n}회)"; break; fi
  now=$(date +%s)
  [ "$next" -gt "$now" ] && sleep $(( next - now ))
done
