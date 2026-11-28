import type { Metadata } from "next";
import Link from "next/link";

import { AutoRefresh } from "@/components/auto-refresh";
import { DeliveriesTable } from "@/components/deliveries-table";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState } from "@/components/states";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api/client";
import type { LatencyStats, Stats } from "@/lib/api/types";
import { formatCount, formatDateTime, formatDuration, formatPercent } from "@/lib/format";
import { load } from "@/lib/load";
import { RANGES, type RangeKey, parseRange, rangeWindow } from "@/lib/ranges";
import { cn } from "@/lib/utils";

import { LatencyChart, StatusBreakdownChart } from "./overview-charts";

export const metadata: Metadata = { title: "Overview" };

function RangeSelector({ current }: { current: RangeKey }) {
  return (
    <div role="group" aria-label="Time range" className="inline-flex rounded-md border bg-surface p-0.5">
      {(Object.keys(RANGES) as RangeKey[]).map((k) => (
        <Link
          key={k}
          href={k === "24h" ? "/" : `/?range=${k}`}
          aria-current={k === current ? "true" : undefined}
          className={cn(
            "rounded-[5px] px-2.5 py-1 font-mono text-xs transition-colors",
            k === current ? "bg-elevated text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {RANGES[k].label}
        </Link>
      ))}
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: React.ReactNode; tone?: string }) {
  return (
    <Card size="sm" className="gap-1 px-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-semibold tracking-tight tabular", tone)}>{value}</p>
      {sub && <p className="text-xs text-muted-foreground tabular">{sub}</p>}
    </Card>
  );
}

function LatencyRow({ label, l, tone }: { label: string; l: LatencyStats; tone: string }) {
  return (
    <tr className="border-t">
      <td className="py-1.5 pr-3 text-xs">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn("size-1.5 rounded-full", tone)} />
          {label}
        </span>
      </td>
      <td className="py-1.5 text-right font-mono text-xs tabular">{formatCount(l.count)}</td>
      <td className="py-1.5 text-right font-mono text-xs tabular">{formatDuration(l.avg)}</td>
      <td className="py-1.5 text-right font-mono text-xs tabular">{formatDuration(l.p50)}</td>
      <td className="py-1.5 text-right font-mono text-xs tabular">{formatDuration(l.p95)}</td>
    </tr>
  );
}

function StatsSection({ stats }: { stats: Stats }) {
  const d = stats.deliveries;
  const inProgress = d.pending + d.queued + d.scheduled + d.in_flight;
  const ok = stats.latency_ms.successful_attempts;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Events" value={formatCount(stats.events.total)} sub="ingested in range" />
        <Stat label="Deliveries" value={formatCount(d.total)} sub="created in range" />
        <Stat
          label="Succeeded"
          value={formatCount(d.succeeded)}
          tone="text-status-succeeded"
          sub={`${formatPercent(d.success_rate)} success rate`}
        />
        <Stat label="Dead" value={formatCount(d.dead)} tone={d.dead > 0 ? "text-status-dead" : undefined} sub={`${formatPercent(d.failure_rate)} failure rate`} />
        <Stat
          label="In progress"
          value={formatCount(inProgress)}
          sub={`${formatCount(d.pending + d.scheduled)} waiting · ${formatCount(d.queued + d.in_flight)} active`}
        />
        <Stat label="Avg latency" value={formatDuration(ok.avg)} sub="successful attempts" />
        <Stat label="p50 latency" value={formatDuration(ok.p50)} sub="successful attempts" />
        <Stat label="p95 latency" value={formatDuration(ok.p95)} sub="successful attempts" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Deliveries by status</CardTitle>
            <CardDescription>Deliveries created in range, by current status</CardDescription>
          </CardHeader>
          <CardContent>
            {d.total === 0 ? (
              <EmptyState title="No deliveries in this range" className="py-16" />
            ) : (
              <StatusBreakdownChart deliveries={d} />
            )}
            <p className="mt-2 text-xs text-muted-foreground tabular">
              {formatCount(d.cancelled)} cancelled · {formatCount(stats.attempts.total)} attempts ({formatCount(stats.attempts.failed)} failed,{" "}
              {formatPercent(stats.attempts.success_rate)} attempt success)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Attempt latency</CardTitle>
            <CardDescription>Request to response, successful and failed attempts kept apart</CardDescription>
          </CardHeader>
          <CardContent>
            {stats.attempts.total === 0 ? (
              <EmptyState title="No attempts in this range" className="py-16" />
            ) : (
              <LatencyChart latency={stats.latency_ms} />
            )}
            <table className="mt-2 w-full">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th className="pb-1 text-left font-medium">Attempts</th>
                  <th className="pb-1 text-right font-medium">Count</th>
                  <th className="pb-1 text-right font-medium">Avg</th>
                  <th className="pb-1 text-right font-medium">p50</th>
                  <th className="pb-1 text-right font-medium">p95</th>
                </tr>
              </thead>
              <tbody>
                <LatencyRow label="Successful" l={stats.latency_ms.successful_attempts} tone="bg-brand" />
                <LatencyRow label="Failed" l={stats.latency_ms.failed_attempts} tone="bg-status-dead" />
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted-foreground">Failed latency excludes attempts lost to a crashed worker.</p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

export default async function OverviewPage({ searchParams }: PageProps<"/">) {
  const range = parseRange((await searchParams).range);
  const window = rangeWindow(range);
  const client = api();
  const [stats, recent, failures, endpoints] = await Promise.all([
    load(() => client.getStats(window)),
    load(() => client.listDeliveries({ limit: 8 })),
    load(() => client.listDeliveries({ status: ["dead"], limit: 5 })),
    load(() => client.listEndpoints({ limit: 100 })),
  ]);
  const urls = new Map(endpoints.ok ? endpoints.data.data.map((e) => [e.id, e.url]) : []);

  return (
    <>
      <PageHeader
        title="Overview"
        description={
          stats.ok ? (
            <span className="font-mono text-xs">
              {formatDateTime(stats.data.from)} → {formatDateTime(stats.data.to)}
            </span>
          ) : (
            RANGES[range].description
          )
        }
        actions={
          <>
            <AutoRefresh intervalMs={15_000} />
            <RangeSelector current={range} />
          </>
        }
      />

      {stats.ok ? <StatsSection stats={stats.data} /> : <Card><ErrorState error={stats.error} title="Couldn't load statistics" /></Card>}

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-medium">Recent deliveries</CardTitle>
            <CardAction>
              <Link href="/deliveries" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                View all
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent className="px-0">
            {!recent.ok ? (
              <ErrorState error={recent.error} />
            ) : recent.data.data.length === 0 ? (
              <EmptyState title="No deliveries yet" description="Deliveries appear here once events are ingested for an endpoint." />
            ) : (
              <DeliveriesTable deliveries={recent.data.data} endpointUrls={urls} hideEndpoint />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Recent failures</CardTitle>
            <CardDescription>Dead deliveries, newest first</CardDescription>
            <CardAction>
              <Link href="/deliveries?status=dead" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                View all
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            {!failures.ok ? (
              <ErrorState error={failures.error} />
            ) : failures.data.data.length === 0 ? (
              <EmptyState title="No dead deliveries" description="Every delivery succeeded or is still being retried." />
            ) : (
              <ul className="divide-y">
                {failures.data.data.map((d) => (
                  <li key={d.id} className="py-2.5 first:pt-0 last:pb-0">
                    <Link href={`/deliveries/${d.id}`} className="group block">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm group-hover:text-brand-text">{d.event_type}</span>
                        <span className="font-mono text-xs text-status-dead">{d.last_status_code ?? "no response"}</span>
                      </div>
                      <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground" title={d.last_error ?? undefined}>
                        {d.last_error ?? "—"}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
