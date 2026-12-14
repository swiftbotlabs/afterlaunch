// CSV downloads: run with `node --test tests/`
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/src/index.js";

const S = {
  generated_at: "2026-12-14T15:00:00Z",
  launchpads: [{ id: "pump-fun", name: "pump.fun", launched_24h: 40000, tracked: 500000, half_life: { lt: 1 },
    curve: [{ t: 1, n: 1000, trading: 10.5, ci: [8.7, 12.6], censored: 0, liquid: 1.2, grad: 0.4 }] }],
  chain_pumpfun: [{ days: 30, n: 1109, trading: 0.36, ci: [0.14, 0.92], grad: 1.2, listed: 100, sampled_at: "2026-12-14T03:14:29Z" }],
  listing_gap: { pool: { trading: 0.28 }, readings: [{ taken_at: "2026-12-08T18:48:01Z", listed: 188, listed_trading_n: 21, listed_trading: 11.17, times: 39.9 }] },
  matched: [{ age_days: 30, band_from: "a", band_to: "b", chain_n: 2300, chain_trading_n: 7, chain_trading: 0.3, chain_ci: [0.15, 0.63], listed: 270, listed_trading_n: 8, listed_trading: 2.96, listed_ci: [1.5, 5.7], times: 9.9, read_from: "x", read_to: "y" }],
};
const C = { generated_at: "2026-12-14T15:00:00Z", launchpad: "pump-fun", hour: "2026-12-08T21:00", checkpoints_h: [1, 6], tokens: [["Mint1", 'Sym,"q"', "21:00", [1, 0], 0]] };
globalThis.caches = { default: { match: async () => null, put: async () => {} } };
const env = { STATS: { get: async (k) => JSON.stringify(k === "cohort" ? C : S) }, ASSETS: { fetch: async () => new Response("asset") } };
const get = async (p) => worker.fetch(new Request("https://x.test" + p), env, { waitUntil() {} });

test("curves CSV has a header, one row per checkpoint and a dated file name", async () => {
  const r = await get("/api/curves.csv");
  assert.equal(r.headers.get("content-type"), "text/csv; charset=utf-8");
  assert.match(r.headers.get("content-disposition"), /afterlaunch-curves-2026-12-14\.csv/);
  const lines = (await r.text()).trim().split("\n");
  assert.equal(lines.length, 2);
  assert.equal(lines[1], "pump-fun,1,1000,10.5,8.7,12.6,0,1.2,0.4,2026-12-14T15:00:00Z");
});

test("cohort CSV quotes awkward symbols and spreads checkpoints into columns", async () => {
  const t = await (await get("/api/cohort.csv")).text();
  assert.match(t, /^mint,symbol,launched_utc_hour,trading_at_1h,trading_at_6h,graduated,launchpad,cohort_hour\n/);
  assert.match(t, /Mint1,"Sym,""q""",21:00,1,0,0,pump-fun,2026-12-08T21:00/);
});

test("matched, listing and chain CSVs carry counts, not just shares", async () => {
  assert.match(await (await get("/api/matched.csv")).text(), /\n30,a,b,2300,7,0.3,0.15,0.63,270,8,2.96,1.5,5.7,9.9,x,y\n/);
  assert.match(await (await get("/api/listing.csv")).text(), /\n2026-12-08T18:48:01Z,188,21,11.17,0.28,39.9\n/);
  assert.match(await (await get("/api/chain.csv")).text(), /\n30,1109,0.36,0.14,0.92,1.2,100,2026-12-14T03:14:29Z\n/);
});
