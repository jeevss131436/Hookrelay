import { type NextRequest, NextResponse } from "next/server";

import { sessionCookieName } from "@/lib/auth/cookie";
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

  // /login is always served, never redirected, even for signed-in users. The
  // router keeps visited pages cached and re-fetches all of them when a server
  // action calls refresh(); a redirect on /login would turn that background
  // re-fetch into a navigation away from the page the operator is on. The
  // page itself offers "Continue" when already signed in.
  if (pathname === "/login") return NextResponse.next();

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
  // Everything except Next internals (/_next/: static assets, images, dev
  // HMR), the public brand files and the tab icon (app/icon.svg).
  matcher: ["/((?!_next/|brand/|icon.svg|favicon.ico|robots.txt).*)"],
};
