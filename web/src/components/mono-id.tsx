import Link from "next/link";

import { CopyButton } from "@/components/copy-button";
import { shortId } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * A UUID in Geist Mono: shortened in dense views with the full value on
 * hover, optional link and copy button.
 */
export function MonoId({
  id,
  href,
  full = false,
  copy = false,
  className,
}: {
  id: string;
  href?: string;
  full?: boolean;
  copy?: boolean;
  className?: string;
}) {
  const text = full ? id : shortId(id);
  const inner = href ? (
    <Link href={href} title={id} className="text-brand-text hover:underline underline-offset-2">
      {text}
    </Link>
  ) : (
    <span title={id}>{text}</span>
  );
  return (
    <span className={cn("inline-flex items-center gap-1 font-mono text-xs", className)}>
      {inner}
      {copy && <CopyButton value={id} label="Copy ID" />}
    </span>
  );
}
