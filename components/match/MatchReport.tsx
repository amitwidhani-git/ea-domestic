"use client";
import Link from "next/link";
import type { Analysis, Lead, NextMatch } from "@/lib/matchReports/types";
import type { ClientReport } from "@/lib/matchReports/data";
import { trackSectionView } from "@/lib/gtag";
import { ProbabilityTimeline, ResultComparisonChart, LeadTimeline, StatBars } from "./MatchAnalysis";

function leadChartId(lead: Lead): "timeline" | "compare" {
  return lead === "moved" ? "timeline" : "compare";
}
function chartFor(id: "timeline" | "compare" | "lead" | "stats", analysis: Analysis) {
  if (id === "timeline") return <ProbabilityTimeline analysis={analysis} />;
  if (id === "compare") return <ResultComparisonChart analysis={analysis} />;
  if (id === "lead") return <LeadTimeline analysis={analysis} />;
  return <StatBars analysis={analysis} />;
}

function NextMatchLink({ team, m }: { team: string; m: NextMatch }) {
  const day = new Date(m.kickoffUtc).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" });
  return (
    <Link href={`/matches/${m.matchId}`} className="block rounded-[14px] border border-line bg-panel p-3 text-sm hover:border-muted">
      <span className="block font-body text-[13px] text-muted">{team}&apos;s next match</span>
      <span className="block font-body font-medium text-ink">{m.atHome ? "vs" : "at"} {m.opponent} <span className="font-normal text-muted">· {day}</span></span>
      <span className="mt-1 block font-data text-xs text-muted">
        EdgeIQ: <b className="text-[var(--ea-model)]">{m.win}%</b> win, {m.draw}% draw, {m.lose}% lose
      </span>
    </Link>
  );
}

export default function MatchReport({
  data, url, next, part,
}: {
  data: ClientReport;
  url: string;
  next?: { home?: NextMatch; away?: NextMatch };
  part: "top" | "rest";
}) {
  const { report, analysis, size, lead } = data;
  if (!report || !analysis) return null;
  const { home, away } = analysis;
  const leadId = leadChartId(lead);

  if (part === "top") {
    return (
      <div className="space-y-4">
        <p className="font-body text-base font-semibold leading-snug text-ink sm:text-lg">{report.verdict}</p>
        <p className="font-body text-sm leading-relaxed text-ink/90">{report.summary}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-[14px] border border-line bg-panel p-3">
            <p className="font-body text-xs font-medium text-muted">{home}</p>
            <p className="mt-1 font-body text-sm text-ink">{report.takeaways.home}</p>
          </div>
          <div className="rounded-[14px] border border-line bg-panel p-3">
            <p className="font-body text-xs font-medium text-muted">{away}</p>
            <p className="mt-1 font-body text-sm text-ink">{report.takeaways.away}</p>
          </div>
        </div>
        {chartFor(leadId, analysis)}
        {(next?.home || next?.away) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {next.home && <NextMatchLink team={home} m={next.home} />}
            {next.away && <NextMatchLink team={away} m={next.away} />}
          </div>
        )}
      </div>
    );
  }

  const remaining = (["compare", "timeline", "lead", "stats"] as const).filter((id) => id !== leadId);
  return (
    <div className="space-y-4">
      {size !== "short" && (
        <div className="grid gap-4 sm:grid-cols-2">
          {remaining.map((id) => <div key={id}>{chartFor(id, analysis)}</div>)}
        </div>
      )}
      {report.sections.length > 0 && (
        <div className="space-y-2">
          {report.sections.map((s, i) => (
            <details
              key={i}
              className="group rounded-[14px] border border-line bg-panel open:shadow-[var(--shadow)]"
              onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) trackSectionView({ section: `report_${i}`, matchId: data._id }); }}
            >
              <summary className="cursor-pointer list-none p-4 font-body text-[15px] font-semibold leading-tight text-ink">
                {s.heading}
              </summary>
              <p className="px-4 pb-4 font-body text-sm leading-relaxed text-ink/90">{s.body}</p>
            </details>
          ))}
        </div>
      )}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org", "@type": "Article", headline: data.h1, description: report.metaDescription,
            mainEntityOfPage: url, url, datePublished: data.datePublished, dateModified: data.dateModified,
            author: { "@type": "Organization", name: "Edge Analysts", url: "https://www.edgeanalysts.com/about" },
            publisher: { "@type": "Organization", name: "Edge Analysts", url: "https://www.edgeanalysts.com" },
          }).replace(/</g, "\\u003c"),
        }}
      />
    </div>
  );
}
