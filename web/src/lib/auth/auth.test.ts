import { describe, expect, it } from "vitest";

import { safeNextPath, sessionCookieName, sessionCookieOptions } from "./cookie";
import { passwordMatches } from "./password";
import { LoginRateLimiter, MAX_FAILURES, WINDOW_MS, clientKey } from "./rate-limit";
import { SESSION_TTL_SECONDS, createSessionToken, verifySessionToken } from "./session";

const material = { sessionSecret: "s".repeat(40), password: "correct horse battery staple" };
const now = new Date("2026-11-28T12:00:00Z");

describe("session tokens", () => {
  it("round-trips a fresh token", async () => {
    const { token, expiresAt } = await createSessionToken(material, now);
    expect(expiresAt.getTime()).toBe(now.getTime() + SESSION_TTL_SECONDS * 1000);
    expect(token).toMatch(/^\d+\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
    const s = await verifySessionToken(token, material, now);
    expect(s?.expiresAt).toEqual(expiresAt);
  });

  it("issues a different token every time", async () => {
    const a = await createSessionToken(material, now);
    const b = await createSessionToken(material, now);
    expect(a.token).not.toBe(b.token);
  });

  it("rejects expired tokens", async () => {
    const { token } = await createSessionToken(material, now);
    const later = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
    expect(await verifySessionToken(token, material, later)).toBeNull();
  });

  it("rejects tokens signed with another session secret", async () => {
    const { token } = await createSessionToken(material, now);
    expect(await verifySessionToken(token, { ...material, sessionSecret: "x".repeat(40) }, now)).toBeNull();
  });

  it("rejects every session after the password changes", async () => {
    const { token } = await createSessionToken(material, now);
    expect(await verifySessionToken(token, { ...material, password: "a different password" }, now)).toBeNull();
  });

  it("rejects tampered tokens", async () => {
    const { token } = await createSessionToken(material, now);
    const [exp, nonce, sig] = token.split(".");
    const flipped = sig[0] === "A" ? "B" + sig.slice(1) : "A" + sig.slice(1);
    const extended = `${Number(exp) + 3600}.${nonce}.${sig}`;
    for (const bad of [`${exp}.${nonce}.${flipped}`, extended, `${exp}.${"A".repeat(22)}.${sig}`]) {
      expect(await verifySessionToken(bad, material, now)).toBeNull();
    }
  });

  it("rejects malformed input without throwing", async () => {
    for (const bad of [undefined, null, "", "a.b", "a.b.c", "1.2.3.4", "x".repeat(500), "9999999999.%%%.%%%"]) {
      expect(await verifySessionToken(bad, material, now)).toBeNull();
    }
  });

  it("rejects a validly signed token that expires implausibly far in the future", async () => {
    const { token } = await createSessionToken(material, now, SESSION_TTL_SECONDS * 10);
    expect(await verifySessionToken(token, material, now)).toBeNull();
  });
});

describe("session cookie", () => {
  it("is HttpOnly, SameSite=Lax, Secure and __Host- prefixed in production", () => {
    expect(sessionCookieName(true)).toBe("__Host-hr_session");
    expect(sessionCookieOptions(true)).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
  });

  it("is HttpOnly but not Secure for plain-HTTP local development", () => {
    expect(sessionCookieName(false)).toBe("hr_session");
    expect(sessionCookieOptions(false)).toMatchObject({ httpOnly: true, secure: false, sameSite: "lax", path: "/" });
  });
});

describe("safeNextPath (no open redirects)", () => {
  it.each([
    ["/deliveries?status=dead", "/deliveries?status=dead"],
    ["/events/123", "/events/123"],
    [null, "/"],
    ["", "/"],
    ["https://evil.example", "/"],
    ["//evil.example/x", "/"],
    ["/\\evil.example", "/"],
    ["javascript:alert(1)", "/"],
    ["/login", "/"],
    ["/login?next=/x", "/"],
    ["/ok\nSet-Cookie: x", "/"],
  ])("%s -> %s", (input, want) => {
    expect(safeNextPath(input)).toBe(want);
  });
});

describe("password check", () => {
  it("matches only the exact password", () => {
    expect(passwordMatches("correct horse battery staple", "correct horse battery staple")).toBe(true);
    expect(passwordMatches("correct horse battery stapl", "correct horse battery staple")).toBe(false);
    expect(passwordMatches("", "correct horse battery staple")).toBe(false);
    expect(passwordMatches("", "")).toBe(false);
  });
});

describe("login rate limiter", () => {
  it(`locks a client out after ${MAX_FAILURES} failures until the window passes`, () => {
    let t = 0;
    const rl = new LoginRateLimiter(() => t);
    for (let i = 0; i < MAX_FAILURES; i++) {
      expect(rl.retryAfterMs("a")).toBe(0);
      rl.recordFailure("a");
    }
    expect(rl.retryAfterMs("a")).toBe(WINDOW_MS);
    expect(rl.retryAfterMs("b")).toBe(0); // other clients unaffected
    t = WINDOW_MS;
    expect(rl.retryAfterMs("a")).toBe(0);
  });

  it("forgets failures after a successful sign-in", () => {
    const rl = new LoginRateLimiter(() => 0);
    for (let i = 0; i < MAX_FAILURES - 1; i++) rl.recordFailure("a");
    rl.recordSuccess("a");
    rl.recordFailure("a");
    expect(rl.retryAfterMs("a")).toBe(0);
  });

  it("keys clients by the first X-Forwarded-For hop", () => {
    expect(clientKey(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientKey(new Headers())).toBe("unknown");
  });
});
