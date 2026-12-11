import datetime
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import billing as b

U = datetime.timezone.utc
NOW = datetime.datetime(2026, 12, 12, 10, 0, tzinfo=U)
D = lambda n: datetime.timedelta(days=n)


class T(unittest.TestCase):
    def test_status(self):
        self.assertEqual(b.status_of(NOW + D(10), None, NOW)["state"], "active")
        self.assertEqual(b.status_of(None, NOW + D(3), NOW)["state"], "trial")
        self.assertEqual(b.status_of(None, NOW - D(1), NOW)["state"], "expired")
        self.assertEqual(b.status_of(NOW - D(1), NOW + D(5), NOW)["state"], "expired")  # paid ended, old trial ignored
        self.assertEqual(b.status_of(None, None, NOW)["state"], "expired")
        self.assertEqual(b.status_of(NOW + datetime.timedelta(hours=2), None, NOW)["days_left"], 1)

    def test_extend(self):
        self.assertEqual(b.extend_paid(None, 365, NOW), NOW + D(365))
        self.assertEqual(b.extend_paid(NOW - D(5), 365, NOW), NOW + D(365))
        self.assertEqual(b.extend_paid(NOW + D(30), 365, NOW), NOW + D(395))

    def test_settings(self):
        cur = b.merge_settings(None)
        self.assertEqual(cur["price"], 100000)
        self.assertEqual(b.clean_settings({"price": "150000"}, cur)["price"], 150000)
        for bad in ({"price": 5}, {"price": "x"}, {"trial_days": 99}):
            with self.assertRaises(ValueError):
                b.clean_settings(bad, cur)
        out = b.clean_settings({"pay_numbers": [{"number": " 0700 ", "name": "A"}, {"number": ""}]}, cur)
        self.assertEqual(len(out["pay_numbers"]), 1)

    def test_ref(self):
        self.assertTrue(b.REF_RE.match("MP240101.ABC123"))
        self.assertFalse(b.REF_RE.match("a b"))
        self.assertFalse(b.REF_RE.match("123"))

    def test_tx(self):
        d = {"status": "successful", "tx_ref": "X", "amount": 100000, "currency": "UGX"}
        self.assertTrue(b.tx_is_good(d, "X", 100000, "UGX"))
        self.assertFalse(b.tx_is_good(d, "Y", 100000, "UGX"))
        self.assertFalse(b.tx_is_good(d, "X", 200000, "UGX"))
        self.assertFalse(b.tx_is_good(None, "X", 1, "UGX"))


if __name__ == "__main__":
    unittest.main()
