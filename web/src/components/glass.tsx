import Link from "next/link";

import { Counter, type CounterFormat } from "@/components/ui/glassy-dashboard";
import { cn } from "@/lib/utils";

/**
 * Server-safe glass building blocks (glass.css). Interactive pieces (shell,
 * charts, counters) live in components/ui/glassy-dashboard.tsx.
 */

export function Panel({
  title,
  subtitle,
  action,
  className,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("gd-panel p-4", className)} data-gd-enter="">
      <header className="gd-panel-head">
        <div className="min-w-0">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export type MetricTone = "brand" | "succeeded" | "dead";

/** Metric card. `value` animates once (Counter); null shows "—". */
export function Metric({
  title,
  icon,
  value,
  format,
  caption,
  pill,
  pillSeries,
  tone,
}: {
  title: string;
  icon: React.ReactNode;
  value: number | null;
  format?: CounterFormat;
  caption?: React.ReactNode;
  pill?: string;
  pillSeries?: "succeeded" | "dead" | "waiting";
  tone?: MetricTone;
}) {
  return (
    <article className="gd-metric" data-tone={tone} data-gd-enter="">
      <div className="gd-metric-head">
        <span>{title}</span>
        <span className="gd-metric-icon" aria-hidden="true">
          {icon}
        </span>
      </div>
      <strong className="gd-metric-value">
        <Counter value={value} format={format} />
      </strong>
      <div className="gd-metric-caption">
        {pill && (
          <span className="gd-pill" style={pillSeries ? ({ "--gd-pill": `var(--hr-status-${pillSeries})` } as React.CSSProperties) : undefined}>
            {pill}
          </span>
        )}
        {caption && <span>{caption}</span>}
      </div>
    </article>
  );
}

/** Segmented control of links (e.g. time range). */
export function Segmented({ label, items }: { label: string; items: { href: string; label: string; current: boolean }[] }) {
  return (
    <div role="group" aria-label={label} className="gd-period">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={i.current ? "true" : undefined} className="font-mono">
          {i.label}
        </Link>
      ))}
    </div>
  );
}
