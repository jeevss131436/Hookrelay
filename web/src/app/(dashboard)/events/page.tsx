import type { Metadata } from "next";
import { RadioTowerIcon } from "lucide-react";

import { AutoRefresh } from "@/components/auto-refresh";
import { ClearFilters, DateRangeFilter, DebouncedTextFilter } from "@/components/filters/filters";
import { MonoId } from "@/components/mono-id";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { EmptyState, ErrorState } from "@/components/states";
import { Time } from "@/components/time";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api/client";
import { type SearchParams, hasFilters, parseEventQuery } from "@/lib/filters";
import { formatBytes } from "@/lib/format";
import { load } from "@/lib/load";

export const metadata: Metadata = { title: "Events" };

// A string: props passed to Client Components must be serializable.
const EVENT_TYPE = "^[a-zA-Z0-9._-]{1,100}$";
const FILTER_KEYS = ["event_type", "created_after", "created_before"];

export default async function EventsPage({ searchParams }: PageProps<"/events">) {
  const sp = (await searchParams) as SearchParams;
  const query = parseEventQuery(sp);
  const page = await load(() => api().listEvents(query));
  const filtered = hasFilters(query);

  return (
    <>
      <PageHeader
        title="Events"
        description="Everything ingested through POST /v1/events, newest first."
        actions={<AutoRefresh intervalMs={10_000} />}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <DebouncedTextFilter name="event_type" label="Event type" placeholder="event_type, e.g. order.paid" pattern={EVENT_TYPE} />
        <DateRangeFilter />
        <ClearFilters keys={FILTER_KEYS} />
      </div>

      <Card className="p-2">
        {!page.ok ? (
          <ErrorState error={page.error} />
        ) : page.data.data.length === 0 ? (
          <EmptyState
            icon={<RadioTowerIcon />}
            title={filtered ? "No events match these filters" : "No events yet"}
            description={
              filtered ? "Try a wider date range or another event type." : "Send one with POST /v1/events and it appears here."
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Event</TableHead>
                <TableHead>Event type</TableHead>
                <TableHead>Idempotency key</TableHead>
                <TableHead className="text-right">Payload</TableHead>
                <TableHead className="text-right">Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.data.data.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>
                    <MonoId id={e.id} href={`/events/${e.id}`} />
                  </TableCell>
                  <TableCell className="text-sm">{e.event_type}</TableCell>
                  <TableCell className="max-w-[16rem] truncate font-mono text-xs text-muted-foreground" title={e.idempotency_key ?? undefined}>
                    {e.idempotency_key ?? "—"}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs text-muted-foreground tabular">{formatBytes(e.payload_size)}</TableCell>
                  <TableCell className="text-right">
                    <Time iso={e.created_at} className="text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {page.ok && <Pagination path="/events" searchParams={sp} nextCursor={page.data.next_cursor} />}
    </>
  );
}
