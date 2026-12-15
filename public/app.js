// Afterlaunch front end. No framework, no build step.
const $ = (s, el = document) => el.querySelector(s);
const main = $("#main");
const CHECKS = [1, 6, 12, 24, 72, 168, 336, 720];
const TLABEL = { 0: "launch", 1: "1h", 6: "6h", 12: "12h", 24: "1 day", 72: "3 days", 168: "7 days", 336: "14 days", 504: "21 days", 720: "30 days", 1080: "45 days", 1440: "60 days" };
const TSHORT = { 0: "0", 1: "1h", 6: "6h", 12: "12h", 24: "1d", 72: "3d", 168: "7d", 336: "14d", 504: "21d", 720: "30d", 1080: "45d", 1440: "60d" };
const TWORD = { 1: "an hour", 6: "6 hours", 12: "12 hours", 24: "a day", 72: "3 days", 168: "a week", 336: "two weeks", 504: "three weeks", 720: "a month", 1080: "45 days", 1440: "two months" };
const PALETTE = ["#2F55D4", "#D2542F", "#0F7B6C", "#8A4FC4", "#C98A00", "#2B8BB8", "#B0417B", "#5D7A1F"];
const PALETTE_DARK = ["#7D9BFF", "#FF8A66", "#45C2A8", "#C59BFF", "#F0BE4A", "#6CC4EE", "#F07DB6", "#A9CF5E"];
const METRICS = { trading: "Still trading", liquid: "$10k+ liquidity", grad: "Graduated" };
const EXAMPLE_TOKENS = [];
// The listing-gap figure quoted in the entry, README and on the site, frozen on 14 Dec so all of them match.
// Listed: median of every 6-hourly megafilter reading of month-old pump.fun pools, 8 to 14 Dec. On chain: one pooled sample.
// Same day, same line: on-chain sample and listing read within minutes of each other for the same launch days, both at
// token level with $50 in 24 hours (collector/matched.py). Frozen so site, README and entry match.
const MATCH = {"day": "14–15 Dec", "sittings": "2", "rrci": "21 to 41 times", "perDay": "29 times on 14 Dec and 29 times on 15 Dec", "launch_days": "7", "bands": "12", "ages": "27 to 33 days", "listed": "4.8%", "ln": "4,168", "lk": "202", "onchain": "0.17%", "n": "25,247", "k": "42", "ci": "0.12–0.22%", "times": "about 29 times", "range": "10 to 161 times"};
// Frozen day-by-day series of listing readings (analysis/freeze_entry.py freeze_series), quoted in the entry.
const SERIES = {"from": "8 Dec", "to": "15 Dec", "days": "8", "readings": "29", "listedRange": "1.5–23.4%", "xRange": "7.5 to 74 times"};
const ENTRY = {"day": "14 Dec", "span": "8–14 Dec", "readings": "25", "listed": "12.2%", "listedRange": "1.5–23.4%", "listedN": "185 to 325", "onchain": "0.28%", "ci": "0.20–0.39%", "n": "11,979", "k": "33", "ages": "27 to 33 days", "times": "about 44 times", "timesRange": "5.3 to 84 times"};
let STATS = null;
let COHORT = null;
let state = { metric: "trading", shown: null, log: true, vmin: 50 };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtInt = (n) => (n == null ? "–" : Math.round(n).toLocaleString("en-US"));
const fmtPct = (p, d) => (p == null ? "–" : (p < 1 && p > 0 ? p.toFixed(d ?? 2) : p < 10 ? p.toFixed(d ?? 1) : Math.round(p)) + "%");
const fmtUsd = (n) => {
  if (n == null) return "–";
  if (n >= 1e9) return "$" + (n / 1e9).toFixed(1) + "B";
  if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
  if (n >= 1e4) return "$" + Math.round(n / 1e3) + "k";
  if (n >= 1000) return "$" + (n / 1e3).toFixed(1) + "k";
  if (n >= 1) return "$" + n.toFixed(0);
  if (n > 0) return "$" + n.toPrecision(2);
  return "$0";
};
const fmtAge = (h) => {
  if (h == null) return "unknown age";
  if (h < 1) return Math.max(1, Math.round(h * 60)) + " minutes";
  if (h < 48) return Math.round(h) + (Math.round(h) === 1 ? " hour" : " hours");
  if (h < 24 * 60) return Math.round(h / 24) + " days";
  if (h < 24 * 730) return Math.round(h / 24 / 30.4) + " months";
  return (h / 24 / 365).toFixed(1) + " years";
};
const timesWord = (r) => (r >= 10 ? `${Math.round(r)} times` : r >= 1.5 ? `${r.toFixed(1)} times` : "slightly");
const fmtHalf = (hl) => {
  if (!hl) return "–";
  if (hl.lt) return "under " + (TLABEL[hl.lt] || hl.lt + "h");
  const h = hl.h;
  return h < 2 ? Math.round(h * 60) + " min" : h < 48 ? (h < 10 ? h.toFixed(1) : Math.round(h)) + " h" : (h / 24).toFixed(1) + " days";
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDate = (iso) => { const d = new Date(iso); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const fmtWhen = (iso) => { const d = new Date(iso); return `${fmtDate(iso)}, ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`; };
const dark = () => matchMedia("(prefers-color-scheme: dark)").matches && document.documentElement.dataset.theme !== "light";
const colorFor = (i) => (dark() ? PALETTE_DARK : PALETTE)[i % PALETTE.length];

// How much the listed share moved across readings: listings churn as the launch day being read slides and quiet pools drop off.
const churn = (x) => {
  const h = x?.history;
  if (!h || h.readings < 3 || h.min == null) return "";
  const ci = (STATS.chain_pumpfun || []).find((c) => c.t === x.t)?.ci;
  return ` Across ${h.readings} readings since ${fmtDate(h.since)}, the listed share moved between ${fmtPct(h.min)} and ${fmtPct(h.max)}, because the day of launches being read slides forward and a few hundred listed pools heat up or cool down.${ci ? ` The on-chain share is measured on about a thousand launches; its 95% interval today tops out at ${fmtPct(ci[1])}.` : ""}`;
};
const fmtDay = (iso) => fmtDate(iso);
// Why the 7-day and later checkpoints can be empty: a token reaches a checkpoint only once it is that old.
function lateNote(S) {
  const since = new Date(S.tracking_since), full = (h) => new Date(since.getTime() + h * 3600e3);
  const next = [168, 336, 720].filter((h) => full(h) > new Date() && !S.launchpads.some((l) => l.curve.some((c) => c.t === h)));
  if (!next.length) return "";
  return `The registry started on ${fmtDate(S.tracking_since)}, so no tracked token is ${TWORD[next[0]]} old yet: ${next.map((h) => `the ${TLABEL[h]} point fills in from ${fmtDate(full(h).toISOString())}`).join(", ")}. Until then only pump.fun has figures past that age, from the on-chain sample of launches 3 to 60 days old (below). The other launchpads' curves stop earlier on purpose: only pump.fun launches can be listed from one create-only account, so they wait for the registry.`;
}
const CG_LINK = `<a class="cg" href="https://www.coingecko.com/en/api?utm_source=afterlaunch&utm_medium=referral" target="_blank" rel="noopener"><img src="/coingecko.svg" alt="" width="16" height="16">Data by CoinGecko API</a>`;
const src = (extra) => `<div class="src">${CG_LINK}<span>${extra || ""}</span></div>`;

async function loadStats() {
  if (STATS) return STATS;
  for (const u of ["/api/stats", "/data/stats.json"]) {
    try {
      const r = await fetch(u, { cache: "no-store" });
      if (r.ok) { STATS = await r.json(); return STATS; }
    } catch (e) { /* try the next source */ }
  }
  throw new Error("The survival data could not be loaded. Refresh the page in a minute.");
}

async function loadCohort() {
  if (COHORT !== null) return COHORT;
  for (const u of ["/api/cohort", "/data/cohort.json"]) {
    try { const r = await fetch(u, { cache: "no-store" }); if (r.ok) { COHORT = await r.json(); return COHORT; } } catch (e) { /* next */ }
  }
  COHORT = false;
  return COHORT;
}

/* ---------- one hour of launches, token by token ---------- */
function cohortBlock(c) {
  if (!c || !c.tokens?.length) return "";
  const steps = [0, ...c.checkpoints_h];
  const btns = steps.map((t, i) => `<button type="button" data-step="${i}" aria-pressed="false">${t === 0 ? "Launch" : TLABEL[t]}</button>`).join("");
  const d = new Date(c.hour);
  const h0 = String(d.getUTCHours()).padStart(2, "0"), h1 = String((d.getUTCHours() + 1) % 24).padStart(2, "0");
  return `<section class="cohort" aria-labelledby="cohort-h">
    <h2 id="cohort-h" class="sr">One hour of launches</h2>
    <p class="cohort-cap">Each dot is one token launched on ${esc(lpById(c.launchpad)?.name || c.launchpad)} between ${h0}:00 and ${h1}:00 UTC on ${fmtDate(c.hour)}. Pick an age to see which are still trading.</p>
    <div class="metric-switch steps" role="group" aria-label="Token age">${btns}</div>
    <canvas id="dots" role="img" aria-label="Dots for ${c.tokens.length} tokens"></canvas>
    <p class="cohort-count" id="dots-count" aria-live="polite"></p>
    <p class="small muted cohort-key"><span class="k alive"></span>Still trading <span class="k grad"></span>Graduated <span class="k dead"></span>Stopped trading. Tap a dot to check that token.</p>
    ${src("")}
  </section>`;
}

function bindCohort(c) {
  const cv = document.getElementById("dots");
  if (!cv) return;
  const steps = [0, ...c.checkpoints_h];
  const N = c.tokens.length;
  let step = steps.length - 1, geo = null;
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  function layout() {
    const W = cv.parentElement.clientWidth;
    let size = W < 500 ? 7 : 9, gap = W < 500 ? 2 : 3;
    let cols = Math.floor((W + gap) / (size + gap));
    while (Math.ceil(N / cols) * (size + gap) > 420 && size > 3) { size--; cols = Math.floor((W + gap) / (size + gap)); }
    const rows = Math.ceil(N / cols);
    const dpr = window.devicePixelRatio || 1;
    cv.style.width = W + "px"; cv.style.height = rows * (size + gap) + "px";
    cv.width = W * dpr; cv.height = rows * (size + gap) * dpr;
    geo = { size, gap, cols, dpr };
  }
  function state(i, s) {
    if (s === 0) return "alive";
    const tk = c.tokens[i], v = tk[3][s - 1];
    if (v == null) return "unknown";
    if (!v) return "dead";
    return tk[4] && s === steps.length - 1 ? "grad" : "alive";
  }
  function draw() {
    if (!geo) layout();
    const ctx = cv.getContext("2d"), { size, gap, cols, dpr } = geo;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    const col = { alive: css("--line"), grad: css("--grad"), dead: css("--dead"), unknown: css("--grid") };
    let alive = 0, grad = 0, known = 0;
    for (let i = 0; i < N; i++) {
      const st = state(i, step);
      if (st !== "unknown") known++;
      if (st === "alive" || st === "grad") alive++;
      if (st === "grad") grad++;
      ctx.fillStyle = col[st];
      ctx.globalAlpha = st === "dead" ? 0.55 : 1;
      const x = (i % cols) * (size + gap), y = Math.floor(i / cols) * (size + gap);
      ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size / 2, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    const t = steps[step];
    document.getElementById("dots-count").innerHTML = t === 0
      ? `<b>${fmtInt(N)}</b> tokens launched in one hour.`
      : `At ${TWORD[t] || TLABEL[t]}: <b>${fmtInt(alive)}</b> of ${fmtInt(known)} still trading (${fmtPct((100 * alive) / Math.max(1, known))})${grad ? `, ${fmtInt(grad)} graduated` : ""}.`;
    main.querySelectorAll("[data-step]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.step === step)));
  }
  main.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => { step = +b.dataset.step; draw(); }));
  cv.addEventListener("click", (e) => {
    const r = cv.getBoundingClientRect(), { size, gap, cols } = geo;
    const i = Math.floor((e.clientY - r.top) / (size + gap)) * cols + Math.floor((e.clientX - r.left) / (size + gap));
    if (i >= 0 && i < N) location.hash = "#/token/" + c.tokens[i][0];
  });
  addEventListener("resize", () => { if (document.getElementById("dots") === cv) { geo = null; draw(); } });
  layout();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { draw(); return; }
  step = 0; draw();
  let k = 0;
  const tick = () => { if (document.getElementById("dots") !== cv || k >= steps.length - 1) return; k++; step = k; draw(); setTimeout(tick, 900); };
  setTimeout(tick, 900);
}

const lpById = (id) => STATS?.launchpads.find((l) => l.id === id);
const point = (lp, t) => lp?.curve.find((c) => c.t === t);
const lpColorIndex = (id) => Math.max(0, STATS.launchpads.findIndex((l) => l.id === id));
// Launchpads with fewer than min_n launches in the last 24 hours are too small to compare: greyed in the table, left out of the chart.
const SMALL = (l) => l.launched_24h < (STATS.definitions?.min_n || 30);
const withCurve = () => STATS.launchpads.filter((l) => l.curve.length >= 2 && !SMALL(l));

/* ---------- chart ---------- */
function chartWidth() {
  const el = document.querySelector(".chart-wrap") || main;
  return (el.clientWidth || main.clientWidth || 360) - 26;
}
let resizeT;
let drawChart = null; // set by the page that owns #chart
function redraw() { const c = document.getElementById("chart"); if (c && drawChart) c.innerHTML = drawChart(); }
addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(redraw, 150); });
// The volume a token needs in a window to count as still trading; other thresholds come from the sensitivity curves.
const VMINS = [10, 50, 250, 1000];
const sensOn = (metric) => metric === "trading" && state.vmin !== 50;
function withVmin(lps, metric) {
  if (!sensOn(metric)) return lps;
  return lps.map((lp) => ({ ...lp, curve: (lp.sensitivity?.[state.vmin] || []).map((p) => ({ ...p })) }));
}
function chainFor(metric) {
  const ch = STATS.chain_pumpfun || [];
  if (!sensOn(metric)) return ch;
  return ch.map((c) => ({ ...c, trading: c.sens?.[state.vmin]?.trading ?? null, ci: c.sens?.[state.vmin]?.ci })).filter((c) => c.trading != null);
}
// Wilson 95% interval for k of n, in percent.
function wilson(k, n) {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + (z * z) / n, c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [100 * Math.max(0, c - h), 100 * Math.min(1, c + h)];
}
// Each on-chain age is a separate launch day read once, so with a handful of survivors per thousand a later age can read
// higher than an earlier one. A survival curve cannot rise: for the chart, neighbouring ages that would rise are pooled
// (pool-adjacent-violators, weighted by sample size) and the interval is recomputed on the pooled counts.
function monotoneChain(chain, metric, start) {
  const blocks = [];
  for (const c of chain) {
    const k = (c[metric] * c.n) / 100;
    blocks.push({ ts: [c.t], n: c.n, k });
    while (blocks.length > 1 && blocks[blocks.length - 1].k / blocks[blocks.length - 1].n > blocks[blocks.length - 2].k / blocks[blocks.length - 2].n) {
      const b = blocks.pop(), a = blocks[blocks.length - 1];
      a.ts.push(...b.ts); a.n += b.n; a.k += b.k;
    }
  }
  const out = [];
  for (const b of blocks) {
    let v = (100 * b.k) / b.n;
    if (start != null) v = Math.min(v, start);
    for (const t of b.ts) out.push({ ...chain.find((c) => c.t === t), [metric]: v, ci: metric === "trading" ? wilson(Math.round(b.k), b.n) : null, pooled: b.ts.length > 1 ? b.ts : null, pooled_n: b.n });
  }
  return out;
}
function curveChart(lps, metric, opts = {}) {
  lps = withVmin(lps, metric);
  const W = Math.max(300, Math.min(1040, opts.w || chartWidth())), narrow = W < 560;
  const H = opts.h || (narrow ? 260 : 360), L = 38, R = narrow ? 14 : 132, T = 12, B = 30;
  const xs = [0, ...CHECKS];
  const xi = (t) => L + (xs.indexOf(t) / (xs.length - 1)) * (W - L - R);
  // Log scale by default: after the first hours every launchpad sits under 2%, where a linear axis shows a flat line.
  const log = opts.log ?? state.log, FLOOR = 0.1;
  const y = log ? (p) => T + (1 - (Math.log10(Math.max(p, FLOOR)) + 1) / 3) * (H - T - B) : (p) => T + (1 - p / 100) * (H - T - B);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.label || "Survival curves")}">`;
  for (const p of log ? [FLOOR, 1, 10, 100] : [0, 25, 50, 75, 100]) {
    s += `<line class="gridl" x1="${L}" x2="${W - R}" y1="${y(p)}" y2="${y(p)}"/><text x="${L - 8}" y="${y(p) + 4}" text-anchor="end">${log && p === FLOOR ? "≤0.1%" : p + "%"}</text>`;
  }
  xs.forEach((t, i) => {
    s += `<text x="${xi(t)}" y="${H - 10}" text-anchor="middle">${(narrow ? TSHORT : TLABEL)[t]}</text>`;
  });
  if (metric === "trading") {
    s += `<line class="half" x1="${L}" x2="${W - R}" y1="${y(50)}" y2="${y(50)}"/><text class="halftxt" x="${narrow ? W - R - 4 : W - R + 8}" y="${y(50) - 6}" text-anchor="${narrow ? "end" : "start"}">half-life</text>`;
  }
  const labels = [];
  lps.forEach((lp) => {
    const pts = [{ t: 0, v: 100 }, ...lp.curve.map((c) => ({ t: c.t, v: c[metric] }))].filter((p) => p.v != null);
    if (metric !== "trading") pts.shift();
    if (pts.length < 2 && metric === "trading") return;
    if (!pts.length) return;
    const col = colorFor(lpColorIndex(lp.id));
    // Solid only between neighbouring checkpoints; a skipped checkpoint is unmeasured, so that stretch is drawn faint.
    const adj = (a, b) => xs.indexOf(b.t) - xs.indexOf(a.t) === 1;
    const d = pts.map((p, i) => `${i && adj(pts[i - 1], p) ? "L" : "M"}${xi(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
    const gaps = pts.slice(1).map((p, i) => (adj(pts[i], p) ? "" : `M${xi(pts[i].t).toFixed(1)},${y(pts[i].v).toFixed(1)}L${xi(p.t).toFixed(1)},${y(p.v).toFixed(1)}`)).join("");
    const dim = state.shown && !state.shown.has(lp.id) ? " dim" : "";
    // 95% confidence band (Greenwood, log-log) along the measured stretch of the still-trading curve
    if (metric === "trading" && !dim && opts.ci !== false) {
      const cis = lp.curve.filter((c) => c.ci && c.trading != null);
      if (cis.length >= 2) {
        const up = cis.map((c) => `${xi(c.t).toFixed(1)},${y(c.ci[1]).toFixed(1)}`), dn = cis.map((c) => `${xi(c.t).toFixed(1)},${y(c.ci[0]).toFixed(1)}`).reverse();
        s += `<polygon class="ciband" style="fill:${col}" points="${[...up, ...dn].join(" ")}"><title>${esc(lp.name)}: 95% confidence interval</title></polygon>`;
      }
    }
    s += `<path class="curve draw${dim}" style="stroke:${col};--len:1400" d="${d}"/>`;
    if (gaps) s += `<path class="curve gap${dim}" style="stroke:${col}" d="${gaps}"><title>${esc(lp.name)}: not measured in between</title></path>`;
    pts.forEach((p) => {
      if (!p.t) return;
      const c = metric === "trading" ? lp.curve.find((k) => k.t === p.t) : null;
      const ci = c?.ci ? ` (95% CI ${fmtPct(c.ci[0])} to ${fmtPct(c.ci[1])})` : "";
      s += `<circle cx="${xi(p.t)}" cy="${y(p.v)}" r="3" fill="${col}" class="${dim.trim()}"><title>${esc(lp.name)}: ${fmtPct(p.v)} at ${TLABEL[p.t]}${ci}</title></circle>`;
      // censoring mark: tokens alive at the previous checkpoint but not yet old enough for this one leave the risk set
      if (c?.censored && !dim) s += `<line class="censor" x1="${xi(p.t)}" x2="${xi(p.t)}" y1="${y(p.v) - 9}" y2="${y(p.v) - 4}" style="stroke:${col}"><title>${esc(lp.name)}: ${fmtInt(c.censored)} tokens not yet old enough for ${TLABEL[p.t]}, counted as censored, not dead</title></line>`;
    });
    let chain = lp.id === "pump-fun" && (metric === "trading" || metric === "grad") ? chainFor(metric).filter((c) => xs.includes(c.t) && !lp.curve.some((k) => k.t === c.t && k[metric] != null)) : [];
    if (chain.length) {
      const from = pts[pts.length - 1];
      chain = monotoneChain(chain, metric, from?.v);
      const cd = [from, ...chain.map((c) => ({ t: c.t, v: c[metric] }))].map((p, i) => `${i ? "L" : "M"}${xi(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
      s += `<path class="curve${dim}" style="stroke:${col};stroke-dasharray:2 5" d="${cd}"/>`;
      chain.forEach((c) => {
        const ci = metric === "trading" && c.ci ? c.ci : null;
        if (ci && !dim && opts.ci !== false) s += `<line class="cibar" x1="${xi(c.t)}" x2="${xi(c.t)}" y1="${y(ci[1]).toFixed(1)}" y2="${y(ci[0]).toFixed(1)}" style="stroke:${col}"/>`;
        s += `<circle cx="${xi(c.t)}" cy="${y(c[metric])}" r="3.5" fill="var(--sheet)" stroke="${col}" stroke-width="2" class="${dim.trim()}"><title>${esc(lp.name)}: ${fmtPct(c[metric])} at ${TLABEL[c.t]} (on-chain sample of ${c.pooled ? `${fmtInt(c.pooled_n)} launches, ages ${c.pooled.map((t) => TLABEL[t]).join(", ")} pooled so the curve cannot rise` : `${c.n} launches`}${ci ? `, 95% CI ${fmtPct(ci[0])} to ${fmtPct(ci[1])}` : ""})</title></circle>`;
      });
      pts.push({ t: chain[chain.length - 1].t, v: chain[chain.length - 1][metric] });
    }
    const last = pts[pts.length - 1];
    if (!dim && !narrow) labels.push({ x: W - R + 10, y: y(last.v), text: lp.name, col });
  });
  // Labels sit in the right gutter, stacked upward from the floor so they never fall onto the axis.
  labels.sort((a, b) => b.y - a.y);
  for (let i = 0; i < labels.length; i++) labels[i].y = Math.min(labels[i].y, i ? labels[i - 1].y - 14 : y(0));
  labels.forEach((l) => { s += `<text class="lbl" x="${l.x}" y="${l.y + 4}" style="fill:${l.col}">${esc(l.text)}</text>`; });
  return s + "</svg>";
}

function spark(lp) {
  const pts = [{ t: 0, v: 100 }, ...lp.curve.map((c) => ({ t: c.t, v: c.trading }))];
  const xs = [0, ...CHECKS];
  const W = 72, H = 22;
  const d = pts.map((p, i) => `${i ? "L" : "M"}${((xs.indexOf(p.t) / (xs.length - 1)) * W).toFixed(1)},${(2 + (1 - p.v / 100) * (H - 4)).toFixed(1)}`).join("");
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${d}" fill="none" stroke="${colorFor(lpColorIndex(lp.id))}" stroke-width="1.8"/></svg>`;
}

/* ---------- auto-written note: every number comes from stats.json ---------- */
function weeklyNote() {
  const lps = withCurve();
  if (!lps.length) return "";
  const tot24 = STATS.launchpads.reduce((s, l) => s + l.launched_24h, 0);
  const at = (lp, t) => point(lp, t)?.trading;
  const best = [...lps].filter((l) => at(l, 24) != null).sort((a, b) => at(b, 24) - at(a, 24));
  const big = [...lps].sort((a, b) => b.launched_24h - a.launched_24h)[0];
  const parts = [];
  parts.push(`<p>${fmtInt(tot24)} tokens launched on the Solana launchpads we track in the last 24 hours. ${esc(big.name)} alone accounted for ${fmtPct((100 * big.launched_24h) / Math.max(1, tot24))} of them.</p>`);
  if (best.length >= 2) {
    const a = best[0], z = best[best.length - 1];
    parts.push(`<p>A day after launch, ${esc(a.name)} tokens were the most likely to still be trading (${fmtPct(at(a, 24))}, ${fmtInt(point(a, 24).n)} tokens observed). ${esc(z.name)} tokens were the least likely (${fmtPct(at(z, 24))}, ${fmtInt(point(z, 24).n)} observed).</p>`);
  }
  const hl = lps.filter((l) => l.half_life).map((l) => `${esc(l.name)} ${fmtHalf(l.half_life)}`);
  if (hl.length) parts.push(`<p>Half-lives, the time until half of a launchpad's tokens stop trading: ${hl.join("; ")}.</p>`);
  const pf = lpById("pump-fun");
  const pr = pf?.predictors?.filter((r) => r["24"]);
  if (pr && pr.length >= 2) {
    const lo = pr[0], hi = pr[pr.length - 1];
    parts.push(`<p>Early crowds matter. pump.fun tokens with ${esc(lo.bucket)} traders in their first hours were still trading a day later ${fmtPct(lo["24"].trading)} of the time; tokens with ${esc(hi.bucket)} traders, ${fmtPct(hi["24"].trading)}.</p>`);
  }
  return `<div class="note">${parts.join("")}</div>`;
}

/* ---------- pages ---------- */
function headline() {
  const tot24 = STATS.launchpads.reduce((s, l) => s + l.launched_24h, 0);
  const pads = STATS.launchpads.filter((l) => l.launched_24h > 0).length;
  const agg = (t, k) => {
    let n = 0, a = 0;
    for (const l of STATS.launchpads) { const p = point(l, t); if (p) { n += p.n; a += (p[k] * p.n) / 100; } }
    return n >= 100 ? { pct: (100 * a) / n, n } : null;
  };
  const d1 = agg(24, "trading"), h6 = agg(6, "trading");
  let s = "";
  if ((STATS.listing_view || []).length || (STATS.matched || []).length) s += `<p class="lede">Market listings make month-old pump.fun tokens look <b>about 29 times healthier</b> than they are: <b>${MATCH.rrci}</b> (95% interval), and ${MATCH.perDay}. Read the same day with the same $50 line (${MATCH.day}, ${MATCH.bands} launch-day bands), ${MATCH.listed} of ${MATCH.ln} listed tokens still trade; of ${MATCH.n} launches from those days found on Solana, <b>${MATCH.onchain}</b> do (${MATCH.k}; 95% interval ${MATCH.ci}).</p>`;
  const pd = point(lpById("pump-fun"), 24);
  s += `<p class="lede lede-2">${pd?.ci ? `One day after launch, <b>${fmtPct(pd.trading, 2)}</b> of pump.fun tokens are still trading (95% interval ${fmtPct(pd.ci[0], 2)}–${fmtPct(pd.ci[1], 2)}, Kaplan-Meier, ${fmtInt(pd.n)} tokens)` : d1 ? `One day after launch, <b>${fmtPct(d1.pct)}</b> of new tokens are still trading` : h6 ? `Six hours after launch, <b>${fmtPct(h6.pct)}</b> of new tokens are still trading` : "New tokens stop trading fast"}. ${fmtInt(tot24)} tokens launched on ${pads} Solana launchpads in the last 24 hours.</p>`;
  return s;
}

// Day by day: every 6-hourly listing reading of month-old pump.fun pools, grouped by day, against every launch found on
// Solana; plus the same-day matched gap on the days it was read. Shows the spread, not one number.
function seriesBlock() {
  const g = STATS.listing_gap;
  if (!g?.readings?.length || !g.pool) return "";
  const days = new Map();
  for (const r of g.readings) { const d = r.taken_at.slice(0, 10); if (!days.has(d)) days.set(d, []); days.get(d).push(r); }
  const mByDay = new Map();
  for (const m of STATS.matched || []) { const d = m.read_to.slice(0, 10); if (!mByDay.has(d)) mByDay.set(d, []); mByDay.get(d).push(m); }
  const med = (a) => { const b = [...a].sort((x, y) => x - y), k = b.length >> 1; return b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2; };
  const dayX = g.pool.trading > 0 ? [...days.values()].map((rs) => med(rs.map((r) => r.listed_trading)) / g.pool.trading) : [];
  const rows = [...days.entries()].map(([d, rs]) => {
    const v = rs.map((r) => r.listed_trading), lo = Math.min(...v), hi = Math.max(...v), m = med(v);
    // same-day matched, pooled over that day's bands (every band counts, including ones with no on-chain survivor)
    const mt = mByDay.get(d) || [], ck = mt.reduce((a, x) => a + x.chain_trading_n, 0), cn = mt.reduce((a, x) => a + x.chain_n, 0);
    const pooledX = ck ? (mt.reduce((a, x) => a + x.listed_trading_n, 0) / mt.reduce((a, x) => a + x.listed, 0)) / (ck / cn) : null;
    const xw = (r) => (r >= 10 ? Math.round(r) : r.toFixed(1)) + "×";
    return `<tr><td class="age">${fmtDate(d + "T12:00:00Z")}</td>
      <td>${fmtPct(m)}<span class="n">${rs.length > 1 ? `${rs.length} readings, ${fmtPct(lo)}–${fmtPct(hi)}` : "1 reading"}</span></td>
      <td>${g.pool.trading > 0 ? xw(m / g.pool.trading) : "–"}${pooledX ? `<span class="n">same-day matched: ${xw(pooledX)} (${mt.length} launch-day band${mt.length > 1 ? "s" : ""})</span>` : ""}</td></tr>`;
  }).join("");
  return `<h3 class="series-h">Day by day</h3>
  <div class="scroll"><table class="life series"><thead><tr><th>Read on</th><th>Listed month-old tokens still trading</th><th>Times the share of every launch (${fmtPct(g.pool.trading)})</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p class="small">From ${SERIES.from} to ${SERIES.to} (${SERIES.readings} readings), the listed share ran ${SERIES.xRange} the share of every launch, day by day. It swings with the launch day being read (${SERIES.listedRange}), but it never comes near the share of every launch: ${ENTRY.onchain} of ${ENTRY.n} pump.fun launches aged ${ENTRY.ages} found on Solana (95% ${ENTRY.ci}). <a href="#/method">How each side is counted</a> · <a href="/api/listing.csv" download>listing.csv</a> · <a href="/api/matched.csv" download>matched.csv</a></p>`;
}

// Survivors shown by name: plain-ASCII symbols only (look-alike tickers such as a Cyrillic "USDC" are left out) and no slurs.
const SHOWABLE = (t) => /^[\x20-\x7E]{1,20}$/.test(t.symbol || "") && !/n[i1!]gg|f[a@]gg|retard|kike|rape|hitler|nazi/i.test(`${t.symbol} ${t.name}`);
function survivorList() { return (STATS.survivors || []).filter(SHOWABLE); }

// One real token to try the check on: a pump.fun token from our cohorts that is still trading days later.
function tryLink() {
  const t = survivorList().find((x) => x.dex === "pump-fun") || survivorList()[0];
  return t ? ` Try it on <a href="#/token/${esc(t.token)}">${esc(t.symbol)}</a>, a ${esc(lpById(t.dex)?.name || t.dex)} token that made it.` : "";
}

function renderHome() {
  const lps = withCurve();
  if (!state.shown) state.shown = new Set(lps.slice(0, 5).map((l) => l.id));
  const legend = lps.map((l) => `<button type="button" data-lp="${esc(l.id)}" aria-pressed="${state.shown.has(l.id)}"><i style="background:${colorFor(lpColorIndex(l.id))}"></i>${esc(l.name)}</button>`).join("");
  const switcher = Object.entries(METRICS).map(([k, v]) => `<button type="button" data-metric="${k}" aria-pressed="${state.metric === k}">${v}</button>`).join("");
  const listed = STATS.launchpads.filter((l) => l.launched_24h > 0 || l.curve.length);
  const nSmall = listed.filter(SMALL).length;
  const rows = [...listed.filter((l) => !SMALL(l)), ...listed.filter(SMALL)].map((l, i) => {
    const p24 = point(l, 24), p168 = point(l, 168), p6 = point(l, 6);
    const lastGrad = [...l.curve].reverse().find((c) => c.grad != null);
    const head = SMALL(l) && i === listed.length - nSmall ? `<tr class="few-head"><td colspan="9">Fewer than ${STATS.definitions?.min_n || 30} launches in the last 24 hours: too few to compare, so greyed here and left out of the chart</td></tr>` : "";
    return `${head}<tr${SMALL(l) ? ' class="few"' : ""}><td><a href="#/lp/${esc(l.id)}">${esc(l.name)}</a></td>
      <td>${fmtInt(l.launched_24h)}</td>
      <td>${fmtHalf(l.half_life)}</td>
      <td class="hide-sm">${p6 ? fmtPct(p6.trading) : "–"}</td>
      <td>${p24 ? fmtPct(p24.trading) : "–"}</td>
      <td>${p168 ? fmtPct(p168.trading) : l.id === "pump-fun" && STATS.chain_pumpfun?.find((c) => c.t === 168) ? `${fmtPct(STATS.chain_pumpfun.find((c) => c.t === 168).trading)}<span class="n">on-chain sample</span>` : `<span title="Not measured yet: the registry started on ${fmtDay(STATS.tracking_since)}">not yet</span>`}</td>
      <td class="hide-sm">${p24 ? fmtPct(p24.liquid) : "–"}</td>
      <td class="hide-sm">${lastGrad ? fmtPct(lastGrad.grad) + `<span class="n">by ${TLABEL[lastGrad.t]}</span>` : "–"}</td>
      <td class="hide-sm">${l.curve.length >= 2 ? spark(l) : ""}</td></tr>`;
  }).join("");
  main.innerHTML = `
  <section class="hero">
    <p class="kicker">For a trader about to buy a token that launched an hour or two ago</p>
    <h1>About to buy a two-hour-old pump.fun token? Check it first.</h1>
    <p class="lede lede-2">Paste its address. In a few seconds you see its age and launchpad, whether it still trades, whether its creator can still mint more or freeze your tokens (read straight from Solana), and how tokens like it have done.</p>
    ${findForm("token")}
    <p class="small">Read-only: Afterlaunch never asks you to connect or sign.${tryLink()}</p>
    <h2>What usually happens to tokens like it</h2>
    ${headline()}
    ${seriesBlock()}
    <p class="small muted">These are base rates across thousands of launches: how often tokens like it kept trading. They are not a forecast for any one token and not a trading signal.</p>
    ${cohortBlock(COHORT)}
    <h2>Launchpads compared</h2>
    <div class="chart-wrap">
      <div class="chart-controls"><div class="metric-switch" role="group" aria-label="What to plot">${switcher}</div>
      <div class="metric-switch vmin" role="group" aria-label="Volume needed to count as still trading"><span class="sw-lbl">Trading means at least</span>${VMINS.map((v) => `<button type="button" data-vmin="${v}" aria-pressed="${state.vmin === v}">$${fmtInt(v)}</button>`).join("")}</div>
      <div class="metric-switch scale" role="group" aria-label="Vertical scale"><button type="button" data-scale="log" aria-pressed="${state.log}">Log</button><button type="button" data-scale="lin" aria-pressed="${!state.log}">Linear</button></div></div>
      <div id="chart">${lps.length ? curveChart(lps, state.metric, { label: "Share of tokens " + METRICS[state.metric].toLowerCase() + " by age, per launchpad" }) : `<p class="empty">The first checkpoints are still being collected. Curves appear six hours after tracking starts.</p>`}</div>
      <div class="legend" role="group" aria-label="Launchpads shown">${legend}</div>
      <p class="chart-note">Shaded: 95% confidence interval (Kaplan-Meier, Greenwood). Ticks: tokens not yet old enough for that age, counted as censored, never as dead. Hollow dots: on-chain sample, with its 95% interval. Change "Trading means at least" to see the same curves at a stricter or looser line; the shape holds. Past 7 days only pump.fun has points, from the on-chain sample; the note under the life table says why.</p>
      ${src(`Updated ${fmtWhen(STATS.generated_at)}`)}
    </div>
  </section>
  <h2>The life table</h2>
  <p class="small">Share of each launchpad's tokens that were still trading at each age. Half-life is the age at which half of them had stopped. Tap a launchpad for its cohorts and what goes with survival.</p>
  <div class="scroll"><table class="life">
    <thead><tr><th>Launchpad</th><th>Launched, 24h</th><th>Half-life</th><th class="hide-sm">Trading at 6h</th><th>at 1 day</th><th>at 7 days</th><th class="hide-sm">$10k+ liquid at 1 day</th><th class="hide-sm">Graduated</th><th class="hide-sm"><span class="sr">Curve</span></th></tr></thead>
    <tbody>${rows}</tbody></table></div>
  <p class="small">${lateNote(STATS)}</p>
  ${src(`${fmtInt(STATS.tokens_tracked)} tokens tracked since ${fmtDate(STATS.tracking_since)}`)}
  ${biasSection()}
  ${longRunSection()}
  ${copycatSection()}
  <h2>This week in token survival</h2>
  ${weeklyNote() || `<p class="empty">The note is written once a day of checkpoints is in.</p>`}
  <h2>Tokens that made it</h2>
  ${survivors()}
  `;
  bindFind();
  if (COHORT) bindCohort(COHORT);
  main.querySelectorAll("[data-scale]").forEach((b) => b.addEventListener("click", () => { state.log = b.dataset.scale === "log"; main.querySelectorAll("[data-scale]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); redraw(); }));
  main.querySelectorAll("[data-vmin]").forEach((b) => b.addEventListener("click", () => { state.vmin = +b.dataset.vmin; main.querySelectorAll("[data-vmin]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); redraw(); }));
  main.querySelectorAll("[data-metric]").forEach((b) => b.addEventListener("click", () => { state.metric = b.dataset.metric; main.querySelectorAll("[data-metric]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); redraw(); }));
  main.querySelectorAll("[data-lp]").forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.lp;
    state.shown.has(id) ? state.shown.delete(id) : state.shown.add(id);
    b.setAttribute("aria-pressed", state.shown.has(id));
    redraw();
  }));
  drawChart = lps.length ? () => curveChart(withCurve(), state.metric, { label: "Share of tokens " + METRICS[state.metric].toLowerCase() + " by age, per launchpad" }) : null;
  redraw();
}

function copycatSection() {
  const pf = lpById("pump-fun");
  const cc = pf?.copycats;
  if (!cc || cc.share == null) return "";
  const o = cc.curves.original, c = cc.curves.clone;
  const ts = o.map((x) => x.t).filter((t) => c.some((y) => y.t === t));
  const rows = ts.map((t) => {
    const a = o.find((x) => x.t === t), b = c.find((x) => x.t === t);
    return `<tr><td class="age">${TLABEL[t]}</td><td>${fmtPct(a.trading)}<span class="n">${fmtInt(a.n)} tokens</span></td><td>${fmtPct(b.trading)}<span class="n">${fmtInt(b.n)} tokens</span></td></tr>`;
  }).join("");
  return `<h2>Most launches are copies</h2>
  <p class="lede" style="font-size:19px">${fmtPct(cc.share)} of pump.fun launches reuse the name of a token launched in the 24 hours before.</p>
  ${rows ? `<div class="scroll"><table class="life"><thead><tr><th>Age</th><th>Still trading: first of its name</th><th>Still trading: a copy</th></tr></thead><tbody>${rows}</tbody></table></div>` : ""}
  ${src("Names compared without case or spacing")}`;
}

// Every listing reading of month-old pump.fun pools (dots) against the pooled on-chain share (band at the bottom).
// Same-day matched bands: one row per launch day, listing against chain, counts and 95% intervals.
function matchedTable() {
  const ms = STATS.matched || [];
  if (!ms.length) return "";
  const rows = [...ms].sort((a, b) => b.read_to.localeCompare(a.read_to) || a.age_days - b.age_days).slice(0, 14).map((m) => `<tr><td>${m.age_days} days ago<span class="n">read ${fmtDate(m.read_to)}</span><span class="n">launched ${fmtDate(new Date((Date.parse(m.band_from) + Date.parse(m.band_to)) / 2).toISOString())} ±12 h</span></td>
    <td>${fmtPct(m.listed_trading)}<span class="n">${fmtInt(m.listed_trading_n)} of ${fmtInt(m.listed)}</span><span class="n">95% ${fmtPct(m.listed_ci[0])}–${fmtPct(m.listed_ci[1])}</span></td>
    <td>${fmtPct(m.chain_trading)}<span class="n">${fmtInt(m.chain_trading_n)} of ${fmtInt(m.chain_n)}</span><span class="n">95% ${fmtPct(m.chain_ci[0])}–${fmtPct(m.chain_ci[1])}</span></td>
    <td>${m.times != null ? timesWord(m.times) : "–"}</td></tr>`).join("");
  const r0 = ms.map((m) => m.read_from).sort()[0], r1 = ms.map((m) => m.read_to).sort().slice(-1)[0];
  return `<div class="scroll"><table class="life mt"><thead><tr><th>Launched</th><th>Listed tokens trading</th><th>Every launch trading</th><th>Gap</th></tr></thead><tbody>${rows}</tbody></table></div>
  <p class="small">Read ${fmtWhen(r0)} to ${fmtWhen(r1).replace(/^.*, /, "")}.</p>
  <p class="small">Both sides count a token as trading if it did $50 or more of volume in the last 24 hours across all of its pools, and both are read through the CoinGecko API within minutes of each other, so the only difference is who is in the denominator. Download: <a href="/api/matched.csv" download>matched.csv</a>.</p>`;
}

function gapChart() {
  const g = STATS.listing_gap;
  if (!g || !g.readings?.length || !g.pool) return "";
  const W = Math.max(300, Math.min(chartWidth(), 900)), H = 210, L = 40, R = 12, T = 12, B = 28;
  const rs = g.readings, t0 = Date.parse(rs[0].taken_at), t1 = Math.max(t0 + 1, Date.parse(rs[rs.length - 1].taken_at));
  const top = Math.max(5, Math.ceil(Math.max(...rs.map((r) => r.listed_trading)) / 5) * 5);
  const x = (iso) => L + ((Date.parse(iso) - t0) / (t1 - t0)) * (W - L - R), y = (v) => T + (1 - v / top) * (H - T - B);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Listed share of month-old pump.fun pools still trading, per reading, against the share of all launches found on Solana">`;
  for (let v = 0; v <= top; v += top > 20 ? 10 : 5) s += `<line class="gridl" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`;
  const days = [...new Set(rs.map((r) => r.taken_at.slice(0, 10)))];
  days.forEach((d) => { const xx = x(d + "T12:00:00Z"); if (xx > L && xx < W - R) s += `<text x="${xx}" y="${H - 8}" text-anchor="middle">${fmtDate(d + "T12:00:00Z")}</text>`; });
  const ci = g.pool.ci;
  s += `<rect x="${L}" width="${W - L - R}" y="${y(ci[1])}" height="${Math.max(1.5, y(ci[0]) - y(ci[1]))}" style="fill:var(--line);opacity:.35"/><line x1="${L}" x2="${W - R}" y1="${y(g.pool.trading)}" y2="${y(g.pool.trading)}" style="stroke:var(--line);stroke-width:2"/>`;
  s += rs.map((r) => `<circle cx="${x(r.taken_at)}" cy="${y(r.listed_trading)}" r="4.5" style="fill:var(--ink-3)"><title>${fmtWhen(r.taken_at)}: ${fmtPct(r.listed_trading)} of ${fmtInt(r.listed)} listed pools still traded (${r.times != null ? timesWord(r.times) : "–"} the on-chain share)</title></circle>`).join("");
  s += `<text x="${L + 8}" y="${y(g.pool.trading) - 7}" text-anchor="start" style="fill:var(--line)">every launch found on Solana: ${fmtPct(g.pool.trading)} of ${fmtInt(g.pool.n)}</text></svg>`;
  return `<div class="chart-wrap">${s}<p class="chart-note">Grey dots: each 6-hourly reading of the pools a listing still shows (${fmtInt(g.n_readings)} so far, median ${g.listed_median.toFixed(1)}%; the figures above are frozen at the first 25). Blue line and band: the pooled on-chain share and its 95% interval. Hover or tap a dot for its date and count.</p>${src("Listed pools: CoinGecko API megafilter. Launches: Solana mainnet")}</div>`;
}

function biasSection() {
  const lv = (STATS.listing_view || []).filter((x) => x.true_trading != null && !x.capped && x.listed >= 30);
  if (!lv.length) return "";
  const m = lv.find((x) => x.t === 720) || lv[lv.length - 1];
  const ratio = m.true_trading > 0 ? m.listed_trading / m.true_trading : null;
  const max = Math.max(...lv.map((x) => x.listed_trading), 1);
  const bars = lv.map((x) => `<tr><td class="age">${TLABEL[x.t] || Math.round(x.t / 24) + " days"}</td>
    <td style="text-align:left;width:38%"><span class="hbar list" style="width:${(100 * x.listed_trading) / max}%"></span>${fmtPct(x.listed_trading)}<span class="n">of ${fmtInt(x.listed)} pools still listed</span></td>
    <td style="text-align:left;width:38%"><span class="hbar true" style="width:${Math.max(1, (100 * x.true_trading) / max)}%"></span>${fmtPct(x.true_trading)}<span class="n">of ${fmtInt(x.true_n)} launches</span></td></tr>`).join("");
  return `<h2>Why other survival numbers look better</h2>
  <p class="lede" style="font-size:19px">Same day, same line. On ${MATCH.day}, for pump.fun tokens launched ${MATCH.ages} earlier, a market listing shows ${MATCH.listed} still trading. Count every launch from the same days found on Solana, read within the same hour, and it is ${MATCH.onchain}: ${MATCH.times} lower (95% interval ${MATCH.rrci}), and ${MATCH.perDay}. Band by band it runs ${MATCH.range}; the widest bands are the ones where 0 or 1 of about 2,000 launches still trade.</p>
  ${matchedTable()}
  <h3>Over a week of readings</h3>
  <p>The listing is also read every 6 hours. Its median, ${ENTRY.listed}, against one pooled on-chain sample of ${ENTRY.n} launches (${ENTRY.onchain}) gives ${ENTRY.times}, ${ENTRY.timesRange} across ${ENTRY.readings} readings (${ENTRY.span}). Read the same day, the gap is the one above.</p>
  ${gapChart()}
  <p class="small"><b>Where each number comes from.</b> Listed: every 6 hours, Afterlaunch asks the CoinGecko API's megafilter for every pump.fun pool it still lists among launches from 30 days earlier (a 24-hour band of launch times), then counts the share with $50 or more of volume in the last 24 hours; each reading covers ${ENTRY.listedN} listed pools. On Solana: ${ENTRY.n} pump.fun launches aged ${ENTRY.ages}, found from their launch transactions at random moments spread across those days and read through the CoinGecko API on ${ENTRY.day}; ${ENTRY.k} of them still trade (95% interval ${ENTRY.ci}). The pooled sample is kept, never redrawn, and its size is what pins the bottom of the gap.</p>
  <p class="pin"><b>Latest hourly reading (${fmtWhen(m.taken_at)}):</b> ${fmtPct(m.listed_trading)} of listed ${({ 168: "week", 336: "two-week", 504: "three-week", 720: "month", 1080: "45-day", 1440: "two-month" })[m.t] || Math.round(m.t / 24) + "-day"}-old pools against ${fmtPct(m.true_trading)} of ${fmtInt(m.true_n)} launches${ratio && ratio >= 1.5 ? ` (${timesWord(ratio)})` : ""}. The listed share moves as the sampled launch day slides forward; every daily on-chain sample has stayed under 1%. The figure we quote is fixed at the ${ENTRY.day} sample (${ENTRY.n} launches, 95% interval ${ENTRY.ci}) so it matches our write-ups.</p>
  <p class="small">Market listings stop showing a pool a few days after it goes quiet, so any study built on them (including one on CoinGecko's megafilter) counts only the survivors and overstates survival. Afterlaunch takes its denominator from Solana itself: the launch transactions. Readings from ${fmtWhen(m.taken_at)}.${churn(m)}</p>
  <div class="scroll"><table class="life"><thead><tr><th>Age</th><th style="text-align:left">Counting listed pools</th><th style="text-align:left">Counting every launch</th></tr></thead><tbody>${bars}</tbody></table></div>
  ${src("Listed pools: CoinGecko API megafilter. Launches: Solana mainnet")}`;
}

function longRunSection() {
  const ch = STATS.chain_pumpfun || [];
  if (!ch.length) return "";
  const rows = ch.map((c) => `<tr><td class="age">${c.days} ${c.days === 1 ? "day" : "days"}</td><td>${fmtInt(c.n)}</td><td>${fmtPct(c.trading)}<span class="n">${fmtInt(Math.round((c.trading * c.n) / 100))} of ${fmtInt(c.n)}${c.ci ? ` · 95% ${fmtPct(c.ci[0])}–${fmtPct(c.ci[1])}` : ""}</span></td><td>${fmtPct(c.grad)}</td><td class="hide-sm">${fmtPct(c.listed)}</td></tr>`).join("");
  const m = ch.find((c) => c.days === 30) || ch[ch.length - 1];
  const late = ch.filter((c) => c.days >= 7), lk = late.reduce((a, c) => a + Math.round((c.trading * c.n) / 100), 0), ln = late.reduce((a, c) => a + c.n, 0), lci = wilson(lk, ln);
  const pooledNote = late.length >= 2 && ln ? `<p class="pin">Each row is a different launch day, read once today, and each holds only a handful of trading tokens per thousand, so a later age can read higher than an earlier one (the intervals overlap). Read together, ${fmtInt(lk)} of ${fmtInt(ln)} pump.fun tokens launched ${late[0].days} to ${late[late.length - 1].days} days ago still trade: ${fmtPct((100 * lk) / ln)} (95% ${fmtPct(lci[0])}–${fmtPct(lci[1])}). The survival chart pools neighbouring ages that would rise, so its curve never goes up.</p>` : "";
  return `<h2>A month later</h2>
  <p class="small">To see further back than our own registry, Afterlaunch samples pump.fun launches straight from Solana: it finds the launch transactions on a given day and reads each token's market today. ${m ? `Of ${fmtInt(m.n)} tokens launched ${m.days} days ago, ${fmtPct(m.trading)} still trade.` : ""} Each row is a random sample of about ${fmtInt(Math.round(ch.reduce((a, c) => a + c.n, 0) / ch.length / 100) * 100)} launches, so a gap of a few tenths of a point between rows is a handful of tokens, not a trend. The sample covers pump.fun only: a pump.fun launch is the one transaction that touches its mint authority, so launches can be listed directly. On Meteora DBC and Raydium LaunchLab every trade touches the same program accounts as a launch, so finding a day's launches means reading every trade of that day to pick them out; for those launchpads the longer columns fill in from our own registry as it ages.</p>
  <div class="scroll"><table class="life"><thead><tr><th>Launched</th><th>Sampled</th><th>Still trading</th><th>Graduated</th><th class="hide-sm">Has market data</th></tr></thead><tbody>${rows}</tbody></table></div>
  ${pooledNote}
  ${src("Launches sampled from Solana mainnet")}`;
}

function survivors() {
  const s = survivorList();
  if (!s.length) return `<p class="empty">No token in our cohorts has reached three days with $10,000 of liquidity yet. The list fills in as the cohorts age.</p>`;
  return `<p class="small">Tokens from our tracked cohorts that still held at least $10,000 of liquidity at their last checkpoint (3 days or older).</p>
  <ul class="holdings">${s.slice(0, 12).map((t) => `<li><a href="#/token/${esc(t.token)}"><b>${esc(t.symbol || t.name || "Unnamed")}</b> ${esc(t.name && t.symbol !== t.name ? t.name : "")}</a><span class="st alive">${fmtUsd(t.reserve_usd)}</span>
    <span class="sub">${esc(lpById(t.dex)?.name || t.dex)}, launched ${fmtDate(t.created_at)}, alive at ${TLABEL[t.age_checked_h]}</span></li>`).join("")}</ul>${src("Liquidity at the last checkpoint")}`;
}

function renderLaunchpad(id) {
  const lp = lpById(id);
  if (!lp) { main.innerHTML = `<h1>Unknown launchpad</h1><p><a href="#/">See all launchpads</a></p>`; return; }
  const rows = lp.curve.map((c) => `<tr><td class="age">${TLABEL[c.t]}</td><td>${fmtInt(c.n)}</td><td>${fmtPct(c.trading)}</td><td>${fmtPct(c.liquid)}</td><td>${fmtPct(c.grad)}</td></tr>`).join("");
  const days = Object.entries(lp.launched_by_day).slice(-10);
  const max = Math.max(1, ...days.map((d) => d[1]));
  const daysHtml = days.map(([d, n]) => `<tr><td>${d}</td><td>${fmtInt(n)}</td><td style="text-align:left;width:50%"><span style="display:block;height:8px;border-radius:4px;background:${colorFor(lpColorIndex(id))};width:${(100 * n) / max}%"></span></td></tr>`).join("");
  const pr = lp.predictors || [];
  const prHtml = pr.length ? `<div class="scroll"><table class="life"><thead><tr><th>Traders in the first hours</th><th>Still trading at 1 day</th><th>at 3 days</th><th>at 7 days</th></tr></thead><tbody>
    ${pr.map((r) => `<tr><td>${esc(r.bucket)}</td>${["24", "72", "168"].map((k) => `<td>${r[k] ? fmtPct(r[k].trading) + `<span class="n">${fmtInt(r[k].n)} tokens</span>` : "–"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
    : `<p class="empty">Needs at least ${STATS.definitions.min_n} tokens per group. It fills in as cohorts age.</p>`;
  const p24 = point(lp, 24);
  main.innerHTML = `
  <p class="small" style="margin-top:20px"><a href="#/">All launchpads</a></p>
  <h1>${esc(lp.name)}</h1>
  <p class="lede">${fmtInt(lp.launched_24h)} tokens launched here in the last 24 hours. Half-life: <b>${fmtHalf(lp.half_life)}</b>.${p24 ? ` A day after launch, ${fmtPct(p24.trading)} were still trading.` : ""}</p>
  <div class="chart-wrap"><div id="chart"></div>${lp.curve.length >= 2 ? "" : `<p class="empty">Curve appears once two checkpoints have at least ${STATS.definitions.min_n} tokens.</p>`}${src(fmtInt(lp.tracked) + " tokens tracked")}</div>
  <h2>Life table</h2>
  <div class="scroll"><table class="life"><thead><tr><th>Age</th><th>Tokens observed</th><th>Still trading</th><th>$10k+ liquidity</th><th>Graduated</th></tr></thead><tbody>${rows || `<tr><td colspan="5">No checkpoint has enough tokens yet.</td></tr>`}</tbody></table></div>
  ${src("")}
  <h2>What goes with survival</h2>
  <p class="small">Tokens grouped by how many unique traders they had in their first hours, then followed.</p>
  ${prHtml}
  <h2>Launches per day</h2>
  <div class="scroll"><table class="life"><thead><tr><th>Day (UTC)</th><th>Tokens</th><th></th></tr></thead><tbody>${daysHtml}</tbody></table></div>
  <p class="small muted">The first and last days are partial: tracking started mid-day, and today is not over.</p>
  ${src("")}
  <div class="share"><button class="btn ghost" type="button" data-share="${esc(id)}">Share this curve</button><a class="btn ghost" href="/embed.html?lp=${encodeURIComponent(id)}" target="_blank" rel="noopener">Embed this chart</a></div>`;
  const sb = main.querySelector("[data-share]");
  sb?.addEventListener("click", () => shareLink(sb, location.origin + "/s/" + id, `How long ${lp.name} tokens last`));
  drawChart = lp.curve.length >= 2 ? () => curveChart([lp], "trading", { label: lp.name + " survival curve" }) : null;
  redraw();
}

// Native share sheet on phones, clipboard elsewhere; the link itself carries a preview card (/t/<mint>, /s/<launchpad>).
async function shareLink(btn, url, title) {
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) { await navigator.share({ title, url }); return; }
    await navigator.clipboard.writeText(url); btn.textContent = "Link copied";
  } catch (e) { if (e?.name !== "AbortError") btn.textContent = url; }
}

function findForm(kind, value = "") {
  const ph = kind === "token" ? "Token address, e.g. 9AGp…bonk" : "Wallet address";
  return `<form class="find" data-kind="${kind}" novalidate>
    <label class="sr" for="find-${kind}">${kind === "token" ? "Solana token address" : "Solana wallet address"}</label>
    <input id="find-${kind}" name="q" autocomplete="off" spellcheck="false" placeholder="${ph}" value="${esc(value)}" inputmode="text">
    <button class="btn" type="submit">${kind === "token" ? "Check token" : "Check wallet"}</button>
    ${kind === "wallet" ? `<button class="btn ghost" type="button" data-connect>Use my wallet</button>` : ""}
  </form><p class="err" data-err hidden></p>`;
}

function bindFind() {
  main.querySelectorAll("form.find").forEach((f) => {
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = f.q.value.trim();
      const err = f.nextElementSibling;
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)) { err.hidden = false; err.textContent = "Paste a Solana address: 32 to 44 letters and digits, no spaces."; return; }
      location.hash = (f.dataset.kind === "token" ? "#/token/" : "#/wallet/") + q;
    });
    const c = f.querySelector("[data-connect]");
    if (c) c.addEventListener("click", connectWallet);
  });
}

async function connectWallet() {
  const err = main.querySelector("[data-err]");
  const prov = window.phantom?.solana || window.solflare || window.backpack || window.solana;
  if (!prov?.connect) { err.hidden = false; err.textContent = "No Solana wallet found in this browser. Paste your wallet address instead."; return; }
  try {
    const r = await prov.connect();
    const pk = (r?.publicKey || prov.publicKey)?.toString();
    if (pk) location.hash = "#/wallet/" + pk;
  } catch (e) { err.hidden = false; err.textContent = "The wallet did not share its address. Paste it instead."; }
}

function renderCheck() {
  main.innerHTML = `<h1>Check a token</h1>
  <p class="lede">Before you buy a new token, see how tokens like it have fared. Paste its address.</p>
  ${findForm("token")}
  <p class="small">Read-only. Afterlaunch never asks you to connect or sign.</p>`;
  bindFind();
}

function baseRate(lpId, ageH) {
  const lp = lpById(lpId);
  if (!lp || !lp.curve.length) return null;
  // Our own checkpoints first; for pump.fun, ages past them come from the on-chain sample.
  const pts = [...lp.curve];
  if (lp.id === "pump-fun") (STATS.chain_pumpfun || []).forEach((c) => { if (!pts.some((k) => k.t === c.t)) pts.push({ t: c.t, n: c.n, trading: c.trading, grad: c.grad, chain: true }); });
  pts.sort((a, b) => a.t - b.t);
  const now = pts.filter((c) => c.t <= ageH).pop();
  const next = pts.find((c) => c.t > ageH && c.t >= 24) || pts.find((c) => c.t > ageH);
  // Conditional odds are only honest when every step from now to next was measured on the same tokens (pair_n).
  const steps = now && next ? pts.filter((c) => c.t > now.t && c.t <= next.t) : [];
  const paired = steps.length > 0 && steps.every((c) => c.pair_n);
  return { lp, now, next, paired };
}

async function renderToken(mint) {
  main.innerHTML = `<p class="loading">Reading ${esc(mint.slice(0, 6))}… from CoinGecko and Solana…</p>`;
  let t;
  try {
    const r = await fetch("/api/token/" + encodeURIComponent(mint));
    t = await r.json();
    if (!r.ok) throw new Error(t.error || "Lookup failed.");
  } catch (e) {
    main.innerHTML = `<h1>Check a token</h1><p class="err">${esc(e.message)}</p>${findForm("token", mint)}`; bindFind(); return;
  }
  const act = t.activity;
  const trading = act.vol_h24 >= STATS.definitions.vol_min_usd;
  const liquid = act.max_reserve_usd >= STATS.definitions.liq_min_usd;
  const br = t.launchpad ? baseRate(t.launchpad, t.age_h || 0) : null;
  const lpName = t.launchpad ? lpById(t.launchpad)?.name || t.launchpad : null;
  const risks = [];
  const chainMint = t.chain && !t.chain.error ? t.chain : null;
  const cgFlag = (v) => (v === "yes" ? true : v === "no" ? false : null);
  const mintAuth = chainMint ? chainMint.mint_authority : cgFlag(t.flags.mint_authority) ? "set" : null;
  const freezeAuth = chainMint ? chainMint.freeze_authority : cgFlag(t.flags.freeze_authority) ? "set" : null;
  const mintKnown = chainMint ? true : cgFlag(t.flags.mint_authority) !== null;
  const freezeKnown = chainMint ? true : cgFlag(t.flags.freeze_authority) !== null;
  const via = chainMint ? "" : " (CoinGecko API; Solana did not answer just now)";
  if (mintAuth) risks.push("mint");
  if (freezeAuth) risks.push("freeze");
  if (t.holders?.top10_pct > 50) risks.push("holders");
  if (t.flags.honeypot === "yes") risks.push("honeypot");
  let cls = trading ? (liquid ? "alive" : "") : "dead";
  if (risks.length) cls = "risk";
  let verdict = `${esc(t.symbol || t.name || "This token")} is ${fmtAge(t.age_h)} old`;
  verdict += lpName ? ` and launched on ${esc(lpName)}. ` : ". ";
  verdict += trading ? `It is still trading: ${fmtUsd(act.vol_h24)} of volume in the last 24 hours` : `It has stopped trading: ${fmtUsd(act.vol_h24)} of volume in the last 24 hours`;
  verdict += `, and its deepest pool holds ${fmtUsd(act.max_reserve_usd)}.`;
  let odds = "";
  if (t.launchpad && t.age_h != null && t.age_h <= 2 && lpById(t.launchpad)?.early_signals && t.first_hour_traders != null) {
    const es = lpById(t.launchpad).early_signals, n = t.first_hour_traders;
    const b = es[n < 10 ? 0 : n < 50 ? 1 : 2];
    odds = `It had ${fmtInt(n)} ${n === 1 ? "trader" : "traders"} in the last hour. Of ${esc(lpName)} tokens with ${b.bucket} traders in their first hour, ${fmtPct(b.trading_1d)} were still trading a day later (${b.ci ? `95% interval ${fmtPct(b.ci[0])}–${fmtPct(b.ci[1])}, ` : ""}${fmtInt(b.n)} tokens).`;
  } else if (br?.next && br.paired && trading && br.now.trading > 0) {
    // Conditional odds: of tokens still trading at this age, how many were still trading at the next checkpoint.
    const cond = Math.min(100, (100 * br.next.trading) / br.now.trading);
    odds = `Of ${esc(lpName)} tokens still trading at ${TWORD[br.now.t]}, about ${fmtPct(cond)} were still trading at ${TWORD[br.next.t]}. Counted from launch, only ${fmtPct(br.next.trading)} of all ${esc(lpName)} tokens get that far.`;
    if (t.graduated) odds += ` This one has already graduated to ${esc([...new Set(t.graduated_to)].join(", "))}, which only ${fmtPct([...br.lp.curve].reverse().find((c) => c.grad != null)?.grad)} of its peers did.`;
  } else if (br?.next) {
    odds = `Of the ${esc(lpName)} tokens we followed, ${fmtPct(br.next.trading)} were still trading at ${TWORD[br.next.t]} (${fmtInt(br.next.n)} tokens${br.next.chain ? ", sampled from Solana" : ""}).`;
    if (br.now && br.now.t !== br.next.t) odds += ` At ${TWORD[br.now.t]} the share was ${fmtPct(br.now.trading)}.`;
    if (t.graduated) odds += ` This one has already graduated to ${esc([...new Set(t.graduated_to)].join(", "))}, which only ${fmtPct([...br.lp.curve].reverse().find((c) => c.grad != null)?.grad)} of its peers did.`;
  } else if (t.launchpad) {
    odds = "Survival odds for this launchpad appear once enough of its tokens have been followed.";
  } else {
    odds = "This token did not start on a launchpad we track, so there is no base rate for it.";
  }
  const li = (ok, text) => `<li class="${ok === null ? "na" : ok ? "" : "bad"}">${text}</li>`;
  const checks = [
    li(mintKnown ? !mintAuth : null, mintKnown ? (mintAuth ? `Mint authority is still set${chainMint ? ` (<span class="mono">${esc(mintAuth)}</span>)` : ""}. More tokens can be created at any time.${via}` : `Mint authority is revoked. No more tokens can be created.${via}`) : "Mint authority could not be read just now."),
    li(freezeKnown ? !freezeAuth : null, freezeKnown ? (freezeAuth ? `Freeze authority is set${chainMint ? ` (<span class="mono">${esc(freezeAuth)}</span>)` : ""}. Holders' accounts can be frozen.${via}` : `Freeze authority is revoked. Your tokens cannot be frozen.${via}`) : "Freeze authority could not be read just now."),
    li(t.holders?.count && t.holders.top10_pct != null ? t.holders.top10_pct <= 50 : null, t.holders?.count && t.holders.top10_pct != null ? `The top 10 holders own ${fmtPct(t.holders.top10_pct)} of the supply across ${fmtInt(t.holders.count)} holders.` : "Holder data is not available yet. CoinGecko adds it a little after launch."),
    li(t.flags.socials ? true : null, t.flags.socials ? "Lists a website or social account." : "Lists no website or social account."),
    li(t.flags.honeypot === "yes" ? false : t.flags.honeypot === "no" ? true : null, t.flags.honeypot === "yes" ? "Flagged as a possible honeypot: you may not be able to sell." : t.flags.honeypot === "no" ? "Not flagged as a honeypot." : "Honeypot status unknown."),
  ].join("");
  const pools = t.pools.map((p) => `<tr><td>${esc(lpById(p.dex)?.name || p.dex)}</td><td>${fmtDate(p.created_at)}</td><td>${fmtUsd(p.reserve_usd)}</td><td>${fmtUsd(p.vol_h24)}</td></tr>`).join("");
  main.innerHTML = `
  <div class="tokhead">${t.image ? `<img src="${esc(t.image)}" alt="" loading="lazy">` : ""}<div><h1>${esc(t.symbol || t.name || "Unnamed token")}</h1><div class="mono">${esc(t.mint)}</div></div></div>
  ${t.demo ? `<p class="small demo-note">Demo mode: no CoinGecko API key is set, so this is a saved reading of ${esc(t.symbol || "one token")} from ${fmtWhen(t.demo.saved_at)}, whatever address you paste. Put COINGECKO_API_KEY in .dev.vars for live checks.</p>` : ""}
  <div class="verdict ${cls}"><p class="big">${verdict}</p><p>${odds}</p><p class="small muted br-note">${br || t.launchpad ? "A base rate for tokens like this one, counted over thousands of launches. It is not a forecast for this token and not a trading signal." : ""}</p></div>
  <dl class="facts">
    <div><dt>Age</dt><dd>${fmtAge(t.age_h)}</dd></div>
    <div><dt>Volume, 24h</dt><dd>${fmtUsd(act.vol_h24)}</dd></div>
    <div><dt>Deepest pool</dt><dd>${fmtUsd(act.max_reserve_usd)}</dd></div>
    <div><dt>Holders</dt><dd>${t.holders?.count ? fmtInt(t.holders.count) : "–"}</dd></div>
  </dl>
  ${src("Live, " + fmtWhen(t.fetched_at))}
  <h2>On-chain checks</h2>
  <ul class="checks">${checks}</ul>
  <p class="small muted">Mint and freeze authority are read directly from the token's mint account on Solana mainnet. Holder and honeypot data: CoinGecko API.</p>
  <h2>Pools</h2>
  <div class="scroll"><table class="life"><thead><tr><th>Venue</th><th>Opened</th><th>Liquidity</th><th>Volume, 24h</th></tr></thead><tbody>${pools}</tbody></table></div>
  ${src("")}
  <div class="share"><button class="btn" type="button" data-copy>Share this check</button><a class="btn ghost" href="#/check">Check another token</a></div>
  <p class="small muted">The shared link opens with a preview card: this token's status and the base rate for its launchpad.</p>`;
  const c = main.querySelector("[data-copy]");
  const link = location.origin + "/t/" + t.mint;
  c?.addEventListener("click", () => shareLink(c, link, `${t.symbol || t.name || "This token"}: ${trading ? "still trading" : "stopped trading"}, ${fmtAge(t.age_h)} old`));
}

function renderWallet() {
  main.innerHTML = `<h1>Your wallet's graveyard</h1>
  <p class="lede">See which of the tokens in a Solana wallet are still alive, which are thin, and which are dead.</p>
  ${findForm("wallet")}
  <p class="small">"Use my wallet" only asks your wallet app for its public address. Nothing is signed and nothing leaves your wallet.</p>`;
  bindFind();
}

async function renderWalletReport(addr) {
  main.innerHTML = `<p class="loading">Reading the wallet's token accounts from Solana…</p>`;
  let w;
  try {
    const r = await fetch("/api/wallet/" + encodeURIComponent(addr));
    w = await r.json();
    if (!r.ok) throw new Error(w.error || "Lookup failed.");
  } catch (e) {
    main.innerHTML = `<h1>Your wallet's graveyard</h1><p class="err">${esc(e.message)}</p>${findForm("wallet", addr)}`; bindFind(); return;
  }
  const n = { alive: 0, thin: 0, dead: 0 };
  w.tokens.forEach((t) => n[t.status]++);
  const tot = w.tokens.length;
  const fromPads = w.tokens.filter((t) => t.launchpad).length;
  const deadPads = w.tokens.filter((t) => t.launchpad && t.status === "dead").length;
  const list = w.tokens.map((t) => `<li><a href="#/token/${esc(t.mint)}"><b>${esc(t.symbol || "?")}</b> ${esc(t.name || "")}</a><span class="st ${t.status}">${t.status === "alive" ? "Alive" : t.status === "thin" ? "Thin" : "Dead"}</span>
    <span class="sub">Worth ${fmtUsd(t.value_usd)}; ${fmtUsd(t.vol_h24)} traded in 24h; liquidity ${fmtUsd(t.reserve_usd)}${t.launchpad ? "; launched on " + esc(lpById(t.launchpad)?.name || t.launchpad) : ""}</span></li>`).join("");
  main.innerHTML = `
  <h1>${tot ? `${n.dead} of ${tot} tokens in this wallet are dead` : "No priced tokens in this wallet"}</h1>
  <div class="mono">${esc(addr)}</div>
  ${tot ? `<div class="bar" role="img" aria-label="${n.alive} alive, ${n.thin} thin, ${n.dead} dead"><span style="width:${(100 * n.alive) / tot}%;background:var(--liquid)"></span><span style="width:${(100 * n.thin) / tot}%;background:var(--grad)"></span><span style="width:${(100 * n.dead) / tot}%;background:var(--dead)"></span></div>
  <p class="small">${n.alive} alive (trading, $10k+ liquidity), ${n.thin} thin (trading, little liquidity), ${n.dead} dead (under $50 traded in 24 hours).${fromPads ? ` ${fromPads} came from launchpads; ${deadPads} of those are dead.` : ""}${w.unlisted ? ` ${w.unlisted} more token accounts have no market data at all.` : ""}</p>` : ""}
  <ul class="holdings">${list}</ul>
  ${src("Token accounts read from Solana mainnet")}
  <div class="share"><a class="btn ghost" href="#/wallet">Check another wallet</a></div>`;
}

function coverageNote() {
  const c = STATS.registry_coverage;
  if (!c) return "";
  const missed = c.n - c.in_registry, missedTrading = c.trading - c.trading_in_registry;
  return `<p><b>How many launches the registry misses.</b> We checked the registry against the chain itself. Of ${fmtInt(c.n)} pump.fun launches sampled on-chain from the hours we track, ${fmtInt(c.in_registry)} (${c.share}%) reached our registry. The ${fmtInt(missed)} it missed were almost all dead on arrival: ${missedTrading === 0 ? "none of them" : `only ${fmtInt(missedTrading)} of them`} traded $${fmtInt(STATS.definitions.vol_min_usd)} in a day. So the pump.fun rates on this site, if anything, read slightly high: the true share still trading is about ${c.share}% of the share shown.</p>`;
}
const PREREG = { commit: "https://github.com/swiftbotlabs/afterlaunch/commit/cc8181ac52bc5e8835e0534f77b0e3319ee4d15d",
  file: "https://github.com/swiftbotlabs/afterlaunch/blob/cc8181ac52bc5e8835e0534f77b0e3319ee4d15d/analysis/PREREG_forward2.md",
  activity: "https://github.com/swiftbotlabs/afterlaunch/activity", when: "11 Dec 2026, 06:48 UTC" };
const TOKENS_CSV = "/data/dl/afterlaunch-tokens-2026-12-10-to-13.csv.gz";

function renderData() {
  const S = STATS, day = (S.generated_at || "").slice(0, 10);
  const rows = [
    ["/api/curves.csv", "Survival curves", `Every launchpad and checkpoint: tokens observed, share still trading with its 95% interval, censored tokens, liquidity and graduation (${fmtInt(S.launchpads.reduce((a, l) => a + l.curve.length, 0))} rows).`],
    ["/api/launchpads.csv", "Launchpads", `Launches in the last 24 hours, tokens tracked and half-life for each of ${S.launchpads.length} launchpads.`],
    ["/api/chain.csv", "On-chain sample", "pump.fun launches sampled straight from Solana at ages 1 to 60 days, read today: launches sampled, share still trading with its interval."],
    ["/api/listing.csv", "Listing readings", `Every 6-hourly reading of month-old pump.fun pools a market listing still shows (${fmtInt(S.listing_gap?.n_readings)} so far), against the pooled on-chain share.`],
    ["/api/matched.csv", "Same-day matched gap", `For each band of launch days, the on-chain sample and the listing read within minutes of each other on the same $50 line (${fmtInt((S.matched || []).length)} bands).`],
    ["/api/cohort.csv", "One hour of launches", "Every token from the cohort hour on the home page, with trading at each checkpoint and graduation."],
    [TOKENS_CSV, "Tokens behind forward test 2", "146,494 tokens launched on every tracked launchpad from 10 Dec 06:06 to 13 Dec 12:00 UTC, one row each: first-hour traders, trading, $10k liquidity and graduation at 1 hour to 3 days. Frozen on 14 Dec; 10.7 MB gzipped."],
  ];
  main.innerHTML = `
  <h1>Data</h1>
  <p class="lede">Every number on Afterlaunch can be downloaded. The CSVs are built from the same hourly snapshot as the site (this one: ${fmtWhen(S.generated_at)}), and every row carries its own counts, so a share can be checked against its denominator.</p>
  <div class="scroll"><table class="life dl"><thead><tr><th>Download</th><th style="text-align:left">What is in it</th></tr></thead><tbody>
  ${rows.map(([href, t, d]) => `<tr><td><a href="${href}" download>${esc(t)}</a><span class="n mono">${esc(href.replace("/data/dl/", ""))}</span></td><td style="text-align:left;white-space:normal">${esc(d)}</td></tr>`).join("")}
  </tbody></table></div>
  <h2>Check the pre-registered test yourself</h2>
  <p>The second forward test was written down before its data existed: <a href="${PREREG.file}" target="_blank" rel="noopener">analysis/PREREG_forward2.md</a>, in <a href="${PREREG.commit}" target="_blank" rel="noopener">commit cc8181a</a> (${PREREG.when}), pushed the same day (<a href="${PREREG.activity}" target="_blank" rel="noopener">repository activity log</a>, recorded by GitHub on push). It ran on 14 Dec and passed. With the token file above:</p>
  <pre class="mono code">git clone https://github.com/swiftbotlabs/afterlaunch && cd afterlaunch
curl -O ${location.origin}${TOKENS_CSV}
python3 analysis/forward_test.py afterlaunch-tokens-2026-12-10-to-13.csv.gz 2026-12-10T06:06:00Z 2026-12-13T12:00:00Z</pre>
  <p class="small">It prints 0.31%, 2.21% and 11.27% still trading a day later for under 10, 10-49 and 50+ first-hour traders, on 95,069, 34,304 and 8,220 pump.fun tokens.</p>
  <h2>JSON API</h2>
  <p class="small">Read-only, no key, CORS open for the CSVs. Please keep it to a few calls a minute.</p>
  <div class="scroll"><table class="life dl"><tbody>
  <tr><td class="mono">GET /api/stats</td><td style="text-align:left;white-space:normal">Everything on the home, Report and Method pages, regenerated hourly.</td></tr>
  <tr><td class="mono">GET /api/cohort</td><td style="text-align:left;white-space:normal">The cohort hour of the home page, token by token.</td></tr>
  <tr><td class="mono">GET /api/token/&lt;mint&gt;</td><td style="text-align:left;white-space:normal">The token check: launchpad, age, still trading, mint and freeze authority, base rate for tokens like it.</td></tr>
  <tr><td class="mono">GET /api/wallet/&lt;address&gt;</td><td style="text-align:left;white-space:normal">A wallet's tokens, each alive, thin or dead.</td></tr>
  </tbody></table></div>
  <h2>Citing</h2>
  <p class="pin">Afterlaunch (Swift Bot Labs, 2026). How long new Solana tokens survive: launch registry, survival curves and on-chain samples, snapshot of ${esc(day)}. https://halflife.swiftbotlab.workers.dev/#/data. Market data by CoinGecko API.</p>
  ${src("Definitions: see Method")}`;
}

function renderMethod() {
  const d = STATS.definitions;
  const pfm = lpById("pump-fun"), sv = (k, t) => (k === "50" ? point(pfm, t)?.trading : pfm?.sensitivity?.[k]?.find((p) => p.t === t)?.trading);
  main.innerHTML = `<h1>How Afterlaunch measures survival</h1>
  <p class="pin"><b>"Still trades", in one line:</b> a token still trades at an age if it did at least $${d.vol_min_usd} of volume, summed over all of its pools (token level, every venue including the graduation pool), in the window just before that age: 1 hour (1h and 6h checks), 6 hours (12h and 1 day) or 24 hours (3 days and later). A token that trades at a later check counts as alive at the earlier ones. The on-chain sample uses the same $${d.vol_min_usd} over the last 24 hours, read today.</p>
  <div class="note">
  <p>Every hour, Afterlaunch asks the CoinGecko API's on-chain megafilter for every pool opened on each Solana launchpad in the hour before: pump.fun, LetsBonk, Raydium LaunchLab, Meteora DBC, Bags, Moonshot and the rest. Each pool's base token joins our registry with its launch time and its first-hour numbers. It also records new pools on the venues tokens graduate to (PumpSwap, Raydium, Meteora DAMM v2, Orca), so a token that leaves its bonding curve is still followed.</p>
  <p>At ${d.checkpoints_h.slice(1).map((t) => TLABEL[t]).join(", ")} after launch, Afterlaunch re-reads every pool of every token, 50 pools per call, through the multi-pool endpoint. Dead pools stay in that endpoint, so the dead are counted too.</p>
  <h3>Definitions</h3>
  <p><b>Still trading</b>: at least $${d.vol_min_usd} of volume across all of the token's pools in the hour before the checkpoint (1 hour and 6 hours), the 6 hours before it (12 hours and 1 day) or the 24 hours before it (3 days and later), so no window ever reaches back to the launch hour. A reading taken well after its checkpoint is not used.</p>
  <p><b>Real liquidity</b>: at least $${fmtInt(d.liq_min_usd)} in one pool.</p>
  <p><b>Graduated</b>: the token has a pool on its launchpad's migration venue (PumpSwap for pump.fun, Raydium for LetsBonk and LaunchLab, Meteora DAMM v2 for Meteora DBC and Bags), opened at least a minute after launch and holding at least $1,000 when first seen. A pool opened in the same minute as the launch is a multi-venue launch, not a graduation, and bots open pools holding a few dollars for almost every new token, so those do not count either.</p>
  <p><b>Copy</b>: a launch whose name, ignoring case and spacing, was used by another launch in the 24 hours before it.</p>
  <p><b>Half-life</b>: the age at which the still-trading share crosses 50%, interpolated on a log time scale between checkpoints.</p>
  <p><b>Survival curve and its uncertainty</b>: the still-trading curve is a Kaplan-Meier product. From one checkpoint to the next it multiplies by the share of tokens that were trading at the first checkpoint and are still trading at the second, counting only tokens read at both. Tokens too young for the next checkpoint are right-censored: they leave the risk set at their last reading and are never counted as dead (the ticks on the chart). The shaded band is a 95% confidence interval from Greenwood's variance on a log-log scale, so it stays inside 0 to 100%. On-chain sample points and the first-hour groups use 95% Wilson intervals.</p>
  <p><b>Checking the numbers</b>: the first-hour finding was published on 9 Dec 18:50 UTC (0.18%, 2.4% and 14.4% still trading a day later for under 10, 10-49 and 50+ first-hour traders). On the 20,555 pump.fun tokens launched after that, to 10 Dec 06:05 UTC, the order held and the gap stayed above ten times: 0.52%, 2.38% and 11.44% (read 11 Dec). At 3 days, the registry's curve and a separate on-chain sample agree within their intervals. An automated test runs the whole pipeline on a synthetic registry whose answers are worked out by hand.</p>
  <p><b>Second forward test, 14 Dec: passed.</b> It was pre-registered on 11 Dec in the repository (analysis/PREREG_forward2.md), on pump.fun launches from 10 Dec 06:06 to 13 Dec 12:00 UTC, with three pass or fail predictions written before the data existed. Run on 14 Dec at 12:31 UTC on 137,593 tokens, all three passed: the order held (0.31%, 2.21% and 11.27% still trading a day later for under 10, 10-49 and 50+ first-hour traders), the 50+ share was 36 times the under-10 share, and their 95% intervals (10.60-11.97% and 0.28-0.35%) do not overlap. The full output is in analysis/forward2_result.json. Shares at a day rise a little as tokens age, because a token that trades at a later checkpoint counts as alive at a day: re-read on 14 Dec, the first test's tokens give 0.71%, 3.03% and 14.04%, with the order and the gap intact.</p>
  <div class="scroll"><table class="life"><thead><tr><th>First-hour traders</th><th>Still trading a day later</th><th>Share</th><th>95% interval (Wilson)</th></tr></thead><tbody><tr><td>under 10</td><td>298 of 95,069</td><td>0.31%</td><td>0.28–0.35%</td></tr><tr><td>10-49</td><td>758 of 34,304</td><td>2.21%</td><td>2.06–2.37%</td></tr><tr><td>50+</td><td>926 of 8,220</td><td>11.27%</td><td>10.60–11.97%</td></tr></tbody></table></div>
  <div class="scroll"><table class="life"><thead><tr><th>Prediction, written 11 Dec</th><th>Result, 14 Dec</th></tr></thead><tbody><tr><td>1. The order holds: under 10 &lt; 10-49 &lt; 50+</td><td>PASS</td></tr><tr><td>2. The 50+ share is more than 10 times the under-10 share</td><td>PASS (36 times)</td></tr><tr><td>3. The 95% intervals of 50+ and under 10 do not overlap</td><td>PASS</td></tr></tbody></table></div>
  <p><b>How sensitive is "dead"?</b> A token counts as trading when it did at least $50 of volume in the window. The toggle above the chart redraws every curve at $10, $250 and $1,000. On pump.fun the share still trading after an hour moves from 18.8% at $10 to 4.1% at $1,000, and after 3 days from 0.83% to 0.16%: the level moves, the steep early fall does not. At every line, fewer than 1 in 50 pump.fun tokens still trades after a day. Launchpads in the middle of the table swap places at the stricter lines, so compare them at the line you care about.</p>
  <h3>What keeps the numbers honest</h3>
  <p>The megafilter stops listing inactive pools after about four days. A study built on it alone would see only survivors. Afterlaunch counts a token only if it entered the registry before it was ${d.max_first_age_h} hours old, so the dead stay in the denominator.</p>
  <p id="matched"><b>Same day, same line</b>: the headline gap compares like with like. For each of ${MATCH.bands} bands of launch days, read on ${MATCH.sittings} days (pump.fun launches ${MATCH.ages} old on ${MATCH.day}), Afterlaunch samples the launches from Solana and reads each token through the CoinGecko API, then, minutes later, reads every pool the megafilter still lists for the same 24 hours of launch times and reads those pools' tokens through the same call. Both sides count a token as trading if it did $50 or more of volume in the last 24 hours across all of its pools. Listed: ${MATCH.lk} of ${MATCH.ln} tokens (${MATCH.listed}); every launch: ${MATCH.k} of ${MATCH.n} (${MATCH.onchain}, 95% ${MATCH.ci}); ${MATCH.times} (95% interval of the ratio ${MATCH.rrci}, Katz log method), ${MATCH.perDay}; ${MATCH.range} band by band. Code: collector/matched.py.</p>
  <p id="listing-gap"><b>The listing gap, measured</b>: to show how far a listings-only study is off, Afterlaunch reads what one would see. Every 6 hours it asks the megafilter for every pump.fun pool still listed among launches from 30 days earlier (a 24-hour band of launch times) and counts the share that traded $50 or more in the last 24 hours. Against it stands one pooled on-chain sample: ${ENTRY.n} pump.fun launches aged ${ENTRY.ages}, found from their launch transactions at random moments spread evenly across those days and read through the CoinGecko API on ${ENTRY.day}, with the same $50 line. ${ENTRY.k} of them still trade: ${ENTRY.onchain} (95% interval ${ENTRY.ci}). Each listing reading is divided by that share, so the gap is quoted as a median and a range (${ENTRY.times}, ${ENTRY.timesRange} across ${ENTRY.readings} readings, ${ENTRY.span}), never as one lucky reading. The listed share moves between readings because the day of launches being read slides forward and a few hundred listed pools heat up or cool down; every listing reading, even the lowest, sits above the top of the on-chain interval.</p>
  ${coverageNote()}
  <p>No rate is shown for fewer than ${d.min_n} tokens. Every table lists how many tokens it is built on.</p>
  <p>Tracking started on ${fmtWhen(STATS.tracking_since)}, with a backfill of the pools still listed at that time. The 14-day and 30-day checkpoints fill in as the cohorts age.</p>
  <h3 id="coingecko-study">Why CoinGecko's pump.fun study finds more survivors</h3>
  <p>CoinGecko's research of June 2026 (18.67 million pump.fun tokens launched 14 Jan 2024 to 18 Jun 2026) found that 68.67% made their last bonding-curve trade on launch day, so about 31% traded at least once after it, and 4.55% were still traded after 90 days. Afterlaunch shows ${fmtPct(sv("50", 24))} still trading at one day. Both can be right, because they measure different things:</p>
  <ul>
  <li><b>Any trade against real trading.</b> In the study a single trade of any size, at any time after an age, makes a token a survivor at that age. Afterlaunch asks for at least $${d.vol_min_usd} of volume in the window before each check.</li>
  <li><b>Tokens that never trade.</b> The study leaves out tokens that never traded. Afterlaunch counts every launch it finds, so every share is taken over a larger base.</li>
  <li><b>Bonding curve only.</b> The study reads bonding-curve trades and notes it can miss tokens that moved to PumpSwap, Raydium or Meteora. Afterlaunch reads every pool, graduation pools included.</li>
  <li><b>Period.</b> The study spans two and a half years of launches; Afterlaunch measures launches since 8 Dec 2026 (registry) and the last 60 days (on-chain sample).</li>
  </ul>
  <p>Loosening the threshold moves Afterlaunch toward the study but not near it: at one day, ${fmtPct(sv("10", 24))} of pump.fun tokens did $10 or more, ${fmtPct(sv("50", 24))} did $50 or more and ${fmtPct(sv("1000", 24))} did $1,000 or more. We have not rebuilt the study's "any trade, ever after" rule on our registry, so we do not split the remaining gap between these causes. The point for a trader is the same in both: a token alive at launch is very unlikely to be trading in earnest a day later.</p>
  <h3>A month back, straight from Solana</h3>
  <p>Our registry only reaches back to the day tracking started. For older pump.fun cohorts, Afterlaunch samples launches on-chain: every pump.fun launch is a Create transaction that involves the pump.fun mint authority account. For each target age it picks random moments in that day, lists the launch transactions just before each moment (<span class="mono">getSignaturesForAddress</span>), reads each one (<span class="mono">getTransaction</span>) to get the new mint, then asks the CoinGecko API what that token is doing today. Launches with no market data count as not trading.</p>
  <h3>Where each number comes from</h3>
  <p>Registry and checkpoints: CoinGecko API <span class="mono">/onchain/pools/megafilter</span> and <span class="mono">/onchain/networks/solana/pools/multi</span>. Token check: <span class="mono">/onchain/networks/solana/tokens/{address}/info</span> and <span class="mono">/pools</span>, plus <span class="mono">getAccountInfo</span> on the mint from Solana mainnet. Wallet: <span class="mono">getTokenAccountsByOwner</span> on Solana mainnet, then <span class="mono">/onchain/networks/solana/tokens/multi</span>.</p>
  <p>${fmtInt(STATS.tokens_tracked)} tokens tracked so far.</p>
  </div>${src("")}`;
}

/* ---------- the report: dated findings, every number live from stats.json ---------- */
function hbars(rows, opts = {}) {
  const max = opts.max ?? Math.max(...rows.map((r) => r.v ?? 0), 0.0001);
  return `<div class="hbars">${rows.map((r) => `<div class="hb-row"><span class="hb-l">${esc(r.label)}</span>
    <span class="hb-track"><span class="hb-fill" style="width:${Math.max(0.6, (100 * (r.v ?? 0)) / max)}%;background:${r.col || "var(--line)"}"></span></span>
    <span class="hb-v">${fmtPct(r.v)}${r.note ? `<span class="n">${esc(r.note)}</span>` : ""}</span></div>`).join("")}</div>`;
}
function dotRow(n, k, col) {
  // one dot per launch; the k survivors are spread through the row so they read as rare, not as a block
  const pos = new Set(Array.from({ length: k }, (_, i) => Math.floor(((i + 0.5) * n) / Math.max(1, k))));
  let s = "";
  for (let i = 0; i < n; i++) s += `<i${pos.has(i) ? ` style="background:${col}"` : ""}></i>`;
  return `<div class="dotrow" role="img" aria-label="${k} of ${n} launches still trading">${s}</div>`;
}
function reportFindings() {
  const F = [];
  const lps = withCurve();
  const pf = lpById("pump-fun");
  const at = (lp, t, k = "trading") => point(lp, t)?.[k];
  const big = lps.filter((l) => at(l, 1) != null && point(l, 1).n >= 100);
  if (pf && at(pf, 1) != null) {
    F.push({ id: "hour-one", title: `An hour after launch, ${fmtPct(100 - at(pf, 1))} of pump.fun tokens have already stopped trading.`,
      body: `We count a token as trading when it does at least $${fmtInt(STATS.definitions.vol_min_usd)} of volume in the hour before a checkpoint. By the first checkpoint, most launches have already gone quiet, and the other launchpads are no gentler.`,
      viz: hbars(big.map((l) => ({ label: l.name, v: at(l, 1), note: `${fmtInt(point(l, 1).n)} tokens`, col: colorFor(lpColorIndex(l.id)) })), { max: 100 }),
      src: "Still trading one hour after launch" });
  }
  const six = lps.filter((l) => at(l, 6) != null && point(l, 6).n >= 100);
  if (pf && at(pf, 6)) {
    const n = Math.round(100 / at(pf, 6));
    F.push({ id: "six-hours", title: `Six hours in, about 1 pump.fun token in ${fmtInt(n)} is still trading.`,
      body: `Between the first hour and the sixth, the curve falls off a cliff. What is left after six hours is close to what is left after a day.`,
      viz: hbars(six.map((l) => ({ label: l.name, v: at(l, 6), note: `${fmtInt(point(l, 6).n)} tokens`, col: colorFor(lpColorIndex(l.id)) }))),
      src: "Still trading six hours after launch" });
  }
  const es = pf?.early_signals;
  if (es && es[0].trading_1d != null && es[2].trading_1d) {
    const lo = es[0], hi = es[2], ratio = lo.trading_1d > 0 ? hi.trading_1d / lo.trading_1d : null;
    F.push({ id: "first-hour", title: `Tokens with 50 or more traders in their first hour were ${ratio ? timesWord(ratio) : "far more"} as likely to still trade a day later.`,
      body: `Of pump.fun tokens with fewer than 10 traders in their first hour, ${fmtPct(lo.trading_1d)} were still trading a day after launch. With 50 or more, ${fmtPct(hi.trading_1d)} were.${lo.ci && hi.ci ? ` The 95% intervals (${fmtPct(lo.ci[0])} to ${fmtPct(lo.ci[1])}, and ${fmtPct(hi.ci[0])} to ${fmtPct(hi.ci[1])}) are far apart.` : ""} It is a base rate, not a trading signal: ${fmtPct(100 - hi.trading_1d, 0)} of the busy tokens still stopped trading within a day.`,
      viz: hbars(es.map((x) => ({ label: `${x.bucket} traders`, v: x.trading_1d, note: `${fmtInt(x.n)} tokens`, col: "var(--line)" }))),
      src: "Unique traders in the first hour; still trading a day after launch" });
  }
  const lv = (STATS.listing_view || []).find((x) => x.t === 720 && x.true_trading != null && !x.capped && x.listed >= 30);
  if (lv && lv.true_trading > 0) {
    const r = lv.listed_trading / lv.true_trading;
    const lvci = (STATS.chain_pumpfun || []).find((c) => c.t === lv.t)?.ci;
    F.push({ id: "listings", title: `Market listings make month-old tokens look ${MATCH.times} healthier than they are.`,
      body: `Listings stop showing a pool a few days after it goes quiet. Read the same day with the same $50 line (${MATCH.day}, launches ${MATCH.ages} old), listed tokens: ${MATCH.listed}; every launch found on Solana: ${MATCH.onchain} of ${MATCH.n} (95% ${MATCH.ci}): ${MATCH.times} (95% interval ${MATCH.rrci}), ${MATCH.perDay}. Across ${ENTRY.readings} readings (${ENTRY.span}), a median ${ENTRY.listed} of listed month-old pump.fun pools still traded; of ${ENTRY.n} launches found on Solana, aged ${ENTRY.ages}, ${ENTRY.onchain} do (95% ${ENTRY.ci}): ${ENTRY.timesRange} depending on the reading. In the latest reading, count only what a listing still shows and ${fmtPct(lv.listed_trading)} of month-old pump.fun tokens seem to trade. Count every launch, found from the launch transactions on Solana, and it is ${fmtPct(lv.true_trading)}${lvci ? `; even the top of its 95% interval is ${fmtPct(lvci[1])}` : ""}. Reading of ${fmtWhen(lv.taken_at)}.${churn(lv).replace(/ The on-chain share is measured.*$/, "")}`,
      viz: hbars([{ label: "Counting listed pools", v: lv.listed_trading, note: `of ${fmtInt(lv.listed)} pools`, col: "var(--dead)" },
        { label: "Counting every launch", v: lv.true_trading, note: `of ${fmtInt(lv.true_n)} launches`, col: "var(--line)" }]),
      src: "Listed pools: CoinGecko API megafilter. Launches: Solana mainnet" });
  }
  const m = (STATS.chain_pumpfun || []).find((c) => c.days === 30);
  if (m) {
    const k = Math.round((m.trading * m.n) / 100);
    F.push({ id: "a-month", title: `Of ${fmtInt(m.n)} pump.fun tokens launched a month ago, ${fmtInt(k)} still trade.`,
      body: `A random sample of launches from 30 days ago, read straight from Solana, then checked against today's market. Each dot below is one launch.`,
      viz: dotRow(m.n, k, "var(--line)"), src: "Launches sampled from Solana mainnet" });
  }
  const cc = pf?.copycats;
  if (cc && cc.share != null) {
    const o = cc.curves.original.find((x) => x.t === 24), c = cc.curves.clone.find((x) => x.t === 24);
    F.push({ id: "copies", title: `${fmtPct(cc.share)} of pump.fun launches reuse a name from the day before.`,
      body: o && c ? `Copies do slightly worse: a day after launch, ${fmtPct(c.trading)} of copies were still trading against ${fmtPct(o.trading)} of tokens that were first with their name.` : `A copy is a launch whose name, ignoring case and spacing, was used by another launch in the previous 24 hours.`,
      viz: o && c ? hbars([{ label: "First of its name", v: o.trading, note: `${fmtInt(o.n)} tokens`, col: "var(--liquid)" }, { label: "A copy", v: c.trading, note: `${fmtInt(c.n)} tokens`, col: "var(--dead)" }]) : "",
      src: "Still trading a day after launch. Names compared without case or spacing" });
  }
  const g = lps.map((l) => ({ l, p: [...l.curve].reverse().find((c) => c.grad != null && c.n >= 100) })).filter((x) => x.p);
  if (g.length >= 2) {
    F.push({ id: "graduation", title: `Graduating is rare everywhere, but how rare depends on the launchpad.`,
      body: `Graduation means the token left its bonding curve for a pool with real liquidity on the launchpad's migration venue. Bots open near-empty pools for almost every new token; those are not counted.`,
      viz: hbars(g.map(({ l, p }) => ({ label: l.name, v: p.grad, note: `by ${TLABEL[p.t]}, ${fmtInt(p.n)} tokens`, col: colorFor(lpColorIndex(l.id)) }))),
      src: "Pools on each launchpad's migration venue" });
  }
  return F;
}
function renderReport(focus) {
  const F = reportFindings();
  const tot24 = STATS.launchpads.reduce((s, l) => s + l.launched_24h, 0);
  main.innerHTML = `<article class="report">
  <p class="kicker">The Afterlaunch Report, ${fmtDate(STATS.generated_at)}</p>
  <h1>How long new Solana tokens last</h1>
  <p class="lede">${fmtInt(tot24)} tokens launched on the Solana launchpads we track in the last 24 hours. We follow every one from launch, the dead included. These are today's findings. Every number on this page updates with the data.</p>
  <ol class="findings">${F.map((f) => `<li id="f-${f.id}" class="finding">
    <h2>${f.title}</h2><p>${f.body}</p>${f.viz}
    <div class="src">${CG_LINK}<span>${esc(f.src)}</span><button class="linkbtn" type="button" data-share="${f.id}">Copy link</button></div></li>`).join("")}</ol>
  <p class="small">How each number is measured: <a href="#/method">Method</a>. Updated ${fmtWhen(STATS.generated_at)}.</p>
  </article>`;
  main.querySelectorAll("[data-share]").forEach((b) => b.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(`${location.origin}/#/report/${b.dataset.share}`); b.textContent = "Link copied"; } catch (e) { b.textContent = "Copy failed"; }
  }));
  if (focus) document.getElementById("f-" + focus)?.scrollIntoView();
}

/* ---------- router ---------- */
async function route() {
  const h = location.hash.replace(/^#\/?/, "");
  const [page, arg] = h.split("/");
  document.querySelectorAll("[data-nav]").forEach((a) => a.removeAttribute("aria-current"));
  const nav = { "": "home", report: "report", lp: "home", check: "check", token: "check", wallet: "wallet", method: "method", data: "data" }[page || ""];
  document.querySelector(`[data-nav="${nav}"]`)?.setAttribute("aria-current", "page");
  drawChart = null;
  try { await loadStats(); } catch (e) { main.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  if (page === "lp" && arg) renderLaunchpad(arg);
  else if (page === "check") renderCheck();
  else if (page === "token" && arg) await renderToken(arg);
  else if (page === "wallet" && arg) await renderWalletReport(arg);
  else if (page === "wallet") renderWallet();
  else if (page === "method") renderMethod();
  else if (page === "data") renderData();
  else if (page === "report") renderReport(arg);
  else { await loadCohort(); renderHome(); }
  if (page && !(page === "report" && arg)) { main.focus({ preventScroll: true }); window.scrollTo(0, 0); }
}
addEventListener("hashchange", route);
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", route);
route();
