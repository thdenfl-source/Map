#!/usr/bin/env python3
"""기상 중계 — SIGMET · 낙뢰 · METAR · TAF 를 받아 앱이 읽을 JSON 으로 만든다.

브라우저는 aviationweather.gov · 기상청 API 허브를 바로 못 읽는다(CORS · 인증키).
GitHub Actions 가 이 스크립트로 받아 'wx-data' 가지에 올리고, 앱(js/20-wx.js)은
raw.githubusercontent.com 에서 읽는다 — ATIS · NOTAM 과 같은 길.

  python3 scripts/wx_relay.py OUT_DIR

· sigmet.json    — aviationweather.gov 국제 SIGMET 중 인천 FIR 둘레에 걸친 것
· metar.json     — aviationweather.gov(미국 기상청 항공기상센터 — 각국 공식 관측을 모은 것) METAR 중
  국내(RK…) 공항 것. {generated, src, list:[{icao, raw, obs}]} — obs 는 관측 시각(ISO, UTC).
  앱은 이것을 먼저 읽고, 없거나 오래된 공항만 비공식 길(IVAO · VATSIM)로 갈음한다.
· taf.json       — 같은 곳의 TAF. {generated, src, list:[{icao, raw, issued, from, to}]}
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
# 국내 공항을 둘러싼 네모(남, 서, 북, 동) — 일본 · 중국 공항도 조금 걸려 RK… 만 남긴다
KR_BBOX = "33,124,39,132"
AWC_METAR_URL = "https://aviationweather.gov/api/data/metar?bbox=" + KR_BBOX + "&format=json&hours=3"
AWC_TAF_URL = "https://aviationweather.gov/api/data/taf?bbox=" + KR_BBOX + "&format=json"
KR_ICAO = re.compile(r"^RK[A-Z]{2}$")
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


def _iso(ms):
    return dt.datetime.fromtimestamp(ms / 1000, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


_OBS = re.compile(r"\b(\d{2})(\d{2})(\d{2})Z\b")


def obs_from_raw(raw, now_ms):
    """METAR 원문의 DDHHMMZ → 밀리초. 달이 바뀐 직후(지금 1일, 관측 30일)는 지난달로 본다."""
    m = _OBS.search(raw or "")
    if not m:
        return None
    d, h, mi = (int(x) for x in m.groups())
    if not (1 <= d <= 31 and h < 24 and mi < 60):
        return None
    now = dt.datetime.fromtimestamp(now_ms / 1000, dt.timezone.utc)
    y, mo = now.year, now.month
    for _ in range(3):
        try:
            t = dt.datetime(y, mo, d, h, mi, tzinfo=dt.timezone.utc)
            if t.timestamp() * 1000 <= now_ms + 3600e3:       # 앞날(1시간 넘게)이면 지난달
                return int(t.timestamp() * 1000)
        except ValueError:                                     # 그달에 없는 날(2월 30일 등)
            pass
        y, mo = (y - 1, 12) if mo == 1 else (y, mo - 1)
    return None


def _first(o, *keys):
    for k in keys:
        v = o.get(k)
        if v not in (None, ""):
            return v
    return None


def _rows(data):
    """aviationweather JSON(목록) 또는 GeoJSON(features) → 줄 목록"""
    if isinstance(data, dict) and isinstance(data.get("features"), list):
        return [f.get("properties") or {} for f in data["features"] if isinstance(f, dict)]
    return [o for o in data if isinstance(o, dict)] if isinstance(data, list) else []


def parse_metars(data, now_ms):
    """국내 공항 METAR — 공항마다 가장 새 관측 하나. {icao, raw, obs(ISO)}"""
    best = {}
    for o in _rows(data):
        icao = str(_first(o, "icaoId", "stationId", "station_id", "id") or "").upper()
        raw = " ".join(str(_first(o, "rawOb", "raw_text", "rawText") or "").split())
        if not KR_ICAO.match(icao) or len(raw) < 8:
            continue
        obs = _ts(_first(o, "obsTime", "observation_time", "reportTime")) or obs_from_raw(raw, now_ms)
        if not obs or obs > now_ms + 3600e3:
            continue
        if icao not in best or obs > best[icao][0]:
            best[icao] = (obs, raw)
    return [{"icao": k, "raw": v[1], "obs": _iso(v[0])} for k, v in sorted(best.items())]


def parse_tafs(data, now_ms):
    """국내 공항 TAF — 공항마다 가장 새 발표 하나, 이미 끝난 것은 뺀다"""
    best = {}
    for o in _rows(data):
        icao = str(_first(o, "icaoId", "stationId", "station_id", "id") or "").upper()
        raw = " ".join(str(_first(o, "rawTAF", "raw_text", "rawText") or "").split())
        if not KR_ICAO.match(icao) or len(raw) < 8:
            continue
        issued = _ts(_first(o, "issueTime", "issue_time", "bulletinTime")) or 0
        frm = _ts(_first(o, "validTimeFrom", "valid_time_from"))
        to = _ts(_first(o, "validTimeTo", "valid_time_to"))
        if to and to < now_ms:
            continue
        if icao not in best or issued > best[icao][0]:
            best[icao] = (issued, raw, frm, to)
    return [{"icao": k, "raw": v[1], "issued": _iso(v[0]) if v[0] else None,
             "from": _iso(v[2]) if v[2] else None, "to": _iso(v[3]) if v[3] else None}
            for k, v in sorted(best.items())]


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
    try:
        mt = parse_metars(json.loads(_get(AWC_METAR_URL)), now_ms)
        if not mt:
            raise ValueError("국내 METAR 없음")
        json.dump({"generated": gen, "src": "aviationweather.gov", "list": mt},
                  open(os.path.join(out_dir, "metar.json"), "w"), ensure_ascii=False)
        print("METAR", len(mt))
        ok += 1
    except Exception as e:  # noqa: BLE001
        print("METAR 실패:", e)
    try:
        tf = parse_tafs(json.loads(_get(AWC_TAF_URL)), now_ms)
        json.dump({"generated": gen, "src": "aviationweather.gov", "list": tf},
                  open(os.path.join(out_dir, "taf.json"), "w"), ensure_ascii=False)
        print("TAF", len(tf))
    except Exception as e:  # noqa: BLE001 — TAF 는 앱이 아직 쓰지 않아 성공 수에 넣지 않는다
        print("TAF 실패:", e)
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
