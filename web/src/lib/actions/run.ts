import "server-only";

import { ApiError, type ActionResult } from "@/lib/api/errors";
import { requireSession } from "@/lib/auth/dal";
import { ConfigError } from "@/lib/env";

export class InvalidInputError extends Error {
  constructor(public readonly details: Record<string, string>) {
    super("request has invalid fields");
  }
}

/**
 * Wraps a mutating server action: checks the session (actions are reachable
 * by POST from anywhere, so the check cannot rely on the page or proxy) and
 * converts API errors into a serializable result.
 *
 * Actions do not call refresh() from next/cache. In production builds of
 * Next.js 16.4 a refresh() inside an action made the client router navigate
 * to a previously visited route (/login) after applying the response. The
 * calling component refreshes instead with router.refresh(), the same
 * mechanism the polling uses.
 */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  await requireSession();
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, error: e.toJSON() };
    if (e instanceof InvalidInputError) {
      return { ok: false, error: { status: 422, code: "validation_failed", message: e.message, details: e.details } };
    }
    if (e instanceof ConfigError) return { ok: false, error: { status: 0, code: "not_configured", message: e.message } };
    throw e;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Server actions receive untrusted arguments: IDs must be UUIDs. */
export function assertId(id: unknown): string {
  if (typeof id !== "string" || !UUID.test(id)) {
    throw new ApiError(404, "not_found", "not found");
  }
  return id;
}
