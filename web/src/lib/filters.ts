import type { DeliveryStatus, ListDeliveriesQuery, ListEventsQuery } from "@/lib/api/types";
import { isDeliveryStatus } from "@/lib/status";

/**
 * URL search params <-> API list queries, and cursor pagination links.
 *
 * Invalid values are dropped rather than forwarded: the API answers unknown or
 * malformed parameters with 400, and a hand-edited URL should degrade to "no
 * filter", not an error page.
 */

export type SearchParams = Record<string, string | string[] | undefined>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_TYPE = /^[a-zA-Z0-9._-]{1,100}$/;
const CURSOR = /^[A-Za-z0-9_-]{1,512}$/;
const FIRST_PAGE = "~";
const MAX_STACK = 50;

export const PAGE_SIZE = 25;

function one(sp: SearchParams, key: string): string | undefined {
  const v = sp[key];
  const s = Array.isArray(v) ? v[0] : v;
  return s === undefined || s === "" ? undefined : s;
}

function isoTime(s: string | undefined): string | undefined {
  if (!s) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function cursor(sp: SearchParams): string | undefined {
  const c = one(sp, "cursor");
  return c && CURSOR.test(c) ? c : undefined;
}

function timeRange(sp: SearchParams) {
  let after = isoTime(one(sp, "created_after"));
  let before = isoTime(one(sp, "created_before"));
  if (after && before && after >= before) {
    after = undefined;
    before = undefined;
  }
  return { created_after: after, created_before: before };
}

export function parseEventQuery(sp: SearchParams): ListEventsQuery {
  const eventType = one(sp, "event_type");
  return {
    limit: PAGE_SIZE,
    cursor: cursor(sp),
    event_type: eventType && EVENT_TYPE.test(eventType) ? eventType : undefined,
    ...timeRange(sp),
  };
}

export function parseStatuses(raw: string | undefined): DeliveryStatus[] {
  if (!raw) return [];
  return [...new Set(raw.split(",").map((s) => s.trim()))].filter(isDeliveryStatus);
}

export function parseDeliveryQuery(sp: SearchParams): ListDeliveriesQuery {
  const endpointId = one(sp, "endpoint_id");
  const eventId = one(sp, "event_id");
  const statuses = parseStatuses(one(sp, "status"));
  return {
    ...parseEventQuery(sp),
    status: statuses.length > 0 ? statuses : undefined,
    endpoint_id: endpointId && UUID.test(endpointId) ? endpointId : undefined,
    event_id: eventId && UUID.test(eventId) ? eventId : undefined,
  };
}

export function isUuid(s: string): boolean {
  return UUID.test(s);
}

/** True when any filter (not pagination) is active. */
export function hasFilters(q: ListDeliveriesQuery): boolean {
  return Boolean(q.event_type || q.created_after || q.created_before || q.status?.length || q.endpoint_id || q.event_id);
}

// ---- cursor pagination ----
//
// The API only pages forward (next_cursor). To also go back, the URL carries
// the stack of cursors that led to the current page in "prev" (comma
// separated; "~" stands for the first page, which has no cursor).

function stack(sp: SearchParams): string[] {
  const raw = one(sp, "prev");
  if (!raw) return [];
  return raw
    .split(",")
    .filter((c) => c === FIRST_PAGE || CURSOR.test(c))
    .slice(-MAX_STACK);
}

function withParams(path: string, sp: SearchParams, set: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (k in set) continue;
    const s = Array.isArray(v) ? v[0] : v;
    if (s !== undefined && s !== "") params.set(k, s);
  }
  for (const [k, v] of Object.entries(set)) if (v !== undefined) params.set(k, v);
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Link to the next (older) page, or null on the last page. */
export function olderHref(path: string, sp: SearchParams, nextCursor: string | null): string | null {
  if (!nextCursor) return null;
  const prev = [...stack(sp), cursor(sp) ?? FIRST_PAGE].slice(-MAX_STACK);
  return withParams(path, sp, { cursor: nextCursor, prev: prev.join(",") });
}

/** Link to the previous (newer) page, or null on the first page. */
export function newerHref(path: string, sp: SearchParams): string | null {
  const s = stack(sp);
  if (s.length === 0) {
    // Arrived on a later page without history (e.g. a shared link): go to the start.
    return cursor(sp) ? withParams(path, sp, { cursor: undefined, prev: undefined }) : null;
  }
  const back = s[s.length - 1];
  const rest = s.slice(0, -1);
  return withParams(path, sp, {
    cursor: back === FIRST_PAGE ? undefined : back,
    prev: rest.length > 0 ? rest.join(",") : undefined,
  });
}

/** Page number (1-based) implied by the stack, for display only. */
export function pageNumber(sp: SearchParams): number {
  return cursor(sp) ? stack(sp).length + 1 : 1;
}
