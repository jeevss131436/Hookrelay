import type { Metadata } from "next";
import Link from "next/link";
import { ActivityIcon, XIcon } from "lucide-react";

import { AutoRefresh } from "@/components/auto-refresh";
import { DeliveriesTable } from "@/components/deliveries-table";
import { ClearFilters, DateRangeFilter, DebouncedTextFilter, EndpointFilter, StatusFilter } from "@/components/filters/filters";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { EmptyState, ErrorState } from "@/components/states";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api/client";
import { type SearchParams, hasFilters, parseDeliveryQuery } from "@/lib/filters";
import { load } from "@/lib/load";

export const metadata: Metadata = { title: "Deliveries" };

// A string: props passed to Client Components must be serializable.
const EVENT_TYPE = "^[a-zA-Z0-9._-]{1,100}$";
const FILTER_KEYS = ["status", "endpoint_id", "event_id", "event_type", "created_after", "created_before"];

export default async function DeliveriesPage({ searchParams }: PageProps<"/deliveries">) {
  const sp = (await searchParams) as SearchParams;
  const query = parseDeliveryQuery(sp);
  const client = api();
  const [page, endpoints] = await Promise.all([
    load(() => client.listDeliveries(query)),
    load(() => client.listEndpoints({ limit: 100 })), // the API caps a project at 100 endpoints
  ]);
  const endpointList = endpoints.ok ? endpoints.data.data.map((e) => ({ id: e.id, url: e.url })) : [];
  const urls = new Map(endpointList.map((e) => [e.id, e.url]));
  const filtered = hasFilters(query);

  return (
    <>
      <PageHeader
        title="Deliveries"
        description="One delivery per event and endpoint, with its retry state."
        actions={<AutoRefresh intervalMs={10_000} />}
      />

      <div className="mb-3 space-y-2">
        <StatusFilter />
        <div className="flex flex-wrap items-center gap-2">
          <EndpointFilter endpoints={endpointList} />
          <DebouncedTextFilter name="event_type" label="Event type" placeholder="event_type" pattern={EVENT_TYPE} />
          <DateRangeFilter />
          {query.event_id && (
            <Link
              href={`/deliveries?${new URLSearchParams(
                Object.entries(sp).filter(([k, v]) => k !== "event_id" && k !== "cursor" && k !== "prev" && typeof v === "string") as [
                  string,
                  string,
                ][],
              )}`}
              className="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 font-mono text-xs text-muted-foreground hover:text-foreground"
              title="Remove event filter"
            >
              event {query.event_id.slice(0, 8)} <XIcon className="size-3" />
            </Link>
          )}
          <ClearFilters keys={FILTER_KEYS} />
        </div>
      </div>

      <Card className="p-2">
        {!page.ok ? (
          <ErrorState error={page.error} />
        ) : page.data.data.length === 0 ? (
          <EmptyState
            icon={<ActivityIcon />}
            title={filtered ? "No deliveries match these filters" : "No deliveries yet"}
            description={filtered ? "Try other statuses or a wider date range." : "Deliveries are created when an ingested event matches an endpoint."}
          />
        ) : (
          <DeliveriesTable deliveries={page.data.data} endpointUrls={urls} />
        )}
      </Card>
      {page.ok && <Pagination path="/deliveries" searchParams={sp} nextCursor={page.data.next_cursor} />}
    </>
  );
}
