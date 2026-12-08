#!/usr/bin/env python3
"""Turn the registry (data/longtail.db) into the public stats file (site/data/stats.json).

Definitions (also shown on the Method page):
- A token is the base token of a pool opened on a launchpad dex. Its launch time is that pool's creation time.
- At each checkpoint we read every pool of the token we know of (the launch pool + any later pool of the same token
  on a graduation venue).
- Trading: at least $50 of volume across its pools in the hour before the checkpoint (1h, 6h), the 6 hours before
  it (12h) or the 24 hours before it (1 day and later). A reading taken more than 25% (+1 h) after the checkpoint is not used.
- Real liquidity: at least $10,000 of liquidity in one pool.
- Graduated: the token has a pool on a graduation venue opened at least a minute after its launch and by the checkpoint.
- Only tokens we first saw before they were 90 hours old count, because the source listing drops inactive pools
  after about four days; older first sightings would leave out the dead.
"""
import json, os, sqlite3, sys, math
from datetime import datetime, timezone, timedelta

DB = os.environ.get("LT_DB", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "longtail.db"))
OUT = os.environ.get("LT_OUT", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "data", "stats.json"))
CHECKS = [1, 6, 12, 24, 72, 168, 336, 720]
VOL_MIN = 50.0
LIQ_MIN = 10000.0
MAX_FIRST_AGE = 90.0
MIN_N = 30
GRAD_GAP_S = 60
# where each launchpad's bonding curve migrates to; other venues do not count as graduation
GRAD_VENUES = {"pump-fun": {"pumpswap"}, "letsbonk-fun": {"raydium", "raydium-cpmm"}, "raydium-launchlab": {"raydium", "raydium-cpmm"},
               "meteora-dbc": {"meteora-damm-v2", "meteora"}, "bags-fm": {"meteora-damm-v2", "meteora"},
               "boop-fun": {"raydium", "meteora-damm-v2"}, "moonit": {"raydium", "meteora", "meteora-damm-v2"},
               "moonshot": {"raydium", "meteora", "meteora-damm-v2"}}
ALL_DEST = {"pumpswap", "raydium", "raydium-clmm", "meteora-damm-v2", "meteora", "orca"}  # a pool opened in the same minute as the launch is a multi-venue launch, not a graduation  # do not publish a rate built on fewer tokens

NAMES = {
    "pump-fun": "pump.fun", "letsbonk-fun": "LetsBonk", "raydium-launchlab": "Raydium LaunchLab",
    "meteora-dbc": "Meteora DBC", "bags-fm": "Bags", "boop-fun": "boop", "moonit": "Moonit", "heaven": "Heaven",
    "daos-fun": "daos.fun", "printr-v2": "Printr", "metadao": "MetaDAO", "stonkfun": "stonk.fun",
    "virtuals-solana": "Virtuals", "clanker-solana": "Clanker", "wavebreak": "Wavebreak", "token-mill": "Token Mill",
    "moonshot": "Moonshot", "memefun": "meme.fun", "easya-kickstart": "EasyA Kickstart", "zora": "Zora",
}

def now():
    return datetime.now(timezone.utc)

def parse(s):
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)

def fnum(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0

def window_activity(js, win):
    if not js:
        return 0.0, 0
    d = json.loads(js)
    vol = fnum((d.get("volume_usd") or {}).get(win))
    t = (d.get("transactions") or {}).get(win) or {}
    return vol, (t.get("buys") or 0) + (t.get("sells") or 0)

def pct(a, b):
    return None if not b else round(100.0 * a / b, 2)

def main():
    c = sqlite3.connect(DB, timeout=60)
    c.row_factory = sqlite3.Row
    t_now = now()
    launches = c.execute("""select address, dex, token, name, symbol, created_at, first_age_h, first_reserve, first_traders_h24
                            from pools where kind='launch'""").fetchall()
    dests = {}
    for r in c.execute("select address, token, dex, created_at from pools where kind='dest'"):
        dests.setdefault(r["token"], []).append(r)
    checks = {}
    for r in c.execute("""select k.address, k.target_age_h, k.age_h, k.reserve, k.vol_h24, k2.json
                          from checks k left join checks2 k2 on k2.address=k.address and k2.target_age_h=k.target_age_h"""):
        checks[(r["address"], r["target_age_h"])] = r
    first2 = {r[0]: r[1] for r in c.execute("select address, json from first2")}

    # copycats: a launch whose name (case/space-insensitive) was already used by another launch in the previous 24 h
    norm = lambda n: " ".join((n or "").lower().split())
    seen_names = {}
    clone = {}
    for L in sorted(launches, key=lambda r: r["created_at"]):
        k = norm(L["name"])
        t0 = parse(L["created_at"])
        prev = seen_names.get(k)
        clone[L["address"]] = bool(k) and prev is not None and (t0 - prev).total_seconds() <= 86400
        seen_names[k] = t0
    cl = {}  # dex -> kind -> checkpoint -> [n, trading]
    per = {}  # dex -> checkpoint -> counters
    pred = {}  # dex -> bucket -> checkpoint -> [n, alive]
    survivors = []
    launched = {}  # dex -> day -> count
    for L in launches:
        dex = L["dex"]
        created = parse(L["created_at"])
        day = created.strftime("%Y-%m-%d")
        launched.setdefault(dex, {}).setdefault(day, 0)
        launched[dex][day] += 1
        if L["first_age_h"] is None or L["first_age_h"] > MAX_FIRST_AGE:
            continue
        venues = GRAD_VENUES.get(dex, ALL_DEST)
        tok_all = dests.get(L["token"], [])
        tok_dests = [x for x in tok_all if x["dex"] in venues]
        # first-hour activity bucket (only for tokens first seen within 2.5 h)
        bucket = None
        if L["first_age_h"] <= 2.5 and L["address"] in first2:
            d = json.loads(first2[L["address"]])
            tr = ((d.get("transactions") or {}).get("h1") or {}).get("unique_traders")
            tr6 = ((d.get("transactions") or {}).get("h6") or {}).get("unique_traders")
            v = tr6 if tr6 is not None else tr
            if v is not None:
                bucket = "0-9" if v < 10 else "10-49" if v < 50 else "50-199" if v < 200 else "200+"
        latest = None
        for t in CHECKS:
            if t == 1:
                if not (L["first_age_h"] <= 2.5 and L["address"] in first2):
                    continue
                vol, _ = window_activity(first2[L["address"]], "h1")
                trading = vol >= VOL_MIN
                liquid = (L["first_reserve"] or 0) >= LIQ_MIN
                grad = any(created + timedelta(seconds=GRAD_GAP_S) <= parse(x["created_at"]) <= created + timedelta(hours=1) for x in tok_dests)
            else:
                k = checks.get((L["address"], t))
                if k is None or k["age_h"] is None and k["json"] is not None:
                    continue
                if k["age_h"] is not None and k["age_h"] > t * 1.25 + 1:
                    continue  # read too late to stand for this checkpoint
                win = "h1" if t < 12 else "h6" if t < 24 else "h24"
                vol, _ = window_activity(k["json"], win)
                if k["json"] is None and win == "h24":
                    vol = k["vol_h24"] or 0
                res = k["reserve"] or 0
                for x in tok_all:
                    kd = checks.get((x["address"], t))
                    if kd is not None:
                        v2, _ = window_activity(kd["json"], win)
                        vol += v2
                        res = max(res, kd["reserve"] or 0)
                trading = vol >= VOL_MIN
                liquid = res >= LIQ_MIN
                grad = any(created + timedelta(seconds=GRAD_GAP_S) <= parse(x["created_at"]) <= created + timedelta(hours=t) for x in tok_dests)
                latest = (t, trading, liquid, res)
            s = per.setdefault(dex, {}).setdefault(t, {"n": 0, "trading": 0, "liquid": 0, "grad": 0})
            s["n"] += 1; s["trading"] += trading; s["liquid"] += liquid; s["grad"] += grad
            if bucket:
                p = pred.setdefault(dex, {}).setdefault(bucket, {}).setdefault(t, [0, 0])
                p[0] += 1; p[1] += trading
            q = cl.setdefault(dex, {}).setdefault("clone" if clone.get(L["address"]) else "original", {}).setdefault(t, [0, 0])
            q[0] += 1; q[1] += trading
        if latest and latest[0] >= 72 and latest[2]:
            survivors.append({"token": L["token"], "pool": L["address"], "name": L["name"], "symbol": L["symbol"],
                              "dex": dex, "created_at": L["created_at"], "age_checked_h": latest[0],
                              "reserve_usd": round(latest[3])})

    lps = []
    for dex, cps in per.items():
        curve = []
        for t in CHECKS:
            s = cps.get(t)
            if not s or s["n"] < MIN_N:
                continue
            curve.append({"t": t, "n": s["n"], "trading": pct(s["trading"], s["n"]),
                          "liquid": pct(s["liquid"], s["n"]), "grad": pct(s["grad"], s["n"])})
        # half-life: first checkpoint where trading share falls under 50%, log-time interpolation
        half = None
        prev = None
        for pt in curve:
            if pt["trading"] < 50:
                if prev is None:
                    half = {"lt": pt["t"]}
                else:
                    a, b = math.log(prev["t"]), math.log(pt["t"])
                    fa, fb = prev["trading"], pt["trading"]
                    x = a + (fa - 50) / (fa - fb) * (b - a) if fa != fb else b
                    half = {"h": round(math.exp(x), 1)}
                break
            prev = pt
        days = launched.get(dex, {})
        last24 = sum(1 for L in launches if L["dex"] == dex and (t_now - parse(L["created_at"])).total_seconds() <= 86400)
        pr = []
        for b in ("0-9", "10-49", "50-199", "200+"):
            row = {"bucket": b}
            for t in (24, 72, 168):
                v = pred.get(dex, {}).get(b, {}).get(t)
                if v and v[0] >= MIN_N:
                    row[str(t)] = {"n": v[0], "trading": pct(v[1], v[0])}
            if len(row) > 1:
                pr.append(row)
        ldex = [L for L in launches if L["dex"] == dex]
        clones = sum(1 for L in ldex if clone.get(L["address"]))
        copy = {"share": pct(clones, len(ldex)), "curves": {}}
        for kind in ("original", "clone"):
            copy["curves"][kind] = [{"t": t, "n": v[0], "trading": pct(v[1], v[0])}
                                    for t, v in sorted(cl.get(dex, {}).get(kind, {}).items()) if v[0] >= MIN_N]
        lps.append({"id": dex, "copycats": copy, "name": NAMES.get(dex, dex), "launched_24h": last24,
                    "launched_by_day": dict(sorted(days.items())), "curve": curve, "half_life": half,
                    "predictors": pr, "tracked": sum(1 for L in launches if L["dex"] == dex)})
    lps.sort(key=lambda x: -x["launched_24h"])
    survivors.sort(key=lambda x: -x["reserve_usd"])
    chain = []
    try:
        rows = c.execute("""select target_days, count(*), sum(listed), sum(vol_h24 >= ?),
                                   sum(vol_h24 >= ? and reserve >= ?),
                                   sum(dexes != '' and dexes != 'pump-fun'), min(sampled_at), max(sampled_at)
                            from chain_samples group by target_days order by target_days""", (VOL_MIN, VOL_MIN, LIQ_MIN)).fetchall()
        for d, n, listed, trading, liquid, grad, s0, s1 in rows:
            if n >= MIN_N:
                chain.append({"days": d, "t": d * 24, "n": n, "listed": pct(listed, n), "trading": pct(trading, n),
                              "liquid": pct(liquid, n), "grad": pct(grad, n), "sampled_at": s1})
    except sqlite3.OperationalError:
        pass
    calls = c.execute("select coalesce(sum(calls),0) from runs").fetchone()[0]
    first = c.execute("select min(first_seen_at) from pools").fetchone()[0]
    out = {"generated_at": t_now.strftime("%Y-%m-%dT%H:%M:%SZ"), "tracking_since": first,
           "definitions": {"vol_min_usd": VOL_MIN, "liq_min_usd": LIQ_MIN, "max_first_age_h": MAX_FIRST_AGE,
                           "min_n": MIN_N, "checkpoints_h": CHECKS},
           "tokens_tracked": len(launches), "api_calls_logged": calls,
           "launchpads": lps, "survivors": survivors[:50], "chain_pumpfun": chain}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(out, fh, separators=(",", ":"))
    os.replace(tmp, OUT)
    print(f"wrote {OUT}: {len(launches)} launches, {len(lps)} launchpads, {len(survivors)} survivors")

if __name__ == "__main__":
    main()
