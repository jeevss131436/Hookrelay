import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { tryReadServerConfig } from "@/lib/env";

import { sessionCookieName } from "./cookie";
import { type Session, verifySessionToken } from "./session";

/**
 * Data access layer for authentication (Next.js authentication guide). The
 * proxy only does an optimistic redirect; this is the authoritative check and
 * runs in the dashboard layout, every page that reads data, and every server
 * action. A request that skipped the proxy still cannot read or change data.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const config = tryReadServerConfig();
  if (!config) return null;
  const token = (await cookies()).get(sessionCookieName())?.value;
  return verifySessionToken(token, config);
});

/** Returns the session or redirects to the sign-in page. */
export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}
