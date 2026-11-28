import type { Metadata } from "next";
import { LogOutIcon } from "lucide-react";

import { AutoRefresh } from "@/components/auto-refresh";
import { Field } from "@/components/field";
import { PageHeader } from "@/components/page-header";
import { Time } from "@/components/time";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api/client";
import { describeApiError } from "@/lib/api/errors";
import { logout } from "@/lib/auth/actions";
import { requireSession } from "@/lib/auth/dal";
import { readServerConfig } from "@/lib/env";
import { load } from "@/lib/load";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Settings" };

function Check({ name, state }: { name: string; state: string }) {
  const ok = state === "ok";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <span aria-hidden className={cn("size-1.5 rounded-full", ok ? "bg-status-succeeded" : "bg-status-dead")} />
      <span className="font-mono">{name}</span>
      <span className="text-muted-foreground">{state}</span>
    </span>
  );
}

export default async function SettingsPage() {
  const session = await requireSession();
  const config = readServerConfig();
  const readiness = await load(() => api().readiness());
  const apiUrl = new URL(config.apiUrl);

  return (
    <>
      <PageHeader title="Settings" description="Connection and session. Configuration comes from the dashboard's environment." actions={<AutoRefresh intervalMs={15_000} />} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">HookRelay API</CardTitle>
            <CardDescription>All requests are made server-side; the browser never sees the API key.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <Field label="Base URL">
                <span className="font-mono text-xs break-all">{apiUrl.origin + apiUrl.pathname.replace(/\/$/, "")}</span>
              </Field>
              <Field label="API key">
                {/* The prefix (hr_ + 4 chars) is the API's own non-secret display prefix. */}
                <span className="font-mono text-xs">{config.apiKey.slice(0, 7)}••••••••</span>
              </Field>
              <Field label="Readiness">
                {readiness.ok ? (
                  <span className="flex flex-wrap gap-x-4 gap-y-1">
                    {Object.entries(readiness.data.checks ?? { api: readiness.data.status }).map(([k, v]) => (
                      <Check key={k} name={k} state={v} />
                    ))}
                  </span>
                ) : (
                  <span className="text-xs text-status-dead">{describeApiError(readiness.error)}</span>
                )}
              </Field>
              {config.projectLabel && <Field label="Project label">{config.projectLabel}</Field>}
            </dl>
            {readiness.ok && readiness.data.checks?.redis && readiness.data.checks.redis !== "ok" && (
              <p className="mt-3 text-xs text-status-waiting">
                Redis is unavailable: events are still accepted and stored, but deliveries wait until it is back.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Session</CardTitle>
            <CardDescription>Single-operator access, protected by the dashboard password.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <Field label="Signed in until">
                <Time iso={session.expiresAt.toISOString()} relative={false} />
              </Field>
              <Field label="Sign out everywhere">
                <span className="text-xs text-muted-foreground">
                  Change <code className="font-mono">DASHBOARD_SESSION_SECRET</code> or <code className="font-mono">DASHBOARD_PASSWORD</code>{" "}
                  and restart the dashboard.
                </span>
              </Field>
            </dl>
            <form action={logout} className="mt-4">
              <Button type="submit" variant="outline" size="sm">
                <LogOutIcon /> Sign out
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
