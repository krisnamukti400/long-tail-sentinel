/**
 * Long Tail Sentinel — agent brain.
 * Pure functions: poll -> detect signals -> score -> action brief + paper plan.
 * The agent ACTS on CoinGecko data: it ranks signals, writes what happened /
 * why it matters / what to do next, and drafts a paper-trade plan that always
 * requires human approval. It never trades, never moves money.
 */

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function turnover(t) {
  return t.mcap && t.mcap > 0 && t.volume24h ? t.volume24h / t.mcap : 0;
}

function paperPlan(t, direction, entry, targetPct, stopPct) {
  // For SHORT / AVOID plans the target sits BELOW entry and the stop ABOVE it.
  const short = /SHORT|AVOID/.test(direction);
  const sign = short ? -1 : 1;
  return {
    kind: "PAPER ONLY",
    direction,
    entryUsd: entry,
    targetUsd: entry ? +(entry * (1 + sign * targetPct / 100)).toFixed(6) : null,
    targetPct: sign * targetPct,
    stopUsd: entry ? +(entry * (1 + sign * stopPct / 100)).toFixed(6) : null,
    stopPct: sign * stopPct,
    notionalUsd: 100,
    requires: "HUMAN APPROVAL — no real order is placed by this agent, ever.",
  };
}

function brief(t, what, why, next) {
  return { what, why, next };
}

/**
 * Detect signals from one fresh markets snapshot.
 * @param {object[]} markets  fresh /coins/markets rows (normalized)
 * @param {Map} prev          previous snapshot by id -> row (may be empty)
 * @param {object} cfg        config.json thresholds
 * @returns {object[]} alerts, highest score first
 */
export function detectMarketSignals(markets, prev, cfg) {
  const th = cfg.thresholds;
  const watch = new Set(cfg.watchlist || []);
  const alerts = [];

  for (const t of markets) {
    const ch24 = num(t.change24h);
    const ch1 = num(t.change1h);
    const vol = num(t.volume24h) ?? 0;
    if (vol < th.minVolumeUsd) continue;
    const to = turnover(t);
    const isLongTail = t.mcap ? t.mcap <= cfg.longTailMaxMcapUsd : true;
    const isWatched = watch.has(t.id);
    const p = prev.get(t.id);
    const prevVol = p ? num(p.volume24h) : null;
    const volGrowth = prevVol && prevVol > 0 ? ((vol - prevVol) / prevVol) * 100 : null;

    // 1) Price breakout + volume behind it
    if (ch24 !== null && ch24 >= th.breakoutChange24hPct && to >= 0.2) {
      const score = Math.min(100, 45 + Math.min(ch24, 100) * 0.45 + Math.min(to, 3) * 6 + (isLongTail ? 6 : 0) + (isWatched ? 4 : 0));
      alerts.push({
        type: "price-breakout",
        token: { id: t.id, symbol: t.symbol, name: t.name },
        score: Math.round(score),
        evidence: { priceUsd: t.price, change24hPct: +ch24.toFixed(1), change1hPct: ch1 !== null ? +ch1.toFixed(1) : null, volume24hUsd: vol, volumeMcapRatio: +to.toFixed(2), mcapUsd: t.mcap, longTail: isLongTail, watched: isWatched },
        brief: brief(t,
          `${t.symbol} is up ${ch24.toFixed(1)}% in 24h ($${t.price}) with $${(vol / 1e6).toFixed(1)}M volume — turnover ${to.toFixed(2)}x its market cap.`,
          `A ${ch24.toFixed(0)}% move backed by real volume (not a thin-book wick) means buyers are actually paying up. ${isLongTail ? "It is still long-tail sized, so this is early — not a top-10 coin already crowded." : "Large-cap momentum; the move is real but the easy multiple may be gone."}`,
          `Watch the next hourly close: if it holds above the breakout level, consider the paper plan. If 1h momentum flips negative while volume stays high, treat it as a blow-off, not an entry.`),
        paperTrade: paperPlan(t, "LONG (paper)", t.price, 25, -8),
      });
    }

    // 2) Volume surge vs previous poll (same-day flow accelerating)
    if (volGrowth !== null && volGrowth >= th.spikeVolumeGrowthPct && vol >= th.minVolumeUsd * 2) {
      const score = Math.min(100, 45 + Math.min(volGrowth, 150) * 0.3 + Math.min(to, 3) * 6 + (isLongTail ? 6 : 0));
      alerts.push({
        type: "volume-spike",
        token: { id: t.id, symbol: t.symbol, name: t.name },
        score: Math.round(score),
        evidence: { priceUsd: t.price, change24hPct: ch24, volume24hUsd: vol, volumeGrowthSinceLastPollPct: +volGrowth.toFixed(1), volumeMcapRatio: +to.toFixed(2), mcapUsd: t.mcap, longTail: isLongTail, watched: isWatched },
        brief: brief(t,
          `${t.symbol} 24h volume jumped ${volGrowth.toFixed(0)}% since the last poll to $${(vol / 1e6).toFixed(1)}M, while price is ${ch24 !== null ? ch24.toFixed(1) + "%" : "flat"} on the day.`,
          `Volume arriving before price is the classic early signal: somebody is accumulating (or distributing) before the chart shows it. A spike this fast on a long-tail token usually precedes a directional move within hours.`,
          `Do not chase yet. Wait for the price to confirm direction on the next 1h candle, then follow the paper plan. If volume fades without a price move, it was noise — stand down.`),
        paperTrade: paperPlan(t, "WATCH — no direction yet (paper)", t.price, 20, -8),
      });
    }

    // 3) Extreme turnover: the whole market cap changed hands in a day
    if (to >= th.turnoverMcapRatio && ch24 !== null && Math.abs(ch24) >= 5) {
      const score = Math.min(100, 40 + Math.min(to, 5) * 8 + Math.min(Math.abs(ch24), 60) * 0.5 + (isLongTail ? 6 : 0));
      alerts.push({
        type: "extreme-turnover",
        token: { id: t.id, symbol: t.symbol, name: t.name },
        score: Math.round(score),
        evidence: { priceUsd: t.price, change24hPct: +ch24.toFixed(1), volume24hUsd: vol, volumeMcapRatio: +to.toFixed(2), mcapUsd: t.mcap, longTail: isLongTail, watched: isWatched },
        brief: brief(t,
          `${t.symbol} turned over ${to.toFixed(1)}x its entire market cap in 24h ($${(vol / 1e6).toFixed(1)}M volume vs $${((t.mcap || 0) / 1e6).toFixed(1)}M mcap) and moved ${ch24.toFixed(1)}%.`,
          `Turnover above 1x means the whole float changed hands — this is not quiet holding, it is a crowd event. Either a catalyst landed or a top is being distributed into.`,
          `Check what changed: new listing, influencer post, or protocol news. Trade the news, not the candle — paper-plan only after you can name the catalyst.`),
        paperTrade: paperPlan(t, ch24 > 0 ? "LONG (paper)" : "SHORT / AVOID (paper)", t.price, 20, -10),
      });
    }

    // 4) Dump warning: heavy selling with volume
    if (ch24 !== null && ch24 <= th.dumpChange24hPct && to >= 0.2) {
      const score = Math.min(100, 45 + Math.min(Math.abs(ch24), 80) * 0.6 + Math.min(to, 3) * 6 + (isWatched ? 4 : 0));
      alerts.push({
        type: "dump-warning",
        token: { id: t.id, symbol: t.symbol, name: t.name },
        score: Math.round(score),
        evidence: { priceUsd: t.price, change24hPct: +ch24.toFixed(1), volume24hUsd: vol, volumeMcapRatio: +to.toFixed(2), mcapUsd: t.mcap, longTail: isLongTail, watched: isWatched },
        brief: brief(t,
          `${t.symbol} is down ${Math.abs(ch24).toFixed(1)}% in 24h on $${(vol / 1e6).toFixed(1)}M volume — sellers are hitting bids, not just a drift lower.`,
          `A -20% day with real volume is distribution or a broken thesis, not a dip to buy blind. Long-tail tokens that lose a fifth in a day often lose another fifth before stabilizing.`,
          `If you hold it, the paper plan is: no new buys, set a mental stop. If you don't hold it, wait for volume to dry up before even paper-testing a bottom.`),
        paperTrade: paperPlan(t, "AVOID / NO NEW LONGS (paper)", t.price, 0, -5),
      });
    }
  }

  alerts.sort((a, b) => b.score - a.score);
  return alerts;
}

/** Trending shifts: coins that entered the top-15 trending since last poll. */
export function detectTrendingShifts(trending, prevTrending) {
  const prevIds = new Set(prevTrending.map((t) => t.id));
  return trending
    .filter((t) => !prevIds.has(t.id))
    .map((t, i) => ({
      type: "trending-new",
      token: { id: t.id, symbol: t.symbol, name: t.name },
      score: Math.max(40, 70 - i * 3),
      evidence: { trendingRank: i + 1, mcapRank: t.mcapRank, trendingScore: t.score },
      brief: brief(t,
        `${t.symbol} just entered CoinGecko trending (rank ${i + 1} of 15).`,
        `Trending on CoinGecko means search and page-view attention is spiking — attention usually front-runs price on long-tail tokens by hours, not days.`,
        `Cross-check: is it also showing a volume or price signal in the markets scan? Attention alone is not an entry — pair it with a market signal before paper-planning.`),
      paperTrade: paperPlan(t, "WATCH — attention signal only (paper)", null, 20, -8),
    }));
}

/** New CoinGecko listings we have not seen before. */
export function detectNewListings(listings, seenIds) {
  return listings
    .filter((l) => !seenIds.has(l.id))
    .slice(0, 10)
    .map((l) => ({
      type: "new-listing",
      token: { id: l.id, symbol: l.symbol, name: l.name },
      score: 55,
      evidence: { activatedAt: l.activatedAt },
      brief: brief(l,
        `${l.name} (${l.symbol}) was just listed on CoinGecko.`,
        `A fresh listing is the earliest public footprint a token gets — before most scanners and before the crowd. Most listings go nowhere, but every long-tail runner starts here.`,
        `Wait for a markets row (price + volume) before any paper plan. If it never gets volume, drop it from the watchlist.`),
      paperTrade: null,
    }));
}

/**
 * Free-tier fallback for new listings: tokens that just entered the top-200
 * by volume since the last poll (the /coins/list/new endpoint needs an API
 * key, so on the free tier this is how the agent spots fresh arrivals).
 */
export function detectNewToRadar(markets, prev, minVolumeUsd) {
  return markets
    .filter((t) => !prev.has(t.id) && (t.volume24h || 0) >= minVolumeUsd * 2)
    .slice(0, 10)
    .map((t) => ({
      type: "new-to-radar",
      token: { id: t.id, symbol: t.symbol, name: t.name },
      score: 60,
      evidence: { priceUsd: t.price, volume24hUsd: t.volume24h, change24hPct: t.change24h, mcapUsd: t.mcap },
      brief: brief(t,
        `${t.symbol} just entered the top-200 Solana tokens by volume ($${((t.volume24h || 0) / 1e6).toFixed(1)}M in 24h) — it was not on the radar last poll.`,
        `A token muscling into the volume top-200 out of nowhere means fresh money found it first. On long-tail Solana this is often day one of a run — or a one-day wonder.`,
        `Check its 1h trend and whether volume is still rising next poll before any paper plan. If volume fades, it was a blip.`),
      paperTrade: paperPlan(t, "WATCH — fresh arrival (paper)", t.price, 20, -10),
    }));
}

export function stamp(alert) {
  return { ...alert, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ts: new Date().toISOString() };
}
