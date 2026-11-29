/**
 * Time ranges offered by the Overview (the API allows up to 90 days).
 *
 * refreshMs: how often the Overview polls for that range. Longer ranges move
 * slowly relative to their size and cost the most to compute (GET /v1/stats
 * aggregates every row in the window; docs/BENCHMARKS.md), so they refresh
 * less often. 24h keeps the Phase 6 interval.
 */
export const RANGES = {
  "1h": { label: "1h", ms: 60 * 60 * 1000, description: "last hour", refreshMs: 10_000 },
  "24h": { label: "24h", ms: 24 * 60 * 60 * 1000, description: "last 24 hours", refreshMs: 15_000 },
  "7d": { label: "7d", ms: 7 * 24 * 60 * 60 * 1000, description: "last 7 days", refreshMs: 60_000 },
  "30d": { label: "30d", ms: 30 * 24 * 60 * 60 * 1000, description: "last 30 days", refreshMs: 120_000 },
} as const;

export type RangeKey = keyof typeof RANGES;

export function parseRange(v: string | string[] | undefined): RangeKey {
  const s = Array.isArray(v) ? v[0] : v;
  return s && s in RANGES ? (s as RangeKey) : "24h";
}

/** [from, to) for the range ending now, as RFC 3339 strings. */
export function rangeWindow(key: RangeKey, now: Date = new Date()): { from: string; to: string } {
  return { from: new Date(now.getTime() - RANGES[key].ms).toISOString(), to: now.toISOString() };
}
