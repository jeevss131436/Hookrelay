"use client";

import { AlertTriangleIcon, RotateCwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition } from "react";

import { Button } from "@/components/ui/button";

/**
 * Last-resort boundary for unexpected errors (API errors are rendered inline
 * by each page). In production Next.js hides the message; the digest
 * identifies the server log entry.
 */
export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-2 rounded-lg border bg-card px-6 py-20 text-center">
      <AlertTriangleIcon className="size-5 text-status-dead" aria-hidden />
      <p className="text-sm font-medium">Something went wrong</p>
      <p className="max-w-md text-sm text-muted-foreground">This page failed to render. Trying again usually helps.</p>
      {error.digest && <p className="font-mono text-xs text-muted-foreground">digest {error.digest}</p>}
      <Button
        variant="outline"
        size="sm"
        className="mt-2"
        onClick={() =>
          startTransition(() => {
            router.refresh();
            reset();
          })
        }
      >
        <RotateCwIcon /> Try again
      </Button>
    </div>
  );
}
