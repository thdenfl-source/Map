"""eAIP 차트 수집기 단위 검사 — 사이트를 부르지 않는다.

tests/fixtures/aip/ 의 실제 eAIP 비행장 페이지(AD 2.24 차트 표)로 고르기 · 받기 · 앞 파일 재사용을 본다.
  python3 -m unittest scripts/test_chart_scrape.py
"""
import datetime as dt
import json
import os
import re
import shutil
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import aip_scrape as A  # noqa: E402
import chart_scrape as C  # noqa: E402

FIX = os.path.join(HERE, "..", "tests", "fixtures", "aip")
NOW = dt.datetime(2026, 12, 3, 1, 17, tzinfo=dt.timezone.utc)
TODAY = NOW.date()


def page(name):
    with open(os.path.join(FIX, name), encoding="utf-8") as f:
        return f.read()


def opener(log, bad=()):
    """eAIP 페이지는 fixtures 에서, PDF 는 주소로 만든 가짜 내용으로 돌려준다."""
    def _open(url):
        log.append(url)
        if url.endswith("/history-en-GB.html"):
            return page("history-en-GB.html").encode()
        if url.lower().endswith(".pdf"):
            if any(b in url for b in bad):
                raise OSError("끊김 " + url)
            return b"%PDF-1.4\n" + url.encode()
        m = re.search(r"/(KR-[^/]+-en-GB\.html)$", url)
        if not m or not os.path.exists(os.path.join(FIX, m.group(1))):
            raise OSError("없는 페이지 " + url)
        return page(m.group(1)).encode()
    return _open


class Links(unittest.TestCase):
    def test_rkss_ad224(self):
        cs = C.ad_charts(page("KR-AD-2.RKSS-en-GB.html"), "RKSS")
        nums = [c["num"] for c in cs]
        self.assertIn("2-1", nums)
        self.assertIn("2-29", nums)
        self.assertGreaterEqual(len(cs), 10)
        ad = next(c for c in cs if c["num"] == "2-1")
        self.assertEqual(ad["name"], "AD CHART")
        self.assertEqual(ad["file"], "AD/RKSS/(2-1) AD CHART.pdf")
        self.assertTrue(ad["src"].startswith("/eaipPub/Package/"))
        self.assertTrue(ad["ver"])
        # 상대 주소('/eaipPub/…')도 고른다 · 비행장 본문 PDF(KR-AD-2.RKSS.pdf)는 뺀다
        self.assertIn("2-12", nums)
        self.assertFalse(any("KR-AD-2" in c["src"] for c in cs))

    def test_other_icao_ignored(self):
        self.assertEqual(C.ad_charts(page("KR-AD-2.RKSS-en-GB.html"), "RKSI"), [])

    def test_path_forms(self):
        self.assertEqual(C._path_of("http://aim.koca.go.kr/eaipPub/Package/X/pdf/AD/RKSS/(2-1)%20AD%20CHART.pdf"),
                         "/eaipPub/Package/X/pdf/AD/RKSS/(2-1) AD CHART.pdf")
        self.assertIsNone(C._path_of("../../pdf/KR-AD-2.RKSS.pdf"))
        self.assertEqual(C._num_name("(2-40) VISUAL APCH CHART.pdf"), ("2-40", "VISUAL APCH CHART"))
        self.assertIsNone(C._num_name("KR-AD-2.RKSS.pdf"))

    def test_enr(self):
        h = '<a href="http://aim.koca.go.kr/eaipPub/Package/2026-11-25-AIRAC/pdf/ENR/(ENR 6-1) ENROUTE CHART.pdf">x</a>'
        cs = C.enr_charts(h)
        self.assertEqual(len(cs), 1)
        self.assertEqual(cs[0]["icao"], "ENRT")
        self.assertEqual(cs[0]["file"], "ENR/(ENR 6-1) ENROUTE CHART.pdf")
        self.assertEqual(C.menu_enr6('href="KR-ENR-6-en-GB.html" href="KR-ENR-6.2-en-GB.html#x"'),
                         ["KR-ENR-6-en-GB.html", "KR-ENR-6.2-en-GB.html"])

    def test_quote(self):
        log = []
        cli = A.Client(opener=opener(log), pause=0)
        C.get_bytes(cli, "/eaipPub/Package/X/pdf/AD/RKSS/(2-1) AD CHART.pdf")
        self.assertTrue(log[-1].endswith("/pdf/AD/RKSS/(2-1)%20AD%20CHART.pdf"))


class Scrape(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def run1(self, out, prev=None, prev_dir=None, bad=(), now=NOW, force=False):
        log = []
        cli = A.Client(opener=opener(log, bad), pause=0)
        d, eff = C.scrape(cli, TODAY, os.path.join(self.tmp, out), prev, prev_dir, now=now, force=force)
        return d, eff, log

    def test_first_and_reuse(self):
        d, eff, log = self.run1("a")
        self.assertEqual(d["format"], 1)
        self.assertEqual(d["published"], eff)
        n = len(d["charts"])
        self.assertGreaterEqual(n, 30)                       # fixtures 비행장 4곳
        self.assertEqual(d["status"]["fetched"], n)
        self.assertEqual(d["status"]["failed"], 0)
        f = d["charts"][0]
        p = os.path.join(self.tmp, "a", f["file"])
        self.assertTrue(os.path.isfile(p))
        with open(p, "rb") as fh:
            self.assertTrue(fh.read().startswith(b"%PDF"))
        self.assertEqual(f["size"], os.path.getsize(p))
        with open(os.path.join(self.tmp, "a", "charts.json"), encoding="utf-8") as fh:
            self.assertEqual(json.load(fh)["published"], eff)

        # 같은 판 · 하루 안 → 판 목록만 보고 끝
        d2, _, log2 = self.run1("b", prev=d, prev_dir=os.path.join(self.tmp, "a"), now=NOW + dt.timedelta(hours=3))
        self.assertIsNone(d2)
        self.assertEqual(len(log2), 1)

        # 하루 지나면 다시 보되, 주소가 같은 PDF 는 받지 않고 앞 파일을 옮긴다
        d3, _, log3 = self.run1("c", prev=d, prev_dir=os.path.join(self.tmp, "a"), now=NOW + dt.timedelta(days=1))
        self.assertEqual(d3["status"]["kept"], n)
        self.assertEqual(d3["status"]["fetched"], 0)
        self.assertFalse(any(u.lower().endswith(".pdf") for u in log3))
        self.assertTrue(os.path.isfile(os.path.join(self.tmp, "c", f["file"])))

    def test_changed_chart_refetched(self):
        d, _, _ = self.run1("a")
        prev = json.loads(json.dumps(d))
        prev["charts"][0]["src"] = prev["charts"][0]["src"].replace("/Package/", "/Package/OLD-")
        d2, _, log2 = self.run1("b", prev=prev, prev_dir=os.path.join(self.tmp, "a"), force=True)
        self.assertEqual(d2["status"]["fetched"], 1)
        self.assertEqual(sum(1 for u in log2 if u.lower().endswith(".pdf")), 1)

    def test_failed_keeps_old(self):
        d, _, _ = self.run1("a")
        prev = json.loads(json.dumps(d))
        c0 = prev["charts"][0]
        c0["src"] = c0["src"].replace("/Package/", "/Package/OLD-")
        # 바뀐 차트 받기가 끊기면 앞 판 파일을 남긴다(stale)
        d2, _, _ = self.run1("b", prev=prev, prev_dir=os.path.join(self.tmp, "a"), force=True,
                             bad=(d["charts"][0]["src"].split("/")[-1].replace(" ", "%20"),))
        self.assertEqual(d2["status"]["failed"], 1)
        st = [c for c in d2["charts"] if c.get("stale")]
        self.assertEqual(len(st), 1)
        self.assertTrue(os.path.isfile(os.path.join(self.tmp, "b", st[0]["file"])))

    def test_progress(self):
        seen = []
        log = []
        cli = A.Client(opener=opener(log), pause=0)
        d, _ = C.scrape(cli, TODAY, os.path.join(self.tmp, "p"), now=NOW, progress=seen.append)
        states = [x["state"] for x in seen]
        self.assertEqual(states[0], "listing")
        self.assertIn("fetching", states)
        f = [x for x in seen if x["state"] == "fetching"]
        self.assertEqual(f[0]["done"], 0)
        self.assertEqual(f[0]["total"], len(d["charts"]))
        self.assertEqual(f[0]["need"], len(d["charts"]))          # 처음이라 다 받아야 한다
        self.assertTrue(all(x["done"] <= x["total"] for x in f))
        self.assertTrue(all(x["eta_s"] >= 0 for x in f))
        self.assertEqual(f[-1]["published"], d["published"])
        # 파일로 — 반쯤 쓴 것이 남지 않는다
        pth = os.path.join(self.tmp, "st.json")
        C.write_progress(pth, f[-1])
        with open(pth, encoding="utf-8") as fh:
            j = json.load(fh)
        self.assertEqual(j["state"], "fetching")
        self.assertTrue(j["updated"].endswith("Z"))
        self.assertFalse(os.path.exists(pth + ".tmp"))

    def test_good_enough(self):
        d, _, _ = self.run1("a")
        # fixtures 에는 비행장 페이지가 4곳뿐이라 목차 19곳의 절반이 안 된다 → 올리지 않는다
        self.assertFalse(C.good_enough(d))
        self.assertIn("ok 4/", d["status"]["pages"])
        ok = {"charts": [{"icao": f"RK{chr(65 + i // 26)}{chr(65 + i % 26)}"} for i in range(10)] * 5,
              "status": {"aerodromes": 19, "failed": 0}}
        self.assertTrue(C.good_enough(ok))
        self.assertFalse(C.good_enough({**ok, "charts": ok["charts"][:30]}))           # 40개 미만
        self.assertFalse(C.good_enough({**ok, "status": {"aerodromes": 19, "failed": 10}}))   # 실패 1/5 이상
        self.assertFalse(C.good_enough({**ok, "status": {"aerodromes": 25, "failed": 0}}))    # 비행장 절반 미만
        self.assertFalse(C.good_enough({}))


if __name__ == "__main__":
    unittest.main()
