"""Tests for the survival numbers: interval maths, the Kaplan-Meier chaining with censoring, and an end-to-end run
of collector/aggregate.py on a synthetic registry whose right answers are worked out by hand.
Run: python3 -m unittest discover -s tests"""
import json, math, os, sqlite3, subprocess, sys, tempfile, unittest
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Tests never touch the live data files: every output goes to a temp dir, and the run fails if public/data changed.
import hashlib  # noqa: E402
_TMP_OUT = tempfile.mkdtemp()
os.environ["LT_OUT"] = os.path.join(_TMP_OUT, "stats.json")
os.environ.pop("LT_DUMP", None)
PUBLIC_DATA = os.path.join(ROOT, "public", "data")

def _snapshot():
    out = {}
    for n in sorted(os.listdir(PUBLIC_DATA)) if os.path.isdir(PUBLIC_DATA) else []:
        if not os.path.isfile(os.path.join(PUBLIC_DATA, n)):
            continue
        with open(os.path.join(PUBLIC_DATA, n), "rb") as fh:
            out[n] = hashlib.sha256(fh.read()).hexdigest()
    return out

_BEFORE = _snapshot()

def tearDownModule():
    assert _snapshot() == _BEFORE, "a test wrote to public/data"
sys.path.insert(0, os.path.join(ROOT, "collector"))
sys.path.insert(0, os.path.join(ROOT, "analysis"))
import aggregate  # noqa: E402
import forward_test  # noqa: E402


class Intervals(unittest.TestCase):
    def test_wilson_known_value(self):
        lo, hi = aggregate.wilson(10, 100)  # textbook: 5.52% to 17.44%
        self.assertAlmostEqual(lo, 5.52, places=1)
        self.assertAlmostEqual(hi, 17.44, places=1)

    def test_wilson_zero_successes_has_positive_upper_bound(self):
        lo, hi = aggregate.wilson(0, 1000)
        self.assertEqual(lo, 0.0)
        self.assertTrue(0 < hi < 0.5)

    def test_wilson_empty(self):
        self.assertEqual(aggregate.wilson(0, 0), (None, None))

    def test_km_interval_contains_estimate_and_stays_in_range(self):
        km = aggregate.KM().reset(300, 1000).step(300, 60).step(60, 12)
        s = 100 * km.s
        lo, hi = km.ci(60)
        self.assertAlmostEqual(s, 30 * 0.2 * 0.2, places=6)
        self.assertTrue(0 <= lo < s < hi <= 100)

    def test_km_interval_narrows_with_more_tokens(self):
        small = aggregate.KM().reset(20, 100).ci(100)
        big = aggregate.KM().reset(2000, 10000).ci(10000)
        self.assertLess(big[1] - big[0], small[1] - small[0])

    def test_km_greenwood_matches_closed_form_for_one_step(self):
        # one step: Greenwood variance of log S = (1-p)/(n p); log-log interval S^exp(+-z se/|log S|)
        n, a = 400, 100
        km = aggregate.KM().reset(a, n)
        p = a / n
        se = math.sqrt((1 - p) / (n * p)) / abs(math.log(p))
        lo, hi = km.ci(n)
        self.assertAlmostEqual(lo, round(100 * p ** math.exp(1.96 * se), 2), places=2)
        self.assertAlmostEqual(hi, round(100 * p ** math.exp(-1.96 * se), 2), places=2)

    def test_km_all_dead_uses_rule_of_three(self):
        lo, hi = aggregate.KM().reset(0, 300).ci(300)
        self.assertEqual((lo, hi), (0.0, 1.0))


class Chaining(unittest.TestCase):
    def test_chained_multiplies_conditional_shares(self):
        pts = {1: [1000, 400], 6: [1000, 100], 24: [600, 50]}
        prs = {(1, 6): [400, 100], (6, 24): [80, 20]}  # 20 of the 100 were too young for 24 h: censored
        out = aggregate.chained(pts, prs)
        self.assertEqual([p["t"] for p in out], [1, 6, 24])
        self.assertAlmostEqual(out[1]["trading"], 40 * 100 / 400)
        self.assertAlmostEqual(out[2]["trading"], 10 * 20 / 80)
        self.assertTrue(all(p["ci"][0] <= p["trading"] <= p["ci"][1] for p in out))

    def test_chained_never_rises_without_pairs(self):
        out = aggregate.chained({1: [100, 10], 6: [100, 30]}, {})
        self.assertLessEqual(out[1]["trading"], out[0]["trading"])

    def test_chained_skips_small_groups(self):
        out = aggregate.chained({1: [aggregate.MIN_N - 1, 5]}, {})
        self.assertEqual(out, [])


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


class EndToEnd(unittest.TestCase):
    """400 pump.fun launches 10 days ago. At 1 h, tokens 0-239 trade. At 6 h every token is read and 0-79 trade.
    At 24 h only tokens 0-49 and 200-399 are read (the rest are censored), and 0-19 plus 300-309 trade.
    Death is absorbing: a token seen trading later was not dead before, so 300-309 count as alive at 1 h and 6 h too.
    Alive at 1 h: 250 of 400 = 62.5%. At 6 h: 90 of the 250 -> 62.5% x 90/250 = 22.5%.
    At 24 h: of the 90 alive at 6 h, 60 were read at 24 h (30 censored) and 30 trade -> 22.5% x 30/60 = 11.25%.
    A plain cross-section at 24 h would say 30/250 = 12%.
    Windows: the 1-day checkpoint uses the 6 hours before it, so it never reaches back to the launch hour."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        db = os.path.join(cls.tmp, "t.db")
        os.environ["LT_DB"] = db
        import collect  # creates the schema
        collect.DB = db
        c = collect.db()
        t0 = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(days=10)
        vol = lambda h1=0, h6=0, h24=0: json.dumps({"volume_usd": {"h1": h1, "h6": h6, "h24": h24}, "transactions": {}})
        for i in range(400):
            a = f"pool{i:04d}"
            c.execute("insert into pools(address, dex, kind, token, name, symbol, created_at, first_seen_at, first_age_h, first_reserve) values (?,?,?,?,?,?,?,?,?,?)",
                      (a, "pump-fun", "launch", f"mint{i:04d}", f"Token {i}", f"T{i}", iso(t0 + timedelta(seconds=i)), iso(t0), 0.5, 5000))
            c.execute("insert into first2(address, json) values (?,?)", (a, vol(h1=100 if i < 240 else 0)))
            c.execute("insert into checks(address, target_age_h, taken_at, age_h, reserve, vol_h24) values (?,?,?,?,?,?)", (a, 6, iso(t0), 6.0, 5000, 0))
            c.execute("insert into checks2(address, target_age_h, json) values (?,?,?)", (a, 6, vol(h1=100 if i < 80 else 0)))
            if i < 50 or i >= 200:
                alive = i < 20 or 300 <= i < 310
                c.execute("insert into checks(address, target_age_h, taken_at, age_h, reserve, vol_h24) values (?,?,?,?,?,?)", (a, 24, iso(t0), 24.0, 5000, 100 if alive else 0))
                # the 1-day reading is judged on its 6-hour window; a launch-hour-sized h24 value must not count
                c.execute("insert into checks2(address, target_age_h, json) values (?,?,?)", (a, 24, vol(h6=100 if alive else 0, h24=500)))
        c.commit(); c.close()
        out = os.path.join(cls.tmp, "stats.json")
        assert not os.path.abspath(out).startswith(PUBLIC_DATA)
        env = dict(os.environ, LT_DB=db, LT_OUT=out)
        subprocess.run([sys.executable, os.path.join(ROOT, "collector", "aggregate.py")], env=env, check=True, capture_output=True)
        cls.S = json.load(open(out))
        cls.pf = next(l for l in cls.S["launchpads"] if l["id"] == "pump-fun")
        cls.at = {p["t"]: p for p in cls.pf["curve"]}

    def test_curve_matches_hand_computation(self):
        self.assertAlmostEqual(self.at[1]["trading"], 62.5)
        self.assertAlmostEqual(self.at[6]["trading"], 22.5)
        self.assertAlmostEqual(self.at[24]["trading"], 11.25, places=2)

    def test_cross_section_kept_for_reference(self):
        self.assertAlmostEqual(self.at[24]["trading_cross"], 12.0)

    def test_censored_counts(self):
        self.assertEqual(self.at[6]["censored"], 0)
        self.assertEqual(self.at[24]["censored"], 30)
        self.assertEqual(self.at[24]["pair_n"], 60)

    def test_intervals_present_and_ordered(self):
        for p in self.pf["curve"]:
            lo, hi = p["ci"]
            self.assertTrue(0 <= lo <= p["trading"] <= hi <= 100, p)

    def test_half_life_between_first_hour_and_six_hours(self):
        h = self.pf["half_life"]["h"]
        self.assertTrue(1 < h < 6, h)

    def test_sensitivity_curves_ordered_by_threshold(self):
        # a stricter volume line can only keep fewer tokens trading: $10 >= $50 >= $250 >= $1,000 at every age
        for l in self.S["launchpads"]:
            s = l.get("sensitivity") or {}
            if not s:
                continue
            main = {p["t"]: p["trading"] for p in l["curve"] if p.get("trading") is not None}
            by = {k: {p["t"]: p["trading"] for p in v if p.get("trading") is not None} for k, v in s.items()}
            for t, m in main.items():
                vals = [by.get("10", {}).get(t), m, by.get("250", {}).get(t), by.get("1000", {}).get(t)]
                vals = [v for v in vals if v is not None]
                self.assertEqual(vals, sorted(vals, reverse=True), (l.get("id"), t, vals))

    def test_no_rate_from_too_few_tokens(self):
        for l in self.S["launchpads"]:
            for p in l["curve"]:
                self.assertGreaterEqual(p["n"], aggregate.MIN_N)


class ForwardTest(unittest.TestCase):
    def row(self, created, bucket, alive):
        return {"dex": "pump-fun", "created_at": created, "first_age_h": 1.0, "bucket": bucket, "obs": [[24, int(alive), 0, 0]]}

    def test_only_tokens_after_publication_count(self):
        rows = [self.row("2026-12-09T10:00:00Z", "50-199", True)] * 50 + [self.row("2026-12-10T01:00:00Z", "0-9", False)] * 50
        res = forward_test.run(rows)
        self.assertEqual(res["50+"]["n"], 0)
        self.assertEqual(res["under 10"]["n"], 50)

    def test_order_and_ratio(self):
        rows = ([self.row("2026-12-10T01:00:00Z", "0-9", i < 1) for i in range(200)]
                + [self.row("2026-12-10T01:00:00Z", "10-49", i < 5) for i in range(100)]
                + [self.row("2026-12-10T01:00:00Z", "200+", i < 20) for i in range(100)])
        res = forward_test.run(rows)
        self.assertTrue(res["order_holds"])
        self.assertEqual(res["ratio_50_vs_under10"], 40.0)
        self.assertTrue(res["ratio_over_10"])


class ListingGap(unittest.TestCase):
    """The frozen listing-gap figure: median and range of the per-reading ratios against one pooled share."""
    def test_median_and_range(self):
        import freeze_entry
        S = {"listing_gap": {"pool": {"n": 10000, "trading_n": 50, "trading": 0.5, "ci": [0.38, 0.66], "age_days": [27, 33],
                                      "sampled_to": "2026-12-14T13:30:00Z"},
                             "readings": [{"taken_at": f"2026-12-{d:02d}T00:00:00Z", "listed": 200 + d, "listed_trading": v}
                                          for d, v in ((8, 2.0), (9, 5.0), (10, 10.0), (11, 20.0), (15, 99.0))]}}
        E = freeze_entry.freeze(S, "2026-12-14T23:00:00Z")  # the 15 Dec reading is after the cut-off
        self.assertEqual(E["readings"], "4")
        self.assertEqual(E["listed"], "7.5%")          # median of 2, 5, 10, 20
        self.assertEqual(E["times"], "about 15 times")  # 7.5 / 0.5
        self.assertEqual(E["timesRange"], "4.0 to 40 times")
        self.assertEqual(E["span"], "8–11 Dec")
        self.assertEqual(E["n"], "10,000")


class MatchedGap(unittest.TestCase):
    """Same-day matched gap: pooled shares, per-band ratios, and a band with no on-chain survivor bounded, not infinite."""
    def test_pooled_and_bounded(self):
        import freeze_entry
        band = lambda age, ln, lk, n, k: {"label": f"m{age}-1214", "age_days": age, "listed": ln, "listed_trading_n": lk,
                                           "listed_trading": 100 * lk / ln, "chain_n": n, "chain_trading_n": k,
                                           "chain_trading": 100 * k / n, "read_to": "2026-12-14T18:00:00Z",
                                           "band_from": f"2026-11-{44 - age}T05:00:00Z"}
        S = {"matched": [band(30, 200, 10, 2000, 5), band(31, 200, 6, 2000, 0), band(29, 100, 1, 1000, 1)]}
        M = freeze_entry.freeze_matched(S, "1214")
        self.assertEqual((M["lk"], M["ln"], M["k"], M["n"]), ("17", "500", "6", "5,000"))
        self.assertEqual(M["listed"], "3.4%")
        self.assertEqual(M["onchain"], "0.12%")
        self.assertEqual(M["times"], "about 28 times")
        self.assertEqual(M["range"], "10 to 20 times")  # 29 d: 1%/0.1%; 30 d: 5%/0.25%; 31 d: 3% / 0.19% (top of the 0-of-2,000 interval) = 15.6
        self.assertEqual(M["ages"], "29 to 31 days")
        # 95% interval of the pooled ratio, Katz log method: 28.3 x exp(+-1.96 * 0.4725) = 11.2 to 71.5
        self.assertEqual(M["rrci"], "11 to 72 times")
        self.assertEqual(M["perDay"], "28 times on 14 Dec")

    def test_two_sittings(self):
        import freeze_entry
        b = lambda lab, day, ln, lk, n, k: {"label": lab, "age_days": 30, "listed": ln, "listed_trading_n": lk, "listed_trading": 100 * lk / ln,
                                            "chain_n": n, "chain_trading_n": k, "chain_trading": 100 * k / n,
                                            "read_to": f"2026-12-{day}T05:00:00Z", "band_from": f"2026-11-{day}T05:00:00Z"}
        S = {"matched": [b("m30-1214", 14, 200, 10, 2000, 4), b("m30-1215", 15, 300, 9, 3000, 3), b("m30-1216", 16, 100, 50, 1000, 1)]}
        M = freeze_entry.freeze_matched(S, "1214,1215")  # the 16 Dec band is left out
        self.assertEqual((M["lk"], M["ln"], M["k"], M["n"], M["bands"], M["sittings"]), ("19", "500", "7", "5,000", "2", "2"))
        self.assertEqual(M["day"], "14–15 Dec")
        self.assertEqual(M["perDay"], "25 times on 14 Dec and 30 times on 15 Dec")


if __name__ == "__main__":
    unittest.main()
