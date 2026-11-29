import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock Next's request APIs: capture cookies set by the actions.
const jar = new Map<string, { value: string; options: Record<string, unknown> }>();
const requestHeaders = new Headers({ "x-forwarded-for": "198.51.100.1" });
vi.mock("next/headers", () => ({
  cookies: async () => ({
    set: (name: string, value: string, options: Record<string, unknown>) => jar.set(name, { value, options }),
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
  }),
  headers: async () => requestHeaders,
}));
class RedirectError extends Error {
  constructor(public readonly url: string) {
    super(`redirect ${url}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new RedirectError(url);
  },
}));

const { login, logout } = await import("./actions");
const { sessionCookieName } = await import("./cookie");
const { verifySessionToken } = await import("./session");
const { readServerConfig } = await import("@/lib/env");
const { loginLimiter } = await import("./rate-limit");

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

describe("login action", () => {
  beforeEach(() => {
    jar.clear();
    loginLimiter.recordSuccess("198.51.100.1");
  });

  it("sets a valid HttpOnly session cookie and redirects to the safe next path", async () => {
    await expect(login(null, form({ password: "correct horse battery staple", next: "/deliveries" }))).rejects.toMatchObject({
      url: "/deliveries",
    });
    const c = jar.get(sessionCookieName());
    expect(c?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
    expect(await verifySessionToken(c!.value, readServerConfig())).not.toBeNull();
  });

  it("never redirects off-site", async () => {
    await expect(login(null, form({ password: "correct horse battery staple", next: "https://evil.example" }))).rejects.toMatchObject({
      url: "/",
    });
  });

  it("rejects a wrong password without setting a cookie", async () => {
    expect(await login(null, form({ password: "wrong password!!" }))).toEqual({ error: "Incorrect password." });
    expect(jar.size).toBe(0);
  });

  it("rejects an empty password", async () => {
    expect(await login(null, form({}))).toEqual({ error: "Enter the access password." });
  });

  it("locks out after repeated failures, even for the right password", async () => {
    for (let i = 0; i < 5; i++) await login(null, form({ password: "nope nope nope" }));
    const res = await login(null, form({ password: "correct horse battery staple" }));
    expect(res?.error).toMatch(/Too many failed attempts/);
    expect(jar.size).toBe(0);
  }, 10_000);
});

describe("logout action", () => {
  it("expires the session cookie and redirects to /login", async () => {
    jar.set(sessionCookieName(), { value: "x", options: {} });
    await expect(logout()).rejects.toMatchObject({ url: "/login" });
    expect(jar.get(sessionCookieName())).toMatchObject({ value: "", options: { maxAge: 0, httpOnly: true, path: "/" } });
  });
});
