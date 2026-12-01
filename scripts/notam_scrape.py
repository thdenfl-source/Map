#!/usr/bin/env python3
"""국내 유효 NOTAM 수집 — GitHub Actions(.github/workflows/notam.yml)가 돌린다.

왜 서버에서 받는가
  앱(브라우저)이 항공정보통합관리(AIM, aim.koca.go.kr)를 직접 부르면 CORS 에
  막힌다. 여기서 받아 JSON 한 장으로 만들어 'notam-data' 가지에 올려 두면 앱은
  raw.githubusercontent.com(CORS 허용)에서 바로 읽는다 — ATIS(scripts/atis_scrape.py)
  와 같은 길이다.

AIM 의 '국내/외 유효 항공고시보' 화면(/xNotam/index.do?type=search2)이 부르는 것
  ① 목록: POST /xNotam/searchValidNotam.do  (application/x-www-form-urlencoded)
       search_type=V  sch_inorout=D(국내)  sch_from_date=YYYY-MM-DD sch_from_time=HHMM
       sch_to_date=…  sch_to_time=…  (UTC — 화면 기본값이 지금 ~ 24시간 뒤)
       ibpage=N (IBSheet 페이지 번호, 한 쪽 100건)
     → {"Total": 359, "DATA": [{SEQ, NOTAM_NO, SERIES, AIS_TYPE, FIR, LOCATION,
         QCODE, QCODE_MEAN, ISSUE_TIME, EFFECTIVESTART, EFFECTIVEEND, ECODE, FULL_TEXT}]}
     쿠키 · 로그인 없이 된다.
  ② 도형: POST /xNotam/airportValidNotam2.do?button=Y  ('KML다운로드' 단추)
       notam_seq=SEQ|SEQ|…  notam_gubun=NR  inorout=D
     → KML. Placemark id='<NOTAM_NO>_<SEQ>' 마다 Point(중심)와 Polygon(사이트가
       Q줄 반경 · 본문 좌표 · 자체 공역 자료로 그린 경계)이 들어 있다.

사이트 부담
  한 번에 목록 4~5쪽 + KML 몇 번(100건씩)으로 끝난다. 요청 사이 1초를 쉰다.
  워크플로는 이것을 2시간에 한 번 돈다. robots.txt 는 Googlebot 에게만
  검색 경로를 막아 두었다(색인 금지) — 그래서 자주 두드리지 않는다.

출력(표준 출력, JSON) — 앱(js/10-tools.js loadNotamRelay)이 읽는다:
  { "generated": "...Z", "source": "aim.koca.go.kr", "window": {"from","to"},
    "total": 359, "count": 359,
    "notams": [ { "seq","no","series","kind"(N/R/C),"ref","fir","loc","qcode","qmean",
                  "traffic","purpose","scope","lower","upper"(FL 정수),
                  "center":[lat,lon],"radiusNm","from","to"(ISO, 영구면 null),"est",
                  "sched","text","f","g","issued","raw",
                  "geom": "text"|"kml"|"area"|"q"|"",   ← 무엇으로 그리는가
                  "polys":[[[lat,lon]…]…], "circles":[{"c":[lat,lon],"r":NM,"exc"?}],
                  "lines":[[[lat,lon]…]], "areas":["R108D"…] } ],
    "status": { "list": "ok 359/359", "pages": 4, "kml": "ok 4", "geom_text": … } }

도형 고르기(build)
  ① 본문(E)에 적힌 원 · 경계 좌표 · 호 · '선 양쪽 xNM' 띠 — 가장 정확하다
  ② 사이트 KML 의 다각형(활주로 · 유도로 등 사이트가 자체 자료로 그린 것)
  ③ 'RK R108D' 처럼 이름만 적힌 공역 — 앱이 자기 공역 자료에서 경계를 찾는다
  ④ Q줄 중심 · 반경(100NM 넘으면 — FIR 전역 · 레이더 정비 범위 등 — 그리지 않는다)
"""
import datetime as dt
import json
import math
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

HOSTS = ("https://aim.koca.go.kr", "http://aim.koca.go.kr")
UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/126.0 Safari/537.36 (+https://github.com/thdenfl-source/Map)")
PAGE = 100          # IBSheet 한 쪽
MAX_PAGES = 20      # 2,000건 — 그 이상은 무언가 잘못된 것
KML_CHUNK = 100
PAUSE = 1.0         # 요청 사이 쉼(초)
MAX_KML_NM = 100    # Q줄 반경이 이보다 넓은 고시보는 사이트 도형을 쓰지 않는다(앱도 같은 값)


# ── 받기 ──────────────────────────────────────────────────────────────
class Client:
    """https 가 막히면 http 로 한 번 더 — 해외에서 443 이 끊기는 일이 있었다."""

    def __init__(self, opener=None, pause=PAUSE):
        self.base = None
        self.pause = pause
        self.n = 0
        self.open = opener or self._open

    @staticmethod
    def _open(url, data):
        req = urllib.request.Request(url, data=data, headers={
            "User-Agent": UA,
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "X-Requested-With": "XMLHttpRequest",
            "Accept": "application/json, text/xml, */*",
        })
        with urllib.request.urlopen(req, timeout=40) as r:
            return r.read()

    def post(self, path, form):
        if self.n and self.pause:
            time.sleep(self.pause)
        self.n += 1
        data = urllib.parse.urlencode(form).encode()
        bases = [self.base] if self.base else list(HOSTS)
        err = None
        for b in bases:
            try:
                body = self.open(b + path, data)
                self.base = b
                return body
            except Exception as e:  # noqa: BLE001
                err = e
        raise err


def window(now):
    """화면 기본값과 같은 범위 — 지금부터 24시간(UTC)."""
    to = now + dt.timedelta(hours=24)
    return {
        "sch_from_date": now.strftime("%Y-%m-%d"), "sch_from_time": now.strftime("%H%M"),
        "sch_to_date": to.strftime("%Y-%m-%d"), "sch_to_time": to.strftime("%H%M"),
    }


def fetch_list(cli, now):
    base = {"sch_series": "", "search_type": "V", "sch_snow_series": "", "sch_select": "",
            "sch_inorout": "D", "sch_notam_no": "", "sch_elevation_min": "",
            "sch_elevation_max": "", "sch_airport": "", "sch_full_text": ""}
    base.update(window(now))
    rows, total, page = [], None, 1
    while page <= MAX_PAGES:
        d = json.loads(cli.post("/xNotam/searchValidNotam.do", {**base, "ibpage": page}).decode("utf-8"))
        data = d.get("DATA") or []
        if total is None:
            total = int(d.get("Total") or 0)
        rows += data
        if not data or len(rows) >= total or len(data) < PAGE:
            break
        page += 1
    # 쪽이 넘어가는 사이 새 고시보가 끼면 같은 것이 두 번 올 수 있다
    seen, out = set(), []
    for r in rows:
        k = str(r.get("SEQ"))
        if k not in seen:
            seen.add(k)
            out.append(r)
    return out, total or 0, page


def fetch_kml(cli, seqs):
    out = []
    for i in range(0, len(seqs), KML_CHUNK):
        out.append(cli.post("/xNotam/airportValidNotam2.do?button=Y", {
            "snowtam_seq": "", "notam_seq": "|".join(seqs[i:i + KML_CHUNK]),
            "notam_gubun": "NR", "inorout": "D", "from_date": "", "to_date": "", "fullText": "",
        }).decode("utf-8", "replace"))
    return out


# ── 풀기 ──────────────────────────────────────────────────────────────
def notam_time(s):
    """'2612011113' → '2026-12-01T11:13:00Z'. 'PERM' 등은 None."""
    s = (s or "").strip()
    m = re.match(r"^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$", s)
    if not m:
        return None
    y, mo, d, h, mi = map(int, m.groups())
    try:
        return dt.datetime(2000 + y, mo, d, h, mi, tzinfo=dt.timezone.utc).isoformat().replace("+00:00", "Z")
    except ValueError:
        return None


def _deg(d, m, hemi):
    v = int(d) + int(m) / 60
    return -v if hemi in "SW" else v


def parse_q(text):
    """Q)RKRR/QRPCA/IV/BO/W/000/600/3735N12659E003 → dict."""
    m = re.search(r"Q\)\s*([^\r\n]+)", text or "")
    if not m:
        return {}
    p = [x.strip() for x in m.group(1).split("/")]
    out = {"fir": p[0] if p else "", "qcode": p[1] if len(p) > 1 else ""}
    if len(p) > 2:
        out["traffic"] = p[2]
    if len(p) > 3:
        out["purpose"] = p[3]
    if len(p) > 4:
        out["scope"] = p[4]
    if len(p) > 6 and re.fullmatch(r"\d{3}", p[5]) and re.fullmatch(r"\d{3}", p[6]):
        out["lower"], out["upper"] = int(p[5]), int(p[6])
    if len(p) > 7:
        c = re.match(r"(\d\d)(\d\d)([NS])(\d{3})(\d\d)([EW])(\d{3})?", p[7])
        if c:
            out["center"] = [round(_deg(c[1], c[2], c[3]), 4), round(_deg(c[4], c[5], c[6]), 4)]
            if c[7]:
                out["radiusNm"] = int(c[7])
    return out


ITEM_RE = re.compile(r"(?:^|\s)([A-G])\)", re.M)


def items(text):
    """A)~G) 항목을 나눈다. E) 는 여러 줄이다."""
    t = (text or "").replace("\r\n", "\n").replace("\r", "\n")
    out = {}
    ms = list(ITEM_RE.finditer(t))
    for i, m in enumerate(ms):
        k = m.group(1)
        end = ms[i + 1].start() if i + 1 < len(ms) else len(t)
        v = t[m.end():end].strip()
        if k not in out:
            out[k] = v
    # 맨 끝 G) 뒤에 붙는 고시보 닫는 괄호
    for k in ("E", "F", "G"):
        if k in out and k == max(out):
            out[k] = re.sub(r"\)\s*$", "", out[k]).strip()
    return out


def clean_raw(full):
    """전문 머리(GG RKZZNAXX / 011114 RKRRYNYX)를 떼고 '(D3763/26 NOTAMR …' 부터."""
    t = (full or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    i = t.find("(")
    return t[i:].strip() if i >= 0 else t


def parse_row(r):
    full = r.get("FULL_TEXT") or ""
    q = parse_q(full)
    it = items(full)
    head = re.search(r"\(\s*([A-Z]\d{4}/\d\d)\s+NOTAM([NRC])(?:\s+([A-Z]\d{4}/\d\d))?", full)
    c_raw = it.get("C", "") or (r.get("EFFECTIVEEND") or "")
    to = notam_time(r.get("EFFECTIVEEND")) or notam_time(c_raw[:10])
    perm = "PERM" in c_raw.upper() or (r.get("EFFECTIVEEND") or "").upper().startswith("PERM")
    e = (r.get("ECODE") or it.get("E") or "").replace("\r\n", "\n").strip()
    n = {
        "seq": str(r.get("SEQ") or ""),
        "no": (r.get("NOTAM_NO") or (head.group(1) if head else "")).strip(),
        "series": r.get("SERIES") or "",
        "kind": head.group(2) if head else "",
        "ref": head.group(3) if head and head.group(3) else "",
        "fir": r.get("FIR") or q.get("fir", ""),
        "loc": r.get("LOCATION") or it.get("A", ""),
        "qcode": r.get("QCODE") or q.get("qcode", ""),
        "qmean": r.get("QCODE_MEAN") or "",
        "from": notam_time(r.get("EFFECTIVESTART")) or notam_time(it.get("B", "")[:10]),
        "to": None if perm else to,
        "est": bool(re.search(r"\bEST\b", c_raw.upper())),
        "issued": notam_time(r.get("ISSUE_TIME")),
        "sched": it.get("D", ""),
        "text": e,
        "f": it.get("F", ""),
        "g": it.get("G", ""),
        "raw": clean_raw(full),
    }
    for k in ("traffic", "purpose", "scope", "lower", "upper", "center", "radiusNm"):
        if k in q:
            n[k] = q[k]
    return n


def _ring(s):
    pts = []
    for tok in (s or "").split():
        c = tok.split(",")
        if len(c) < 2:
            continue
        try:
            lon, lat = float(c[0]), float(c[1])
        except ValueError:
            continue
        if not (math.isfinite(lat) and math.isfinite(lon)) or abs(lat) > 90 or abs(lon) > 180:
            continue
        p = [round(lat, 5), round(lon, 5)]
        if not pts or pts[-1] != p:
            pts.append(p)
    if len(pts) > 3 and pts[0] == pts[-1]:
        pts.pop()          # 닫힌 고리의 끝점 — Leaflet 이 스스로 닫는다
    return pts


def _local(tag):
    return tag.rsplit("}", 1)[-1]


def parse_kml(text):
    """KML → {SEQ: {"polys": [...], "lines": [...], "point": [lat,lon]}}"""
    out = {}
    try:
        root = ET.fromstring(text.encode("utf-8") if isinstance(text, str) else text)
    except ET.ParseError:
        return out
    for pm in root.iter():
        if _local(pm.tag) != "Placemark":
            continue
        pid = pm.get("id") or ""
        seq = pid.rsplit("_", 1)[-1] if "_" in pid else ""
        if not seq:
            continue
        g = out.setdefault(seq, {"polys": [], "lines": [], "point": None})
        for el in pm.iter():
            tag = _local(el.tag)
            if tag not in ("Polygon", "LineString", "Point"):
                continue
            coords = None
            for c in el.iter():
                if _local(c.tag) == "coordinates":
                    # Polygon 은 바깥 고리만(구멍은 지도에 뜻이 없다)
                    coords = c.text
                    break
            pts = _ring(coords)
            if tag == "Polygon" and len(pts) >= 3:
                g["polys"].append(pts)
            elif tag == "LineString" and len(pts) >= 2:
                g["lines"].append(pts)
            elif tag == "Point" and pts and not g["point"]:
                g["point"] = pts[0]
    return out


# ── 본문(E) 도형 ──────────────────────────────────────────────────────
# 사이트 KML 은 원형 구역을 Q줄 반경(정수 NM, 대개 올림)으로 그리고, 좌표를
# 늘어놓은 구역이나 '선 양쪽 2NM' 구역은 아예 비워 둔다. 본문에 적힌 대로 그린다.
COORD = r"(\d{4,6}(?:\.\d+)?)\s*([NS])\s*(\d{5,7}(?:\.\d+)?)\s*([EW])"
COORD_RE = re.compile(COORD)
NUM = r"(\d+(?:\.\d+)?)"
CIRCLE_RES = [
    re.compile(r"RADIUS(?:\s+OF)?\s*" + NUM + r"\s*NM\s+(?:CENTERED|CENTRED)\s+(?:ON|AT)\s*" + COORD),
    re.compile(r"(?:CENTERED|CENTRED)\s+(?:ON|AT)\s*" + COORD + r"[^0-9]{0,20}?RADIUS(?:\s+OF)?\s*" + NUM + r"\s*NM"),
    re.compile(NUM + r"\s*NM\s+RADIUS\s+(?:OF|FROM|AROUND)?\s*" + COORD),
]
SIDE_RE = re.compile(NUM + r"\s*NM\s+(?:EITHER|EACH|BOTH)\s+SIDES?\s+OF\s+(?:THE\s+)?(?:CENT(?:ER|RE)\s*)?(?:LINE|ROUTE)")
ARC_RE = re.compile(r"(ANTI-?\s?CLOCKWISE|COUNTER-?\s?CLOCKWISE|CLOCKWISE)\s+(?:ARC\s+)?(?:OF\s+)?(?:A\s+)?"
                    r"(?:RADIUS\s+(?:OF\s+)?)?" + NUM + r"\s*NM\s*(?:RADIUS\s+)?(?:ARC\s+)?"
                    r"(?:CENTERED|CENTRED)\s+(?:ON|AT)\s*" + COORD)
GAP_RE = re.compile(r"[\s,\-.]*(?:(?:TO|THEN|AND|A)\b[\s,\-.]*)*")
AREA_RE = re.compile(r"\bRK\s?([PRD])\s?(\d{1,3}[A-Z]?)\b")


def _dms(v, hemi, deg_digits):
    ip, _, frac = v.partition(".")
    d = int(ip[:deg_digits])
    m = int(ip[deg_digits:deg_digits + 2] or 0)
    s = float((ip[deg_digits + 2:] or "0") + ("." + frac if frac else ""))
    x = d + m / 60 + s / 3600
    return -x if hemi in "SW" else x


def _coord(m, off=0):
    lat = _dms(m.group(1 + off), m.group(2 + off), 2)
    lon = _dms(m.group(3 + off), m.group(4 + off), 3)
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    return [round(lat, 5), round(lon, 5)]


def _unwrap(text):
    """줄바꿈에 잘린 좌표('37422\\n0N1263343E', '…E-\\n340814N')를 잇는다."""
    t = (text or "").upper().replace("\r\n", "\n").replace("\r", "\n")
    # 다음 줄이 좌표 조각(숫자 + N/S/E/W)으로 시작할 때만 — 표의 '3 BOPTA' 같은 줄은 그대로
    return re.sub(r"(?<=[0-9NSEW-])[ \t]*\n[ \t]*(?=\d+(?:\.\d+)?[NSEW])", "", t)


def _offset_poly(line, half_nm):
    """선을 양쪽으로 half_nm 씩 넓힌 띠(꺾인 곳은 맞붙임) — 평면 근사."""
    if len(line) < 2 or half_nm <= 0:
        return []
    lat0 = sum(p[0] for p in line) / len(line)
    kx = 60 * math.cos(math.radians(lat0))
    xy = [((p[1]) * kx, p[0] * 60) for p in line]          # NM
    left, right = [], []
    for i, (x, y) in enumerate(xy):
        dirs = []
        if i > 0:
            dirs.append((x - xy[i - 1][0], y - xy[i - 1][1]))
        if i < len(xy) - 1:
            dirs.append((xy[i + 1][0] - x, xy[i + 1][1] - y))
        ns = []
        for dx, dy in dirs:
            L = math.hypot(dx, dy) or 1.0
            ns.append((-dy / L, dx / L))
        nx = sum(n[0] for n in ns)
        ny = sum(n[1] for n in ns)
        L = math.hypot(nx, ny) or 1.0
        nx, ny = nx / L, ny / L
        cosang = max(0.35, nx * ns[0][0] + ny * ns[0][1])  # 맞붙임 길이 상한
        k = half_nm / cosang
        left.append((x + nx * k, y + ny * k))
        right.append((x - nx * k, y - ny * k))
    ring = left + right[::-1]
    return [[round(y / 60, 5), round(x / kx, 5)] for x, y in ring]


def _arc(p, q, c, r, cw, step=10):
    """p 에서 q 까지 c 를 중심으로 도는 호의 중간점들(끝점은 빼고)."""
    kx = 60 * math.cos(math.radians(c[0]))
    def brg(x):
        return math.degrees(math.atan2((x[1] - c[1]) * kx, (x[0] - c[0]) * 60)) % 360
    b0, b1 = brg(p), brg(q)
    span = (b1 - b0) % 360 if cw else (b0 - b1) % 360
    if span == 0:
        span = 360
    n = max(1, int(span // step))
    out = []
    for i in range(1, n):
        b = math.radians(b0 + (span * i / n) * (1 if cw else -1))
        out.append([round(c[0] + r * math.cos(b) / 60, 5), round(c[1] + r * math.sin(b) / kx, 5)])
    return out


def text_shapes(text):
    """본문에서 원 · 다각형 · 띠 · 공역 이름을 읽는다."""
    t = _unwrap(text)
    out = {"circles": [], "polys": [], "lines": [], "areas": []}
    used = []
    for i, rx in enumerate(CIRCLE_RES):
        for m in rx.finditer(t):
            if i == 1:
                c, r = _coord(m, 0), float(m.group(5))
            else:
                c, r = _coord(m, 1), float(m.group(1))
            if c and 0 < r < 300:
                ci = {"c": c, "r": r}
                if re.search(r"\bEXC(?:EPT|LUDING)?\b[\s\w]{0,12}$", t[max(0, m.start() - 20):m.start()]):
                    ci["exc"] = True         # '… EXC A CIRCLE RADIUS …' — 빼는 구역
                out["circles"].append(ci)
                used.append(m.span())
    side = SIDE_RE.search(t)
    # 좌표가 '-' 또는 'TO' 로 이어진 줄 — 원 중심으로 쓴 좌표는 빼고
    rest = list(t)
    for a, b in used:
        rest[a:b] = " " * (b - a)
    rest = "".join(rest)
    # 좌표와 호(…CLOCKWISE 3NM ARC CENTERED ON …)를 차례로 늘어놓고, 사이가
    # '-' · 'TO' 따위로만 이어진 것끼리 한 줄(경계)로 묶는다
    toks = []
    arcs = list(ARC_RE.finditer(rest))
    for m in arcs:
        c = _coord(m, 2)
        if c:
            toks.append((m.start(), m.end(), "arc",
                         {"cw": not m.group(1).startswith(("ANTI", "COUNTER")), "r": float(m.group(2)), "c": c}))
    spans = [(m.start(), m.end()) for m in arcs]
    for m in COORD_RE.finditer(rest):
        if any(a <= m.start() < b for a, b in spans):
            continue
        p = _coord(m)
        if p:
            toks.append((m.start(), m.end(), "pt", p))
    toks.sort(key=lambda x: x[0])
    runs, cur = [], []
    for tk in toks:
        if cur:
            gap = rest[cur[-1][1]:tk[0]]
            if len(gap) > 24 or not GAP_RE.fullmatch(gap):
                runs.append(cur)
                cur = []
        cur.append(tk)
    if cur:
        runs.append(cur)
    for run in runs:
        pts = []
        for i, (a, _b, kind, v) in enumerate(run):
            if kind == "pt":
                pts.append(v)
                continue
            if not pts:
                continue
            nxt = next((x[3] for x in run[i + 1:] if x[2] == "pt"), None) or pts[0]
            pts += _arc(pts[-1], nxt, v["c"], v["r"], v["cw"])
        if len(pts) < 2:
            continue
        if side and run[0][0] > side.start():
            half = float(side.group(1))
            out["lines"].append(pts)
            band = _offset_poly(pts, half)
            if band:
                out["polys"].append(band)
        elif len(pts) >= 3:
            if len(pts) > 3 and pts[0] == pts[-1]:
                pts = pts[:-1]
            out["polys"].append(pts)
        else:
            out["lines"].append(pts)
    for m in AREA_RE.finditer(t):
        a = m.group(1) + m.group(2)
        if a not in out["areas"]:
            out["areas"].append(a)
    return out


def _poly_ok(poly, n):
    """사이트 도형이 중심에서 터무니없이 멀면(좌표 오류) 버린다."""
    if (n.get("radiusNm") or 0) > MAX_KML_NM:
        # FIR 전역(999) · 레이더 정비(250NM) 따위 — 사이트가 커다란 원을 그려 주지만
        # 피할 구역이 아니라 '범위' 라서 지도를 덮기만 한다. 앱 창에 글로 늘어놓는다.
        return False
    c = n.get("center") or None
    if not c:
        return True
    lim = max(60.0, (n.get("radiusNm") or 0) * 1.6 + 20)
    for lat, lon in poly:
        dy = (lat - c[0]) * 60
        dx = (lon - c[1]) * 60 * math.cos(math.radians(c[0]))
        if math.hypot(dx, dy) > lim:
            return False
    return True


def build(rows, kml_texts, total, now, status=None):
    shapes = {}
    for k in kml_texts:
        shapes.update(parse_kml(k))
    notams = []
    for r in rows:
        n = parse_row(r)
        ts = text_shapes(n["text"])
        s = shapes.get(n["seq"])
        if ts["circles"] or ts["polys"] or ts["lines"]:
            # 본문에 적힌 도형이 사이트 KML(Q줄 반경으로 그린 원 등)보다 정확하다
            for k in ("circles", "polys", "lines"):
                if ts[k]:
                    n[k] = ts[k]
            n["geom"] = "text"
        elif s and [p for p in s["polys"] if _poly_ok(p, n)]:
            n["polys"] = [p for p in s["polys"] if _poly_ok(p, n)]
            if s["lines"]:
                n["lines"] = s["lines"]
            n["geom"] = "kml"
        elif ts["areas"]:
            n["geom"] = "area"           # 앱이 공역 자료(AIRSPACE_DB)에서 경계를 찾는다
        elif n.get("center") and (n.get("radiusNm") or 999) <= MAX_KML_NM:
            n["geom"] = "q"              # Q줄 중심 · 반경
        else:
            n["geom"] = ""               # 체크리스트 등 — 지도에 그릴 것이 없다
        if ts["areas"]:
            n["areas"] = ts["areas"]
        if not n.get("center") and s and s["point"]:
            n["center"] = s["point"]
        notams.append(n)
    w = window(now)
    st = dict(status or {})
    for g in ("text", "kml", "area", "q", ""):
        st["geom_" + (g or "none")] = sum(1 for n in notams if n.get("geom") == g)
    return {
        "generated": now.isoformat(timespec="seconds").replace("+00:00", "Z"),
        "source": "aim.koca.go.kr",
        "window": {"from": f"{w['sch_from_date']}T{w['sch_from_time'][:2]}:{w['sch_from_time'][2:]}:00Z",
                   "to": f"{w['sch_to_date']}T{w['sch_to_time'][:2]}:{w['sch_to_time'][2:]}:00Z"},
        "total": total,
        "count": len(notams),
        "notams": notams,
        "status": st,
    }


def main():
    now = dt.datetime.now(dt.timezone.utc).replace(second=0, microsecond=0)
    cli = Client()
    status = {}
    try:
        rows, total, pages = fetch_list(cli, now)
        status["list"] = f"ok {len(rows)}/{total}"
        status["pages"] = pages
    except Exception as e:  # noqa: BLE001
        status["list"] = f"err {type(e).__name__}"
        rows, total = [], 0
    kml = []
    if rows:
        try:
            kml = fetch_kml(cli, [str(r.get("SEQ")) for r in rows if r.get("SEQ")])
            status["kml"] = f"ok {len(kml)}"
        except Exception as e:  # noqa: BLE001
            status["kml"] = f"err {type(e).__name__}"   # 도형 없이도 Q줄 반경으로 그린다
    status["host"] = cli.base or ""
    status["requests"] = cli.n
    json.dump(build(rows, kml, total, now, status), sys.stdout, ensure_ascii=False, separators=(",", ":"))
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
