#!/usr/bin/env python3
"""기상 중계 — SIGMET · 낙뢰를 받아 앱이 읽을 JSON 두 장으로 만든다.

브라우저는 aviationweather.gov · 기상청 API 허브를 바로 못 읽는다(CORS · 인증키).
GitHub Actions 가 이 스크립트로 받아 'wx-data' 가지에 올리고, 앱(js/20-wx.js)은
raw.githubusercontent.com 에서 읽는다 — ATIS · NOTAM 과 같은 길.

  python3 scripts/wx_relay.py OUT_DIR

· sigmet.json    — aviationweather.gov 국제 SIGMET 중 인천 FIR 둘레에 걸친 것
· lightning.json — 기상청 API 허브 낙뢰(최근 1시간). 환경변수 KMA_AUTHKEY 가 있어야
  받는다. 없으면 note 에 그 사실을 적은 빈 목록을 쓴다(앱이 이유를 보여 준다).
  KMA_LGT_URL 로 주소 틀을 바꿀 수 있다({tm1} {tm2} {key}).

한 장이라도 받으면 0, 둘 다 실패면 1 로 끝난다(멀쩡한 앞 자료를 덮지 않게).
"""
import datetime as dt
import json
import os
import re
import sys
import urllib.request

AWC_URL = "https://aviationweather.gov/api/data/isigmet?format=json"
KMA_LGT_URL = os.environ.get(
    "KMA_LGT_URL",
    "https://apihub.kma.go.kr/api/typ01/url/lgt_kma_np3.php?tm1={tm1}&tm2={tm2}&authKey={key}")
BOX = dict(s=30.0, n=41.0, w=120.0, e=136.0)      # 인천 FIR 둘레
UA = "navaid-wx-relay/1.0 (+github actions)"
KST = dt.timezone(dt.timedelta(hours=9))


def _get(url, timeout=40):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def _ts(v):
    """초 · 밀리초 · ISO 문자열 → 밀리초"""
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)):
        return int(v * 1000 if v < 1e12 else v)
    try:
        return int(dt.datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return None


def _in_box(poly):
    return any(BOX["s"] <= a <= BOX["n"] and BOX["w"] <= o <= BOX["e"] for a, o in poly)


def parse_sigmets(data, now_ms):
    out = []
    for o in data if isinstance(data, list) else []:
        coords = o.get("coords") or []
        try:
            poly = [[round(float(c["lat"]), 4), round(float(c["lon"]), 4)] for c in coords]
        except (KeyError, TypeError, ValueError):
            continue
        if len(poly) < 3 or not _in_box(poly):
            continue
        to = _ts(o.get("validTimeTo"))
        if to and to < now_ms:
            continue
        out.append({
            "id": str(o.get("seriesId") or o.get("isigmetId") or ""),
            "fir": o.get("firId") or "",
            "haz": o.get("hazard") or "",
            "qual": o.get("qualifier") or "",
            "from": _ts(o.get("validTimeFrom")),
            "to": to,
            "base": o.get("base"),
            "top": o.get("top"),
            "raw": (o.get("rawSigmet") or "")[:1200],
            "poly": poly,
        })
    return out


_NUM = re.compile(r"-?\d+(?:\.\d+)?")


def parse_lightning(text, now_ms):
    """기상청 낙뢰 글 자료 — 줄마다 시각(YYYYMMDDHHMI[SS]) · 경도 · 위도 · 강도 …
    열 순서가 문서마다 달라, 숫자 가운데 위도(30~45) · 경도(120~135) 범위인 것을 고른다."""
    out = []
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        toks = _NUM.findall(line.replace(",", " "))
        tm = next((t for t in toks if re.fullmatch(r"\d{12}(\d{2})?", t)), None)
        if not tm:
            continue
        nums = [float(t) for t in toks if t != tm and "." in t]
        lat = next((v for v in nums if 30 <= v <= 45), None)
        lon = next((v for v in nums if 120 <= v <= 135), None)
        if lat is None or lon is None:
            continue
        when = dt.datetime.strptime(tm[:12], "%Y%m%d%H%M").replace(tzinfo=KST)
        ms = int(when.timestamp() * 1000)
        if now_ms - ms > 3600e3:
            continue
        rest = [v for v in nums if v not in (lat, lon)]
        ka = round(rest[0], 1) if rest else None
        out.append([round(lat, 4), round(lon, 4), ms, ka])
    return out


def main(out_dir):
    os.makedirs(out_dir, exist_ok=True)
    now = dt.datetime.now(dt.timezone.utc)
    now_ms = int(now.timestamp() * 1000)
    gen = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    ok = 0
    try:
        sig = parse_sigmets(json.loads(_get(AWC_URL)), now_ms)
        json.dump({"generated": gen, "src": "aviationweather.gov", "list": sig},
                  open(os.path.join(out_dir, "sigmet.json"), "w"), ensure_ascii=False)
        print("SIGMET", len(sig))
        ok += 1
    except Exception as e:  # noqa: BLE001 — 한쪽이 실패해도 다른 쪽은 올린다
        print("SIGMET 실패:", e)
    key = os.environ.get("KMA_AUTHKEY", "").strip()
    lg = {"generated": gen, "src": "기상청 API 허브", "strikes": []}
    if not key:
        lg["note"] = "기상청 인증키(KMA_AUTHKEY)가 없어 모으지 않음"
        ok += 1
    else:
        t1 = (now - dt.timedelta(hours=1)).astimezone(KST).strftime("%Y%m%d%H%M")
        t2 = now.astimezone(KST).strftime("%Y%m%d%H%M")
        try:
            lg["strikes"] = parse_lightning(_get(KMA_LGT_URL.format(tm1=t1, tm2=t2, key=key)), now_ms)
            ok += 1
        except Exception as e:  # noqa: BLE001
            lg["note"] = "기상청 낙뢰 자료를 받지 못함"
            print("낙뢰 실패:", type(e).__name__)      # 주소(인증키 포함)는 찍지 않는다
    json.dump(lg, open(os.path.join(out_dir, "lightning.json"), "w"), ensure_ascii=False)
    print("낙뢰", len(lg["strikes"]), lg.get("note", ""))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "wxout"))
