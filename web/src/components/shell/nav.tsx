"use client";

import { ActivityIcon, LayoutDashboardIcon, RadioTowerIcon, SettingsIcon, WebhookIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

export const PRIMARY_NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboardIcon },
  { href: "/events", label: "Events", icon: RadioTowerIcon },
  { href: "/deliveries", label: "Deliveries", icon: ActivityIcon },
  { href: "/endpoints", label: "Endpoints", icon: WebhookIcon },
] as const;

export const SECONDARY_NAV = [{ href: "/settings", label: "Settings", icon: SettingsIcon }] as const;

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
}

type Item = { href: string; label: string; icon: React.ComponentType<{ className?: string }> };

function NavLink({ item, onNavigate }: { item: Item; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = isActive(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors",
        active ? "bg-surface font-medium text-foreground" : "text-muted-foreground hover:bg-surface/60 hover:text-foreground",
      )}
    >
      {active && <span aria-hidden className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-brand" />}
      <Icon className={cn("size-4", active ? "text-brand-text" : "text-muted-foreground")} />
      {item.label}
    </Link>
  );
}

export function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5">
      {PRIMARY_NAV.map((item) => (
        <NavLink key={item.href} item={item} onNavigate={onNavigate} />
      ))}
      <div className="my-3 border-t" />
      {SECONDARY_NAV.map((item) => (
        <NavLink key={item.href} item={item} onNavigate={onNavigate} />
      ))}
    </nav>
  );
}
