import { homeHTML } from "./ssr.js";
// Afterlaunch Worker: serves the static site and a small read-only API.
// Secrets (wrangler secret put): COINGECKO_API_KEY, SOLANA_RPC_URL (optional; public RPC otherwise).
// KV binding STATS (optional): key "stats" holds the latest stats.json pushed by the collector.

const CG = "https://pro-api.coingecko.com/api/v3/onchain";
const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const LAUNCHPADS = new Set(["pump-fun", "letsbonk-fun", "raydium-launchlab", "meteora-dbc", "bags-fm", "boop-fun",
  "moonit", "heaven", "daos-fun", "printr-v2", "metadao", "stonkfun", "virtuals-solana", "clanker-solana", "wavebreak",
  "token-mill", "moonshot", "memefun", "easya-kickstart", "zora"]);
const TOKEN_PROGRAMS = ["TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"];

function json(data, status = 200, maxAge = 60) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${maxAge}`,
      "x-content-type-options": "nosniff",
    },
  });
}

async function cg(env, path) {
  if (!env.COINGECKO_API_KEY) throw new Error("COINGECKO_API_KEY is not set");
  const r = await fetch(CG + path, {
    headers: { "x-cg-pro-api-key": env.COINGECKO_API_KEY, accept: "application/json" },
    cf: { cacheTtl: 30, cacheEverything: true },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`data source returned ${r.status}`);
  return r.json();
}

async function rpc(env, method, params, tries = 2) {
  for (let i = 0; i < tries; i++) {
    try { return await rpcOnce(env, method, params); } catch (e) {
      if (i === tries - 1) throw e;
      await new Promise((res) => setTimeout(res, 400));
    }
  }
}

async function rpcOnce(env, method, params) {
  const r = await fetch(env.SOLANA_RPC_URL || PUBLIC_RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!r.ok) throw new Error(`Solana RPC returned ${r.status}`);
  const d = await r.json();
  if (d.error) throw new Error(`Solana RPC: ${d.error.message}`);
  return d.result;
}

const num = (x) => (x == null || x === "" || isNaN(Number(x)) ? null : Number(x));

function poolSummary(p) {
  const a = p.attributes;
  const tx = a.transactions || {};
  return {
    address: a.address,
    name: a.name,
    dex: p.relationships?.dex?.data?.id,
    created_at: a.pool_created_at,
    reserve_usd: num(a.reserve_in_usd),
    fdv_usd: num(a.fdv_usd),
    price_usd: num(a.base_token_price_usd),
    vol_h1: num(a.volume_usd?.h1),
    vol_h24: num(a.volume_usd?.h24),
    tx_h24: (tx.h24?.buys || 0) + (tx.h24?.sells || 0),
    traders_h1: tx.h1 ? (tx.h1.unique_traders ?? (tx.h1.buyers || 0) + (tx.h1.sellers || 0)) : null,
    change_h24: num(a.price_change_percentage?.h24),
    base: p.relationships?.base_token?.data?.id?.split("_")[1],
  };
}

async function tokenReport(env, mint) {
  const [info, pools, acct] = await Promise.all([
    cg(env, `/networks/solana/tokens/${mint}/info`),
    cg(env, `/networks/solana/tokens/${mint}/pools?page=1&include=dex`),
    rpc(env, "getAccountInfo", [mint, { encoding: "jsonParsed" }]).catch((e) => ({ error: String(e.message || e) })),
  ]);
  if (!info && !pools?.data?.length) return null;
  const ps = (pools?.data || []).map(poolSummary).filter((p) => p.base === mint);
  const sorted = [...ps].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const launch = sorted.find((p) => LAUNCHPADS.has(p.dex)) || null;
  const born = launch ? launch.created_at : sorted[0]?.created_at || null;
  // Bots open near-empty pools for most new tokens; a graduation pool holds real liquidity and opens after the launch minute.
  const grads = launch ? sorted.filter((p) => !LAUNCHPADS.has(p.dex) && Date.parse(p.created_at) >= Date.parse(launch.created_at) + 60000 && (p.reserve_usd || 0) >= 1000) : [];
  const a = info?.data?.attributes || {};
  let chain = null;
  if (acct && !acct.error) {
    const parsed = acct.value?.data?.parsed;
    chain = parsed?.type === "mint"
      ? {
          program: acct.value.owner,
          mint_authority: parsed.info.mintAuthority || null,
          freeze_authority: parsed.info.freezeAuthority || null,
          supply: parsed.info.supply,
          decimals: parsed.info.decimals,
        }
      : { error: "not a token mint" };
  } else if (acct?.error) {
    chain = { error: acct.error };
  }
  const vol24 = ps.reduce((s, p) => s + (p.vol_h24 || 0), 0);
  const vol1 = ps.reduce((s, p) => s + (p.vol_h1 || 0), 0);
  const maxRes = ps.reduce((m, p) => Math.max(m, p.reserve_usd || 0), 0);
  return {
    mint,
    name: a.name || launch?.name?.split(" / ")[0] || null,
    symbol: a.symbol || null,
    image: a.image_url && a.image_url !== "missing.png" ? a.image_url : null,
    launchpad: launch?.dex || null,
    launched_at: born,
    age_h: born ? (Date.now() - Date.parse(born)) / 3.6e6 : null,
    graduated: grads.length > 0,
    first_hour_traders: ps.some((p) => p.traders_h1 != null) ? ps.reduce((m, p) => m + (p.traders_h1 || 0), 0) : null,
    graduated_to: grads.map((p) => p.dex),
    pools: sorted.slice(0, 8),
    activity: { vol_h1: vol1, vol_h24: vol24, max_reserve_usd: maxRes },
    holders: a.holders ? { count: a.holders.count, top10_pct: num(a.holders.distribution_percentage?.top_10) } : null,
    flags: {
      mint_authority: a.mint_authority ?? null,
      freeze_authority: a.freeze_authority ?? null,
      honeypot: a.is_honeypot ?? null,
      gt_score: num(a.gt_score),
      socials: Boolean(a.twitter_handle || a.telegram_handle || (a.websites || []).length),
    },
    chain,
    sources: {
      coingecko: [`/onchain/networks/solana/tokens/${mint}/info`, `/onchain/networks/solana/tokens/${mint}/pools`],
      solana: ["getAccountInfo (jsonParsed)"],
    },
    fetched_at: new Date().toISOString(),
  };
}

async function walletReport(env, owner) {
  const lists = await Promise.all(TOKEN_PROGRAMS.map((programId) =>
    rpc(env, "getTokenAccountsByOwner", [owner, { programId }, { encoding: "jsonParsed" }])));
  const holdings = new Map();
  for (const l of lists) {
    for (const v of l.value || []) {
      const info = v.account?.data?.parsed?.info;
      if (!info) continue;
      const amt = Number(info.tokenAmount?.uiAmount || 0);
      if (amt <= 0) continue;
      holdings.set(info.mint, (holdings.get(info.mint) || 0) + amt);
    }
  }
  const mints = [...holdings.keys()].slice(0, 90);
  const tokens = [];
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    const d = await cg(env, `/networks/solana/tokens/multi/${chunk.join(",")}?include=top_pools`);
    const pools = new Map((d?.included || []).filter((x) => x.type === "pool").map((x) => [x.id, x]));
    for (const t of d?.data || []) {
      const a = t.attributes;
      const top = (t.relationships?.top_pools?.data || []).map((r) => pools.get(r.id)).filter(Boolean).map(poolSummary);
      const launch = top.filter((p) => LAUNCHPADS.has(p.dex)).sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at))[0];
      const born = top.map((p) => p.created_at).filter(Boolean).sort()[0] || null;
      const vol24 = num(a.volume_usd?.h24) || 0;
      const reserve = num(a.total_reserve_in_usd) || 0;
      const price = num(a.price_usd);
      const amount = holdings.get(a.address) || 0;
      tokens.push({
        mint: a.address, name: a.name, symbol: a.symbol,
        amount, price_usd: price, value_usd: price != null ? price * amount : null,
        vol_h24: vol24, reserve_usd: reserve,
        launchpad: launch?.dex || null, launched_at: launch?.created_at || born,
        status: vol24 >= 50 ? (reserve >= 10000 ? "alive" : "thin") : "dead",
      });
    }
  }
  const known = new Set(tokens.map((t) => t.mint));
  const unknown = mints.filter((m) => !known.has(m)).length + Math.max(0, holdings.size - mints.length);
  tokens.sort((x, y) => (y.value_usd || 0) - (x.value_usd || 0));
  return {
    owner, token_accounts: holdings.size, priced: tokens.length, unlisted: unknown, tokens,
    sources: { solana: ["getTokenAccountsByOwner (SPL Token + Token-2022)"], coingecko: ["/onchain/networks/solana/tokens/multi/{addresses}"] },
    fetched_at: new Date().toISOString(),
  };
}

async function getStats(env, request, key = "stats") {
  if (env.STATS) {
    const s = await env.STATS.get(key);
    if (s) return new Response(s, { headers: { "content-type": "application/json", "cache-control": "public, max-age=120" } });
  }
  const live = await env.ASSETS.fetch(new Request(new URL(`/data/${key}.json`, request.url)));
  if (live.ok) return live;
  // A fresh clone has no collector output: serve the dated demo snapshot that ships in public/demo.
  return env.ASSETS.fetch(new Request(new URL(`/demo/${key}.json`, request.url)));
}

const escHtml = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ageWords = (h) => (h == null ? null : h < 1 ? `${Math.max(1, Math.round(h * 60))} minutes` : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`);
const pctWords = (p) => (p == null ? null : p < 1 ? p.toFixed(2) + "%" : p < 10 ? p.toFixed(1) + "%" : Math.round(p) + "%");

// Share link for one token check: /t/<mint> answers with a preview card (this token's status, its launchpad's base rate
// and that launchpad's card image), then sends people on to the interactive check at /#/token/<mint>.
async function shareToken(env, request, url, mint) {
  let title = "Check a Solana token before you buy it", desc = "Its age, whether it still trades, its mint and freeze authority, and the base rate for tokens like it.", img = "/og.png";
  try {
    const t = env.COINGECKO_API_KEY ? await tokenReport(env, mint) : null;
    const S = await (await getStats(env, request)).json();
    if (t) {
      const name = (t.symbol || t.name || "This token").slice(0, 40);
      const lp = t.launchpad && S.launchpads?.find((l) => l.id === t.launchpad);
      const trading = (t.activity?.vol_h24 || 0) >= (S.definitions?.vol_min_usd || 50);
      title = `${name}: ${trading ? "still trading" : "stopped trading"}${t.age_h != null ? `, ${ageWords(t.age_h)} old` : ""}${lp ? ` on ${lp.name}` : ""}`;
      const d1 = lp?.curve?.find((c) => c.t === 24);
      desc = lp && d1 ? `Base rate: of ${lp.name} tokens followed, ${pctWords(d1.trading)} were still trading a day after launch (${d1.n.toLocaleString("en-US")} tokens). A base rate, not a forecast or a trading signal.` : desc;
      if (lp) img = `/og/check-${lp.id}.png`;
    }
  } catch (e) { /* the generic card still works */ }
  const target = `/#/token/${mint}`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escHtml(title)}: Afterlaunch</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta property="og:title" content="${escHtml(title)}"><meta property="og:description" content="${escHtml(desc)}">
<meta property="og:image" content="${url.origin}${img}"><meta property="og:url" content="${url.origin}/t/${mint}"><meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0;url=${target}"></head><body><p>${escHtml(title)}.</p><p>${escHtml(desc)}</p><p><a href="${target}">Open the full check on Afterlaunch</a></p></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}

const LOADING = '<main id="main" tabindex="-1"><p class="loading">Loading the latest survival data…</p></main>';
// The home page arrives with its numbers and first chart already in the HTML; app.js then takes over.
async function renderIndex(request, env) {
  const page = await env.ASSETS.fetch(new Request(new URL("/", request.url), { headers: request.headers }));
  if (!page.ok) return page;
  const html = await page.text();
  try {
    const S = await (await getStats(env, request)).json();
    if (!S?.launchpads?.length) throw new Error("no stats");
    const out = html.replace(LOADING, `<main id="main" tabindex="-1">${homeHTML(S)}</main>`);
    return new Response(out, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=120" } });
  } catch (e) {
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60" } });
  }
}

// CSV downloads, built from the same hourly stats as the site (Data page lists them). Every row carries its own counts.
const csvCell = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const CSV = {
  "/api/curves.csv": (S) => [["launchpad", "checkpoint_hours", "tokens_observed", "still_trading_pct", "ci95_low", "ci95_high", "censored", "liquid_10k_pct", "graduated_pct", "generated_at"],
    S.launchpads.flatMap((l) => l.curve.map((c) => [l.id, c.t, c.n, c.trading, c.ci?.[0], c.ci?.[1], c.censored, c.liquid, c.grad, S.generated_at]))],
  "/api/launchpads.csv": (S) => [["launchpad", "name", "launched_last_24h", "tracked", "half_life_hours", "half_life_under_hours", "generated_at"],
    S.launchpads.map((l) => [l.id, l.name, l.launched_24h, l.tracked, l.half_life?.h, l.half_life?.lt, S.generated_at])],
  "/api/chain.csv": (S) => [["launch_age_days", "launches_sampled", "still_trading_pct", "ci95_low", "ci95_high", "graduated_pct", "has_market_data_pct", "sampled_at"],
    (S.chain_pumpfun || []).map((c) => [c.days, c.n, c.trading, c.ci?.[0], c.ci?.[1], c.grad, c.listed, c.sampled_at])],
  "/api/listing.csv": (S) => [["taken_at", "listed_pools", "listed_trading", "listed_trading_pct", "pooled_onchain_pct", "times"],
    (S.listing_gap?.readings || []).map((r) => [r.taken_at, r.listed, r.listed_trading_n, r.listed_trading, S.listing_gap.pool.trading, r.times])],
  "/api/matched.csv": (S) => [["launch_age_days", "launched_from", "launched_to", "onchain_launches", "onchain_trading", "onchain_pct", "onchain_ci95_low", "onchain_ci95_high", "listed_pools", "listed_trading", "listed_pct", "listed_ci95_low", "listed_ci95_high", "times", "read_from", "read_to"],
    (S.matched || []).map((m) => [m.age_days, m.band_from, m.band_to, m.chain_n, m.chain_trading_n, m.chain_trading, m.chain_ci?.[0], m.chain_ci?.[1], m.listed, m.listed_trading_n, m.listed_trading, m.listed_ci?.[0], m.listed_ci?.[1], m.times, m.read_from, m.read_to])],
  "/api/cohort.csv": (C) => [["mint", "symbol", "launched_utc_hour", ...C.checkpoints_h.map((t) => `trading_at_${t}h`), "graduated", "launchpad", "cohort_hour"],
    C.tokens.map((t) => [t[0], t[1], t[2], ...t[3], t[4], C.launchpad, C.hour])],
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const p = url.pathname;
    // fresh share images pushed to KV every hour; the static copies are the fallback
    const og = p.match(/^\/og(?:\/([a-z0-9-]{1,40}))?\.png$/);
    if (og && env.STATS) {
      const img = await env.STATS.get("og:" + (og[1] || "home"), "arrayBuffer");
      if (img) return new Response(img, { headers: { "content-type": "image/png", "cache-control": "public, max-age=900" } });
    }
    // share links with their own preview card: /s/<launchpad> -> the launchpad page
    const sh = p.match(/^\/s\/([a-z0-9-]{1,40})$/);
    if (sh) {
      const id = sh[1];
      let name = id;
      try { const st = JSON.parse((env.STATS && (await env.STATS.get("stats"))) || "{}"); name = st.launchpads?.find((l) => l.id === id)?.name || id; } catch (e) { /* keep id */ }
      const safe = name.replace(/[^A-Za-z0-9 .-]/g, "");
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>How long ${safe} tokens last: Afterlaunch</title>
<meta property="og:title" content="How long ${safe} tokens last"><meta property="og:description" content="Live survival data for every new ${safe} token. Data by CoinGecko API.">
<meta property="og:image" content="${url.origin}/og/${id}.png"><meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0;url=/#/lp/${id}"></head><body><a href="/#/lp/${id}">Open Afterlaunch</a></body></html>`;
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
    }
    // the home page's token form without JavaScript: /t?q=<mint> -> /t/<mint>
    if (p === "/t") {
      const q = (url.searchParams.get("q") || "").trim();
      return Response.redirect(`${url.origin}${B58.test(q) ? "/t/" + q : "/#/check"}`, 302);
    }
    const tk = p.match(/^\/t\/([1-9A-HJ-NP-Za-km-z]{32,44})$/);
    if (tk && request.method === "GET") {
      const cache = caches.default, hit = await cache.match(request);
      if (hit) return hit;
      const res = await shareToken(env, request, url, tk[1]);
      ctx.waitUntil(cache.put(request, res.clone()));
      return res;
    }
    if ((p === "/" || p === "/index.html") && request.method === "GET") return renderIndex(request, env);
    if (!p.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (request.method !== "GET") return json({ error: "Only GET is supported." }, 405);
    const cache = caches.default;
    const hit = await cache.match(request);
    if (hit) return hit;
    let res;
    try {
      if (p === "/api/stats") {
        return getStats(env, request);
      } else if (CSV[p]) {
        const key = p === "/api/cohort.csv" ? "cohort" : "stats";
        const data = await (await getStats(env, request, key)).json();
        const [head, rows] = CSV[p](data);
        const body = [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
        const name = p.slice(5).replace(".csv", "");
        return new Response(body, { headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "public, max-age=300",
          "content-disposition": `attachment; filename="afterlaunch-${name}-${(data.generated_at || "").slice(0, 10)}.csv"`, "access-control-allow-origin": "*" } });
      } else if (p === "/api/cohort") {
        return getStats(env, request, "cohort");
      } else if (p.startsWith("/api/token/")) {
        const mint = decodeURIComponent(p.slice(11));
        if (!B58.test(mint)) return json({ error: "That is not a Solana token address." }, 400);
        // No API key (a fresh clone running wrangler dev): one saved reading, marked as a demo.
        if (!env.COINGECKO_API_KEY) return env.ASSETS.fetch(new Request(new URL("/demo/token.json", request.url)));
        const r = await tokenReport(env, mint);
        res = r ? json(r, 200, 60) : json({ error: "No market data for this token yet. New tokens appear within a few minutes of their first trade." }, 404, 30);
      } else if (p.startsWith("/api/wallet/")) {
        const owner = decodeURIComponent(p.slice(12));
        if (!B58.test(owner)) return json({ error: "That is not a Solana wallet address." }, 400);
        res = json(await walletReport(env, owner), 200, 120);
      } else {
        return json({ error: "Unknown endpoint." }, 404);
      }
    } catch (e) {
      return json({ error: "Live data is unavailable right now. Try again in a minute.", detail: String(e.message || e).slice(0, 120) }, 502, 0);
    }
    ctx.waitUntil(cache.put(request, res.clone()));
    return res;
  },
};
