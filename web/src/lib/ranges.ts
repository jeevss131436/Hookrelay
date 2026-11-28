/** Time ranges offered by the Overview (the API allows up to 90 days). */
export const RANGES = {
  "1h": { label: "1h", ms: 60 * 60 * 1000, description: "last hour" },
  "24h": { label: "24h", ms: 24 * 60 * 60 * 1000, description: "last 24 hours" },
  "7d": { label: "7d", ms: 7 * 24 * 60 * 60 * 1000, description: "last 7 days" },
  "30d": { label: "30d", ms: 30 * 24 * 60 * 60 * 1000, description: "last 30 days" },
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
