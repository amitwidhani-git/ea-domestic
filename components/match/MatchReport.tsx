"use client";
import Link from "next/link";
import type { Analysis, Lead, NextMatch } from "@/lib/matchReports/types";
import type { ClientReport } from "@/lib/matchReports/data";
import { planReport } from "@/lib/matchReports/reportPlan";
import type { ReactNode } from "react";
import ReportSections from "./ReportSections";
import ValueSignalCard, { FeedHeader } from "@/components/ValueSignalCard";
import type { EvSignal } from "@/lib/types";
import { ukStamp } from "./MatchPreview";
import { ProbabilityTimeline, ResultComparisonChart, LeadTimeline, StatBars } from "./MatchAnalysis";

function leadChartId(lead: Lead): "timeline" | "compare" {
  return lead === "moved" ? "timeline" : "compare";
}
type ChartId = "timeline" | "compare" | "lead" | "stats";
function chartFor(id: ChartId, analysis: Analysis, inline = false) {
  if (id === "timeline") return <ProbabilityTimeline analysis={analysis} inline={inline} />;
  if (id === "compare") return <ResultComparisonChart analysis={analysis} inline={inline} />;
  if (id === "lead") return <LeadTimeline analysis={analysis} inline={inline} />;
  return <StatBars analysis={analysis} inline={inline} />;
}

function NextMatchLink({ team, m }: { team: string; m: NextMatch }) {
  const day = new Date(m.kickoffUtc).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" });
  return (
    <Link href={`/matches/${m.matchId}`} className="-mx-2 block rounded-[6px] px-2 py-2 transition-colors hover:bg-chip">
      <span className="block font-body text-[11px] text-muted">{team}&apos;s next match</span>
      <span className="block font-body text-[13px] font-semibold text-ink">{m.atHome ? "vs" : "at"} {m.opponent} <span className="font-normal text-muted">· {day}</span></span>
      <span className="block font-data text-[10.5px] text-muted">
        EdgeIQ: <b className="text-[var(--ea-model)]">{m.win}%</b> win, {m.draw}% draw, {m.lose}% lose
      </span>
    </Link>
  );
}

export default function MatchReport({
  data, url, next, part, pilot = false, nextSignals,
}: {
  data: ClientReport;
  url: string;
  next?: { home?: NextMatch; away?: NextMatch };
  part: "top" | "rest";
  /** New layout (lib/matchReports/reportPlan), same positioning as the previews. */
  pilot?: boolean;
  /** Pilot: the teams' next matches as homepage fixture cards (prices with bookmaker logos). */
  nextSignals?: EvSignal[];
}) {
  const { report, analysis, size, lead } = data;
  if (!report || !analysis) return null;
  const { home, away } = analysis;
  const leadId = leadChartId(lead);

  if (part === "top") {
    return (
      <div className="space-y-8">
        <div>
          {/* Pilot: a real section heading, so the article's H3s sit under "Match report", not under the odds. */}
          {pilot && <h2 className="mb-3 font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">Match report</h2>}
          <p className="mb-2 font-body text-xs font-medium text-muted">
            {pilot ? "EdgeIQ" : "EdgeIQ match report"} · <time dateTime={data.dateModified}>Updated {ukStamp(data.dateModified)}</time>
          </p>
          <p className="font-body text-base font-semibold leading-snug text-ink sm:text-lg">{report.verdict}</p>
        </div>
        <p className="-mt-5 font-body text-sm leading-relaxed text-ink/90">{report.summary}</p>
        {!pilot && <>
        <div className="grid gap-6 border-t border-line pt-5 sm:grid-cols-2">
          <div>
            <p className="mb-1 font-body text-xs font-medium text-muted">{home}</p>
            <p className="font-body text-sm leading-relaxed text-ink">{report.takeaways.home}</p>
          </div>
          <div>
            <p className="mb-1 font-body text-xs font-medium text-muted">{away}</p>
            <p className="font-body text-sm leading-relaxed text-ink">{report.takeaways.away}</p>
          </div>
        </div>
        {chartFor(leadId, analysis)}
        {(next?.home || next?.away) && (
          <div className="grid gap-x-6 sm:grid-cols-2">
            {next.home && <NextMatchLink team={home} m={next.home} />}
            {next.away && <NextMatchLink team={away} m={next.away} />}
          </div>
        )}
        </>}
      </div>
    );
  }

  const schema = (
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
  );

  if (pilot) {
    // Short reports keep just the lead chart; the rest show all four, each with the section that talks about it.
    // Match stats are left to the page's own Stats section, so they are not repeated here.
    const shown: ChartId[] = size === "short" ? [leadId] : ["compare", "timeline", "lead"];
    const plan = planReport(report.sections);
    const n = report.sections.length;
    const home_: Record<ChartId, number | null> = { compare: plan.chances, stats: null, timeline: plan.flow, lead: plan.flow };
    const after: Record<number, ChartId[]> = {};
    for (const id of shown) {
      const at = home_[id] ?? n - 1; // nothing talks about it: end of the article
      if (n > 0) (after[at] ??= []).push(id);
    }
    const afterNodes: Record<number, ReactNode> = Object.fromEntries(Object.entries(after).map(([i, ids]) => [i,
      <div key={i} className="space-y-6">{ids.map((id) => <div key={id}>{chartFor(id, analysis, true)}</div>)}</div>]));
    return (
      <div className="space-y-8">
        <div className="grid gap-6 border-t border-line pt-5 sm:grid-cols-2">
          <div>
            <p className="mb-1 font-body text-xs font-medium text-muted">{home}</p>
            <p className="font-body text-sm leading-relaxed text-ink">{report.takeaways.home}</p>
          </div>
          <div>
            <p className="mb-1 font-body text-xs font-medium text-muted">{away}</p>
            <p className="font-body text-sm leading-relaxed text-ink">{report.takeaways.away}</p>
          </div>
        </div>
        <ReportSections sections={report.sections} matchId={data._id} prefix="report" after={afterNodes} paragraphs />
        {/* The report's route to a bet: each team's next match as the homepage fixture card. */}
        {nextSignals && nextSignals.length > 0 ? (
          <div className="border-t border-line pt-6">
            <h3 className="mb-3 font-body text-[15px] font-semibold leading-tight text-ink">What&apos;s next</h3>
            <FeedHeader />
            <div className="grid gap-x-8 gap-y-8 sm:grid-cols-2 sm:gap-y-10 lg:grid-cols-1 lg:gap-y-0">
              {nextSignals.map((s) => <ValueSignalCard key={s.match_id} signal={s} oddsFmt="dec" featured flat />)}
            </div>
          </div>
        ) : (next?.home || next?.away) && (
          <div className="grid gap-x-6 border-t border-line pt-4 sm:grid-cols-2">
            {next.home && <NextMatchLink team={home} m={next.home} />}
            {next.away && <NextMatchLink team={away} m={next.away} />}
          </div>
        )}
        {schema}
      </div>
    );
  }

  const remaining = (["compare", "timeline", "lead", "stats"] as const).filter((id) => id !== leadId);
  return (
    <div className="space-y-8">
      {size !== "short" && (
        <div className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
          {remaining.map((id) => <div key={id}>{chartFor(id, analysis)}</div>)}
        </div>
      )}
      <ReportSections sections={report.sections} matchId={data._id} prefix="report" paragraphs />
      {schema}
    </div>
  );
}
