import type { Metadata } from "next";
import Link from "next/link";
import { ActivityIcon, CheckCircle2Icon, GaugeIcon, HourglassIcon, RadioTowerIcon, SkullIcon, TimerIcon, ZapIcon } from "lucide-react";

import { AutoRefresh } from "@/components/auto-refresh";
import { DeliveriesTable } from "@/components/deliveries-table";
import { Metric, Panel, Segmented } from "@/components/glass";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState } from "@/components/states";
import { buttonVariants } from "@/components/ui/button";
import { GroupedBars, Ring } from "@/components/ui/glassy-dashboard";
import { api } from "@/lib/api/client";
import type { DeliveryStatus, Stats } from "@/lib/api/types";
import { formatCount, formatDateTime, formatDuration, formatPercent } from "@/lib/format";
import { load } from "@/lib/load";
import { RANGES, type RangeKey, parseRange, rangeWindow } from "@/lib/ranges";
import { STATUS_META } from "@/lib/status";

export const metadata: Metadata = { title: "Overview" };

const RING_ORDER: DeliveryStatus[] = ["succeeded", "dead", "scheduled", "pending", "queued", "in_flight", "cancelled"];

function StatsSection({ stats }: { stats: Stats }) {
  const d = stats.deliveries;
  const ok = stats.latency_ms.successful_attempts;
  const bad = stats.latency_ms.failed_attempts;
  const inProgress = d.pending + d.queued + d.scheduled + d.in_flight;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric
          title="Succeeded"
          icon={<CheckCircle2Icon />}
          value={d.succeeded}
          tone="brand"
          pill={formatPercent(d.success_rate)}
          caption="success rate"
        />
        <Metric title="Events" icon={<RadioTowerIcon />} value={stats.events.total} caption="ingested in range" />
        <Metric title="Deliveries" icon={<ActivityIcon />} value={d.total} caption="created in range" />
        <Metric
          title="Dead"
          icon={<SkullIcon />}
          value={d.dead}
          tone={d.dead > 0 ? "dead" : undefined}
          pill={formatPercent(d.failure_rate)}
          pillSeries="dead"
          caption="failure rate"
        />
        <Metric
          title="In progress"
          icon={<HourglassIcon />}
          value={inProgress}
          caption={`${formatCount(d.pending + d.scheduled)} waiting · ${formatCount(d.queued + d.in_flight)} active`}
        />
        <Metric title="Avg latency" icon={<TimerIcon />} value={ok.avg} format="ms" caption="successful attempts" />
        <Metric title="p50 latency" icon={<GaugeIcon />} value={ok.p50} format="ms" caption="successful attempts" />
        <Metric title="p95 latency" icon={<ZapIcon />} value={ok.p95} format="ms" caption="successful attempts" />
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Panel title="Deliveries by status" subtitle="Deliveries created in range, by current status">
          {d.total === 0 ? (
            <EmptyState title="No deliveries in this range" className="py-12" />
          ) : (
            <Ring
              title="Deliveries by status"
              totalLabel="Deliveries"
              parts={RING_ORDER.map((s) => ({ key: s, label: STATUS_META[s].label, value: d[s], series: STATUS_META[s].tone }))}
            />
          )}
          <p className="mt-3 text-xs text-muted-foreground tabular">
            {formatCount(stats.attempts.total)} attempts · {formatCount(stats.attempts.failed)} failed ·{" "}
            {formatPercent(stats.attempts.success_rate)} attempt success
          </p>
        </Panel>

        <Panel title="Attempt latency" subtitle="Request to response; successful and failed attempts kept apart">
          {stats.attempts.total === 0 ? (
            <EmptyState title="No attempts in this range" className="py-12" />
          ) : (
            <GroupedBars
              title="Attempt latency, successful versus failed"
              format="ms"
              series={[
                { label: "Successful", series: "brand", hatch: true },
                { label: "Failed", series: "dead" },
              ]}
              groups={[
                { label: "Average", values: [ok.avg, bad.avg] },
                { label: "p50", values: [ok.p50, bad.p50] },
                { label: "p95", values: [ok.p95, bad.p95] },
              ]}
            />
          )}
          <table className="gd-table mt-3">
            <thead>
              <tr>
                <th>Attempts</th>
                <th className="text-right">Count</th>
                <th className="text-right">Avg</th>
                <th className="text-right">p50</th>
                <th className="text-right">p95</th>
              </tr>
            </thead>
            <tbody>
              {[
                { label: "Successful", l: ok },
                { label: "Failed", l: bad },
              ].map(({ label, l }) => (
                <tr key={label}>
                  <td className="text-xs">{label}</td>
                  <td className="text-right font-mono text-xs tabular">{formatCount(l.count)}</td>
                  <td className="text-right font-mono text-xs tabular">{formatDuration(l.avg)}</td>
                  <td className="text-right font-mono text-xs tabular">{formatDuration(l.p50)}</td>
                  <td className="text-right font-mono text-xs tabular">{formatDuration(l.p95)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted-foreground">Failed latency excludes attempts lost to a crashed worker.</p>
        </Panel>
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
            `Delivery health for the ${RANGES[range].description}.`
          )
        }
        actions={
          <>
            <AutoRefresh intervalMs={RANGES[range].refreshMs} />
            <Segmented
              label="Time range"
              items={(Object.keys(RANGES) as RangeKey[]).map((k) => ({
                href: k === "24h" ? "/" : `/?range=${k}`,
                label: RANGES[k].label,
                current: k === range,
              }))}
            />
          </>
        }
      />

      {stats.ok ? (
        <StatsSection stats={stats.data} />
      ) : (
        <Panel title="Statistics">
          <ErrorState error={stats.error} title="Couldn't load statistics" />
        </Panel>
      )}

      <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel
          title="Recent deliveries"
          subtitle="Newest first"
          action={
            <Link href="/deliveries" className={buttonVariants({ variant: "outline", size: "sm" })}>
              View all
            </Link>
          }
        >
          {!recent.ok ? (
            <ErrorState error={recent.error} />
          ) : recent.data.data.length === 0 ? (
            <EmptyState title="No deliveries yet" description="Deliveries appear here once events are ingested for an endpoint." />
          ) : (
            <div className="-mx-1 overflow-x-auto">
              <DeliveriesTable deliveries={recent.data.data} endpointUrls={urls} hideEndpoint />
            </div>
          )}
        </Panel>

        <Panel
          title="Recent failures"
          subtitle="Dead deliveries, newest first"
          action={
            <Link href="/deliveries?status=dead" className={buttonVariants({ variant: "outline", size: "sm" })}>
              View all
            </Link>
          }
        >
          {!failures.ok ? (
            <ErrorState error={failures.error} />
          ) : failures.data.data.length === 0 ? (
            <EmptyState title="No dead deliveries" description="Every delivery succeeded or is still being retried." />
          ) : (
            <ul className="grid gap-1.5">
              {failures.data.data.map((d) => (
                <li key={d.id}>
                  <Link
                    href={`/deliveries/${d.id}`}
                    className="flex items-center gap-3 rounded-2xl border border-[var(--gd-line)] bg-[var(--gd-inner)] px-3 py-2.5 hover:bg-[var(--gd-raised)]"
                  >
                    <span aria-hidden className="size-2 shrink-0 rounded-full bg-status-dead" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{d.event_type}</span>
                      <span className="block truncate font-mono text-xs text-muted-foreground" title={d.last_error ?? undefined}>
                        {d.last_error ?? "—"}
                      </span>
                    </span>
                    <span className="font-mono text-xs text-status-dead">{d.last_status_code ?? "—"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
