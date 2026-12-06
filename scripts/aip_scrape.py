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
  를 풀어 aip.json 한 장으로 만든다. 앱(js/13-dataupd.js)이 그것을
  raw.githubusercontent.com(CORS 허용)에서 받아 내장 자료 위에 덧씌운다 —
  data/updates.json 과 같은 형식(patches · add · remove · replace · asOf)이다.

어느 판을 받는가
  /eaipPub/Package/history-en-GB.html 에 판 목록(YYYY-MM-DD-AIRAC)이 있다. 오늘(UTC)
  이전에 발효한 것 중 가장 새것을 받는다. 다음 판 날짜도 함께 적는다.

사이트 부담
  앞 자료(--prev)가 같은 판이고 7일 안에 만든 것이면 판 목록 한 번만 보고 끝낸다
  (종료 코드 3 — '바뀐 것 없음'). 새 판이면 약 22번(목차 1 · AD 2 19곳 · ENR 2) 받는다.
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


def blocks(html):
    p = _Blocks()
    p.feed(html)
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
    return {"icao": icao, "ad22": ad22, "rwys": rwys, "freq": freq, "vrp": vrp}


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
def build(eff, nxt, ads, enr12, enr55, now):
    patches = {"AIRFIELD_INFO": [], "RUNWAYS": [], "VFR_POINTS": []}
    add = {"VFR_POINTS": []}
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
    out = {
        "format": 1, "published": eff, "generated": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "aim.koca.go.kr eAIP", "airac": {"eff": eff, "next": nxt},
        "note": "eAIP 자동 수집(scripts/aip_scrape.py) — 비행 전 AIP 최신판으로 확인하십시오.",
        "asOf": {}, "patches": {k: v for k, v in patches.items() if v},
        "add": {k: v for k, v in add.items() if v}, "remove": {}, "replace": {},
    }
    if patches["AIRFIELD_INFO"]:
        out["asOf"]["airfield-info"] = eff
    if patches["RUNWAYS"]:
        out["asOf"]["runways"] = eff
    if vrps:
        out["asOf"]["vfr-points"] = eff
    if enr55:
        out["replace"]["UA_AREAS"] = enr55
        out["asOf"]["ua-areas"] = eff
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
    out = build(eff, nxt, ads, enr12, enr55, dt.datetime.now(dt.timezone.utc))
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
