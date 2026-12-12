# Long Tail Sentinel

**An alerting / monitoring agent for Solana long-tail tokens — built for the
CoinGecko API Hackathon on Solana (Long Tail), AI Agents track.**

The user sets a goal ("catch early momentum in Solana long-tail tokens") and
an optional watchlist. The agent polls CoinGecko, detects signals, and **acts**:
it ranks signals, writes an action brief for each one (what happened, why it
matters, suggested next step), and drafts a paper-trade plan. A paper plan
always requires human approval — the agent places no real orders and moves no
money. A chatbot that only displays prices would not count here; this agent
decides and recommends.

## What it does

- **Polls CoinGecko every 5 minutes** (server-side, free public API):
  - `GET /coins/markets` — Solana-ecosystem tokens by volume (2 pages × 100),
    with 1h / 24h / 7d changes
  - `GET /search/trending` — what the crowd is looking at right now
  - `GET /coins/list/new` — freshly listed coins
- **Detects signals** (`src/agent.js`):
  - `price-breakout` — +15% in 24h backed by real volume
  - `volume-spike` — 24h volume accelerating ≥50% since the last poll
  - `extreme-turnover` — 24h volume ≥ 100% of market cap
  - `dump-warning` — −20% in 24h on real volume
  - `trending-new` — a coin entering CoinGecko trending
  - `new-listing` — a coin freshly listed on CoinGecko (needs a free demo API
    key; without one the agent spots fresh arrivals entering the top-200 by
    volume instead — same signal, free tier)
- **Ranks each signal** (0–100) with evidence attached, writes the action
  brief, and drafts the paper plan (entry / target / stop / $100 notional).
- **Dashboard** shows live prices, ranked signals, trending, and the agent's
  decision log. All data comes from this server — the browser never calls
  CoinGecko directly.

## How CoinGecko data is used

Every number on the dashboard comes from the CoinGecko API (free tier, no key
needed). The agent's decisions are computed from those numbers only: price
changes, 24h volume, volume/market-cap turnover, trending rank, and listing
recency. No other price source is used.

## How to run

```bash
node server.js            # dashboard at http://localhost:3000
node server.js --once     # one agent cycle, print signals, exit
```

Requirements: Node 22+. No dependencies to install (`npm install` does nothing).

Optional (server side only):

```bash
COINGECKO_API_KEY=your-demo-key node server.js   # higher rate limit + /coins/list/new; key never leaves the server
PORT=8080 node server.js
POLL_INTERVAL_MS=120000 node server.js           # poll every 2 minutes
```

Note: the free API key is optional — v1 runs fully without one. The one
endpoint that needs a key is `/coins/list/new` (HTTP 401 without it); the
agent falls back to spotting fresh arrivals in the top-200 by volume, so no
signal type is lost on the free tier.

Edit `config.json` to change the goal, watchlist, long-tail market-cap cap,
and signal thresholds. State (snapshots, alerts, decisions) lives in `data/`
and is git-ignored.

## Architecture

```
server.js            HTTP server + agent loop (poll -> detect -> decide)
src/coingecko.js     CoinGecko client (server-side only, env key)
src/agent.js         signal detection, scoring, briefs, paper plans
src/store.js         JSON-file state (data/state.json)
public/index.html    dashboard (talks only to this server's /api/*)
config.json          goal, watchlist, thresholds
```

## Paper trading — read this

All trade plans are **paper only**. They are drafts for a human to approve or
reject. This agent never connects a wallet, never signs a transaction, and
never places an order.

## Deploy

Two targets, same agent logic (`src/`):

- **Node server** (Render/Railway/any VPS): `node server.js`, polls every
  5 minutes via `setInterval`, state in `data/state.json`.
- **Netlify** (serverless, no card): import this repo in Netlify —
  `netlify.toml` publishes `public/` and routes `/api/*` to
  `netlify/functions/api.mjs`, which polls on demand when data is >5 min
  stale. State is ephemeral (`/tmp`), fine for a demo.

Either way, set `COINGECKO_API_KEY` as a server-side environment variable
(never commit it). Without a key the agent runs on the free public API;
with an Analyst key it uses the pro API and the new-listings endpoint.

## License

MIT
