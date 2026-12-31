"use client";
import Link from "next/link";
import type { ClientPreview } from "@/lib/matchReports/data";
import { trackSectionView } from "@/lib/gtag";
import { OutlookChart, GoalsChart } from "./PreviewCharts";

export default function MatchPreview({ data, part }: { data: ClientPreview; part: "top" | "rest" }) {
  const { report, data: pd, size, lead } = data;
  if (!report) return null;
  const { home, away, last } = pd;
  const leadIsGoals = lead === "goals" && !!pd.goals;

  if (part === "top") {
    return (
      <div className="space-y-4">
        <p className="font-body text-base font-semibold leading-snug text-ink sm:text-lg">{report.verdict}</p>
        <p className="font-body text-sm leading-relaxed text-ink/90">{report.summary}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-[14px] border border-line bg-panel p-3">
            <p className="font-body text-xs font-medium text-muted">{home}</p>
            <p className="mt-1 font-body text-sm text-ink">{report.takeaways.home}</p>
            {last.home && <Link href={`/matches/${last.home.matchId}`} className="mt-2 block font-body text-xs text-accent-ink hover:underline">Their last match →</Link>}
          </div>
          <div className="rounded-[14px] border border-line bg-panel p-3">
            <p className="font-body text-xs font-medium text-muted">{away}</p>
            <p className="mt-1 font-body text-sm text-ink">{report.takeaways.away}</p>
            {last.away && <Link href={`/matches/${last.away.matchId}`} className="mt-2 block font-body text-xs text-accent-ink hover:underline">Their last match →</Link>}
          </div>
        </div>
        {leadIsGoals ? <GoalsChart data={pd} /> : <OutlookChart data={pd} />}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {size !== "short" && (leadIsGoals ? <OutlookChart data={pd} /> : pd.goals ? <GoalsChart data={pd} /> : null)}
      {report.sections.length > 0 && (
        <div className="space-y-2">
          {report.sections.map((s, i) => (
            <details
              key={i}
              className="group rounded-[14px] border border-line bg-panel open:shadow-[var(--shadow)]"
              onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) trackSectionView({ section: `preview_${i}`, matchId: data._id }); }}
            >
              <summary className="cursor-pointer list-none p-4 font-body text-[15px] font-semibold leading-tight text-ink">
                {s.heading}
              </summary>
              <p className="px-4 pb-4 font-body text-sm leading-relaxed text-ink/90">{s.body}</p>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
