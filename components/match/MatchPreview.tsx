"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import type { ClientPreview } from "@/lib/matchReports/data";
import type { SectionPlan } from "@/lib/matchReports/sectionTopics";
import ReportSections from "./ReportSections";
import { GoalsChart } from "./PreviewCharts";

/** "31 Dec, 14:20" in UK time. */
export function ukStamp(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(iso));
  const g = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  return `${g("day")} ${g("month")}, ${g("hour")}:${g("minute")}`;
}

/** Answer first (label, verdict, summary) above the odds; below them the takeaways start the
 *  article, and each section ends with what it argues for: the result section with the pick's
 *  price, the goals section with the goal expectations chart (see lib/matchReports/sectionTopics). */
export default function MatchPreview({ data, part, plan, pickPrice = null, heading = true }: {
  data: ClientPreview;
  part: "top" | "rest";
  /** Which section is about the result and which about goals. */
  plan: SectionPlan;
  /** The pick's best-price row: after the result section, or at the end when there is none. */
  pickPrice?: ReactNode;
  /** Top: the label says "EdgeIQ preview" unless a "Match preview" heading already sits above it.
   *  Rest: opens with the "Match preview" heading, so the article's H3s sit under it, not under the odds. */
  heading?: boolean;
}) {
  const { report, data: pd } = data;
  if (!report) return null;
  const { home, away, last } = pd;

  if (part === "top") {
    return (
      <div className="space-y-8">
        <div>
          <p className="mb-2 font-body text-xs font-medium text-muted">
            {heading ? "EdgeIQ preview" : "EdgeIQ"} · <time dateTime={data.dateModified}>Updated {ukStamp(data.dateModified)}</time>
          </p>
          <p className="font-body text-base font-semibold leading-snug text-ink sm:text-lg">{report.verdict}</p>
        </div>
        <p className="-mt-5 font-body text-sm leading-relaxed text-ink/90">{report.summary}</p>
      </div>
    );
  }

  const n = report.sections.length;
  const after: Record<number, ReactNode[]> = {};
  const add = (i: number, node: ReactNode) => { (after[i] ??= []).push(node); };
  if (plan.goals != null && pd.goals) add(plan.goals, <GoalsChart key="goals" data={pd} inline />);
  if (pickPrice && n > 0) add(plan.result ?? n - 1, <div key="price">{pickPrice}</div>);
  const afterNodes: Record<number, ReactNode> = Object.fromEntries(
    Object.entries(after).map(([i, nodes]) => [i, <div key={i} className="space-y-5">{nodes}</div>]),
  );

  return (
    <div className="space-y-8">
      {heading && <h2 className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">Match preview</h2>}
      <div className={`grid gap-6 sm:grid-cols-2 ${heading ? "" : "border-t border-line pt-5"}`}>
        <div>
          <p className="mb-1 font-body text-xs font-medium text-muted">{home}</p>
          <p className="font-body text-sm leading-relaxed text-ink">{report.takeaways.home}</p>
          {last.home && <Link href={`/matches/${last.home.matchId}`} className="mt-2 inline-block font-body text-[13px] font-medium text-accent-ink underline-offset-4 hover:underline">Their last match →</Link>}
        </div>
        <div>
          <p className="mb-1 font-body text-xs font-medium text-muted">{away}</p>
          <p className="font-body text-sm leading-relaxed text-ink">{report.takeaways.away}</p>
          {last.away && <Link href={`/matches/${last.away.matchId}`} className="mt-2 inline-block font-body text-[13px] font-medium text-accent-ink underline-offset-4 hover:underline">Their last match →</Link>}
        </div>
      </div>
      <ReportSections sections={report.sections} matchId={data._id} prefix="preview" after={afterNodes} paragraphs />
    </div>
  );
}
