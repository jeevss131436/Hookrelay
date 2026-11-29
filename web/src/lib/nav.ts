import { ActivityIcon, LayoutDashboardIcon, RadioTowerIcon, SettingsIcon, WebhookIcon } from "lucide-react";

/** Dashboard sections, in dock order. */
export const VIEWS = [
  { href: "/", label: "Overview", short: "Overview", icon: LayoutDashboardIcon, description: "Delivery health, latency and recent failures." },
  { href: "/events", label: "Events", short: "Events", icon: RadioTowerIcon, description: "Everything ingested, with exact payloads." },
  { href: "/deliveries", label: "Deliveries", short: "Deliveries", icon: ActivityIcon, description: "Retry state and every attempt." },
  { href: "/endpoints", label: "Endpoints", short: "Endpoints", icon: WebhookIcon, description: "Destinations and signing secrets." },
  { href: "/settings", label: "Settings", short: "Settings", icon: SettingsIcon, description: "Connection and session." },
] as const;

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PaletteItem = { href: string; label: string; description: string; kind: "view" | "id" };

/**
 * Command palette results: sections matching every word of the query, and,
 * when the query is a UUID, direct links to that event, delivery or endpoint
 * (the API decides whether it exists; a wrong kind shows the not-found page).
 */
export function paletteResults(query: string): PaletteItem[] {
  const q = query.trim();
  if (UUID.test(q)) {
    const id = q.toLowerCase();
    return [
      { href: `/deliveries/${id}`, label: "Open delivery", description: id, kind: "id" },
      { href: `/events/${id}`, label: "Open event", description: id, kind: "id" },
      { href: `/endpoints/${id}`, label: "Open endpoint", description: id, kind: "id" },
    ];
  }
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const views: PaletteItem[] = VIEWS.map((v) => ({ href: v.href, label: v.label, description: v.description, kind: "view" }));
  const shortcuts: PaletteItem[] = [
    { href: "/deliveries?status=dead", label: "Dead deliveries", description: "Deliveries that gave up; retry them by hand.", kind: "view" },
    { href: "/deliveries?status=pending,queued,in_flight,scheduled", label: "Deliveries in progress", description: "Pending, queued, in flight or waiting to retry.", kind: "view" },
  ];
  return [...views, ...shortcuts].filter((item) => terms.every((t) => `${item.label} ${item.description}`.toLowerCase().includes(t)));
}
