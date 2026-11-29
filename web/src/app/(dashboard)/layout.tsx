import { AppShell } from "@/components/shell/app-shell";
import { type Connection, ConnectionStatus } from "@/components/shell/connection-status";
import { api } from "@/lib/api/client";
import { requireSession } from "@/lib/auth/dal";
import { readServerConfig } from "@/lib/env";
import { load } from "@/lib/load";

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

export default async function DashboardLayout({ children }: LayoutProps<"/">) {
  // Authoritative session check for every dashboard page (the proxy is only optimistic).
  await requireSession();
  const config = readServerConfig();

  return (
    <AppShell
      projectLabel={config.projectLabel}
      context={<ConnectionStatus connection={await connection()} host={new URL(config.apiUrl).host} />}
    >
      {children}
    </AppShell>
  );
}
