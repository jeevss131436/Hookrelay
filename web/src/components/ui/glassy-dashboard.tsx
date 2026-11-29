"use client";

/**
 * HookRelay glass dashboard. Adapted from the 21st.dev "Glassy Dashboard"
 * component: its frosted stage, glass top bar, side and bottom docks with a
 * sliding indicator, panels, metrics, stacked bar and ring charts, animated
 * counters and staggered entrances, re-skinned in Midnight Indigo (glass.css)
 * and driven by real API data instead of the component's sample workspace.
 *
 * Differences from the original, on purpose:
 * - Routes are real Next.js pages (links), not hash views; the sample data,
 *   CSV export and work board are gone.
 * - The "ask" search opens a command palette that jumps to sections or, given
 *   a UUID, straight to that delivery, event or endpoint.
 * - Notifications list recent dead deliveries from the API.
 * - Theme persists in the hr_theme cookie (server-rendered, no flash).
 * - Animations only run on navigation (not on every poll) and are skipped for
 *   prefers-reduced-motion.
 */

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { BellIcon, ChevronRightIcon, LogOutIcon, MoonIcon, SearchIcon, SunIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";

import { BrandLogo } from "@/components/brand/brand-logo";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { logout } from "@/lib/auth/actions";
import { formatRelative } from "@/lib/format";
import { VIEWS, isActive, paletteResults } from "@/lib/nav";
import { THEME_COOKIE, type Theme, themeAttributes } from "@/lib/theme";
import { cn } from "@/lib/utils";

gsap.registerPlugin(useGSAP);

// ---------------------------------------------------------------------------
// Motion
// ---------------------------------------------------------------------------

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return reduced;
}

const FORMATS = {
  number: (v: number) => Math.round(v).toLocaleString("en-US"),
  percent: (v: number) => `${(v * 100).toFixed(1)}%`,
  ms: (v: number) => (v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(2)} s`),
} as const;

export type CounterFormat = keyof typeof FORMATS;

/**
 * Animated number (counts up once when it first appears). Later value changes
 * from polling are applied directly, without re-animating. null renders "—".
 */
export function Counter({ value, format = "number" }: { value: number | null; format?: CounterFormat }) {
  const reduced = useReducedMotion();
  // While the entrance tween runs this holds the in-between number; otherwise
  // the real value is shown (server render, reduced motion, later polls).
  const [tweening, setTweening] = useState<number | null>(null);
  const animated = useRef(false);

  useEffect(() => {
    if (animated.current || reduced || value === null) return;
    animated.current = true;
    const state = { v: 0 };
    const tween = gsap.to(state, {
      v: value,
      duration: 0.75,
      ease: "power3.out",
      onUpdate: () => setTweening(state.v),
      onComplete: () => setTweening(null),
    });
    return () => {
      tween.kill();
      setTweening(null);
    };
  }, [value, reduced]);

  const final = value === null ? "—" : FORMATS[format](value);
  const text = value === null ? "—" : tweening === null ? final : FORMATS[format](tweening);
  return (
    <>
      <span aria-hidden="true">{text}</span>
      <span className="sr-only">{final}</span>
    </>
  );
}

// ---------------------------------------------------------------------------
// Charts
// ---------------------------------------------------------------------------

export type Series = "succeeded" | "waiting" | "active" | "dead" | "cancelled" | "brand";

export function Legend({ entries }: { entries: { label: string; series: Series }[] }) {
  return (
    <div className="gd-legend">
      {entries.map(({ label, series }) => (
        <span key={label}>
          <i data-series={series} aria-hidden="true" />
          {label}
        </span>
      ))}
    </div>
  );
}

/**
 * Grouped columns (one column per group, one bar per series), in the visual
 * language of the original StackChart. Hover or focus a column to read it.
 */
export function GroupedBars({
  title,
  groups,
  series,
  format = "number",
}: {
  title: string;
  groups: { label: string; values: (number | null)[] }[];
  series: { label: string; series: Series; hatch?: boolean }[];
  format?: CounterFormat;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...groups.flatMap((g) => g.values.map((v) => v ?? 0))) * 1.1;
  const fmt = (v: number | null) => (v === null ? "—" : FORMATS[format](v));
  const selected = active === null ? undefined : groups[active];

  return (
    <figure aria-label={title}>
      <div className="gd-stack-meta">
        <Legend entries={series.map((s) => ({ label: s.label, series: s.series }))} />
        {selected && (
          <span className="gd-chart-readout">
            {selected.label} · {selected.values.map((v, i) => `${series[i].label} ${fmt(v)}`).join(" · ")}
          </span>
        )}
      </div>
      <div className="gd-stack-plot" style={{ "--gd-series-count": groups.length } as CSSProperties} onMouseLeave={() => setActive(null)}>
        {groups.map((g, i) => (
          <button
            key={g.label}
            type="button"
            className="gd-stack-column"
            aria-pressed={active === i}
            aria-label={`${g.label}: ${g.values.map((v, j) => `${series[j].label} ${fmt(v)}`).join(", ")}`}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
            onMouseEnter={() => setActive(i)}
            onClick={() => setActive(i)}
          >
            <span className="gd-stack-track" aria-hidden="true">
              {g.values.map((v, j) => (
                <span
                  key={series[j].label}
                  className="gd-stack-bar"
                  data-series={series[j].series}
                  data-hatch={series[j].hatch ? "true" : undefined}
                  style={{ height: `${((v ?? 0) / max) * 100}%`, opacity: v === null ? 0 : 1 }}
                />
              ))}
            </span>
            <span className="gd-stack-label" aria-hidden="true">
              {g.label}
            </span>
          </button>
        ))}
      </div>
    </figure>
  );
}

/** Donut of parts of a whole (the original DeviceChart), with a selectable legend. */
export function Ring({
  title,
  totalLabel,
  parts,
}: {
  title: string;
  totalLabel: string;
  parts: { key: string; label: string; value: number; series: Series }[];
}) {
  const maskId = `gd-ring-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [active, setActive] = useState<number | null>(null);
  const total = parts.reduce((s, p) => s + p.value, 0);
  const pct = parts.map((p) => (total > 0 ? (p.value / total) * 100 : 0));
  const visible = parts.map((p, i) => ({ ...p, pct: pct[i], offset: pct.slice(0, i).reduce((s, v) => s + v, 0) }));

  return (
    <div className="gd-ring-wrap" aria-label={title} role="group">
      <div className="gd-ring">
        <svg viewBox="0 0 124 124" aria-hidden="true">
          <defs>
            <mask id={maskId}>
              <circle className="gd-ring-draw" cx="62" cy="62" r="47" fill="none" stroke="white" strokeWidth="15" pathLength="100" strokeDasharray="100 0" transform="rotate(-90 62 62)" />
            </mask>
          </defs>
          <circle cx="62" cy="62" r="47" fill="none" stroke="var(--gd-track)" strokeWidth="14" />
          <g mask={`url(#${maskId})`} transform="rotate(-90 62 62)">
            {visible.map((p, i) =>
              p.pct > 0 ? (
                <circle
                  key={p.key}
                  cx="62"
                  cy="62"
                  r="47"
                  pathLength="100"
                  fill="none"
                  strokeWidth="14"
                  data-series={p.series}
                  className="gd-ring-segment"
                  data-muted={active !== null && i !== active}
                  strokeDasharray={`${Math.max(0, p.pct - (p.pct > 2 ? 0.9 : 0))} 100`}
                  strokeDashoffset={-p.offset}
                />
              ) : null,
            )}
          </g>
        </svg>
        <div className="gd-ring-total">
          <strong>{active === null ? <Counter value={total} /> : parts[active].value.toLocaleString("en-US")}</strong>
          <span>{active === null ? totalLabel : parts[active].label}</span>
        </div>
      </div>
      <div className="gd-ring-list">
        {visible.map((p, i) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={active === i}
            aria-label={`${p.label}: ${p.value.toLocaleString("en-US")} (${p.pct.toFixed(1)}%)`}
            onClick={() => setActive(active === i ? null : i)}
          >
            <span>
              <i data-series={p.series} aria-hidden="true" />
              {p.label}
            </span>
            <span className="gd-track" aria-hidden="true">
              <i data-series={p.series} style={{ width: `${p.pct}%` }} />
            </span>
            <strong>{p.value.toLocaleString("en-US")}</strong>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Navigation dock
// ---------------------------------------------------------------------------

function Dock({ side = false }: { side?: boolean }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  const marker = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const container = nav.current;
    const indicator = marker.current;
    if (!container || !indicator) return;
    const adjust = () => {
      const current = container.querySelector<HTMLElement>('[aria-current="page"]');
      if (!current) {
        indicator.dataset.ready = "false";
        indicator.style.visibility = "hidden";
        return;
      }
      indicator.style.visibility = "";
      indicator.style.width = `${current.offsetWidth}px`;
      indicator.style.height = `${current.offsetHeight}px`;
      indicator.style.transform = `translate(${current.offsetLeft}px, ${current.offsetTop}px)`;
      indicator.dataset.ready = "true";
    };
    const observer = new ResizeObserver(adjust);
    observer.observe(container);
    container.querySelectorAll("a").forEach((a) => observer.observe(a));
    adjust();
    return () => observer.disconnect();
  }, [pathname]);

  return (
    <nav ref={nav} className={side ? "gd-dock gd-dock-side" : "gd-dock gd-dock-bottom"} aria-label={side ? "Sections (shortcuts)" : "Sections"}>
      <span ref={marker} className="gd-dock-indicator" aria-hidden="true" />
      {VIEWS.map(({ href, label, short, icon: Icon }) => (
        <Link key={href} href={href} aria-label={label} aria-current={isActive(pathname, href) ? "page" : undefined}>
          <Icon aria-hidden="true" />
          <span className="gd-dock-text" aria-hidden="true">
            {label}
          </span>
          <span className="gd-dock-short" aria-hidden="true">
            {short}
          </span>
          {side && (
            <span className="gd-dock-tip" aria-hidden="true">
              {label}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Command palette and notifications
// ---------------------------------------------------------------------------

function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const results = useMemo(() => paletteResults(query), [query]);
  const go = (href: string) => {
    onOpenChange(false);
    setQuery("");
    router.push(href);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => (onOpenChange(o), o ? null : setQuery(""))}>
      <DialogContent className="gap-3 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Go to</DialogTitle>
          <DialogDescription>Search sections, or paste an event, delivery or endpoint ID.</DialogDescription>
        </DialogHeader>
        <label className="flex items-center gap-2 rounded-full border bg-background/60 px-3">
          <SearchIcon className="size-4 text-muted-foreground" aria-hidden />
          <input
            autoFocus
            type="search"
            aria-label="Search sections or paste an ID"
            placeholder="Deliveries, dead, 5f1ef97d-…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results[0]) {
                e.preventDefault();
                go(results[0].href);
              }
            }}
            className="h-10 min-w-0 flex-1 bg-transparent font-mono text-sm outline-none placeholder:text-muted-foreground"
          />
        </label>
        <ul className="grid gap-1.5" role="list">
          {results.map((r) => (
            <li key={r.href}>
              <button
                type="button"
                onClick={() => go(r.href)}
                className="flex w-full items-center gap-3 rounded-xl border bg-background/40 px-3 py-2.5 text-left hover:bg-elevated"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{r.label}</span>
                  <span className={cn("block truncate text-xs text-muted-foreground", r.kind === "id" && "font-mono")}>{r.description}</span>
                </span>
                <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
          {results.length === 0 && <li className="px-1 py-2 text-sm text-muted-foreground">No matching sections.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

export type DeadNotice = { id: string; event_type: string; last_status_code: number | null; last_error: string | null; updated_at: string };

function Notifications({ open, onOpenChange, items }: { open: boolean; onOpenChange: (o: boolean) => void; items: DeadNotice[] }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-3 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Notifications</DialogTitle>
          <DialogDescription>Deliveries that gave up recently. Open one to see why and retry it.</DialogDescription>
        </DialogHeader>
        {items.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">You&apos;re all caught up: no dead deliveries.</p>
        ) : (
          <ul className="grid gap-1.5" role="list">
            {items.map((d) => (
              <li key={d.id}>
                <Link
                  href={`/deliveries/${d.id}`}
                  onClick={() => onOpenChange(false)}
                  className="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2.5 hover:bg-elevated"
                >
                  <span aria-hidden className="size-2 rounded-full bg-status-dead" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{d.event_type}</span>
                    <span className="block truncate font-mono text-xs text-muted-foreground">
                      {d.last_status_code ?? "no response"} · {d.last_error ?? "—"} · {formatRelative(d.updated_at)}
                    </span>
                  </span>
                  <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Link href="/deliveries?status=dead" onClick={() => onOpenChange(false)} className="text-sm text-brand-text hover:underline">
          View all dead deliveries
        </Link>
      </DialogContent>
    </Dialog>
  );
}

function ThemeToggle({ theme }: { theme: Theme }) {
  const router = useRouter();
  // The server-rendered theme, overridden locally right after a click (until
  // the refresh brings the new server value, which then matches).
  const [override, setOverride] = useState<Theme | null>(null);
  const current = override ?? theme;
  const next: Theme = current === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="gd-icon-button"
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      onClick={() => {
        const html = document.documentElement;
        const attrs = themeAttributes(next);
        html.classList.toggle("dark", attrs.className === "dark");
        html.dataset.theme = next;
        const secure = location.protocol === "https:" ? "; Secure" : "";
        document.cookie = `${THEME_COOKIE}=${next}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
        setOverride(next);
        router.refresh(); // re-render server parts (toasts) with the new theme
      }}
    >
      {current === "dark" ? <SunIcon aria-hidden="true" /> : <MoonIcon aria-hidden="true" />}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------

export type Connection = { state: "ok" } | { state: "degraded"; detail: string } | { state: "down"; detail: string };

const CONNECTION = {
  ok: { dot: "bg-status-succeeded", label: "API connected" },
  degraded: { dot: "bg-status-waiting", label: "API degraded" },
  down: { dot: "bg-status-dead", label: "API unreachable" },
} as const;

export function GlassShell({
  projectLabel,
  connection,
  apiHost,
  deadDeliveries,
  theme,
  children,
}: {
  projectLabel: string | null;
  connection: Connection;
  apiHost: string | null;
  deadDeliveries: DeadNotice[];
  theme: Theme;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const reduced = useReducedMotion();
  const content = useRef<HTMLDivElement>(null);
  const [palette, setPalette] = useState(false);
  const [notices, setNotices] = useState(false);
  const [seen, setSeen] = useState<string | null>(null);
  const newest = deadDeliveries[0]?.id ?? null;
  const unread = newest !== null && newest !== seen;

  // ⌘K / Ctrl+K opens the palette.
  const onKey = useCallback((e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      setPalette(true);
    }
  }, []);
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  // Staggered entrance on client-side navigation only: never on polling
  // refreshes, and never on the initial page load, where GSAP's inline styles
  // would race React hydration of streamed content (hydration mismatches).
  // Keyed on an actual pathname change, so Strict Mode's double effect run
  // in development doesn't count as a navigation either.
  const lastPath = useRef(pathname);
  useGSAP(
    () => {
      if (lastPath.current === pathname) return;
      lastPath.current = pathname;
      const layer = content.current;
      if (!layer || reduced) return;
      const tl = gsap.timeline({ defaults: { ease: "power3.out" } });
      tl.fromTo(layer, { opacity: 0.6 }, { opacity: 1, duration: 0.3, clearProps: "opacity" }, 0);
      const enter = layer.querySelectorAll("[data-gd-enter]");
      if (enter.length) tl.from(enter, { y: 16, opacity: 0, stagger: 0.04, duration: 0.48, clearProps: "transform,opacity" }, 0.03);
      const bars = layer.querySelectorAll(".gd-stack-bar");
      if (bars.length) tl.from(bars, { scaleY: 0, stagger: 0.03, duration: 0.45, clearProps: "transform" }, 0.15);
      const tracks = layer.querySelectorAll(".gd-track > i");
      if (tracks.length) tl.from(tracks, { scaleX: 0, stagger: 0.04, duration: 0.55, clearProps: "transform" }, 0.18);
      const ring = layer.querySelector(".gd-ring-draw");
      if (ring) tl.fromTo(ring, { attr: { "stroke-dasharray": "0 100" } }, { attr: { "stroke-dasharray": "100 0" }, duration: 0.75 }, 0.15);
    },
    { scope: content, dependencies: [pathname, reduced], revertOnUpdate: true },
  );

  const c = CONNECTION[connection.state];

  return (
    <div className="gd-app" style={{ "--gd-frost": "14px" } as CSSProperties}>
      <div className="gd-surround">
        <header className="gd-top">
          <Link href="/" className="gd-brand" aria-label="HookRelay overview">
            <BrandLogo variant="icon" width={34} className="rounded-full" />
            <span className="min-w-0">
              <strong>HookRelay</strong>
              <small className="truncate">{projectLabel ?? "Webhook delivery"}</small>
            </span>
          </Link>
          <button type="button" className="gd-ask" aria-label="Go to a section or ID" onClick={() => setPalette(true)}>
            <span className="gd-orb" aria-hidden="true" />
            <span className="gd-prompt">Go to a section, or paste an ID…</span>
            <kbd className="gd-kbd" aria-hidden="true">
              ⌘K
            </kbd>
          </button>
          <div className="gd-top-actions">
            <ThemeToggle theme={theme} />
            <button
              type="button"
              className="gd-icon-button"
              aria-label={unread ? `Notifications: ${deadDeliveries.length} dead deliveries` : "Notifications"}
              onClick={() => {
                setSeen(newest);
                setNotices(true);
              }}
            >
              <BellIcon aria-hidden="true" />
              {unread && <i className="gd-notice-dot" aria-hidden="true" />}
            </button>
          </div>
        </header>

        <div className="gd-stage-wrap">
          <Dock side />
          <main className="gd-stage">
            <div className="gd-stage-scroll">
              <div ref={content} key={pathname}>
                {children}
              </div>
            </div>
          </main>
          <Dock />
        </div>

        <footer className="gd-footer">
          <div className="gd-footer-group">
            <span className="gd-chip" title={connection.state === "ok" ? "PostgreSQL and Redis are reachable" : connection.detail}>
              <span aria-hidden className={cn("size-1.5 rounded-full", c.dot)} />
              {c.label}
              {apiHost && <span className="font-mono text-muted-foreground">{apiHost}</span>}
            </span>
            {connection.state !== "ok" && <span className="gd-chip text-muted-foreground">{connection.detail}</span>}
          </div>
          <form action={logout} className="gd-footer-group">
            <span className="gd-chip">
              <LogOutIcon className="size-3" aria-hidden />
              <button type="submit">Sign out</button>
            </span>
          </form>
        </footer>
      </div>

      <CommandPalette open={palette} onOpenChange={setPalette} />
      <Notifications open={notices} onOpenChange={setNotices} items={deadDeliveries} />
    </div>
  );
}
