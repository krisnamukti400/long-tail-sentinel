// Plan B (no-card) serverless adaptation of Long Tail Sentinel for Netlify.
// Same agent logic as server.js; differences forced by serverless:
// - no setInterval loop: a poll runs on demand when data is >5 min stale
// - state lives in /tmp (ephemeral per instance; fine for a judge demo,
//   alerts/decisions reset on cold start — Render version keeps data/)
import fs from "node:fs";
import cfg from "../../config.json" with { type: "json" };
import { fetchMarkets, fetchTrending, fetchNewListings, keyConfigured } from "../../src/coingecko.js";
import { detectMarketSignals, detectTrendingShifts, detectNewListings, detectNewToRadar, stamp } from "../../src/agent.js";

const FILE = "/tmp/sentinel-state.json";
const STALE_MS = Number(process.env.POLL_INTERVAL_MS || cfg.pollIntervalMs);

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); }
  catch { return { markets: [], marketsTs: null, trending: [], trendingTs: null, newSeen: [], alerts: [], decisions: [], polls: 0, startedAt: new Date().toISOString() }; }
}
function save(state) { try { fs.writeFileSync(FILE, JSON.stringify(state)); } catch {} }

let scanning = false;
async function cycle(state, reason) {
  if (scanning) return { skipped: true };
  scanning = true;
  const started = Date.now();
  try {
    const prevMarkets = new Map((state.markets || []).map((t) => [t.id, t]));
    const prevTrending = state.trending || [];
    const seenNew = new Set(state.newSeen || []);
    const decide = (note, meta = {}) => {
      state.decisions.unshift({ ts: new Date().toISOString(), note, ...meta });
      state.decisions = state.decisions.slice(0, 200);
    };
    const [markets, trending] = await Promise.all([
      fetchMarkets({ perPage: cfg.marketsPerPage, pages: cfg.marketsPages }),
      fetchTrending().catch((e) => { decide(`trending fetch failed: ${e.message}`); return prevTrending; }),
    ]);
    let listings = [];
    if (keyConfigured()) {
      listings = await fetchNewListings().catch((e) => { decide(`new-listings fetch failed: ${e.message}`); return []; });
    }
    const all = [
      ...detectMarketSignals(markets, prevMarkets, cfg),
      ...(prevTrending.length ? detectTrendingShifts(trending, prevTrending) : []),
      ...(keyConfigured() ? detectNewListings(listings, seenNew)
        : detectNewToRadar(markets, prevMarkets, cfg.thresholds.minVolumeUsd)),
    ].sort((a, b) => b.score - a.score);
    const cutoff = Date.now() - 30 * 60 * 1000;
    const fresh = all.filter((a) => !state.alerts.some((o) => o.type === a.type && o.token.id === a.token.id && new Date(o.ts).getTime() > cutoff));
    state.markets = markets; state.marketsTs = new Date().toISOString();
    state.trending = trending; state.trendingTs = new Date().toISOString();
    state.newSeen = [...new Set([...(state.newSeen || []), ...listings.map((l) => l.id)])].slice(-500);
    state.polls += 1;
    for (const a of fresh) state.alerts.unshift(stamp(a));
    state.alerts = state.alerts.slice(0, cfg.maxAlerts);
    decide(`Poll #${state.polls} (${reason}): ${markets.length} tokens scanned, ${all.length} signal(s) detected, ${fresh.length} new (after 30-min dedupe) — ${((Date.now() - started) / 1000).toFixed(1)}s`,
      { polls: state.polls, tokens: markets.length, signals: all.length });
    save(state);
    return { alerts: all, fresh, tokens: markets.length, polls: state.polls };
  } finally { scanning = false; }
}

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
const topMovers = (m, key, desc = true) => [...m].filter((t) => typeof t[key] === "number")
  .sort((a, b) => desc ? b[key] - a[key] : a[key] - b[key]).slice(0, 5)
  .map((t) => ({ id: t.id, symbol: t.symbol, name: t.name, price: t.price, change24h: t.change24h, volume24h: t.volume24h, mcap: t.mcap }));

export default async (req) => {
  const url = new URL(req.url);
  const state = load();
  try {
    const stale = !state.marketsTs || Date.now() - new Date(state.marketsTs).getTime() > STALE_MS;
    if ((url.pathname === "/api/scan" && req.method === "POST") || stale) {
      await cycle(state, url.pathname === "/api/scan" ? "manual" : "on-demand");
    }
    switch (url.pathname) {
      case "/api/status": return json({ ok: true, name: "Long Tail Sentinel", goal: cfg.goal, polls: state.polls, lastPoll: state.marketsTs, pollIntervalMs: STALE_MS, tokensTracked: (state.markets || []).length, alerts: state.alerts.length, coingecko: { keyConfigured: keyConfigured() }, startedAt: state.startedAt, runtime: "netlify-serverless" });
      case "/api/tokens": return json({ ts: state.marketsTs, tokens: state.markets || [] });
      case "/api/alerts": return json({ alerts: state.alerts || [] });
      case "/api/decisions": return json({ decisions: state.decisions || [] });
      case "/api/trending": return json({ ts: state.trendingTs, trending: state.trending || [] });
      case "/api/movers": return json({ gainers: topMovers(state.markets || [], "change24h"), losers: topMovers(state.markets || [], "change24h", false) });
      case "/api/scan": return json({ polls: state.polls, tokens: (state.markets || []).length, alerts: state.alerts.length });
      default: return json({ error: "not found" }, 404);
    }
  } catch (e) { return json({ error: e.message }, 500); }
};

export const config = { path: "/api/*" };
