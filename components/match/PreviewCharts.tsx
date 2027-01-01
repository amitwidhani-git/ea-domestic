import type { PreviewData } from "@/lib/matchReports/previewTypes";

/** EdgeIQ's goal expectations — the preview's "goals" lead chart. */
/** `inline`: sits inside an article section, so its title is a small label, not a heading. */
export function GoalsChart({ data, inline = false }: { data: PreviewData; inline?: boolean }) {
  const { goals, home, away } = data;
  if (!goals) return null;
  return (
    <div className="space-y-3">
      {inline
        ? <p className="font-body text-xs font-medium text-muted">EdgeIQ&apos;s goal expectations</p>
        : <h3 className="font-body text-[15px] font-semibold leading-tight text-ink">EdgeIQ&apos;s goal expectations</h3>}
      <div className="flex items-baseline justify-between font-data text-xs">
        <span>{home} <b className="text-sm text-ink">{goals.home}</b> xG</span>
        <span>{away} <b className="text-sm text-ink">{goals.away}</b> xG</span>
      </div>
      <div className="space-y-1.5">
        {goals.over.map(([threshold, p]) => (
          <div key={threshold} className="grid grid-cols-[64px_1fr_36px] items-center gap-2 font-data text-xs">
            <span className="text-muted">Over {threshold}</span>
            <span className="flex h-1.5 overflow-hidden rounded-full bg-line/30" aria-hidden="true">
              <span className="h-full rounded-full bg-[var(--ea-signal)]" style={{ width: `${p}%` }} />
            </span>
            <b className="text-right font-semibold">{p}%</b>
          </div>
        ))}
      </div>
      <p className="font-data text-xs text-muted">
        BTTS <b className="font-semibold text-ink">{goals.btts}%</b> · {home} clean sheet <b className="font-semibold text-ink">{goals.cleanHome}%</b> · {away} clean sheet <b className="font-semibold text-ink">{goals.cleanAway}%</b>
      </p>
    </div>
  );
}
