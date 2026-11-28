import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";

const client = {
  createEndpoint: vi.fn(),
  updateEndpoint: vi.fn(),
  deleteEndpoint: vi.fn(),
  getEndpointSecret: vi.fn(),
};
const session = { valid: true };
const refresh = vi.fn();

vi.mock("@/lib/api/client", () => ({ api: () => client }));
vi.mock("next/cache", () => ({ refresh: () => refresh() }));
vi.mock("@/lib/auth/dal", () => ({
  requireSession: async () => {
    if (!session.valid) throw new Error("NEXT_REDIRECT /login");
    return { expiresAt: new Date() };
  },
}));

const actions = await import("./actions");
const { parseEndpointValues, parseEventTypes } = await import("@/lib/endpoint-input");

const EP = "03b5e05c-f9f7-4ecf-a61c-65130ab8dfe9";
const values = { url: " https://example.com/hook ", description: "d", eventTypes: "order.paid, order.paid\nuser.created", enabled: true };

beforeEach(() => {
  session.valid = true;
  for (const f of Object.values(client)) f.mockReset();
  refresh.mockReset();
});

describe("endpoint input parsing", () => {
  it("splits, trims and deduplicates event types", () => {
    expect(parseEventTypes(" a.b ,c.d\n\na.b ")).toEqual(["a.b", "c.d"]);
    expect(parseEventTypes("")).toEqual([]);
  });

  it("rejects malformed values with per-field details", () => {
    const r = parseEndpointValues({ url: "", description: "x".repeat(1025), eventTypes: "ok, bad type!" });
    expect(r).toEqual({
      ok: false,
      details: { url: "URL is required", description: expect.any(String), event_types: expect.stringContaining("not a valid event type") },
    });
  });

  it("treats non-string arguments from the wire as empty", () => {
    expect(parseEndpointValues({ url: 42, eventTypes: ["a"] }).ok).toBe(false);
    expect(parseEndpointValues(null).ok).toBe(false);
  });
});

describe("endpoint actions", () => {
  it("creates an endpoint, returns the one-time secret and refreshes", async () => {
    client.createEndpoint.mockResolvedValue({ id: EP, url: "https://example.com/hook", secret: "whsec_abc" });
    const res = await actions.createEndpointAction(values);
    expect(client.createEndpoint).toHaveBeenCalledWith({
      url: "https://example.com/hook",
      description: "d",
      event_types: ["order.paid", "user.created"],
      enabled: true,
    });
    expect(res).toEqual({ ok: true, data: expect.objectContaining({ secret: "whsec_abc" }) });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("returns validation errors without calling the API", async () => {
    const res = await actions.createEndpointAction({ ...values, url: "" });
    expect(res).toMatchObject({ ok: false, error: { code: "validation_failed", details: { url: "URL is required" } } });
    expect(client.createEndpoint).not.toHaveBeenCalled();
  });

  it("passes the API's 422 details through (e.g. SSRF rejection)", async () => {
    client.createEndpoint.mockRejectedValue(
      new ApiError(422, "validation_failed", "request has invalid fields", { url: "url points to a private or reserved address" }),
    );
    const res = await actions.createEndpointAction({ ...values, url: "http://10.0.0.1/" });
    expect(res).toMatchObject({ ok: false, error: { status: 422, details: { url: "url points to a private or reserved address" } } });
  });

  it("updates url, description and event types but not enabled", async () => {
    client.updateEndpoint.mockResolvedValue({ id: EP });
    await actions.updateEndpointAction(EP, { ...values, enabled: false });
    expect(client.updateEndpoint).toHaveBeenCalledWith(EP, {
      url: "https://example.com/hook",
      description: "d",
      event_types: ["order.paid", "user.created"],
    });
  });

  it("enables and disables", async () => {
    client.updateEndpoint.mockResolvedValue({ id: EP, enabled: false });
    await actions.setEndpointEnabledAction(EP, false);
    expect(client.updateEndpoint).toHaveBeenCalledWith(EP, { enabled: false });
  });

  it("deletes and maps a 404", async () => {
    client.deleteEndpoint.mockResolvedValueOnce(undefined);
    expect(await actions.deleteEndpointAction(EP)).toEqual({ ok: true, data: undefined });
    client.deleteEndpoint.mockRejectedValueOnce(new ApiError(404, "not_found", "endpoint not found"));
    expect(await actions.deleteEndpointAction(EP)).toMatchObject({ ok: false, error: { status: 404, code: "not_found" } });
  });

  it("refuses IDs that are not UUIDs before calling the API", async () => {
    const res = await actions.deleteEndpointAction("../../v1/endpoints");
    expect(res).toMatchObject({ ok: false, error: { status: 404 } });
    expect(client.deleteEndpoint).not.toHaveBeenCalled();
  });

  it("reveals the secret only to an authenticated caller, without refreshing page data", async () => {
    client.getEndpointSecret.mockResolvedValue("whsec_secret");
    expect(await actions.revealSecretAction(EP)).toEqual({ ok: true, data: { secret: "whsec_secret" } });
    expect(refresh).not.toHaveBeenCalled();

    session.valid = false;
    await expect(actions.revealSecretAction(EP)).rejects.toThrow(/login/);
    expect(client.getEndpointSecret).toHaveBeenCalledTimes(1);
  });

  it("requires a session for every mutation", async () => {
    session.valid = false;
    await expect(actions.createEndpointAction(values)).rejects.toThrow(/login/);
    await expect(actions.updateEndpointAction(EP, values)).rejects.toThrow(/login/);
    await expect(actions.setEndpointEnabledAction(EP, true)).rejects.toThrow(/login/);
    await expect(actions.deleteEndpointAction(EP)).rejects.toThrow(/login/);
    expect(Object.values(client).every((f) => f.mock.calls.length === 0)).toBe(true);
  });
});
