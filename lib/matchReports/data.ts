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
import type { DayBoardData, NextMatch, StoredReport } from "./types";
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
