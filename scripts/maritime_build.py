#!/usr/bin/env python3
"""해상 경계선 자료 만들기 → js/data/maritime.js

자료가 자주 바뀌지 않아 수집기(Actions)로 돌리지 않고, 바뀔 때 손으로 돌려 자료 파일을 올린다.

출처
· 영해 및 접속수역법 시행령(대통령령 제17803호, 2002-12-18) — UN DOALOS 영문본
  [표 1] 직선기선 기점 23곳(세계측지계) · [표 2] 대한해협 영해 바깥 한계(3해리)
· Marine Regions(Flanders Marine Institute) Maritime Boundaries v12 — CC BY 4.0
  eez_12nm · eez_24nm · eez_internal_waters(우리나라) · eez_boundaries(1974 한일 대륙붕 북부 경계 · 남부 공동개발구역)
  ※ Marine Regions 는 대한해협 3해리를 따르지 않고(12해리로 그림), 독도를 넣지 않았다 — 아래에서 고친다.

만드는 것(MARITIME)
· base  — 직선기선 기점 [번호, 이름, 영문, 위도, 경도]
· ts    — 영해 바깥 한계: lines(그릴 선) · rings(영해 띠 — 기선 ~ 12해리, 땅 · 내수는 빠진다)
· cz    — 접속수역 바깥 한계(24해리): lines · rings(접속수역 띠 — 12 ~ 24해리, 대한해협은 3해리 밖부터)
· iw    — 내수(기선 안쪽 바다) 바깥 고리 — 구역 가르기에만(그리지 않는다). 경기만은 Marine Regions 가 내수로 둔다
· kj74  — 한일 대륙붕 북부 경계(1974 협정) 선, jdz — 한일 남부 대륙붕 공동개발구역 테두리
좌표 줄은 구글 폴리라인 부호(1e-5°)로 줄여 담는다(앱: 32-maritime.js 가 푼다).

  python3 scripts/maritime_build.py            받아서 쓰기
  python3 scripts/maritime_build.py --cache D  D 에 받아 둔 것을 쓰기(없으면 받아서 D 에 둔다)
"""
import json
import math
import os
import sys
import urllib.request
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'js', 'data', 'maritime.js')
WFS = ('https://geo.vliz.be/geoserver/MarineRegions/wfs?service=WFS&version=1.0.0&request=GetFeature'
       '&outputFormat=application/json&typeName=MarineRegions:{layer}&cql_filter={flt}')
LAYERS = {
    'eez_12nm': "iso_ter1='KOR'",
    'eez_24nm': "iso_ter1='KOR'",
    'eez_internal_waters': "iso_ter1='KOR'",
    'eez_boundaries': "territory1='South Korea' OR territory2='South Korea'",
}

# [표 1] 직선기선 기점(세계측지계) — 도 · 분 · 초
BASE = [
    (1, '달만갑', 'Dalman Gap', (36, 6, 20), (129, 26, 0)),
    (2, '호미곶', 'Homi Got', (36, 5, 29), (129, 33, 28)),
    (3, '화암추', 'Hwaam Chu', (35, 28, 17), (129, 24, 40)),
    (4, '범월갑', 'Beomwol Gap', (35, 25, 56), (129, 22, 8)),
    (5, '1.5미터암', '1.5 metre Am', (35, 10, 9), (129, 13, 3)),
    (6, '생도', 'Saeng Do', (35, 2, 13), (129, 5, 35)),
    (7, '홍도', 'Hong Do', (34, 32, 5), (128, 43, 59)),
    (8, '간여암', 'Ganyeo Am', (34, 17, 16), (127, 51, 18)),
    (9, '하백도', 'Habaek Do', (34, 1, 42), (127, 36, 33)),
    (10, '거문도', 'Geomun Do', (34, 0, 17), (127, 19, 28)),
    (11, '여서도', 'Yeoseo Do', (33, 58, 6), (126, 55, 26)),
    (12, '장수도', 'Jangsu Do', (33, 55, 4), (126, 38, 16)),
    (13, '절명서', 'Jeolmyeong Seo', (33, 52, 1), (126, 18, 44)),
    (14, '소흑산도', 'Soheuksan Do', (34, 2, 49), (125, 7, 22)),
    (15, '소국흘도', 'Sogukheul Do', (34, 7, 7), (125, 4, 35)),
    (16, '홍도', 'Hong Do', (34, 40, 29), (125, 10, 22)),
    (17, '고서', 'Go Seo', (34, 43, 15), (125, 11, 17)),
    (18, '횡도', 'Hoeng Do', (35, 20, 12), (125, 59, 5)),
    (19, '상왕등도', 'Sangwangdeung Do', (35, 39, 36), (126, 6, 1)),
    (20, '직도', 'Jik Do', (35, 53, 22), (126, 4, 1)),
    (21, '어청도', 'Eocheong Do', (36, 7, 16), (125, 58, 3)),
    (22, '서격렬비도', 'Seogyeokryeolbi Do', (36, 36, 47), (125, 32, 29)),
    (23, '소령도', 'Soryeong Do', (36, 58, 56), (125, 44, 58)),
]
# 직선기선은 1-2(영일만) · 3-4(울산만) · 5-…-13(남해) · 13-14 · 14-…-23(서해)로 잇는다(Marine Regions 직선기선과 같다)
BASE_RUNS = [(1, 2), (3, 4), (5, 23)]
# 독도(동도 · 서도) — 저조선 자료가 없어 두 섬의 가운데에서 반지름 + 0.25해리로 근사
DOKDO = (37.24135, 131.86930)
DOKDO_PAD_NM = 0.25

R_NM = 3440.065


def dms(t):
    return t[0] + t[1] / 60 + t[2] / 3600


def fetch(cache):
    out = {}
    for layer, flt in LAYERS.items():
        p = cache and os.path.join(cache, layer + '.json')
        if p and os.path.exists(p):
            out[layer] = json.load(open(p, encoding='utf-8'))
            continue
        url = WFS.format(layer=layer, flt=urllib.request.quote(flt, safe="='"))
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'skycompass-maritime-build'}), timeout=180) as r:
            data = json.load(r)
        if p:
            os.makedirs(cache, exist_ok=True)
            json.dump(data, open(p, 'w', encoding='utf-8'))
        out[layer] = data
    return out


# ── 평면 셈(작은 범위) — 경도 · 위도 ↔ 해리 ───────────────────────────
class Plane:
    def __init__(self, lat0, lon0):
        self.lat0, self.lon0, self.k = lat0, lon0, math.cos(math.radians(lat0))

    def xy(self, ll):
        return ((ll[1] - self.lon0) * 60 * self.k, (ll[0] - self.lat0) * 60)

    def ll(self, p):
        return (self.lat0 + p[1] / 60, self.lon0 + p[0] / 60 / self.k)


def dest(ll, brg, dist_nm):
    la, lo, b, d = math.radians(ll[0]), math.radians(ll[1]), math.radians(brg), dist_nm / R_NM
    la2 = math.asin(math.sin(la) * math.cos(d) + math.cos(la) * math.sin(d) * math.cos(b))
    lo2 = lo + math.atan2(math.sin(b) * math.sin(d) * math.cos(la), math.cos(d) - math.sin(la) * math.sin(la2))
    return (math.degrees(la2), math.degrees(lo2))


def gc_nm(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R_NM * math.asin(min(1, math.sqrt(h)))


def bearing(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    y = math.sin(lo2 - lo1) * math.cos(la2)
    x = math.cos(la1) * math.sin(la2) - math.sin(la1) * math.cos(la2) * math.cos(lo2 - lo1)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


# ── 다각형 → 테두리 · 공유 변 ──────────────────────────────────────────
def polys(fc):
    for f in fc['features']:
        g = f['geometry']
        for poly in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]):
            yield [[(p[1], p[0]) for p in ring] for ring in poly]          # (위도, 경도)


def key(p):
    return (round(p[0], 7), round(p[1], 7))


def edge_set(rings):
    s = set()
    for r in rings:
        for a, b in zip(r, r[1:]):
            s.add(frozenset((key(a), key(b))))
    return s


def chains(edges):
    """변 모음 → 이어진 줄들"""
    adj = {}
    for e in edges:
        a, b = tuple(e)
        adj.setdefault(a, []).append(b)
        adj.setdefault(b, []).append(a)
    seen, out = set(), []

    def walk(start):
        line = [start]
        cur, prev = start, None
        while True:
            nxt = [n for n in adj[cur] if frozenset((cur, n)) not in seen]
            if not nxt:
                return line
            n = nxt[0]
            seen.add(frozenset((cur, n)))
            line.append(n)
            prev, cur = cur, n

    for p in [p for p in adj if len(adj[p]) != 2] + list(adj):          # 끝점부터, 남은 고리는 아무 데서나
        while any(frozenset((p, n)) not in seen for n in adj[p]):
            out.append(walk(p))
    return out


def seg_dist(p, a, b):
    ax, ay, bx, by, px, py = a[0], a[1], b[0], b[1], p[0], p[1]
    dx, dy = bx - ax, by - ay
    t = 0 if dx == dy == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def near_lines(p, lines_xy, tol):
    return any(seg_dist(p, a, b) < tol for line in lines_xy for a, b in zip(line, line[1:])
               if min(a[0], b[0]) - tol <= p[0] <= max(a[0], b[0]) + tol and min(a[1], b[1]) - tol <= p[1] <= max(a[1], b[1]) + tol)


def seg_x(p, r, a, b):
    """반직선 p + t·r 과 선분 a-b 가 만나는 t(없으면 None)"""
    sx, sy = b[0] - a[0], b[1] - a[1]
    den = r[0] * sy - r[1] * sx
    if abs(den) < 1e-12:
        return None
    qx, qy = a[0] - p[0], a[1] - p[1]
    t = (qx * sy - qy * sx) / den
    u = (qx * r[1] - qy * r[0]) / den
    return (t, u) if t > 1e-9 and -1e-9 <= u <= 1 + 1e-9 else None


def ray_hit(pl, origin, brg, line):
    """평면에서 origin 으로부터 brg 방향 반직선이 line(위경도 줄)과 처음 만나는 (변 번호, 그 점)"""
    o = pl.xy(origin)
    r = (math.sin(math.radians(brg)), math.cos(math.radians(brg)))
    best = None
    for i, (a, b) in enumerate(zip(line, line[1:])):
        h = seg_x(o, r, pl.xy(a), pl.xy(b))
        if h and (best is None or h[0] < best[0]):
            best = (h[0], i, pl.ll((o[0] + r[0] * h[0], o[1] + r[1] * h[0])))
    return best and (best[1], best[2])


def strait_parts():
    """[표 2] — 기점 5 · 6 · 7 을 잇는 직선기선에서 3해리 바깥선과 그 양 끝(93° · 172° 로 12해리 선까지 갈 반직선의 시작)"""
    b5, b6, b7 = [(dms(b[3]), dms(b[4])) for b in BASE[4:7]]
    pl = Plane(b6[0], b6[1])
    a3, c3 = dest(b5, 127, 3), dest(b7, 120, 3)
    # 3해리 바깥선 — 두 직선기선을 바다 쪽(왼쪽, 방위 −90°)으로 3해리 옮긴 두 선이 만나는 곳
    b56, b67 = bearing(b5, b6), bearing(b6, b7)
    p1, q1 = pl.xy(dest(b5, b56 - 90, 3)), pl.xy(dest(b6, b56 - 90, 3))
    p2, q2 = pl.xy(dest(b6, b67 - 90, 3)), pl.xy(dest(b7, b67 - 90, 3))
    d1, d2 = (q1[0] - p1[0], q1[1] - p1[1]), (q2[0] - p2[0], q2[1] - p2[1])
    den = d1[0] * d2[1] - d1[1] * d2[0]
    mid = []
    if abs(den) > 1e-12:
        t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / den
        mid = [pl.ll((p1[0] + d1[0] * t, p1[1] + d1[1] * t))]
    return pl, b6, a3, mid, c3


def korea_strait_ring(ring):
    """고리(안쪽인지 셀 테두리) — 두 반직선이 만나는 곳 사이의 해협 쪽(짧은 쪽)을 3해리 선으로 바꾼다"""
    pl, b6, a3, mid, c3 = strait_parts()
    ha, hc = ray_hit(pl, a3, 93, ring), ray_hit(pl, c3, 172, ring)
    if not ha or not hc:
        return None
    (ia, xa), (ic, xc) = ha, hc
    new3 = [xa, a3] + mid + [c3, xc]
    lo_, hi_ = sorted((ia, ic))
    seq = new3 if ia < ic else new3[::-1]                               # seq[0] 은 lo_ 변 위의 교점
    between = ring[lo_ + 1:hi_ + 1]
    wrap = ring[hi_ + 1:-1] + ring[:lo_ + 1]
    # 돌려주는 것: (바뀐 고리, 3해리 선과 원래 12해리 선 사이 — 이제 접속수역인 곳)
    if len(between) <= len(wrap):                                       # 짧은 쪽이 해협 쪽
        gap = [seq[0]] + between + [seq[-1]] + seq[::-1][1:]
        return ring[:lo_ + 1] + seq + ring[hi_ + 1:], gap
    gap = [seq[-1]] + wrap + [seq[0]] + seq[1:]
    return [seq[0]] + between + [seq[-1]] + seq[::-1][1:], gap


def korea_strait_lines(lines):
    """그릴 선 — 12해리 선이 해협에서 여러 조각이라, 93° 가 닿는 조각과 172° 가 닿는 조각을 3해리 선으로 잇고
    그 사이(해협 안) 조각은 뺀다"""
    pl, b6, a3, mid, c3 = strait_parts()
    A = next(((i, h) for i, ln in enumerate(lines) for h in [ray_hit(pl, a3, 93, ln)] if h), None)
    C = next(((i, h) for i, ln in enumerate(lines) for h in [ray_hit(pl, c3, 172, ln)] if h), None)
    if not A or not C:
        return None
    avg = lambda pts: sum(gc_nm(p, b6) for p in pts) / max(1, len(pts))

    def keep(ln, i, x):                                                 # 교점에서 해협에서 먼 쪽 → 교점으로 끝나게
        head, tail = ln[:i + 1], ln[i + 1:]
        return head + [x] if avg(head) >= avg(tail) else ([x] + tail)[::-1]
    (ai, (ia, xa)), (ci, (ic, xc)) = A, C
    a_part = keep(lines[ai], ia, xa)
    c_part = keep(lines[ci], ic, xc)[::-1]                              # 교점에서 시작
    joined = a_part + [a3] + mid + [c3] + c_part
    rest = [ln for k, ln in enumerate(lines) if k not in (ai, ci) and not all(gc_nm(p, b6) < 20 for p in ln)]
    return [joined] + rest


def circle(center, r_nm, step=3):
    pts = [dest(center, a, r_nm) for a in range(0, 360, step)]
    return pts + [pts[0]]


def inside(p, ring):
    y, x, c = p[0], p[1], False
    for (y1, x1), (y2, x2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def dp(pts, tol_deg):
    """더글러스-포이커"""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        a, b = pts[i], pts[j]
        k = math.cos(math.radians(a[0]))
        A, B = (a[1] * k, a[0]), (b[1] * k, b[0])
        best, bi = -1, -1
        for m in range(i + 1, j):
            d = seg_dist((pts[m][1] * k, pts[m][0]), A, B)
            if d > best:
                best, bi = d, m
        if best > tol_deg:
            keep[bi] = True
            stack += [(i, bi), (bi, j)]
    return [p for p, f in zip(pts, keep) if f]


def enc(pts):
    """구글 폴리라인 부호(1e-5)"""
    out, pla, plo = [], 0, 0
    for la, lo in pts:
        ila, ilo = round(la * 1e5), round(lo * 1e5)
        for v in (ila - pla, ilo - plo):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1f)) + 63))
                v >>= 5
            out.append(chr(v + 63))
        pla, plo = ila, ilo
    return ''.join(out)


def split_keep(line, keep):
    out, cur = [], []
    for p in line:
        if keep(p):
            cur.append(p)
        elif cur:
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return [c for c in out if len(c) > 1]


def build(cache=None):
    d = fetch(cache)
    p12, p24 = list(polys(d['eez_12nm'])), list(polys(d['eez_24nm']))
    r12 = [r for p in p12 for r in p]
    r24 = [r for p in p24 for r in p]
    s12, s24 = edge_set(r12), edge_set(r24)
    bnd = d['eez_boundaries']['features']
    lateral = [[(q[1], q[0]) for q in ln] for f in bnd if f['properties']['line_type'] != 'Straight baseline'
               for ln in f['geometry']['coordinates']]

    # 영해 — 12해리 선 = 12해리 띠와 24해리 띠가 함께 쓰는 변, 테두리 = 12해리 띠의 바깥 고리
    ts_lines = chains(s12 & s24)
    ts_rings = [p[0] for p in p12]
    ks = korea_strait_lines(ts_lines)
    if not ks:
        raise SystemExit('대한해협 3해리 선을 12해리 선에 잇지 못했습니다')
    ts_lines = ks
    strait_gap = None
    for i, rg in enumerate(ts_rings):
        k = korea_strait_ring(rg)
        if k:
            ts_rings[i], strait_gap = k
            break
    else:
        raise SystemExit('대한해협 3해리 선을 영해 테두리에 잇지 못했습니다')

    # 접속수역 — 24해리 띠의 바깥 고리에서 12해리 띠와 함께 쓰는 변 · 이웃 나라 경계를 따라가는 변을 뺀다
    pl = Plane(35.5, 128.0)
    lat_xy = [[pl.xy(p) for p in ln] for ln in lateral]
    outer24 = edge_set([p[0] for p in p24]) - s12
    cz_edges = set()
    for e in outer24:
        a, b = tuple(e)
        m = pl.xy(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2))
        if not near_lines(m, lat_xy, 0.05):
            cz_edges.add(e)
    cz_lines = chains(cz_edges)
    cz_rings = [p[0] for p in p24] + [strait_gap]                    # 대한해협 3해리 밖 ~ 원래 12해리 선 = 접속수역

    # 독도 — 12 · 24 해리(근사). 24해리는 울릉도 쪽 24해리와 겹치는 곳을 한 번만 그린다
    dk12, dk24 = circle(DOKDO, 12 + DOKDO_PAD_NM), circle(DOKDO, 24 + DOKDO_PAD_NM)
    ts_lines.append(dk12)
    ts_rings.append(dk12)
    cz_lines = [c for ln in cz_lines for c in split_keep(ln, lambda p: gc_nm(p, DOKDO) > 24 + DOKDO_PAD_NM)]
    cz_lines += split_keep(dk24, lambda p: not any(inside(p, r) for r in cz_rings))
    cz_rings.append(dk24)

    kj74 = [[(q[1], q[0]) for q in ln] for f in bnd if f['properties']['line_type'] == 'Treaty' for ln in f['geometry']['coordinates']]
    jdz = [[(q[1], q[0]) for q in ln] for f in bnd if f['properties']['line_type'] == 'Joint regime' for ln in f['geometry']['coordinates']]

    tol = 0.00008                                                        # 약 9 m
    E = lambda ls, t=tol: [enc(dp(l, t)) for l in ls if len(l) > 1]
    data = {
        'ver': 'Marine Regions v12 · 시행령 2002',
        'made': date.today().isoformat(),
        'base': [[n, ko, en, round(dms(la), 6), round(dms(lo), 6)] for n, ko, en, la, lo in BASE],
        'baseRuns': BASE_RUNS,
        'ts': {'lines': E(ts_lines), 'rings': E(ts_rings, 0.0002)},
        'cz': {'lines': E(cz_lines), 'rings': E(cz_rings, 0.0002)},
        'iw': E([p[0] for p in polys(d['eez_internal_waters']) if len(p[0]) > 40], 0.002),
        'kj74': E(kj74), 'jdz': E(jdz),
        'dokdo': [round(DOKDO[0], 5), round(DOKDO[1], 5)],
    }
    return data


HEAD = """// ─────────────────────────────────────────────────────────────────────────
// data/maritime.js — 해상 경계선(영해 · 접속수역 · 직선기선 · 한일 대륙붕 경계)
//
// scripts/maritime_build.py 가 만든 파일 — 고치려면 그 스크립트를 고쳐 다시 만든다.
// 출처: 영해 및 접속수역법 시행령(2002-12-18 개정) [표 1] 직선기선 기점 · [표 2] 대한해협 3해리,
//       Marine Regions(Flanders Marine Institute) Maritime Boundaries v12 — CC BY 4.0
//       (대한해협 3해리 · 독도는 Marine Regions 에 없어 시행령 · 섬 위치로 셈해 넣었다 — 독도는 근사)
// 좌표 줄은 구글 폴리라인 부호(1e-5°) — js/32-maritime.js 의 _mtDec 가 푼다.
//   base   [번호, 이름, 영문, 위도, 경도] — 직선기선 기점(세계측지계)
//   ts/cz  영해 · 접속수역 — lines 바깥 한계(그릴 선), rings 그 띠(영해: 기선~12해리 · 접속수역: 12~24해리,
//          땅 · 내수는 어느 띠에도 들지 않는다 — 독도 원은 24해리 원이 12해리 원을 품으니 영해를 먼저 센다)
//   iw     내수(기선 안쪽 바다) 바깥 고리 — 구역 가르기에만(경기만은 Marine Regions 가 내수로 둔다)
//   kj74   한일 대륙붕 북부 경계(1974 협정) · jdz 남부 공동개발구역 테두리
// ※ 항해 · 단속 판단은 국립해양조사원 해도가 우선이다(참고용).
// ─────────────────────────────────────────────────────────────────────────
"""


def main():
    cache = sys.argv[sys.argv.index('--cache') + 1] if '--cache' in sys.argv else None
    data = build(cache)
    body = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(HEAD + 'const MARITIME = ' + body + ';\n')
    n = lambda k: sum(len(s) for s in data[k]['lines'])
    print(f'{os.path.relpath(OUT, ROOT)} — {os.path.getsize(OUT) // 1024} KB · 영해 선 {len(data["ts"]["lines"])}줄 · 접속수역 선 {len(data["cz"]["lines"])}줄 · 부호 {n("ts") + n("cz")}자')


if __name__ == '__main__':
    main()
