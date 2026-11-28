"use client";

import { SearchIcon, XIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DELIVERY_STATUSES, type DeliveryStatus } from "@/lib/api/types";
import { STATUS_META, TONE_CLASSES } from "@/lib/status";
import { cn } from "@/lib/utils";

/**
 * Filter state lives in the URL (shareable, survives refresh and polling).
 * Changing any filter drops the pagination cursor and history.
 */
export function useUrlFilters() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();

  const update = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      next.delete("cursor");
      next.delete("prev");
      for (const [k, v] of Object.entries(changes)) {
        if (v === null || v === "") next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
    },
    [params, pathname, router],
  );

  return { params, update, pending };
}

/** Text filter applied 400 ms after typing stops (debounced). */
export function DebouncedTextFilter({
  name,
  label,
  placeholder,
  pattern,
}: {
  name: string;
  label: string;
  placeholder?: string;
  /**
   * Only values matching this regular expression (source string) are applied;
   * the API would reject others. A string, not a RegExp, because Server
   * Components can only pass serializable props.
   */
  pattern?: string;
}) {
  const re = useMemo(() => (pattern ? new RegExp(pattern) : undefined), [pattern]);
  const { params, update } = useUrlFilters();
  const current = params.get(name) ?? "";
  const [value, setValue] = useState(current);
  const lastApplied = useRef(current);
  const id = useId();

  // Follow external changes (e.g. "Clear filters").
  useEffect(() => {
    if (current !== lastApplied.current) {
      lastApplied.current = current;
      setValue(current);
    }
  }, [current]);

  useEffect(() => {
    const v = value.trim();
    if (v === lastApplied.current) return;
    if (v && re && !re.test(v)) return;
    const t = setTimeout(() => {
      lastApplied.current = v;
      update({ [name]: v || null });
    }, 400);
    return () => clearTimeout(t);
  }, [value, name, re, update]);

  const invalid = value.trim() !== "" && re !== undefined && !re.test(value.trim());
  return (
    <div className="relative w-full sm:w-56">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        id={id}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={invalid || undefined}
        className="h-8 pl-8 font-mono text-xs"
      />
    </div>
  );
}

// <input type="datetime-local"> values are read and written as UTC, like
// every timestamp in the dashboard.
export function isoToUtcInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 16);
}

export function utcInputToIso(v: string): string | null {
  if (!v) return null;
  const d = new Date(v + ":00Z");
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function DateRangeFilter() {
  const { params, update } = useUrlFilters();
  const id = useId();
  const after = isoToUtcInput(params.get("created_after"));
  const before = isoToUtcInput(params.get("created_before"));
  const field = (key: "created_after" | "created_before", label: string, value: string) => (
    <div className="flex items-center gap-1.5">
      <label htmlFor={`${id}-${key}`} className="text-xs text-muted-foreground">
        {label}
      </label>
      <Input
        id={`${id}-${key}`}
        type="datetime-local"
        value={value}
        onChange={(e) => update({ [key]: utcInputToIso(e.target.value) })}
        className="h-8 w-[11.5rem] font-mono text-xs [color-scheme:dark]"
      />
    </div>
  );
  return (
    <fieldset className="flex flex-wrap items-center gap-2">
      <legend className="sr-only">Created between (UTC)</legend>
      {field("created_after", "From", after)}
      {field("created_before", "To", before)}
      <span className="text-xs text-muted-foreground">UTC</span>
    </fieldset>
  );
}

export function StatusFilter() {
  const { params, update } = useUrlFilters();
  const selected = new Set((params.get("status") ?? "").split(",").filter(Boolean) as DeliveryStatus[]);
  const toggle = (s: DeliveryStatus) => {
    const next = new Set(selected);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    update({ status: DELIVERY_STATUSES.filter((x) => next.has(x)).join(",") || null });
  };
  return (
    <div role="group" aria-label="Status" className="flex flex-wrap gap-1">
      {DELIVERY_STATUSES.map((s) => {
        const on = selected.has(s);
        const tone = TONE_CLASSES[STATUS_META[s].tone];
        return (
          <button
            key={s}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(s)}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none",
              on ? tone.badge : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <span aria-hidden className={cn("size-1.5 rounded-full", tone.dot)} />
            {STATUS_META[s].label}
          </button>
        );
      })}
    </div>
  );
}

export function EndpointFilter({ endpoints }: { endpoints: { id: string; url: string }[] }) {
  const { params, update } = useUrlFilters();
  const current = params.get("endpoint_id") ?? "all";
  const known = endpoints.some((e) => e.id === current);
  const items = [
    { value: "all", label: "All endpoints" },
    ...endpoints.map((e) => ({ value: e.id, label: e.url.replace(/^https?:\/\//, "") })),
    ...(current !== "all" && !known ? [{ value: current, label: `${current.slice(0, 8)}… (deleted)` }] : []),
  ];
  return (
    <Select items={items} value={current} onValueChange={(v) => update({ endpoint_id: v && v !== "all" ? String(v) : null })}>
      <SelectTrigger size="sm" className="w-full font-mono text-xs sm:w-64" aria-label="Endpoint">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((i) => (
          <SelectItem key={i.value} value={i.value} className="font-mono text-xs">
            {i.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ClearFilters({ keys }: { keys: string[] }) {
  const { params, update, pending } = useUrlFilters();
  if (!keys.some((k) => params.has(k))) return null;
  return (
    <Button variant="ghost" size="sm" disabled={pending} onClick={() => update(Object.fromEntries(keys.map((k) => [k, null])))}>
      <XIcon /> Clear filters
    </Button>
  );
}
