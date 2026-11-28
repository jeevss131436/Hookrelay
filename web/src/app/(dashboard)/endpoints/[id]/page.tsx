import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/auto-refresh";
import { CopyButton } from "@/components/copy-button";
import { DeliveriesTable } from "@/components/deliveries-table";
import { DeleteEndpointButton, EnableToggle, RevealSecretButton } from "@/components/endpoints/endpoint-controls";
import { EnabledPill, EventTypeChips } from "@/components/endpoints/endpoint-bits";
import { EndpointFormDialog } from "@/components/endpoints/endpoint-form-dialog";
import { Field } from "@/components/field";
import { MonoId } from "@/components/mono-id";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState } from "@/components/states";
import { Time } from "@/components/time";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api/client";
import { isUuid } from "@/lib/filters";
import { load } from "@/lib/load";

export const metadata: Metadata = { title: "Endpoint" };

export default async function EndpointPage({ params }: PageProps<"/endpoints/[id]">) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const client = api();
  const [endpoint, recent, dead] = await Promise.all([
    load(() => client.getEndpoint(id), { notFoundOn404: true }),
    load(() => client.listDeliveries({ endpoint_id: id, limit: 10 })),
    load(() => client.listDeliveries({ endpoint_id: id, status: ["dead"], limit: 1 })),
  ]);

  if (!endpoint.ok) {
    return (
      <>
        <PageHeader title="Endpoint" breadcrumb={{ label: "Endpoints", href: "/endpoints" }} />
        <Card>
          <ErrorState error={endpoint.error} />
        </Card>
      </>
    );
  }
  const e = endpoint.data;

  return (
    <>
      <PageHeader
        breadcrumb={{ label: "Endpoints", href: "/endpoints" }}
        title={<span className="font-mono text-lg">{e.url.replace(/^https?:\/\//, "")}</span>}
        description={e.description || undefined}
        actions={
          <>
            <AutoRefresh intervalMs={10_000} />
            <EndpointFormDialog mode="edit" endpoint={e} />
            <RevealSecretButton endpointId={e.id} />
            <DeleteEndpointButton endpointId={e.id} url={e.url} />
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="py-0">
          <CardHeader className="pt-4">
            <CardTitle className="text-sm font-medium">Recent deliveries</CardTitle>
            <CardAction className="flex gap-1">
              {dead.ok && dead.data.data.length > 0 && (
                <Link href={`/deliveries?endpoint_id=${e.id}&status=dead`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                  <span className="text-status-dead">Dead deliveries</span>
                </Link>
              )}
              <Link href={`/deliveries?endpoint_id=${e.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                View all
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent className="px-0 pb-2">
            {!recent.ok ? (
              <ErrorState error={recent.error} />
            ) : recent.data.data.length === 0 ? (
              <EmptyState
                title="No deliveries yet"
                description={
                  e.event_types.length === 0
                    ? "Every event ingested from now on is delivered here."
                    : "Events of the subscribed types are delivered here."
                }
              />
            ) : (
              <DeliveriesTable deliveries={recent.data.data} hideEndpoint />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <Field label="Status">
                <div className="space-y-2">
                  <EnabledPill enabled={e.enabled} />
                  <EnableToggle endpointId={e.id} enabled={e.enabled} />
                </div>
              </Field>
              <Field label="URL">
                <span className="flex items-start gap-1">
                  <span className="font-mono text-xs break-all">{e.url}</span>
                  <CopyButton value={e.url} label="Copy URL" />
                </span>
              </Field>
              <Field label="Event types">
                <EventTypeChips types={e.event_types} max={50} />
              </Field>
              <Field label="Endpoint ID">
                <MonoId id={e.id} full copy className="break-all" />
              </Field>
              <Field label="Created">
                <Time iso={e.created_at} relative={false} />
              </Field>
              <Field label="Updated">
                <Time iso={e.updated_at} relative={false} />
              </Field>
            </dl>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
