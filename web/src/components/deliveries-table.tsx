import Link from "next/link";

import { MonoId } from "@/components/mono-id";
import { HttpStatus, StatusBadge } from "@/components/status-badge";
import { Time } from "@/components/time";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Delivery } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** Middle-truncates a URL for dense tables; the full URL is in the title. */
export function ShortUrl({ url, max = 48, className }: { url: string; max?: number; className?: string }) {
  let text = url.replace(/^https?:\/\//, "");
  if (text.length > max) text = text.slice(0, Math.ceil(max / 2) - 1) + "…" + text.slice(-(Math.floor(max / 2) - 1));
  return (
    <span title={url} className={cn("font-mono text-xs", className)}>
      {text}
    </span>
  );
}

/**
 * Deliveries list. `endpointUrls` maps endpoint IDs to URLs (from the endpoint
 * list); deleted endpoints are not listed there and show by ID.
 */
export function DeliveriesTable({
  deliveries,
  endpointUrls,
  hideEndpoint = false,
  hideEventType = false,
}: {
  deliveries: Delivery[];
  endpointUrls?: Map<string, string>;
  hideEndpoint?: boolean;
  hideEventType?: boolean;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>Status</TableHead>
          <TableHead>Delivery</TableHead>
          {!hideEventType && <TableHead>Event type</TableHead>}
          {!hideEndpoint && <TableHead>Endpoint</TableHead>}
          <TableHead className="text-right">Attempts</TableHead>
          <TableHead className="text-right">HTTP</TableHead>
          <TableHead>Next attempt</TableHead>
          <TableHead className="text-right">Created</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {deliveries.map((d) => {
          const url = endpointUrls?.get(d.endpoint_id);
          return (
            <TableRow key={d.id}>
              <TableCell>
                <StatusBadge status={d.status} />
              </TableCell>
              <TableCell>
                <MonoId id={d.id} href={`/deliveries/${d.id}`} />
              </TableCell>
              {!hideEventType && <TableCell className="text-sm">{d.event_type}</TableCell>}
              {!hideEndpoint && (
                <TableCell className="max-w-[18rem]">
                  <Link href={`/endpoints/${d.endpoint_id}`} className="hover:text-foreground text-muted-foreground">
                    {url ? <ShortUrl url={url} /> : <span className="font-mono text-xs">{d.endpoint_id.slice(0, 8)} (deleted)</span>}
                  </Link>
                </TableCell>
              )}
              <TableCell className="text-right font-mono text-xs tabular">
                {d.attempt_count}
                <span className="text-muted-foreground">/{d.max_attempts}</span>
              </TableCell>
              <TableCell className="text-right">
                <HttpStatus code={d.last_status_code} />
              </TableCell>
              <TableCell>{d.next_attempt_at ? <Time iso={d.next_attempt_at} /> : <span className="text-muted-foreground">—</span>}</TableCell>
              <TableCell className="text-right">
                <Time iso={d.created_at} className="text-muted-foreground" />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
