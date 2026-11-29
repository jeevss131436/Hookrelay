import { cookies } from "next/headers";

import { type Connection, type DeadNotice, GlassShell } from "@/components/ui/glassy-dashboard";
import { api } from "@/lib/api/client";
import { requireSession } from "@/lib/auth/dal";
import { readServerConfig } from "@/lib/env";
import { load } from "@/lib/load";
import { THEME_COOKIE, parseTheme } from "@/lib/theme";

async function connection(): Promise<Connection> {
  const r = await load(() => api().readiness());
  if (!r.ok) return { state: "down", detail: "Check that the API is running." };
  if (r.data.status === "ok") return { state: "ok" };
  const failing = Object.entries(r.data.checks ?? {})
    .filter(([, v]) => v !== "ok")
    .map(([k]) => k);
  const detail = failing.includes("redis")
    ? "Redis is unavailable: events are accepted but deliveries are paused."
    : `Unavailable: ${failing.join(", ") || "unknown"}`;
  return { state: "degraded", detail };
}

async function deadDeliveries(): Promise<DeadNotice[]> {
  const r = await load(() => api().listDeliveries({ status: ["dead"], limit: 5 }));
  if (!r.ok) return [];
  return r.data.data.map(({ id, event_type, last_status_code, last_error, updated_at }) => ({
    id,
    event_type,
    last_status_code,
    last_error,
    updated_at,
  }));
}

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  // Authoritative session check for every dashboard page (the proxy is only optimistic).
  await requireSession();
  const config = readServerConfig();
  const [conn, dead, jar] = await Promise.all([connection(), deadDeliveries(), cookies()]);

  return (
    <GlassShell
      projectLabel={config.projectLabel}
      connection={conn}
      apiHost={new URL(config.apiUrl).host}
      deadDeliveries={dead}
      theme={parseTheme(jar.get(THEME_COOKIE)?.value)}
    >
      {children}
    </GlassShell>
  );
}
