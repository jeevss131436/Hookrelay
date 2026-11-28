// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { NotFoundError, client, navigation, page, renderPage, resetHarness } from "@/test/page-harness";

vi.mock("@/lib/api/client", () => ({ api: () => client }));
vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
  usePathname: () => "/events",
  useSearchParams: () => navigation.params,
  notFound: () => {
    throw new NotFoundError();
  },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const EventsPage = (await import("./page")).default;
const EventPage = (await import("./[id]/page")).default;

const EV = "912c8f2f-d90c-41b7-87df-7e80f463c95a";
const EV2 = "a12c8f2f-d90c-41b7-87df-7e80f463c95b";

const summary = (id: string, type: string) => ({
  id,
  event_type: type,
  idempotency_key: type === "order.paid" ? "order-1001" : null,
  payload_size: 37,
  created_at: "2026-11-28T10:00:00Z",
});

beforeEach(resetHarness);

describe("Events list", () => {
  it("lists events with links, types, keys and sizes", async () => {
    client.listEvents.mockResolvedValue({ data: [summary(EV, "order.paid"), summary(EV2, "user.created")], next_cursor: null });
    await renderPage(EventsPage, page());
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByRole("link", { name: EV.slice(0, 8) })).toHaveAttribute("href", `/events/${EV}`);
    expect(within(rows[0]).getByText("order-1001")).toBeInTheDocument();
    expect(within(rows[0]).getByText("37 B")).toBeInTheDocument();
  });

  it("forwards filters and the page cursor to the API", async () => {
    client.listEvents.mockResolvedValue({ data: [summary(EV, "order.paid")], next_cursor: "NEXT" });
    await renderPage(
      EventsPage,
      page({}, { event_type: "order.paid", created_after: "2026-11-01T00:00:00Z", cursor: "CUR", prev: "~" }),
    );
    expect(client.listEvents).toHaveBeenCalledWith({
      limit: 25,
      cursor: "CUR",
      event_type: "order.paid",
      created_after: "2026-11-01T00:00:00.000Z",
      created_before: undefined,
    });
    expect(screen.getByRole("link", { name: /older/i })).toHaveAttribute(
      "href",
      expect.stringContaining("cursor=NEXT"),
    );
    expect(screen.getByRole("link", { name: /newer/i })).toHaveAttribute("href", "/events?event_type=order.paid&created_after=2026-11-01T00%3A00%3A00Z");
    expect(screen.getByText("Page 2")).toBeInTheDocument();
  });

  it("explains empty results differently with and without filters", async () => {
    client.listEvents.mockResolvedValue({ data: [], next_cursor: null });
    await renderPage(EventsPage, page());
    expect(screen.getByText("No events yet")).toBeInTheDocument();
    resetHarness();
    client.listEvents.mockResolvedValue({ data: [], next_cursor: null });
    await renderPage(EventsPage, page({}, { event_type: "nope" }));
    expect(screen.getAllByText("No events match these filters").length).toBeGreaterThan(0);
  });

  it("shows API errors with a retry action instead of crashing", async () => {
    client.listEvents.mockRejectedValue(new ApiError(0, "api_unreachable", "Could not reach the HookRelay API.", undefined, "dash-1"));
    await renderPage(EventsPage, page());
    expect(screen.getByRole("alert")).toHaveTextContent(/Could not reach the HookRelay API/);
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });
});

describe("Event detail", () => {
  const detail = {
    id: EV,
    event_type: "order.paid",
    idempotency_key: null,
    created_at: "2026-11-28T10:00:00Z",
    deliveries_truncated: true,
    payloadRaw: '{"order_id": 1001,  "note":"<b>bold</b>"}',
    deliveries: [
      {
        id: "5f1ef97d-8709-4b68-b219-f34ae35de20a",
        endpoint_id: "03b5e05c-f9f7-4ecf-a61c-65130ab8dfe9",
        endpoint_url: "https://example.com/webhooks",
        status: "dead",
        attempt_count: 10,
        last_status_code: 503,
        created_at: "2026-11-28T10:00:00Z",
        updated_at: "2026-11-28T11:00:00Z",
        completed_at: "2026-11-28T11:00:00Z",
      },
    ],
  };

  it("shows the exact payload and each delivery's status", async () => {
    client.getEvent.mockResolvedValue(detail);
    const { container } = await renderPage(EventPage, page({ id: EV }));
    expect(screen.getByRole("heading", { name: "order.paid" })).toBeInTheDocument();
    expect(screen.getByText("Dead")).toBeInTheDocument();
    expect(screen.getByText("503")).toBeInTheDocument();
    expect(screen.getByText(/Showing the first 100/)).toBeInTheDocument();
    expect(container.querySelector("b")).toBeNull(); // payload HTML stays text
    expect(screen.getByTestId("json-formatted").textContent).toContain('"<b>bold</b>"');
  });

  it("404s for malformed IDs without calling the API, and for unknown IDs", async () => {
    await expect(EventPage(page({ id: "not-a-uuid" }))).rejects.toBeInstanceOf(NotFoundError);
    expect(client.getEvent).not.toHaveBeenCalled();
    client.getEvent.mockRejectedValue(new ApiError(404, "not_found", "event not found"));
    await expect(EventPage(page({ id: EV }))).rejects.toBeInstanceOf(NotFoundError);
  });
});
