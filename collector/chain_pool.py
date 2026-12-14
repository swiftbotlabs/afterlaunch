#!/usr/bin/env python3
"""Pooled on-chain sample of month-old pump.fun launches (the denominator for the listing-gap figure).

Same method as chain_sample.py (random moments, the launch transactions before each, the new mint from each
transaction, then today's market state from the CoinGecko API), but spread over a band of launch days instead of one
day, and kept: rows go to chain_pool and are never replaced, so the pooled sample can only grow.

Usage: chain_pool.py <min_days> <max_days> <anchors> <launches_per_anchor> [label]
  e.g. chain_pool.py 27 33 48 240 month   (~10,000 launches aged 27-33 days when read)
"""
import json, os, random, sqlite3, sys, threading, time, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import chain_sample as cs  # noqa: E402
from collect import get as cg_get, log, iso, now_utc  # noqa: E402

LOCK = threading.Lock()

def db():
    c = sqlite3.connect(cs.DB, timeout=300, check_same_thread=False)
    c.executescript("""
    create table if not exists chain_pool(
      mint text primary key, sig text, launched_at int, label text, anchor_ts int, sampled_at text,
      listed int, vol_h24 real, reserve real, price real, dexes text);
    """)
    return c

def rpc_batch(method, param_list, size=int(os.environ.get("LT_BATCH", "20")), tries=6):
    """JSON-RPC batch: one HTTP request per `size` calls (a new TLS connection per call was the bottleneck)."""
    out = [None] * len(param_list)
    todo = list(range(len(param_list)))
    for attempt in range(tries):
        if not todo:
            break
        left = []
        for i in range(0, len(todo), size):
            idx = todo[i:i + size]
            body = json.dumps([{"jsonrpc": "2.0", "id": k, "method": method, "params": param_list[k]} for k in idx]).encode()
            try:
                req = urllib.request.Request(cs.RPC, data=body, headers={"content-type": "application/json", "user-agent": "longtail-sampler/1.0"})
                with urllib.request.urlopen(req, timeout=90) as r:
                    res = json.loads(r.read())
                if isinstance(res, dict):
                    res = [res]
                got = {x.get("id"): x for x in res if isinstance(x, dict)}
                for k in idx:
                    x = got.get(k)
                    if x and "result" in x:
                        out[k] = x["result"]
                    elif x and x.get("error", {}).get("code") not in (429, -32005, -32007, -32009, -32004, None):
                        out[k] = None  # a real error for this call: do not retry
                    else:
                        left.append(k)
            except Exception:
                left += idx
            time.sleep(float(os.environ.get("LT_PACE", "1.5")))  # pace batches: the RPC key is a shared free plan
        todo = left
        if todo:
            time.sleep(5 + 10 * attempt)  # back off harder after a rate limit
    return out

def parse_tx(tx):
    if not tx:
        return None, None
    logs = (tx.get("meta") or {}).get("logMessages") or []
    if not any("Instruction: Create" in l for l in logs) or not any(cs.PUMP in l for l in logs):
        return None, None
    pre = {b["mint"] for b in (tx["meta"].get("preTokenBalances") or [])}
    new = [b["mint"] for b in (tx["meta"].get("postTokenBalances") or []) if b["mint"] not in pre and b["mint"] not in cs.STABLE]
    m = next((x for x in new if x.endswith("pump")), new[0] if new else None)
    return m, tx.get("blockTime")

def anchor(c, ts, ref_slot, ref_ts, m, label):
    s = cs.slot_at(ts, ref_slot, ref_ts)
    blk = cs.rpc("getBlock", [s, {"maxSupportedTransactionVersion": 1, "transactionDetails": "signatures", "rewards": False}])
    if not blk or not blk.get("signatures"):
        return 0
    sigs = [x for x in (cs.rpc("getSignaturesForAddress", [cs.AUTH, {"limit": m, "before": blk["signatures"][0]}]) or []) if not x.get("err")]
    txs = rpc_batch("getTransaction", [[x["signature"], {"maxSupportedTransactionVersion": 1, "encoding": "json"}] for x in sigs])
    got = [(x, parse_tx(tx)) for x, tx in zip(sigs, txs)]
    mints = [(mt, x["signature"], bt or x.get("blockTime")) for x, (mt, bt) in got if mt]
    for i in range(0, len(mints), 30):
        chunk = mints[i:i + 30]
        d = cg_get("/networks/solana/tokens/multi/" + ",".join(x[0] for x in chunk), {"include": "top_pools"})
        pools = {x["id"]: x for x in d.get("included", []) if x.get("type") == "pool"}
        seen = {}
        for t in d.get("data", []):
            a = t["attributes"]
            dex = sorted({pools[r["id"]]["relationships"]["dex"]["data"]["id"] for r in (t.get("relationships", {}).get("top_pools", {}).get("data") or []) if r["id"] in pools})
            seen[a["address"]] = (a, dex)
        with LOCK:
            for mint, sig, bt in chunk:
                if mint in seen:
                    a, dex = seen[mint]
                    row = (mint, sig, bt, label, ts, iso(now_utc()), 1, float((a.get("volume_usd") or {}).get("h24") or 0),
                           float(a.get("total_reserve_in_usd") or 0), float(a.get("price_usd") or 0), ",".join(dex))
                else:
                    row = (mint, sig, bt, label, ts, iso(now_utc()), 0, 0.0, 0.0, None, "")
                c.execute("insert or ignore into chain_pool values(?,?,?,?,?,?,?,?,?,?,?)", row)
            c.commit()
    return len(mints)

def main():
    lo, hi, k, m = float(sys.argv[1]), float(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
    label = sys.argv[5] if len(sys.argv) > 5 else "month"
    c = db()
    ref_slot = cs.rpc("getSlot", [])
    ref_slot, ref_ts = cs.block_time(ref_slot - 50)
    # stratified: one random moment in each of k equal slices of the band, so every launch day is covered evenly
    span = (hi - lo) * 86400
    times = [int(ref_ts - hi * 86400 + (i + random.random()) * span / k) for i in range(k)]
    tot = 0
    for i, ts in enumerate(times):
        try:
            tot += anchor(c, ts, ref_slot, ref_ts, m, label)
        except Exception as e:
            log("ERROR pool anchor", i, repr(e)[:200])
        log(f"pool {label} anchor {i + 1}/{k} launches so far={tot}")
    n = c.execute("select count(*), sum(vol_h24 >= 50) from chain_pool where label=?", (label,)).fetchone()
    log(f"pool {label} done: rows={n[0]} trading={n[1]}")

if __name__ == "__main__":
    main()
