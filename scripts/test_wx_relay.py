"""wx_relay 단위 검사 — 사이트를 부르지 않는다."""
import datetime as dt
import json
import os
import sys
import tempfile
import types
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(__file__))
import wx_relay  # noqa: E402

FIX = os.path.join(os.path.dirname(__file__), "..", "tests", "fixtures", "wx")


class _FixedNow(dt.datetime):
    @classmethod
    def now(cls, tz=None):
        return dt.datetime(2026, 12, 6, 10, 20, tzinfo=dt.timezone.utc).astimezone(tz)


# main() 이 보는 '지금' 을 붙박는다 — 시험 자료(파고 2026-12-06 10~23시)가 날이 지나도 낡지 않게
FIXED_DT = types.SimpleNamespace(**{k: getattr(dt, k) for k in dir(dt) if not k.startswith("__")})
FIXED_DT.datetime = _FixedNow


class T(unittest.TestCase):
    def test_sigmet_box_and_expiry(self):
        data = json.load(open(os.path.join(FIX, "isigmet.json")))
        out = wx_relay.parse_sigmets(data, 1764640800000)        # 2025-12-02T02:00Z
        ids = [s["id"] for s in out]
        self.assertEqual(ids, ["A3"])                               # 유럽 것 · 끝난 것은 뺀다
        self.assertEqual(out[0]["haz"], "TURB")
        self.assertEqual(len(out[0]["poly"]), 5)

    def test_lightning_columns(self):
        txt = open(os.path.join(FIX, "lightning.txt")).read()
        out = wx_relay.parse_lightning(txt, 1764643800000)          # 2025-12-02 11:50 KST
        self.assertEqual(len(out), 2)
        self.assertAlmostEqual(out[0][0], 37.1234)
        self.assertAlmostEqual(out[0][1], 127.5678)
        self.assertEqual(out[0][3], -12.3)

    def test_metar_korea_latest_per_station(self):
        data = json.load(open(os.path.join(FIX, "metar.json")))
        out = wx_relay.parse_metars(data, 1764640800000)            # 2025-12-02T02:00Z
        self.assertEqual([m["icao"] for m in out], ["RKPC", "RKSS", "RKTU"])   # 일본(RJFF) · 빈 원문은 뺀다
        rkss = out[1]
        self.assertIn("020130Z", rkss["raw"])                         # 공항마다 가장 새 관측
        self.assertEqual(rkss["obs"], "2025-12-02T01:30:00Z")
        self.assertEqual(out[2]["obs"], "2025-12-02T01:00:00Z")      # obsTime 이 없으면 원문 DDHHMMZ 로

    def test_metar_geojson_shape(self):
        gj = {"type": "FeatureCollection", "features": [
            {"type": "Feature", "properties": {"id": "RKSI", "rawOb": "RKSI 020130Z 33010KT CAVOK 03/M06 Q1022",
                                                "obsTime": "2025-12-02T01:30:00Z"}}]}
        out = wx_relay.parse_metars(gj, 1764640800000)
        self.assertEqual(out, [{"icao": "RKSI", "raw": "RKSI 020130Z 33010KT CAVOK 03/M06 Q1022", "obs": "2025-12-02T01:30:00Z"}])

    def test_obs_month_rollover(self):
        # 지금 2026-03-01 00:10Z, 관측 '282350Z' → 2월 28일(지난달)
        now = 1772323800000
        self.assertEqual(wx_relay._iso(wx_relay.obs_from_raw("RKSS 282350Z 00000KT CAVOK", now)), "2026-02-28T23:50:00Z")
        # 지난달에 없는 날(30일)은 그 앞 달로
        self.assertEqual(wx_relay._iso(wx_relay.obs_from_raw("RKSS 302350Z 00000KT CAVOK", now)), "2026-01-30T23:50:00Z")
        self.assertEqual(wx_relay._iso(wx_relay.obs_from_raw("RKSS 010005Z 00000KT CAVOK", now)), "2026-03-01T00:05:00Z")
        self.assertIsNone(wx_relay.obs_from_raw("RKSS 00000KT CAVOK", now))

    def test_taf_latest_and_expired(self):
        data = json.load(open(os.path.join(FIX, "taf.json")))
        out = wx_relay.parse_tafs(data, 1764640800000)
        self.assertEqual([t["icao"] for t in out], ["RKSS"])          # 끝난 RKPK · 중국 ZSPD 는 뺀다
        self.assertIn("012300Z", out[0]["raw"])
        self.assertEqual(out[0]["to"], "2025-12-03T06:00:00Z")

    def test_main_writes_metar_json(self):
        fix = {
            wx_relay.AWC_URL: open(os.path.join(FIX, "isigmet.json")).read(),
            wx_relay.AWC_METAR_URL: open(os.path.join(FIX, "metar.json")).read(),
            wx_relay.AWC_TAF_URL: open(os.path.join(FIX, "taf.json")).read(),
        }
        with tempfile.TemporaryDirectory() as d, \
                mock.patch.object(wx_relay, "_get", side_effect=lambda u, timeout=40: fix[u]), \
                mock.patch.object(wx_relay, "MARINE_CACHE", os.path.join(tempfile.gettempdir(), "no-such-dir", "c.json")), \
                mock.patch.dict(os.environ, {"KMA_AUTHKEY": ""}):
            self.assertEqual(wx_relay.main(d), 0)
            m = json.load(open(os.path.join(d, "metar.json")))
            self.assertEqual(m["src"], "aviationweather.gov")
            self.assertTrue(m["generated"].endswith("Z"))
            self.assertTrue(all({"icao", "raw", "obs"} <= set(x) for x in m["list"]))
            self.assertTrue(os.path.exists(os.path.join(d, "taf.json")))
            self.assertTrue(os.path.exists(os.path.join(d, "sigmet.json")))

    def test_main_metar_failure_keeps_others(self):
        def get(u, timeout=40):
            if u == wx_relay.AWC_URL:
                return "[]"
            raise OSError("blocked")
        with tempfile.TemporaryDirectory() as d, mock.patch.object(wx_relay, "_get", side_effect=get), \
                mock.patch.dict(os.environ, {"KMA_AUTHKEY": ""}):
            self.assertEqual(wx_relay.main(d), 0)
            self.assertFalse(os.path.exists(os.path.join(d, "metar.json")))   # 못 받은 것은 쓰지 않는다
            self.assertTrue(os.path.exists(os.path.join(d, "sigmet.json")))

    # ── 해상 기상(marine.json) ──────────────────────────────────────
    def test_kma_warnings_table(self):
        w = wx_relay.parse_kma_warnings(open(os.path.join(FIX, "kma_warning.html"), encoding="utf-8").read())
        self.assertEqual(w["issued"], "2026-12-06 15:00")
        self.assertEqual(len(w["list"]), 13)
        self.assertEqual(w["list"][0], {"kind": "강풍", "lv": "주의보", "area": "울릉도.독도", "issued": "2026-12-05 21:00",
                                        "eff": "2026-12-05 21:00", "clear": "10일 밤(21시~24시)"})
        pre = [x for x in w["list"] if x["lv"] == "예비"]
        self.assertEqual(len(pre), 3)                                  # 예비특보도 같은 표에 — 해제예고 칸은 빈다
        self.assertTrue(all(x["clear"] == "" for x in pre))
        self.assertTrue(any("서해중부북쪽바깥먼바다" in x["area"] for x in pre))
        with self.assertRaises(ValueError):
            wx_relay.parse_kma_warnings("<html>점검 중</html>")

    def test_marine_grid(self):
        data = json.load(open(os.path.join(FIX, "marine.json")))
        now = wx_relay._ts("2026-12-06T10:20:00Z")
        m = wx_relay.parse_marine(data + [data[0]], now)               # 같은 칸이 두 번 와도 한 번
        self.assertEqual(m["t0"], "2026-12-06T10:00Z")                  # 지금 시각이 든 시간부터
        self.assertEqual(m["step"], 3)
        self.assertEqual(len(m["pts"]), 2)                              # 땅 칸(값 없음)은 뺀다
        p = m["pts"][0]
        self.assertEqual(p[:2], [34.542, 128.458])
        self.assertEqual(len(p[2]), 5)                                  # 10 · 13 · 16 · 19 · 22시(자료가 23시까지)
        self.assertTrue(all(isinstance(v, float) for v in p[2]) and all(isinstance(v, int) for v in p[3]))
        with self.assertRaises(ValueError):
            wx_relay.parse_marine(data[2:], now)

    def test_main_writes_marine_and_caches_wave(self):
        wrn = open(os.path.join(FIX, "kma_warning.html"), encoding="utf-8").read()
        sea = open(os.path.join(FIX, "marine.json")).read()
        calls = []

        def get(u, timeout=40):
            calls.append(u)
            if u == wx_relay.KMA_WRN_URL:
                return wrn
            if u.startswith("https://marine-api.open-meteo.com/"):
                self.assertIn("latitude=33,33,33", u)                    # 격자 180칸을 한 번에
                return sea
            raise OSError("blocked")
        with tempfile.TemporaryDirectory() as d, mock.patch.object(wx_relay, "_get", side_effect=get), \
                mock.patch.object(wx_relay, "MARINE_CACHE", os.path.join(d, "cache.json")), \
                mock.patch.object(wx_relay, "dt", FIXED_DT), \
                mock.patch.dict(os.environ, {"KMA_AUTHKEY": ""}):
            self.assertEqual(wx_relay.main(os.path.join(d, "o1")), 0)
            m = json.load(open(os.path.join(d, "o1", "marine.json")))
            self.assertEqual(m["warn"]["src"], "기상청 날씨누리")
            self.assertEqual(len(m["warn"]["list"]), 13)
            self.assertTrue(m["wave"]["src"].startswith("Open-Meteo"))
            self.assertNotIn("_ms", m["wave"])
            n = sum(1 for u in calls if "open-meteo" in u)
            self.assertEqual(wx_relay.main(os.path.join(d, "o2")), 0)    # 한 시간 안 — 파고는 다시 받지 않는다
            self.assertEqual(sum(1 for u in calls if "open-meteo" in u), n)
            self.assertEqual(json.load(open(os.path.join(d, "o2", "marine.json")))["wave"]["pts"], m["wave"]["pts"])

    def test_main_marine_both_fail_writes_nothing(self):
        with tempfile.TemporaryDirectory() as d, \
                mock.patch.object(wx_relay, "_get", side_effect=lambda u, timeout=40: "[]" if u == wx_relay.AWC_URL else (_ for _ in ()).throw(OSError("x"))), \
                mock.patch.object(wx_relay, "MARINE_CACHE", os.path.join(d, "cache.json")), \
                mock.patch.object(wx_relay, "dt", FIXED_DT), \
                mock.patch.dict(os.environ, {"KMA_AUTHKEY": ""}):
            wx_relay.main(d)
            self.assertFalse(os.path.exists(os.path.join(d, "marine.json")))


if __name__ == "__main__":
    unittest.main()
