import { describe, expect, it, vi } from "vitest";

import { createApiClient } from "./client";
import { ApiError, describeApiError } from "./errors";

const KEY = "hr_" + "k".repeat(43);

type Call = { url: URL; init: RequestInit };

function mockFetch(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const f = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: new URL(String(input)), init: init ?? {} };
    calls.push(call);
    return handler(call);
  });
  return { fetch: f as unknown as typeof fetch, calls };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

function client(fetchImpl: typeof fetch) {
  return createApiClient({ baseUrl: "http://api.test:8080", apiKey: KEY, fetch: fetchImpl, timeoutMs: 200 });
}

describe("API client requests", () => {
  it("authenticates with the bearer key, never caches, never follows redirects", async () => {
    const m = mockFetch(() => json(200, { data: [], next_cursor: null }));
    await client(m.fetch).listEndpoints();
    const { url, init } = m.calls[0];
    expect(url.toString()).toBe("http://api.test:8080/v1/endpoints");
    const h = init.headers as Record<string, string>;
    expect(h.Authorization).toBe(`Bearer ${KEY}`);
    expect(h["X-Request-Id"]).toMatch(/^dash-[0-9a-f]{24}$/);
    expect(init.cache).toBe("no-store");
    expect(init.redirect).toBe("error");
  });

  it("encodes list filters: comma-joined statuses, skips empty values", async () => {
    const m = mockFetch(() => json(200, { data: [], next_cursor: null }));
    await client(m.fetch).listDeliveries({
      status: ["dead", "scheduled"],
      endpoint_id: "e1",
      event_type: "",
      cursor: "abc+/=",
      created_after: "2026-11-01T00:00:00.000Z",
      limit: 25,
    });
    const q = m.calls[0].url.searchParams;
    expect(q.get("status")).toBe("dead,scheduled");
    expect(q.get("endpoint_id")).toBe("e1");
    expect(q.has("event_type")).toBe(false);
    expect(q.get("cursor")).toBe("abc+/=");
    expect(q.get("created_after")).toBe("2026-11-01T00:00:00.000Z");
    expect(q.get("limit")).toBe("25");
  });

  it("escapes IDs in paths so they cannot change the route", async () => {
    const m = mockFetch(() => json(200, {}));
    await client(m.fetch).getDelivery("../endpoints/x?y");
    expect(m.calls[0].url.pathname).toBe("/v1/deliveries/..%2Fendpoints%2Fx%3Fy");
  });

  it("sends JSON bodies for mutations", async () => {
    const m = mockFetch(() => json(201, { id: "e1", secret: "whsec_x" }));
    await client(m.fetch).createEndpoint({ url: "https://example.com/h", event_types: ["a.b"] });
    const { init } = m.calls[0];
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({ url: "https://example.com/h", event_types: ["a.b"] });
  });

  it("retries a delivery with POST and returns the new state", async () => {
    const m = mockFetch(() => json(202, { id: "d1", status: "pending", retryable: false }));
    const d = await client(m.fetch).retryDelivery("d1");
    expect(m.calls[0].init.method).toBe("POST");
    expect(m.calls[0].url.pathname).toBe("/v1/deliveries/d1/retry");
    expect(d.status).toBe("pending");
  });

  it("deletes without expecting a body (204)", async () => {
    const m = mockFetch(() => new Response(null, { status: 204 }));
    await expect(client(m.fetch).deleteEndpoint("e1")).resolves.toBeUndefined();
  });

  it("calls /readyz without the API key and accepts a 503 body", async () => {
    const m = mockFetch(() => json(503, { status: "unavailable", checks: { postgres: "ok", redis: "unavailable" } }));
    const r = await client(m.fetch).readiness();
    expect((m.calls[0].init.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(r).toEqual({ status: "unavailable", checks: { postgres: "ok", redis: "unavailable" } });
  });
});

describe("API client errors", () => {
  it("turns the error envelope into an ApiError with code, details and request id", async () => {
    const m = mockFetch(() =>
      json(
        422,
        { error: { code: "validation_failed", message: "request has invalid fields", details: { url: "bad" } } },
        { "X-Request-Id": "req-123" },
      ),
    );
    const err = await client(m.fetch).createEndpoint({ url: "x" }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, code: "validation_failed", details: { url: "bad" }, requestId: "req-123" });
  });

  it("maps 409 retry refusals", async () => {
    const m = mockFetch(() =>
      json(409, { error: { code: "delivery_not_retryable", message: 'delivery cannot be retried: status is "pending"' } }),
    );
    const err = (await client(m.fetch).retryDelivery("d1").catch((e) => e)) as ApiError;
    expect(err.status).toBe(409);
    expect(err.code).toBe("delivery_not_retryable");
  });

  it("handles non-JSON error pages", async () => {
    const m = mockFetch(() => new Response("<html>Bad Gateway</html>", { status: 502 }));
    const err = (await client(m.fetch).listEvents().catch((e) => e)) as ApiError;
    expect(err).toMatchObject({ status: 502, code: "http_502" });
    expect(err.message).not.toContain("<html>");
  });

  it("reports network failures without leaking the URL or key", async () => {
    const f = vi.fn(async () => {
      throw new TypeError(`fetch failed: connect ECONNREFUSED http://api.test:8080 ${KEY}`);
    }) as unknown as typeof fetch;
    const err = (await client(f).listEvents().catch((e) => e)) as ApiError;
    expect(err.code).toBe("api_unreachable");
    expect(err.status).toBe(0);
    expect(JSON.stringify(err.toJSON())).not.toContain(KEY);
    expect(JSON.stringify(err.toJSON())).not.toContain("api.test");
  });

  it("times out slow responses", async () => {
    const f = vi.fn(
      (_: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason))),
    ) as unknown as typeof fetch;
    const err = (await client(f).listEvents().catch((e) => e)) as ApiError;
    expect(err.code).toBe("api_timeout");
  });

  it("describes well-known errors in operator terms", () => {
    expect(describeApiError({ status: 401, code: "unauthorized", message: "x" })).toMatch(/HOOKRELAY_API_KEY/);
    expect(describeApiError({ status: 409, code: "endpoint_inactive", message: "endpoint off" })).toBe("endpoint off");
  });
});

describe("getEvent", () => {
  it("keeps the payload's exact stored bytes", async () => {
    const payload = '{"order_id": 12345678901234567890,  "note":"<b>&\\u003c"}';
    const body = `{"id":"ev1","event_type":"order.paid","idempotency_key":null,"created_at":"2026-11-28T00:00:00Z","deliveries":[],"deliveries_truncated":false,"payload":${payload}}\n`;
    const m = mockFetch(() => new Response(body, { status: 200 }));
    const ev = await client(m.fetch).getEvent("ev1");
    expect(ev.payloadRaw).toBe(payload);
    expect(ev).not.toHaveProperty("payload");
    expect(ev.event_type).toBe("order.paid");
  });
});
