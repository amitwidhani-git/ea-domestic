import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { MongoClient, type Db } from "mongodb";
import ClubCrest from "@/components/ClubCrest";
import LeagueBadge from "@/components/LeagueBadge";
import VirginBetPromo from "@/components/VirginBetPromo";
import Bet247Promo from "@/components/Bet247Promo";
import MatchTeaser, { linkText } from "@/components/match/MatchTeaser";
import type { EvSignal, League } from "@/lib/types";
import { teamAbsences, type FixtureAbsences, type InjurySeverity } from "@/lib/injuries";
import { decodeParam } from "@/lib/decodeParam";
import { cache } from "react";
import { seoTeamName, pct, ukDay } from "@/lib/seo";
import { getRecentReports } from "@/lib/matchReports/data";
import ValueSignalCard, { FeedHeader } from "@/components/ValueSignalCard";
import { getOddsFeed } from "@/lib/data";
import { withAffiliateOdds } from "@/lib/affiliateOdds";

export const dynamic = "force-dynamic";

declare global {
  // Persist the client promise across Next.js hot reloads in dev
  // eslint-disable-next-line no-var
  var _eaMongoClient: Promise<MongoClient> | undefined;
}

function getClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  if (!global._eaMongoClient) {
    global._eaMongoClient = new MongoClient(uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
    }).connect();
    global._eaMongoClient.catch(() => {
      global._eaMongoClient = undefined; // retry next request on failure
    });
  }
  return global._eaMongoClient;
}

async function db(): Promise<Db> {
  const client = await getClient();
  return client.db(process.env.MONGODB_DB ?? "edgeanalysts");
}

interface TeamDoc {
  _id: string;
  league: League;
  name: string;
  aliases?: { apiFootball?: number | null };
  elo?: number | null;
  coach?: string | null;
  venue?: string | null;
  city?: string | null;
}

interface MatchDoc {
  _id: string;
  league: League;
  season: string;
  kickoffUtc: string;
  homeTeamId: string;
  awayTeamId: string;
  status: string;
  sourceRefs?: { apiFootballFixtureId?: number };
}

// Raw "predictions" doc shape — matches the field names already relied on
// by lib/data.ts and app/api/schedule/route.ts.
interface PredictionDoc {
  matchId: string;
  probs: { home: number; draw: number; away: number };
  pick: "home" | "draw" | "away";
  frozenAt: string;
  hash: string;
  modelCorrect: boolean | null;
}

interface ClubNewsDoc {
  _id: string;
  teamId: string;
  title: string;
  url: string;
  summary: string;
  publishedAt: string;
  source: string;
  fetchedAt: string;
}

interface ModelRunDoc {
  att?: Record<string, number>;
  deff?: Record<string, number>;
  createdAt: string;
}

interface UpcomingFixture {
  match: MatchDoc;
  prediction: PredictionDoc | null;
  homeName: string;
  awayName: string;
}

const SEVERITY_BADGE: Record<InjurySeverity, { label: string; className: string }> = {
  suspension: { label: "SUSP", className: "border-loss text-loss" },
  high: { label: "OUT", className: "border-warn/60 text-warn" },
  medium: { label: "DOUBT", className: "border-caution/60 text-caution" },
};

async function getTeam(teamId: string): Promise<TeamDoc | null> {
  return (await db()).collection<TeamDoc>("teams").findOne({ _id: teamId });
}

async function getClubNews(teamId: string): Promise<ClubNewsDoc[]> {
  return (await db())
    .collection<ClubNewsDoc>("club_news")
    .find({ teamId })
    .sort({ publishedAt: -1 })
    .limit(5)
    .toArray();
}

async function getUpcomingFixtures(teamId: string): Promise<UpcomingFixture[]> {
  const d = await db();
  const matches = await d
    .collection<MatchDoc>("matches")
    .find({
      $or: [{ homeTeamId: teamId }, { awayTeamId: teamId }],
      status: "SCHEDULED",
      kickoffUtc: { $gte: new Date().toISOString() },
    })
    .sort({ kickoffUtc: 1 })
    .limit(5)
    .toArray();

  if (matches.length === 0) return [];

  const matchIds = matches.map((m) => m._id);
  const preds = await d
    .collection<PredictionDoc>("predictions")
    .find({ matchId: { $in: matchIds } })
    .toArray();
  const predictionByMatch = new Map(preds.map((p) => [p.matchId, p]));

  const teamIds = [...new Set(matches.flatMap((m) => [m.homeTeamId, m.awayTeamId]))];
  const teams = await d.collection<TeamDoc>("teams").find({ _id: { $in: teamIds } }).toArray();
  const nameById = new Map(teams.map((t) => [t._id, t.name]));

  return matches.map((match) => ({
    match,
    prediction: predictionByMatch.get(match._id) ?? null,
    homeName: nameById.get(match.homeTeamId) ?? match.homeTeamId,
    awayName: nameById.get(match.awayTeamId) ?? match.awayTeamId,
  }));
}

/** Who is reported out of the club's next match, or null when there is no list for it. */
async function getAbsences(next: MatchDoc | undefined, afTeamId: number | null) {
  const fixtureId = next?.sourceRefs?.apiFootballFixtureId;
  if (fixtureId == null) return null;
  const doc = await (await db()).collection<FixtureAbsences>("fixture_absences").findOne({ _id: fixtureId });
  const players = teamAbsences(doc, afTeamId);
  return doc && players ? { players, updatedAt: doc.updatedAt } : null;
}

async function getModelRatings(teamId: string): Promise<{ att: number | null; deff: number | null }> {
  const modelRun = await (await db())
    .collection<ModelRunDoc>("model_runs")
    .findOne({}, { sort: { createdAt: -1 } });
  if (!modelRun) return { att: null, deff: null };
  return {
    att: modelRun.att?.[teamId] ?? null,
    deff: modelRun.deff?.[teamId] ?? null,
  };
}

// Formats a UTC ISO string as Europe/London civil time, e.g. "Sat 16 Aug · 15:00 UK".
// Built from Intl.DateTimeFormat parts (not toLocaleString's default output) so the
// separators are deterministic rather than locale/ICU-version dependent.
function kickoffLabel(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")} · ${get("hour")}:${get("minute")} UK`;
}

// e.g. "31 Jul 08:00" — day/month/time only, no year/weekday, unlike kickoffLabel.
function formatUpdatedAt(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("hour")}:${get("minute")}`;
}

function timeAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// "google-news" -> "Google News" — derived from article.source rather than hardcoded.
function formatSourceLabel(source: string): string {
  return source.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}


// Shared by generateMetadata and the page so each request queries once.
const getTeamOnce = cache(getTeam);
const getUpcomingOnce = cache(getUpcomingFixtures);

// SEO: "[Team] Prediction & Next Match Forecast" (layout adds " | Edge Analysts"),
// a description built from the next fixture and its EdgeIQ probability, and a canonical.
export async function generateMetadata({ params }: { params: Promise<{ teamId: string }> }): Promise<Metadata> {
  const { teamId } = await params;
  const team = await getTeamOnce(decodeParam(teamId));
  if (!team) return {};
  const name = seoTeamName({ id: team._id, name: team.name });
  const title = `${name} Prediction & Next Match Forecast`;

  let description = `${name} predictions from EdgeIQ: model ratings, form, injuries and upcoming fixtures, every pick logged before kick-off.`;
  const next = (await getUpcomingOnce(team._id))[0];
  if (next) {
    const isHome = next.match.homeTeamId === team._id;
    const opponent = isHome
      ? seoTeamName({ id: next.match.awayTeamId, name: next.awayName })
      : seoTeamName({ id: next.match.homeTeamId, name: next.homeName });
    const p = next.prediction?.probs;
    const win = p ? (isHome ? p.home : p.away) : null;
    description =
      `${name}'s next match: ${isHome ? "vs" : "at"} ${opponent}, ${ukDay(next.match.kickoffUtc)}.` +
      (win != null ? ` EdgeIQ gives ${name} ${pct(win)}% to win.` : "") +
      " Form, injuries and model ratings, logged before kick-off.";
  }

  return {
    title,
    description,
    alternates: { canonical: `/teams/${team._id}` },
    openGraph: { title: `${title} | Edge Analysts`, description },
    twitter: { card: "summary_large_image", title: `${title} | Edge Analysts`, description },
  };
}

function RatingCard({ label, value }: { label: string; value: number | null }) {
  const display = value == null ? "—" : `${value >= 0 ? "+" : ""}${value.toFixed(2)}`;
  const colour = value == null ? "text-muted" : value > 0 ? "text-accent" : value < 0 ? "text-loss" : "text-ink";
  return (
    <div className="py-4 pl-4 first:pl-0">
      <p className="font-data text-[10px] uppercase tracking-widest text-muted">{label}</p>
      <p className={`mt-1 font-display text-2xl sm:text-3xl ${colour}`}>{display}</p>
    </div>
  );
}

export default async function TeamDetailPage({ params }: { params: Promise<{ teamId: string }> }) {
  const { teamId: rawTeamId } = await params;
  const teamId = decodeParam(rawTeamId);
  const team = await getTeamOnce(teamId);
  if (!team) notFound();

  const [news, fixtures, ratings, recentReports] = await Promise.all([
    getClubNews(teamId),
    getUpcomingOnce(teamId),
    getModelRatings(teamId),
    getRecentReports({ teamId }, 5),
  ]);
  const nextFixture = fixtures[0];
  // Fixtures with odds get the homepage card (same feed and affiliate prices as Insights); the rest are plain rows.
  const feedById = new Map((await getOddsFeed()).map((f) => [f.match_id, f]));
  const fixtureCards = await withAffiliateOdds(fixtures.map((f) => feedById.get(String(f.match._id))).filter((f): f is EvSignal => !!f));
  const carded = new Set(fixtureCards.map((f) => f.match_id));
  const laterFixtures = fixtures.filter((f) => !carded.has(String(f.match._id)));
  const absences = await getAbsences(nextFixture?.match, team.aliases?.apiFootball ?? null);

  return (
    <div className="space-y-10">
      {/* Fixed strip promos, same convention as the other pages — Virgin Bet leads
          every team page, Bet247 closes it, for all leagues present and future. */}
      <VirginBetPromo />

      <Link href="/teams" className="font-data text-xs text-muted hover:text-ink">
        ← All Teams
      </Link>

      {/* ── HEADER ───────────────────────────────────────────────── */}
      <div className="flex items-center gap-4">
        <ClubCrest apiFootballId={team.aliases?.apiFootball ?? null} clubName={team.name} size={64} />
        <div>
          <h1 className="font-display text-[clamp(1.75rem,4.2vw,2.125rem)] font-semibold leading-[1.12] tracking-[-0.025em]">{team.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <LeagueBadge league={team.league} />
            <span className="font-data text-xs text-muted">2026-27</span>
            <span className="font-data text-xs text-muted">
              {team.elo != null ? `Elo ${Math.round(team.elo)}` : "New to our model"}
            </span>
            {team.coach && <span className="font-data text-xs text-muted">Coach: {team.coach}</span>}
            {team.venue && <span className="font-data text-xs text-muted">{team.venue}{team.city ? `, ${team.city}` : ""}</span>}
          </div>
        </div>
      </div>

      {/* ── MODEL RATINGS ────────────────────────────────────────── */}
      <section>
        <h2 className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">Model Intelligence</h2>
        {/* Flat figures row: three columns split by hairlines, no tiles (one row on phones too). */}
        <div className="mt-4 grid grid-cols-3 divide-x divide-line/60 border-y border-line">
          <RatingCard label="Attack" value={ratings.att} />
          <RatingCard label="Defence" value={ratings.deff} />
          <div className="py-4 pl-4">
            <p className="font-data text-[10px] uppercase tracking-widest text-muted">Elo</p>
            <p className="mt-1 font-display text-2xl text-ink sm:text-3xl">
              {team.elo != null ? Math.round(team.elo) : "Pending"}
            </p>
          </div>
        </div>
      </section>

      {/* ── NEXT FIXTURES ────────────────────────────────────────── */}
      {/* Same homepage fixture cards as Insights and Related fixtures (crests, EdgeIQ, Market, Bookmaker, Exchange).
          Fixtures whose odds aren't out yet follow as plain linked rows, so every upcoming match page is linked. */}
      <section className="space-y-3">
        <h2 className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">Next Fixtures</h2>
        {fixtures.length === 0 ? (
          <p className="font-body text-[13px] text-muted">No upcoming fixtures scheduled.</p>
        ) : (
          <>
            {fixtureCards.length > 0 && (
              <>
                <FeedHeader />
                <div className="grid gap-x-8 gap-y-8 sm:grid-cols-2 sm:gap-y-10 lg:grid-cols-1 lg:gap-y-0">
                  {fixtureCards.map((s) => <ValueSignalCard key={s.match_id} signal={s} oddsFmt="dec" featured flat />)}
                </div>
              </>
            )}
            {laterFixtures.length > 0 && (
              <div className={fixtureCards.length > 0 ? "pt-6" : ""}>
                {fixtureCards.length > 0 && <p className="font-body text-xs font-medium text-muted">Odds not out yet</p>}
                <ul className="mt-2 divide-y divide-line/60 border-y border-line">
                  {laterFixtures.map(({ match, homeName, awayName }) => (
                    <li key={match._id} className="flex items-center gap-3 py-3">
                      <LeagueBadge league={match.league} />
                      <div className="min-w-0">
                        <p className="font-data text-[11px] text-muted">{kickoffLabel(match.kickoffUtc)}</p>
                        <Link
                          href={`/matches/${match._id}?from=${encodeURIComponent(`/teams/${teamId}`)}`}
                          className="font-body text-[14px] font-semibold text-ink underline-offset-4 hover:underline"
                        >
                          {homeName} <span className="font-normal text-muted">v</span> {awayName}
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </section>

      {/* ── RECENT REPORTS ───────────────────────────────────────── */}
      {recentReports.length > 0 && (
        <section>
          <h2 className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">Recent Reports</h2>
          <div className="mt-3 grid gap-x-6 sm:grid-cols-2">
            {recentReports.map((item) => (
              <MatchTeaser key={item._id} item={item} label={linkText(item.home, item.away, item.score)} />
            ))}
          </div>
        </section>
      )}

      {/* ── SQUAD ABSENCES ───────────────────────────────────────── */}
      <section>
        <h2 className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">Squad Absences</h2>
        {!absences ? (
          <p className="mt-4 font-body text-[13px] text-muted">No team news available for this club&apos;s next match.</p>
        ) : (
          <>
            <p className="mt-1 font-body text-[13px] text-muted">
              For {nextFixture.homeName} v {nextFixture.awayName}, {kickoffLabel(nextFixture.match.kickoffUtc)}
            </p>
            {absences.players.length === 0 ? (
              <p className="mt-4 font-body text-[13px] text-muted">No reported absences.</p>
            ) : (
              <div className="mt-4 divide-y divide-line/60 border-y border-line">
                {absences.players.map((inj) => (
                  <div key={inj.playerId} className="flex items-center gap-3 py-2.5">
                    <span
                      className={`inline-block flex-shrink-0 border px-1.5 py-0.5 font-data text-[9px] uppercase tracking-widest ${SEVERITY_BADGE[inj.severity].className}`}
                    >
                      {SEVERITY_BADGE[inj.severity].label}
                    </span>
                    <p className="font-body text-[13px] text-ink">
                      {inj.playerName}
                      {inj.reason && <><span className="text-muted"> · </span>{inj.reason}</>}
                    </p>
                  </div>
                ))}
              </div>
            )}
            <p className="mt-3 font-data text-xs text-muted">Last updated: {formatUpdatedAt(absences.updatedAt)}</p>
          </>
        )}
      </section>

      {/* ── LATEST NEWS ──────────────────────────────────────────── */}
      <section>
        <h2 className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">Latest News</h2>
        {news.length === 0 ? (
          <p className="mt-4 font-body text-[13px] text-muted">No recent news available for this team.</p>
        ) : (
          <>
            <div className="mt-4 divide-y divide-line/60 border-y border-line">
              {news.map((article) => (
                <div key={article._id} className="py-3">
                  <a
                    href={article.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-ink hover:text-accent"
                  >
                    {article.title}
                  </a>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className="inline-block border border-line px-1.5 py-0.5 font-data text-[9px] uppercase tracking-widest text-muted">
                      Via {formatSourceLabel(article.source)}
                    </span>
                    <span className="font-data text-[10px] text-muted">{timeAgo(article.publishedAt)}</span>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 font-data text-[10px] leading-relaxed text-muted">
              News sourced via Google News. Edge Analysts is not responsible for third-party content.
              Links open external sites.
            </p>
          </>
        )}
      </section>

      <Bet247Promo />
    </div>
  );
}
