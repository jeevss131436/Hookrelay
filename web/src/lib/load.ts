import "server-only";

import { notFound } from "next/navigation";

import { ApiError, type SerializedApiError } from "@/lib/api/errors";
import { ConfigError } from "@/lib/env";

export type Loaded<T> = { ok: true; data: T } | { ok: false; error: SerializedApiError };

/**
 * Runs an API call for a page. API failures become a value the page renders
 * as an ErrorState (with "Try again"), instead of a thrown error whose message
 * Next.js would redact in production. A 404 renders the not-found page.
 */
export async function load<T>(fn: () => Promise<T>, opts: { notFoundOn404?: boolean } = {}): Promise<Loaded<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof ApiError) {
      if (opts.notFoundOn404 && e.status === 404) notFound();
      return { ok: false, error: e.toJSON() };
    }
    if (e instanceof ConfigError) {
      return { ok: false, error: { status: 0, code: "not_configured", message: e.message } };
    }
    throw e;
  }
}
