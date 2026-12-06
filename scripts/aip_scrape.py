#!/usr/bin/env python3
"""eAIP 자동 수집 — GitHub Actions(.github/workflows/aip.yml)가 돌린다.

무엇을 받는가
  항공정보통합관리(aim.koca.go.kr)의 eAIP(영문 HTML)에서
  ① AD 2(공개 비행장 19곳)  AD 2.2 표고 · AD 2.12 활주로(시단 좌표 · 폭) ·
     AD 2.18 주파수(TWR · GND · APP · ATIS) · VFR 보고지점(AD 2.22~2.24 의 표, 또는 글
     '"D" Point : 373225.10N 1275742.73E' 꼴). 그림에만 있는 것(김포 · 김해 등)은 풀 수 없어
     앱 내장 자료(js/data/vfr-points.js)를 쓰고, 비행장에서 30 NM 넘게 떨어진 것은 오기로 보고 뺀다.
  ② ENR 1.2  P73 VFR 항로(CP) · 한강 회랑(용산 YP · 노들섬 JP) · 수색 비행장 구역(SP) 지점
  ③ ENR 5.5  초경량비행장치 비행구역(UA-xx) — 원은 다각형으로 펴서
  ④ ENR 5.1 · 2.1 · AD 2.17  금지 · 제한 · 위험 구역, 관제권 높이 · 등급
  ⑤ ENR 5.4 · AD 2.10  항행 장애물(꼭대기 해발 ft) — ENR 5.4 를 500곳 넘게 읽었을 때만 통째로 바꾼다
  ⑥ ENR 4.4 · 그림 파일 목록  지문만(watch) — 앱 내장 자료가 옮겨 적은 것이 바뀌었는지 알린다
  를 풀어 aip.json 한 장으로 만든다. 앱(js/13-dataupd.js)이 그것을
  raw.githubusercontent.com(CORS 허용)에서 받아 내장 자료 위에 덧씌운다 —
  data/updates.json 과 같은 형식(patches · add · remove · replace · asOf)이다.

어느 판을 받는가
  /eaipPub/Package/history-en-GB.html 에 판 목록(YYYY-MM-DD-AIRAC)이 있다. 오늘(UTC)
  이전에 발효한 것 중 가장 새것을 받는다. 다음 판 날짜도 함께 적는다.

사이트 부담
  앞 자료(--prev)가 같은 판이고 7일 안에 만든 것이면 판 목록 한 번만 보고 끝낸다
  (종료 코드 3 — '바뀐 것 없음'). 새 판이면 약 26번(목차 1 · AD 2 19곳 · ENR 6) 받는다.
  요청 사이 2초를 쉰다. 워크플로는 하루 한 번 깬다.

출력(표준 출력, JSON)
  { "format": 1, "published": "2026-11-25", "generated": "...Z", "source": "aim.koca.go.kr",
    "airac": { "eff": "2026-11-25", "next": "2026-12-23" },
    "asOf": { "airfield-info": "2026-11-25", "runways": …, "vfr-points": …, "ua-areas": … },
    "patches": { "AIRFIELD_INFO": [ {match:{code}, set:{elev, rwy, twr, gnd, app, atis}} ],
                 "RUNWAYS": [ {match:{apt}, set:{elev, rwys:[{id,a,b,w}]}} ],
                 "VFR_POINTS": [ {match:{id}, set:{lat, lon, name, …}} ] },
    "add": { "VFR_POINTS": [ … ] }, "remove": {},
    "replace": { "UA_AREAS": [ {id, name, alt, poly:[[lat,lon]…], circle?, note?, ops?} ] },
    "status": { "ad": "ok 19/19", "enr12": "ok 47", "enr55": "ok 58", … } }
"""
import datetime as dt
import hashlib
import json
import math
import re
import sys
import time
import urllib.request
from html.parser import HTMLParser

HOSTS = ("http://aim.koca.go.kr", "https://aim.koca.go.kr")
ROOT = "/eaipPub/Package"
UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/126.0 Safari/537.36 (+https://github.com/thdenfl-source/Map)")
PAUSE = 2.0          # 요청 사이 쉼(초)
FRESH_DAYS = 7       # 같은 판이면 이 기간 안에는 다시 받지 않는다
FT = 3.28084


# ── 받기 ──────────────────────────────────────────────────────────────
class Client:
    """http 가 먼저 — 이 사이트는 https(443)가 끊기는 일이 잦다."""

    def __init__(self, opener=None, pause=PAUSE):
        self.base = None
        self.pause = pause
        self.n = 0
        self.open = opener or self._open

    @staticmethod
    def _open(url):
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,*/*"})
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.read()

    def get(self, path):
        if self.n and self.pause:
            time.sleep(self.pause)
        self.n += 1
        err = None
        for b in ([self.base] if self.base else list(HOSTS)):
            try:
                body = self.open(b + path)
                self.base = b
                return body.decode("utf-8", "replace")
            except Exception as e:  # noqa: BLE001
                err = e
        raise err


# ── HTML 표 풀기 ──────────────────────────────────────────────────────
class _Blocks(HTMLParser):
    """제목(h1~h6) · 표 · 표 밖 글을 차례대로 모은다. 표는 rowspan · colspan 을 편다."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.blocks = []          # ('h', text) | ('t', rows) | ('p', text)
        self._h = None
        self._tabs = []           # [{rows, row, cell, spans}]
        self._skip = 0
        self._txt = []

    # 셀 · 제목 · 문단 사이 줄바꿈
    def _nl(self):
        if self._h is not None:
            self._h.append(" ")
        elif self._tabs and self._tabs[-1]["cell"] is not None:
            self._tabs[-1]["cell"]["t"].append("\n")
        else:
            self._txt.append("\n")

    def _flush_txt(self):
        t = re.sub(r"\s+", " ", "".join(self._txt)).strip()
        if t:
            self.blocks.append(("p", t))
        self._txt = []

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self._skip += 1
            return
        if re.fullmatch(r"h[1-6]", tag):
            self._flush_txt()
            self._h = []
            return
        if tag == "table":
            if not self._tabs:
                self._flush_txt()
            self._tabs.append({"rows": [], "row": None, "cell": None})
            return
        if not self._tabs:
            if tag in ("p", "br", "div", "li"):
                self._nl()
            return
        tb = self._tabs[-1]
        a = dict(attrs)
        if tag == "tr":
            tb["row"] = []
        elif tag in ("td", "th") and tb["row"] is not None:
            def _int(v):
                try:
                    return max(1, int(v or 1))
                except ValueError:
                    return 1
            tb["cell"] = {"t": [], "rs": _int(a.get("rowspan")), "cs": _int(a.get("colspan")), "th": tag == "th"}
        elif tag in ("p", "br", "div", "li"):
            self._nl()

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self._skip = max(0, self._skip - 1)
            return
        if re.fullmatch(r"h[1-6]", tag) and self._h is not None:
            t = re.sub(r"\s+", " ", "".join(self._h)).strip()
            if t:
                self.blocks.append(("h", t))
            self._h = None
            return
        if not self._tabs:
            if tag in ("p", "div", "li"):
                self._nl()
            return
        tb = self._tabs[-1]
        if tag in ("td", "th") and tb["cell"] is not None and tb["row"] is not None:
            c = tb["cell"]
            c["t"] = re.sub(r"[ \t\r\f\v]+", " ", "".join(c["t"]))
            c["t"] = "\n".join(x.strip() for x in c["t"].split("\n") if x.strip())
            tb["row"].append(c)
            tb["cell"] = None
        elif tag == "tr" and tb["row"] is not None:
            tb["rows"].append(tb["row"])
            tb["row"] = None
        elif tag == "table":
            self._tabs.pop()
            rows = _grid(tb["rows"])
            self.blocks.append(("t", rows))
            if self._tabs and self._tabs[-1]["cell"] is not None:   # 안쪽 표의 글은 바깥 칸에도
                self._tabs[-1]["cell"]["t"].append("\n" + "\n".join(" ".join(r) for r in rows))

    def handle_data(self, data):
        if self._skip:
            return
        if self._h is not None:
            self._h.append(data)
        elif self._tabs:
            if self._tabs[-1]["cell"] is not None:
                self._tabs[-1]["cell"]["t"].append(data)
        else:
            self._txt.append(data)

    def close(self):
        super().close()
        self._flush_txt()


def _grid(rows):
    """rowspan/colspan 을 펴서 [[셀 글…]…] 로. 머리 칸(th)만 있는 줄은 앞에 '#' 표시를 단다."""
    out, carry = [], {}
    for r in rows:
        line, col, k = [], 0, 0
        cells = list(r)
        while k < len(cells) or col in carry:
            if col in carry:
                t, left = carry[col]
                line.append(t)
                if left > 1:
                    carry[col] = (t, left - 1)
                else:
                    del carry[col]
                col += 1
                continue
            c = cells[k]
            k += 1
            for j in range(c["cs"]):
                line.append(c["t"] if j == 0 else "")
                if c["rs"] > 1:
                    carry[col] = (c["t"] if j == 0 else "", c["rs"] - 1)
                col += 1
        if r and all(c["th"] for c in r):
            line = ["#"] + line
        out.append(line)
    return out


# 개정 표시 — 지운 글(class 에 AmdtDeleted)은 옛 값이다. 읽지 않는다(새 값과 겹쳐 좌표 · 높이가 둘씩 된다).
DEL_RE = re.compile(r"<(p|td|tr|span|div|li)\b[^>]*\bclass=\"[^\"]*AmdtDeleted[^\"]*\"[^>]*>.*?</\1>", re.S | re.I)


def strip_deleted(html):
    return DEL_RE.sub(" ", html or "")


def blocks(html):
    p = _Blocks()
    p.feed(strip_deleted(html))
    p.close()
    return p.blocks


# ── 좌표 ──────────────────────────────────────────────────────────────
COORD_RE = re.compile(
    r"(\d{2})(\d{2})(\d{2}(?:\.\d+)?)\s*([NS])[\s,/]*(\d{3})(\d{2})(\d{2}(?:\.\d+)?)\s*([EW])")


def _dms(d, m, s, h):
    v = int(d) + int(m) / 60 + float(s) / 3600
    return -v if h in "SW" else v


def coords(text):
    return [[round(_dms(*m.group(1, 2, 3, 4)), 6), round(_dms(*m.group(5, 6, 7, 8)), 6)]
            for m in COORD_RE.finditer(text or "")]


def circle_poly(c, r_nm, n=24):
    """중심 · 반경(NM) → 다각형(n 꼭짓점). 앱이 원을 따로 그리지 않아도 되게."""
    lat, lon = c
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n
        dlat = r_nm / 60 * math.cos(a)
        dlon = r_nm / 60 * math.sin(a) / max(0.01, math.cos(math.radians(lat)))
        out.append([round(lat + dlat, 5), round(lon + dlon, 5)])
    return out


# ── 판 고르기 ─────────────────────────────────────────────────────────
def pick_airac(history_html, today):
    """판 목록에서 오늘 이전에 발효한 가장 새 판과 그다음 판."""
    ds = sorted(set(re.findall(r"(\d{4}-\d{2}-\d{2})-AIRAC", history_html or "")))
    eff = [d for d in ds if d <= today.isoformat()]
    nxt = [d for d in ds if d > today.isoformat()]
    return (eff[-1] if eff else None), (nxt[0] if nxt else None)


def menu_aerodromes(menu_html):
    return sorted(set(re.findall(r"KR-AD-2\.(RK[A-Z]{2})-en-GB\.html", menu_html or "")))


# ── AD 2 ──────────────────────────────────────────────────────────────
def ad_sections(bl, icao):
    """제목 'RKSS AD 2.12 …' 기준으로 블록을 나눈다 → {12: [blocks…]}."""
    out, cur = {}, None
    pat = re.compile(re.escape(icao) + r"\s+AD\s+2\.(\d+)(?!\d)")
    for b in bl:
        if b[0] == "h":
            m = pat.search(b[1].replace("\xa0", " "))
            if m:
                cur = int(m.group(1))
                out.setdefault(cur, [])
                continue
        if cur is not None:
            out[cur].append(b)
    return out


def _rows(sec):
    return [r for b in sec if b[0] == "t" for r in b[1]]


def parse_ad22(sec):
    """ARP 좌표 · 표고(ft)."""
    out = {}
    for r in _rows(sec):
        cells = [c for c in r if c != "#"]
        if len(cells) < 3:
            continue
        key, val = cells[1].lower(), cells[2]
        if "arp" in key and "coord" in key:
            c = coords(val)
            if c:
                out["arp"] = c[0]
        elif "elevation" in key:
            m = re.search(r"([\d.]+)\s*ft", val)
            if m:
                out["elev"] = round(float(m.group(1)))
            else:
                m = re.search(r"(-?[\d.]+)\s*m\b", val)
                if m:
                    out["elev"] = round(float(m.group(1)) * FT)
    return out


RWY_RE = re.compile(r"^(0[1-9]|[1-2]\d|3[0-6])([LRC]?)$")


def _recip(d):
    n, s = int(d[:2]), d[2:]
    m = (n + 18 - 1) % 36 + 1
    return f"{m:02d}" + {"L": "R", "R": "L"}.get(s, s)


def parse_ad212(sec):
    """활주로 — 방향마다 시단 좌표 · 폭. 마주 보는 둘을 한 본으로 묶는다."""
    ends = {}
    for r in _rows(sec):
        cells = [c for c in r if c != "#"]
        if len(cells) < 5:
            continue
        des = re.sub(r"\s+", "", cells[0]).upper()
        if not RWY_RE.match(des) or des in ends:
            continue
        txt = "\n".join(cells[1:])
        c = coords(txt)
        if not c:
            continue
        w = None
        m = re.search(r"([\d\s]{3,})\s*[x×]\s*(\d+)", txt)
        if m:
            w = int(m.group(2))
        ends[des] = {"thr": c[0], "w": w}
    rwys, used = [], set()
    for d in sorted(ends):
        if d in used:
            continue
        o = _recip(d)
        if o in ends and o not in used:
            used.update((d, o))
            rwys.append({"id": f"{d}/{o}", "a": ends[d]["thr"], "b": ends[o]["thr"],
                         **({"w": ends[d]["w"]} if ends[d]["w"] else {})})
    return rwys


FREQ_RE = re.compile(r"\b(\d{3}\.\d{1,3})\s*MHz", re.I)


def parse_ad218(sec):
    """서비스별 [호출부호, 주파수…]."""
    out = {}
    last = None
    for r in _rows(sec):
        if r and r[0] == "#":
            continue
        if len(r) < 3:
            continue
        svc = re.sub(r"\s+", " ", r[0]).strip().upper()
        call = re.sub(r"\s+", " ", r[1]).strip()
        fr = FREQ_RE.findall(r[2]) or re.findall(r"\b(1[1-3]\d\.\d{1,3}|[2-3]\d\d\.\d{1,3})\b", r[2])
        if not fr:
            continue
        if not svc and last:
            svc = last
        last = svc
        key = ("TWR" if "TWR" in svc or "TOWER" in svc else "GND" if "GND" in svc or "GROUND" in svc
               else "ATIS" if "ATIS" in svc else "APP" if svc.startswith("APP") or "APPROACH" in svc
               else "DEP" if svc.startswith("DEP") else "VFR" if "VFR" in svc else None)
        if not key:
            continue
        e = out.setdefault(key, {"call": call, "freqs": []})
        if call and not e["call"]:
            e["call"] = call
        for f in fr:
            f = f.rstrip("0").rstrip(".") if "." in f and len(f.split(".")[1]) > 1 else f
            if f not in e["freqs"]:
                e["freqs"].append(f)
    return out


def _vhf_first(fs):
    v = [f for f in fs if 118 <= float(f) < 137]
    u = [f for f in fs if f not in v]
    return v + u


# 앱의 AIRFIELD_INFO 는 '서울APP 119.05, …' 처럼 한글 이름을 붙인다(13-ops.js 가 그 이름으로 찾는다)
KO = {"SEOUL": "서울", "GANGNEUNG": "강릉", "JUNGWON": "중원", "POHANG": "포항", "JEJU": "제주",
      "SACHEON": "사천", "GWANGJU": "광주", "GUNSAN": "군산", "GIMHAE": "김해", "DAEGU": "대구",
      "MUAN": "무안", "YEOSU": "여수", "WONJU": "원주", "YANGYANG": "양양", "ULSAN": "울산",
      "ULJIN": "울진", "CHEONGJU": "청주", "INCHEON": "인천", "GIMPO": "김포", "JEONGSEOK": "정석",
      "OSAN": "오산", "YECHEON": "예천", "HAEMI": "해미", "SOKCHO": "속초"}


def _call_short(call):
    c = re.sub(r"\s*\b(Approach|APP|Tower|TWR|Ground|GND|Departure|Control|Radar)\b.*$", "", call or "", flags=re.I).strip()
    return c


def _ko(name):
    return KO.get((name or "").upper(), name)


def info_set(ad22, freq, rwys):
    """AIRFIELD_INFO 한 줄에 덮어쓸 값. 못 푼 것은 넣지 않는다(앞 값을 지킨다)."""
    s = {}
    if "elev" in ad22:
        s["elev"] = ad22["elev"]
    if rwys:
        s["rwy"] = " / ".join(r["id"].replace("/", "-") for r in rwys)
    if "TWR" in freq:
        s["twr"] = ", ".join(_vhf_first(freq["TWR"]["freqs"]))
    if "GND" in freq:
        s["gnd"] = ", ".join(_vhf_first(freq["GND"]["freqs"]))
    if "APP" in freq:
        nm = _ko(_call_short(freq["APP"]["call"]))
        s["app"] = (f"{nm}APP " if nm else "") + ", ".join(_vhf_first(freq["APP"]["freqs"]))
    if "ATIS" in freq:
        s["atis"] = ", ".join(_vhf_first(freq["ATIS"]["freqs"]))
    return s


# VFR 보고지점 표 — 머리에 'Reporting Point' 가 있거나 바로 앞 글이 VFR 보고지점을 말하는 표
POS_RE = re.compile(r"\bR\s*\d{3}\s*[A-Z]{3}\b|/\s*D\s*\d")    # 'R 299 YAG/D3.4' — VOR 방사선 · 거리


def _norm(t):
    return re.sub(r"\s+", " ", t or "").strip().lower()


def _is_vrp_table(rows, before):
    # 머리 칸이 'Reporting\nPoint' 처럼 줄바꿈으로 나뉜 표도 있다(사천) — 빈칸을 하나로 모아 본다
    head = _norm(" ".join(" ".join(r) for r in rows[:2]))
    if "reporting point" in head:
        return True
    return ("reporting point" in _norm(before)[-300:]) and "coordinates" in head


# 글로 적힌 보고지점(원주) — 'VFR aircraft Report point Coordinates "D" Point : 373225.10N 1275742.73E …'
VRP_TXT_RE = re.compile(r"[\"“]([A-Z]{1,5})[\"”]\s*(?:Point|PT)\s*:\s*(" + COORD_RE.pattern + ")")


def parse_vrp_text(text, icao):
    if not re.search(r"report(?:ing)? point", text or "", re.I):
        return []
    out = []
    for m in VRP_TXT_RE.finditer(text):
        c = coords(m.group(2))
        if c:
            out.append({"id": f"{icao}-{m.group(1)}", "ident": m.group(1), "name": m.group(1), "apt": icao,
                        "lat": c[0][0], "lon": c[0][1]})
    return out


def parse_vrp(bl, icao):
    pts, before = [], ""
    for b in bl:
        if b[0] == "p":
            before = b[1]
            pts += parse_vrp_text(b[1], icao)
            continue
        if b[0] == "h":
            before = b[1]
            continue
        rows = b[1]
        if not _is_vrp_table(rows, before) or not any(coords(" ".join(r)) for r in rows):
            before = ""
            continue
        head = " ".join(" ".join(r) for r in rows[:3]).lower()
        heli = "helicopter" in head and "fixed" in head
        for r in rows:
            if r and r[0] == "#":
                continue
            labels, last = [], None
            for cell in r:
                cs = coords(cell)
                if not cs:
                    t = cell.replace("\n", " ").strip()
                    if t and "reporting point" not in t.lower():
                        labels.append(t)
                    continue
                last = _vrp_from(labels, cs[0], icao)
                pts.append(last)
                labels = []
            # 좌표 뒤에 남은 칸(고도 · 비고)은 그 줄 마지막 지점의 것
            if last and labels:
                alts = [re.sub(r"\s+", " ", t) for t in labels if re.search(r"\bft\b", t, re.I)]
                if last.get("alt"):
                    alts.insert(0, last["alt"])
                if len(alts) == 2 and alts[0] != alts[1] and heli:
                    last["alt"] = f"헬기 {alts[0]} · 고정익 {alts[1]}"
                elif alts:
                    last["alt"] = alts[0] if len(set(alts)) == 1 else " / ".join(alts)
        before = ""
    # 같은 이름 · 자리는 하나만
    seen, out = set(), []
    for p in pts:
        if p and p["id"] not in seen:
            seen.add(p["id"])
            out.append(p)
    return out


def _vrp_from(labels, c, icao):
    ident, name, alt, pos = None, None, None, None
    for t in labels:
        u = t.replace("*", "").strip().strip('"“”\'').strip()
        if re.search(r"\bft\b", u, re.I):
            alt = (alt + " / " if alt else "") + re.sub(r"\s+", " ", u)
        elif POS_RE.search(u):
            pos = re.sub(r"\s+", " ", u)
        elif ident is None and re.fullmatch(r"[A-Z]{1,2}\d?|[A-Z]\d{1,2}", u):
            ident = u
        elif name is None:
            name = re.sub(r"\s+", " ", u)
    if ident is None and name is None:
        return None
    if ident is None:
        ident = name
    p = {"id": f"{icao}-{ident}", "ident": ident, "name": name or ident, "apt": icao,
         "lat": c[0], "lon": c[1]}
    if alt:
        p["alt"] = alt
    if pos:
        p["pos"] = pos
    return p


VRP_MAX_NM = 30


def _nm(a, b):
    """두 점 사이(NM) — 대권."""
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 3440.065 * math.asin(min(1, math.sqrt(h)))


def parse_ad(html, icao):
    bl = blocks(html)
    sec = ad_sections(bl, icao)
    ad22 = parse_ad22(sec.get(2, []))
    rwys = parse_ad212(sec.get(12, []))
    freq = parse_ad218(sec.get(18, []))
    vrp = parse_vrp(bl, icao)
    # 비행장에서 멀리 떨어진 것은 표의 오기다(사천 F 의 경도 128° ↔ 127°) — 넣지 않는다(앱의 내장 값을 지킨다)
    arp = ad22.get("arp")
    if arp:
        far = [p for p in vrp if _nm(arp, (p["lat"], p["lon"])) > VRP_MAX_NM]
        for p in far:
            print(f"  {icao} 보고지점 {p['ident']} 이 비행장에서 {_nm(arp, (p['lat'], p['lon'])):.0f} NM — 오기로 보고 뺀다", file=sys.stderr)
        vrp = [p for p in vrp if p not in far]
    twr = freq.get("TWR")
    if twr:
        unit = (_ko(_call_short(twr["call"])) + " TWR").strip()
        f = _vhf_first(twr["freqs"])[0]
        for p in vrp:
            p.setdefault("unit", unit)
            p.setdefault("freq", f)
    out = {"icao": icao, "ad22": ad22, "rwys": rwys, "freq": freq, "vrp": vrp, "ctr": parse_ad217(sec.get(17, [])),
           "obst": parse_ad210(sec.get(10, []), icao)}
    if icao in FIG_ADS:
        out["fig"] = fig_sig(html)
    return out


# ── ENR 1.2 — P73 VFR 항로 · 한강 회랑 · 수색 ────────────────────────
# 지점 머리글자별 관제 · 교신 기관(ENR 1.2 연락처 표의 값)
ENR12_UNIT = {
    "CP": ("MCRC", "125.3", "P73 VFR 항로"),
    "YP": ("용산 TWR", "126.5", "한강 회랑(용산)"),
    "JP": ("용산 TWR", "126.5", "한강 회랑(노들섬)"),
    "SP": ("MCRC", "125.3", "수색 비행장 구역"),
}
PT_RE = re.compile(r"^(CP|YP|JP|SP)\s*-\s*(\d{1,2})\b")


def parse_enr12(html):
    """[Table 1~4] 의 ID · 지물 · 좌표."""
    out, seen = [], set()
    for b in blocks(html):
        if b[0] != "t":
            continue
        for r in b[1]:
            if not r or r[0] == "#" or len(r) < 3:
                continue
            m = PT_RE.match(r[0].replace("\n", " ").strip())
            if not m:
                continue
            c = coords(" ".join(r[1:]))
            if not c:
                continue
            pid = f"{m.group(1)}-{int(m.group(2))}"
            if pid in seen:
                continue
            seen.add(pid)
            unit, freq, grp = ENR12_UNIT[m.group(1)]
            p = {"id": pid, "ident": pid, "name": re.sub(r"\s+", " ", r[1]).strip(), "grp": grp,
                 "lat": c[0][0], "lon": c[0][1], "unit": unit, "freq": freq}
            alias = re.search(r"\((CP|SP)\s*-\s*(\d+)\)", r[0])
            if alias:
                p["same"] = f"{alias.group(1)}-{int(alias.group(2))}"
            out.append(p)
    return out


# ── ENR 5.5 — 초경량비행장치 비행구역 ────────────────────────────────
UA_RE = re.compile(r"(\*|＊)?\s*\(\s*UA\s*(\d+)\s*\)\s*([^\n]+)")


def _radius_nm(t):
    m = re.search(r"radius of\s*([\d.]+)\s*NM", t, re.I)
    if m:
        return float(m.group(1))
    m = re.search(r"radius of\s*([\d.]+)\s*km", t, re.I)
    if m:
        return float(m.group(1)) / 1.852
    m = re.search(r"radius of\s*([\d.]+)\s*m\b", t, re.I)
    if m:
        return float(m.group(1)) / 1852
    return None


def parse_enr55(html):
    out = []
    for b in blocks(html):
        if b[0] != "t":
            continue
        for r in b[1]:
            if not r or r[0] == "#":
                continue
            m = UA_RE.search(r[0])
            if not m:
                continue
            desc = r[0]
            c = coords(desc)
            if not c:
                continue
            name = re.sub(r"\s+", " ", m.group(3)).strip().title()
            a = {"id": f"UA-{int(m.group(2))}", "name": name,
                 "alt": re.sub(r"\s+", " ", r[1]).strip() if len(r) > 1 else ""}
            a["alt"] = re.sub(r"(\d)\s(\d{3})", r"\1\2", a["alt"])
            if re.search(r"circle", desc, re.I):
                rn = _radius_nm(desc)
                if not rn:
                    continue
                a["circle"] = {"c": c[0], "r": round(rn, 3)}
                a["poly"] = circle_poly(c[0], rn)
            else:
                if len(c) < 3:
                    continue
                a["poly"] = c
            if m.group(1):
                a["uav"] = True            # 무인비행장치 전용(＊)
            ops = re.sub(r"\s+", " ", r[2]).strip() if len(r) > 2 else ""
            note = re.sub(r"\s+", " ", r[3]).strip() if len(r) > 3 else ""
            if ops:
                a["op"] = ops
            if note:
                a["note"] = note
            out.append(a)
    # 번호 차례로
    out.sort(key=lambda a: int(a["id"][3:]))
    return out


# ── 묶기 ──────────────────────────────────────────────────────────────
# ── ENR 5.1 — 금지(P) · 제한(R) · 위험(D) 구역 ────────────────────────────
# 'RK R75 CAPITAL' 머리 줄 → 좌표 줄들('… - to the beginning' 또는 'A circle radius 5NM centered on …') →
# 높이 줄('10 000 AMSL / SFC'). 호(arc) · 국경선을 따르는 곳은 모양을 풀지 않고 높이만 넘긴다(앱 내장 모양을 지킨다).
ENR51_HEAD = re.compile(r"^RK\s*([PRD])\s*(\d+[A-Z]?)\b\s*(.*)$")
ALT_LINE_RE = re.compile(r"^(FL\s*\d+|UNL|\d[\d ,]*\s*(?:ft)?\s*(?:AMSL|AGL|MSL)?)\s*/\s*"
                         r"(GND|SFC|MSL|FL\s*\d+|\d[\d ,]*\s*(?:ft)?\s*(?:AMSL|AGL|MSL)?)\s*$", re.I)
ENR51_GRP = {"P": ("PA_P", "금지구역(P)"), "R": ("RA_R", "제한구역(R)"), "D": ("DA_D", "위험구역(D)")}


def _text_lines(html):
    t = re.sub(r"<(script|style)\b.*?</\1>", " ", strip_deleted(html), flags=re.S | re.I)
    t = re.sub(r"<[^>]+>", "\n", t)
    for a, b in (("&nbsp;", " "), ("&amp;", "&"), ("&lt;", "<"), ("&gt;", ">"), ("&#160;", " ")):
        t = t.replace(a, b)
    out = []
    for ln in (re.sub(r"\s+", " ", x).strip() for x in t.split("\n")):
        if not ln:
            continue
        if out and out[-1] == "FL" and re.match(r"^\d", ln):        # 'FL' · '400/GND' 이 갈라져 온다
            out[-1] = "FL " + ln
        else:
            out.append(ln)
    return out


def _alt_norm(t):
    """'10 000 AMSL / SFC' → '10 000 ft AMSL/SFC' (앱 aspcAltRange 가 읽는 꼴)"""
    def one(x):
        x = re.sub(r"\s+", " ", x.strip())
        x = re.sub(r"^FL\s*(\d+)$", r"FL \1", x, flags=re.I)
        x = re.sub(r"^(\d[\d ,]*?)\s*(AMSL|AGL|MSL)$", r"\1 ft \2", x, flags=re.I)
        x = re.sub(r"^(\d[\d ,]*?)$", r"\1 ft", x)
        return x
    hi, lo = t.split("/", 1)
    return one(hi) + "/" + one(lo)


def parse_enr51(html):
    """→ [{id, grp, name, alt, poly | circle | (모양 없음)}]"""
    L = _text_lines(html)
    heads = [i for i, ln in enumerate(L) if ENR51_HEAD.match(ln)]
    out, seen = [], set()
    for k, i in enumerate(heads):
        typ, num, name = ENR51_HEAD.match(L[i]).groups()
        end = heads[k + 1] if k + 1 < len(heads) else min(len(L), i + 40)
        if not name.strip():
            continue                                   # 'RK R75' 만 있는 머리 — 바로 뒤에 이름 붙은 줄이 온다
        pre, grp = ENR51_GRP[typ]
        aid = pre + num
        if aid in seen:
            continue
        geo, alt = [], None
        for ln in L[i + 1:end]:
            if ALT_LINE_RE.match(ln):
                alt = _alt_norm(ln)
                break
            geo.append(ln)
        if alt is None:
            continue
        g = " ".join(geo)
        nm = " ".join(w if (w.isupper() and len(w) <= 3) else w.title() for w in name.split())    # KCG · ROK 는 그대로
        a = {"id": aid, "grp": grp, "name": f"{typ}{num} {nm}", "alt": alt}
        cs = coords(g)
        if re.search(r"circle", g, re.I) and cs:
            r = re.search(r"radius\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*NM|(\d+(?:\.\d+)?)\s*NM\s*radius", g, re.I)
            if r and len(cs) == 1:
                a["circle"] = {"c": cs[0], "r": float(r.group(1) or r.group(2))}
        elif not re.search(r"\barc\b|along|border|line|coast|excluding|except", g, re.I) and len(cs) >= 3:
            if cs[0] == cs[-1]:
                cs = cs[:-1]
            a["poly"] = cs
        seen.add(aid)
        out.append(a)
    return out


def enr51_deleted(html):
    """이번 판에서 지운 구역 id — 지운 글(AmdtDeleted) 안의 머리 줄에만 있고 남은 글에는 없는 것"""
    gone = set()
    for m in DEL_RE.finditer(html or ""):
        for ln in _text_lines(re.sub(r"\bAmdtDeleted\w*", "", m.group(0))):
            h = ENR51_HEAD.match(ln)
            if h and h.group(3).strip():
                gone.add(ENR51_GRP[h.group(1)][0] + h.group(2))
    return gone - {a["id"] for a in parse_enr51(html)}


def airspace_upd(enr51, gone, ctr_ad, ctr_mil):
    """→ (patches, add, remove) — AIRSPACE_DB 용. 모양(poly · circle)을 넣으면 앱이 다른 쪽 모양을 걷는다(13-dataupd)."""
    patches, add = [], []
    for a in enr51:
        set_ = {"alt": a["alt"]}
        for g in ("poly", "circle"):
            if g in a:
                set_[g] = a[g]
        patches.append({"match": {"id": a["id"]}, "set": set_})
        if "poly" in a or "circle" in a:
            add.append({k: v for k, v in a.items()})
    for icao, alt in ctr_ad.items():
        if icao in CTR_IDS and alt:
            patches.append({"match": {"id": CTR_IDS[icao]}, "set": {"alt": alt}})
    for a in ctr_mil:
        patches.append({"match": {"id": a["id"]}, "set": {"alt": a["alt"], "circle": a["circle"]}})
        add.append(dict(a))
    return patches, add, [{"id": i} for i in sorted(gone)]


# ── 바뀜 감시 — 앱 내장 자료가 표 · 글이 아니라 그림이나 큰 표에서 온 것 ────────────────────
# 그림에서 옮겨 적은 VFR 보고지점(김포 · 김해 · 무안 · 여수 · 정석 · 울진 · 포항 · 원주 이름)과
# 방사선 · 거리로만 적힌 곳(광주 · 서울)은 자동으로 풀 수 없다. 그 비행장 AD 2 의 그림 파일 목록(주소에
# 올린 날이 들어 있다)으로 지문을 만들어, 앱이 내장 때의 지문과 다르면 '다시 확인' 을 띄운다.
# ENR 4.4(픽스 이름 · 좌표 · 지나는 항로)도 같은 방법 — 앱 내장 항로 · 픽스(2026-11-25 대조)와 견준다.
FIG_ADS = ("RKSS", "RKPK", "RKJB", "RKJY", "RKPD", "RKTL", "RKTH", "RKNW", "RKJJ", "RKSM")


def _sig(parts):
    return hashlib.sha1("\n".join(parts).encode("utf-8")).hexdigest()[:12]


# 좌표 없이 방사선 · 거리로만 적힌 보고지점(광주 'A' P.T(Unsu I.C, R 331/2.2 NM)) — 앱이 셈해 둔 근사 위치의 근거
RADIAL_RE = re.compile(r"\bR\s*(\d{3})\s*/\s*([\d.]+)\s*NM\b")


def fig_sig(html):
    h = strip_deleted(html)
    srcs = re.findall(r'<img\b[^>]*class="Graphic"[^>]*src="([^"]+)"|<img\b[^>]*src="([^"]+)"[^>]*class="Graphic"', h)
    imgs = sorted({(a or b).split("/Package/")[-1] for a, b in srcs})
    # 글의 방사선 · 거리도 함께(있을 때만 — 없는 비행장의 지문은 그림 목록 그대로)
    rads = sorted({f"R{m.group(1)}/{m.group(2)}" for m in RADIAL_RE.finditer(" ".join(_text_lines(h)))})
    return _sig(imgs + rads)


def enr44_sig(html):
    rows = []
    for r in (r for b in blocks(html) if b[0] == "t" for r in b[1]):
        if len(r) >= 2 and r[0] != "#":
            c = coords(r[1])
            if c:
                name = re.sub(r"\(.*", "", r[0]).strip()
                rts = ",".join(sorted(x.strip() for x in (r[2] if len(r) > 2 else "").replace("*", "").split(",") if x.strip()))
                rows.append(f"{name} {c[0][0]:.4f} {c[0][1]:.4f} {rts}")
    if len(rows) < 100:
        raise ValueError("픽스 표가 짧다")
    return _sig(sorted(rows))


# ── 장애물 — ENR 5.4(높이 100 m 이상) · AD 2.10(비행장 둘레) ─────────────────
# 앱 AIP_OBST 한 줄: [lat, lon, 꼭대기 ft AMSL|None, 높이 ft AGL|None, 종류, 이름, 등화, 출처('E' | ICAO)]
# 종류는 짧은 글자(앱이 한국어로 바꾼다) — 모르는 것은 영문 그대로.
OBST_KIND = (("wind", "W"), ("chimney", "C"), ("building", "B"), ("crane", "K"), ("communication", "M"),
             ("antenna", "A"), ("pylon", "P"), ("tower line", "P"), ("bridge", "G"), ("tower", "T"), ("mast", "A"), ("pole", "A"))
OBST_CODES = {v for _, v in OBST_KIND}
OBST_NATURAL = re.compile(r"natural|high\s*point|mountain|terrain|hill", re.I)
ENR54_MIN = 500                                   # 이보다 적게 풀리면 표 모양이 바뀐 것 — 바꾸지 않는다
FT_M = 3.28084


def _obst_kind(t):
    t = re.sub(r"\s+", " ", t or "").strip()
    lo = t.lower()
    for k, v in OBST_KIND:
        if k in lo:
            return v
    return t[:30] or "?"


def _obst_lgt(t):
    t = re.sub(r"\s+", "", t or "").upper()
    if "W&R" in t or "R&W" in t:
        return "W&R"
    if t.endswith("/R") or t == "R" or "RED" in t:
        return "R"
    if t.endswith("/W") or t == "W" or "WHITE" in t:
        return "W"
    return "L" if t in ("LGTD", "LIGHTED") else ""


def _num(t):
    t = re.sub(r"[\s,]", "", t or "")
    return int(round(float(t))) if re.fullmatch(r"\d+(\.\d+)?", t) else None


def parse_enr54(html):
    out, seen = [], set()
    for r in (r for b in blocks(html) if b[0] == "t" for r in b[1]):
        if len(r) < 6:
            continue
        c = coords(r[4])
        if not c:
            continue
        e, _, hg = r[5].partition("/")
        em, hm = _num(e), _num(hg)
        top = round(em * FT_M) if em is not None else None
        hgt = round(hm * FT_M) if hm is not None else None
        name = re.sub(r"\s+", " ", f"{r[1]} {r[2]}").strip()
        row = [round(c[0][0], 5), round(c[0][1], 5), top, hgt, _obst_kind(r[3]), name, _obst_lgt(r[6] if len(r) > 6 else ""), "E"]
        k = (row[0], row[1], top)
        if k not in seen:
            seen.add(k)
            out.append(row)
    return out


def parse_ad210(sec, icao):
    """AD 2.10 표 → AIP_OBST 줄들(자연 지형 · 높은 곳은 뺀다 — 지형은 앱이 표고 자료로 본다)."""
    out = []
    for b in sec:
        if b[0] != "t":
            continue
        for r in b[1]:
            for i, cell in enumerate(r):
                c = coords(cell)
                if not c:
                    continue
                nxt = r[i + 1] if i + 1 < len(r) else ""
                prv = r[i - 1] if i > 0 else ""
                if re.search(r"\d\s*ft", nxt):          # [ID, 종류, 자리, 'ELEV ft/HGT ft', 표시, 비고]
                    kind, ev = prv, nxt
                    name = r[i - 2] if i >= 2 and re.fullmatch(r"[A-Z]{4}OB\d+", (r[i - 2] or "").strip()) else ""
                    lgt = r[i + 2] if i + 2 < len(r) else ""
                else:                                    # [활주로, '종류\n표고 ft\n표시', 자리, …]
                    ln = [x.strip() for x in prv.split("\n") if x.strip()]
                    kind = " ".join(x for x in ln if not re.search(r"\d\s*ft", x) and x.upper() not in ("NIL", "LGTD"))[:60]
                    ev = next((x for x in ln if re.search(r"\d\s*ft", x)), "")
                    name, lgt = "", " ".join(ln)
                k = _obst_kind(kind)
                # 자연 지형은 앱이 표고 자료로 본다. 활주로 곁 시설(RVR · GP 쉼터 · 등화 상자)은 지도만 어지럽힌다
                if not ev or OBST_NATURAL.search(kind or "") or k not in OBST_CODES:
                    continue
                fts = re.findall(r"(\d[\d ,]*)\s*ft", ev)
                parts = ev.split("/")
                top = _num(re.sub(r"ft.*", "", parts[0], flags=re.S)) if parts else None
                hgt = _num(re.sub(r"ft.*", "", parts[1], flags=re.S)) if len(parts) > 1 else None
                if top is None and fts:
                    top = _num(fts[0])
                out.append([round(c[0][0], 5), round(c[0][1], 5), top, hgt, k, name.strip(), _obst_lgt(lgt), icao])
    return out


def obst_merge(enr, ads):
    """ENR 5.4 + 비행장 AD 2.10 — 같은 것(100 m 안 · 꼭대기 30 ft 안)은 ENR 쪽만."""
    out = list(enr)
    for row in ads:
        dup = any(abs(o[0] - row[0]) < 0.001 and abs(o[1] - row[1]) < 0.0012 and
                  (o[2] is None or row[2] is None or abs(o[2] - row[2]) <= 30) for o in out)
        if not dup:
            out.append(row)
    return out


# ── 관제권(CTR) — AD 2.17(민간 비행장) · ENR 2.1 1.5.1(군 비행장) ─────────────
# 앱의 관제권 id. 비행장마다 반경 5NM 원(+ 확장 구역) — 높이 · 등급만 고쳐 넣는다(확장 구역 모양은 앱 내장).
CTR_IDS = {"RKSI": "CZ_인천_5", "RKSS": "CZ_김포_5", "RKSM": "CZ_서울_5", "RKJK": "CZ_군산_5", "RKNW": "CZ_원주_5",
           "RKJY": "CZ_여수_5", "RKJB": "CZ_무안_5", "RKJJ": "CZ_광주_5", "RKPU": "CZ_울산_5", "RKNY": "CZ_양양_5",
           "RKPC": "CZ_제주_5", "RKPD": "CZ_정석_5", "RKPK": "CZ_김해_5", "RKPS": "CZ_사천_5", "RKTU": "CZ_청주_5",
           "RKTH": "CZ_포항_5", "RKTN": "CZ_대구_5", "RKTL": "CZ_울진_5"}
MIL_CTR = {"OSAN": ("CZ_오산_5", "오산 (RKSO)"), "SUWON": ("CZ_수원_5", "수원 (RKSW)"), "ICHEON": ("CZ_이천_5", "이천"),
           "PYEONGTAEK": ("CZ_평택_5", "평택"), "MOKPO": ("CZ_목포_5", "목포"), "JINHAE": ("CZ_진해_5", "진해"),
           "NONSAN": ("CZ_논산_5", "논산"), "GANGNEUNG": ("CZ_강릉_5", "강릉 (RKNN)"), "HAEMI": ("CZ_해미_5", "해미(서산) (RKTP)"),
           "JUNGWON": ("CZ_중원_5", "중원 (RKTI)"), "SEONGMU": ("CZ_성무_5", "성무"), "YECHEON": ("CZ_예천_5", "예천 (RKTY)")}
VERT_RE = re.compile(r"(SFC|GND)\s*(?:to|-)\s*(\d[\d ,]*)\s*ft\s*(AGL|AMSL)", re.I)


def _ctr_alt(vert, cls):
    m = VERT_RE.search(vert or "")
    if not m:
        return None
    v = int(re.sub(r"[ ,]", "", m.group(2)))
    return f"SFC~{v:,}ft {m.group(3).upper()}" + (f" · {cls}" if cls else "")


def parse_ad217(sec):
    """AD 2.17 표 → {'alt': 'SFC~3,000ft AGL · B'} (풀지 못하면 빈 것)"""
    txt = " ".join(" ".join(r) for r in _rows(sec)) + " " + " ".join(b[1] for b in sec if b[0] == "p")
    txt = re.sub(r"(\d)\s+(?=\d{3}\b)", r"\1", txt)                 # '3 000' → '3000'
    m = re.search(r"Vertical limits?\s*\*?\s*(.*?)(?:\d\s+)?Airspace classification\s*(?:Class\s*)?([A-G])\b", txt, re.I | re.S)
    if not m:
        return {}
    a = _ctr_alt(m.group(1), m.group(2).upper())
    return {"alt": a} if a else {}


def parse_enr21_ctr(html):
    """ENR 2.1 1.5.1 군 비행장 관제권 → [{id, grp, name, alt, circle}]"""
    t = " ".join(_text_lines(html))
    i = t.find("CONTROL ZONE(CTR) OF MILITARY BASE")
    if i < 0:
        return []
    blk = t[i:i + 8000]
    out = []
    for m in re.finditer(r"\b([A-Z]+) CONTROL ZONE A circle (\d+(?:\.\d+)?) NM radius centered at (\S+N \S+E)(.*?)"
                         r"(SFC|GND) - (\d[\d ]*) ft (AGL|AMSL) Class ([A-G])", blk):
        key = m.group(1)
        if key not in MIL_CTR:
            continue
        c = coords(m.group(3))
        if not c:
            continue
        aid, nm = MIL_CTR[key]
        v = int(m.group(6).replace(" ", ""))
        out.append({"id": aid, "grp": "관제권", "name": f"{nm} {int(float(m.group(2)))}NM",
                    "alt": f"SFC~{v:,}ft {m.group(7)} · {m.group(8)}", "circle": {"c": c[0], "r": float(m.group(2))}})
    return out


def build(eff, nxt, ads, enr12, enr55, now, aspc=None, obst=None):
    patches = {"AIRFIELD_INFO": [], "RUNWAYS": [], "VFR_POINTS": [], "AIRSPACE_DB": []}
    add = {"VFR_POINTS": [], "AIRSPACE_DB": []}
    remove = {}
    vrps = []
    for a in ads:
        icao = a["icao"]
        s = info_set(a["ad22"], a["freq"], a["rwys"])
        if s:
            patches["AIRFIELD_INFO"].append({"match": {"code": icao[2:]}, "set": s})
        rs = {}
        if a["rwys"]:
            rs["rwys"] = a["rwys"]
        if "elev" in a["ad22"]:
            rs["elev"] = a["ad22"]["elev"]
        if rs:
            patches["RUNWAYS"].append({"match": {"apt": icao}, "set": rs})
        vrps += a["vrp"]
    vrps += enr12
    # 이미 있는 지점은 고치고(patches), 없는 것은 더한다(add) — 앱이 둘 다 같은 id 로 맞춘다
    # 이름 없이 글자만 있는 것(원주 "D" Point)은 이름을 덮지 않는다 — 앱 내장 자료의 지물 이름을 지킨다
    for p in vrps:
        patches["VFR_POINTS"].append({"match": {"id": p["id"]},
                                      "set": {k: v for k, v in p.items()
                                              if k != "id" and not (k == "name" and v == p.get("ident"))}})
        add["VFR_POINTS"].append(p)
    # 공역 — ENR 5.1 금지 · 제한 · 위험 구역, 관제권(AD 2.17 · ENR 2.1)
    if aspc:
        ctr_ad = {a["icao"]: (a.get("ctr") or {}).get("alt") for a in ads}
        pa, ad, rm = airspace_upd(aspc.get("enr51") or [], aspc.get("gone") or set(), ctr_ad, aspc.get("mil") or [])
        patches["AIRSPACE_DB"] = pa
        add["AIRSPACE_DB"] = ad
        if rm:
            remove["AIRSPACE_DB"] = rm
    out = {
        "format": 1, "published": eff, "generated": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "aim.koca.go.kr eAIP", "airac": {"eff": eff, "next": nxt},
        "note": "eAIP 자동 수집(scripts/aip_scrape.py) — 비행 전 AIP 최신판으로 확인하십시오.",
        "asOf": {}, "patches": {k: v for k, v in patches.items() if v},
        "add": {k: v for k, v in add.items() if v}, "remove": remove, "replace": {},
    }
    if patches["AIRFIELD_INFO"]:
        out["asOf"]["airfield-info"] = eff
    if patches["RUNWAYS"]:
        out["asOf"]["runways"] = eff
    if vrps:
        out["asOf"]["vfr-points"] = eff
    if aspc and aspc.get("enr51"):
        out["asOf"]["airspace"] = eff
    watch = {}
    figs = {a["icao"]: a["fig"] for a in ads if a.get("fig")}
    if figs:
        watch["fig"] = figs
    if aspc is not None and aspc.get("enr44"):
        watch["enr44"] = aspc["enr44"]
    if watch:
        out["watch"] = watch
    if enr55:
        out["replace"]["UA_AREAS"] = enr55
        out["asOf"]["ua-areas"] = eff
    # 장애물 — ENR 5.4 를 제대로 읽었을 때만 통째로 바꾼다(AD 2.10 만으로 바꾸면 항로 장애물이 사라진다)
    if obst and len(obst) >= ENR54_MIN:
        out["replace"]["AIP_OBST"] = obst_merge(obst, [r for a in ads for r in a.get("obst") or []])
        out["asOf"]["aip-obst"] = eff
    return out


def scrape(cli, today, prev=None):
    hist = cli.get(f"{ROOT}/history-en-GB.html")
    eff, nxt = pick_airac(hist, today)
    if not eff:
        raise RuntimeError("판 목록에서 발효한 AIRAC 을 찾지 못했다")
    if prev and prev.get("published") == eff:
        try:
            g = dt.datetime.strptime(prev.get("generated", ""), "%Y-%m-%dT%H:%M:%SZ").date()
            if (today - g).days < FRESH_DAYS:
                return None, eff
        except ValueError:
            pass
    base = f"{ROOT}/{eff}-AIRAC/html/eAIP"
    ads_list = menu_aerodromes(cli.get(f"{base}/KR-menu-en-GB.html"))
    ads, st_ad = [], []
    for icao in ads_list:
        try:
            ads.append(parse_ad(cli.get(f"{base}/KR-AD-2.{icao}-en-GB.html"), icao))
        except Exception as e:  # noqa: BLE001
            st_ad.append(f"{icao}:{type(e).__name__}")
    status = {"ad": f"ok {len(ads)}/{len(ads_list)}" + (f" ({', '.join(st_ad)})" if st_ad else "")}
    try:
        enr12 = parse_enr12(cli.get(f"{base}/KR-ENR-1.2-en-GB.html"))
        status["enr12"] = f"ok {len(enr12)}"
    except Exception as e:  # noqa: BLE001
        enr12, status["enr12"] = [], f"fail {type(e).__name__}"
    try:
        enr55 = parse_enr55(cli.get(f"{base}/KR-ENR-5.5-en-GB.html"))
        status["enr55"] = f"ok {len(enr55)}"
    except Exception as e:  # noqa: BLE001
        enr55, status["enr55"] = [], f"fail {type(e).__name__}"
    aspc = {}
    try:
        h51 = cli.get(f"{base}/KR-ENR-5.1-en-GB.html")
        aspc["enr51"], aspc["gone"] = parse_enr51(h51), enr51_deleted(h51)
        status["enr51"] = f"ok {len(aspc['enr51'])}" + (f" (지움 {len(aspc['gone'])})" if aspc["gone"] else "")
        if len(aspc["enr51"]) < 30:                     # 표를 못 읽은 판 — 지우기 · 고치기를 하지 않는다
            aspc, status["enr51"] = {}, status["enr51"] + " — 적어서 쓰지 않음"
    except Exception as e:  # noqa: BLE001
        status["enr51"] = f"fail {type(e).__name__}"
    enr44 = None
    try:
        enr44 = enr44_sig(cli.get(f"{base}/KR-ENR-4.4-en-GB.html"))
        status["enr44"] = "ok"
    except Exception as e:  # noqa: BLE001
        status["enr44"] = f"fail {type(e).__name__}"
    try:
        mil = parse_enr21_ctr(cli.get(f"{base}/KR-ENR-2.1-en-GB.html"))
        if aspc:
            aspc["mil"] = mil
        status["enr21"] = f"ok {len(mil)}"
    except Exception as e:  # noqa: BLE001
        status["enr21"] = f"fail {type(e).__name__}"
    if enr44:
        aspc["enr44"] = enr44
    obst = None
    try:
        obst = parse_enr54(cli.get(f"{base}/KR-ENR-5.4-en-GB.html"))
        status["enr54"] = f"ok {len(obst)}" + ("" if len(obst) >= ENR54_MIN else " — 적어서 쓰지 않음")
    except Exception as e:  # noqa: BLE001
        status["enr54"] = f"fail {type(e).__name__}"
    out = build(eff, nxt, ads, enr12, enr55, dt.datetime.now(dt.timezone.utc), aspc, obst)
    status["requests"] = cli.n
    out["status"] = status
    return out, eff


def good_enough(d):
    """올려도 되는가 — 비행장 절반 이상 · UA 10곳 이상을 풀었을 때만."""
    try:
        ad = re.match(r"ok (\d+)/(\d+)", d["status"]["ad"])
        n_ad, n_all = int(ad.group(1)), int(ad.group(2))
        return (n_all >= 5 and n_ad * 2 >= n_all
                and len(d["patches"].get("AIRFIELD_INFO", [])) * 2 >= n_all
                and len(d.get("replace", {}).get("UA_AREAS", [])) >= 10)
    except Exception:  # noqa: BLE001
        return False


def main(argv):
    prev = None
    if len(argv) > 2 and argv[1] == "--prev":
        try:
            with open(argv[2], encoding="utf-8") as f:
                prev = json.load(f)
        except Exception:  # noqa: BLE001
            prev = None
    today = dt.datetime.now(dt.timezone.utc).date()
    out, eff = scrape(Client(), today, prev)
    if out is None:
        print(f"AIRAC {eff} — 앞 자료가 같은 판이고 새것이다. 받지 않는다.", file=sys.stderr)
        return 3
    json.dump(out, sys.stdout, ensure_ascii=False, separators=(",", ":"))
    return 0 if good_enough(out) else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
