/**
 * Errors from the HookRelay API, normalised. Safe to show: messages come from
 * the API's error envelope or are fixed strings; they never contain the API
 * key or the configured URL.
 */
export class ApiError extends Error {
  constructor(
    /** HTTP status, or 0 when no response arrived. */
    public readonly status: number,
    /** The API's error code (docs/API.md), or a dashboard code such as "api_unreachable". */
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, string>,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** Plain object for returning from server actions to the browser. */
  toJSON(): SerializedApiError {
    return { status: this.status, code: this.code, message: this.message, details: this.details, requestId: this.requestId };
  }
}

export type SerializedApiError = {
  status: number;
  code: string;
  message: string;
  details?: Record<string, string>;
  requestId?: string;
};

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

/** Result type for server actions: never throws to the client. */
export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: SerializedApiError };

/** User-facing text for an error, with friendlier wording for well-known codes. */
export function describeApiError(e: SerializedApiError): string {
  switch (e.code) {
    case "api_unreachable":
      return "Could not reach the HookRelay API. Check that it is running and HOOKRELAY_API_URL is correct.";
    case "api_timeout":
      return "The HookRelay API did not respond in time.";
    case "unauthorized":
      return "The HookRelay API rejected the dashboard's API key. Check HOOKRELAY_API_KEY.";
    default:
      return e.message;
  }
}
