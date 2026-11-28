import type { DeliveryStatus } from "@/lib/api/types";
import { STATUS_META, TONE_CLASSES, httpStatusTone } from "@/lib/status";
import { cn } from "@/lib/utils";

/** Delivery status: coloured dot + label (never colour alone). */
export function StatusBadge({ status, className }: { status: DeliveryStatus; className?: string }) {
  const meta = STATUS_META[status];
  const tone = TONE_CLASSES[meta.tone];
  return (
    <span
      title={meta.description}
      data-status={status}
      className={cn(
        "inline-flex h-5 items-center gap-1.5 rounded-full border px-2 text-xs font-medium whitespace-nowrap",
        tone.badge,
        className,
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", tone.dot)} />
      {meta.label}
    </span>
  );
}

/** An HTTP response status code, coloured by class; "—" when there was no response. */
export function HttpStatus({ code, className }: { code: number | null | undefined; className?: string }) {
  const tone = httpStatusTone(code);
  if (!tone) return <span className={cn("font-mono text-xs text-muted-foreground", className)}>—</span>;
  return <span className={cn("font-mono text-xs tabular", TONE_CLASSES[tone].text, className)}>{code}</span>;
}
