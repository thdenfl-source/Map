#!/usr/bin/env bash
# 짝 저장소 자료 옮겨 오기 — 수집 반복(atis · wx · notam)이 매 차례 먼저 부른다.
#
# 두 저장소(배포판 sky-compass · 개발판 Map)가 같은 바깥 서버를 따로 두드리지 않도록,
# PARTNER_REPO 가 있으면 그 저장소의 <가지>를 먼저 본다. 마지막 커밋이 <최대 나이>초
# 안이면 바깥 서버에 묻지 않고 그 커밋을 이 저장소의 같은 가지로 그대로 올린다(끝 0).
# 낡았거나 볼 수 없거나 올리지 못하면 끝 1 — 부른 쪽이 스스로 수집한다(예비 역할).
#
#   쓰는 법: partner_mirror.sh <가지> <최대 나이(초)> <올릴 곳>
#   PARTNER_REPO — 짝 저장소(owner/name). 비어 있으면 늘 끝 1(스스로 수집).
#                  Map 의 예약 실행만 이것을 둔다(배포판과 손 실행은 늘 스스로 수집).
set -u
branch=$1; max_age=$2; remote=$3
[ -n "${PARTNER_REPO:-}" ] || exit 1

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp" || exit 1
git init -q . || exit 1
git fetch -q --depth=1 "https://github.com/${PARTNER_REPO}.git" "$branch" 2>/dev/null \
  || { echo "짝 저장소 ${branch} 를 볼 수 없음 — 스스로 수집"; exit 1; }
ts=$(git log -1 --format=%ct FETCH_HEAD 2>/dev/null) || exit 1
age=$(( $(date +%s) - ts ))
if [ "$age" -gt "$max_age" ]; then
  echo "짝 저장소 ${branch} 가 낡음(${age}초 전) — 스스로 수집"
  exit 1
fi
# 자료 가지는 늘 커밋 하나(부모 없음)다. 얕게 받아 '얕음' 표시가 붙으면 올리기를 거절당하므로
# 부모가 없을 때만 그 표시를 지운다(부모가 있으면 이상한 가지 — 스스로 수집).
git cat-file -p FETCH_HEAD | grep -q '^parent ' && { echo "짝 저장소 ${branch} 에 커밋이 여럿 — 스스로 수집"; exit 1; }
rm -f .git/shallow
git push -q -f "$remote" FETCH_HEAD:refs/heads/"$branch" 2>/dev/null \
  || { echo "짝 자료 올리기 실패 — 스스로 수집"; exit 1; }
echo "짝 저장소 ${branch}(${age}초 전)를 옮겨 올림"
exit 0
