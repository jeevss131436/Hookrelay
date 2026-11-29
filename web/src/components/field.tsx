/** One row of a definition list on detail pages. */
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-3 py-2 text-sm">
      <dt className="pt-px text-xs text-muted-foreground">{label}</dt>
      {/* Detail columns are narrow: let timestamps wrap instead of overflowing. */}
      <dd className="min-w-0 break-words [&_time]:whitespace-normal">{children}</dd>
    </div>
  );
}
