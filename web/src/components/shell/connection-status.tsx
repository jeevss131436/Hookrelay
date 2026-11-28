import { cn } from "@/lib/utils";

export type Connection =
  | { state: "ok" }
  | { state: "degraded"; detail: string }
  | { state: "down"; detail: string };

const STYLE = {
  ok: { dot: "bg-status-succeeded", label: "API connected" },
  degraded: { dot: "bg-status-waiting", label: "API degraded" },
  down: { dot: "bg-status-dead", label: "API unreachable" },
} as const;

/** API readiness (GET /readyz) for the sidebar context area. */
export function ConnectionStatus({ connection, host }: { connection: Connection; host: string | null }) {
  const s = STYLE[connection.state];
  return (
    <div className="space-y-0.5" title={connection.state === "ok" ? "PostgreSQL and Redis are reachable" : connection.detail}>
      <div className="flex items-center gap-2 text-xs">
        <span aria-hidden className={cn("size-1.5 rounded-full", s.dot)} />
        <span className="text-foreground">{s.label}</span>
      </div>
      {connection.state !== "ok" && <p className="pl-3.5 text-xs text-muted-foreground">{connection.detail}</p>}
      {host && <p className="truncate pl-3.5 font-mono text-[11px] text-muted-foreground">{host}</p>}
    </div>
  );
}
