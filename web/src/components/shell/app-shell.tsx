"use client";

import { MenuIcon } from "lucide-react";
import { useState } from "react";

import { BrandLogo } from "@/components/brand/brand-logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

import { NavLinks } from "./nav";

function Brand({ projectLabel }: { projectLabel: string | null }) {
  return (
    <div className="flex items-center gap-2.5 px-1">
      <BrandLogo variant="icon" width={28} className="rounded-md" />
      <div className="min-w-0 leading-tight">
        <p className="text-sm font-semibold tracking-tight">HookRelay</p>
        <p className="truncate text-xs text-muted-foreground">{projectLabel ?? "Dashboard"}</p>
      </div>
    </div>
  );
}

/**
 * Sidebar on md+; a top bar with a slide-out sheet below md (docs/UI.md §6).
 * `context` is the server-rendered connection status.
 */
export function AppShell({
  projectLabel,
  context,
  children,
}: {
  projectLabel: string | null;
  context: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="min-h-svh md:grid md:grid-cols-[240px_1fr]">
      <aside className="sticky top-0 hidden h-svh flex-col gap-6 border-r bg-sidebar px-3 py-4 md:flex">
        <Brand projectLabel={projectLabel} />
        <NavLinks />
        <div className="rounded-md border bg-surface/40 p-2.5">{context}</div>
      </aside>

      <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b bg-background/95 px-4 md:hidden">
        <Brand projectLabel={projectLabel} />
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger render={<Button variant="ghost" size="icon" aria-label="Open navigation" />}>
            <MenuIcon />
          </SheetTrigger>
          <SheetContent side="left" className="flex w-64 flex-col gap-6 bg-sidebar px-3 py-4">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <SheetDescription className="sr-only">Dashboard sections</SheetDescription>
            <Brand projectLabel={projectLabel} />
            <NavLinks onNavigate={() => setOpen(false)} />
            <div className="rounded-md border bg-surface/40 p-2.5">{context}</div>
          </SheetContent>
        </Sheet>
      </header>

      <main className="min-w-0 px-4 py-6 md:px-8">
        <div className="mx-auto max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
