// Server-rendered home: run with `node --test tests/`
import { test } from "node:test";
import assert from "node:assert/strict";
import { homeHTML } from "../worker/src/ssr.js";

const curve = (pts) => pts.map(([t, v, lo, hi, cen]) => ({ t, n: 1000, trading: v, ci: [lo, hi], censored: cen }));
const S = {
  generated_at: "2026-12-11T06:12:00Z", tokens_tracked: 394259,
  launchpads: [
    { id: "pump-fun", name: "pump.fun", launched_24h: 37000, half_life: { lt: 1 },
      curve: curve([[1, 14.5, 14.3, 14.8, 0], [6, 2.3, 2.2, 2.4, 551], [24, 1.2, 1.1, 1.3, 388]]),
      early_signals: [{ bucket: "under 10", n: 46427, trading_1d: 0.35 }, { bucket: "10-49", n: 16956, trading_1d: 2.17 }, { bucket: "50+", n: 4032, trading_1d: 11.04 }] },
    { id: "bags-fm", name: "Bags <b>", launched_24h: 139, half_life: { lt: 1 }, curve: curve([[1, 22, 20, 24, 0], [6, 4.3, 3, 6, 6]]) },
  ],
  chain_pumpfun: [{ t: 720, n: 1075, trading: 0.47, ci: [0.2, 1.08] }],
  listing_view: [{ t: 720, listed: 216, listed_trading: 8.33, capped: false, true_trading: 0.47, true_n: 1075 }],
};

test("numbers are in the HTML", () => {
  const h = homeHTML(S);
  assert.match(h, /37,139 tokens/);
  assert.match(h, /One day after launch, <b>1\.2%<\/b>/);
  assert.match(h, /A month on, read the same day with the same \$50 line, market listings show 4\.9\% of pump\.fun tokens still trading; counting every launch from those days found on Solana, it is 0\.17\% of 10,841: about 29 times fewer/);
  assert.match(h, /86% of pump\.fun tokens have already stopped trading/);
  assert.match(h, /about 1 in 43/);
  assert.match(h, /32 times as likely to still trade a day later \(11% against 0\.35%/);
  assert.match(h, /89% of the busy tokens still stopped trading/);
});

test("chart has bands, censor ticks, interval bars and attribution", () => {
  const h = homeHTML(S);
  assert.match(h, /<svg class="chart"/);
  assert.equal((h.match(/class="ciband"/g) || []).length, 2);
  assert.equal((h.match(/class="censor"/g) || []).length, 3);
  assert.equal((h.match(/class="cibar"/g) || []).length, 1);
  assert.match(h, /Data by CoinGecko API/);
});

test("names are escaped", () => {
  const h = homeHTML(S);
  assert.ok(!h.includes("Bags <b>"));
  assert.match(h, /Bags &lt;b&gt;/);
});

test("no listing claim without a listing reading", () => {
  const h = homeHTML({ ...S, listing_view: [] });
  assert.ok(!/market listings suggest/.test(h));
});
