import { describe, expect, it } from "vitest";

import { hasFilters, newerHref, olderHref, pageNumber, parseDeliveryQuery, parseEventQuery } from "./filters";
import { formatDateTime, formatDuration, formatPercent, formatRelative } from "./format";

const EP = "03b5e05c-f9f7-4ecf-a61c-65130ab8dfe9";

describe("filter parsing", () => {
  it("passes valid delivery filters through to the API query", () => {
    const q = parseDeliveryQuery({
      status: "dead,scheduled,dead",
      endpoint_id: EP,
      event_type: "order.paid",
      created_after: "2026-11-01T00:00:00Z",
      created_before: "2026-11-02T00:00:00+01:00",
      cursor: "MjAyNi0xMS0yN1Qw",
    });
    expect(q).toEqual({
      limit: 25,
      cursor: "MjAyNi0xMS0yN1Qw",
      status: ["dead", "scheduled"],
      endpoint_id: EP,
      event_id: undefined,
      event_type: "order.paid",
      created_after: "2026-11-01T00:00:00.000Z",
      created_before: "2026-11-01T23:00:00.000Z",
    });
    expect(hasFilters(q)).toBe(true);
  });

  it("drops values the API would reject instead of erroring", () => {
    const q = parseDeliveryQuery({
      status: "failed,bogus",
      endpoint_id: "not-a-uuid",
      event_type: "bad type!",
      created_after: "yesterday",
      cursor: "has spaces",
    });
    expect(q).toMatchObject({ status: undefined, endpoint_id: undefined, event_type: undefined, created_after: undefined, cursor: undefined });
    expect(hasFilters(q)).toBe(false);
  });

  it("drops an inverted date range", () => {
    const q = parseEventQuery({ created_after: "2026-11-02T00:00:00Z", created_before: "2026-11-01T00:00:00Z" });
    expect(q.created_after).toBeUndefined();
    expect(q.created_before).toBeUndefined();
  });

  it("takes the first value of repeated params", () => {
    expect(parseEventQuery({ event_type: ["a.b", "c.d"] }).event_type).toBe("a.b");
  });
});

describe("cursor pagination links", () => {
  it("walks forward and back through pages, keeping filters", () => {
    const p1 = { status: "dead" };
    const to2 = olderHref("/deliveries", p1, "C2")!;
    expect(to2).toBe("/deliveries?status=dead&cursor=C2&prev=%7E");
    const p2 = Object.fromEntries(new URLSearchParams(to2.split("?")[1]));
    expect(pageNumber(p2)).toBe(2);

    const to3 = olderHref("/deliveries", p2, "C3")!;
    const p3 = Object.fromEntries(new URLSearchParams(to3.split("?")[1]));
    expect(p3).toEqual({ status: "dead", cursor: "C3", prev: "~,C2" });
    expect(pageNumber(p3)).toBe(3);

    expect(newerHref("/deliveries", p3)).toBe("/deliveries?status=dead&cursor=C2&prev=%7E");
    expect(newerHref("/deliveries", p2)).toBe("/deliveries?status=dead");
    expect(newerHref("/deliveries", p1)).toBeNull();
  });

  it("has no older link on the last page", () => {
    expect(olderHref("/events", {}, null)).toBeNull();
  });

  it("offers a way back to the first page from a shared deep link", () => {
    expect(newerHref("/events", { cursor: "C9", event_type: "a" })).toBe("/events?event_type=a");
  });

  it("ignores tampered history entries", () => {
    expect(newerHref("/events", { cursor: "C3", prev: "~,<script>,C2" })).toBe("/events?cursor=C2&prev=%7E");
  });
});

describe("formatting", () => {
  it("formats timestamps in UTC", () => {
    expect(formatDateTime("2026-11-28T16:38:54.702433Z")).toBe("2026-11-28 16:38:54 UTC");
    expect(formatDateTime("2026-11-28T16:38:54.702Z", { ms: true })).toBe("2026-11-28 16:38:54.702 UTC");
    expect(formatDateTime(null)).toBe("—");
  });

  it("formats relative times both ways", () => {
    const now = new Date("2026-11-28T12:00:00Z");
    expect(formatRelative("2026-11-28T11:57:00Z", now)).toBe("3m ago");
    expect(formatRelative("2026-11-28T14:00:00Z", now)).toBe("in 2h");
    expect(formatRelative("2026-11-28T12:00:00Z", now)).toBe("just now");
  });

  it("formats durations, rates and nulls", () => {
    expect(formatDuration(126)).toBe("126 ms");
    expect(formatDuration(10000)).toBe("10.00 s");
    expect(formatPercent(0.98947)).toBe("98.9%");
    expect(formatPercent(null)).toBe("—");
  });
});
