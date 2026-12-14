#!/usr/bin/env python3
"""Same-day, definition-matched listing gap.

For each target age (days), at one sitting:
  1. On chain: sample pump.fun launches from the same 24-hour band of launch times (age +-12 h) from Solana, read each
     token through the CoinGecko API (tokens/multi), as chain_pool.py does (rows kept in chain_pool, label m<age>-<date>).
  2. Listing: right after, read every pump.fun pool the megafilter still lists for that band, then read those pools'
     tokens through the same tokens/multi call.
Both sides use the same line, token level: at least $50 of volume in the last 24 hours across all of the token's pools.
So the only difference left is the one being measured: who is in the denominator.
Writes table matched (one row per band) and prints it.
Usage: matched.py <anchors per band> <launches per anchor> <age_days> [age_days ...]
"""
import json, os, random, sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import chain_sample as cs  # noqa: E402
import chain_pool as cp  # noqa: E402
from collect import get as cg_get, log, iso, now_utc  # noqa: E402

VOL_MIN = 50.0

def db(c):
    c.executescript("""
    create table if not exists matched(
      label text primary key, age_days real, band_from text, band_to text,
      chain_n int, chain_trading int, chain_read_from text, chain_read_to text,
      listed int, listed_trading int, listed_pool_trading int, listing_read_at text);
    """)

def token_vols(addrs):
    """Token-level 24 h volume (all pools) for each address, from the CoinGecko API, 30 per call."""
    out = {}
    for i in range(0, len(addrs), 30):
        d = cg_get("/networks/solana/tokens/multi/" + ",".join(addrs[i:i + 30]))
        for t in d.get("data", []):
            a = t["attributes"]
            out[a["address"]] = float((a.get("volume_usd") or {}).get("h24") or 0)
    return out

def listing(age_h):
    """Every pump.fun pool the megafilter still lists for launches age_h +- 12 h ago, with its base token."""
    pools = []
    for page in range(1, 101):
        d = cg_get("/pools/megafilter", {"networks": "solana", "dexes": "pump-fun", "pool_created_hour_min": age_h - 12,
                                         "pool_created_hour_max": age_h + 12, "sort": "pool_created_at_desc", "page": page,
                                         "include": "base_token"})
        data = d.get("data", [])
        for p in data:
            a = p["attributes"]
            tok = ((p.get("relationships") or {}).get("base_token") or {}).get("data", {}).get("id", "")
            pools.append((a["address"], tok.split("_", 1)[-1], float((a.get("volume_usd") or {}).get("h24") or 0)))
        if len(data) < 20:
            break
    return pools

def main():
    k, m = int(sys.argv[1]), int(sys.argv[2])
    ages = [float(x) for x in sys.argv[3:]]
    c = cp.db()
    db(c)
    day = os.environ.get("LT_LABEL_DAY") or now_utc().strftime("%m%d")
    for age in ages:
        label = f"m{age:g}-{day}"
        ref_slot = cs.rpc("getSlot", [])
        ref_slot, ref_ts = cs.block_time(ref_slot - 50)
        lo, hi = ref_ts - (age + 0.5) * 86400, ref_ts - (age - 0.5) * 86400
        t0 = iso(now_utc())
        times = [int(lo + (i + random.random()) * (hi - lo) / k) for i in range(k)]
        for i, ts in enumerate(times):
            try:
                cp.anchor(c, ts, ref_slot, ref_ts, m, label)
            except Exception as e:
                log("ERROR matched anchor", label, i, repr(e)[:200])
        t1 = iso(now_utc())
        # the on-chain band is fixed by launch time; the listing band is relative to now, so shift it by the minutes spent
        drift_h = (now_utc().timestamp() - ref_ts) / 3600
        pools = listing(round(age * 24 + drift_h))
        t2 = iso(now_utc())
        vols = token_vols(sorted({p[1] for p in pools if p[1]}))
        lt = sum(1 for p in pools if vols.get(p[1], 0) >= VOL_MIN)
        lpt = sum(1 for p in pools if p[2] >= VOL_MIN)
        n, a = c.execute("select count(*), sum(vol_h24 >= ?) from chain_pool where label=?", (VOL_MIN, label)).fetchone()
        band_from = iso(datetime.fromtimestamp(lo, timezone.utc))
        band_to = iso(datetime.fromtimestamp(hi, timezone.utc))
        c.execute("insert or replace into matched values(?,?,?,?,?,?,?,?,?,?,?,?)",
                  (label, age, band_from, band_to, n, a or 0, t0, t1, len(pools), lt, lpt, t2))
        c.commit()
        log(f"matched {label}: chain {a}/{n} listed {lt}/{len(pools)} (pool-level {lpt}) chain {t0}..{t1} listing {t2}")

if __name__ == "__main__":
    main()
