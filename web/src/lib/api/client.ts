import "server-only";

import { readServerConfig } from "@/lib/env";
import { extractRawMember } from "@/lib/json/raw-value";

import { ApiError } from "./errors";
import type {
  Attempt,
  CreatedEndpoint,
  Delivery,
  DeliveryDetail,
  Endpoint,
  EndpointInput,
  EndpointPatch,
  EventDetail,
  EventSummary,
  ListDeliveriesQuery,
  ListEventsQuery,
  Page,
  Readiness,
  Stats,
} from "./types";

/**
 * Server-side client for the HookRelay REST API (docs/API.md).
 *
 * "server-only": importing this from a Client Component fails the build, so
 * the API key can never be bundled for the browser. Every call is made from
 * Server Components or Server Actions.
 */

export type ApiClientConfig = {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

type Query = Record<string, string | number | string[] | undefined | null>;

const DEFAULT_TIMEOUT_MS = 10_000;

function requestId(): string {
  return "dash-" + crypto.randomUUID().replace(/-/g, "").slice(0, 24);
}

function buildUrl(baseUrl: string, path: string, query?: Query): string {
  const url = new URL(baseUrl + path);
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) {
      if (v.length > 0) url.searchParams.set(k, v.join(","));
    } else {
      url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

const id = (s: string) => encodeURIComponent(s);

export function createApiClient(config: ApiClientConfig) {
  const doFetch = config.fetch ?? fetch;
  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function send(method: string, path: string, opts: { query?: Query; body?: unknown; auth?: boolean } = {}) {
    const rid = requestId();
    const headers: Record<string, string> = { Accept: "application/json", "X-Request-Id": rid };
    if (opts.auth !== false) headers.Authorization = `Bearer ${config.apiKey}`;
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";

    let res: Response;
    try {
      res = await doFetch(buildUrl(config.baseUrl, path, opts.query), {
        method,
        headers,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        cache: "no-store",
        // Never follow redirects: that could carry the key to another host.
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const timedOut = e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError");
      throw timedOut
        ? new ApiError(0, "api_timeout", "The HookRelay API did not respond in time.", undefined, rid)
        : new ApiError(0, "api_unreachable", "Could not reach the HookRelay API.", undefined, rid);
    }
    const serverRid = res.headers.get("x-request-id") ?? rid;
    if (!res.ok) throw await toApiError(res, serverRid);
    return { res, requestId: serverRid };
  }

  async function json<T>(method: string, path: string, opts?: { query?: Query; body?: unknown }): Promise<T> {
    const { res, requestId: rid } = await send(method, path, opts);
    try {
      return (await res.json()) as T;
    } catch {
      throw new ApiError(res.status, "invalid_response", "The HookRelay API returned an unreadable response.", undefined, rid);
    }
  }

  return {
    // ---- endpoints ----
    listEndpoints: (q: { limit?: number; cursor?: string } = {}) => json<Page<Endpoint>>("GET", "/v1/endpoints", { query: q }),
    getEndpoint: (endpointId: string) => json<Endpoint>("GET", `/v1/endpoints/${id(endpointId)}`),
    createEndpoint: (input: EndpointInput) => json<CreatedEndpoint>("POST", "/v1/endpoints", { body: input }),
    updateEndpoint: (endpointId: string, patch: EndpointPatch) =>
      json<Endpoint>("PATCH", `/v1/endpoints/${id(endpointId)}`, { body: patch }),
    deleteEndpoint: async (endpointId: string) => {
      await send("DELETE", `/v1/endpoints/${id(endpointId)}`);
    },
    getEndpointSecret: async (endpointId: string) =>
      (await json<{ secret: string }>("GET", `/v1/endpoints/${id(endpointId)}/secret`)).secret,

    // ---- events ----
    listEvents: (q: ListEventsQuery = {}) => json<Page<EventSummary>>("GET", "/v1/events", { query: q }),
    getEvent: async (eventId: string): Promise<EventDetail> => {
      const { res, requestId: rid } = await send("GET", `/v1/events/${id(eventId)}`);
      const text = await res.text();
      let parsed: Omit<EventDetail, "payloadRaw"> & { payload?: unknown };
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new ApiError(res.status, "invalid_response", "The HookRelay API returned an unreadable response.", undefined, rid);
      }
      const { payload, ...rest } = parsed;
      // The API embeds the stored bytes verbatim; keep them exactly.
      const payloadRaw = extractRawMember(text, "payload") ?? JSON.stringify(payload ?? null);
      return { ...rest, payloadRaw };
    },

    // ---- deliveries ----
    listDeliveries: (q: ListDeliveriesQuery = {}) => json<Page<Delivery>>("GET", "/v1/deliveries", { query: q }),
    getDelivery: (deliveryId: string) => json<DeliveryDetail>("GET", `/v1/deliveries/${id(deliveryId)}`),
    listAttempts: (deliveryId: string, q: { limit?: number; cursor?: string } = {}) =>
      json<Page<Attempt>>("GET", `/v1/deliveries/${id(deliveryId)}/attempts`, { query: q }),
    retryDelivery: (deliveryId: string) => json<DeliveryDetail>("POST", `/v1/deliveries/${id(deliveryId)}/retry`),

    // ---- stats & health ----
    getStats: (q: { from?: string; to?: string } = {}) => json<Stats>("GET", "/v1/stats", { query: q }),
    /** GET /readyz (unauthenticated). 503 still carries the per-check body. */
    readiness: async (): Promise<Readiness> => {
      try {
        const { res } = await send("GET", "/readyz", { auth: false });
        return (await res.json()) as Readiness;
      } catch (e) {
        if (e instanceof ApiError && e.status === 503 && e.details) {
          return { status: "unavailable", checks: e.details };
        }
        throw e;
      }
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

async function toApiError(res: Response, rid: string): Promise<ApiError> {
  const text = await res.text().catch(() => "");
  try {
    const body = JSON.parse(text) as {
      error?: { code?: unknown; message?: unknown; details?: unknown };
      status?: unknown;
      checks?: unknown;
    };
    if (body.error && typeof body.error.code === "string" && typeof body.error.message === "string") {
      const details =
        body.error.details && typeof body.error.details === "object" ? (body.error.details as Record<string, string>) : undefined;
      return new ApiError(res.status, body.error.code, body.error.message, details, rid);
    }
    // /readyz 503: {"status":"unavailable","checks":{...}}
    if (body.status === "unavailable" && body.checks && typeof body.checks === "object") {
      return new ApiError(res.status, "unavailable", "Service unavailable", body.checks as Record<string, string>, rid);
    }
  } catch {
    // not JSON (e.g. a proxy's HTML error page): fall through
  }
  return new ApiError(res.status, `http_${res.status}`, `The HookRelay API returned HTTP ${res.status}.`, undefined, rid);
}

let defaultClient: { key: string; client: ApiClient } | null = null;

/** The client configured from the environment (throws ConfigError if unset). */
export function api(): ApiClient {
  const cfg = readServerConfig();
  const key = cfg.apiUrl + "\u0000" + cfg.apiKey;
  if (!defaultClient || defaultClient.key !== key) {
    defaultClient = { key, client: createApiClient({ baseUrl: cfg.apiUrl, apiKey: cfg.apiKey }) };
  }
  return defaultClient.client;
}
