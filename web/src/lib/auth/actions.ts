"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { tryReadServerConfig } from "@/lib/env";

import { safeNextPath, sessionCookieName, sessionCookieOptions } from "./cookie";
import { passwordMatches } from "./password";
import { clientKey, loginLimiter } from "./rate-limit";
import { createSessionToken } from "./session";

export type LoginState = { error: string } | null;

const FAILURE_DELAY_MS = 300;

/** Sign-in server action (useActionState). On success it sets the session cookie and redirects. */
export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const config = tryReadServerConfig();
  if (!config) {
    return { error: "The dashboard is not configured. Set the environment variables described in web/README.md." };
  }

  const client = clientKey(await headers());
  const waitMs = loginLimiter.retryAfterMs(client);
  if (waitMs > 0) {
    return { error: `Too many failed attempts. Try again in ${Math.ceil(waitMs / 60_000)} minutes.` };
  }

  const password = formData.get("password");
  if (typeof password !== "string" || password.length === 0) {
    return { error: "Enter the access password." };
  }
  if (!passwordMatches(password.slice(0, 1024), config.password)) {
    loginLimiter.recordFailure(client);
    await new Promise((r) => setTimeout(r, FAILURE_DELAY_MS));
    return { error: "Incorrect password." };
  }
  loginLimiter.recordSuccess(client);

  const { token } = await createSessionToken(config);
  (await cookies()).set(sessionCookieName(), token, sessionCookieOptions());

  const next = formData.get("next");
  redirect(safeNextPath(typeof next === "string" ? next : null));
}

/** Sign-out server action: expires the session cookie. */
export async function logout(): Promise<void> {
  // Overwrite with the same attributes (a __Host- cookie can only be cleared
  // by a Secure, Path=/ Set-Cookie) and Max-Age=0.
  (await cookies()).set(sessionCookieName(), "", { ...sessionCookieOptions(), maxAge: 0 });
  redirect("/login");
}
