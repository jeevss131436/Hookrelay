"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

import { cn } from "@/lib/utils";

/**
 * Polls by re-rendering the page's Server Components (router.refresh()) every
 * intervalMs. No WebSockets (IMPLEMENTATION_PLAN Phase 6).
 *
 * - Never overlaps: a tick is skipped while the previous refresh is pending,
 *   and the next tick is only scheduled after the current one ran.
 * - Stops while the tab is hidden; refreshes immediately when it is shown again.
 * - router.refresh() keeps client state (open dialogs, form input) intact.
 */
export function AutoRefresh({ intervalMs, className }: { intervalMs: number; className?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const pendingRef = useRef(false);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refresh = () => {
      if (pendingRef.current) return;
      pendingRef.current = true;
      startTransition(() => router.refresh());
    };

    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(tick, intervalMs);
    };

    function tick() {
      if (document.visibilityState !== "visible") return; // paused until visible again
      refresh();
      schedule();
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        refresh();
        schedule();
      } else {
        clearTimeout(timer);
      }
    };

    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs, router]);

  return (
    <span
      className={cn("inline-flex items-center gap-1.5 text-xs text-muted-foreground", className)}
      title={`Refreshes every ${Math.round(intervalMs / 1000)} s while this tab is visible`}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", pending ? "bg-status-active" : "bg-brand")} />
      <span>Live</span>
      <span className="sr-only" aria-live="polite">
        {pending ? "Refreshing" : ""}
      </span>
    </span>
  );
}
