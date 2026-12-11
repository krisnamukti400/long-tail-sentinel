/**
 * Tiny JSON-file store for snapshots, alerts and agent decisions.
 * No database — state survives restarts in ./data/state.json (git-ignored).
 */
import fs from "node:fs";
import path from "node:path";

const DIR = path.resolve("data");
const FILE = path.join(DIR, "state.json");

export function load() {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return { markets: [], marketsTs: null, trending: [], trendingTs: null, newSeen: [], alerts: [], decisions: [], polls: 0, startedAt: new Date().toISOString() };
  }
}

export function save(state) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state, null, 2));
}
