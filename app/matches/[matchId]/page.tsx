import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getMatchDetail, type MatchDetail } from "@/lib/matchDetail";
import { LEAGUES } from "@/lib/leagues";
import { seoTeamName, pct } from "@/lib/seo";
import { decodeParam } from "@/lib/decodeParam";
import MatchLiveUpdater from "@/components/MatchLiveUpdater";
import { getFixtures } from "@/lib/data";
import type { RelatedFixtures } from "@/components/MatchExtras";
import BackLink from "@/components/BackLink";
import TopPromoCarousel from "@/components/TopPromoCarousel";
import VirginBetPromo from "@/components/VirginBetPromo";
import { affiliateLiveOddsEnabled } from "@/lib/flags";
import { getKickoffPrices, getMatchMarkets, getPredictionLambdas } from "@/lib/affiliateOdds";
import type { MatchAffiliateData } from "@/lib/affiliateMatch";

/** Affiliate-feed prices for the match page (FEATURE_AFFILIATE_LIVE_ODDS); undefined when off or not linked. */
async function loadAffiliate(matchId: string): Promise<MatchAffiliateData | undefined> {
  if (!affiliateLiveOddsEnabled()) return undefined;
  const [markets, kickoff, lambdas] = await Promise.all([getMatchMarkets(matchId), getKickoffPrices(matchId), getPredictionLambdas(matchId)]);
  if (!markets && !kickoff) return undefined;
  return { affiliate: markets?.affiliate ?? kickoff!.affiliate, markets: markets?.markets ?? [], kickoff, lambdas };
}

export const dynamic = "force-dynamic";

// SEO: keyword-first title ("X vs Y Prediction"), unique description from the stored
// EdgeIQ probabilities, and a canonical without the ?from= back-link parameter.
// layout.tsx's title template appends " | Edge Analysts".
function matchSeo(d: MatchDetail) {
  const home = seoTeamName(d.homeTeam);
  const away = seoTeamName(d.awayTeam);
  const comp = d.fixture.league ? LEAGUES[d.fixture.league as keyof typeof LEAGUES]?.name ?? "" : "";
  const day = d.fixture.kickoffUtc
    ? new Date(d.fixture.kickoffUtc).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" })
    : "";
  const p = d.prediction?.probs;
  const fav: [string, number] | null = p ? (p.home >= p.away ? [home, p.home] : [away, p.away]) : null;
  return { home, away, comp, day, fav };
}

export async function generateMetadata({ params }: { params: Promise<{ matchId: string }> }): Promise<Metadata> {
  const { matchId } = await params;
  const d = await getMatchDetail(decodeParam(matchId));
  if (!d) return {};
  const { home, away, comp, day, fav } = matchSeo(d);
  const title = [`${home} vs ${away} Prediction`, [comp, day].filter(Boolean).join(" ")].filter(Boolean).join(": ");
  const description = fav
    ? `EdgeIQ gives ${fav[0]} ${pct(fav[1])}% to win. Probabilities, form and value vs the odds, logged before kick-off.`
    : `${home} vs ${away} prediction from EdgeIQ: probabilities, form and value vs the odds, logged before kick-off.`;
  return {
    title,
    description,
    alternates: { canonical: `/matches/${d.fixture.matchId}` },
    openGraph: { title: `${title} | Edge Analysts`, description },
    twitter: { card: "summary_large_image", title: `${title} | Edge Analysts`, description },
  };
}

export default async function MatchPage({ params }: { params: Promise<{ matchId: string }> }) {
  const { matchId: rawMatchId } = await params;
  const matchId = decodeParam(rawMatchId);
  const [detail, affiliate] = await Promise.all([getMatchDetail(matchId), loadAffiliate(matchId)]);
  if (!detail) notFound();

  const isLive = detail.fixture.status === "LIVE";

  // Related fixtures from the existing upcoming-fixtures loader: same league next kick-offs and each team's next match.
  const upcoming = (await getFixtures()).map((f) => f.fixture).filter((f) => f.match_id !== matchId);
  const homeNext = upcoming.find((f) => f.home_team_id === detail.homeTeam.id || f.away_team_id === detail.homeTeam.id) ?? null;
  const awayNext = upcoming.find((f) => f.home_team_id === detail.awayTeam.id || f.away_team_id === detail.awayTeam.id) ?? null;
  const related: RelatedFixtures = {
    sameLeague: upcoming.filter((f) => f.league === detail.fixture.league && f.match_id !== homeNext?.match_id && f.match_id !== awayNext?.match_id).slice(0, 4),
    homeNext,
    awayNext,
  };

  const { home, away, comp } = matchSeo(detail);
  const eventSchema = {
    "@context": "https://schema.org",
    "@type": "SportsEvent",
    name: `${home} vs ${away}`,
    sport: "Football",
    url: `https://www.edgeanalysts.com/matches/${detail.fixture.matchId}`,
    ...(detail.fixture.kickoffUtc ? { startDate: detail.fixture.kickoffUtc } : {}),
    eventStatus: "https://schema.org/EventScheduled",
    homeTeam: { "@type": "SportsTeam", name: home },
    awayTeam: { "@type": "SportsTeam", name: away },
    ...(detail.fixture.venue ? { location: { "@type": "Place", name: detail.fixture.venue } } : {}),
    ...(comp ? { description: `${comp} match: ${home} vs ${away}.` } : {}),
  };

  return (
    <div className="space-y-6">
      <TopPromoCarousel />
      <BackLink fallbackHref="/insights" />
      {/* SEO: one H1 per page. Visually hidden so the existing match header is unchanged. */}
      <h1 className="sr-only">{home} vs {away} Prediction</h1>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(eventSchema).replace(/</g, "\\u003c") }} />
      <MatchLiveUpdater matchId={matchId} initialData={detail} isLive={isLive} related={related} affiliate={affiliate} />
      <VirginBetPromo />
    </div>
  );
}
