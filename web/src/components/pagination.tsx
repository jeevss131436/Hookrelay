import Link from "next/link";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { type SearchParams, newerHref, olderHref, pageNumber } from "@/lib/filters";
import { cn } from "@/lib/utils";

/** Cursor pagination: newest first, "Newer" / "Older" (docs/API.md lists). */
export function Pagination({ path, searchParams, nextCursor }: { path: string; searchParams: SearchParams; nextCursor: string | null }) {
  const newer = newerHref(path, searchParams);
  const older = olderHref(path, searchParams, nextCursor);
  if (!newer && !older) return null;
  const btn = buttonVariants({ variant: "outline", size: "sm" });
  const disabled = "pointer-events-none opacity-40";
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-2 pt-4">
      {newer ? (
        <Link href={newer} className={btn}>
          <ChevronLeftIcon /> Newer
        </Link>
      ) : (
        <span aria-disabled className={cn(btn, disabled)}>
          <ChevronLeftIcon /> Newer
        </span>
      )}
      <span className="text-xs text-muted-foreground tabular">Page {pageNumber(searchParams)}</span>
      {older ? (
        <Link href={older} className={btn}>
          Older <ChevronRightIcon />
        </Link>
      ) : (
        <span aria-disabled className={cn(btn, disabled)}>
          Older <ChevronRightIcon />
        </span>
      )}
    </nav>
  );
}
