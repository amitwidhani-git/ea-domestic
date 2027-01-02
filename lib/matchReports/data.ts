/**
 * Read-only access to the match-report agent's Mongo collections.
 * This site never writes to match_reports / match_previews / match_report_days —
 * that's the separate pipeline repo's job (see lib/matchReports/README in that repo).
 */
import { cache } from "react";
import type { Document } from "mongodb";
import { getDb } from "@/lib/data";
import { pct } from "@/lib/seo";
import type { Fixture } from "@/lib/types";
import type { League } from "@/lib/leagues";
import { TEASER_FIELDS, type TeaserItem } from "@/components/match/MatchTeaser";
import type { DayBoardData, DayRow, NextMatch, StoredReport } from "./types";
import type { StoredPreview } from "./previewTypes";

declare global {
  // eslint-disable-next-line no-var
  var _eaMatchReportIndexesEnsured: Promise<void> | undefined;
}

// Created once per warm instance; createIndex is a no-op once the index already exists.
function ensureIndexes(): Promise<void> {
  if (!global._eaMatchReportIndexesEnsured) {
    global._eaMatchReportIndexesEnsured = getDb()
      .then((db) =>
        Promise.all([
          db.collection("match_reports").createIndex({ status: 1, dateModified: -1 }),
          db.collection("match_previews").createIndex({ status: 1, dateModified: -1 }),
        ])
      )
      .then(() => undefined);
    global._eaMatchReportIndexesEnsured.catch(() => {
      global._eaMatchReportIndexesEnsured = undefined; // retry next request on failure
    });
  }
  return global._eaMatchReportIndexesEnsured;
}

// Never sent to the browser: reasons/angle/factsHash are the gate's internal working
// (see check.ts in the pipeline repo), and lock is EdgeIQ's frozen-number guard.
const REPORT_PROJECTION = { reasons: 0, angle: 0, factsHash: 0 } as const;
const PREVIEW_PROJECTION = { reasons: 0, angle: 0, factsHash: 0, lock: 0 } as const;

export type ClientReport = Omit<StoredReport, "reasons" | "angle" | "factsHash" | "datePublished" | "dateModified"> & {
  datePublished: string | null;
  dateModified: string;
};
export type ClientPreview = Omit<StoredPreview, "reasons" | "angle" | "factsHash" | "lock" | "datePublished" | "dateModified"> & {
  datePublished: string | null;
  dateModified: string;
};

// generateMetadata() and the page body both need these for the same matchId each request;
// cache() dedupes that into one Mongo round trip (same pattern as getMatchDetail).
export const getPublishedReport = cache(loadPublishedReport);
export const getPublishedPreview = cache(loadPublishedPreview);

async function loadPublishedReport(matchId: string): Promise<ClientReport | null> {
  await ensureIndexes();
  const db = await getDb();
  const doc = await db
    .collection("match_reports")
    .findOne<Document>({ _id: matchId as never, status: "published" }, { projection: REPORT_PROJECTION });
  if (!doc) return null;
  const r = doc as unknown as StoredReport;
  return {
    ...r,
    datePublished: r.datePublished ? new Date(r.datePublished).toISOString() : null,
    dateModified: new Date(r.dateModified).toISOString(),
  };
}

async function loadPublishedPreview(matchId: string): Promise<ClientPreview | null> {
  await ensureIndexes();
  const db = await getDb();
  const doc = await db
    .collection("match_previews")
    .findOne<Document>({ _id: matchId as never, status: "published" }, { projection: PREVIEW_PROJECTION });
  if (!doc) return null;
  const p = doc as unknown as StoredPreview;
  return {
    ...p,
    datePublished: p.datePublished ? new Date(p.datePublished).toISOString() : null,
    dateModified: new Date(p.dateModified).toISOString(),
  };
}

/** Builds MatchReport's `next` prop from each team's next fixture (already loaded by the match
 *  page for "Related fixtures") joined to that fixture's frozen prediction. A team with no next
 *  fixture, or one without a frozen prediction yet, is left out rather than guessed at. */
export async function buildNextMatches(
  homeNext: Fixture | null,
  awayNext: Fixture | null,
  homeTeamId: string,
  awayTeamId: string
): Promise<{ home?: NextMatch; away?: NextMatch }> {
  const ids = [homeNext?.match_id, awayNext?.match_id].filter((x): x is string => !!x);
  if (!ids.length) return {};
  const db = await getDb();
  const preds = await db.collection("predictions").find<Document>({ matchId: { $in: ids } }).toArray();
  const byId = new Map(preds.map((p) => [String(p.matchId), p]));

  const build = (fx: Fixture | null, ourTeamId: string): NextMatch | undefined => {
    if (!fx) return undefined;
    const p = byId.get(fx.match_id);
    const probs = p?.probs as { home: number; draw: number; away: number } | undefined;
    if (!probs) return undefined;
    const atHome = fx.home_team_id === ourTeamId;
    return {
      matchId: fx.match_id,
      opponent: atHome ? fx.away_team : fx.home_team,
      atHome,
      kickoffUtc: fx.kickoff_utc,
      win: pct(atHome ? probs.home : probs.away),
      draw: pct(probs.draw),
      lose: pct(atHome ? probs.away : probs.home),
      ...(p?.frozenAt ? { loggedAt: new Date(p.frozenAt as string | Date).toISOString() } : {}),
    };
  };
  return { home: build(homeNext, homeTeamId), away: build(awayNext, awayTeamId) };
}

/** Latest day's rows for the Track Record page's DayBoard. */
export async function getLatestDayBoard(): Promise<DayBoardData | null> {
  const db = await getDb();
  return db.collection<DayBoardData>("match_report_days").findOne({}, { sort: { _id: -1 } });
}

/** Batched `MatchTeaser` lookup for a page that already knows its own matchIds (one query, not one per row). */
export async function getTeaserMap(matchIds: string[]): Promise<Map<string, TeaserItem>> {
  if (matchIds.length === 0) return new Map();
  const db = await getDb();
  const items = await db
    .collection<TeaserItem>("match_reports")
    .find({ _id: { $in: matchIds as never[] }, status: "published" }, { projection: TEASER_FIELDS })
    .toArray();
  return new Map(items.map((i) => [i._id, i]));
}

/** Decorates a `getResults()` response with a `teasers` map keyed by matchId, for pages/routes
 *  that list results and want report links without changing lib/results.ts itself. */
export async function attachTeasers<T extends { results: { matchId: string }[] }>(
  data: T
): Promise<T & { teasers: Record<string, TeaserItem> }> {
  const map = await getTeaserMap(data.results.map((r) => r.matchId));
  return { ...data, teasers: Object.fromEntries(map) };
}

export interface HomeReportTeaser extends TeaserItem {
  home: string;
  away: string;
  score: string;
}

/** Most recently published reports, for the homepage's "Latest reports" row. */
export async function getLatestReportTeasers(limit = 4): Promise<HomeReportTeaser[]> {
  const db = await getDb();
  const docs = await db
    .collection<Document>("match_reports")
    .find(
      { status: "published" },
      { projection: { "report.verdict": 1, dateModified: 1, "analysis.home": 1, "analysis.away": 1, score: 1 } }
    )
    .sort({ dateModified: -1 })
    .limit(limit)
    .toArray();
  return docs.map((d) => ({
    _id: String(d._id),
    report: d.report as { verdict?: string } | undefined,
    home: (d.analysis?.home as string | undefined) ?? "",
    away: (d.analysis?.away as string | undefined) ?? "",
    score: (d.score as string | undefined) ?? "",
  }));
}

export interface RecentReportTeaser extends TeaserItem {
  matchId: string;
  home: string;
  away: string;
  score: string;
}

/** Recently published reports for one league or one team — league/team pages' "Recent reports" section.
 *  Over-fetches finished matches since not every one has a published report yet. */
export async function getRecentReports(filter: { league?: League; teamId?: string }, limit = 5): Promise<RecentReportTeaser[]> {
  const db = await getDb();
  const matchFilter: Document = { status: "FINISHED" };
  if (filter.league) matchFilter.league = filter.league;
  if (filter.teamId) matchFilter.$or = [{ homeTeamId: filter.teamId }, { awayTeamId: filter.teamId }];

  const matches = await db
    .collection<Document>("matches")
    .find(matchFilter, { projection: { homeTeamId: 1, awayTeamId: 1, score: 1, kickoffUtc: 1 } })
    .sort({ kickoffUtc: -1 })
    .limit(limit * 3)
    .toArray();
  if (matches.length === 0) return [];

  const matchIds = matches.map((m) => String(m._id));
  const teaserMap = await getTeaserMap(matchIds);
  if (teaserMap.size === 0) return [];

  const teamIds = [...new Set(matches.flatMap((m) => [m.homeTeamId, m.awayTeamId]))];
  const teamDocs = await db.collection<Document>("teams").find({ _id: { $in: teamIds as never[] } }, { projection: { name: 1 } }).toArray();
  const teamName = new Map(teamDocs.map((t) => [String(t._id), String(t.name)]));

  return matches
    .filter((m) => teaserMap.has(String(m._id)))
    .slice(0, limit)
    .map((m) => {
      const teaser = teaserMap.get(String(m._id))!;
      const score = m.score ? `${m.score.home}-${m.score.away}` : "";
      return {
        ...teaser,
        matchId: String(m._id),
        home: teamName.get(String(m.homeTeamId)) ?? "",
        away: teamName.get(String(m.awayTeamId)) ?? "",
        score,
      };
    });
}

/** Track Record's "Latest matchday" block: the latest day with reports, how many of its picks were
 *  right and EdgeIQ's three biggest calls against the market (on the result that happened). Built from the day's report list plus each game's prediction. */
export interface LatestMatchday {
  date: string;
  total: number;
  correct: number;
  /** EdgeIQ's three biggest calls against the market, with both clubs for crests. */
  calls: (DayRow & { home: { name: string; apiFootballId: number | null }; away: { name: string; apiFootballId: number | null }; homeScore: string; awayScore: string })[];
}
export async function getLatestMatchday(): Promise<LatestMatchday | null> {
  const day = await getLatestDayBoard();
  if (!day || day.rows.length === 0) return null;
  const db = await getDb();
  const preds = await db.collection("predictions")
    .find({ matchId: { $in: day.rows.map((r) => r.id) as never[] } }, { projection: { matchId: 1, pick: 1, probs: 1, modelCorrect: 1 } })
    .toArray();
  const predBy = new Map(preds.map((p) => [String(p.matchId), p]));
  const settled = day.rows.filter((r) => typeof predBy.get(r.id)?.modelCorrect === "boolean");
  const calls = [...day.rows].filter((r) => r.edge > r.market).sort((a, b) => b.edge - b.market - (a.edge - a.market)).slice(0, 3);
  // Both clubs for each call (crest + name), from the match and team records.
  const ms = await db.collection("matches").find({ _id: { $in: calls.map((c) => c.id) as never[] } }, { projection: { homeTeamId: 1, awayTeamId: 1 } }).toArray();
  const teamIds = [...new Set(ms.flatMap((m) => [String(m.homeTeamId), String(m.awayTeamId)]))];
  const teams = await db.collection("teams").find({ _id: { $in: teamIds as never[] } }, { projection: { name: 1, "aliases.apiFootball": 1 } }).toArray();
  const team = new Map(teams.map((t) => [String(t._id), { name: String(t.name), apiFootballId: (t.aliases?.apiFootball as number | undefined) ?? null }]));
  const matchBy = new Map(ms.map((m) => [String(m._id), m]));
  const withClubs = calls.map((c) => {
    const m = matchBy.get(c.id);
    const [hn, an] = c.label.split(" v ");
    const [hs, as] = c.score.split("-");
    return {
      ...c,
      home: team.get(String(m?.homeTeamId)) ?? { name: hn, apiFootballId: null },
      away: team.get(String(m?.awayTeamId)) ?? { name: an, apiFootballId: null },
      homeScore: hs ?? "", awayScore: as ?? "",
    };
  });
  return {
    date: day._id,
    total: settled.length,
    correct: settled.filter((r) => predBy.get(r.id)!.modelCorrect === true).length,
    calls: withClubs,
  };
}
