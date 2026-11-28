import { SearchXIcon } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border bg-card px-6 py-20 text-center">
      <SearchXIcon className="size-5 text-muted-foreground" aria-hidden />
      <p className="text-sm font-medium">Not found</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        It doesn&apos;t exist in this project, or it was deleted. IDs from another project are never shown.
      </p>
      <Link href="/" className={buttonVariants({ variant: "outline", size: "sm", className: "mt-2" })}>
        Back to overview
      </Link>
    </div>
  );
}
