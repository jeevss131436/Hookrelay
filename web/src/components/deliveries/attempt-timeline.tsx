import { ChevronRightIcon } from "lucide-react";

import { HttpStatus } from "@/components/status-badge";
import { Time } from "@/components/time";
import type { Attempt, ErrorKind } from "@/lib/api/types";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

const ERROR_KIND_LABEL: Record<ErrorKind, string> = {
  http_status: "Non-2xx response",
  timeout: "Timed out",
  connection: "Connection failed",
  dns: "DNS lookup failed",
  tls: "TLS error",
  ssrf_blocked: "Blocked (private address)",
  worker_lost: "Worker lost",
};

/** Human gap between two instants, e.g. "5m 12s". */
export function formatGap(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

/**
 * Attempt history, newest first. The gap to the previous attempt makes the
 * retry backoff visible. Response bodies are untrusted text: rendered as
 * text, collapsed by default.
 */
export function AttemptTimeline({ attempts }: { attempts: Attempt[] }) {
  const ordered = [...attempts].sort((a, b) => b.attempt_number - a.attempt_number);
  const byNumber = new Map(attempts.map((a) => [a.attempt_number, a]));

  return (
    <ol className="relative space-y-3">
      {ordered.map((a) => {
        const prev = byNumber.get(a.attempt_number - 1);
        const gap = prev ? new Date(a.started_at).getTime() - new Date(prev.finished_at).getTime() : null;
        return (
          <li key={a.attempt_number} className="rounded-md border bg-background/40" data-testid={`attempt-${a.attempt_number}`}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
              <span className="font-mono text-xs text-muted-foreground">#{a.attempt_number}</span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 text-xs font-medium",
                  a.succeeded ? "text-status-succeeded" : "text-status-dead",
                )}
              >
                <span aria-hidden className={cn("size-1.5 rounded-full", a.succeeded ? "bg-status-succeeded" : "bg-status-dead")} />
                {a.succeeded ? "Succeeded" : a.error_kind ? ERROR_KIND_LABEL[a.error_kind] : "Failed"}
              </span>
              <span className="text-xs text-muted-foreground">
                HTTP <HttpStatus code={a.response_status} />
              </span>
              <span className="font-mono text-xs tabular" title="Request sent to response received">
                {formatDuration(a.duration_ms)}
              </span>
              <span className="ml-auto flex items-center gap-3">
                {gap !== null && (
                  <span className="font-mono text-xs text-muted-foreground" title="Wait after the previous attempt (retry backoff)">
                    +{formatGap(gap)} after #{a.attempt_number - 1}
                  </span>
                )}
                <Time iso={a.started_at} relative={false} ms className="text-muted-foreground" />
              </span>
            </div>
            {(a.error_message || a.response_body) && (
              <div className="space-y-2 border-t px-3 py-2">
                {a.error_message && <p className="font-mono text-xs break-words text-muted-foreground">{a.error_message}</p>}
                {a.response_body && (
                  <details className="group">
                    <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                      <ChevronRightIcon className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
                      Response body
                      <span className="tabular">({new TextEncoder().encode(a.response_body).length} B, first 4 KB kept)</span>
                    </summary>
                    <pre className="mt-2 max-h-64 overflow-auto rounded border bg-background p-3 font-mono text-xs whitespace-pre-wrap break-all">
                      {a.response_body}
                    </pre>
                  </details>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
