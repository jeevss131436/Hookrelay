import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { sessionCookieName } from "@/lib/auth/cookie";
import { createSessionToken } from "@/lib/auth/session";
import { readServerConfig } from "@/lib/env";

import { proxy } from "./proxy";

const cookieName = sessionCookieName();

async function validToken() {
  return (await createSessionToken(readServerConfig())).token;
}

function req(path: string, cookie?: string) {
  const headers = new Headers();
  if (cookie !== undefined) headers.set("cookie", `${cookieName}=${cookie}`);
  return new NextRequest(new URL(path, "http://dashboard.local"), { headers });
}

describe("proxy access gate", () => {
  it("redirects unauthenticated requests to /login, remembering the target", async () => {
    const res = await proxy(req("/deliveries?status=dead"));
    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.pathname).toBe("/login");
    expect(loc.searchParams.get("next")).toBe("/deliveries?status=dead");
  });

  it("redirects / to /login without a next parameter", async () => {
    const res = await proxy(req("/"));
    expect(new URL(res.headers.get("location")!).search).toBe("");
  });

  it("rejects a forged cookie and clears it", async () => {
    const res = await proxy(req("/endpoints", "9999999999.AAAAAAAAAAAAAAAAAAAAAA.forged"));
    expect(res.status).toBe(307);
    expect(res.headers.get("set-cookie")).toMatch(new RegExp(`${cookieName}=;.*Max-Age=0`, "i"));
  });

  it("lets a valid session through", async () => {
    const res = await proxy(req("/endpoints", await validToken()));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("always serves /login, signed in or not, and never redirects from it", async () => {
    // A redirect here would turn the router's background refresh of a cached
    // /login entry (after any server action) into a navigation away.
    expect((await proxy(req("/login"))).headers.get("x-middleware-next")).toBe("1");
    const res = await proxy(req("/login?next=/events", await validToken()));
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });
});
