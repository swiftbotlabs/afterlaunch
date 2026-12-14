"""Export the per-token rows behind forward test 2 (launches 10 Dec 06:06 to 13 Dec 12:00 UTC, every launchpad) as a
gzipped CSV for download: public/data/dl/afterlaunch-tokens-2026-12-10-to-13.csv.gz.
Usage: LT_DUMP=dump.json LT_OUT=/tmp/x.json python3 collector/aggregate.py && python3 analysis/export_tokens.py dump.json
Trading flags are as the site uses them: a token that trades at a later checkpoint counts as trading at the earlier ones.
Blank = not observed at that checkpoint (read too late, or not old enough)."""
import csv, gzip, json, sys

CPS = [1, 6, 12, 24, 72]
FROM, TO = "2026-12-10T06:06:00Z", "2026-12-13T12:00:00Z"

def main(dump, out="public/data/dl/afterlaunch-tokens-2026-12-10-to-13.csv.gz"):
    rows = sorted((r for r in json.load(open(dump)) if FROM <= (r.get("created_at") or "") < TO), key=lambda r: (r["created_at"], r["token"]))
    with gzip.open(out, "wt", newline="", compresslevel=9) as fh:
        w = csv.writer(fh)
        w.writerow(["launchpad", "mint", "launch_pool", "launched_at_utc", "first_seen_age_h", "first_hour_traders", "first_hour_bucket",
                    "copy_of_recent_name"] + [f"trading_at_{t}h" for t in CPS] + [f"liquid_10k_at_{t}h" for t in CPS] + [f"graduated_by_{t}h" for t in CPS])
        for r in rows:
            ob = {o[0]: o for o in r["obs"]}
            g = lambda t, i: "" if t not in ob else int(bool(ob[t][i]))
            w.writerow([r["dex"], r["token"], r["address"], r["created_at"], r["first_age_h"],
                        "" if r.get("first_traders") is None else r["first_traders"], r.get("bucket") or "", int(bool(r.get("clone")))]
                       + [g(t, 1) for t in CPS] + [g(t, 2) for t in CPS] + [g(t, 3) for t in CPS])
    print(len(rows), "tokens ->", out)

if __name__ == "__main__":
    main(*sys.argv[1:])
