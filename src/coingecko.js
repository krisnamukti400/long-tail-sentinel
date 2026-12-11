/**
 * CoinGecko client — SERVER SIDE ONLY.
 * Uses the free public API (no key required). If COINGECKO_API_KEY is set
 * in the server environment, it is sent as an x-cg-demo-api-key header from
 * the server only — it never reaches the browser and never lives in the repo.
 * Set COINGECKO_API_BASE to switch to the Pro endpoint if you hold a Pro key.
 */
const BASE = process.env.COINGECKO_API_BASE || "https://api.coingecko.com/api/v3";
const KEY = process.env.COINGECKO_API_KEY || "";
const HEADERS = { accept: "application/json", ...(KEY ? { "x-cg-demo-api-key": KEY } : {}) };

async function get(path, params = {}) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
  if (res.status === 429) {
    const retryAfter = res.headers.get("retry-after") || "?";
    throw new Error(`CoinGecko rate limited (429, retry-after ${retryAfter}s)`);
  }
  if (!res.ok) throw new Error(`CoinGecko ${path} -> HTTP ${res.status}`);
  return res.json();
}

/** Solana-ecosystem markets, volume-sorted. Pages 1..n. */
export async function fetchMarkets({ perPage = 100, pages = 2 } = {}) {
  const out = [];
  for (let page = 1; page <= pages; page++) {
    const rows = await get("/coins/markets", {
      vs_currency: "usd",
      category: "solana-ecosystem",
      order: "volume_desc",
      per_page: perPage,
      page,
      price_change_percentage: "1h,24h,7d",
    });
    out.push(...rows);
    if (rows.length < perPage) break;
  }
  return out.map((r) => ({
    id: r.id,
    symbol: (r.symbol || "").toUpperCase(),
    name: r.name,
    price: r.current_price,
    mcap: r.market_cap,
    volume24h: r.total_volume,
    change1h: r.price_change_percentage_1h_in_currency,
    change24h: r.price_change_percentage_24h_in_currency,
    change7d: r.price_change_percentage_7d_in_currency,
    athChangePct: r.ath_change_percentage,
    lastUpdated: r.last_updated,
  }));
}

/** Trending coins right now (top 15). */
export async function fetchTrending() {
  const data = await get("/search/trending");
  return (data.coins || []).map((c) => ({
    id: c.item.id,
    symbol: (c.item.symbol || "").toUpperCase(),
    name: c.item.name,
    mcapRank: c.item.market_cap_rank,
    score: c.item.score,
    priceBtc: c.item.price_btc,
  }));
}

/** Recently listed coins on CoinGecko. */
export async function fetchNewListings() {
  const rows = await get("/coins/list/new");
  return rows.map((r) => ({ id: r.id, symbol: (r.symbol || "").toUpperCase(), name: r.name, activatedAt: r.activated_at }));
}

export const keyConfigured = () => Boolean(KEY);
