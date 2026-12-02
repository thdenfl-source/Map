"""wx_relay 단위 검사 — 사이트를 부르지 않는다."""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import wx_relay  # noqa: E402

FIX = os.path.join(os.path.dirname(__file__), "..", "tests", "fixtures", "wx")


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


if __name__ == "__main__":
    unittest.main()
