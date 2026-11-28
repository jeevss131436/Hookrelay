// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import type { Attempt, Delivery, DeliveryDetail } from "@/lib/api/types";
import { NotFoundError, client, navigation, page, renderPage, resetHarness } from "@/test/page-harness";

const toast = { success: vi.fn(), error: vi.fn() };
const session = { valid: true };

vi.mock("@/lib/api/client", () => ({ api: () => ({ ...client, retryDelivery: retryApi }) }));
const retryApi = vi.fn();
vi.mock("next/cache", () => ({ refresh: vi.fn() }));
vi.mock("@/lib/auth/dal", () => ({
  requireSession: async () => {
    if (!session.valid) throw new Error("NEXT_REDIRECT /login");
    return {};
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
  usePathname: () => "/deliveries",
  useSearchParams: () => navigation.params,
  notFound: () => {
    throw new NotFoundError();
  },
}));
vi.mock("sonner", () => ({ toast }));

const DeliveriesPage = (await import("./page")).default;
const DeliveryPage = (await import("./[id]/page")).default;
const { retryDeliveryAction } = await import("./actions");
const { formatGap } = await import("@/components/deliveries/attempt-timeline");
const { StatusFilter, DebouncedTextFilter } = await import("@/components/filters/filters");

const DL = "5f1ef97d-8709-4b68-b219-f34ae35de20a";
const EP = "03b5e05c-f9f7-4ecf-a61c-65130ab8dfe9";
const EV = "912c8f2f-d90c-41b7-87df-7e80f463c95a";

const delivery = (over: Partial<Delivery> = {}): Delivery => ({
  id: DL,
  event_id: EV,
  event_type: "order.paid",
  endpoint_id: EP,
  status: "dead",
  attempt_count: 3,
  max_attempts: 3,
  next_attempt_at: null,
  last_status_code: 503,
  last_error: "HTTP 503",
  created_at: "2026-11-28T10:00:00Z",
  updated_at: "2026-11-28T10:20:00Z",
  completed_at: "2026-11-28T10:20:00Z",
  ...over,
});

const detail = (over: Partial<DeliveryDetail> = {}): DeliveryDetail => ({
  ...delivery(),
  endpoint: { id: EP, url: "https://example.com/webhooks", enabled: true, deleted: false },
  retryable: true,
  ...over,
});

const attempt = (n: number, startedAt: string, over: Partial<Attempt> = {}): Attempt => ({
  attempt_number: n,
  started_at: startedAt,
  finished_at: new Date(new Date(startedAt).getTime() + 120).toISOString(),
  duration_ms: 120,
  succeeded: false,
  response_status: 503,
  response_body: "<html>upstream down</html>",
  error_kind: "http_status",
  error_message: "HTTP 503",
  ...over,
});

beforeEach(() => {
  resetHarness();
  retryApi.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  session.valid = true;
});

describe("Deliveries list", () => {
  it("forwards every filter to the API and shows endpoint URLs", async () => {
    client.listDeliveries.mockResolvedValue({ data: [delivery()], next_cursor: null });
    client.listEndpoints.mockResolvedValue({ data: [{ id: EP, url: "https://example.com/webhooks" }], next_cursor: null });
    await renderPage(
      DeliveriesPage,
      page({}, { status: "dead,scheduled", endpoint_id: EP, event_type: "order.paid", event_id: EV, created_before: "2026-11-29T00:00:00Z" }),
    );
    expect(client.listDeliveries).toHaveBeenCalledWith({
      limit: 25,
      cursor: undefined,
      status: ["dead", "scheduled"],
      endpoint_id: EP,
      event_id: EV,
      event_type: "order.paid",
      created_after: undefined,
      created_before: "2026-11-29T00:00:00.000Z",
    });
    const row = screen.getAllByRole("row")[1];
    expect(within(row).getByText("Dead")).toBeInTheDocument();
    expect(within(row).getByText("example.com/webhooks")).toBeInTheDocument();
    expect(within(row).getByText("503")).toBeInTheDocument();
    expect(screen.getByTitle("Remove event filter")).toHaveAttribute("href", expect.not.stringContaining("event_id"));
  });

  it("marks deliveries of deleted endpoints", async () => {
    client.listDeliveries.mockResolvedValue({ data: [delivery()], next_cursor: null });
    await renderPage(DeliveriesPage, page());
    expect(screen.getByText(`${EP.slice(0, 8)} (deleted)`)).toBeInTheDocument();
  });

  it("shows a filter-aware empty state", async () => {
    client.listDeliveries.mockResolvedValue({ data: [], next_cursor: null });
    await renderPage(DeliveriesPage, page({}, { status: "dead" }));
    expect(screen.getByText("No deliveries match these filters")).toBeInTheDocument();
  });
});

describe("Delivery detail", () => {
  it("shows attempts newest first with the retry backoff between them", async () => {
    client.getDelivery.mockResolvedValue(detail());
    client.listAttempts.mockResolvedValue({
      data: [
        attempt(1, "2026-11-28T10:00:00.000Z"),
        attempt(2, "2026-11-28T10:05:12.120Z"),
        attempt(3, "2026-11-28T10:20:00.000Z", { succeeded: false, response_status: null, response_body: null, error_kind: "timeout", error_message: "Client.Timeout exceeded" }),
      ],
      next_cursor: null,
    });
    await renderPage(DeliveryPage, page({ id: DL }));
    const items = screen.getAllByTestId(/^attempt-/);
    expect(items.map((i) => i.dataset.testid)).toEqual(["attempt-3", "attempt-2", "attempt-1"]);
    expect(within(items[1]).getByText("+5m 12s after #1")).toBeInTheDocument();
    expect(within(items[0]).getByText("Timed out")).toBeInTheDocument();
    // Response bodies are text, never HTML.
    expect(document.querySelector("html html")).toBeNull();
    expect(within(items[2]).getByText("<html>upstream down</html>")).toBeInTheDocument();
  });

  it("offers retry only when the API says the delivery is retryable", async () => {
    client.listAttempts.mockResolvedValue({ data: [], next_cursor: null });
    client.getDelivery.mockResolvedValue(detail({ retryable: true }));
    const first = await renderPage(DeliveryPage, page({ id: DL }));
    expect(screen.getByRole("button", { name: /retry delivery/i })).toBeInTheDocument();
    first.unmount();

    for (const d of [
      detail({ status: "succeeded", retryable: false }),
      detail({ status: "scheduled", retryable: false, next_attempt_at: "2026-11-28T11:00:00Z" }),
      detail({ retryable: false, endpoint: { id: EP, url: "https://x", enabled: false, deleted: false } }),
    ]) {
      client.getDelivery.mockResolvedValue(d);
      const r = await renderPage(DeliveryPage, page({ id: DL }));
      expect(screen.queryByRole("button", { name: /retry delivery/i })).toBeNull();
      r.unmount();
    }
  });

  it("explains why a dead delivery with a disabled endpoint can't be retried", async () => {
    client.listAttempts.mockResolvedValue({ data: [], next_cursor: null });
    client.getDelivery.mockResolvedValue(detail({ retryable: false, endpoint: { id: EP, url: "https://x", enabled: false, deleted: false } }));
    await renderPage(DeliveryPage, page({ id: DL }));
    expect(screen.getByText(/Re-enable the endpoint to retry it/)).toBeInTheDocument();
  });

  it("404s for malformed and unknown IDs", async () => {
    await expect(DeliveryPage(page({ id: "../x" }))).rejects.toBeInstanceOf(NotFoundError);
    client.getDelivery.mockRejectedValue(new ApiError(404, "not_found", "delivery not found"));
    client.listAttempts.mockRejectedValue(new ApiError(404, "not_found", "delivery not found"));
    await expect(DeliveryPage(page({ id: DL }))).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("manual retry", () => {
  it("action calls POST retry for an authenticated session", async () => {
    retryApi.mockResolvedValue(detail({ status: "pending", retryable: false, max_attempts: 4 }));
    expect(await retryDeliveryAction(DL)).toMatchObject({ ok: true, data: { status: "pending", max_attempts: 4 } });
    expect(retryApi).toHaveBeenCalledWith(DL);
  });

  it("action returns 409s as data and requires a session", async () => {
    retryApi.mockRejectedValue(new ApiError(409, "delivery_not_retryable", 'status is "pending"'));
    expect(await retryDeliveryAction(DL)).toMatchObject({ ok: false, error: { status: 409, code: "delivery_not_retryable" } });
    session.valid = false;
    await expect(retryDeliveryAction(DL)).rejects.toThrow(/login/);
    expect(retryApi).toHaveBeenCalledTimes(1);
  });

});

describe("filters", () => {
  it("toggles statuses in the URL and resets pagination", async () => {
    const user = userEvent.setup();
    navigation.params = new URLSearchParams("status=dead&cursor=C2&prev=~&endpoint_id=" + EP);
    render(<StatusFilter />);
    expect(screen.getByRole("button", { name: "Dead" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Scheduled" }));
    const url = navigation.replace.mock.calls[0][0] as string;
    const q = new URLSearchParams(url.split("?")[1]);
    expect(q.get("status")).toBe("scheduled,dead");
    expect(q.get("endpoint_id")).toBe(EP);
    expect(q.has("cursor")).toBe(false);
    expect(q.has("prev")).toBe(false);
  });

  it("debounces text filters and ignores invalid values", () => {
    vi.useFakeTimers();
    try {
      render(<DebouncedTextFilter name="event_type" label="Event type" pattern={/^[a-z.]+$/} />);
      const input = screen.getByLabelText("Event type");
      fireEvent.change(input, { target: { value: "order" } });
      fireEvent.change(input, { target: { value: "order.paid" } });
      act(() => vi.advanceTimersByTime(399));
      expect(navigation.replace).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1));
      expect(navigation.replace).toHaveBeenCalledTimes(1);
      expect(navigation.replace.mock.calls[0][0]).toBe("/deliveries?event_type=order.paid");

      fireEvent.change(input, { target: { value: "BAD TYPE" } });
      act(() => vi.advanceTimersByTime(1000));
      expect(navigation.replace).toHaveBeenCalledTimes(1);
      expect(input).toHaveAttribute("aria-invalid", "true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("formats backoff gaps", () => {
    expect(formatGap(312_000)).toBe("5m 12s");
    expect(formatGap(3_900_000)).toBe("1h 5m");
    expect(formatGap(450)).toBe("450 ms");
  });
});
