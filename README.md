# Afterlaunch

**For a trader about to buy a token that launched an hour or two ago.** Paste its address and Afterlaunch shows, in a
few seconds, its age and launchpad, whether it still trades, whether its creator can still mint more or freeze your
tokens (read straight from Solana), and how tokens like it have done: the base rate, not a forecast.

Behind the check, Afterlaunch follows every token launched on Solana's launchpads (pump.fun, LetsBonk, Raydium
LaunchLab, Meteora DBC, Bags, Moonshot and more) and publishes live survival curves: how many are still trading, how
many hold real liquidity and how many graduated at 1 hour, 6 hours, 12 hours, 1 day, 3 days and 7 days after launch
(14 and 30 days fill in as the registry ages). Past a week the view is pump.fun only, from a sample of launches read
straight from Solana: only pump.fun launches can be listed from one create-only account.

Built for the Long Tail hackathon (CoinGecko API x Superteam), Analytics, Data & Media track. All code in this
repository was written from 8 December 2026.

Live: https://halflife.swiftbotlab.workers.dev (the address keeps the project's working name, Halflife, from before it
was named Afterlaunch; same project, same code as this repository)
Demo video: https://youtu.be/ZMRy88_Pt0Y

**Run it in one command, no API key:**

```bash
git clone https://github.com/swiftbotlabs/afterlaunch && cd afterlaunch && npx wrangler dev   # http://localhost:8788
```

With no key and no collector, the Worker serves a dated snapshot of the live data (`public/demo/`) and one saved token
check, marked as a demo. Put `COINGECKO_API_KEY=...` in `.dev.vars` for live token checks.

![Afterlaunch home: the token check first, then the base rates behind it](docs/home.png)

| Report | Token check | Launchpads |
|---|---|---|
| ![The Afterlaunch Report on a phone](docs/report-mobile.png) | ![Token check on a phone](docs/token-mobile.png) | ![Home on a phone](docs/home-mobile.png) |

## What it found

Numbers move every hour; the site dates each one. The first and last are from 11 December 2026, 06:23 UTC; the
listing gap was read on 14 and 15 Dec 2026.

- **Most launches are over within the hour.** One hour after launch, 14.6% of pump.fun tokens still trade. Six hours
  in, about 1 in 43 does.
- **Market listings make month-old tokens look about 29 times healthier (95% interval 21 to 41), on both days we read
  them.** On 14 and 15 Dec 2026, for pump.fun tokens launched 27 to 33 days earlier (12 launch-day bands), Afterlaunch
  read both sides within minutes, both through the CoinGecko API and both with the same line ($50 or more in 24 hours
  across all of a token's pools): 202 of 4,168 tokens that the megafilter still lists trade (4.8%); 42 of 25,247
  launches from the same days found on Solana do (0.17%, 95% interval 0.12–0.22%). That is 29 times on 14 Dec and 29
  times on 15 Dec; band by band it runs 10 to 161 times, widest where 0 or 1 of about 2,000 launches still trade.
  Listings drop a pool a few days after it goes quiet, so any study built on them (CoinGecko's megafilter included)
  counts only survivors. Day by day, over 29 six-hourly readings from 8 to 15 Dec, the listed share swung from 1.5% to
  23.4%: 7.5 to 74 times a pooled on-chain 0.28% of 11,979 launches (`#/data` has every reading).
- **The first hour sets the base rate.** pump.fun tokens with 50 or more unique traders in their first hour
  were about 32 times as likely to still trade a day later as tokens with fewer than 10 (11.0% against 0.35%). It is a
  base rate across thousands of tokens, not a trading signal: 89% of the busy tokens still stopped trading within a day.

## What "still trades" means

A token still trades at an age if it did at least $50 of volume, summed over all of its pools (token level, every venue
including the graduation pool), in the window just before that age: 1 hour for the 1h and 6h checks, 6 hours for 12h and
1 day, 24 hours for 3 days and later. A token that trades at a later check counts as alive at the earlier ones. The
on-chain sample uses the same $50 over the last 24 hours, read today. The site's toggle redraws every curve at $10,
$250 and $1,000.

**Against CoinGecko's pump.fun study** (June 2026: 68.67% made their last bonding-curve trade on launch day, 4.55% still
traded after 90 days): the study counts one trade of any size, any time after an age, leaves out tokens that never
traded and reads only the bonding curve; Afterlaunch asks for $50 in a window, counts every launch and reads every pool.
So the study's ~31% past launch day and Afterlaunch's ~1-2% at one day measure different things. The site's Method page
shows the live figures at each threshold.

**Why the on-chain points can cross.** Each age in the on-chain sample is a different launch day read once, with a
handful of trading tokens per thousand, so a later age can read higher than an earlier one; the site shows each
reading's count and 95% interval, and the survival chart pools neighbouring ages that would rise so the curve never
goes up.

## How the numbers are checked

- **Forward test.** The first-hour finding was published on 9 Dec 18:50 UTC (0.18%, 2.4%, 14.4% for under 10, 10-49
  and 50+ traders). On the 20,555 pump.fun tokens launched after that, to 10 Dec 06:05 UTC, the order held and the gap
  stayed above ten times: 0.52%, 2.38%, 11.44% (95% intervals 0.41-0.65, 2.00-2.82, 9.83-13.28; read 11 Dec). `analysis/forward_test.py`.
- **Two independent methods agree.** At 3 days the registry's Kaplan-Meier curve gives 0.55% (0.50-0.61); a random
  on-chain sample of 1,119 launches gives 0.63% (0.30-1.29).
- **Registry audit.** Of 3,381 pump.fun launches found on chain in the tracked hours, 92.6% are in the registry, and
  426 of the 428 that traded.
- **Tests.** `python3 -m unittest discover -s tests` (22) and `node --test tests/ssr.test.mjs tests/csv.test.mjs tests/share.test.mjs` (13). They include an
  end-to-end run of `collector/aggregate.py` on a synthetic registry whose curve, censoring counts and intervals are
  worked out by hand. Breaking the Kaplan-Meier step or the trading window makes them fail.
- **Second forward test (14 Dec 2026): passed.** Pre-registered on 11 Dec in `analysis/PREREG_forward2.md`
  ([commit cc8181a](https://github.com/swiftbotlabs/afterlaunch/commit/cc8181ac52bc5e8835e0534f77b0e3319ee4d15d), 11 Dec
  06:48 UTC, pushed the same day: see the [activity log](https://github.com/swiftbotlabs/afterlaunch/activity)), before its
  data existed: pump.fun launches from 10 Dec 06:06 to 13 Dec 12:00 UTC, three pass/fail predictions. Run on 14 Dec at
  12:31 UTC on 137,593 tokens (every one with its 1-day reading), all three passed:

  | First-hour traders | Still trading a day later | Share | 95% interval (Wilson) |
  |---|---|---|---|
  | under 10 | 298 of 95,069 | 0.31% | 0.28–0.35% |
  | 10-49 | 758 of 34,304 | 2.21% | 2.06–2.37% |
  | 50+ | 926 of 8,220 | 11.27% | 10.60–11.97% |

  1. Order: under 10 < 10-49 < 50+ held: 0.31% (0.28-0.35), 2.21% (2.06-2.37), 11.27% (10.60-11.97). PASS.
  2. Gap: the 50+ share is 36 times the under-10 share (more than ten times). PASS.
  3. The 95% Wilson intervals of the 50+ and under-10 groups do not overlap. PASS.

  Output: `analysis/forward2_result.json`. Shares at a day rise a little as tokens age, because a token that trades at a
  later checkpoint counts as alive at a day (death is absorbing): re-read on 14 Dec, the first test's tokens give 0.71%,
  3.03% and 14.04% (19.8 times), so the order and the gap still hold.
- Sensitivity of "dead": every curve is also computed at $10, $250 and $1,000 of volume (toggle on the site). On pump.fun, 1 hour: 18.8% / 8.9% / 4.1%; 3 days: 0.83% / 0.32% / 0.16%. Levels move, the steep early fall does not: at every line fewer than 1 in 50 pump.fun tokens trades after a day. Mid-table launchpads swap places at the stricter lines.

## What you can do with it

- **Compare launchpads.** One chart and one life table show each launchpad's half-life (the age at which half of its
  tokens have stopped trading), its survival at each age and its graduation rate.
- **Read the Afterlaunch Report.** `#/report` turns the day's data into short findings, each with its own link
  (`#/report/first-hour`) and every number live.
- **See what predicts survival.** Tokens grouped by their first-hours crowd, and first-of-its-name launches against
  copies of a name launched in the previous 24 hours.
- **Look a month back.** An on-chain sample of pump.fun launches from 1 to 60 days ago, read straight from Solana,
  shows what is left of each cohort today.
- **Check a token before you buy.** Paste a mint: launchpad, age, live trading, mint and freeze authority read from
  the chain, holder concentration, and the base rate for tokens like it. "Share this check" gives a `/t/<mint>` link
  whose preview card states the token's status and its launchpad's base rate; `/s/<launchpad>` does the same for a
  launchpad's curve.
- **Check a wallet.** Paste an address (or let your wallet app share it, no signing): which of its tokens are alive,
  thin or dead.
- **Embed a chart.** `/embed.html?lp=pump-fun` is an iframe-ready chart that stays current.
- **Download the data.** `#/data` lists CSVs rebuilt hourly from the same numbers (`/api/curves.csv`,
  `/api/launchpads.csv`, `/api/chain.csv`, `/api/listing.csv`, `/api/matched.csv`, `/api/cohort.csv`), the JSON
  endpoints, and a frozen file of the 146,494 tokens behind the second forward test, which `analysis/forward_test.py`
  reads directly.

## How CoinGecko API is used

| Where | Endpoint | Why |
|---|---|---|
| Registry (hourly) | `GET /onchain/pools/megafilter?networks=solana&dexes=<launchpad>&pool_created_hour_min/max&sort=pool_created_at_desc&include=base_token` | Every pool opened on each launchpad in the past hour, with first-hour trades, traders, volume and liquidity. Busy hours (2,000+ pump.fun pools) are read in liquidity slices to get past the 100-page cap. |
| Checkpoints | `GET /onchain/networks/solana/pools/multi/{50 addresses}` | Re-reads every tracked pool at each age. Dead pools stay in this endpoint, so the dead stay counted. |
| Long-run sample | `GET /onchain/networks/solana/tokens/multi/{30 mints}?include=top_pools` | Today's market for pump.fun tokens launched 1-60 days ago (found on-chain). |
| Token check | `GET /onchain/networks/solana/tokens/{mint}/info`, `GET /onchain/networks/solana/tokens/{mint}/pools` | Holders and top-10 share, honeypot flag, socials, and every pool of the token. |
| Wallet check | `GET /onchain/networks/solana/tokens/multi/{mints}?include=top_pools` | Price, 24h volume and liquidity for each token in the wallet. |

"Data by CoinGecko API" with the CoinGecko logo sits next to every dataset, per the CoinGecko attribution guide.

## How Solana is used

- **On-chain launch sampling.** Every pump.fun launch is a `Create`/`CreateV2` transaction that touches the pump.fun
  mint authority (`TSLvdd1pWpHVjahSpsvCXUbgwsL3JAcvokwaKt1eokM`). For a target day, Afterlaunch picks random slots
  (`getBlock`, signatures only), lists the launch transactions just before each (`getSignaturesForAddress`), and reads
  each one (`getTransaction`) to get the new mint. This gives an unbiased sample of launches, including the ones
  that never traded.
- **Mint checks.** The token check reads the mint account (`getAccountInfo`, jsonParsed) for mint authority, freeze
  authority, supply and token program (SPL Token or Token-2022).
- **Wallets.** The wallet check reads the owner's token accounts for both token programs (`getTokenAccountsByOwner`).
  "Use my wallet" asks an injected Solana wallet (Phantom, Solflare, Backpack) for its public key only; nothing is
  signed.

## Method, in short

Definitions are on the Method page and in `collector/aggregate.py`. A token counts as **still trading** at an age if
its pools did at least $50 of volume in the window before that checkpoint (1 hour for 1h and 6h, 6 hours for 12h and
1 day, 24 hours from 3 days on, so no window reaches back to the launch hour). **Real liquidity** means $10,000 or more in one pool. **Graduated** means a pool on the
launchpad's migration venue, opened at least a minute after launch and holding at least $1,000 when first seen (bots
open near-empty pools for most tokens). Only tokens that entered the registry before they
were 90 hours old count, because the megafilter stops listing inactive pools after about four days. The still-trading curve is a Kaplan-Meier product over
tokens read at both neighbouring checkpoints; tokens too young for the next checkpoint are right-censored, never counted
as dead. The chart shades a 95% interval (Greenwood variance, log-log), and on-chain samples carry 95% Wilson intervals.
The home page is server-rendered, so its numbers and first chart load without JavaScript. No rate is shown
for fewer than 30 tokens. The on-chain sample also audits the registry: about 94% of pump.fun launches found on
Solana are in it, and almost none of the missing ones ever trade.

## Run it yourself

Requirements: Python 3.10+ (standard library only), Node 18+ for the Worker.

```bash
cp .env.example .env            # add your CoinGecko API key (Analyst plan or higher for megafilter)
set -a; . ./.env; set +a

python3 collector/collect.py backfill 1 90   # registry of every launch from the last ~4 days
python3 collector/collect.py loop            # hourly: new launches + checkpoints + stats.json
python3 collector/chain_sample.py 7 14 30    # optional: on-chain sample of older pump.fun cohorts
python3 collector/chain_pool.py 27 33 50 240 month   # pooled month-old sample (kept, only grows)
python3 analysis/freeze_entry.py public/data/stats.json   # the frozen listing-gap figure
python3 collector/aggregate.py               # writes public/data/stats.json

# site + API (Cloudflare Worker)
printf 'COINGECKO_API_KEY=%s\n' "$COINGECKO_API_KEY" > .dev.vars
npx wrangler dev                              # http://localhost:8788
```

To deploy: `npx wrangler secret put COINGECKO_API_KEY`, optionally `SOLANA_RPC_URL`, then `npx wrangler deploy`.
For hourly updates without redeploying, create a KV namespace, bind it as `STATS` in `wrangler.toml`, and set
`LT_PUBLISH=collector/publish_kv.sh` with `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `LT_KV_ID`.

## Layout

```
collector/collect.py       registry + checkpoints (CoinGecko API)
collector/chain_sample.py  on-chain sample of pump.fun launches (Solana RPC + CoinGecko API)
collector/chain_pool.py    pooled on-chain sample of month-old launches for the listing gap
collector/aggregate.py     definitions and the published numbers
worker/src/index.js        Worker: /api/stats, /api/token/:mint, /api/wallet/:address, static site
public/                    the site (no framework, no build step)
public/demo/               dated snapshot served when there is no collector output or API key (wrangler dev)
```

Not financial advice. Afterlaunch only reads public data and never asks anyone to sign anything.

MIT licensed: see `LICENSE`.
