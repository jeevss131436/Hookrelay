import { cn } from "@/lib/utils";

export function EventTypeChips({ types, max = 3 }: { types: string[]; max?: number }) {
  if (types.length === 0) return <span className="text-xs text-muted-foreground">All events</span>;
  const shown = types.slice(0, max);
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((t) => (
        <span key={t} className="rounded border bg-elevated/50 px-1.5 py-0.5 font-mono text-[11px]">
          {t}
        </span>
      ))}
      {types.length > max && <span className="text-xs text-muted-foreground">+{types.length - max}</span>}
    </span>
  );
}

export function EnabledPill({ enabled }: { enabled: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs", enabled ? "text-foreground" : "text-muted-foreground")}>
      <span aria-hidden className={cn("size-1.5 rounded-full", enabled ? "bg-status-succeeded" : "bg-status-cancelled")} />
      {enabled ? "Enabled" : "Disabled"}
    </span>
  );
}
