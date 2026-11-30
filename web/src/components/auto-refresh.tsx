"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

import { formatInterval, startPolling } from "@/lib/poll";
import { cn } from "@/lib/utils";

/**
 * Polls by re-rendering the page's Server Components (router.refresh()) every
 * intervalMs. No WebSockets (IMPLEMENTATION_PLAN Phase 6). The rules (no
 * overlap, paused while hidden, catch-up on return, cleanup) live in
 * lib/poll.ts; a new intervalMs (e.g. a different Overview range) restarts
 * the schedule. router.refresh() keeps client state (open dialogs, input).
 */
export function AutoRefresh({ intervalMs, className }: { intervalMs: number; className?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const pendingRef = useRef(false);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  useEffect(
    () =>
      startPolling({
        intervalMs,
        isBusy: () => pendingRef.current,
        refresh: () => {
          pendingRef.current = true;
          startTransition(() => router.refresh());
        },
      }),
    [intervalMs, router],
  );

  return (
    <span
      className={cn("inline-flex items-center gap-1.5 text-xs text-muted-foreground", className)}
      title={`Refreshes every ${formatInterval(intervalMs)} while this tab is visible`}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", pending ? "bg-status-active" : "bg-brand")} />
      <span>Live</span>
      <span className="sr-only" aria-live="polite">
        {pending ? "Refreshing" : ""}
      </span>
    </span>
  );
}
