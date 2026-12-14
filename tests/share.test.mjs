// Share links, the key-less demo and the no-JavaScript token form: run with `node --test tests/`
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/src/index.js";

const MINT = "97rY1iq3Uat6kBzw4odKK8vaBiLatbdNQjVdbcNHpump";
const S = { generated_at: "2026-12-14T15:00:00Z", definitions: { vol_min_usd: 50 },
  launchpads: [{ id: "pump-fun", name: "pump.fun", launched_24h: 40000, curve: [{ t: 24, n: 257376, trading: 1.5 }] }] };
globalThis.caches = { default: { match: async () => null, put: async () => {} } };
// static assets: no collector output (/data/*), only the demo snapshot that ships in public/demo
const assets = { fetch: async (req) => {
  const p = new URL(req.url).pathname;
  if (p === "/demo/stats.json") return new Response(JSON.stringify(S), { headers: { "content-type": "application/json" } });
  if (p === "/demo/token.json") return new Response(JSON.stringify({ mint: MINT, symbol: "BLUEJAY", demo: { saved_at: "2026-12-14T18:20:00Z" } }));
  return new Response("not found", { status: 404 });
} };
const ctx = { waitUntil() {} };
const get = (p, env) => worker.fetch(new Request("https://x.test" + p), env, ctx);

test("a fresh clone with no key and no collector serves the demo snapshot", async () => {
  const env = { ASSETS: assets };
  const s = await (await get("/api/stats", env)).json();
  assert.equal(s.generated_at, "2026-12-14T15:00:00Z");
  const t = await (await get("/api/token/" + MINT, env)).json();
  assert.equal(t.symbol, "BLUEJAY");
  assert.ok(t.demo, "the saved token reading is marked as a demo");
});

test("the token form works without JavaScript", async () => {
  const ok = await get("/t?q=" + MINT, { ASSETS: assets });
  assert.equal(ok.status, 302);
  assert.equal(ok.headers.get("location"), "https://x.test/t/" + MINT);
  const bad = await get("/t?q=not-an-address", { ASSETS: assets });
  assert.equal(bad.headers.get("location"), "https://x.test/#/check");
});

test("a shared token check has its own preview card, escaped", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/info")) return new Response(JSON.stringify({ data: { attributes: { symbol: '<img src=x onerror=alert(1)>"', name: "x" } } }));
    if (u.includes("/pools")) return new Response(JSON.stringify({ data: [{ attributes: { address: "P1", name: "X / SOL", pool_created_at: new Date(Date.now() - 2 * 3.6e6).toISOString(), reserve_in_usd: "1500", volume_usd: { h1: "600", h24: "74000" }, transactions: {} }, relationships: { dex: { data: { id: "pump-fun" } }, base_token: { data: { id: "solana_" + MINT } } } }] }));
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { value: null } }));
  };
  try {
    const env = { ASSETS: assets, COINGECKO_API_KEY: "test", SOLANA_RPC_URL: "https://rpc.test" };
    const h = await (await get("/t/" + MINT, env)).text();
    assert.match(h, /<meta property="og:title" content="&lt;img src=x onerror=alert\(1\)&gt;&quot;: still trading, 2 hours old on pump\.fun">/);
    assert.match(h, /og:description" content="Base rate: of pump\.fun tokens followed, 1\.5% were still trading a day after launch \(257,376 tokens\)\. A base rate, not a forecast or a trading signal\."/);
    assert.match(h, /og:image" content="https:\/\/x\.test\/og\/check-pump-fun\.png"/);
    assert.match(h, new RegExp(`url=/#/token/${MINT}`));
    assert.ok(!h.includes("<img src=x"), "token names never reach the page unescaped");
  } finally { globalThis.fetch = realFetch; }
});

test("without a key a shared link still gets the generic card", async () => {
  const h = await (await get("/t/" + MINT, { ASSETS: assets })).text();
  assert.match(h, /og:title" content="Check a Solana token before you buy it"/);
  assert.match(h, /og:image" content="https:\/\/x\.test\/og\.png"/);
});
