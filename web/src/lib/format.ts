// Display formatting (docs/UI.md §8). All timestamps are shown in UTC so the
// dashboard matches API responses and server logs.

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function formatDateTime(iso: string | null | undefined, opts: { ms?: boolean } = {}): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const base = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(
    d.getUTCMinutes(),
  )}:${pad(d.getUTCSeconds())}`;
  return `${base}${opts.ms ? "." + pad(d.getUTCMilliseconds(), 3) : ""} UTC`;
}

export function formatRelative(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  const diff = Math.round((now.getTime() - t) / 1000);
  const future = diff < 0;
  const s = Math.abs(diff);
  let v: string;
  if (s < 5) return future ? "in a moment" : "just now";
  if (s < 60) v = `${s}s`;
  else if (s < 3600) v = `${Math.floor(s / 60)}m`;
  else if (s < 86400) v = `${Math.floor(s / 3600)}h`;
  else v = `${Math.floor(s / 86400)}d`;
  return future ? `in ${v}` : `${v} ago`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || Number.isNaN(ratio)) return "—";
  return `${(ratio * 100).toFixed(1)}%`;
}

export function formatCount(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("en-US");
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** First 8 characters of a UUID, for dense tables. */
export function shortId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id;
}
