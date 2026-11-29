import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** The glass view header: large title, one-line description, actions on the right. */
export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumb?: { label: string; href: string };
  className?: string;
}) {
  return (
    <header className={cn("gd-view-head", className)} data-gd-enter="">
      <div className="min-w-0">
        {breadcrumb && (
          <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
            <Link href={breadcrumb.href} className="hover:text-foreground">
              {breadcrumb.label}
            </Link>
            <ChevronRightIcon className="size-3" aria-hidden />
          </nav>
        )}
        <h1 className="truncate">{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="gd-view-actions">{actions}</div>}
    </header>
  );
}
