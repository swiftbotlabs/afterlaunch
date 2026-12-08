#!/usr/bin/env python3
"""Long Tail survival collector.

Builds a registry of every Solana token pool opened on a launchpad, using the
CoinGecko API onchain megafilter, then re-reads each pool at fixed ages
(1d, 3d, 7d, 14d, 30d) with the multi-pool endpoint. Stdlib only.

Modes:
  collect.py loop                 hourly enumerate + due rechecks, forever
  collect.py backfill H1 H2       enumerate age windows [H1, H2) hours now
  collect.py once                 one enumerate + recheck pass
Key: COINGECKO_API_KEY in the environment (never logged).
"""
import json, os, sqlite3, sys, time, urllib.request, urllib.error, urllib.parse
from datetime import datetime, timezone

BASE = "https://pro-api.coingecko.com/api/v3/onchain"
DB = os.environ.get("LT_DB", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "longtail.db"))
RPM = int(os.environ.get("LT_RPM", "200"))  # leave headroom under the 500 rpm key limit

# Launchpads: where tokens are born (bonding curves / launch pools).
LAUNCHPADS = [
    "pump-fun", "letsbonk-fun", "raydium-launchlab", "meteora-dbc", "bags-fm",
    "boop-fun", "moonit", "heaven", "daos-fun", "printr-v2", "metadao",
    "stonkfun", "virtuals-solana", "clanker-solana", "wavebreak", "token-mill",
    "moonshot", "memefun", "easya-kickstart", "zora",
]
# Venues where launchpad tokens graduate / migrate to.
DESTINATIONS = ["pumpswap", "raydium", "raydium-clmm", "meteora-damm-v2", "meteora", "orca"]
CHECK_AGES_H = [6, 12, 24, 72, 168, 336, 720]

_last = [0.0]
def now_utc():
    return datetime.now(timezone.utc)

def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")

def log(*a):
    print(iso(now_utc()), *a, flush=True)

def get(path, params=None, tries=5):
    key = os.environ["COINGECKO_API_KEY"]
    url = BASE + path + ("?" + urllib.parse.urlencode(params) if params else "")
    for i in range(tries):
        gap = 60.0 / RPM - (time.time() - _last[0])
        if gap > 0:
            time.sleep(gap)
        _last[0] = time.time()
        req = urllib.request.Request(url, headers={"x-cg-pro-api-key": key, "accept": "application/json",
                                                   "user-agent": "afterlaunch-collector/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504):
                time.sleep(5 * (i + 1)); continue
            if e.code == 404:
                return {"data": []}
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            time.sleep(5 * (i + 1)); continue
    raise RuntimeError("giving up on " + path)

def db():
    os.makedirs(os.path.dirname(DB) or ".", exist_ok=True)
    c = sqlite3.connect(DB, timeout=300)
    c.execute("pragma journal_mode=wal")
    c.executescript("""
    create table if not exists pools(
      address text primary key, dex text, kind text, token text, quote text, name text, symbol text,
      created_at text, first_seen_at text, first_age_h real,
      first_reserve real, first_fdv real, first_vol_h24 real, first_buys_h24 int, first_sells_h24 int,
      first_traders_h24 int, first_price real);
    create index if not exists pools_token on pools(token);
    create index if not exists pools_dex_created on pools(dex, created_at);
    create table if not exists checks(
      address text, target_age_h int, taken_at text, age_h real,
      reserve real, fdv real, vol_h24 real, buys_h24 int, sells_h24 int, traders_h24 int, price real,
      primary key(address, target_age_h));
    create table if not exists checks2(
      address text, target_age_h int, json text, primary key(address, target_age_h));
    create table if not exists first2(address text primary key, json text);
    create table if not exists probes(dex text, age_h int, taken_at text, listed int, trading int, calls int);
    create table if not exists runs(kind text, started text, finished text, calls int, note text);
    create table if not exists tokeninfo(token text primary key, taken_at text, json text);
    """)
    return c

def f(x):
    try:
        return float(x) if x is not None else None
    except (TypeError, ValueError):
        return None

def attrs_row(p):
    a = p["attributes"]
    t = a.get("transactions", {}).get("h24", {}) or {}
    return dict(reserve=f(a.get("reserve_in_usd")), fdv=f(a.get("fdv_usd")),
                vol=f((a.get("volume_usd") or {}).get("h24")), buys=t.get("buys"), sells=t.get("sells"),
                traders=t.get("unique_traders"), price=f(a.get("base_token_price_usd")))

def age_h(created):
    return (now_utc() - datetime.strptime(created, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)).total_seconds() / 3600

def store_page(c, data, included, kind):
    toks = {x["id"]: x["attributes"] for x in included or [] if x.get("type") == "token"}
    n = 0
    for p in data:
        a = p["attributes"]; rel = p["relationships"]
        dex = rel["dex"]["data"]["id"]; tok = rel["base_token"]["data"]["id"].split("_", 1)[1]
        quote = rel["quote_token"]["data"]["id"].split("_", 1)[1]
        r = attrs_row(p); ti = toks.get(rel["base_token"]["data"]["id"], {})
        cur = c.execute("""insert or ignore into pools values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (a["address"], dex, kind, tok, quote, ti.get("name") or a.get("name"), ti.get("symbol"),
             a["pool_created_at"], iso(now_utc()), round(age_h(a["pool_created_at"]), 2),
             r["reserve"], r["fdv"], r["vol"], r["buys"], r["sells"], r["traders"], r["price"]))
        n += cur.rowcount
        if cur.rowcount:
            slim = {k: a.get(k) for k in ("transactions", "volume_usd", "price_change_percentage")}
            c.execute("insert or ignore into first2 values(?,?)", (a["address"], json.dumps(slim, separators=(",", ":"))))
    return n

RESERVE_SPLITS = [(None, 1500), (1500, 2500), (2500, 4000), (4000, 8000), (8000, None)]

def _scan(c, dex, h1, kind, extra):
    calls = new = seen = 0
    for page in range(1, 101):
        q = {"networks": "solana", "dexes": dex, "pool_created_hour_min": h1, "pool_created_hour_max": h1 + 1,
             "sort": "pool_created_at_desc", "page": page, "include": "base_token"}
        q.update(extra)
        d = get("/pools/megafilter", q)
        calls += 1
        data = d.get("data", [])
        seen += len(data)
        new += store_page(c, data, d.get("included"), kind)
        c.commit()  # short write transactions: other writers (sampler, backfill) share this database
        if len(data) < 20:
            return calls, new, seen, False
    return calls, new, seen, True

def enumerate_window(c, dex, h1, kind):
    """All pools of one dex created between h1 and h1+1 hours ago. Megafilter stops at 100 pages
    (2,000 pools); a full window is re-read in reserve-size slices."""
    if dex == "pump-fun":  # always over 2,000 an hour: go straight to slices
        calls, new, seen, full = 0, 0, 0, True
    else:
        calls, new, seen, full = _scan(c, dex, h1, kind, {})
    if full:
        seen = 0
        for lo, hi in RESERVE_SPLITS:
            extra = {}
            if lo is not None: extra["reserve_in_usd_min"] = lo
            if hi is not None: extra["reserve_in_usd_max"] = hi
            k, n, s2, f2 = _scan(c, dex, h1, kind, extra)
            calls += k; new += n; seen += s2
            if f2:
                log(f"WARN slice still full dex={dex} age={h1} {extra}")
    c.commit()
    return calls, new, seen

def enumerate_ages(c, h_from, h_to, dexes=None):
    dexes = dexes or (LAUNCHPADS + DESTINATIONS)
    tot_calls = 0
    for h in range(h_from, h_to):
        for dex in dexes:
            kind = "launch" if dex in LAUNCHPADS else "dest"
            calls, new, seen = enumerate_window(c, dex, h, kind)
            tot_calls += calls
            if seen:
                log(f"enum age={h}h dex={dex} seen={seen} new={new} calls={calls}")
    return tot_calls

def due_checks(c, limit=5000):
    """Pools whose TOKEN age (from its launch pool) has passed a checkpoint we have not recorded yet,
    within a grace window. Covers the launch pool and any graduation pool of the same token."""
    out = []
    for t in CHECK_AGES_H:
        grace = max(3, t * 0.15)
        rows = c.execute("""select p.address from pools l join pools p on p.token=l.token
              where l.kind='launch'
              and (julianday('now') - julianday(l.created_at))*24 between ? and ?
              and not exists (select 1 from checks k where k.address=p.address and k.target_age_h=?)
              limit ?""", (t, t + grace, t, limit)).fetchall()
        out += [(r[0], t) for r in rows]
    return out

def run_checks(c, items):
    calls = 0
    by_t = {}
    for a, t in items:
        by_t.setdefault(t, []).append(a)
    for t, addrs in by_t.items():
        for i in range(0, len(addrs), 50):
            chunk = addrs[i:i + 50]
            d = get("/networks/solana/pools/multi/" + ",".join(chunk))
            calls += 1
            got = set()
            for p in d.get("data", []):
                a = p["attributes"]; r = attrs_row(p); got.add(a["address"])
                slim = {k: a.get(k) for k in ("transactions", "volume_usd", "price_change_percentage",
                                                "market_cap_usd", "locked_liquidity_percentage")}
                c.execute("insert or replace into checks2 values(?,?,?)", (a["address"], t, json.dumps(slim, separators=(",", ":"))))
                c.execute("insert or replace into checks values(?,?,?,?,?,?,?,?,?,?,?)",
                    (a["address"], t, iso(now_utc()), round(age_h(a["pool_created_at"]), 2), r["reserve"], r["fdv"],
                     r["vol"], r["buys"], r["sells"], r["traders"], r["price"]))
            for a in chunk:  # pool gone from the index entirely: record as empty
                if a not in got:
                    c.execute("insert or replace into checks values(?,?,?,?,?,?,?,?,?,?,?)",
                              (a, t, iso(now_utc()), None, 0, None, 0, 0, 0, 0, None))
            c.commit()
    return calls

PROBE_AGES = [168, 336, 504, 720, 1080, 1440]  # the same ages as the on-chain sample (7-60 days)

def probe(c, dex="pump-fun"):
    """What a study built on the live pool listing would see: for a one-hour launch window at each age, how many
    pools the megafilter still lists, and how many of those traded $50+ in the last 24 h."""
    for age in PROBE_AGES:
        listed = trading = calls = 0
        for page in range(1, 101):
            lo, hi = (age, age + 1) if age < 300 else (age - 12, age + 12)  # 24 h band once few pools are left
            d = get("/pools/megafilter", {"networks": "solana", "dexes": dex, "pool_created_hour_min": lo,
                                          "pool_created_hour_max": hi, "sort": "pool_created_at_desc", "page": page})
            calls += 1
            data = d.get("data", [])
            listed += len(data)
            trading += sum(1 for p in data if (attrs_row(p)["vol"] or 0) >= 50)
            if len(data) < 20:
                break
        c.execute("insert into probes values(?,?,?,?,?,?)", (dex, age, iso(now_utc()), listed, trading, calls))
        c.commit()
        log(f"probe dex={dex} age={age}h listed={listed} trading={trading} calls={calls}")

def one_pass(c):
    t0 = iso(now_utc())
    calls = enumerate_ages(c, 1, 2)
    items = due_checks(c)
    calls += run_checks(c, items)
    c.execute("insert into runs values(?,?,?,?,?)", ("pass", t0, iso(now_utc()), calls, f"checks={len(items)}"))
    c.commit()
    log(f"pass done calls={calls} checks={len(items)}")
    import subprocess
    r = subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "aggregate.py")],
                       capture_output=True, text=True, timeout=900)
    log("aggregate rc=%d %s" % (r.returncode, (r.stdout or r.stderr).strip()[-200:]))
    if r.returncode == 0:
        r2 = subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "og.py")],
                            capture_output=True, text=True, timeout=300)
        log("og rc=%d %s" % (r2.returncode, (r2.stdout or r2.stderr).strip()[-200:]))
    hook = os.environ.get("LT_PUBLISH")  # optional: script that pushes stats.json to the host
    if r.returncode == 0 and hook:
        p2 = subprocess.run([hook], capture_output=True, text=True, timeout=300)
        log("publish rc=%d %s" % (p2.returncode, (p2.stdout or p2.stderr).strip()[-200:]))

def main():
    c = db()
    mode = sys.argv[1] if len(sys.argv) > 1 else "once"
    if mode == "backfill":
        h1, h2 = int(sys.argv[2]), int(sys.argv[3])
        t0 = iso(now_utc())
        calls = enumerate_ages(c, h1, h2)
        c.execute("insert into runs values(?,?,?,?,?)", ("backfill", t0, iso(now_utc()), calls, f"{h1}-{h2}"))
        c.commit()
        # pools already past checkpoints at backfill time: record the current read as their check
        log(f"backfill {h1}-{h2} done calls={calls}")
    elif mode == "probe":
        probe(c)
    elif mode == "checks":
        items = due_checks(c, 100000)
        log(f"checks due={len(items)}"); log(f"calls={run_checks(c, items)}")
    elif mode == "loop":
        while True:
            try:
                one_pass(c)
                if now_utc().hour % 6 == 0:
                    probe(c)
                chain_cmd = os.environ.get("LT_CHAIN_CMD")  # daily on-chain sample, run in the background
                if chain_cmd and now_utc().hour == 2:
                    import subprocess
                    subprocess.Popen([chain_cmd, "1", "3", "7", "14", "21", "30", "45", "60"], start_new_session=True)
                    log("chain sample started")
            except Exception as e:
                log("ERROR pass", repr(e)[:300])
            # sleep to next hour mark +5 min
            n = now_utc()
            time.sleep(max(60, 3600 - (n.minute * 60 + n.second) + 300))
    else:
        one_pass(c)

if __name__ == "__main__":
    main()
