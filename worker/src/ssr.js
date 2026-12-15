// Server-rendered first view of the home page, so the numbers and the first chart are in the HTML itself
// (link previews, readers without JavaScript, slow phones). app.js replaces it with the interactive page.
const CHECKS = [1, 6, 12, 24, 72, 168, 336, 720];
// Frozen listing-gap figure, the same as public/app.js ENTRY (see the Method page, 'The listing gap, measured').
const MATCH = {"day": "14–15 Dec", "sittings": "2", "rrci": "21 to 41 times", "perDay": "29 times on 14 Dec and 29 times on 15 Dec", "launch_days": "7", "bands": "12", "ages": "27 to 33 days", "listed": "4.8%", "ln": "4,168", "lk": "202", "onchain": "0.17%", "n": "25,247", "k": "42", "ci": "0.12–0.22%", "times": "about 29 times", "range": "10 to 161 times"};
const ENTRY = {"day": "14 Dec", "span": "8–14 Dec", "readings": "25", "listed": "12.2%", "listedRange": "1.5–23.4%", "listedN": "185 to 325", "onchain": "0.28%", "ci": "0.20–0.39%", "n": "11,979", "k": "33", "ages": "27 to 33 days", "times": "about 44 times", "timesRange": "5.3 to 84 times"};
const TLABEL = { 0: "launch", 1: "1h", 6: "6h", 12: "12h", 24: "1 day", 72: "3 days", 168: "7 days", 336: "14 days", 504: "21 days", 720: "30 days", 1080: "45 days", 1440: "60 days" };
const PALETTE = ["#2F55D4", "#D2542F", "#0F7B6C", "#8A4FC4", "#C98A00", "#2B8BB8", "#B0417B", "#5D7A1F"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtInt = (n) => (n == null ? "–" : Math.round(n).toLocaleString("en-US"));
const fmtPct = (p, d) => (p == null ? "–" : (p < 1 && p > 0 ? p.toFixed(d ?? 2) : p < 10 ? p.toFixed(d ?? 1) : Math.round(p)) + "%");
const timesWord = (r) => (r >= 10 ? `${Math.round(r)} times` : r >= 1.5 ? `${r.toFixed(1)} times` : "slightly");
const fmtHalf = (hl) => {
  if (!hl) return "–";
  if (hl.lt) return "under " + (TLABEL[hl.lt] || hl.lt + "h");
  const h = hl.h;
  return h < 2 ? Math.round(h * 60) + " min" : h < 48 ? (h < 10 ? h.toFixed(1) : Math.round(h)) + " h" : (h / 24).toFixed(1) + " days";
};
const fmtDay = (iso) => { const d = new Date(iso); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const fmtWhen = (iso) => { const d = new Date(iso); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`; };
const CG = `<a class="cg" href="https://www.coingecko.com/en/api?utm_source=afterlaunch&amp;utm_medium=referral" target="_blank" rel="noopener"><img src="/coingecko.svg" alt="" width="16" height="16">Data by CoinGecko API</a>`;
const src = (extra) => `<div class="src">${CG}<span>${extra || ""}</span></div>`;

function chart(S, lps) {
  const W = 1040, H = 360, L = 38, R = 132, T = 12, B = 30, FLOOR = 0.1;
  const xs = [0, ...CHECKS];
  const xi = (t) => L + (xs.indexOf(t) / (xs.length - 1)) * (W - L - R);
  const y = (p) => T + (1 - (Math.log10(Math.max(p, FLOOR)) + 1) / 3) * (H - T - B);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Share of tokens still trading by age, per launchpad, log scale">`;
  for (const p of [FLOOR, 1, 10, 100]) s += `<line class="gridl" x1="${L}" x2="${W - R}" y1="${y(p)}" y2="${y(p)}"/><text x="${L - 8}" y="${y(p) + 4}" text-anchor="end">${p === FLOOR ? "≤0.1%" : p + "%"}</text>`;
  xs.forEach((t) => { s += `<text x="${xi(t)}" y="${H - 10}" text-anchor="middle">${TLABEL[t]}</text>`; });
  s += `<line class="half" x1="${L}" x2="${W - R}" y1="${y(50)}" y2="${y(50)}"/><text class="halftxt" x="${W - R + 8}" y="${y(50) - 6}">half-life</text>`;
  const labels = [];
  lps.forEach((lp) => {
    const col = PALETTE[Math.max(0, S.launchpads.findIndex((l) => l.id === lp.id)) % PALETTE.length];
    const pts = [{ t: 0, v: 100 }, ...lp.curve.filter((c) => c.trading != null).map((c) => ({ t: c.t, v: c.trading }))];
    if (pts.length < 2) return;
    const cis = lp.curve.filter((c) => c.ci && c.trading != null);
    if (cis.length >= 2) {
      const up = cis.map((c) => `${xi(c.t).toFixed(1)},${y(c.ci[1]).toFixed(1)}`), dn = cis.map((c) => `${xi(c.t).toFixed(1)},${y(c.ci[0]).toFixed(1)}`).reverse();
      s += `<polygon class="ciband" style="fill:${col}" points="${[...up, ...dn].join(" ")}"/>`;
    }
    const adj = (a, b) => xs.indexOf(b.t) - xs.indexOf(a.t) === 1;
    s += `<path class="curve" style="stroke:${col}" d="${pts.map((p, i) => `${i && adj(pts[i - 1], p) ? "L" : "M"}${xi(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("")}"/>`;
    pts.forEach((p) => {
      if (!p.t) return;
      const c = lp.curve.find((k) => k.t === p.t);
      s += `<circle cx="${xi(p.t)}" cy="${y(p.v)}" r="3" fill="${col}"><title>${esc(lp.name)}: ${fmtPct(p.v)} at ${TLABEL[p.t]}${c?.ci ? ` (95% CI ${fmtPct(c.ci[0])} to ${fmtPct(c.ci[1])})` : ""}</title></circle>`;
      if (c?.censored) s += `<line class="censor" x1="${xi(p.t)}" x2="${xi(p.t)}" y1="${y(p.v) - 9}" y2="${y(p.v) - 4}" style="stroke:${col}"/>`;
    });
    if (lp.id === "pump-fun") {
      const chain = (S.chain_pumpfun || []).filter((c) => xs.includes(c.t) && !lp.curve.some((k) => k.t === c.t && k.trading != null));
      if (chain.length) {
        const from = pts[pts.length - 1];
        s += `<path class="curve" style="stroke:${col};stroke-dasharray:2 5" d="${[from, ...chain.map((c) => ({ t: c.t, v: c.trading }))].map((p, i) => `${i ? "L" : "M"}${xi(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("")}"/>`;
        chain.forEach((c) => {
          if (c.ci) s += `<line class="cibar" x1="${xi(c.t)}" x2="${xi(c.t)}" y1="${y(c.ci[1]).toFixed(1)}" y2="${y(c.ci[0]).toFixed(1)}" style="stroke:${col}"/>`;
          s += `<circle cx="${xi(c.t)}" cy="${y(c.trading)}" r="3.5" fill="var(--sheet)" stroke="${col}" stroke-width="2"><title>${esc(lp.name)}: ${fmtPct(c.trading)} at ${TLABEL[c.t]} (on-chain sample of ${c.n} launches)</title></circle>`;
        });
        pts.push({ t: chain[chain.length - 1].t, v: chain[chain.length - 1].trading });
      }
    }
    const last = pts[pts.length - 1];
    labels.push({ x: W - R + 10, y: y(last.v), text: lp.name, col });
  });
  labels.sort((a, b) => b.y - a.y);
  for (let i = 0; i < labels.length; i++) labels[i].y = Math.min(labels[i].y, i ? labels[i - 1].y - 14 : y(0));
  labels.forEach((l) => { s += `<text class="lbl" x="${l.x}" y="${l.y + 4}" style="fill:${l.col}">${esc(l.text)}</text>`; });
  return s + "</svg>";
}

export function homeHTML(S) {
  const point = (lp, t) => lp?.curve.find((c) => c.t === t);
  const MIN = S.definitions?.min_n || 30, small = (l) => l.launched_24h < MIN;
  const lps = S.launchpads.filter((l) => l.curve.length >= 2 && !small(l));
  const tot24 = S.launchpads.reduce((s, l) => s + l.launched_24h, 0);
  const pads = S.launchpads.filter((l) => l.launched_24h > 0).length;
  let n = 0, a = 0;
  for (const l of S.launchpads) { const p = point(l, 24); if (p) { n += p.n; a += (p.trading * p.n) / 100; } }
  const lv = (S.listing_view || []).find((x) => x.t === 720 && x.true_trading != null && !x.capped && x.listed >= 30);
  let lede = !(lv || S.matched?.length) ? "" : `<p class="lede">Market listings make month-old pump.fun tokens look <b>about 29 times healthier</b> than they are: <b>${MATCH.rrci}</b> (95% interval), and ${MATCH.perDay}. Read the same day with the same $50 line (${MATCH.day}, ${MATCH.bands} launch-day bands), ${MATCH.listed} of ${MATCH.ln} listed tokens still trade; of ${MATCH.n} launches from those days found on Solana, <b>${MATCH.onchain}</b> do (${MATCH.k}; 95% interval ${MATCH.ci}).</p>`;
  const pd = point(S.launchpads.find((l) => l.id === "pump-fun"), 24);
  lede += `<p class="lede lede-2">${pd?.ci ? `One day after launch, <b>${fmtPct(pd.trading, 2)}</b> of pump.fun tokens are still trading (95% interval ${fmtPct(pd.ci[0], 2)}–${fmtPct(pd.ci[1], 2)}, Kaplan-Meier, ${fmtInt(pd.n)} tokens)` : n >= 100 ? `One day after launch, <b>${fmtPct((100 * a) / n)}</b> of new tokens are still trading` : "New tokens stop trading fast"}. ${fmtInt(tot24)} tokens launched on ${pads} Solana launchpads in the last 24 hours.</p>`;
  const g = S.listing_gap;
  if (g?.readings?.length && g.pool) {
    const days = [...new Set(g.readings.map((r) => r.taken_at.slice(0, 10)))];
    lede += `<p class="small">Day by day, ${fmtDay(days[0] + "T12:00:00Z")} to ${fmtDay(days[days.length - 1] + "T12:00:00Z")}: the listed share swung between ${fmtPct(g.listed_min)} and ${fmtPct(g.listed_max)} across ${g.readings.length} readings, against ${fmtPct(g.pool.trading)} of ${fmtInt(g.pool.n)} launches found on Solana (95% ${fmtPct(g.pool.ci[0])}–${fmtPct(g.pool.ci[1])}).</p>`;
  }
  const pf = S.launchpads.find((l) => l.id === "pump-fun");
  const finds = [];
  const h1 = point(pf, 1), h6 = point(pf, 6);
  if (h1) finds.push(`An hour after launch, ${fmtPct(100 - h1.trading, 0)} of pump.fun tokens have already stopped trading${h6 ? `; six hours in, about 1 in ${fmtInt(100 / h6.trading)} is still trading` : ""}.`);
  const es = pf?.early_signals;
  if (es && es[0].trading_1d && es[2].trading_1d) finds.push(`Tokens with 50 or more traders in their first hour were ${timesWord(es[2].trading_1d / es[0].trading_1d)} as likely to still trade a day later (${fmtPct(es[2].trading_1d)} against ${fmtPct(es[0].trading_1d)} for under 10 traders). It is a base rate, not a trading signal: ${fmtPct(100 - es[2].trading_1d, 0)} of the busy tokens still stopped trading within a day.`);
  if (lv && lv.true_trading > 0) finds.push(`Read the same day with the same $50 line (${MATCH.day}), ${MATCH.listed} of listed month-old pump.fun tokens still traded against ${MATCH.onchain} of ${MATCH.n} launches from the same days found on Solana: ${MATCH.times} (95% interval ${MATCH.rrci}), ${MATCH.perDay}. Across ${ENTRY.readings} readings (${ENTRY.span}), a median ${ENTRY.listed} of listed month-old pump.fun pools still traded, against ${ENTRY.onchain} of ${ENTRY.n} launches found on Solana (95% ${ENTRY.ci}): listings look ${ENTRY.times} healthier, ${ENTRY.timesRange} depending on the reading. In the latest reading, counting only pools a market listing still shows, ${fmtPct(lv.listed_trading)} of month-old pump.fun tokens seem to trade. Counting every launch found on Solana, it is ${fmtPct(lv.true_trading)}.`);
  const shown = S.launchpads.filter((l) => l.launched_24h > 0 || l.curve.length);
  const nSmall = shown.filter(small).length;
  const rows = [...shown.filter((l) => !small(l)), ...shown.filter(small)].map((l, i) => {
    const p24 = point(l, 24), p168 = point(l, 168), p6 = point(l, 6);
    const head = small(l) && i === shown.length - nSmall ? `<tr class="few-head"><td colspan="6">Fewer than ${MIN} launches in the last 24 hours: too few to compare, so greyed here and left out of the chart</td></tr>` : "";
    return `${head}<tr${small(l) ? ' class="few"' : ""}><td><a href="#/lp/${esc(l.id)}">${esc(l.name)}</a></td><td>${fmtInt(l.launched_24h)}</td><td>${fmtHalf(l.half_life)}</td><td class="hide-sm">${p6 ? fmtPct(p6.trading) : "–"}</td><td>${p24 ? fmtPct(p24.trading) : "–"}</td><td>${p168 ? fmtPct(p168.trading) : l.id === "pump-fun" && S.chain_pumpfun?.find((c) => c.t === 168) ? `${fmtPct(S.chain_pumpfun.find((c) => c.t === 168).trading)}<span class="n">on-chain sample</span>` : `<span title="Not measured yet: the registry started on ${fmtDay(S.tracking_since)}">not yet</span>`}</td></tr>`;
  }).join("");
  return `<section class="hero" data-ssr="1">
    <p class="kicker">For a trader about to buy a token that launched an hour or two ago</p>
    <h1>About to buy a two-hour-old pump.fun token? Check it first.</h1>
    <p class="lede lede-2">Paste its address. In a few seconds you see its age and launchpad, whether it still trades, whether its creator can still mint more or freeze your tokens (read straight from Solana), and how tokens like it have done.</p>
    <form class="find" action="/t" method="get"><label class="sr" for="find-token">Solana token address</label><input id="find-token" name="q" autocomplete="off" spellcheck="false" placeholder="Token address, e.g. 9AGp…bonk"><button class="btn" type="submit">Check token</button></form>
    <p class="small">Read-only: Afterlaunch never asks you to connect or sign.</p>
    <h2>What usually happens to tokens like it</h2>
    ${lede}
    <p class="small muted">These are base rates across thousands of launches: how often tokens like it kept trading. They are not a forecast for any one token and not a trading signal.</p>
    <h2>Launchpads compared</h2>
    <div class="chart-wrap"><div id="chart">${chart(S, lps.slice(0, 5))}</div>
    <p class="chart-note">Share of tokens still trading by age, log scale. Shaded: 95% confidence interval (Kaplan-Meier, Greenwood). Ticks: tokens not yet old enough for that age, counted as censored, never as dead. Hollow dots: on-chain sample of pump.fun launches, with its 95% interval.</p>
    ${src(`Updated ${fmtWhen(S.generated_at)}`)}</div>
  </section>
  ${finds.length ? `<h2>What the data shows today</h2><ul class="ssr-finds">${finds.map((f) => `<li>${f}</li>`).join("")}</ul><p class="small"><a href="#/report">Read the Afterlaunch Report</a></p>` : ""}
  <h2>The life table</h2>
  <div class="scroll"><table class="life"><thead><tr><th>Launchpad</th><th>Launched, 24h</th><th>Half-life</th><th class="hide-sm">Trading at 6h</th><th>at 1 day</th><th>at 7 days</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p class="small">The registry started on ${fmtDay(S.tracking_since)}; a token reaches a checkpoint only once it is that old, so each later point fills in once tokens are that old. Past that, only pump.fun has figures, from an on-chain sample of launches 3 to 60 days old: only pump.fun launches can be listed from one create-only account, so the other launchpads wait for the registry.</p>
  ${src(`${fmtInt(S.tokens_tracked)} tokens tracked`)}`;
}
