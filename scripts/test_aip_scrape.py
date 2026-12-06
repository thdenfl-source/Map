"""eAIP 수집기 단위 검사 — 사이트를 부르지 않는다.

tests/fixtures/aip/ 의 실제 eAIP 페이지(AIRAC 2026-11-25, 덩치를 줄인 것)로 풀기를 본다.
  python3 -m unittest scripts/test_aip_scrape.py
"""
import datetime as dt
import json
import os
import re
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import aip_scrape as A  # noqa: E402

FIX = os.path.join(HERE, "..", "tests", "fixtures", "aip")


def page(name):
    with open(os.path.join(FIX, name), encoding="utf-8") as f:
        return f.read()


def opener(log):
    def _open(url):
        log.append(url)
        if url.endswith("/history-en-GB.html"):
            return page("history-en-GB.html").encode()
        m = re.search(r"/(KR-[^/]+-en-GB\.html)$", url)
        if not m or not os.path.exists(os.path.join(FIX, m.group(1))):
            raise OSError("없는 페이지 " + url)
        return page(m.group(1)).encode()
    return _open


class Coords(unittest.TestCase):
    def test_dms(self):
        self.assertEqual(A.coords("373134N 1270351E"), [[37.526111, 127.064167]])
        self.assertEqual(A.coords("373406.19N 1264631.60E"), [[37.568386, 126.775444]])
        self.assertEqual(A.coords("353746N\n1291434E"), [[35.629444, 129.242778]])   # 줄이 나뉘어도

    def test_circle(self):
        p = A.circle_poly([37.0, 127.0], 1.0, 24)
        self.assertEqual(len(p), 24)
        self.assertAlmostEqual(p[0][0], 37.0 + 1 / 60, places=4)       # 북쪽 꼭짓점이 1NM


class Airac(unittest.TestCase):
    def test_pick(self):
        h = page("history-en-GB.html")
        self.assertEqual(A.pick_airac(h, dt.date(2026, 12, 2)), ("2026-11-25", "2026-12-23"))
        self.assertEqual(A.pick_airac(h, dt.date(2026, 12, 23)), ("2026-12-23", None))
        self.assertEqual(A.pick_airac(h, dt.date(2026, 11, 24)), ("2026-10-28", "2026-11-25"))

    def test_menu(self):
        self.assertEqual(A.menu_aerodromes(page("KR-menu-en-GB.html")), ["RKNY", "RKPC", "RKSS", "RKTU"])


class Aerodrome(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ss = A.parse_ad(page("KR-AD-2.RKSS-en-GB.html"), "RKSS")
        cls.ny = A.parse_ad(page("KR-AD-2.RKNY-en-GB.html"), "RKNY")
        cls.tu = A.parse_ad(page("KR-AD-2.RKTU-en-GB.html"), "RKTU")
        cls.pc = A.parse_ad(page("KR-AD-2.RKPC-en-GB.html"), "RKPC")
        cls.ps = A.parse_ad(page("KR-AD-2.RKPS-en-GB.html"), "RKPS")
        cls.nw = A.parse_ad(page("KR-AD-2.RKNW-en-GB.html"), "RKNW")

    def test_ad22_elev(self):
        self.assertEqual(self.ss["ad22"]["elev"], 59)          # 18 m
        self.assertEqual(self.ss["ad22"]["arp"], [37.556944, 126.7975])
        self.assertEqual(self.ny["ad22"]["elev"], 240)

    def test_ad212_runways(self):
        ids = [r["id"] for r in self.ss["rwys"]]
        self.assertEqual(ids, ["14L/32R", "14R/32L"])         # 마주 보는 시단끼리
        r = self.ss["rwys"][1]
        self.assertEqual(r["a"], [37.568386, 126.775444])
        self.assertEqual(r["w"], 60)
        self.assertEqual([r["id"] for r in self.pc["rwys"]], ["07/25", "13/31"])

    def test_ad218_freqs(self):
        s = A.info_set(self.ss["ad22"], self.ss["freq"], self.ss["rwys"])
        self.assertEqual(s["twr"], "118.1, 118.05, 240.9")
        self.assertEqual(s["gnd"], "121.9, 121.95")
        self.assertTrue(s["app"].startswith("서울APP 119.05"))   # 앱이 '서울APP' 으로 찾는다
        self.assertEqual(s["rwy"], "14L-32R / 14R-32L")
        self.assertEqual(s["elev"], 59)
        n = A.info_set(self.ny["ad22"], self.ny["freq"], self.ny["rwys"])
        self.assertTrue(n["app"].startswith("강릉APP 124.6"))

    def test_vrp_table(self):
        ny = {p["ident"]: p for p in self.ny["vrp"]}
        self.assertEqual(list(ny), ["N", "W", "P", "E", "K", "D", "C", "I", "G"])
        self.assertEqual(ny["E"]["name"], "Naksan beach")
        self.assertEqual((ny["E"]["lat"], ny["E"]["lon"]), (38.116389, 128.635278))
        self.assertEqual(ny["K"]["name"], "4.6 NM east of Naksan Temple")   # 'NM' 이 들어도 이름
        self.assertIn("R 045 YAG", ny["K"]["pos"])
        self.assertEqual((ny["N"]["unit"], ny["N"]["freq"]), ("양양 TWR", "118.85"))
        self.assertEqual(ny["N"]["id"], "RKNY-N")

    def test_vrp_pairs_and_alt(self):
        tu = [p["ident"] for p in self.tu["vrp"]]
        self.assertIn("Jincheon IC", tu)                       # 한 줄에 두 지점(이름 · 좌표 · 이름 · 좌표)
        self.assertIn("C", tu)
        self.assertEqual(len(tu), 10)
        pc = {p["ident"]: p for p in self.pc["vrp"]}
        self.assertEqual(pc["T"]["alt"], "헬기 At or below 500 ft AMSL · 고정익 At or below 1 000 ft AMSL")
        self.assertIn("S", pc)                                 # 'S *' 의 별표는 뗀다

    def test_no_vrp_table(self):
        self.assertEqual(self.ss["vrp"], [])                   # 김포는 AD 2 그림에만 있다(앱 내장 자료)

    def test_vrp_head_newline(self):
        # 사천 — 머리 칸이 'Reporting\nPoint' 로 나뉜 표
        self.assertTrue(A._is_vrp_table([["Reporting\nPoint", "Geographical\nName", "Coordinates"]], ""))
        ps = {p["ident"]: p for p in self.ps["vrp"]}
        self.assertEqual(list(ps), ["A", "B", "C", "D", "G", "H", "I", "J"])
        self.assertEqual(ps["A"]["name"], "Na Dong-Cemetery Park")
        self.assertEqual((ps["A"]["lat"], ps["A"]["lon"]), (35.117281, 128.006842))
        self.assertIn("R 296 SAC/3.6 NM", ps["A"]["pos"])
        self.assertEqual((ps["A"]["unit"], ps["A"]["freq"]), ("사천 TWR", "118.675"))

    def test_vrp_far_dropped(self):
        # 사천 F 는 표의 경도가 128°(비행장에서 44 NM) — 오기로 보고 넣지 않는다(앱 내장 값이 남는다)
        self.assertNotIn("F", [p["ident"] for p in self.ps["vrp"]])
        self.assertAlmostEqual(A._nm([35.088611, 128.070556], [35.057911, 128.969728]), 44, delta=1)

    def test_vrp_text(self):
        # 원주 — 표가 아니라 글: 'VFR aircraft Report point Coordinates "D" Point : 373225.10N 1275742.73E …'
        nw = {p["ident"]: p for p in self.nw["vrp"]}
        self.assertEqual(list(nw), ["D", "C", "E", "G"])
        self.assertEqual((nw["D"]["lat"], nw["D"]["lon"]), (37.540306, 127.961869))
        self.assertEqual((nw["G"]["lat"], nw["G"]["lon"]), (37.387039, 127.976558))
        self.assertEqual((nw["D"]["unit"], nw["D"]["freq"]), ("원주 TWR", "126.2"))
        self.assertEqual(A.parse_vrp_text('"D" Point : 373225.10N 1275742.73E', "RKNW"), [])   # 보고지점 글이 아니면 안 푼다

    def test_build_keeps_names(self):
        # 이름 없이 글자만 있는 지점(원주 D)은 이름을 덮지 않는다 — 앱의 지물 이름(공군중학교)을 지킨다
        out = A.build("2026-11-25", "2026-12-23", [self.nw, self.ps], [], [], dt.datetime(2026, 12, 2))
        pat = {p["match"]["id"]: p["set"] for p in out["patches"]["VFR_POINTS"]}
        self.assertNotIn("name", pat["RKNW-D"])
        self.assertEqual(pat["RKNW-D"]["lat"], 37.540306)
        self.assertEqual(pat["RKPS-A"]["name"], "Na Dong-Cemetery Park")
        self.assertNotIn("RKPS-F", pat)


class Enroute(unittest.TestCase):
    def test_enr12(self):
        pts = {p["id"]: p for p in A.parse_enr12(page("KR-ENR-1.2-en-GB.html"))}
        self.assertEqual(len(pts), 48)                         # CP 23 · YP 11 · JP 6 · SP 8
        self.assertEqual((pts["CP-1"]["lat"], pts["CP-1"]["lon"]), (37.526111, 127.064167))
        self.assertEqual(pts["CP-1"]["freq"], "125.3")
        self.assertEqual(pts["YP-1"]["same"], "CP-1")
        self.assertEqual(pts["JP-6"]["name"], "Nodulseom Heliport")
        self.assertEqual((pts["YP-9"]["unit"], pts["YP-9"]["freq"]), ("용산 TWR", "126.5"))

    def test_enr55(self):
        ua = {a["id"]: a for a in A.parse_enr55(page("KR-ENR-5.5-en-GB.html"))}
        self.assertEqual(len(ua), 48)
        self.assertEqual(ua["UA-9"]["poly"], [[37.502778, 127.383333], [37.502778, 127.533333],
                                             [37.45, 127.533333], [37.45, 127.383333]])
        self.assertEqual(ua["UA-9"]["alt"], "500 ft AGL/SFC")
        self.assertEqual(ua["UA-2"]["circle"]["c"], [35.739167, 127.0075])
        self.assertAlmostEqual(ua["UA-2"]["circle"]["r"], 1.8 / 1.852, places=3)
        self.assertEqual(len(ua["UA-2"]["poly"]), 24)
        self.assertTrue(ua["UA-31"]["uav"])                     # ＊ 무인비행장치 전용
        self.assertEqual(ua["UA-44"]["alt"], "1900 ft AMSL/SFC")
        self.assertIn("Paragliding", ua["UA-44"]["note"])
        self.assertAlmostEqual(ua["UA-42"]["circle"]["r"], 50 / 1852, places=4)    # 50 m


class Whole(unittest.TestCase):
    def test_scrape(self):
        log = []
        out, eff = A.scrape(A.Client(opener=opener(log), pause=0), dt.date(2026, 12, 2))
        self.assertEqual(eff, "2026-11-25")
        self.assertEqual(out["format"], 1)
        self.assertEqual(out["published"], "2026-11-25")
        self.assertEqual(out["airac"], {"eff": "2026-11-25", "next": "2026-12-23"})
        self.assertEqual(out["status"]["ad"], "ok 4/4")
        self.assertEqual(len(log), 8)                          # 목록 · 목차 · AD 4 · ENR 2
        self.assertTrue(all("/2026-11-25-AIRAC/" in u for u in log[1:]))
        codes = [p["match"]["code"] for p in out["patches"]["AIRFIELD_INFO"]]
        self.assertEqual(codes, ["NY", "PC", "SS", "TU"])
        self.assertEqual(out["asOf"]["airfield-info"], "2026-11-25")
        self.assertEqual(len(out["replace"]["UA_AREAS"]), 48)
        ids = [p["id"] for p in out["add"]["VFR_POINTS"]]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertIn("CP-1", ids)
        self.assertIn("RKNY-E", ids)
        json.dumps(out, ensure_ascii=False)                    # JSON 으로 나간다

    def test_skip_same_airac(self):
        log = []
        prev = {"published": "2026-11-25", "generated": "2026-11-30T00:00:00Z"}
        out, eff = A.scrape(A.Client(opener=opener(log), pause=0), dt.date(2026, 12, 2), prev)
        self.assertIsNone(out)                                 # 같은 판 · 7일 안 — 목록만 보고 끝
        self.assertEqual(len(log), 1)
        prev["generated"] = "2026-11-20T00:00:00Z"
        out, _ = A.scrape(A.Client(opener=opener([]), pause=0), dt.date(2026, 12, 2), prev)
        self.assertIsNotNone(out)                              # 오래됐으면 다시

    def test_missing_page(self):
        def bad(url):
            if "RKPC" in url:
                raise OSError("끊김")
            return opener([])(url)
        out, _ = A.scrape(A.Client(opener=bad, pause=0), dt.date(2026, 12, 2))
        self.assertTrue(out["status"]["ad"].startswith("ok 3/4"))
        self.assertNotIn("PC", [p["match"]["code"] for p in out["patches"]["AIRFIELD_INFO"]])

    def test_good_enough(self):
        ok = {"status": {"ad": "ok 18/18"}, "patches": {"AIRFIELD_INFO": [{}] * 18},
              "replace": {"UA_AREAS": [{}] * 48}}
        self.assertTrue(A.good_enough(ok))
        self.assertFalse(A.good_enough({**ok, "status": {"ad": "ok 3/18"}}))
        self.assertFalse(A.good_enough({**ok, "replace": {}}))
        self.assertFalse(A.good_enough({}))


if __name__ == "__main__":
    unittest.main()
