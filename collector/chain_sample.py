#!/usr/bin/env python3
"""On-chain sample of pump.fun launches at fixed ages, to measure long-run survival without waiting a month.

Every pump.fun launch is a CreateV2 (or Create) transaction that touches the pump.fun mint authority
TSLvdd1pWpHVjahSpsvCXUbgwsL3JAcvokwaKt1eokM. For each target age (in days) we:
  1. pick K random slots inside that day (getSlot + getBlock, signatures only, as anchors),
  2. list the next M launch transactions before each anchor (getSignaturesForAddress, before=anchor),
  3. read each transaction (getTransaction) to get the new mint and confirm it is a Create,
  4. read the mints' current market state from the CoinGecko API (/onchain/networks/solana/tokens/multi).
A launch that CoinGecko has no data for never traded on a tracked pool: it is counted as dead, and reported separately.
Writes chain_samples table rows; aggregate.py turns them into the long-run curve.
Usage: chain_sample.py [days ...]   (default 1 3 7 14 21 30 45 60)
"""
import json, os, random, sqlite3, sys, time, urllib.request, urllib.error

RPC = os.environ.get("LT_RPC", "https://api.mainnet-beta.solana.com")
DB = os.environ.get("LT_DB", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "longtail.db"))
AUTH = "TSLvdd1pWpHVjahSpsvCXUbgwsL3JAcvokwaKt1eokM"
PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"
K = int(os.environ.get("LT_K", "10"))   # anchors per day
M = int(os.environ.get("LT_M", "30"))   # launches per anchor
STABLE = {"So11111111111111111111111111111111111111112", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"}  # ~0.4 s slots; refined with real block times below

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from collect import get as cg_get, log, iso, now_utc  # noqa: E402

_last = [0.0]
def rpc(method, params, tries=6):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    for i in range(tries):
        gap = 0.25 - (time.time() - _last[0])
        if gap > 0:
            time.sleep(gap)
        _last[0] = time.time()
        try:
            req = urllib.request.Request(RPC, data=body, headers={"content-type": "application/json", "user-agent": "longtail-sampler/1.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                d = json.loads(r.read())
            if "error" in d:
                if d["error"].get("code") in (429, -32005, -32007, -32009, -32004):
                    time.sleep(2 + 3 * i); continue
                return None
            return d["result"]
        except urllib.error.HTTPError as e:
            if e.code == 429 or e.code >= 500:
                time.sleep(2 + 3 * i); continue
            raise
        except Exception:
            time.sleep(2 + 3 * i)
    return None

def block_time(slot):
    for k in range(10):
        t = rpc("getBlockTime", [slot + k])
        if t:
            return slot + k, t
    return None, None

def slot_at(ts, ref_slot, ref_ts):
    """Find a slot whose block time is within ~2 minutes of ts, using the measured slot rate."""
    rate = 0.4
    s = ref_slot - int((ref_ts - ts) / rate)
    for _ in range(6):
        s2, t2 = block_time(s)
        if not t2:
            s -= 50; continue
        if abs(t2 - ts) < 120:
            return s2
        if ref_ts != t2:
            rate = max(0.3, min(0.6, (ref_ts - t2) / max(1, ref_slot - s2)))
        s = s2 - int((t2 - ts) / rate)
    return s

def db():
    os.makedirs(os.path.dirname(DB) or ".", exist_ok=True)
    c = sqlite3.connect(DB, timeout=300)
    c.executescript("""
    create table if not exists chain_samples(
      mint text primary key, sig text, launched_at int, target_days int, sampled_at text,
      listed int, vol_h24 real, reserve real, price real, dexes text, json text);
    """)
    return c

def sample_day(c, days, ref_slot, ref_ts):
    c.execute("delete from chain_samples where target_days=?", (days,)); c.commit()
    day_start = ref_ts - days * 86400 - 43200  # a 24 h window centred on the target age
    mints = []
    for k in range(K):
        ts = day_start + random.randint(0, 86400)
        s = slot_at(ts, ref_slot, ref_ts)
        blk = rpc("getBlock", [s, {"maxSupportedTransactionVersion": 1, "transactionDetails": "signatures", "rewards": False}])
        if not blk or not blk.get("signatures"):
            continue
        sigs = rpc("getSignaturesForAddress", [AUTH, {"limit": M, "before": blk["signatures"][0]}]) or []
        for sg in sigs:
            if sg.get("err"):
                continue
            tx = rpc("getTransaction", [sg["signature"], {"maxSupportedTransactionVersion": 1, "encoding": "json"}])
            if not tx:
                continue
            logs = (tx.get("meta") or {}).get("logMessages") or []
            if not any("Instruction: Create" in l for l in logs) or not any(PUMP in l for l in logs):
                continue
            pre = {b["mint"] for b in (tx["meta"].get("preTokenBalances") or [])}
            new_mints = [b["mint"] for b in (tx["meta"].get("postTokenBalances") or [])
                         if b["mint"] not in pre and b["mint"] not in STABLE]
            mint = next((m for m in new_mints if m.endswith("pump")), new_mints[0] if new_mints else None)
            if mint:
                mints.append((mint, sg["signature"], tx.get("blockTime") or sg.get("blockTime")))
        log(f"chain day={days} anchor {k + 1}/{K} launches so far={len(mints)}")
    log(f"chain day={days} launches sampled={len(mints)}")
    # market state now, 30 mints per CoinGecko call
    for i in range(0, len(mints), 30):
        chunk = mints[i:i + 30]
        d = cg_get("/networks/solana/tokens/multi/" + ",".join(m[0] for m in chunk), {"include": "top_pools"})
        pools = {x["id"]: x for x in d.get("included", []) if x.get("type") == "pool"}
        seen = {}
        for t in d.get("data", []):
            a = t["attributes"]
            dex = sorted({pools[r["id"]]["relationships"]["dex"]["data"]["id"] for r in (t.get("relationships", {}).get("top_pools", {}).get("data") or []) if r["id"] in pools})
            seen[a["address"]] = (a, dex)
        for mint, sig, bt in chunk:
            if mint in seen:
                a, dex = seen[mint]
                row = (mint, sig, bt, days, iso(now_utc()), 1, float((a.get("volume_usd") or {}).get("h24") or 0),
                       float(a.get("total_reserve_in_usd") or 0), float(a.get("price_usd") or 0), ",".join(dex), None)
            else:
                row = (mint, sig, bt, days, iso(now_utc()), 0, 0.0, 0.0, None, "", None)
            c.execute("insert or replace into chain_samples values(?,?,?,?,?,?,?,?,?,?,?)", row)
        c.commit()
    return len(mints)

def main():
    days = [int(x) for x in sys.argv[1:]] or [1, 3, 7, 14, 21, 30, 45, 60]
    c = db()
    ref_slot = rpc("getSlot", [])
    ref_slot, ref_ts = block_time(ref_slot - 50)
    for d in days:
        try:
            sample_day(c, d, ref_slot, ref_ts)
        except Exception as e:
            log("ERROR chain day", d, repr(e)[:200])

if __name__ == "__main__":
    main()
