import { type NextRequest, NextResponse } from "next/server";

import { safeNextPath, sessionCookieName } from "@/lib/auth/cookie";
import { verifySessionToken } from "@/lib/auth/session";
import { tryReadServerConfig } from "@/lib/env";

/**
 * Optimistic access gate (Next.js 16 "proxy", formerly middleware): every
 * request without a valid session cookie is redirected to /login. This is a
 * convenience, not the security boundary: the dashboard layout, pages and
 * server actions check the session again (lib/auth/dal.ts).
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const config = tryReadServerConfig();
  const name = sessionCookieName();
  const token = request.cookies.get(name)?.value;
  const session = config && token ? await verifySessionToken(token, config) : null;

  if (pathname === "/login") {
    if (session) {
      return NextResponse.redirect(new URL(safeNextPath(request.nextUrl.searchParams.get("next")), request.url));
    }
    return NextResponse.next();
  }

  if (!session) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    const res = NextResponse.redirect(url);
    // Drop a stale or forged cookie so the browser stops sending it.
    if (token) res.cookies.set(name, "", { path: "/", maxAge: 0, httpOnly: true, secure: name.startsWith("__Host-"), sameSite: "lax" });
    return res;
  }
  return NextResponse.next();
}

export const config = {
  // Everything except Next's static assets and the public brand files.
  matcher: ["/((?!_next/static|_next/image|brand/|favicon.ico|robots.txt).*)"],
};
