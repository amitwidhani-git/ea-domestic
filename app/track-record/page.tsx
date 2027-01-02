import type { Metadata } from "next";
import Link from "next/link";
import TopPromoCarousel from "@/components/TopPromoCarousel";
import VirginBetPromo from "@/components/VirginBetPromo";
import FooterPromoCarousel from "@/components/FooterPromoCarousel";
import SpreadexPromo from "@/components/SpreadexPromo";
import GrosvenorPromo from "@/components/GrosvenorPromo";
import Bet10Promo from "@/components/Bet10Promo";
import TrackRecordDashboard, { SHOW_FULL_RESULTS_LINK, TABS, type TrackRecordTab } from "@/components/track-record/TrackRecordDashboard";
import { buildReport, getGameRecord, getLiveFacts, getMarketStats, getRecordStats, getSnapshot, parseGameQuery } from "@/lib/trackRecord";
import { getLatestMatchday, getTeaserMap } from "@/lib/matchReports/data";

// Fallback refresh. Data is cached per query in lib/trackRecord (snapshot hourly,
// live facts and Game record every 5 min) and flushed on demand by
// POST /api/revalidate/track-record after build_track_record.py's Monday run.
export const revalidate = 3600;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function parseTab(sp: Record<string, string | string[] | undefined>): TrackRecordTab {
  const t = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  return TABS.some((x) => x.key === t) ? (t as TrackRecordTab) : "record";
}

const DESCRIPTION =
  "Every Edge Analysts prediction, logged before kick-off and never edited or deleted. EdgeIQ's hit rate by competition, confidence and week, compared against the market favourite, with every settled game.";

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const sp = await searchParams;
  const tab = parseTab(sp);
  // Canonical keeps the tab (and Game record page) but drops filters, so filtered views consolidate.
  const page = tab === "games" ? parseGameQuery(sp).page : 1;
  const canonical = tab === "record" ? "/track-record" : tab === "games" && page > 1 ? `/track-record?tab=games&page=${page}` : `/track-record?tab=${tab}`;
  const label = TABS.find((t) => t.key === tab)!.label;
  return {
    title: tab === "record" ? "Track Record" : `Track Record: ${label}`,
    description: DESCRIPTION,
    alternates: { canonical },
  };
}

export default async function TrackRecordPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const tab = parseTab(sp);
  const gameQuery = parseGameQuery(sp);

  const [snap, live, stats, market, games, day] = await Promise.all([
    getSnapshot("all-time"),
    getLiveFacts(),
    getRecordStats(),
    // A failed live comparison falls back to the weekly snapshot rather than taking the page down.
    getMarketStats().catch((e) => { console.error("[track-record] live market comparison failed, using snapshot:", e); return null; }),
    tab === "games" ? getGameRecord(gameQuery) : Promise.resolve(null),
    getLatestMatchday(),
  ]);
  const report = snap ? buildReport(snap, live, stats, market) : null;
  // Which of the latest 20 picks have a report, so their squares can say so.
  const recentReportIds = report ? [...(await getTeaserMap(report.recent.map((r) => r.matchId))).keys()] : [];
  const gameLeagues = report ? report.competitions.filter((c) => c.n > 0).map(({ code, name }) => ({ code, name })) : [];

  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.edgeanalysts.com";
  const jsonLd = report && {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: "Edge Analysts EdgeIQ prediction track record",
    description: DESCRIPTION,
    url: `${site}/track-record`,
    dateModified: report.generatedAt,
    temporalCoverage: `${report.period.start}/${report.period.end}`,
    isAccessibleForFree: true,
    creator: { "@type": "Organization", name: "Edge Analysts", url: site },
    variableMeasured: ["Picks logged", "Picks correct", "Hit rate by competition", "Hit rate by confidence band", "Weekly hit rate"],
    distribution: { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${site}/api/track-record/all-time` },
  };

  return (
    <div className="space-y-10">
      {jsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      )}
      <TopPromoCarousel />

      {report ? (
        <TrackRecordDashboard report={report} tab={tab} games={games} gameQuery={gameQuery} gameLeagues={gameLeagues} matchday={day} recentReportIds={recentReportIds} />
      ) : (
        <section>
          <h1 className="font-display text-[clamp(1.75rem,4.2vw,2.125rem)] font-semibold leading-[1.12] tracking-[-0.025em]">Track record</h1>
          <p className="mt-2 max-w-2xl text-sm text-ink">The track record is being refreshed. Please check back shortly.</p>
          {SHOW_FULL_RESULTS_LINK && (
            <Link href="/results" className="mt-3 inline-block font-body text-[13px] font-medium text-accent-ink underline-offset-4 hover:underline">
              View full results →
            </Link>
          )}
        </section>
      )}

      {/* ── OUR PARTNERS: flat promo rows, as on the homepage and Insights ── */}
      <section>
        <h2 className="mb-2 flex items-baseline font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">
          Partner offers
          <Link href="/offers" className="ml-auto font-body text-[13px] font-medium tracking-normal text-accent-ink underline-offset-4 hover:underline">
            All partner offers →
          </Link>
        </h2>
        <div className="divide-y divide-line border-y border-line">
          <VirginBetPromo />
          <Bet10Promo />
          <SpreadexPromo />
          <GrosvenorPromo />
        </div>
      </section>

      <FooterPromoCarousel />
    </div>
  );
}

