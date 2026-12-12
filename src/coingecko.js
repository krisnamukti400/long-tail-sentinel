/**
 * CoinGecko client — SERVER SIDE ONLY.
 * Without a key it uses the free public API. With COINGECKO_API_KEY set in
 * the server environment it uses the Pro API (Analyst key: pro host +
 * x-cg-pro-api-key header). Set COINGECKO_KEY_TYPE=demo for a Demo key
 * (free host + x-cg-demo-api-key), or COINGECKO_API_BASE to override the
 * host entirely. The key never reaches the browser and never lives in
 * the repo. If a keyed request is rejected (expired/wrong-plan key), the
 * client falls back to the free public API so the agent keeps running.
 */
const KEY = process.env.COINGECKO_API_KEY || "";
const DEMO = (process.env.COINGECKO_KEY_TYPE || "").toLowerCase() === "demo";
const FREE_BASE = "https://api.coingecko.com/api/v3";
const BASE =
  process.env.COINGECKO_API_BASE ||
  (KEY && !DEMO ? "https://pro-api.coingecko.com/api/v3" : FREE_BASE);
const KEY_HEADER = DEMO ? "x-cg-demo-api-key" : "x-cg-pro-api-key";

async function request(base, path, params, withKey) {
  const url = new URL(base + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const headers = { accept: "application/json", ...(withKey && KEY ? { [KEY_HEADER]: KEY } : {}) };
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok) {
    let detail = "";
    try {
      const body = await res.json();
      detail = body?.status?.error_message || body?.error || "";
    } catch {}
    const err = new Error(`CoinGecko ${path} -> HTTP ${res.status}${detail ? ` (${detail})` : ""}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function get(path, params = {}) {
  try {
    return await request(BASE, path, params, true);
  } catch (e) {
    // Keyed request rejected (bad/expired/wrong-plan key): fall back to the
    // free public API without the key, except for pro-only endpoints which
    // the caller already handles. Rate limits (429) do not fall back.
    if (KEY && BASE !== FREE_BASE && [400, 401, 403].includes(e.status)) {
      return request(FREE_BASE, path, params, false);
    }
    throw e;
  }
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

/** Recently listed coins on CoinGecko (Pro endpoint). */
export async function fetchNewListings() {
  const rows = await get("/coins/list/new");
  return rows.map((r) => ({ id: r.id, symbol: (r.symbol || "").toUpperCase(), name: r.name, activatedAt: r.activated_at }));
}

export const keyConfigured = () => Boolean(KEY);
