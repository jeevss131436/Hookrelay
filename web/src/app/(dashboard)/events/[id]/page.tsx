import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { ShortUrl } from "@/components/deliveries-table";
import { Field } from "@/components/field";
import { JsonViewer } from "@/components/json-viewer";
import { MonoId } from "@/components/mono-id";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState } from "@/components/states";
import { HttpStatus, StatusBadge } from "@/components/status-badge";
import { Time } from "@/components/time";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api/client";
import { isUuid } from "@/lib/filters";
import { load } from "@/lib/load";

export const metadata: Metadata = { title: "Event" };

export default async function EventPage({ params }: PageProps<"/events/[id]">) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const event = await load(() => api().getEvent(id), { notFoundOn404: true });

  if (!event.ok) {
    return (
      <>
        <PageHeader title="Event" breadcrumb={{ label: "Events", href: "/events" }} />
        <Card>
          <ErrorState error={event.error} />
        </Card>
      </>
    );
  }
  const e = event.data;

  return (
    <>
      <PageHeader
        breadcrumb={{ label: "Events", href: "/events" }}
        title={e.event_type}
        description={<MonoId id={e.id} full copy />}
        actions={<AutoRefresh intervalMs={10_000} />}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium">Payload</CardTitle>
            </CardHeader>
            <CardContent>
              <JsonViewer raw={e.payloadRaw} />
            </CardContent>
          </Card>

          <Card className="py-0">
            <CardHeader className="pt-4">
              <CardTitle className="text-sm font-medium">Deliveries</CardTitle>
              <CardAction>
                <Link href={`/deliveries?event_id=${e.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                  Open in deliveries
                </Link>
              </CardAction>
            </CardHeader>
            <CardContent className="px-0 pb-2">
              {e.deliveries.length === 0 ? (
                <EmptyState title="No deliveries" description="No enabled endpoint was subscribed to this event type when it arrived." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Status</TableHead>
                      <TableHead>Delivery</TableHead>
                      <TableHead>Endpoint</TableHead>
                      <TableHead className="text-right">Attempts</TableHead>
                      <TableHead className="text-right">HTTP</TableHead>
                      <TableHead className="text-right">Updated</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {e.deliveries.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell>
                          <StatusBadge status={d.status} />
                        </TableCell>
                        <TableCell>
                          <MonoId id={d.id} href={`/deliveries/${d.id}`} />
                        </TableCell>
                        <TableCell className="max-w-[18rem]">
                          <Link href={`/endpoints/${d.endpoint_id}`} className="text-muted-foreground hover:text-foreground">
                            <ShortUrl url={d.endpoint_url} />
                          </Link>
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular">{d.attempt_count}</TableCell>
                        <TableCell className="text-right">
                          <HttpStatus code={d.last_status_code} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Time iso={d.updated_at} className="text-muted-foreground" />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {e.deliveries_truncated && (
                <p className="px-4 pt-2 text-xs text-muted-foreground">
                  Showing the first 100.{" "}
                  <Link href={`/deliveries?event_id=${e.id}`} className="text-brand-text hover:underline">
                    See all deliveries
                  </Link>
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="self-start">
          <CardHeader>
            <CardTitle className="text-sm font-medium">Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <Field label="Event type">{e.event_type}</Field>
              <Field label="Event ID">
                <MonoId id={e.id} full copy className="break-all" />
              </Field>
              <Field label="Idempotency key">
                {e.idempotency_key ? (
                  <span className="font-mono text-xs break-all">{e.idempotency_key}</span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </Field>
              <Field label="Created">
                <Time iso={e.created_at} relative={false} ms />
              </Field>
              <Field label="Deliveries">
                <span className="font-mono text-xs tabular">
                  {e.deliveries.length}
                  {e.deliveries_truncated ? "+" : ""}
                </span>
              </Field>
            </dl>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
