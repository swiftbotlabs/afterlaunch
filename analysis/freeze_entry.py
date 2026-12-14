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

if __name__ == "__main__":
    S = json.load(open(sys.argv[1]))
    print(json.dumps(freeze(S, sys.argv[2] if len(sys.argv) > 2 else None), ensure_ascii=False, indent=1))
