/**
 * Data access layer — MongoDB Atlas backed.
 *
 * Drop-in replacement for the file-based lib/data.ts.
 * Pages and components are unchanged — only this file knows about storage.
 *
 * Requires: npm install mongodb
 * Env var:  MONGODB_URI  (same connection string as the pipeline)
 * Optional: MONGODB_DB   (default: "edgeanalysts")
 */

import { MongoClient, type Db } from "mongodb";
import { unstable_cache } from "next/cache";
import type { Article, ArticleDetail, EvOutcome, EvSignal, Fixture, League, LeagueStats, Prediction, Result, SettledEvSignal, TrackRecordRow, UpcomingFixtureWithSignal } from "./types";
import { resolveCtaAffiliates, getAffiliateList, pickRandomAffiliate, type CtaAffiliate } from "./affiliates";
import { LEAGUE_CODES } from "./leagues";
import { getLiveApiFixtures, getLiveFixtureEvents } from "./liveScores";
import { mapMatchEvent, type MatchEvent } from "./matchEvents";
import { getLiveOddsForFixtures } from "./liveFixtures";
import { MIN_EV, deVig, type Triple } from "./marketDisplay";
import { bestPrice as sharedBestPrice, splitBestPrice } from "./bestPrice";

/** Runs `fn` over `items` with at most `limit` in flight at once, preserving order. */
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// ---------------------------------------------------------------- connection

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

/** Shared cached connection for other data modules (e.g. lib/trackRecord.ts). */
export const getDb = db;

// ---------------------------------------------------------------- fixtures

export interface FixtureWithPrediction {
  fixture: Fixture;
  prediction: Prediction | null;
}

/**
 * Upcoming fixtures joined to their frozen predictions (null until frozen), soonest first.
 * "Upcoming" = SCHEDULED or LIVE, kickoff in the next 45 days.
 */
// Every upcoming fixture across all leagues for 45 days. Match pages (related
// fixtures) and league hubs call this per request, and it was uncached — the
// main cost behind ~6s match/league page loads. Shared 60s cache.
export const getFixtures = unstable_cache(loadFixtures, ["fixtures-v1"], { revalidate: 60 });

async function loadFixtures(): Promise<FixtureWithPrediction[]> {
  const d = await db();
  const now = new Date().toISOString();
  const horizon = new Date(Date.now() + 45 * 86400_000).toISOString();

  const matches = await d
    .collection("matches")
    .find(
      { status: { $in: ["SCHEDULED", "LIVE"] }, kickoffUtc: { $gte: now, $lte: horizon } },
      { projection: { league: 1, season: 1, kickoffUtc: 1, homeTeamId: 1, awayTeamId: 1, round: 1 } },
    )
    .sort({ kickoffUtc: 1 })
    .toArray();

  if (matches.length === 0) return [];

  const matchIds = matches.map((m) => m._id);
  const teamIds = [...new Set(matches.flatMap((m) => [m.homeTeamId, m.awayTeamId]))];
  const [preds, teamDocs] = await Promise.all([
    d.collection("predictions").find(
      { matchId: { $in: matchIds as any[] } },
      { projection: { matchId: 1, modelVersion: 1, probs: 1, pick: 1, frozenAt: 1, hash: 1, modelCorrect: 1 } },
    ).toArray(),
    d.collection("teams").find({ _id: { $in: teamIds as any[] } }, { projection: { name: 1 } }).toArray(),
  ]);
  const predByMatch = new Map(preds.map((p) => [String(p.matchId), p]));
  const teamName = new Map(teamDocs.map((t) => [String(t._id), String(t.name)]));

  return matches.map((m) => {
    const pred = predByMatch.get(String(m._id)) ?? null;
    const fixture: Fixture = {
      match_id: String(m._id),
      league: m.league as League,
      season: m.season as string,
      kickoff_utc: m.kickoffUtc as string,
      home_team: teamName.get(String(m.homeTeamId)) ?? (String(m.homeTeamId)),
      away_team: teamName.get(String(m.awayTeamId)) ?? (String(m.awayTeamId)),
      home_team_id: String(m.homeTeamId),
      away_team_id: String(m.awayTeamId),
      round: (m.round as string | undefined) ?? null,
    };
    const prediction: Prediction | null = pred
      ? {
          match_id: String(pred.matchId),
          model_version: pred.modelVersion as string,
          probs: pred.probs as Prediction["probs"],
          pick: pred.pick as Prediction["pick"],
          frozen_at: pred.frozenAt as string,
          hash: pred.hash as string,
          model_correct: pred.modelCorrect as boolean | null,
        }
      : null;
    return { fixture, prediction };
  });
}

// ---------------------------------------------------------------- track record

export async function getTrackRecord(): Promise<TrackRecordRow[]> {
  const d = await db();

  const preds = await d
    .collection("predictions")
    // $in: [true, false] reliably matches settled predictions across drivers,
    // where { $ne: null } can behave inconsistently.
    .find({ modelCorrect: { $in: [true, false] } })
    .sort({ frozenAt: -1 })
    .limit(500) // last 500 settled — plenty for the page, fast query
    .toArray();

  if (preds.length === 0) return [];

  const matchIds = preds.map((p) => String(p.matchId));
  const matches = await d.collection("matches").find({ _id: { $in: matchIds as any[] } }).toArray();
  const matchById = new Map(matches.map((m) => [String(m._id), m]));

  const teamIds = [...new Set(matches.flatMap((m) => [m.homeTeamId, m.awayTeamId]))];
  const teamDocs = await d.collection("teams").find({ _id: { $in: teamIds as any[] } }).toArray();
  const teamName = new Map(teamDocs.map((t) => [String(t._id), String(t.name)]));

  // Defensive: a prediction settled against a match whose kickoff hasn't
  // happened yet is an impossible state (seen in practice from a duplicate
  // fixture entry the results pipeline matched a finished match to instead
  // of the real, still-scheduled one) — hide it rather than show a result
  // for a game that hasn't been played.
  const nowIso = new Date().toISOString();

  return preds
    .filter((p) => {
      const m = matchById.get(String(p.matchId));
      return !!m && (m.kickoffUtc as string) <= nowIso;
    })
    .map((p) => {
      const m = matchById.get(String(p.matchId))!;
      return {
        fixture: {
          match_id: String(m._id),
          league: m.league as League,
          season: m.season as string,
          kickoff_utc: m.kickoffUtc as string,
          home_team: teamName.get(String(m.homeTeamId)) ?? (String(m.homeTeamId)),
          away_team: teamName.get(String(m.awayTeamId)) ?? (String(m.awayTeamId)),
          home_team_id: String(m.homeTeamId),
          away_team_id: String(m.awayTeamId),
          round: (m.round as string | undefined) ?? null,
        },
        prediction: {
          match_id: String(p.matchId),
          model_version: p.modelVersion as string,
          probs: p.probs as Prediction["probs"],
          pick: p.pick as Prediction["pick"],
          frozen_at: p.frozenAt as string,
          hash: p.hash as string,
          model_correct: p.modelCorrect as boolean,
        },
        result: {
          match_id: String(m._id),
          fthg: (m.score?.home ?? 0) as number,
          ftag: (m.score?.away ?? 0) as number,
          ftr: m.ftr as Result["ftr"],
          penalty_score: m.penaltyScore
            ? { home: m.penaltyScore.home as number, away: m.penaltyScore.away as number }
            : null,
          status: m.status as string,
        },
      };
    })
    // The query above is ordered by frozenAt (when the pick was locked in),
    // which doesn't track kickoff order — predictions get frozen in batches
    // that don't line up with match date. Re-sort by the actual kickoff time
    // so "most recent" means the most recently played match, not the most
    // recently frozen pick.
    .sort((a, b) => (a.fixture.kickoff_utc < b.fixture.kickoff_utc ? 1 : a.fixture.kickoff_utc > b.fixture.kickoff_utc ? -1 : 0));
}

// ---------------------------------------------------------------- stats

// Accuracy over every settled prediction — only changes when matches settle,
// so a 5-minute cache is plenty and keeps this $lookup off the per-visit path.
export const getStats = unstable_cache(loadStats, ["league-stats-v1"], { revalidate: 300 });

async function loadStats(): Promise<LeagueStats[]> {
  const d = await db();
  const nowIso = new Date().toISOString();

  const pipeline = [
    { $match: { modelCorrect: { $in: [true, false] } } },
    { $project: { matchId: 1, modelCorrect: 1 } },
    {
      $lookup: {
        from: "matches",
        localField: "matchId",
        foreignField: "_id",
        // Only the two fields used below — not the whole match document.
        pipeline: [{ $project: { league: 1, kickoffUtc: 1 } }],
        as: "match",
      },
    },
    { $unwind: "$match" },
    // Same guard as getTrackRecord() — a settled prediction against a match
    // that hasn't kicked off yet is an impossible state (duplicate-fixture
    // pipeline bug), and shouldn't count toward accuracy.
    { $match: { "match.kickoffUtc": { $lte: nowIso } } },
    {
      $group: {
        _id: "$match.league",
        settled: { $sum: 1 },
        correct: { $sum: { $cond: ["$modelCorrect", 1, 0] } },
      },
    },
  ];

  const rows = await d.collection("predictions").aggregate(pipeline).toArray();
  const totals = rows.reduce(
    (acc, r) => ({ settled: acc.settled + r.settled, correct: acc.correct + r.correct }),
    { settled: 0, correct: 0 }
  );

  const byLeague = new Map(rows.map((r) => [String(r._id), r]));

  const order: (League | "ALL")[] = ["ALL", ...LEAGUE_CODES];

  return order
    .filter((k) => k === "ALL" ? totals.settled > 0 : byLeague.has(k))
    .map((league) => {
      const b = league === "ALL" ? totals : byLeague.get(league)!;
      return {
        league,
        settled: b.settled,
        correct: b.correct,
        accuracy: b.settled ? b.correct / b.settled : 0,
      };
    });
}

/**
 * Prediction coverage for the current season: how many of this season's played
 * (FINISHED) fixtures we made a settled prediction for. Season-scoped because the
 * matches collection also holds 20k+ historical finished fixtures — a bare
 * count of status:"FINISHED" would be meaningless here.
 */
export async function getPredictionCoverage(): Promise<{ predicting: number; totalFinished: number }> {
  const d = await db();
  const nowIso = new Date().toISOString();
  // Same guard as getTrackRecord()/getStats() — a match marked FINISHED with
  // a kickoff that hasn't happened yet is an impossible state (duplicate-
  // fixture pipeline bug) and shouldn't count as a played fixture.
  const seasons = (await d.collection("matches").distinct("season", { status: "FINISHED", kickoffUtc: { $lte: nowIso } })).sort();
  const latest = seasons[seasons.length - 1];
  if (!latest) return { predicting: 0, totalFinished: 0 };

  const finished = await d
    .collection("matches")
    .find({ status: "FINISHED", season: latest, kickoffUtc: { $lte: nowIso } }, { projection: { _id: 1 } })
    .toArray();
  const ids = finished.map((m) => m._id);
  const predicting = ids.length
    ? await d.collection("predictions").countDocuments({ matchId: { $in: ids as any[] }, modelCorrect: { $in: [true, false] } })
    : 0;

  return { predicting, totalFinished: finished.length };
}

// ---------------------------------------------------------------- ev signals

interface FixtureInfo {
  homeTeam: string; awayTeam: string; homeTeamId: string; awayTeamId: string; kickoffUtc: string;
  homeApiFootballId: number | null; awayApiFootballId: number | null; status: string; season: string;
  round: string | null;
  league: string;
}

// Shared by getEvSignals/getSettledEvSignals — resolves matchId -> display
// names + kickoff via a single matches+teams join instead of N+1 lookups.
async function attachFixtureInfo(d: Db, matchIds: string[]): Promise<Map<string, FixtureInfo>> {
  const uniqueIds = [...new Set(matchIds)];
  if (uniqueIds.length === 0) return new Map();

  const matches = await d
    .collection("matches")
    .find(
      { _id: { $in: uniqueIds as any[] } },
      { projection: { homeTeamId: 1, awayTeamId: 1, kickoffUtc: 1, status: 1, season: 1, round: 1, league: 1 } },
    )
    .toArray();
  const matchById = new Map(matches.map((m) => [String(m._id), m]));

  const teamIds = [...new Set(matches.flatMap((m) => [m.homeTeamId, m.awayTeamId]))];
  const teamDocs = await d
    .collection("teams")
    .find({ _id: { $in: teamIds as any[] } }, { projection: { name: 1, "aliases.apiFootball": 1 } })
    .toArray();
  const teamName = new Map(teamDocs.map((t) => [String(t._id), String(t.name)]));
  const teamApiFootballId = new Map(teamDocs.map((t) => [String(t._id), (t.aliases?.apiFootball as number | undefined) ?? null]));

  const out = new Map<string, FixtureInfo>();
  for (const id of uniqueIds) {
    const m = matchById.get(id);
    out.set(id, {
      homeTeam: m ? teamName.get(String(m.homeTeamId)) ?? String(m.homeTeamId) : id,
      awayTeam: m ? teamName.get(String(m.awayTeamId)) ?? String(m.awayTeamId) : "",
      homeTeamId: m ? String(m.homeTeamId) : "",
      awayTeamId: m ? String(m.awayTeamId) : "",
      kickoffUtc: m ? (m.kickoffUtc as string) : "",
      homeApiFootballId: m ? teamApiFootballId.get(String(m.homeTeamId)) ?? null : null,
      awayApiFootballId: m ? teamApiFootballId.get(String(m.awayTeamId)) ?? null : null,
      status: m ? (m.status as string) : "",
      season: m ? (m.season as string) : "",
      round: m ? ((m.round as string | undefined) ?? null) : null,
      league: m ? String(m.league ?? "") : "",
    });
  }
  return out;
}


/**
 * Live (unsettled) value signals, one card per MATCH — not per selection.
 * A fixture often has more than one ev_signals doc clearing MIN_EV (e.g. both
 * an underdog win and the draw), which used to render as separate,
 * confusing cards for the same match. Now each match contributes its
 * model's own top pick (always shown) plus whichever selection has the
 * highest EV (`bestValue`, guaranteed to clear MIN_EV) — identical when the
 * model's pick is itself the best value, distinct otherwise.
 *
 * Shown in kickoff order (soonest match first) so the page reads as "what's
 * coming up", not a leaderboard. kickoff_utc only exists after the matches
 * join below, so candidate matches are found by EV in Mongo first (every
 * match with an outcome clearing MIN_EV — genuinely bounded by that
 * threshold, not an arbitrary row count) and the final display order is
 * applied afterwards. No further cap: the page's own league/timeframe
 * filters are what narrow this down for the visitor, and a fixed top-N cut
 * here would silently hide real value in whichever leagues/matches didn't
 * happen to have the very biggest edges that day — which is exactly what
 * was happening to Premier League signals once European leagues (with
 * their own, sometimes larger, edges) were added.
 */
async function loadEvSignals(): Promise<EvSignal[]> {
  const d = await db();

  // Only the distinct match ids are needed here, not the full candidate docs.
  const candidateIds = (await d
    .collection("ev_signals")
    .distinct("matchId", { settledResult: null, ev: { $gte: MIN_EV } }))
    .map(String);
  if (candidateIds.length === 0) return [];

  // Narrow to matches that are still upcoming BEFORE the heavy queries below.
  // Unsettled ev_signals rows for past matches (settlement lag) otherwise
  // pull every one of their signals and odds snapshots on every request,
  // only to be discarded by the status/kickoff guard further down.
  const nowIso = new Date().toISOString();
  const matchIds = (await d
    .collection("matches")
    .find(
      { _id: { $in: candidateIds as any[] }, status: "SCHEDULED", kickoffUtc: { $gt: nowIso } },
      { projection: { _id: 1 } },
    )
    .toArray())
    .map((m) => String(m._id));
  if (matchIds.length === 0) return [];

  return buildSignalRows(d, matchIds, false);
}

// Builds the card rows for a set of upcoming match ids. With includeNonValue,
// matches that have a prediction and bookmaker prices but no stored ev_signals
// docs become odds-only rows (hasValue: false) instead of being skipped.
async function buildSignalRows(d: Db, matchIds: string[], includeNonValue: boolean): Promise<EvSignal[]> {
  const [allSignals, preds, info, snaps] = await Promise.all([
    d.collection("ev_signals").find(
      { matchId: { $in: matchIds as any[] } },
      { projection: { matchId: 1, selection: 1, ev: 1, league: 1, createdAt: 1, modelProb: 1, marketProb: 1, bestPrice: 1, bestBookmaker: 1 } },
    ).toArray(),
    d.collection("predictions").find(
      { matchId: { $in: matchIds as any[] } },
      { projection: { matchId: 1, pick: 1, probs: 1 } },
    ).toArray(),
    attachFixtureInfo(d, matchIds),
    // Live odds snapshots — the same source the Compare-books drawer reads —
    // so the "Back" CTAs never show a price/bookmaker that's gone stale
    // relative to what's in the drawer underneath them.
    d.collection("odds_snapshots").find(
      { matchId: { $in: matchIds as any[] } },
      { projection: { matchId: 1, bookmaker: 1, prices: 1 } },
    ).toArray(),
  ]);

  const predByMatch = new Map(preds.map((p) => [String(p.matchId), p]));
  const signalsByMatch = new Map<string, typeof allSignals>();
  for (const s of allSignals) {
    const mid = String(s.matchId);
    const bucket = signalsByMatch.get(mid);
    if (bucket) bucket.push(s); else signalsByMatch.set(mid, [s]);
  }
  const snapsByMatch = new Map<string, typeof snaps>();
  for (const snap of snaps) {
    const mid = String(snap.matchId);
    const bucket = snapsByMatch.get(mid);
    if (bucket) bucket.push(snap); else snapsByMatch.set(mid, [snap]);
  }

  // One affiliate-list fetch resolves both the live snapshot rows and every
  // stored bestBookmaker fallback in a single pass.
  const bookmakerKeys = [...snaps.map((s) => String(s.bookmaker)), ...allSignals.map((s) => String(s.bestBookmaker))];
  const ctaByBookmaker = await resolveCtaAffiliates(bookmakerKeys);

  // `fallback` seeds model_prob/market_prob/ev/best_price from a stored
  // ev_signals doc when one exists for this selection — but the model's own
  // pick doesn't always have one (a match can carry ev_signals docs for only
  // the selections that clear a value bar), so model_prob in particular must
  // come from the prediction itself, never silently swapped for a different
  // selection's doc the way an `?? otherDoc` fallback would.
  function resolveOutcome(
    mid: string,
    selection: EvOutcome["selection"],
    fallback: { modelProb: number; marketProb: number; ev: number; bestPrice: number; bestBookmaker: string },
  ): EvOutcome {
    let bestPrice = fallback.bestPrice;
    let bestBookmaker = fallback.bestBookmaker;
    let cta = ctaByBookmaker.get(bestBookmaker) ?? null;
    let marketProb = fallback.marketProb;
    let book: EvOutcome["book"] = null, exchange: EvOutcome["exchange"] = null;

    const rows = (snapsByMatch.get(mid) ?? [])
      .map((snap) => {
        const price = snap.prices?.[selection];
        return { bookmaker: String(snap.bookmaker), price: typeof price === "number" ? price : null, cta: ctaByBookmaker.get(String(snap.bookmaker)) ?? null };
      })
      .filter((r): r is { bookmaker: string; price: number; cta: CtaAffiliate | null } => r.price !== null);

    if (rows.length > 0) {
      // Best live price across every book sets a fresh market-probability
      // estimate even when there's no ev_signals doc for this selection.
      const marketBest = rows.reduce((a, b) => (b.price > a.price ? b : a));
      marketProb = 1 / marketBest.price;

      // Shared best-price logic (lib/bestPrice): partners first, then best price,
      // so this card shows exactly the top row of the match page Best Odds panel.
      const top = sharedBestPrice(rows.map((r) => ({ bookmaker: r.bookmaker, prices: { [selection]: r.price }, cta: r.cta })), selection).best;
      if (top) {
        bestPrice = top.price;
        bestBookmaker = top.bookmaker;
        cta = top.cta;
      }
      // Display only: the Bookmaker and Exchange columns, each ranked on its own.
      const split = splitBestPrice(rows.map((r) => ({ bookmaker: r.bookmaker, prices: { [selection]: r.price }, cta: r.cta })), selection);
      const quote = (b: typeof split.bookmaker.best) => (b ? { price: b.price, bookmaker: b.bookmaker, cta: b.partner ? b.cta : null } : null);
      book = quote(split.bookmaker.best);
      exchange = quote(split.exchange.best);
    }

    return { selection, model_prob: fallback.modelProb, market_prob: marketProb, ev: fallback.ev, best_price: bestPrice, best_bookmaker: bestBookmaker, cta, book, exchange };
  }

  // Odds-only row: prediction + live bookmaker prices, no stored value signal.
  // EV per outcome = model probability x best price - 1, computed here so the
  // card's best-price column and audit rows still have numbers to show.
  function oddsOnlyRow(mid: string, pred: Record<string, unknown>): EvSignal | null {
    const f = info.get(mid);
    if (!f || f.status !== "SCHEDULED" || !f.kickoffUtc || f.kickoffUtc <= new Date().toISOString()) return null;
    const probs = (pred.probs ?? {}) as Record<string, number>;
    const sels = ["home", "draw", "away"] as const;
    const outcomes = Object.fromEntries(sels.map((sel) => {
      const o = resolveOutcome(mid, sel, { modelProb: probs[sel] ?? 0, marketProb: 0, ev: 0, bestPrice: 0, bestBookmaker: "" });
      return [sel, { ...o, ev: o.best_price > 0 ? o.model_prob * o.best_price - 1 : 0 }];
    })) as EvSignal["outcomes"];
    if (!sels.some((sel) => outcomes[sel].best_price > 0)) return null; // no prices yet
    const pick = (pred.pick as EvOutcome["selection"] | undefined) ?? "home";
    const best = sels.reduce((a, b) => (outcomes[b].ev > outcomes[a].ev ? b : a));
    return {
      match_id: mid,
      league: f.league as League,
      season: f.season,
      round: f.round,
      created_at: new Date().toISOString(),
      home_team: f.homeTeam,
      away_team: f.awayTeam,
      home_team_id: f.homeTeamId,
      away_team_id: f.awayTeamId,
      home_api_football_id: f.homeApiFootballId,
      away_api_football_id: f.awayApiFootballId,
      kickoff_utc: f.kickoffUtc,
      model: outcomes[pick],
      bestValue: outcomes[best],
      sameAsModel: pick === best,
      outcomes,
      hasValue: false,
    };
  }

  const rows: EvSignal[] = [];
  for (const mid of matchIds) {
    const docs = signalsByMatch.get(mid) ?? [];
    const pred = predByMatch.get(mid);
    if (!pred) continue; // can't show "model recommends" without a prediction
    if (docs.length === 0) {
      if (!includeNonValue) continue;
      const row = oddsOnlyRow(mid, pred);
      if (row) rows.push(row);
      continue;
    }

    const pick = pred.pick as "home" | "draw" | "away";
    const bestValueDoc = docs.reduce((a, b) => ((b.ev as number) > (a.ev as number) ? b : a));
    const modelDoc = docs.find((s) => s.selection === pick);
    const modelProb = ((pred.probs as Record<string, number> | undefined)?.[pick]) ?? (modelDoc?.modelProb as number | undefined) ?? 0;

    const f = info.get(mid);
    // ev_signals docs only get settledResult filled in by the settlement
    // pipeline — if that step is missed or lags, a match that's already
    // kicked off (or finished) keeps matching `settledResult: null` above
    // and would otherwise reappear here as a "Best upcoming edge" forever.
    // Guard directly against the match's own status/kickoff instead of
    // trusting settledResult alone.
    if (!f || f.status !== "SCHEDULED" || !f.kickoffUtc || f.kickoffUtc <= new Date().toISOString()) continue;
    rows.push({
      match_id: mid,
      league: bestValueDoc.league as League,
      season: f.season,
      round: f.round,
      created_at: bestValueDoc.createdAt as string,
      home_team: f?.homeTeam ?? mid,
      away_team: f?.awayTeam ?? "",
      home_team_id: f?.homeTeamId ?? "",
      away_team_id: f?.awayTeamId ?? "",
      home_api_football_id: f?.homeApiFootballId ?? null,
      away_api_football_id: f?.awayApiFootballId ?? null,
      kickoff_utc: f?.kickoffUtc ?? "",
      model: resolveOutcome(mid, pick, {
        modelProb,
        marketProb: (modelDoc?.marketProb as number | undefined) ?? 0,
        ev: (modelDoc?.ev as number | undefined) ?? 0,
        bestPrice: (modelDoc?.bestPrice as number | undefined) ?? 0,
        bestBookmaker: (modelDoc?.bestBookmaker as string | undefined) ?? "",
      }),
      bestValue: resolveOutcome(mid, bestValueDoc.selection as EvOutcome["selection"], {
        modelProb: bestValueDoc.modelProb as number,
        marketProb: bestValueDoc.marketProb as number,
        ev: bestValueDoc.ev as number,
        bestPrice: bestValueDoc.bestPrice as number,
        bestBookmaker: bestValueDoc.bestBookmaker as string,
      }),
      sameAsModel: pick === bestValueDoc.selection,
      hasValue: docs.some((doc) => (doc.ev as number) >= MIN_EV),
      outcomes: Object.fromEntries((["home", "draw", "away"] as const).map((sel) => {
        const doc = docs.find((s) => s.selection === sel);
        return [sel, resolveOutcome(mid, sel, {
          modelProb: ((pred.probs as Record<string, number> | undefined)?.[sel]) ?? (doc?.modelProb as number | undefined) ?? 0,
          marketProb: (doc?.marketProb as number | undefined) ?? 0,
          ev: (doc?.ev as number | undefined) ?? 0,
          bestPrice: (doc?.bestPrice as number | undefined) ?? 0,
          bestBookmaker: (doc?.bestBookmaker as string | undefined) ?? "",
        })];
      })) as EvSignal["outcomes"],
    });
  }

  return rows.sort((a, b) => {
    if (!a.kickoff_utc) return 1; // unresolved fixtures sink to the bottom
    if (!b.kickoff_utc) return -1;
    if (a.kickoff_utc !== b.kickoff_utc) return a.kickoff_utc < b.kickoff_utc ? -1 : 1;
    return b.bestValue.ev - a.bestValue.ev; // same kickoff — higher edge first
  });
}

// Homepage and /insights are force-dynamic, so without this every visit ran
// the full signals build against Mongo. Cached for 60s (stale-while-revalidate
// on Vercel, so visitors get the cached copy while it refreshes).
const getEvSignalsCached = unstable_cache(loadEvSignals, ["ev-signals-v1"], { revalidate: 60 });

export async function getEvSignals(): Promise<EvSignal[]> {
  const rows = await getEvSignalsCached();
  // Re-apply the kickoff guard on every request so a match that kicks off
  // inside the cache window drops off immediately rather than up to 60s late.
  const nowIso = new Date().toISOString();
  return rows.filter((r) => r.kickoff_utc > nowIso);
}

// Every upcoming fixture (next 15 days) with a frozen prediction and at least
// one bookmaker price, value or not, for the Insights "All odds & value" list.
// Value matches come back exactly as getEvSignals builds them (hasValue: true).
async function loadOddsFeed(): Promise<EvSignal[]> {
  const d = await db();
  const nowIso = new Date().toISOString();
  const horizon = new Date(Date.now() + 15 * 86_400_000).toISOString();
  const upcomingIds = (await d
    .collection("matches")
    .find({ status: "SCHEDULED", kickoffUtc: { $gt: nowIso, $lte: horizon } }, { projection: { _id: 1 } })
    .toArray())
    .map((m) => String(m._id));
  if (upcomingIds.length === 0) return [];
  const withOdds = (await d.collection("odds_snapshots").distinct("matchId", { matchId: { $in: upcomingIds as any[] } })).map(String);
  if (withOdds.length === 0) return [];
  return buildSignalRows(d, withOdds, true);
}

const getOddsFeedCached = unstable_cache(loadOddsFeed, ["odds-feed-v1"], { revalidate: 60 });

export async function getOddsFeed(): Promise<EvSignal[]> {
  const rows = await getOddsFeedCached();
  const nowIso = new Date().toISOString();
  return rows.filter((r) => r.kickoff_utc > nowIso);
}

// How many of today's (UK date) fixtures have already kicked off, for the
// "already kicked off — follow live" line above the odds list.
export async function getKickedOffTodayCount(): Promise<number> {
  const d = await db();
  const now = new Date();
  const ukDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" });
  const today = ukDate.format(now);
  const rows = await d
    .collection("matches")
    .find(
      {
        kickoffUtc: { $gte: new Date(now.getTime() - 24 * 3600_000).toISOString(), $lte: now.toISOString() },
        status: { $nin: ["POSTPONED", "CANCELLED", "CANCELED", "ABANDONED"] },
      },
      { projection: { kickoffUtc: 1 } },
    )
    .toArray();
  return rows.filter((m) => ukDate.format(new Date(String(m.kickoffUtc))) === today).length;
}

// ---------------------------------------------------------------- live matches

export interface LiveMatchCard {
  matchId: string;
  league: League;
  homeTeam: string; awayTeam: string;
  homeTeamId: string; awayTeamId: string;
  homeApiFootballId: number | null; awayApiFootballId: number | null;
  score: { home: number; away: number } | null;
  elapsed: number | null;
  extra: number | null; // stoppage-time minute (e.g. 4 for "45+4"), when API-Football reports one
  afStatus: string | null; // raw API-Football code (1H/HT/2H/…) for display
  modelPick: "home" | "draw" | "away" | null;
  modelProb: number | null;  // our model's probability of modelPick
  marketProb: number | null; // market-implied probability of that same outcome
  cta: CtaAffiliate | null;  // random Betano/LiveScoreBet split — no single "best bookmaker" for a live match
  /** Most recent goal or card, for a one-line "⚽ 67' Kane" under the score. Null until the first one happens. */
  latestEvent: MatchEvent | null;
  /** Margin-free probabilities from the live odds feed (live_fixtures); null when no live price. */
  liveMarket: Triple | null;
  /** Red cards per side, counted from the same live events as latestEvent. */
  redCards: { home: number; away: number };
  /**
   * Best current partner price for the model's outcome, from the latest bookmaker snapshots via the
   * shared best-price logic (partners first), so it matches the top row of the match page Best odds
   * whenever a partner prices it. null when no partner has a price for that outcome; non-partner
   * prices are never shown on the live card.
   */
  bestOdds: { price: number; bookmaker: string; name: string; partner: boolean; cta: CtaAffiliate | null; at: string | null } | null;
  /** The best exchange partner price (Matchbook, Betfair Exchange) for the same outcome, shown as a
   *  secondary line so the exchange never takes the card's main button. */
  exchangeOdds: { price: number; name: string; cta: CtaAffiliate } | null;
}

/** Attach each live card's best price (one odds_snapshots read for all cards). */
async function attachLiveBestOdds(d: Db, cards: Omit<LiveMatchCard, "bestOdds" | "exchangeOdds">[]): Promise<LiveMatchCard[]> {
  if (cards.length === 0) return [];
  const snaps = await d.collection("odds_snapshots")
    .find({ matchId: { $in: cards.map((c) => c.matchId) as any[] } }, { projection: { matchId: 1, bookmaker: 1, prices: 1, fetchedAt: 1 } })
    .toArray();
  const ctaByBookmaker = await resolveCtaAffiliates([...new Set(snaps.map((s) => String(s.bookmaker)))]);
  return cards.map((c) => {
    if (!c.modelPick) return { ...c, bestOdds: null, exchangeOdds: null };
    const rows = snaps.filter((s) => String(s.matchId) === c.matchId).map((s) => ({
      bookmaker: String(s.bookmaker),
      prices: (s.prices ?? {}) as Record<"home" | "draw" | "away", number | null>,
      fetchedAt: s.fetchedAt instanceof Date ? s.fetchedAt.toISOString() : s.fetchedAt ? String(s.fetchedAt) : null,
      cta: ctaByBookmaker.get(String(s.bookmaker)) ?? null,
    }));
    // Bookmakers for the main button, exchanges on their own line (lib/bookmakers isExchange).
    const { at } = sharedBestPrice(rows, c.modelPick);
    const split = splitBestPrice(rows, c.modelPick);
    const best = split.bookmaker.best, ex = split.exchange.best;
    return {
      ...c,
      bestOdds: best?.partner && best.cta ? { price: best.price, bookmaker: best.bookmaker, name: best.name, partner: true, cta: best.cta, at } : null,
      exchangeOdds: ex?.partner && ex.cta ? { price: ex.price, name: ex.name, cta: ex.cta } : null,
    };
  });
}

/**
 * Currently in-play matches for the homepage live bar, sourced from the same
 * real-time API-Football feed as /api/live-scores (not the match_stats
 * collection's `isLive` flag — that's written by a separate background
 * pipeline job that can lag several minutes behind actual kickoff). Empty
 * array (not an error) when nothing is live right now.
 */
export async function getLiveMatches(): Promise<LiveMatchCard[]> {
  const liveFixtures = await getLiveApiFixtures();
  if (liveFixtures.length === 0) return [];

  const d = await db();
  const apiIds = liveFixtures.map((f) => f.apiFixtureId);
  const matches = await d.collection("matches").find({ "sourceRefs.apiFootballFixtureId": { $in: apiIds } }).toArray();
  if (matches.length === 0) return [];

  const matchIds = matches.map((m) => String(m._id));
  const [preds, sigs, affiliateList, liveOdds] = await Promise.all([
    d.collection("predictions").find({ matchId: { $in: matchIds as any[] } }).toArray(),
    d.collection("ev_signals").find({ matchId: { $in: matchIds as any[] } }).toArray(),
    getAffiliateList(),
    getLiveOddsForFixtures(apiIds),
  ]);
  const predByMatch = new Map(preds.map((p) => [String(p.matchId), p]));
  const sigByKey = new Map(sigs.map((s) => [`${s.matchId}:${s.selection}`, s]));

  const teamIds = [...new Set(matches.flatMap((m) => [m.homeTeamId, m.awayTeamId]))];
  const teams = teamIds.length ? await d.collection("teams").find({ _id: { $in: teamIds as any[] } }).toArray() : [];
  const teamById = new Map(teams.map((t) => [String(t._id), t]));

  const fixtureByApiId = new Map(liveFixtures.map((f) => [f.apiFixtureId, f]));

  // One goal/card lookup per live match — individually 30s-cached in
  // getLiveFixtureEvents() (so this doesn't scale with visitor count, only
  // with how many tracked matches are live right now), but capped at 5
  // concurrent requests: firing all of them at once on a busy matchday (a
  // dozen+ live fixtures) was tripping a rate limit on API-Football's side
  // for whichever ones landed last in the burst.
  const apiIdList = matches
    .map((m) => m.sourceRefs?.apiFootballFixtureId as number | undefined)
    .filter((id): id is number => id != null);
  const eventsByApiId = new Map(
    await mapWithConcurrency(apiIdList, 5, async (id) => [id, await getLiveFixtureEvents(id)] as const)
  );

  return attachLiveBestOdds(d, matches.map((m): Omit<LiveMatchCard, "bestOdds" | "exchangeOdds"> => {
    const mid = String(m._id);
    const apiId = m.sourceRefs?.apiFootballFixtureId as number | undefined;
    const live = apiId != null ? fixtureByApiId.get(apiId) : undefined;
    const p = predByMatch.get(mid);
    const pick = p?.pick as "home" | "draw" | "away" | undefined;
    const sig = pick ? sigByKey.get(`${mid}:${pick}`) : undefined;
    const homeId = String(m.homeTeamId);
    const awayId = String(m.awayTeamId);
    const homeTeam = teamById.get(homeId);
    const awayTeam = teamById.get(awayId);
    const homeApiFootballId = homeTeam?.aliases?.apiFootball ?? null;

    const rawEvents = (apiId != null ? eventsByApiId.get(apiId) : undefined) ?? [];
    const latestRaw = [...rawEvents].reverse().find((e) => {
      const k = (e.kind ?? "").toLowerCase();
      return k.includes("goal") || k.includes("card");
    });
    const latestEvent = latestRaw ? mapMatchEvent(latestRaw, homeApiFootballId) : null;
    const mapped = rawEvents.map((e) => mapMatchEvent(e, homeApiFootballId)).filter((e) => /red/i.test(e.detail ?? ""));
    const redCards = { home: mapped.filter((e) => e.side === "home").length, away: mapped.filter((e) => e.side === "away").length };
    const odds = apiId != null ? liveOdds.get(apiId) : undefined;

    return {
      matchId: mid,
      league: (m.league ?? "PL") as League,
      homeTeam: homeTeam ? String(homeTeam.name) : homeId,
      awayTeam: awayTeam ? String(awayTeam.name) : awayId,
      homeTeamId: homeId,
      awayTeamId: awayId,
      homeApiFootballId,
      awayApiFootballId: awayTeam?.aliases?.apiFootball ?? null,
      score: live ? { home: live.homeScore ?? 0, away: live.awayScore ?? 0 } : null,
      elapsed: live?.elapsed ?? null,
      extra: live?.extra ?? null,
      afStatus: live?.status ?? null,
      modelPick: pick ?? null,
      modelProb: pick && p?.probs ? (p.probs[pick] as number) : null,
      marketProb: sig ? (sig.marketProb as number) : null,
      cta: pickRandomAffiliate(affiliateList),
      latestEvent,
      liveMarket: deVig(odds?.liveOdds),
      redCards,
    };
  }));
}

/** Settled EV signals (WIN/LOSE/VOID), most recent first — the public track record. */
// `settledResult: {$ne: null}` + sort on createdAt can't use a tight index and
// scans ev_signals; settled rows only change when matches settle, so cache 5 min.
export const getSettledEvSignals = unstable_cache(loadSettledEvSignals, ["settled-ev-signals-v1"], { revalidate: 300 });

async function loadSettledEvSignals(): Promise<SettledEvSignal[]> {
  const d = await db();
  const signals = await d
    .collection("ev_signals")
    .find({ settledResult: { $ne: null } })
    .sort({ createdAt: -1 })
    .limit(10)
    .toArray();

  const info = await attachFixtureInfo(d, signals.map((s) => String(s.matchId)));

  return signals.map((s) => {
    const f = info.get(String(s.matchId));
    return {
      match_id: String(s.matchId),
      league: s.league as League,
      selection: s.selection as SettledEvSignal["selection"],
      best_price: s.bestPrice as number,
      best_bookmaker: s.bestBookmaker as string,
      ev: s.ev as number,
      created_at: s.createdAt as string,
      settled_result: s.settledResult as SettledEvSignal["settled_result"],
      home_team: f?.homeTeam ?? String(s.matchId),
      away_team: f?.awayTeam ?? "",
      home_team_id: f?.homeTeamId ?? "",
      away_team_id: f?.awayTeamId ?? "",
    };
  });
}

/**
 * All SCHEDULED fixtures in the next 14 days, each joined to its prediction
 * (null until frozen) and its best value signal (highest EV, unsettled) — but
 * only when that best EV clears MIN_EV, so the "EV badge" means genuine value
 * rather than a raw best-of-three-selections that may be negative.
 */
// Cached 60s across all instances; the per-request filter in the wrapper
// drops anything that kicks off inside the cache window.
const getUpcomingWithSignalsCached = unstable_cache(loadUpcomingWithSignals, ["upcoming-signals-v1"], { revalidate: 60 });

export async function getUpcomingWithSignals(): Promise<UpcomingFixtureWithSignal[]> {
  const rows = await getUpcomingWithSignalsCached();
  const nowIso = new Date().toISOString();
  return rows.filter((r) => r.fixture.kickoff_utc >= nowIso);
}

async function loadUpcomingWithSignals(): Promise<UpcomingFixtureWithSignal[]> {
  const d = await db();
  const now = new Date().toISOString();
  const horizon = new Date(Date.now() + 14 * 86400_000).toISOString();

  const matches = await d
    .collection("matches")
    .find(
      { status: "SCHEDULED", kickoffUtc: { $gte: now, $lte: horizon } },
      { projection: { league: 1, season: 1, kickoffUtc: 1, homeTeamId: 1, awayTeamId: 1, round: 1 } },
    )
    .sort({ kickoffUtc: 1 })
    .toArray();

  if (matches.length === 0) return [];

  const matchIds = matches.map((m) => m._id);
  const teamIds = [...new Set(matches.flatMap((m) => [m.homeTeamId, m.awayTeamId]))];

  // Independent lookups — run in parallel rather than one after another.
  const [preds, sigs, teamDocs] = await Promise.all([
    d.collection("predictions").find(
      { matchId: { $in: matchIds as any[] } },
      { projection: { matchId: 1, modelVersion: 1, probs: 1, pick: 1, frozenAt: 1, hash: 1, modelCorrect: 1 } },
    ).toArray(),
    d.collection("ev_signals").find(
      { matchId: { $in: matchIds as any[] }, settledResult: null, ev: { $gte: MIN_EV } },
      { projection: { matchId: 1, selection: 1, ev: 1, bestPrice: 1, bestBookmaker: 1 } },
    ).toArray(),
    d.collection("teams").find(
      { _id: { $in: teamIds as any[] } },
      { projection: { name: 1, "aliases.apiFootball": 1 } },
    ).toArray(),
  ]);

  const predByMatch = new Map(preds.map((p) => [String(p.matchId), p]));
  const bestSignalByMatch = new Map<string, (typeof sigs)[number]>();
  for (const s of sigs) {
    const mid = String(s.matchId);
    const cur = bestSignalByMatch.get(mid);
    if (!cur || (s.ev as number) > (cur.ev as number)) bestSignalByMatch.set(mid, s);
  }

  const teamName = new Map(teamDocs.map((t) => [String(t._id), String(t.name)]));
  const teamApiFootballId = new Map(teamDocs.map((t) => [String(t._id), (t.aliases?.apiFootball as number | undefined) ?? null]));

  return matches.map((m) => {
    const mid = String(m._id);
    const p = predByMatch.get(mid);
    const s = bestSignalByMatch.get(mid);
    const fixture: Fixture = {
      match_id: mid,
      league: m.league as League,
      season: m.season as string,
      kickoff_utc: m.kickoffUtc as string,
      home_team: teamName.get(String(m.homeTeamId)) ?? String(m.homeTeamId),
      away_team: teamName.get(String(m.awayTeamId)) ?? String(m.awayTeamId),
      home_team_id: String(m.homeTeamId),
      away_team_id: String(m.awayTeamId),
      home_api_football_id: teamApiFootballId.get(String(m.homeTeamId)) ?? null,
      away_api_football_id: teamApiFootballId.get(String(m.awayTeamId)) ?? null,
      round: (m.round as string | undefined) ?? null,
    };
    return {
      fixture,
      prediction: p
        ? {
            match_id: mid,
            model_version: p.modelVersion as string,
            probs: p.probs as Prediction["probs"],
            pick: p.pick as Prediction["pick"],
            frozen_at: p.frozenAt as string,
            hash: p.hash as string,
            model_correct: p.modelCorrect as boolean | null,
          }
        : null,
      bestSignal: s
        ? {
            selection: s.selection as "home" | "draw" | "away",
            ev: s.ev as number,
            best_price: s.bestPrice as number,
            best_bookmaker: s.bestBookmaker as string,
          }
        : null,
    };
  });
}

// ---------------------------------------------------------------- articles

export async function getArticles(): Promise<Article[]> {
  const d = await db();
  const docs = await d
    .collection("articles")
    // List view only — skip the article body, which is the bulk of each doc.
    .find({}, { projection: { slug: 1, title: 1, publishedAt: 1, summary: 1, category: 1 } })
    .sort({ publishedAt: -1 })
    .limit(20)
    .toArray();

  // A pipeline-generated draft (e.g. a match-preview article queued ahead of
  // kickoff) can land here before it's fully written — filter incomplete
  // docs out rather than pass an undefined title/date/summary to the page.
  return docs
    .filter((a) => a.title && a.publishedAt && a.summary)
    .map((a) => ({
      slug: (a.slug as string) ?? String(a._id),
      title: a.title as string,
      published_at: a.publishedAt as string,
      summary: a.summary as string,
      category: a.category as string | undefined,
    }));
}

export async function getArticleBySlug(slug: string): Promise<ArticleDetail | null> {
  const d = await db();
  const a = await d.collection("articles").findOne({ slug });
  if (!a) return null;

  return {
    slug: a.slug as string,
    title: a.title as string,
    dek: a.dek as string | undefined,
    published_at: a.publishedAt as string,
    updated_at: a.updatedAt as string | undefined,
    author: a.author as string | undefined,
    summary: a.summary as string,
    sections: (a.sections as ArticleDetail["sections"]) ?? [],
    disclaimer: a.disclaimer as string | undefined,
    linkedin_url: a.linkedinUrl as string | undefined,
    links: a.links as ArticleDetail["links"],
  };
}
