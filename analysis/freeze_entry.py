"""Freeze the listing-gap figure quoted on the site, in the README and in the entry.

Reads a stats.json written by collector/aggregate.py and prints the ENTRY object (JSON) used by public/app.js and
worker/src/ssr.js, built from listing_gap: the median and range of every 6-hourly listing reading of month-old pump.fun
pools up to a cut-off time, divided by the pooled on-chain share.
Usage: python3 analysis/freeze_entry.py stats.json [readings up to, ISO time]
"""
import json, statistics, sys
from datetime import datetime

MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

def day(iso):
    d = datetime.strptime(iso[:10], "%Y-%m-%d")
    return f"{d.day} {MON[d.month - 1]}"

def pct(p):
    return (f"{p:.2f}" if p < 1 else f"{p:.1f}") + "%"

def times(x):
    return f"{x:.0f}" if x >= 10 else f"{x:.1f}"

def freeze(S, until=None):
    g = S["listing_gap"]
    p = g["pool"]
    rs = [r for r in g["readings"] if not until or r["taken_at"] <= until]
    ls = [r["listed_trading"] for r in rs]
    xs = [r["listed_trading"] / p["trading"] for r in rs]
    med_l, med_x = statistics.median(ls), statistics.median(xs)
    return {
        "day": day(p["sampled_to"]),
        "span": f"{day(rs[0]['taken_at'])}–{day(rs[-1]['taken_at'])}".replace(" Dec–", "–") if rs[0]["taken_at"][:7] == rs[-1]["taken_at"][:7] else f"{day(rs[0]['taken_at'])}–{day(rs[-1]['taken_at'])}",
        "readings": str(len(rs)),
        "listed": pct(med_l), "listedRange": f"{pct(min(ls))[:-1]}–{pct(max(ls))}",
        "listedN": f"{min(r['listed'] for r in rs)} to {max(r['listed'] for r in rs)}",
        "onchain": pct(p["trading"]), "ci": f"{pct(p['ci'][0])[:-1]}–{pct(p['ci'][1])}",
        "n": f"{p['n']:,}", "k": f"{p['trading_n']:,}", "ages": f"{p['age_days'][0]} to {p['age_days'][1]} days",
        "times": f"about {times(med_x)} times", "timesRange": f"{times(min(xs))} to {times(max(xs))} times",
        "_check": {"median_x": round(med_x, 2), "min_x": round(min(xs), 2), "max_x": round(max(xs), 2),
                   "readings_above_ci_top": sum(1 for v in ls if v > p["ci"][1]), "n_readings": len(rs),
                   "median_x_vs_ci": [round(med_l / p["ci"][1], 1), round(med_l / p["ci"][0], 1) if p["ci"][0] else None]},
    }

def freeze_matched(S, day_label):
    """The same-day, definition-matched gap: bands whose label ends with -<day_label> (e.g. 1214), pooled and per band."""
    labels = day_label.split(",")  # one sitting ("1214") or several ("1214,1215")
    ms = [m for m in S.get("matched") or [] if m["label"].rsplit("-", 1)[-1] in labels]
    n = sum(m["chain_n"] for m in ms); k = sum(m["chain_trading_n"] for m in ms)
    ln = sum(m["listed"] for m in ms); lk = sum(m["listed_trading_n"] for m in ms)
    import math
    z = 1.96
    def wilson(a, b):
        p = a / b; d = 1 + z * z / b; c = p + z * z / (2 * b); h = z * math.sqrt(p * (1 - p) / b + z * z / (4 * b * b))
        return 100 * max(0.0, (c - h) / d), 100 * min(1.0, (c + h) / d)
    on, li = 100 * k / n, 100 * lk / ln
    lo, hi = wilson(k, n)
    per = []
    for m in ms:
        if m["chain_trading_n"]:
            per.append(m["listed_trading"] / m["chain_trading"])
        else:  # nothing still trading on chain that day: bound the ratio with the top of the on-chain interval
            per.append(m["listed_trading"] / wilson(0, m["chain_n"])[1])
    ages = sorted(m["age_days"] for m in ms)
    days = sorted({m["read_to"][:10] for m in ms})
    span = day(ms[0]["read_to"]) if len(days) == 1 else f"{day(days[0] + 'T12:00:00Z').split()[0]}–{day(days[-1] + 'T12:00:00Z')}"
    launch_days = len({m["band_from"][:10] for m in ms})
    # 95% interval of the pooled ratio (listed share / on-chain share), Katz log method
    rr = (lk / ln) / (k / n) if k else None
    se = math.sqrt(1 / lk - 1 / ln + 1 / k - 1 / n) if k and lk else None
    rr_lo, rr_hi = (rr * math.exp(-z * se), rr * math.exp(z * se)) if se else (None, None)
    per_day = []
    for d in days:
        md = [m for m in ms if m["read_to"][:10] == d]
        a, b = sum(m["listed_trading_n"] for m in md), sum(m["listed"] for m in md)
        c, e = sum(m["chain_trading_n"] for m in md), sum(m["chain_n"] for m in md)
        per_day.append(f"{times((a / b) / (c / e))} times on {day(d + 'T12:00:00Z')}" if c else f"n/a on {day(d + 'T12:00:00Z')}")
    return {"day": span, "sittings": str(len(days)), "rrci": f"{times(rr_lo)} to {times(rr_hi)} times" if rr_lo else "n/a",
            "perDay": " and ".join(per_day), "launch_days": str(launch_days), "bands": str(len(ms)), "ages": f"{ages[0]:g} to {ages[-1]:g} days",
            "listed": pct(li), "ln": f"{ln:,}", "lk": f"{lk:,}", "onchain": pct(on), "n": f"{n:,}", "k": f"{k:,}",
            "ci": f"{pct(lo)[:-1]}–{pct(hi)}", "times": f"about {times(li / on)} times" if on else "n/a",
            "range": f"{times(min(per))} to {times(max(per))} times",
            "_per": [{"age": m["age_days"], "listed": f"{m['listed_trading_n']}/{m['listed']}", "chain": f"{m['chain_trading_n']}/{m['chain_n']}", "x": round(x, 1)} for m, x in zip(ms, per)]}

def freeze_series(S, end_day):
    """Day by day: 6-hourly listing readings up to end_day (YYYY-MM-DD) grouped by day, each day's median listed share
    against the pooled on-chain share. Matches the site's 'Day by day' table."""
    g = S["listing_gap"]
    rs = [r for r in g["readings"] if r["taken_at"][:10] <= end_day]
    by = {}
    for r in rs:
        by.setdefault(r["taken_at"][:10], []).append(r["listed_trading"])
    def med(v):
        v = sorted(v); k = len(v) // 2
        return v[k] if len(v) % 2 else (v[k - 1] + v[k]) / 2
    x = [med(v) / g["pool"]["trading"] for v in by.values()]
    ds = sorted(by)
    return {"from": day(ds[0] + "T12:00:00Z"), "to": day(ds[-1] + "T12:00:00Z"), "days": str(len(ds)), "readings": str(len(rs)),
            "listedRange": f"{pct(min(r['listed_trading'] for r in rs))[:-1]}–{pct(max(r['listed_trading'] for r in rs))}",
            "xRange": f"{times(min(x))} to {times(max(x))} times"}

if __name__ == "__main__":
    S = json.load(open(sys.argv[1]))
    print(json.dumps(freeze(S, sys.argv[2] if len(sys.argv) > 2 else None), ensure_ascii=False, indent=1))
