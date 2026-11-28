import type { EndpointInput } from "@/lib/api/types";

/** Endpoint form state, as the browser sends it to the server actions. */
export type EndpointFormValues = {
  url: string;
  description: string;
  eventTypes: string;
  enabled: boolean;
};

const EVENT_TYPE = /^[a-zA-Z0-9._-]{1,100}$/;

/** "a.b, c.d\ne.f" -> ["a.b", "c.d", "e.f"] (deduplicated, order kept). */
export function parseEventTypes(raw: string): string[] {
  return [...new Set(raw.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))];
}

export type ParsedEndpoint = { ok: true; input: EndpointInput } | { ok: false; details: Record<string, string> };

/**
 * Shape checks on untrusted action arguments before they are forwarded. The
 * API does the real validation (URL rules, SSRF, limits) and its 422 details
 * are shown next to the fields.
 */
export function parseEndpointValues(values: unknown): ParsedEndpoint {
  const v = (values ?? {}) as Partial<Record<keyof EndpointFormValues, unknown>>;
  const details: Record<string, string> = {};
  const url = typeof v.url === "string" ? v.url.trim() : "";
  const description = typeof v.description === "string" ? v.description : "";
  const eventTypes = typeof v.eventTypes === "string" ? parseEventTypes(v.eventTypes) : [];

  if (!url) details.url = "URL is required";
  else if (url.length > 2048) details.url = "URL must be at most 2048 characters";
  if (description.length > 1024) details.description = "Description must be at most 1024 characters";
  if (eventTypes.length > 50) details.event_types = "At most 50 event types";
  const bad = eventTypes.find((t) => !EVENT_TYPE.test(t));
  if (bad) details.event_types = `"${bad.slice(0, 40)}" is not a valid event type (a-z A-Z 0-9 . _ -)`;

  if (Object.keys(details).length > 0) return { ok: false, details };
  return { ok: true, input: { url, description, event_types: eventTypes, enabled: v.enabled !== false } };
}
