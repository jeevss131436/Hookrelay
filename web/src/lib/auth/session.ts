/**
 * Stateless signed session tokens for the single-operator dashboard gate.
 *
 * Token: "<expires unix seconds>.<nonce>.<signature>", where signature is
 * HMAC-SHA256 over "v1.<expires>.<nonce>" (base64url). The HMAC key is itself
 * derived from DASHBOARD_SESSION_SECRET *and* DASHBOARD_PASSWORD, so rotating
 * either one invalidates every existing session.
 *
 * Uses only Web Crypto, so it runs in proxy.ts, server components and server
 * actions alike. Verification uses crypto.subtle.verify (constant time).
 */

export const SESSION_TTL_SECONDS = 12 * 60 * 60;

export type Session = { expiresAt: Date };

type KeyMaterial = { sessionSecret: string; password: string };

const enc = new TextEncoder();
const keyCache = new Map<string, Promise<CryptoKey>>();

function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));
    const out = new Uint8Array(new ArrayBuffer(bin.length));
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function signingKey({ sessionSecret, password }: KeyMaterial): Promise<CryptoKey> {
  const cacheKey = `${sessionSecret.length}:${sessionSecret}\u0000${password}`;
  let key = keyCache.get(cacheKey);
  if (!key) {
    key = (async () => {
      const root = await crypto.subtle.importKey("raw", enc.encode(sessionSecret), { name: "HMAC", hash: "SHA-256" }, false, [
        "sign",
      ]);
      const derived = await crypto.subtle.sign("HMAC", root, enc.encode(`hookrelay-dashboard-session-v1\u0000${password}`));
      return crypto.subtle.importKey("raw", derived, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
    })();
    keyCache.clear(); // only one live configuration; don't keep old secrets around
    keyCache.set(cacheKey, key);
  }
  return key;
}

function payload(expires: number, nonce: string) {
  return enc.encode(`v1.${expires}.${nonce}`);
}

/** Issues a new session token valid for ttlSeconds from now. */
export async function createSessionToken(
  material: KeyMaterial,
  now: Date = new Date(),
  ttlSeconds: number = SESSION_TTL_SECONDS,
): Promise<{ token: string; expiresAt: Date }> {
  const expires = Math.floor(now.getTime() / 1000) + ttlSeconds;
  const nonce = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const sig = await crypto.subtle.sign("HMAC", await signingKey(material), payload(expires, nonce));
  return { token: `${expires}.${nonce}.${b64url(sig)}`, expiresAt: new Date(expires * 1000) };
}

/** Returns the session if the token is authentic and unexpired, else null. Never throws. */
export async function verifySessionToken(
  token: string | undefined | null,
  material: KeyMaterial,
  now: Date = new Date(),
): Promise<Session | null> {
  if (!token || token.length > 200) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [expStr, nonce, sigStr] = parts;
  if (!/^\d{1,12}$/.test(expStr) || !/^[A-Za-z0-9_-]{22}$/.test(nonce)) return null;
  const sig = fromB64url(sigStr);
  if (!sig || sig.length !== 32) return null;

  const expires = Number(expStr);
  const nowSec = Math.floor(now.getTime() / 1000);
  // Expired, or further in the future than any token we could have issued.
  if (expires <= nowSec || expires > nowSec + SESSION_TTL_SECONDS + 60) return null;

  try {
    const ok = await crypto.subtle.verify("HMAC", await signingKey(material), sig, payload(expires, nonce));
    return ok ? { expiresAt: new Date(expires * 1000) } : null;
  } catch {
    return null;
  }
}
