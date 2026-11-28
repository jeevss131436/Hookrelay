/**
 * Server configuration, read from environment variables (never NEXT_PUBLIC_:
 * nothing here may reach the browser). See web/README.md.
 *
 * This module has no "server-only" import because proxy.ts (which is not a
 * React Server environment) needs it too. Non-NEXT_PUBLIC variables are never
 * inlined into client bundles, so a client import would only see undefined.
 */

export type ServerConfig = {
  apiUrl: string;
  apiKey: string;
  password: string;
  sessionSecret: string;
  projectLabel: string | null;
};

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    // Variable names only; never values.
    super(`dashboard is not configured: ${problems.join("; ")}`);
    this.name = "ConfigError";
  }
}

const MIN_PASSWORD_LENGTH = 12;
const MIN_SESSION_SECRET_LENGTH = 32;

/** Reads and validates the configuration. Throws ConfigError listing every problem. */
export function readServerConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const problems: string[] = [];

  const apiUrl = (env.HOOKRELAY_API_URL ?? "").trim().replace(/\/+$/, "");
  if (!apiUrl) {
    problems.push("HOOKRELAY_API_URL is required");
  } else {
    try {
      const u = new URL(apiUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:") problems.push("HOOKRELAY_API_URL must be http(s)");
      if (u.username || u.password) problems.push("HOOKRELAY_API_URL must not contain credentials");
      if (u.search || u.hash) problems.push("HOOKRELAY_API_URL must not have a query or fragment");
    } catch {
      problems.push("HOOKRELAY_API_URL is not a valid URL");
    }
  }

  const apiKey = env.HOOKRELAY_API_KEY ?? "";
  if (!apiKey) problems.push("HOOKRELAY_API_KEY is required");
  else if (!/^hr_[A-Za-z0-9_-]{20,}$/.test(apiKey)) problems.push("HOOKRELAY_API_KEY does not look like a HookRelay API key (hr_…)");

  const password = env.DASHBOARD_PASSWORD ?? "";
  if (!password) problems.push("DASHBOARD_PASSWORD is required");
  else if (password.length < MIN_PASSWORD_LENGTH) problems.push(`DASHBOARD_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);

  const sessionSecret = env.DASHBOARD_SESSION_SECRET ?? "";
  if (!sessionSecret) problems.push("DASHBOARD_SESSION_SECRET is required");
  else if (sessionSecret.length < MIN_SESSION_SECRET_LENGTH)
    problems.push(`DASHBOARD_SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters`);

  if (problems.length > 0) throw new ConfigError(problems);

  const label = (env.DASHBOARD_PROJECT_LABEL ?? "").trim();
  return { apiUrl, apiKey, password, sessionSecret, projectLabel: label ? label.slice(0, 60) : null };
}

/** Like readServerConfig, but returns null instead of throwing. */
export function tryReadServerConfig(env?: Record<string, string | undefined>): ServerConfig | null {
  try {
    return readServerConfig(env);
  } catch {
    return null;
  }
}
