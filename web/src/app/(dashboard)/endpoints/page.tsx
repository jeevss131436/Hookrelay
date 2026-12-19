import type { Metadata } from "next";
import Link from "next/link";
import { WebhookIcon } from "lucide-react";

import { AutoRefresh } from "@/components/auto-refresh";
import { ShortUrl } from "@/components/deliveries-table";
import { EnabledPill, EventTypeChips } from "@/components/endpoints/endpoint-bits";
import { EndpointFormDialog } from "@/components/endpoints/endpoint-form-dialog";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { EmptyState, ErrorState } from "@/components/states";
import { Time } from "@/components/time";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api/client";
import { PAGE_SIZE, type SearchParams } from "@/lib/filters";
import { load } from "@/lib/load";

export const metadata: Metadata = { title: "Endpoints" };

export default async function EndpointsPage({ searchParams }: PageProps<"/endpoints">) {
  const sp = (await searchParams) as SearchParams;
  const cursor = typeof sp.cursor === "string" && /^[A-Za-z0-9_-]{1,512}$/.test(sp.cursor) ? sp.cursor : undefined;
  const page = await load(() => api().listEndpoints({ limit: PAGE_SIZE, cursor }));

  return (
    <>
      <PageHeader
        title="Endpoints"
        description="Destinations that receive signed webhook deliveries."
        actions={
          <>
            <AutoRefresh intervalMs={10_000} />
            <EndpointFormDialog mode="create" />
          </>
        }
      />
      <Card className="p-2">
        {!page.ok ? (
          <ErrorState error={page.error} />
        ) : page.data.data.length === 0 && !cursor ? (
          <EmptyState
            icon={<WebhookIcon />}
            title="No endpoints yet"
            description="Add an endpoint to start receiving events. Each one gets its own signing secret."
            action={<EndpointFormDialog mode="create" />}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>URL</TableHead>
                <TableHead>Event types</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {page.data.data.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="max-w-[28rem]">
                    <Link href={`/endpoints/${e.id}`} className="block hover:text-brand-text">
                      <ShortUrl url={e.url} max={60} />
                    </Link>
                    {e.description && <p className="mt-0.5 truncate text-xs text-muted-foreground">{e.description}</p>}
                  </TableCell>
                  <TableCell>
                    <EventTypeChips types={e.event_types} />
                  </TableCell>
                  <TableCell>
                    <EnabledPill enabled={e.enabled} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Time iso={e.created_at} className="text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      {page.ok && (
        <Pagination path="/endpoints" searchParams={sp} nextCursor={page.data.next_cursor} />
      )}
    </>
  );
}
