/**
 * Visibility-aware polling with no overlap, used by <AutoRefresh>. Kept free of
 * React so every rule is unit-testable with fake timers.
 *
 * - The first refresh comes one interval after start (the page just rendered).
 * - A tick never starts a refresh while the previous one is still pending
 *   (isBusy); it just waits for the next tick.
 * - While the document is hidden nothing is scheduled at all.
 * - When the document becomes visible again, it refreshes at once only if the
 *   data is at least one interval old; otherwise it waits out the rest.
 * - stop() clears the timer and the listener; late callbacks do nothing.
 */
export type PollDocument = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

export type PollOptions = {
  intervalMs: number;
  refresh: () => void;
  /** True while a refresh is still in flight. */
  isBusy: () => boolean;
  doc?: PollDocument;
  now?: () => number;
};

export function startPolling({ intervalMs, refresh, isBusy, doc = document, now = Date.now }: PollOptions): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let last = now(); // the page's data was rendered just before polling started

  const visible = () => doc.visibilityState === "visible";

  const run = () => {
    if (isBusy()) return; // never overlap; the next tick tries again
    last = now();
    refresh();
  };

  const schedule = (delay: number) => {
    clearTimeout(timer);
    timer = setTimeout(tick, Math.max(0, delay));
  };

  function tick() {
    timer = undefined;
    if (stopped || !visible()) return; // hidden: paused until visible again
    run();
    schedule(intervalMs);
  }

  const onVisibility = () => {
    if (stopped) return;
    if (!visible()) {
      clearTimeout(timer);
      timer = undefined;
      return;
    }
    const age = now() - last;
    if (age >= intervalMs) {
      run();
      schedule(intervalMs);
    } else {
      schedule(intervalMs - age);
    }
  };

  if (visible()) schedule(intervalMs);
  doc.addEventListener("visibilitychange", onVisibility);

  return () => {
    stopped = true;
    clearTimeout(timer);
    timer = undefined;
    doc.removeEventListener("visibilitychange", onVisibility);
  };
}

/** "10 s", "1 min", "2 min": for the refresh indicator's tooltip. */
export function formatInterval(ms: number): string {
  return ms >= 60_000 && ms % 60_000 === 0 ? `${ms / 60_000} min` : `${Math.round(ms / 1000)} s`;
}
