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

    # ── 공역 — ENR 5.1 · 관제권 ─────────────────────────────────────
    def test_enr51(self):
        h = page("KR-ENR-5.1-en-GB.html")
        ar = {a["id"]: a for a in A.parse_enr51(h)}
        self.assertGreater(len(ar), 100)
        self.assertEqual(ar["RA_R1"]["alt"], "6 000 ft/GND")
        self.assertEqual(ar["RA_R1"]["poly"][0], [37.520556, 127.470361])
        self.assertEqual(ar["RA_R75"]["alt"], "10 000 ft AMSL/SFC")
        self.assertEqual(ar["DA_D1"]["circle"], {"c": [35.324722, 129.301944], "r": 2.0})
        self.assertEqual(ar["RA_R105"]["alt"], "FL 400/GND")                 # 'FL' · '400/GND' 이 갈라져 와도
        self.assertEqual(len(ar["RA_R97B"]["poly"]), 8)                        # 지운 옛 좌표(AmdtDeleted)는 읽지 않는다
        self.assertEqual(ar["RA_R97B"]["alt"], "UNL/SFC")
        self.assertNotIn("poly", ar["PA_P518W"])                               # 휴전선을 따르는 곳은 모양을 풀지 않는다
        self.assertEqual(ar["DA_D142B"]["name"], "D142B Pohang KCG B")
        gone = A.enr51_deleted(h)
        self.assertIn("RA_R80", gone)                                          # 이번 판에서 지운 구역
        self.assertIn("RA_R72", gone)                                          # R72 → D72 로 바뀜
        self.assertIn("DA_D72", ar)
        self.assertNotIn("RA_R1", gone)

    def test_ctr(self):
        mil = {a["id"]: a for a in A.parse_enr21_ctr(page("KR-ENR-2.1-en-GB.html"))}
        self.assertEqual(len(mil), 12)
        self.assertEqual(mil["CZ_오산_5"]["alt"], "SFC~2,200ft AGL · D")
        self.assertEqual(mil["CZ_강릉_5"]["circle"], {"c": [37.753889, 128.945], "r": 5.0})
        for icao, alt in (("RKSS", "SFC~3,000ft AGL · B"), ("RKTU", "SFC~5,000ft AGL · C"), ("RKPC", "SFC~3,000ft AGL · B")):
            sec = A.ad_sections(A.blocks(page(f"KR-AD-2.{icao}-en-GB.html")), icao)
            self.assertEqual(A.parse_ad217(sec.get(17, [])), {"alt": alt}, icao)

    def test_fig_sig(self):
        a = '<p><img class="Graphic" src="http://x/eaipPub/Package/2026-08-20/graphics/AD/RKJJ/a.png"></p>'
        b = a.replace("2026-08-20", "2026-11-25")                             # 같은 그림을 새로 올리면 지문이 바뀐다
        self.assertEqual(A.fig_sig(a), A.fig_sig(a + '<img src="../images/icon.png">'))   # 그림이 아닌 것은 보지 않는다
        self.assertNotEqual(A.fig_sig(a), A.fig_sig(b))
        # 좌표 없이 방사선 · 거리로만 적힌 보고지점(광주) — 값이 바뀌면 지문이 바뀌고, 지운 글(AmdtDeleted)은 보지 않는다
        t = "<p>'A' P.T(Unsu I.C, R 331/2.2 NM) → 'B' P.T (Gwangju T.G, R 010/7.7 NM)</p>"
        self.assertNotEqual(A.fig_sig(a + t), A.fig_sig(a))
        self.assertNotEqual(A.fig_sig(a + t), A.fig_sig(a + t.replace("2.2", "2.4")))
        self.assertEqual(A.fig_sig(a + t), A.fig_sig(a + t + '<span class="AmdtDeleted">R 999/9 NM</span>'))
        self.assertEqual(A.fig_sig(a + t), A.fig_sig(a + t.replace("→", "/")))          # 글 모양만 바뀐 것은 같다
        rows = "".join(f"<tr><td>FX{i:03d}</td><td>3{i % 10}0000N 1270000E</td><td>Y{i}</td></tr>" for i in range(120))
        s1 = A.enr44_sig(f"<table>{rows}</table>")
        self.assertEqual(len(s1), 12)
        self.assertNotEqual(s1, A.enr44_sig(f"<table>{rows.replace('Y5<', 'Y6<')}</table>"))
        with self.assertRaises(ValueError):
            A.enr44_sig("<table><tr><td>A</td><td>370000N 1270000E</td></tr></table>")

    def test_obstacles(self):
        enr = A.parse_enr54(page("KR-ENR-5.4-en-GB.html"))                  # 시험 판은 서울 · 부산 두 표만
        self.assertEqual(len(enr), 37)
        self.assertEqual(enr[0], [37.50972, 127.16861, 495, 328, "T", "Seoul", "", "E"])    # 151/100 m → ft
        self.assertEqual(enr[-1], [35.0925, 128.90556, 341, 328, "C", "Busan (Saha)", "R", "E"])
        self.assertEqual({r[4] for r in enr} - set("TWCBKMAPG"), set())
        unk = A.parse_enr54("<table><tr><td>1</td><td>Seoul</td><td>(Jung)</td><td>Building</td><td>373035N 1271007E</td>"
                            "<td>Unknown/122</td><td>OBST/W &amp; R</td><td></td></tr>"
                            "<tr><td>2</td><td>Daejeon</td><td>(Asan)</td><td>Tower</td><td>365017N 127206E</td><td>209/129</td><td>Unknown</td><td></td></tr></table>")
        self.assertEqual(unk, [[37.50972, 127.16861, None, 400, "B", "Seoul (Jung)", "W&R", "E"]])   # 꼭대기 모름 · 좌표 오기 줄은 뺀다
        # AD 2.10 — 두 가지 표 꼴(김포 꼴 [ID, 종류, 자리, 'ELEV/HGT'] · 광주 꼴 [활주로, '종류\\n표고\\n표시', 자리])
        h = ("<table><tr><td>OBST ID/Designation</td><td>OBST type</td><td>OBST position</td><td>ELEV/HGT</td><td>Markings</td><td>Remarks</td></tr>"
             "<tr><td>RKXXOB001</td><td>Tower</td><td>372642.5N<br>1265750.5E</td><td>2 287 ft/2 228 ft</td><td>LGTD</td><td>32L/R APCH</td></tr>"
             "<tr><td>RKXXOB002</td><td>Natural High Point</td><td>372652.0N 1265551.4E</td><td>1 348 ft/1 289 ft</td><td>NIL</td><td></td></tr>"
             "<tr><td>RKXXOB003</td><td>RVR Maintenance Structure</td><td>372700.0N 1265600.0E</td><td>60 ft/</td><td>NIL</td><td></td></tr></table>"
             "<table><tr><td>22L/APCH</td><td>Antenna<br>957 ft<br>NIL</td><td>354402.6N<br>1263819.6E</td><td></td><td></td><td>NIL</td></tr></table>")
        ad = A.parse_ad210(A.blocks(h), "RKXX")
        self.assertEqual(ad, [[37.44514, 126.96403, 2287, 2228, "T", "RKXXOB001", "L", "RKXX"],      # 자연 지형 · 활주로 곁 시설은 뺀다
                              [35.73406, 126.63878, 957, None, "A", "", "", "RKXX"]])
        # 같은 것(100 m · 30 ft 안)은 ENR 쪽만
        m = A.obst_merge([[37.0, 127.0, 500, 330, "T", "X", "", "E"]],
                         [[37.0005, 127.0005, 510, None, "T", "RKXXOB001", "", "RKXX"], [37.01, 127.0, 300, None, "A", "", "", "RKXX"]])
        self.assertEqual([r[7] for r in m], ["E", "RKXX"])
        # build — ENR 5.4 를 넉넉히 읽었을 때만 통째로 바꾼다
        many = [[37 + i / 1000, 127.0, 400, 330, "T", "S", "", "E"] for i in range(A.ENR54_MIN)]
        now = dt.datetime(2026, 12, 2, tzinfo=dt.timezone.utc)
        ok = A.build("2026-11-25", "2026-12-23", [], [], [], now, None, many)
        self.assertEqual(len(ok["replace"]["AIP_OBST"]), A.ENR54_MIN)
        self.assertEqual(ok["asOf"]["aip-obst"], "2026-11-25")
        few = A.build("2026-11-25", "2026-12-23", [], [], [], now, None, enr)
        self.assertNotIn("AIP_OBST", few["replace"])

    def test_airspace_upd(self):
        enr = [{"id": "RA_R1", "grp": "제한구역(R)", "name": "R1 Yongmun", "alt": "6 000 ft/GND", "poly": [[1, 2], [3, 4], [5, 6]]},
               {"id": "PA_P518", "grp": "금지구역(P)", "name": "P518", "alt": "UNL/GND"}]
        pa, ad, rm = A.airspace_upd(enr, {"RA_R80"}, {"RKSS": "SFC~3,000ft AGL · B", "RKXX": None}, [])
        self.assertEqual(pa[0], {"match": {"id": "RA_R1"}, "set": {"alt": "6 000 ft/GND", "poly": [[1, 2], [3, 4], [5, 6]]}})
        self.assertEqual(pa[1]["set"], {"alt": "UNL/GND"})                    # 모양을 못 푼 곳은 높이만
        self.assertEqual(pa[2], {"match": {"id": "CZ_김포_5"}, "set": {"alt": "SFC~3,000ft AGL · B"}})
        self.assertEqual([a["id"] for a in ad], ["RA_R1"])                     # 모양 없는 것은 더하지 않는다
        self.assertEqual(rm, [{"id": "RA_R80"}])


class Whole(unittest.TestCase):
    def test_scrape(self):
        log = []
        out, eff = A.scrape(A.Client(opener=opener(log), pause=0), dt.date(2026, 12, 2))
        self.assertEqual(eff, "2026-11-25")
        self.assertEqual(out["format"], 1)
        self.assertEqual(out["published"], "2026-11-25")
        self.assertEqual(out["airac"], {"eff": "2026-11-25", "next": "2026-12-23"})
        self.assertEqual(out["status"]["ad"], "ok 4/4")
        self.assertEqual(len(log), 12)                         # 목록 · 목차 · AD 4 · ENR 1.2 · 5.5 · 5.1 · 4.4 · 2.1 · 5.4
        self.assertTrue(all("/2026-11-25-AIRAC/" in u for u in log[1:]))
        codes = [p["match"]["code"] for p in out["patches"]["AIRFIELD_INFO"]]
        self.assertEqual(codes, ["NY", "PC", "SS", "TU"])
        self.assertEqual(out["asOf"]["airfield-info"], "2026-11-25")
        self.assertEqual(len(out["replace"]["UA_AREAS"]), 48)
        ids = [p["id"] for p in out["add"]["VFR_POINTS"]]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertIn("CP-1", ids)
        self.assertIn("RKNY-E", ids)
        self.assertEqual(out["asOf"]["airspace"], "2026-11-25")
        self.assertIn({"id": "RA_R80"}, out["remove"]["AIRSPACE_DB"])
        sets = {p["match"]["id"]: p["set"] for p in out["patches"]["AIRSPACE_DB"]}
        self.assertEqual(sets["CZ_김포_5"], {"alt": "SFC~3,000ft AGL · B"})
        self.assertEqual(sets["CZ_오산_5"]["alt"], "SFC~2,200ft AGL · D")
        self.assertTrue(out["status"]["enr51"].startswith("ok ") and "지움" in out["status"]["enr51"])
        self.assertEqual(sorted(out["watch"]["fig"]), ["RKSS"])                # 그림에서 옮긴 비행장만(시험 판 NY · PC · SS · TU 중)
        self.assertTrue(out["status"]["enr44"].startswith("fail"))           # ENR 4.4 시험 판이 없다 — 지문 없이
        self.assertEqual(out["status"]["enr54"], "ok 37 — 적어서 쓰지 않음")     # 시험 판은 두 표뿐 — 내장 장애물을 지킨다
        self.assertNotIn("AIP_OBST", out["replace"])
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
