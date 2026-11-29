import { SESSION_TTL_SECONDS } from "./session";

/**
 * Session cookie settings.
 *
 * - HttpOnly: scripts can never read the session.
 * - Secure in production, under the "__Host-" prefix (forces Secure, Path=/
 *   and no Domain, so subdomains cannot set or read it). Plain-HTTP local
 *   development uses an unprefixed, non-Secure cookie.
 * - SameSite=Lax: the cookie is not sent on cross-site POSTs (server actions
 *   additionally check Origin against Host), but following a link into the
 *   dashboard from elsewhere still works. Strict would bounce every inbound
 *   link to the sign-in page.
 */
export function sessionCookieName(production = process.env.NODE_ENV === "production"): string {
  return production ? "__Host-hr_session" : "hr_session";
}

export type SessionCookieOptions = {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
};

export function sessionCookieOptions(production = process.env.NODE_ENV === "production"): SessionCookieOptions {
  return { httpOnly: true, secure: production, sameSite: "lax", path: "/", maxAge: SESSION_TTL_SECONDS };
}

/**
 * Where to go after signing in. Only same-origin absolute paths are allowed
 * (no "//evil.com", "/\\evil.com" or "https://…"): an open redirect on the
 * sign-in page would make phishing trivial.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || next.length > 2000) return "/";
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\\]/.test(next)) return "/";
  if (next === "/login" || next.startsWith("/login?") || next.startsWith("/login/")) return "/";
  try {
    const u = new URL(next, "http://dashboard.invalid");
    if (u.origin !== "http://dashboard.invalid") return "/";
    return u.pathname + u.search;
  } catch {
    return "/";
  }
}
