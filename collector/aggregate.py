#!/usr/bin/env python3
"""Turn the registry (data/longtail.db) into the public stats file (site/data/stats.json).

Definitions (also shown on the Method page):
- A token is the base token of a pool opened on a launchpad dex. Its launch time is that pool's creation time.
- At each checkpoint we read every pool of the token we know of (the launch pool + any later pool of the same token
  on a graduation venue).
- Trading: at least $50 of volume across its pools in the hour before the checkpoint (1h, 6h), the 6 hours before
  it (12h, 1 day) or the 24 hours before it (3 days and later), or at any later checkpoint (a token that trades later
  was not dead yet). A reading taken more than 25% (+1 h) after the checkpoint is not used.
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
SENS_VOL = [10.0, 250.0, 1000.0]  # other 'still trading' thresholds shown by the sensitivity toggle
LIQ_MIN = 10000.0
MAX_FIRST_AGE = 90.0
MIN_N = 30
GRAD_GAP_S = 60
GRAD_MIN_RES = 1000  # USD in the destination pool when first seen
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

DUMP = [] if os.environ.get("LT_DUMP") else None
Z = 1.96

def wilson(a, n):
    """95% Wilson interval for a share a/n, in percent."""
    if not n:
        return None, None
    p = a / n; d = 1 + Z * Z / n; c = p + Z * Z / (2 * n); h = Z * math.sqrt(p * (1 - p) / n + Z * Z / (4 * n * n))
    return round(100 * max(0.0, (c - h) / d), 2), round(100 * min(1.0, (c + h) / d), 2)

class KM:
    """Kaplan-Meier product with a Greenwood variance and a log-log 95% interval.
    step(n, alive): n tokens at risk (observed at both checkpoints, alive at the earlier one), alive = still trading."""
    def __init__(self):
        self.s, self.v = 1.0, 0.0
    def step(self, n, alive):
        p = alive / n if n else 0.0
        self.s *= p
        self.v = self.v + (1 - p) / (n * p) if p > 0 else float("inf")
        return self
    def reset(self, a, n):
        self.s = a / n if n else 0.0
        self.v = (1 - self.s) / (n * self.s) if self.s > 0 else float("inf")
        return self
    def ci(self, n_last):
        s = self.s
        if s <= 0 or self.v == float("inf"):
            # nothing alive: the upper bound is the rule of three on the last risk set
            return 0.0, round(min(100.0, 300.0 / max(1, n_last)), 2)
        if s >= 1:
            return 100.0, 100.0
        se = math.sqrt(self.v) / abs(math.log(s))
        lo, hi = s ** math.exp(Z * se), s ** math.exp(-Z * se)
        return round(100 * lo, 2), round(100 * hi, 2)

def chained(points, pairs):
    """points: {t: [n, alive]}; pairs: {(t0, t1): [alive at t0 and seen at t1, alive at t1]}.
    Kaplan-Meier style: S(t1) = S(t0) x pair share, so cohorts of different launch hours cannot bend a curve upward."""
    out, sv, prev, km = [], None, None, KM()
    for t in sorted(points):
        n, a = points[t]
        if n < MIN_N:
            continue
        risk = n
        if sv is None:
            sv = 100.0 * a / n; km.reset(a, n)
        else:
            pr2 = pairs.get((prev, t))
            if pr2 and pr2[0] >= MIN_N:
                sv = sv * pr2[1] / pr2[0]; km.step(pr2[0], pr2[1]); risk = pr2[0]
            else:
                sv = min(sv, 100.0 * a / n); km.reset(sv * n / 100.0, n)
        lo, hi = km.ci(risk)
        out.append({"t": t, "n": n, "trading": round(sv, 2), "ci": [lo, hi]})
        prev = t
    return out

def sens_curves(by_thr, main_curve):
    """Survival under other volume thresholds. Where a checkpoint pair is too small to chain, the estimate falls back to a
    cross-section; a stricter threshold can never keep more tokens alive, so each curve is kept on its side of the main one."""
    ref = {p["t"]: p["trading"] for p in main_curve}
    out = {}
    for thr, v in sorted(by_thr.items()):
        cur = chained(*v)
        for p in cur:
            m = ref.get(p["t"])
            if m is None:
                continue
            p["trading"] = min(p["trading"], m) if thr > VOL_MIN else max(p["trading"], m)
        out[str(int(thr))] = cur
    return out

def main():
    c = sqlite3.connect(DB, timeout=300)
    c.row_factory = sqlite3.Row
    t_now = now()
    launches = c.execute("""select address, dex, token, name, symbol, created_at, first_age_h, first_reserve, first_traders_h24
                            from pools where kind='launch'""").fetchall()
    dests = {}
    # A graduation pool carries the liquidity raised on the curve. Most pools opened on these venues hold a few dollars:
    # bots open them for any token, so only pools first seen with real liquidity count as a graduation.
    for r in c.execute("select address, token, dex, created_at from pools where kind='dest' and coalesce(first_reserve, 0) >= ?", (GRAD_MIN_RES,)):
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
    pairs = {}  # dex -> (t0, t1) -> [alive at t0, of those alive at t1]
    gpairs = {}  # (dex, group) -> (t0, t1) -> [alive at t0, of those alive at t1]; groups: original/clone, b:<bucket>
    cohorts = {}  # (dex, launch hour) -> [(launch row, {t: (alive, graduated)})]
    per = {}  # dex -> checkpoint -> counters
    pred = {}  # dex -> bucket -> checkpoint -> [n, alive]
    early = {}  # dex -> first-hour traders bucket -> [n, alive at a day] (tokens first seen within 2.5 h)
    survivors = []
    sens = {}  # dex -> threshold -> (points {t: [n, alive]}, pairs {(t0, t1): [n, alive]})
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
        obs = []
        vols = []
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
                win = "h1" if t < 12 else "h6" if t < 72 else "h24"  # windows never reach back to the launch hour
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
            obs.append([t, trading, liquid, grad])
            vols.append(vol)
        # A token that trades at a later checkpoint was not dead at an earlier one: "still trading at age t"
        # means it traded in the window at t or at any later checkpoint we observed (death is absorbing).
        later = False
        for o in reversed(obs):
            o[1] = o[1] or later
            later = o[1]
        # sensitivity: the same absorbing-death survival under other volume thresholds
        for thr in SENS_VOL:
            al, later2 = [], False
            for (o, v) in reversed(list(zip(obs, vols))):
                a = v >= thr or later2; later2 = a; al.append((o[0], a))
            al.reverse()
            sp, sq = sens.setdefault(dex, {}).setdefault(thr, ({}, {}))
            for tt, a in al:
                x = sp.setdefault(tt, [0, 0]); x[0] += 1; x[1] += a
            for (t0, a0), (t1, a1) in zip(al, al[1:]):
                if a0:
                    x = sq.setdefault((t0, t1), [0, 0]); x[0] += 1; x[1] += a1
        groups = ["clone" if clone.get(L["address"]) else "original"] + (["b:" + bucket] if bucket else [])
        for (t0, a0, _, _), (t1, a1, _, _) in zip(obs, obs[1:]):
            if a0:  # alive at t0 and observed again at t1
                pr2 = pairs.setdefault(dex, {}).setdefault((t0, t1), [0, 0])
                pr2[0] += 1; pr2[1] += a1
                for g in groups:
                    pg = gpairs.setdefault((dex, g), {}).setdefault((t0, t1), [0, 0])
                    pg[0] += 1; pg[1] += a1
        if bucket and L["first_age_h"] <= 2.5:
            o24 = next((o for o in obs if o[0] == 24), None)
            if o24:
                b3 = "under 10" if bucket == "0-9" else "10-49" if bucket == "10-49" else "50+"
                e = early.setdefault(dex, {}).setdefault(b3, [0, 0]); e[0] += 1; e[1] += o24[1]
        if DUMP is not None and obs:
            DUMP.append({"dex": dex, "token": L["token"], "created_at": L["created_at"], "address": L["address"], "first_age_h": L["first_age_h"], "first_reserve": L["first_reserve"],
                         "first_traders": L["first_traders_h24"], "clone": bool(clone.get(L["address"])),
                         "bucket": bucket, "obs": obs})
        if obs:
            hour = L["created_at"][:13]
            cohorts.setdefault((dex, hour), []).append((L, {o[0]: (int(o[1]), int(o[3])) for o in obs}))
        for t, trading, liquid, grad in obs:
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
        # Chain the curve Kaplan-Meier style: S(t1) = S(t0) x share of tokens alive at t0 that are alive at t1,
        # using only tokens observed at both. Cohorts launched at different hours then cannot bend the curve upward.
        # Greenwood 95% interval on the chained curve; censored = alive at t0 but not yet old enough
        # (or not yet re-read) at t1: they leave the risk set instead of counting as dead.
        if curve:
            sv = curve[0]["trading"]
            s0 = cps[curve[0]["t"]]
            km = KM().reset(s0["trading"], s0["n"])
            curve[0]["ci"] = list(km.ci(s0["n"]))
            curve[0]["censored"] = 0
            for i in range(1, len(curve)):
                t0, t1 = curve[i - 1]["t"], curve[i]["t"]
                pr2 = pairs.get(dex, {}).get((t0, t1))
                alive0 = cps[t0]["trading"]
                if pr2 and pr2[0] >= MIN_N:
                    sv = sv * pr2[1] / pr2[0]
                    km.step(pr2[0], pr2[1])
                    curve[i]["trading_cross"] = curve[i]["trading"]
                    curve[i]["trading"] = round(sv, 2)
                    curve[i]["pair_n"] = pr2[0]
                    curve[i]["censored"] = max(0, alive0 - pr2[0])
                    curve[i]["ci"] = list(km.ci(pr2[0]))
                else:
                    sv = min(sv, curve[i]["trading"])
                    curve[i]["trading"] = round(sv, 2)
                    s1 = cps[t1]
                    km.reset(sv * s1["n"] / 100.0, s1["n"])
                    curve[i]["ci"] = list(km.ci(s1["n"]))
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
            for c2 in chained(pred.get(dex, {}).get(b, {}), gpairs.get((dex, "b:" + b), {})):
                if c2["t"] in (24, 72, 168):
                    row[str(c2["t"])] = {"n": c2["n"], "trading": c2["trading"]}
            if len(row) > 1:
                pr.append(row)
        ldex = [L for L in launches if L["dex"] == dex]
        clones = sum(1 for L in ldex if clone.get(L["address"]))
        copy = {"share": pct(clones, len(ldex)), "curves": {}}
        for kind in ("original", "clone"):
            copy["curves"][kind] = chained(cl.get(dex, {}).get(kind, {}), gpairs.get((dex, kind), {}))
        es = [{"bucket": b, "n": early.get(dex, {}).get(b, [0, 0])[0], "trading_1d": pct(early.get(dex, {}).get(b, [0, 0])[1], early.get(dex, {}).get(b, [0, 0])[0]),
               "ci": list(wilson(early.get(dex, {}).get(b, [0, 0])[1], early.get(dex, {}).get(b, [0, 0])[0]))}
              for b in ("under 10", "10-49", "50+")]
        lps.append({"id": dex, "early_signals": es if all(x["n"] >= MIN_N for x in es) else None,
                    "sensitivity": sens_curves(sens.get(dex, {}), curve), "copycats": copy, "name": NAMES.get(dex, dex), "launched_24h": last24,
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
        sens_chain = {}
        for thr in SENS_VOL:
            for d, a in c.execute("select target_days, sum(vol_h24 >= ?) from chain_samples group by target_days", (thr,)):
                sens_chain.setdefault(d, {})[str(int(thr))] = a or 0
        for d, n, listed, trading, liquid, grad, s0, s1 in rows:
            # At 1 day the 24h volume window still covers launch hour, so it is not a survival reading (used for coverage only).
            if n >= MIN_N and d >= 3:
                chain.append({"days": d, "t": d * 24, "n": n, "listed": pct(listed, n), "trading": pct(trading, n),
                              "ci": list(wilson(trading, n)),
                              "sens": {k: {"trading": pct(a, n), "ci": list(wilson(a, n))} for k, a in sens_chain.get(d, {}).items()},
                              "liquid": pct(liquid, n), "grad": pct(grad, n), "sampled_at": s1})
    except sqlite3.OperationalError:
        pass
    listing = []
    try:
        for age, listed, trading, taken in c.execute("""select age_h, listed, trading, taken_at from probes p
                where dex='pump-fun' and taken_at = (select max(taken_at) from probes q where q.dex=p.dex and q.age_h=p.age_h)
                order by age_h"""):
            truth = next((x for x in chain if x["t"] == age), None)
            hist = [pct(tr, li) for li, tr in c.execute("select listed, trading from probes where dex='pump-fun' and age_h=? and listed >= ? order by taken_at", (age, MIN_N))]
            first = c.execute("select min(taken_at) from probes where dex='pump-fun' and age_h=?", (age,)).fetchone()[0]
            listing.append({"t": age, "listed": listed, "listed_trading": pct(trading, listed),
                            "history": {"readings": len(hist), "min": min(hist) if hist else None, "max": max(hist) if hist else None, "since": first},
                            "capped": listed >= 2000, "taken_at": taken,
                            "true_trading": truth["trading"] if truth else None, "true_n": truth["n"] if truth else None})
    except sqlite3.OperationalError:
        pass
    # Listing gap on a pooled denominator: every hourly listing reading of month-old pump.fun pools (720 h, +-12 h)
    # against one pooled on-chain sample of launches 27-33 days old (chain_pool, never replaced, so it only grows).
    listing_gap = None
    try:
        r = c.execute("""select count(*), sum(vol_h24 >= ?), min(launched_at), max(launched_at), min(sampled_at), max(sampled_at)
                         from chain_pool where label='month'""", (VOL_MIN,)).fetchone()
        if r and r[0] and r[0] >= MIN_N:
            n, k = r[0], r[1] or 0
            pool = {"n": n, "trading_n": k, "trading": pct(k, n), "ci": list(wilson(k, n)), "age_days": [27, 33],
                    "launched_from": datetime.fromtimestamp(r[2], timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if r[2] else None,
                    "launched_to": datetime.fromtimestamp(r[3], timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if r[3] else None,
                    "sampled_from": r[4], "sampled_to": r[5],
                    "sens": {str(int(thr)): pct(c.execute("select sum(vol_h24 >= ?) from chain_pool where label='month'", (thr,)).fetchone()[0] or 0, n) for thr in SENS_VOL}}
            reads = [{"taken_at": ta, "listed": li, "listed_trading_n": tr, "listed_trading": pct(tr, li),
                      "times": round((100.0 * tr / li) / pool["trading"], 1) if pool["trading"] else None}
                     for ta, li, tr in c.execute("""select taken_at, listed, trading from probes
                                                   where dex='pump-fun' and age_h=720 and listed >= ? order by taken_at""", (MIN_N,))]
            xs = sorted(x["times"] for x in reads if x["times"] is not None)
            med = (xs[len(xs) // 2] if len(xs) % 2 else round((xs[len(xs) // 2 - 1] + xs[len(xs) // 2]) / 2, 1)) if xs else None
            ls = sorted(x["listed_trading"] for x in reads)
            lmed = (ls[len(ls) // 2] if len(ls) % 2 else round((ls[len(ls) // 2 - 1] + ls[len(ls) // 2]) / 2, 2)) if ls else None
            listing_gap = {"pool": pool, "readings": reads, "n_readings": len(reads),
                           "listed_median": lmed, "listed_min": ls[0] if ls else None, "listed_max": ls[-1] if ls else None,
                           "times_median": med, "times_min": xs[0] if xs else None, "times_max": xs[-1] if xs else None,
                           "times_vs_ci": [round(lmed / pool["ci"][1], 1), round(lmed / pool["ci"][0], 1) if pool["ci"][0] else None] if lmed and pool["ci"][1] else None}
    except sqlite3.OperationalError:
        pass
    # Same-day, definition-matched comparisons (collector/matched.py): for one band of launch days, the on-chain sample and
    # the listing are read within minutes of each other, both at token level with the same $50-in-24-hours line.
    matched = []
    try:
        for row in c.execute("""select label, age_days, band_from, band_to, chain_n, chain_trading, chain_read_from, chain_read_to,
                                       listed, listed_trading, listed_pool_trading, listing_read_at from matched order by listing_read_at"""):
            lab, age, bf, bt, n, a, r0, r1, li, lt, lpt, lr = row
            if n >= MIN_N and li >= MIN_N:
                cp_, lp_ = pct(a, n), pct(lt, li)
                matched.append({"label": lab, "age_days": age, "band_from": bf, "band_to": bt, "chain_n": n, "chain_trading_n": a,
                                "chain_trading": cp_, "chain_ci": list(wilson(a, n)), "listed": li, "listed_trading_n": lt,
                                "listed_trading": lp_, "listed_ci": list(wilson(lt, li)), "listed_pool_trading": pct(lpt, li),
                                "times": round(lp_ / cp_, 1) if cp_ else None, "read_from": r0, "read_to": lr})
    except sqlite3.OperationalError:
        pass
    coverage = None
    try:
        # Share of on-chain pump.fun launches that ever reached our registry (launches inside the tracked window only).
        reg_from = c.execute("select min(created_at) from pools where dex='pump-fun'").fetchone()[0]
        if reg_from:
            t0 = int(datetime.strptime(reg_from[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp()) + 3600
            n, hit, trading, trading_hit = c.execute("""select count(*), sum(token is not null), sum(vol_h24 >= ?),
                       sum(vol_h24 >= ? and token is not null)
                    from chain_samples s left join (select distinct token from pools where dex='pump-fun') r on r.token = s.mint
                    where s.launched_at >= ? and s.launched_at <= ?""",
                    (VOL_MIN, VOL_MIN, t0, int(t_now.timestamp()) - 3 * 3600)).fetchone()
            if n and n >= MIN_N:
                coverage = {"n": n, "in_registry": hit, "share": pct(hit, n), "trading": trading or 0,
                            "trading_in_registry": trading_hit or 0}
    except sqlite3.OperationalError:
        pass
    calls = c.execute("select coalesce(sum(calls),0) from runs").fetchone()[0]
    first = c.execute("select min(first_seen_at) from pools").fetchone()[0]
    out = {"generated_at": t_now.strftime("%Y-%m-%dT%H:%M:%SZ"), "tracking_since": first,
           "definitions": {"vol_min_usd": VOL_MIN, "sens_vol_usd": SENS_VOL, "liq_min_usd": LIQ_MIN, "max_first_age_h": MAX_FIRST_AGE,
                           "min_n": MIN_N, "checkpoints_h": CHECKS},
           "tokens_tracked": len(launches), "api_calls_logged": calls,
           "launchpads": lps, "survivors": survivors[:50], "chain_pumpfun": chain, "listing_view": listing, "listing_gap": listing_gap, "matched": matched, "registry_coverage": coverage}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(out, fh, separators=(",", ":"))
    os.replace(tmp, OUT)
    if DUMP is not None:
        with open(os.environ["LT_DUMP"], "w") as fh:
            json.dump(DUMP, fh)
    # One launch hour shown token by token: the pump.fun hour with the most checkpoints observed for most of its tokens.
    best = None
    for (dex, hour), toks in cohorts.items():
        if dex != "pump-fun" or len(toks) < 300:
            continue
        cps = [t for t in CHECKS if sum(1 for _, o in toks if t in o) >= 0.8 * len(toks)]
        key = (len(cps), len(toks))
        if best is None or key > best[0]:
            best = (key, hour, cps, toks)
    if best:
        _, hour, cps, toks = best
        rows = []
        for L, o in sorted(toks, key=lambda x: x[0]["created_at"]):
            rows.append([L["token"], (L["symbol"] or L["name"] or "")[:24], L["created_at"][11:16],
                         [o.get(t, (None, None))[0] for t in cps], max((o.get(t, (0, 0))[1] or 0) for t in cps)])
        coh = {"generated_at": out["generated_at"], "launchpad": "pump-fun", "hour": hour + ":00Z", "checkpoints_h": cps,
               "fields": ["mint", "symbol", "launched_utc", "alive_at_checkpoints", "graduated"], "tokens": rows}
        cpath = os.path.join(os.path.dirname(OUT), "cohort.json")
        with open(cpath + ".tmp", "w") as fh:
            json.dump(coh, fh, separators=(",", ":"))
        os.replace(cpath + ".tmp", cpath)
        print(f"cohort {hour}: {len(rows)} tokens, checkpoints {cps}")
    print(f"wrote {OUT}: {len(launches)} launches, {len(lps)} launchpads, {len(survivors)} survivors")

if __name__ == "__main__":
    main()
