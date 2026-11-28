"use client";

import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import type { DeliveryStatus, Stats } from "@/lib/api/types";
import { formatCount, formatDuration } from "@/lib/format";
import { STATUS_META, TONE_CLASSES } from "@/lib/status";

// Recharts styling from docs/UI.md §8: muted 12px axes, border-coloured grid,
// tooltips on the elevated surface, status colours for status data.
const axis = { stroke: "var(--hr-text-muted)", fontSize: 12, tickLine: false, axisLine: false } as const;
const tooltipStyle = {
  contentStyle: {
    background: "var(--hr-elevated)",
    border: "1px solid var(--hr-border)",
    borderRadius: 8,
    fontSize: 12,
    color: "var(--hr-text)",
  },
  labelStyle: { color: "var(--hr-text-muted)" },
  itemStyle: { color: "var(--hr-text)" },
  cursor: { fill: "var(--hr-elevated)", opacity: 0.4 },
} as const;

const ORDER: DeliveryStatus[] = ["succeeded", "dead", "scheduled", "pending", "queued", "in_flight", "cancelled"];

export function StatusBreakdownChart({ deliveries }: { deliveries: Stats["deliveries"] }) {
  const data = ORDER.map((s) => ({ status: s, label: STATUS_META[s].label, count: deliveries[s] }));
  return (
    <div className="h-56" role="img" aria-label="Deliveries by status">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }}>
          <CartesianGrid horizontal={false} stroke="var(--hr-border)" strokeOpacity={0.5} />
          <XAxis type="number" allowDecimals={false} {...axis} />
          <YAxis type="category" dataKey="label" width={76} {...axis} />
          <Tooltip {...tooltipStyle} formatter={(v) => [formatCount(Number(v)), "Deliveries"]} />
          <Bar dataKey="count" radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.status} fill={TONE_CLASSES[STATUS_META[d.status].tone].fill} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function LatencyChart({ latency }: { latency: Stats["latency_ms"] }) {
  const ok = latency.successful_attempts;
  const bad = latency.failed_attempts;
  const data = (["avg", "p50", "p95"] as const).map((k) => ({
    metric: k === "avg" ? "Average" : k,
    successful: ok[k],
    failed: bad[k],
  }));
  return (
    <div className="h-56" role="img" aria-label="Attempt latency, successful versus failed">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: 0, right: 8, top: 4, bottom: 4 }}>
          <CartesianGrid vertical={false} stroke="var(--hr-border)" strokeOpacity={0.5} />
          <XAxis dataKey="metric" {...axis} />
          <YAxis {...axis} width={56} tickFormatter={(v) => formatDuration(Number(v))} />
          <Tooltip {...tooltipStyle} formatter={(v, name) => [formatDuration(v === null ? null : Number(v)), name]} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "var(--hr-text-muted)" }} />
          <Bar name="Successful attempts" dataKey="successful" fill="var(--hr-accent)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          <Bar name="Failed attempts" dataKey="failed" fill="var(--hr-status-dead)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
