import type { PreviewData } from "@/lib/matchReports/previewTypes";
import type { Outcome } from "@/lib/matchReports/types";

const OUTCOME_LABEL: Record<Outcome, (home: string, away: string) => string> = {
  home: (h) => h, draw: () => "Draw", away: (_h, a) => a,
};

/** EdgeIQ vs the market across all three results — the preview's "outlook" lead chart. */
export function OutlookChart({ data }: { data: PreviewData }) {
  const { home, away, edge, market, pick } = data;
  const outcomes: Outcome[] = ["home", "draw", "away"];
  return (
    <div className="space-y-2.5 rounded-[14px] border border-line bg-panel p-4 shadow-[var(--shadow)]">
      <p className="font-body text-xs font-medium text-muted">EdgeIQ vs the market</p>
      <div className="space-y-2.5">
        {outcomes.map((o) => (
          <div key={o} className="space-y-1">
            <div className="flex items-center gap-1.5 font-body text-xs">
              <span className="font-medium text-ink">{OUTCOME_LABEL[o](home, away)}</span>
              {pick === o && <span className="rounded bg-[var(--ea-pick)]/15 px-1.5 py-px font-body text-[10px] font-semibold text-[var(--ea-pick)]">Pick</span>}
            </div>
            <div className="grid grid-cols-[52px_1fr_40px] items-center gap-2 font-data text-xs">
              <span className="text-[var(--ea-model)]">EdgeIQ</span>
              <span className="flex h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
                <span className="h-full rounded-full bg-[var(--ea-model)]" style={{ width: `${edge[o]}%` }} />
              </span>
              <b className="text-right font-semibold text-[var(--ea-model)]">{edge[o]}%</b>
            </div>
            {market && (
              <div className="grid grid-cols-[52px_1fr_40px] items-center gap-2 font-data text-xs">
                <span className="text-[var(--ea-market)]">Market</span>
                <span className="flex h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
                  <span className="h-full rounded-full bg-[var(--ea-market)]" style={{ width: `${market[o]}%` }} />
                </span>
                <b className="text-right font-semibold text-[var(--ea-market)]">{market[o]}%</b>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** EdgeIQ's goal expectations — the preview's "goals" lead chart. */
export function GoalsChart({ data }: { data: PreviewData }) {
  const { goals, home, away } = data;
  if (!goals) return null;
  return (
    <div className="space-y-3 rounded-[14px] border border-line bg-panel p-4 shadow-[var(--shadow)]">
      <p className="font-body text-xs font-medium text-muted">EdgeIQ&apos;s goal expectations</p>
      <div className="flex items-baseline justify-between font-data text-xs">
        <span>{home} <b className="text-sm text-ink">{goals.home}</b> xG</span>
        <span>{away} <b className="text-sm text-ink">{goals.away}</b> xG</span>
      </div>
      <div className="space-y-1.5">
        {goals.over.map(([threshold, p]) => (
          <div key={threshold} className="grid grid-cols-[64px_1fr_36px] items-center gap-2 font-data text-xs">
            <span className="text-muted">Over {threshold}</span>
            <span className="flex h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
              <span className="h-full rounded-full bg-[var(--ea-signal)]" style={{ width: `${p}%` }} />
            </span>
            <b className="text-right font-semibold">{p}%</b>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 font-data text-[11px]">
        <span className="rounded-full bg-chip px-2 py-1">BTTS {goals.btts}%</span>
        <span className="rounded-full bg-chip px-2 py-1">{home} clean sheet {goals.cleanHome}%</span>
        <span className="rounded-full bg-chip px-2 py-1">{away} clean sheet {goals.cleanAway}%</span>
      </div>
    </div>
  );
}
