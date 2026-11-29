import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { AttemptTimeline } from "@/components/deliveries/attempt-timeline";
import { RetryButton } from "@/components/deliveries/retry-button";
import { Field } from "@/components/field";
import { MonoId } from "@/components/mono-id";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState } from "@/components/states";
import { HttpStatus, StatusBadge } from "@/components/status-badge";
import { Time } from "@/components/time";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api/client";
import { isUuid } from "@/lib/filters";
import { load } from "@/lib/load";
import { STATUS_META, isTerminal } from "@/lib/status";

export const metadata: Metadata = { title: "Delivery" };

const MAX_ATTEMPTS_SHOWN = 100;

export default async function DeliveryPage({ params }: PageProps<"/deliveries/[id]">) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const client = api();
  const [delivery, attempts] = await Promise.all([
    load(() => client.getDelivery(id), { notFoundOn404: true }),
    load(() => client.listAttempts(id, { limit: MAX_ATTEMPTS_SHOWN })),
  ]);

  if (!delivery.ok) {
    return (
      <>
        <PageHeader title="Delivery" breadcrumb={{ label: "Deliveries", href: "/deliveries" }} />
        <Card>
          <ErrorState error={delivery.error} />
        </Card>
      </>
    );
  }
  const d = delivery.data;
  const terminal = isTerminal(d.status);

  return (
    <>
      <PageHeader
        breadcrumb={{ label: "Deliveries", href: "/deliveries" }}
        title={
          <span className="flex items-center gap-3">
            {d.event_type}
            <StatusBadge status={d.status} />
          </span>
        }
        description={<MonoId id={d.id} full copy />}
        actions={
          <>
            {/* Faster polling while the delivery is still moving. */}
            <AutoRefresh intervalMs={terminal ? 15_000 : 5_000} />
            {d.retryable && <RetryButton deliveryId={d.id} attemptCount={d.attempt_count} />}
          </>
        }
      />

      {d.status === "dead" && !d.retryable && (
        <p className="mb-4 rounded-md border border-status-waiting/30 bg-status-waiting/10 px-3 py-2 text-sm text-status-waiting">
          This delivery is dead, but its endpoint is {d.endpoint.deleted ? "deleted" : "disabled"}, so it can&apos;t be retried.
          {!d.endpoint.deleted && " Re-enable the endpoint to retry it."}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-sm font-medium">Attempts</CardTitle>
            <CardDescription>
              Newest first. {d.attempt_count} of {d.max_attempts} allowed attempts used.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!attempts.ok ? (
              <ErrorState error={attempts.error} title="Couldn't load attempts" />
            ) : attempts.data.data.length === 0 ? (
              <EmptyState title="No attempts yet" description={STATUS_META[d.status].description + "."} />
            ) : (
              <>
                <AttemptTimeline attempts={attempts.data.data} />
                {attempts.data.next_cursor && (
                  <p className="mt-3 text-xs text-muted-foreground">Showing the first {MAX_ATTEMPTS_SHOWN} attempts.</p>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card className="self-start">
          <CardHeader>
            <CardTitle className="text-sm font-medium">Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <Field label="Status">
                <span className="space-y-1">
                  <StatusBadge status={d.status} />
                  <span className="block text-xs text-muted-foreground">{STATUS_META[d.status].description}</span>
                </span>
              </Field>
              <Field label="Attempts">
                <span className="font-mono text-xs tabular">
                  {d.attempt_count} / {d.max_attempts}
                </span>
              </Field>
              <Field label="Next attempt">
                {d.next_attempt_at ? (
                  <span className="space-y-0.5">
                    <Time iso={d.next_attempt_at} className="block" />
                    <Time iso={d.next_attempt_at} relative={false} className="block text-muted-foreground" />
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </Field>
              <Field label="Last response">
                <HttpStatus code={d.last_status_code} />
              </Field>
              <Field label="Last error">
                {d.last_error ? (
                  <span className="font-mono text-xs break-words text-status-dead">{d.last_error}</span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </Field>
              <Field label="Endpoint">
                <Link href={`/endpoints/${d.endpoint.id}`} className="font-mono text-xs break-all text-brand-text hover:underline">
                  {d.endpoint.url}
                </Link>
                {(d.endpoint.deleted || !d.endpoint.enabled) && (
                  <span className="mt-1 block text-xs text-status-waiting">{d.endpoint.deleted ? "Deleted" : "Disabled"}</span>
                )}
              </Field>
              <Field label="Event">
                <MonoId id={d.event_id} href={`/events/${d.event_id}`} />
              </Field>
              <Field label="Created">
                <Time iso={d.created_at} relative={false} />
              </Field>
              <Field label="Updated">
                <Time iso={d.updated_at} relative={false} />
              </Field>
              <Field label="Completed">
                <Time iso={d.completed_at} relative={false} />
              </Field>
            </dl>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
