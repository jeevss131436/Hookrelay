"use client";

import { AlertTriangleIcon, InboxIcon, RotateCwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { Button } from "@/components/ui/button";
import { type SerializedApiError, describeApiError } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

export function EmptyState({
  title,
  description,
  action,
  icon = <InboxIcon />,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** A rendered element: Server Components can't pass component functions to this one. */
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 px-6 py-14 text-center", className)}>
      <span className="text-muted-foreground [&_svg]:size-5" aria-hidden>
        {icon}
      </span>
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** API failure with a "Try again" that re-fetches the server data. */
export function ErrorState({ error, title = "Couldn't load this data", className }: { error: SerializedApiError; title?: string; className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div role="alert" className={cn("flex flex-col items-center justify-center gap-2 px-6 py-14 text-center", className)}>
      <AlertTriangleIcon className="size-5 text-status-dead" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      <p className="max-w-md text-sm text-muted-foreground">{describeApiError(error)}</p>
      {error.requestId && <p className="font-mono text-xs text-muted-foreground">request {error.requestId}</p>}
      <Button variant="outline" size="sm" className="mt-2" disabled={pending} onClick={() => start(() => router.refresh())}>
        <RotateCwIcon className={cn(pending && "animate-spin")} />
        Try again
      </Button>
    </div>
  );
}
