#!/usr/bin/env python3
"""scripts/notam_scrape.py 단위 검사 — 사이트를 부르지 않는다.

tests/fixtures/notam/ 의 list.json · shapes.kml 은 AIM(aim.koca.go.kr)에서 실제로
받은 응답 일부다(2026-12-01, 14건). 돌리기:  python3 -m unittest scripts/test_notam_scrape.py
"""
import datetime as dt
import json
import math
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import notam_scrape as ns  # noqa: E402

FIX = HERE.parent / "tests" / "fixtures" / "notam"
NOW = dt.datetime(2026, 12, 1, 22, 0, tzinfo=dt.timezone.utc)


def load():
    rows = json.loads((FIX / "list.json").read_text(encoding="utf-8"))["DATA"]
    kml = (FIX / "shapes.kml").read_text(encoding="utf-8")
    return rows, kml


def by_no(d):
    return {n["no"]: n for n in d["notams"]}


def nm(a, b):
    kx = 60 * math.cos(math.radians(a[0]))
    return math.hypot((a[0] - b[0]) * 60, (a[1] - b[1]) * kx)


class Basics(unittest.TestCase):
    def test_time(self):
        self.assertEqual(ns.notam_time("2612011113"), "2026-12-01T11:13:00Z")
        self.assertIsNone(ns.notam_time("PERM"))
        self.assertIsNone(ns.notam_time("2613011113"))   # 13월

    def test_q(self):
        q = ns.parse_q("Q)RKRR/QRPCA/IV/BO/W/000/600/3735N12659E003\nA)RKRR")
        self.assertEqual(q["qcode"], "QRPCA")
        self.assertEqual((q["lower"], q["upper"], q["radiusNm"]), (0, 600, 3))
        self.assertAlmostEqual(q["center"][0], 37 + 35 / 60, places=3)
        self.assertAlmostEqual(q["center"][1], 126 + 59 / 60, places=3)

    def test_unwrap(self):
        # 줄바꿈에 잘린 좌표 '37422\n0N1263343E' 와 '…E-\n340814N'
        t = ns._unwrap("374236N1263526E-37422\n0N1263343E-\n374256N1263152E")
        self.assertIn("374220N1263343E-374256N1263152E", t)
        # 표의 줄(숫자 뒤 줄바꿈 + 공백)은 잇지 않는다
        self.assertIn("FL600\n   3 BOPTA", ns._unwrap("FL600\n   3 BOPTA"))


class FromSite(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rows, kml = load()
        cls.rows = rows
        cls.d = ns.build(rows, [kml], len(rows), NOW, {"list": "ok"})
        cls.n = by_no(cls.d)

    def test_all_rows(self):
        self.assertEqual(self.d["count"], 14)
        self.assertEqual(self.d["generated"], "2026-12-01T22:00:00Z")
        self.assertEqual(self.d["window"], {"from": "2026-12-01T22:00:00Z", "to": "2026-12-02T22:00:00Z"})
        for n in self.d["notams"]:
            self.assertTrue(n["seq"] and n["no"] and n["raw"].startswith("(" + n["no"][:5]), n["no"])
            self.assertTrue(n["from"].endswith("Z"))

    def test_fields(self):
        n = self.n["D3763/26"]
        self.assertEqual((n["kind"], n["ref"], n["series"]), ("R", "D2840/26", "D"))
        self.assertEqual((n["f"], n["g"], n["lower"], n["upper"]), ("SFC", "FL600", 0, 600))
        self.assertEqual((n["from"], n["to"]), ("2026-12-01T11:13:00Z", "2026-12-06T14:59:00Z"))
        self.assertTrue(n["text"].startswith("TEMPO PROHIBITED AREA"))
        self.assertNotIn("RKZZNAXX", n["raw"])            # 전문 머리는 뗀다

    def test_perm(self):
        self.assertIsNone(self.n["C1941/26"]["to"])        # C)PERM

    def test_schedule(self):
        self.assertEqual(self.n["D3670/26"]["sched"], "2300-1000")

    def test_text_circle_beats_q(self):
        # Q줄은 3NM(올림), 본문은 'RADIUS 2NM CENTERED ON 373523N1265832E'
        n = self.n["D3763/26"]
        self.assertEqual(n["geom"], "text")
        self.assertEqual(n["circles"][0]["r"], 2.0)
        self.assertAlmostEqual(n["circles"][0]["c"][0], 37 + 35 / 60 + 23 / 3600, places=4)
        self.assertNotIn("polys", n)
        self.assertEqual(self.n["E5549/26"]["circles"][0]["r"], 1.07)

    def test_bounded_wrapped(self):
        n = self.n["E5516/26"]                             # 좌표가 줄에서 잘려 있다
        self.assertEqual(n["geom"], "text")
        self.assertEqual(len(n["polys"][0]), 6)
        self.assertEqual(len(self.n["E5518/26"]["polys"][0]), 6)

    def test_band(self):
        # '2NM EITHER SIDE OF LINE' — 중심선과 띠
        n = self.n["E5533/26"]
        self.assertEqual(len(n["lines"][0]), 4)
        band = n["polys"][0]
        self.assertEqual(len(band), 8)
        a = n["lines"][0][0]
        self.assertAlmostEqual(min(nm(a, p) for p in band), 2.0, delta=0.15)
        # 'OF CENTER LINE' 도 띠다
        self.assertEqual(len(self.n["E5543/26"]["polys"]), 1)

    def test_arc_and_exc(self):
        n = self.n["E4739/26"]
        ring = n["polys"][0]
        self.assertGreater(len(ring), 10)                  # 호를 점으로 풀었다
        c = [36 + 2 / 60 + 43 / 3600, 128 + 13 / 60 + 33 / 3600]
        mids = ring[1:-1]
        self.assertTrue(all(abs(nm(c, p) - 3) < 0.15 for p in mids))
        self.assertTrue(all(p[0] > c[0] - 0.02 for p in mids))   # 시계 방향 = 북쪽으로 돈다
        self.assertTrue(n["circles"][0].get("exc"))       # EXC A CIRCLE …

    def test_named_area(self):
        n = self.n["D3670/26"]
        self.assertEqual(n["geom"], "area")
        self.assertEqual(n["areas"], ["R108D"])

    def test_kml_polygon(self):
        n = self.n["A1780/26"]                            # 유도로 폐쇄 — 사이트가 그린 띠
        self.assertEqual(n["geom"], "kml")
        self.assertEqual(len(n["polys"][0]), 4)
        self.assertLess(nm(n["polys"][0][0], [37.5569, 126.7975]), 3)

    def test_fir_wide_not_drawn(self):
        self.assertEqual(self.n["Z0908/26"]["geom"], "")   # 체크리스트
        self.assertNotIn("polys", self.n["Z0909/26"])      # 반경 999 원은 버린다
        self.assertEqual(self.n["Z0909/26"]["geom"], "")
        self.assertEqual(self.n["C2206/26"]["geom"], "kml")   # 60NM(레이더) 는 사이트 도형대로

    def test_status(self):
        st = self.d["status"]
        self.assertEqual(sum(v for k, v in st.items() if k.startswith("geom_")), 14)


class Paging(unittest.TestCase):
    def test_pages_and_dupes(self):
        rows, _ = load()
        base = rows[0]
        calls = []

        def opener(url, data):
            calls.append((url, data.decode()))
            page = int(dict(x.split("=", 1) for x in data.decode().split("&"))["ibpage"])
            n = 100 if page < 3 else 50
            out = [dict(base, SEQ=str(page * 1000 + i), NOTAM_NO=f"D{page}{i:03d}/26") for i in range(n)]
            if page == 2:
                out[0] = dict(base, SEQ="1000", NOTAM_NO="D1000/26")   # 1쪽의 것이 또 온다
            return json.dumps({"Total": 250, "DATA": out}).encode()

        cli = ns.Client(opener=opener, pause=0)
        got, total, pages = ns.fetch_list(cli, NOW)
        self.assertEqual((total, pages), (250, 3))
        self.assertEqual(len(got), 249)
        self.assertTrue(calls[0][0].startswith("https://aim.koca.go.kr/xNotam/searchValidNotam.do"))
        self.assertIn("sch_inorout=D", calls[0][1])
        self.assertIn("sch_from_date=2026-12-01&sch_from_time=2200", calls[0][1])

    def test_http_fallback(self):
        def opener(url, data):
            if url.startswith("https:"):
                raise ConnectionResetError("reset")
            return b'{"Total":0,"DATA":[]}'
        cli = ns.Client(opener=opener, pause=0)
        rows, total, _ = ns.fetch_list(cli, NOW)
        self.assertEqual((rows, total, cli.base), ([], 0, "http://aim.koca.go.kr"))

    def test_kml_chunks(self):
        sent = []

        def opener(url, data):
            sent.append(data.decode())
            return b"<kml/>"
        ns.fetch_kml(ns.Client(opener=opener, pause=0), [str(i) for i in range(230)])
        self.assertEqual(len(sent), 3)
        self.assertIn("notam_seq=0%7C1%7C2", sent[0])


if __name__ == "__main__":
    unittest.main()
