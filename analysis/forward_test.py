"""Forward test of the first-hour finding.

The finding was published on 2026-12-09 18:50 UTC from pump.fun tokens launched before then:
  under 10 first-hour traders -> 0.18% still trading a day later (1,115 tokens)
  10-49                       -> 2.4%  (538)
  50+                         -> 14.4% (125)
Pre-registered claims: (1) the order under 10 < 10-49 < 50+ holds on tokens launched AFTER publication;
(2) 50+ tokens are more than ten times as likely to still trade a day later as under-10 tokens;
(3) each held-out rate is reported with its 95% Wilson interval next to the published one.

Usage (second, pre-registered test: analysis/PREREG_forward2.md):
  python3 analysis/forward_test.py dump.json 2026-12-10T06:06:00Z 2026-12-13T12:00:00Z
Usage: LT_DUMP=dump.json LT_OUT=/tmp/x.json python3 collector/aggregate.py   (writes the per-token dump)
       python3 analysis/forward_test.py dump.json [cutoff ISO time]
"""
import json, math, sys

PUBLISHED_AT = "2026-12-09T18:50"
PUBLISHED = {"under 10": (0.18, 1115), "10-49": (2.4, 538), "50+": (14.4, 125)}
Z = 1.96

def wilson(a, n):
    if not n:
        return None, None
    p = a / n; d = 1 + Z * Z / n; c = p + Z * Z / (2 * n); h = Z * math.sqrt(p * (1 - p) / n + Z * Z / (4 * n * n))
    return 100 * max(0.0, (c - h) / d), 100 * min(1.0, (c + h) / d)

def bucket3(b):
    return "under 10" if b == "0-9" else "10-49" if b == "10-49" else "50+"

def run(rows, cutoff=PUBLISHED_AT, dex="pump-fun", until=None):
    out = {b: [0, 0] for b in PUBLISHED}
    for r in rows:
        if r["dex"] != dex or not r.get("bucket") or r["first_age_h"] is None or r["first_age_h"] > 2.5:
            continue
        if (r.get("created_at") or "") < cutoff or (until and r["created_at"] >= until):
            continue
        o24 = next((o for o in r["obs"] if o[0] == 24), None)
        if not o24:
            continue
        b = bucket3(r["bucket"]); out[b][0] += 1; out[b][1] += int(o24[1])
    res = {}
    for b, (n, a) in out.items():
        lo, hi = wilson(a, n)
        res[b] = {"n": n, "alive": a, "pct": round(100 * a / n, 2) if n else None, "ci": [round(lo, 2), round(hi, 2)] if n else None}
    r = [res[b]["pct"] for b in ("under 10", "10-49", "50+")]
    res["order_holds"] = None not in r and r[0] < r[1] < r[2]
    res["ratio_50_vs_under10"] = round(r[2] / r[0], 1) if r[0] else None
    res["ratio_over_10"] = bool(res["ratio_50_vs_under10"] and res["ratio_50_vs_under10"] > 10)
    return res

def load(path):
    """The aggregate dump (JSON) or the downloadable token CSV (.csv or .csv.gz from the site's Data page)."""
    if not path.endswith((".csv", ".csv.gz")):
        return json.load(open(path))
    import csv, gzip
    fh = gzip.open(path, "rt", newline="") if path.endswith(".gz") else open(path, newline="")
    out = []
    for r in csv.DictReader(fh):
        b = r["first_hour_bucket"] or None
        out.append({"dex": r["launchpad"], "created_at": r["launched_at_utc"], "first_age_h": float(r["first_seen_age_h"]), "bucket": b,
                    "obs": [[24, r["trading_at_24h"] == "1"]] if r["trading_at_24h"] != "" else []})
    return out

if __name__ == "__main__":
    rows = load(sys.argv[1])
    cut = sys.argv[2] if len(sys.argv) > 2 else PUBLISHED_AT
    until = sys.argv[3] if len(sys.argv) > 3 else None
    res = run(rows, cut, until=until)
    held = [r for r in rows if r["dex"] == "pump-fun" and (r.get("created_at") or "") >= cut and (not until or r["created_at"] < until)]
    res["launched_from"] = cut
    res["launched_to"] = max((r["created_at"] for r in held if any(o[0] == 24 for o in r["obs"])), default=None)
    res["published"] = {b: {"pct": p, "n": n} for b, (p, n) in PUBLISHED.items()}
    print(json.dumps(res, indent=1))
