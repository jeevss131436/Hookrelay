import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formatInterval, startPolling, type PollDocument } from "./poll";
import { RANGES, type RangeKey } from "./ranges";

/** A document whose visibility the test controls. */
function fakeDocument(initial: DocumentVisibilityState = "visible") {
  const listeners = new Set<() => void>();
  const doc = {
    visibilityState: initial,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  return {
    doc: doc as unknown as PollDocument,
    listeners,
    set(state: DocumentVisibilityState) {
      doc.visibilityState = state;
      for (const fn of [...listeners]) fn();
    },
  };
}

function poll(intervalMs: number, opts: { busy?: () => boolean; visibility?: DocumentVisibilityState } = {}) {
  const f = fakeDocument(opts.visibility);
  const refresh = vi.fn();
  const stop = startPolling({ intervalMs, refresh, isBusy: opts.busy ?? (() => false), doc: f.doc, now: Date.now });
  return { ...f, refresh, stop };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("range refresh intervals", () => {
  it("refreshes longer ranges less often", () => {
    expect(RANGES["1h"].refreshMs).toBe(10_000);
    expect(RANGES["24h"].refreshMs).toBe(15_000);
    expect(RANGES["7d"].refreshMs).toBe(60_000);
    expect(RANGES["30d"].refreshMs).toBe(120_000);
    const keys = Object.keys(RANGES) as RangeKey[];
    for (let i = 1; i < keys.length; i++) {
      expect(RANGES[keys[i]].refreshMs).toBeGreaterThan(RANGES[keys[i - 1]].refreshMs);
    }
  });

  it.each(Object.keys(RANGES) as RangeKey[])("polls the %s range exactly at its interval", (key) => {
    const ms = RANGES[key].refreshMs;
    const p = poll(ms);
    vi.advanceTimersByTime(ms - 1);
    expect(p.refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(p.refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(ms * 3);
    expect(p.refresh).toHaveBeenCalledTimes(4);
    p.stop();
  });

  it("formats intervals for the tooltip", () => {
    expect(formatInterval(10_000)).toBe("10 s");
    expect(formatInterval(60_000)).toBe("1 min");
    expect(formatInterval(120_000)).toBe("2 min");
  });
});

describe("startPolling", () => {
  it("never starts a refresh while the previous one is pending", () => {
    let busy = false;
    const p = poll(1000, { busy: () => busy });
    vi.advanceTimersByTime(1000);
    expect(p.refresh).toHaveBeenCalledTimes(1);
    busy = true; // the refresh is still in flight
    vi.advanceTimersByTime(5000);
    expect(p.refresh).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1); // still scheduled, just skipping
    busy = false;
    vi.advanceTimersByTime(1000);
    expect(p.refresh).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it("schedules nothing while the tab is hidden", () => {
    const p = poll(1000);
    p.set("hidden");
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(p.refresh).not.toHaveBeenCalled();
    p.stop();
  });

  it("starts paused when the tab is hidden at mount", () => {
    const p = poll(1000, { visibility: "hidden" });
    vi.advanceTimersByTime(10_000);
    expect(p.refresh).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    p.stop();
  });

  it("refreshes at once on return when the data is stale", () => {
    const p = poll(10_000);
    p.set("hidden");
    vi.advanceTimersByTime(30_000);
    p.set("visible");
    expect(p.refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000); // and resumes the normal cadence
    expect(p.refresh).toHaveBeenCalledTimes(2);
    p.stop();
  });

  it("waits out the rest of the interval on a quick return (no extra request)", () => {
    const p = poll(120_000);
    vi.advanceTimersByTime(20_000);
    p.set("hidden");
    vi.advanceTimersByTime(10_000);
    p.set("visible"); // data is 30 s old: not stale for a 2 min interval
    expect(p.refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(89_999);
    expect(p.refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(p.refresh).toHaveBeenCalledTimes(1);
    p.stop();
  });

  it("rapid tab switching does not multiply requests", () => {
    const p = poll(15_000);
    for (let i = 0; i < 20; i++) {
      p.set("hidden");
      vi.advanceTimersByTime(100);
      p.set("visible");
    }
    expect(p.refresh).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    p.stop();
  });

  it("stop() clears the timer and the listener; late events do nothing", () => {
    const p = poll(1000);
    p.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(p.listeners.size).toBe(0);
    p.set("hidden");
    p.set("visible");
    vi.advanceTimersByTime(10_000);
    expect(p.refresh).not.toHaveBeenCalled();
  });
});
