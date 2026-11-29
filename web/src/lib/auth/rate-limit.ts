/**
 * Failed sign-in limiter: at most MAX_FAILURES failed attempts per client per
 * WINDOW_MS. In-memory, so it is per process; it slows down online guessing
 * against one instance, it is not a distributed lockout.
 */
export const MAX_FAILURES = 5;
export const WINDOW_MS = 15 * 60 * 1000;
const MAX_TRACKED = 10_000;

type Entry = { failures: number; resetAt: number };

export class LoginRateLimiter {
  private entries = new Map<string, Entry>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Milliseconds until the client may try again, or 0 if allowed now. */
  retryAfterMs(client: string): number {
    const e = this.entries.get(client);
    if (!e) return 0;
    const t = this.now();
    if (t >= e.resetAt) {
      this.entries.delete(client);
      return 0;
    }
    return e.failures >= MAX_FAILURES ? e.resetAt - t : 0;
  }

  recordFailure(client: string): void {
    const t = this.now();
    const e = this.entries.get(client);
    if (!e || t >= e.resetAt) {
      if (this.entries.size >= MAX_TRACKED) this.prune(t);
      this.entries.set(client, { failures: 1, resetAt: t + WINDOW_MS });
    } else {
      e.failures++;
    }
  }

  recordSuccess(client: string): void {
    this.entries.delete(client);
  }

  private prune(t: number) {
    for (const [k, e] of this.entries) if (t >= e.resetAt) this.entries.delete(k);
    if (this.entries.size >= MAX_TRACKED) this.entries.clear();
  }
}

/** Shared limiter for the sign-in action. */
export const loginLimiter = new LoginRateLimiter();

/** Best-effort client identifier from proxy headers (first X-Forwarded-For hop). */
export function clientKey(headers: Headers): string {
  const xff = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return xff || headers.get("x-real-ip")?.trim() || "unknown";
}
