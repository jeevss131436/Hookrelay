import { formatDateTime, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Server-rendered timestamp. Relative ("3m ago") with the absolute UTC time on
 * hover; polling keeps the relative text fresh. Rendered on the server only,
 * so there is no hydration mismatch.
 */
export function Time({ iso, relative = true, ms = false, className }: { iso: string | null; relative?: boolean; ms?: boolean; className?: string }) {
  if (!iso) return <span className={cn("text-muted-foreground", className)}>—</span>;
  const absolute = formatDateTime(iso, { ms });
  return (
    <time dateTime={iso} title={absolute} className={cn("font-mono text-xs whitespace-nowrap", className)}>
      {relative ? formatRelative(iso) : absolute}
    </time>
  );
}
