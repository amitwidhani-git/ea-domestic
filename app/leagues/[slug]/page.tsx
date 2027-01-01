import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { cache } from "react";
import ProbBar from "@/components/ProbBar";
import TopPromoCarousel from "@/components/TopPromoCarousel";
import BetwayPromo from "@/components/BetwayPromo";
import MatchTeaser, { linkText } from "@/components/match/MatchTeaser";
import { getDb, getFixtures } from "@/lib/data";
import { LEAGUES, leagueFromSlug, leagueHubPath, type League } from "@/lib/leagues";
import { seoTeamName, ukDay } from "@/lib/seo";
import { getRecentReports } from "@/lib/matchReports/data";

// League hub: one indexable page per competition ("Premier League Predictions"),
// listing this week's fixtures with EdgeIQ probabilities and every team in the
// league. Reached from the "Teams by division" menu and match-page league labels.
export const dynamic = "force-dynamic";

const WEEK = 7 * 24 * 60 * 60 * 1000;
const SITE = "https://www.edgeanalysts.com";

const loadHub = cache(async (league: League) => {
  const all = (await getFixtures()).filter((f) => f.fixture.league === league);
  const weekEnd = new Date(Date.now() + WEEK).toISOString();
  const thisWeek = all.filter((f) => f.fixture.kickoff_utc <= weekEnd);
  // Quiet week (international break, cup gap): show the next fixtures instead of an empty page.
  const fixtures = thisWeek.length > 0 ? thisWeek : all.slice(0, 10);
  const d = await getDb();
  const [teams, recentReports] = await Promise.all([
    d.collection("teams").find({ league }, { projection: { _id: 1, name: 1 } }).sort({ name: 1 }).toArray(),
    getRecentReports({ league }, 5),
  ]);
  return {
    fixtures, isThisWeek: thisWeek.length > 0, total: all.length,
    teams: teams.map((t) => ({ id: String(t._id), name: String(t.name) })),
    recentReports,
  };
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const league = leagueFromSlug(slug);
  if (!league) return {};
  const { name } = LEAGUES[league];
  const { total } = await loadHub(league);
  const title = `${name} Predictions This Week`;
  const description = `Every ${name} match this week with EdgeIQ win, draw and loss probabilities. Logged before kick-off, with a public track record.`;
  return {
    title,
    description,
    alternates: { canonical: leagueHubPath(league) },
    openGraph: { title: `${title} | Edge Analysts`, description },
    twitter: { card: "summary_large_image", title: `${title} | Edge Analysts`, description },
    // No fixtures in the next 45 days: keep the page reachable but out of the index.
    ...(total === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

const kickTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

export default async function LeagueHubPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const league = leagueFromSlug(slug);
  if (!league) notFound();
  const meta = LEAGUES[league];
  const { fixtures, isThisWeek, teams, recentReports } = await loadHub(league);

  // Group fixtures by UK day, keeping kick-off order.
  const days: { day: string; items: typeof fixtures }[] = [];
  for (const f of fixtures) {
    const day = ukDay(f.fixture.kickoff_utc);
    const last = days[days.length - 1];
    if (last && last.day === day) last.items.push(f);
    else days.push({ day, items: [f] });
  }

  const schema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${meta.name} Predictions`,
    url: `${SITE}${leagueHubPath(league)}`,
    isPartOf: { "@id": `${SITE}/#website` },
    mainEntity: {
      "@type": "ItemList",
      itemListElement: fixtures.map((f, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: `${SITE}/matches/${f.fixture.match_id}`,
        name: `${seoTeamName({ id: f.fixture.home_team_id, name: f.fixture.home_team })} vs ${seoTeamName({ id: f.fixture.away_team_id, name: f.fixture.away_team })}`,
      })),
    },
  };

  return (
    <div className="space-y-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} />

      {/* Fixed strip promos: LiveScoreBet leads every league hub, Betway closes it. */}
      <TopPromoCarousel />

      <Link href="/teams" className="font-data text-xs text-muted hover:text-ink">
        ← All Teams
      </Link>

      <header className="space-y-3">
        <h1 className="font-display text-[clamp(1.75rem,4.2vw,2.125rem)] font-semibold leading-[1.12] tracking-[-0.025em]">{meta.name} Predictions</h1>
        <p className="max-w-2xl font-body text-[13px] leading-relaxed text-muted">
          EdgeIQ, Edge Analysts&apos; prediction model, gives win, draw and loss probabilities for every {meta.fullName} match.
          Each prediction is locked and timestamped before kick-off and never changed, so every call can be checked against the{" "}
          <Link href="/track-record" className="text-ink underline underline-offset-2">public track record</Link>.
        </p>
      </header>

      <section aria-labelledby="fixtures-heading" className="space-y-4">
        <h2 id="fixtures-heading" className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">
          {isThisWeek ? `${meta.name} fixtures this week` : `Next ${meta.name} fixtures`}
        </h2>
        {days.length === 0 ? (
          <p className="font-data text-sm text-muted">No {meta.name} fixtures scheduled in the next few weeks.</p>
        ) : (
          days.map(({ day, items }) => (
            <div key={day} className="space-y-1">
              <p className="font-data text-xs uppercase tracking-widest text-muted">{day}</p>
              <ul className="divide-y divide-line border-y border-line">
                {items.map(({ fixture: f, prediction: p }) => (
                  <li key={f.match_id}>
                    <Link href={`/matches/${f.match_id}`} className="-mx-2 grid grid-cols-[minmax(0,1fr)_minmax(0,180px)] items-center gap-4 rounded-[6px] px-2 py-3 hover:bg-chip">
                      <span className="min-w-0">
                        <span className="block font-body text-[13px] font-semibold">
                          {f.home_team} v {f.away_team}<span className="sr-only"> prediction</span>
                        </span>
                        <span className="block font-data text-[11px] text-muted">{kickTime(f.kickoff_utc)} UK</span>
                      </span>
                      {p ? <ProbBar probs={p.probs} pick={p.pick} /> : <span className="text-right font-data text-[11px] text-muted">Prediction pending</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      {recentReports.length > 0 && (
        <section aria-labelledby="reports-heading" className="space-y-3">
          <h2 id="reports-heading" className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">
            Recent {meta.name} reports
          </h2>
          <div className="grid gap-x-6 sm:grid-cols-2">
            {recentReports.map((item) => (
              <MatchTeaser key={item._id} item={item} label={linkText(item.home, item.away, item.score)} />
            ))}
          </div>
        </section>
      )}

      {teams.length > 0 && (
        <section aria-labelledby="teams-heading" className="space-y-3">
          <h2 id="teams-heading" className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">
            {meta.name} teams
          </h2>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3">
            {teams.map((t) => (
              <li key={t.id}>
                <Link href={`/teams/${t.id}`} className="font-body text-[13px] text-ink hover:text-accent">{t.name}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <BetwayPromo />
    </div>
  );
}
