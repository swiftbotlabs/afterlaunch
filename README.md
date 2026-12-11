# Afterlaunch

**How long do new Solana tokens survive?** Afterlaunch follows every token launched on Solana's launchpads (pump.fun,
LetsBonk, Raydium LaunchLab, Meteora DBC, Bags, Moonshot and more) and publishes live survival curves: how many are
still trading, how many hold real liquidity and how many graduated at 1 hour, 6 hours, 12 hours, 1 day, 3 days,
7 days, 14 days and 30 days after launch.

Built for the Long Tail hackathon (CoinGecko API x Superteam), Analytics, Data & Media track. All code in this
repository was written from 8 December 2026.

Live: https://halflife.swiftbotlab.workers.dev
Demo video: https://youtu.be/h5d05MaYWSY

![Afterlaunch home: one hour of pump.fun launches, each dot a token](docs/home.png)

| Report | Token check | Launchpads |
|---|---|---|
| ![The Afterlaunch Report on a phone](docs/report-mobile.png) | ![Token check on a phone](docs/token-mobile.png) | ![Home on a phone](docs/home-mobile.png) |

## What it found

Numbers move every hour; these are from 10 December 2026. The live figures are on the site.

- **Most launches are over within the hour.** One hour after launch, 16% of pump.fun tokens still trade. Six hours
  in, about 1 in 50 does.
- **Market listings overstate survival by more than ten times.** Counting only pools a listing still shows, 23% of
  month-old pump.fun tokens seem to trade. Counting every launch, found from the launch transactions on Solana, it is
  0.55%.
- **The first hour predicts the next day.** Of pump.fun tokens with 50 or more unique traders in their first hour,
  10.7% still traded a day later. With fewer than 10 traders, 0.28% did. Busy is not safe: most busy tokens still die.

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
  the chain, holder concentration, and the survival odds of tokens like it.
- **Check a wallet.** Paste an address (or let your wallet app share it, no signing): which of its tokens are alive,
  thin or dead.
- **Embed a chart.** `/embed.html?lp=pump-fun` is an iframe-ready chart that stays current.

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
its pools did at least $50 of volume in the window before that checkpoint (1 hour for 1h and 6h, 6 hours for 12h,
24 hours from 1 day on). **Real liquidity** means $10,000 or more in one pool. **Graduated** means a pool on the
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
python3 collector/aggregate.py               # writes public/data/stats.json

# site + API (Cloudflare Worker)
printf 'COINGECKO_API_KEY=%s\n' "$COINGECKO_API_KEY" > .dev.vars
npx wrangler dev                              # http://localhost:8787
```

To deploy: `npx wrangler secret put COINGECKO_API_KEY`, optionally `SOLANA_RPC_URL`, then `npx wrangler deploy`.
For hourly updates without redeploying, create a KV namespace, bind it as `STATS` in `wrangler.toml`, and set
`LT_PUBLISH=collector/publish_kv.sh` with `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and `LT_KV_ID`.

## Layout

```
collector/collect.py       registry + checkpoints (CoinGecko API)
collector/chain_sample.py  on-chain sample of pump.fun launches (Solana RPC + CoinGecko API)
collector/aggregate.py     definitions and the published numbers
worker/src/index.js        Worker: /api/stats, /api/token/:mint, /api/wallet/:address, static site
public/                    the site (no framework, no build step)
```

Not financial advice. Afterlaunch only reads public data and never asks anyone to sign anything.
