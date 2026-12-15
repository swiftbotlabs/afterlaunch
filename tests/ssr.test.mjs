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
  assert.match(h, /37,139 tokens launched on 2 Solana launchpads/);
  assert.match(h, /One day after launch, <b>1\.20%<\/b> of pump\.fun tokens are still trading \(95% interval 1\.10%–1\.30%, Kaplan-Meier, 1,000 tokens\)/);
  assert.match(h, /Market listings make month-old pump\.fun tokens look <b>about 29 times healthier<\/b> than they are: <b>21 to 41 times<\/b> \(95% interval\), and 29 times on 14 Dec and 29 times on 15 Dec/);
  assert.match(h, /<b>0\.17%<\/b> do \(42; 95% interval 0\.12–0\.22%\)/);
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
  assert.ok(!/market listings suggest/i.test(h));
  assert.ok(!/healthier/.test(h));
});

test("names the user and puts the token check before any statistic", () => {
  const h = homeHTML(S);
  const user = h.indexOf("For a trader about to buy a token"), form = h.indexOf('<form class="find" action="/t"'), stat = h.indexOf("healthier");
  assert.ok(user >= 0 && form > user && stat > form, "user, then the token form, then the numbers");
  assert.match(h, /<input id="find-token" name="q"/);
});

test("first-hour figures are framed as a base rate, not a trading signal", () => {
  const h = homeHTML(S);
  assert.match(h, /It is a base rate, not a trading signal/);
  assert.match(h, /not a forecast for any one token and not a trading signal/);
  assert.ok(!/It is a signal, not a guarantee/.test(h));
});
