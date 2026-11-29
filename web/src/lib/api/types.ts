// Response shapes of the HookRelay REST API (docs/API.md). Timestamps are
// RFC 3339 strings; IDs are UUID strings.

export const DELIVERY_STATUSES = [
  "pending",
  "queued",
  "in_flight",
  "scheduled",
  "succeeded",
  "dead",
  "cancelled",
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export type Page<T> = { data: T[]; next_cursor: string | null };

export type Endpoint = {
  id: string;
  url: string;
  description: string;
  event_types: string[];
  enabled: boolean;
  created_at: string;
  updated_at: string;
};

/** POST /v1/endpoints: the endpoint plus its signing secret (returned once). */
export type CreatedEndpoint = Endpoint & { secret: string };

export type EndpointInput = {
  url: string;
  description?: string;
  event_types?: string[];
  enabled?: boolean;
};

export type EndpointPatch = Partial<EndpointInput>;

export type EventSummary = {
  id: string;
  event_type: string;
  idempotency_key: string | null;
  payload_size: number;
  created_at: string;
};

export type EventDelivery = {
  id: string;
  endpoint_id: string;
  endpoint_url: string;
  status: DeliveryStatus;
  attempt_count: number;
  last_status_code: number | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

export type EventDetail = {
  id: string;
  event_type: string;
  idempotency_key: string | null;
  created_at: string;
  deliveries: EventDelivery[];
  deliveries_truncated: boolean;
  /** The payload exactly as stored (and signed), as raw JSON text. */
  payloadRaw: string;
};

export type Delivery = {
  id: string;
  event_id: string;
  event_type: string;
  endpoint_id: string;
  status: DeliveryStatus;
  attempt_count: number;
  max_attempts: number;
  next_attempt_at: string | null;
  last_status_code: number | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

export type DeliveryDetail = Delivery & {
  endpoint: { id: string; url: string; enabled: boolean; deleted: boolean };
  retryable: boolean;
};

export type ErrorKind = "http_status" | "timeout" | "connection" | "dns" | "tls" | "ssrf_blocked" | "worker_lost";

export type Attempt = {
  attempt_number: number;
  started_at: string;
  finished_at: string;
  duration_ms: number;
  succeeded: boolean;
  response_status: number | null;
  response_body: string | null;
  error_kind: ErrorKind | null;
  error_message: string | null;
};

export type LatencyStats = { count: number; avg: number | null; p50: number | null; p95: number | null };

export type Stats = {
  from: string;
  to: string;
  events: { total: number };
  deliveries: Record<DeliveryStatus, number> & {
    total: number;
    success_rate: number | null;
    failure_rate: number | null;
  };
  attempts: { total: number; succeeded: number; failed: number; success_rate: number | null };
  latency_ms: { successful_attempts: LatencyStats; failed_attempts: LatencyStats };
};

export type Readiness = { status: "ok" | "unavailable"; checks?: Record<string, string> };

export type ListEventsQuery = {
  limit?: number;
  cursor?: string;
  event_type?: string;
  created_after?: string;
  created_before?: string;
};

export type ListDeliveriesQuery = ListEventsQuery & {
  status?: DeliveryStatus[];
  endpoint_id?: string;
  event_id?: string;
};
