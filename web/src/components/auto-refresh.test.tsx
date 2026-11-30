// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { RANGES } from "@/lib/ranges";

import { AutoRefresh } from "./auto-refresh";

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  router.refresh.mockClear();
  setVisibility("visible");
});
afterEach(() => vi.useRealTimers());

// Let React flush the transition so the next tick is not seen as pending.
async function tick(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
  });
}

describe("AutoRefresh", () => {
  it("polls at the interval it is given", async () => {
    render(<AutoRefresh intervalMs={RANGES["1h"].refreshMs} />);
    await tick(9_999);
    expect(router.refresh).not.toHaveBeenCalled();
    await tick(1);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("switching to a longer range restarts the schedule at the new interval", async () => {
    const { rerender } = render(<AutoRefresh intervalMs={RANGES["24h"].refreshMs} />);
    await tick(10_000);
    rerender(<AutoRefresh intervalMs={RANGES["30d"].refreshMs} />);
    await tick(15_000); // the old 15 s timer must be gone
    expect(router.refresh).not.toHaveBeenCalled();
    await tick(RANGES["30d"].refreshMs - 15_000);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("pauses while hidden and catches up when visible again", async () => {
    render(<AutoRefresh intervalMs={10_000} />);
    act(() => setVisibility("hidden"));
    await tick(60_000);
    expect(router.refresh).not.toHaveBeenCalled();
    act(() => setVisibility("visible"));
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("cleans up its timer and listener on unmount", async () => {
    const { unmount } = render(<AutoRefresh intervalMs={10_000} />);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    act(() => setVisibility("hidden"));
    act(() => setVisibility("visible"));
    await tick(60_000);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("describes the interval in its tooltip", () => {
    const { container } = render(<AutoRefresh intervalMs={RANGES["30d"].refreshMs} />);
    expect(container.firstElementChild?.getAttribute("title")).toBe("Refreshes every 2 min while this tab is visible");
  });
});
