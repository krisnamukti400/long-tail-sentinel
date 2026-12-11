/**
 * Long Tail Sentinel — server.
 *
 * - Polls the CoinGecko FREE public API server-side (no key needed for v1;
 *   COINGECKO_API_KEY, if set in the server env, is sent server-side only).
 * - Agent loop: poll -> detect signals -> score -> alert + action brief +
 *   paper-trade plan (human approval required, never real trading).
 * - Serves the dashboard + JSON API. The browser NEVER calls CoinGecko
 *   directly — all data comes from this server.
 *
 * Run:  node server.js            (dashboard at http://localhost:3000)
 *       node server.js --once     (one agent cycle, print signals, exit)
 * Env:  PORT (default 3000), POLL_INTERVAL_MS, COINGECKO_API_KEY, COINGECKO_API_BASE
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import config from "./config.json" with { type: "json" };
import { fetchMarkets, fetchTrending, fetchNewListings, keyConfigured } from "./src/coingecko.js";
import { detectMarketSignals, detectTrendingShifts, detectNewListings, detectNewToRadar, stamp } from "./src/agent.js";
import { load, save } from "./src/store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const POLL_MS = Number(process.env.POLL_INTERVAL_MS || config.pollIntervalMs);
const ONCE = process.argv.includes("--once");

const state = load();
let scanning = false;

function decide(note, meta = {}) {
  state.decisions.unshift({ ts: new Date().toISOString(), note, ...meta });
  state.decisions = state.decisions.slice(0, 200);
}

function pushAlerts(alerts) {
  for (const a of alerts) state.alerts.unshift(stamp(a));
  state.alerts = state.alerts.slice(0, config.maxAlerts);
}

/** One agent cycle: fetch live data, detect, decide, store. Returns new alerts. */
async function cycle(reason = "interval") {
  if (scanning) return { skipped: true };
  scanning = true;
  const started = Date.now();
  try {
    const prevMarkets = new Map((state.markets || []).map((t) => [t.id, t]));
    const prevTrending = state.trending || [];
    const seenNew = new Set(state.newSeen || []);

    const [markets, trending] = await Promise.all([
      fetchMarkets({ perPage: config.marketsPerPage, pages: config.marketsPages }),
      fetchTrending().catch((e) => { decide(`trending fetch failed: ${e.message}`); return prevTrending; }),
    ]);
    // New listings: the /coins/list/new endpoint needs an API key — use it when
    // one is configured, otherwise spot fresh arrivals entering the top-200.
    let listings = [];
    if (keyConfigured()) {
      listings = await fetchNewListings().catch((e) => { decide(`new-listings fetch failed: ${e.message}`); return []; });
    }

    const marketAlerts = detectMarketSignals(markets, prevMarkets, config);
    const trendAlerts = prevTrending.length ? detectTrendingShifts(trending, prevTrending) : [];
    const newAlerts = keyConfigured()
      ? detectNewListings(listings, seenNew)
      : detectNewToRadar(markets, prevMarkets, config.thresholds.minVolumeUsd);
    const all = [...marketAlerts, ...trendAlerts, ...newAlerts].sort((a, b) => b.score - a.score);
    // Don't spam the log: skip a signal already raised for the same token+type in the last 30 min.
    const cutoff = Date.now() - 30 * 60 * 1000;
    const fresh = all.filter((a) => !state.alerts.some((old) => old.type === a.type && old.token.id === a.token.id && new Date(old.ts).getTime() > cutoff));

    state.markets = markets;
    state.marketsTs = new Date().toISOString();
    state.trending = trending;
    state.trendingTs = new Date().toISOString();
    state.newSeen = [...new Set([...(state.newSeen || []), ...listings.map((l) => l.id)])].slice(-500);
    state.polls += 1;
    pushAlerts(fresh);
    decide(
      `Poll #${state.polls} (${reason}): ${markets.length} tokens scanned, ${all.length} signal(s) detected, ${fresh.length} new (after 30-min dedupe) — ` +
      (all.length ? all.slice(0, 3).map((a) => `${a.token.symbol} ${a.type} (${a.score})`).join(", ") : "no signal above threshold") +
      ` — ${((Date.now() - started) / 1000).toFixed(1)}s`,
      { polls: state.polls, tokens: markets.length, signals: all.length }
    );
    save(state);
    return { alerts: all, fresh, tokens: markets.length, polls: state.polls };
  } finally {
    scanning = false;
  }
}

function json(res, obj, status = 200) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(obj));
}

function topMovers(markets, key, n = 5, desc = true) {
  return [...markets]
    .filter((t) => typeof t[key] === "number")
    .sort((a, b) => (desc ? b[key] - a[key] : a[key] - b[key]))
    .slice(0, n)
    .map((t) => ({ id: t.id, symbol: t.symbol, name: t.name, price: t.price, change24h: t.change24h, volume24h: t.volume24h, mcap: t.mcap }));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname === "/" || url.pathname === "/index.html") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(fs.readFileSync(path.join(__dirname, "public", "index.html"), "utf8"));
      return;
    }
    if (url.pathname === "/api/status") {
      return json(res, {
        ok: true,
        name: "Long Tail Sentinel",
        goal: config.goal,
        polls: state.polls,
        lastPoll: state.marketsTs,
        nextPollInMs: Math.max(0, POLL_MS - (Date.now() - new Date(state.marketsTs || 0).getTime())),
        pollIntervalMs: POLL_MS,
        tokensTracked: (state.markets || []).length,
        alerts: state.alerts.length,
        coingecko: { keyConfigured: keyConfigured(), base: "api.coingecko.com (free, no key needed for v1)" },
        startedAt: state.startedAt,
        uptimeSec: Math.floor(process.uptime()),
      });
    }
    if (url.pathname === "/api/tokens") {
      return json(res, { ts: state.marketsTs, tokens: state.markets || [] });
    }
    if (url.pathname === "/api/alerts") {
      return json(res, { alerts: state.alerts || [] });
    }
    if (url.pathname === "/api/decisions") {
      return json(res, { decisions: state.decisions || [] });
    }
    if (url.pathname === "/api/trending") {
      return json(res, { ts: state.trendingTs, trending: state.trending || [] });
    }
    if (url.pathname === "/api/movers") {
      const m = state.markets || [];
      return json(res, { gainers: topMovers(m, "change24h", 5, true), losers: topMovers(m, "change24h", 5, false) });
    }
    if (url.pathname === "/api/scan" && req.method === "POST") {
      const r = await cycle("manual");
      return json(res, r);
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not found" }));
  } catch (e) {
    json(res, { error: e.message }, 500);
  }
});

if (ONCE) {
  const r = await cycle("cli-once");
  console.log(JSON.stringify({ polls: r.polls, tokens: r.tokens, detected: (r.alerts || []).length, fresh: (r.fresh || []).length, alerts: (r.alerts || []).map((a) => ({ type: a.type, symbol: a.token.symbol, score: a.score, brief: a.brief?.what })) }, null, 2));
  process.exit(0);
}

server.listen(PORT, () => {
  console.log(`Long Tail Sentinel listening on http://localhost:${PORT}`);
  console.log(`Polling CoinGecko every ${POLL_MS / 1000}s (key configured: ${keyConfigured()})`);
  cycle("startup").catch((e) => decide(`startup poll failed: ${e.message}`));
  setInterval(() => cycle("interval").catch((e) => decide(`poll failed: ${e.message}`)), POLL_MS);
});
