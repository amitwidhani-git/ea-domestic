/**
 * Server-side readers for the affiliate-feed collections (read-only).
 *
 *   getLiveMarkets(matchIds)  Full Time prices for a list (homepage), batched, fresh only
 *   getMatchMarkets(matchId)  every kept market for one match (match page)
 *   getKickoffPrices(matchId) prices frozen at kick-off (match page, track record)
 *
 * All return empty/null without touching MongoDB when FEATURE_AFFILIATE_LIVE_ODDS
 * is off. Results are cached across instances (unstable_cache); the 15-minute
 * freshness rule is applied per request, outside the cache, so a cached price
 * can never be shown past its limit.
 */
import { unstable_cache } from "next/cache";
import type { Db } from "mongodb";
import { getDb } from "./data";
import { affiliateLiveOddsEnabled } from "./flags";
import { confirmedAsOf, feedKey, freshOrNull, toIso, USABLE_MAP_STATUSES } from "./affiliateMarket";
import { applyFeedToSignals, type BaselineOdds } from "./affiliateSignals";
import type { EvSignal } from "./types";
import { parseLambdas, type Lambdas } from "./modelMarkets";
import {
  loadKickoffPrices,
  loadLiveMarkets,
  loadMatchMarkets,
  type AffiliateStore,
  type MatchMarkets,
} from "./affiliateOddsCore";
import type { AffiliateId, DateLike, FeedKickoffPrices, FeedMatchPrices, RawEventMap, RawKickoffPrices, RawMarket, Side } from "./affiliateTypes";

export type { MatchMarkets } from "./affiliateOddsCore";

const DEFAULT_AFFILIATE: AffiliateId = "virginbet";

/** MongoDB implementation of the store: filtered, projected reads only. */
export function mongoAffiliateStore(d: Db): AffiliateStore {
  return {
    findMappings: (matchIds, affiliate) =>
      d.collection<RawEventMap>("affiliate_event_map")
        .find(
          { affiliate: feedKey(affiliate), matchId: { $in: matchIds }, status: { $in: [...USABLE_MAP_STATUSES] } },
          { projection: { _id: 0, affiliate: 1, brand: 1, eventId: 1, matchId: 1, status: 1, confidence: 1 } },
        )
        .toArray(),
    findMarkets: (eventIds, affiliate, marketTypes) =>
      d.collection<RawMarket>("affiliate_markets")
        .find(
          { affiliate: feedKey(affiliate), eventId: { $in: eventIds }, marketType: { $in: marketTypes } },
          { projection: { _id: 0, affiliate: 1, brand: 1, marketId: 1, eventId: 1, marketType: 1, name: 1, suspended: 1, updatedAt: 1, selections: 1 } },
        )
        .toArray(),
    findKickoffPrices: (eventIds, affiliate) =>
      d.collection<RawKickoffPrices>("affiliate_kickoff_prices")
        .find({ affiliate: feedKey(affiliate), eventId: { $in: eventIds } }, { projection: { _id: 0 } })
        .toArray(),
  };
}

// Cached builders. Arguments form part of the cache key; results are JSON-safe
// (Maps are converted to arrays before caching).
const cachedLiveMarkets = unstable_cache(
  async (matchIds: string[], affiliate: AffiliateId): Promise<FeedMatchPrices[]> =>
    [...(await loadLiveMarkets(mongoAffiliateStore(await getDb()), matchIds, affiliate)).values()],
  ["affiliate-live-markets-v1"],
  { revalidate: 30 },
);

const cachedMatchMarkets = unstable_cache(
  async (matchId: string, affiliate: AffiliateId): Promise<MatchMarkets | null> =>
    loadMatchMarkets(mongoAffiliateStore(await getDb()), matchId, affiliate),
  ["affiliate-match-markets-v1"],
  { revalidate: 30 },
);

// Frozen once written, so it can be cached for longer.
const cachedKickoffPrices = unstable_cache(
  async (matchId: string, affiliate: AffiliateId): Promise<FeedKickoffPrices | null> =>
    loadKickoffPrices(mongoAffiliateStore(await getDb()), matchId, affiliate),
  ["affiliate-kickoff-prices-v1"],
  { revalidate: 3600 },
);

/**
 * The feed's latest write for an affiliate (any market, in play included): its
 * heartbeat for the feed-alive rule (lib/affiliateMarket confirmedAsOf).
 * updatedAt may be a BSON Date or an ISO string, so it is converted before $max.
 */
async function loadFeedAsOf(affiliate: AffiliateId): Promise<string | null> {
  const d = await getDb();
  const [row] = await d
    .collection("affiliate_markets")
    .aggregate([{ $match: { affiliate: feedKey(affiliate) } }, { $group: { _id: null, t: { $max: { $toDate: "$updatedAt" } } } }])
    .toArray();
  return toIso(row?.t as DateLike | undefined);
}

const cachedFeedAsOf = unstable_cache(loadFeedAsOf, ["affiliate-feed-asof-v1"], { revalidate: 15 });

/** Heartbeat, or null on error (then each price's own time applies). */
export async function getFeedAsOf(affiliate: AffiliateId = DEFAULT_AFFILIATE): Promise<string | null> {
  if (!affiliateLiveOddsEnabled()) return null;
  try {
    return await cachedFeedAsOf(affiliate);
  } catch (err) {
    console.error("affiliate getFeedAsOf failed:", err);
    return null;
  }
}

/**
 * Fresh Full Time prices per match, keyed by matchId. Stale prices (over 15
 * minutes old) are left out, so callers fall back to the existing odds source.
 * Empty when the flag is off or on any read error (never breaks a page).
 */
export async function getLiveMarkets(
  matchIds: string[],
  opts: { affiliate?: AffiliateId; now?: number } = {},
): Promise<Record<string, FeedMatchPrices>> {
  if (!affiliateLiveOddsEnabled() || matchIds.length === 0) return {};
  const now = opts.now ?? Date.now();
  try {
    const sortedIds = [...new Set(matchIds)].sort(); // stable cache key regardless of caller order
    const affiliate = opts.affiliate ?? DEFAULT_AFFILIATE;
    const [rows, asOf] = await Promise.all([cachedLiveMarkets(sortedIds, affiliate), getFeedAsOf(affiliate)]);
    const out: Record<string, FeedMatchPrices> = {};
    for (const r of rows) {
      const fresh = freshOrNull(confirmedAsOf(r, asOf, now), now);
      if (fresh) out[r.matchId] = fresh;
    }
    return out;
  } catch (err) {
    console.error("affiliate getLiveMarkets failed:", err);
    return {};
  }
}

/**
 * Every kept market for one match, re-stamped by the feed-alive rule (confirmedAsOf).
 * Freshness is left to the caller: the match page shows a time on every price and
 * decides per phase what to hide.
 */
export async function getMatchMarkets(matchId: string, opts: { affiliate?: AffiliateId; now?: number } = {}): Promise<MatchMarkets | null> {
  if (!affiliateLiveOddsEnabled() || !matchId) return null;
  try {
    const affiliate = opts.affiliate ?? DEFAULT_AFFILIATE;
    const [mm, asOf] = await Promise.all([cachedMatchMarkets(matchId, affiliate), getFeedAsOf(affiliate)]);
    const now = opts.now ?? Date.now();
    return mm && { ...mm, markets: mm.markets.map((m) => confirmedAsOf(m, asOf, now)) };
  } catch (err) {
    console.error("affiliate getMatchMarkets failed:", err);
    return null;
  }
}

export interface LinkedEvent {
  matchId: string | null;
  eventId: string;
  eventName: string | null;
  startTime: string | null;
  status: string;
  confidence: number | null;
}

/**
 * Event-map rows starting in a window around now (staging validation: which of
 * today's games the feed has linked, and which are awaiting review / unmatched).
 * Not cached: it is a diagnostic read. Empty when the flag is off.
 */
export async function listLinkedEvents(opts: { affiliate?: AffiliateId; now?: number; hoursBack?: number; hoursAhead?: number } = {}): Promise<{
  counts: Record<string, number>;
  events: LinkedEvent[];
}> {
  if (!affiliateLiveOddsEnabled()) return { counts: {}, events: [] };
  const now = opts.now ?? Date.now();
  const from = new Date(now - (opts.hoursBack ?? 3) * 3_600_000);
  const to = new Date(now + (opts.hoursAhead ?? 36) * 3_600_000);
  const d = await getDb();
  // startTime is a BSON Date per the brief; also accept ISO strings in case a writer stores them that way.
  const filter = {
    affiliate: feedKey(opts.affiliate ?? DEFAULT_AFFILIATE),
    $or: [
      { startTime: { $gte: from, $lte: to } },
      { startTime: { $gte: from.toISOString(), $lte: to.toISOString() } },
    ],
  };
  const rows = await d
    .collection("affiliate_event_map")
    .find(filter, { projection: { _id: 0, matchId: 1, eventId: 1, eventName: 1, startTime: 1, status: 1, confidence: 1 } })
    .sort({ startTime: 1 })
    .limit(500)
    .toArray();
  const counts: Record<string, number> = {};
  const events = rows.map((r): LinkedEvent => {
    const status = String(r.status ?? "unknown");
    counts[status] = (counts[status] ?? 0) + 1;
    const st = r.startTime instanceof Date ? r.startTime.toISOString() : typeof r.startTime === "string" ? r.startTime : null;
    return {
      matchId: r.matchId ? String(r.matchId) : null,
      eventId: String(r.eventId),
      eventName: r.eventName ? String(r.eventName) : null,
      startTime: st,
      status,
      confidence: typeof r.confidence === "number" ? r.confidence : null,
    };
  });
  return { counts, events };
}

// ---------------------------------------------------------------- homepage list (Phase 3)

type BaselineRequest = { matchId: string; selections: Partial<Record<Side, string>> };

/**
 * Feed odds per side at the moment each prediction was logged (predictions.frozenAt),
 * from affiliate_odds_history: the latest unsuspended price change at or before
 * frozenAt. Empty when the history collection has nothing for these selections.
 */
async function loadBaselines(reqs: BaselineRequest[], affiliate: AffiliateId): Promise<Record<string, BaselineOdds>> {
  const d = await getDb();
  const preds = await d
    .collection("predictions")
    .find({ matchId: { $in: reqs.map((r) => r.matchId) } }, { projection: { _id: 0, matchId: 1, frozenAt: 1 } })
    .toArray();
  const frozenAt = new Map<string, number>();
  for (const p of preds) {
    const t = Date.parse(toIso(p.frozenAt as DateLike) ?? "");
    if (Number.isFinite(t)) frozenAt.set(String(p.matchId), t);
  }
  const wanted = reqs.filter((r) => frozenAt.has(r.matchId));
  if (wanted.length === 0) return {};
  const selIds = wanted.flatMap((r) => Object.values(r.selections).filter((v): v is string => !!v));
  const latest = new Date(Math.max(...wanted.map((r) => frozenAt.get(r.matchId)!)));
  const rows = await d
    .collection("affiliate_odds_history")
    .find(
      { affiliate: feedKey(affiliate), selectionId: { $in: selIds }, $or: [{ ts: { $lte: latest } }, { ts: { $lte: latest.toISOString() } }] },
      { projection: { _id: 0, selectionId: 1, odds: 1, suspended: 1, ts: 1 } },
    )
    .sort({ ts: -1 })
    .limit(20_000)
    .toArray();
  const bySel = new Map<string, { t: number; odds: number }[]>();
  for (const r of rows) {
    const t = Date.parse(toIso(r.ts as DateLike) ?? "");
    if (!Number.isFinite(t) || r.suspended || !(typeof r.odds === "number" && r.odds > 1)) continue;
    const id = String(r.selectionId);
    (bySel.get(id) ?? bySel.set(id, []).get(id)!).push({ t, odds: r.odds });
  }
  const out: Record<string, BaselineOdds> = {};
  for (const r of wanted) {
    const cut = frozenAt.get(r.matchId)!;
    const b: BaselineOdds = {};
    for (const side of ["home", "draw", "away"] as const) {
      const id = r.selections[side];
      const hit = id ? (bySel.get(id) ?? []).filter((x) => x.t <= cut).sort((a, z) => z.t - a.t)[0] : undefined;
      if (hit) b[side] = hit.odds;
    }
    if (b.home && b.draw && b.away) out[r.matchId] = b;
  }
  return out;
}

const cachedBaselines = unstable_cache(loadBaselines, ["affiliate-baselines-v1"], { revalidate: 300 });

/**
 * The homepage list with live affiliate prices applied (see lib/affiliateSignals).
 * Returns the input unchanged when the flag is off, nothing is linked, or on any
 * read error: the list must never break because of the feed.
 */
export async function withAffiliateOdds(signals: EvSignal[], opts: { affiliate?: AffiliateId; now?: number } = {}): Promise<EvSignal[]> {
  if (!affiliateLiveOddsEnabled() || signals.length === 0) return signals;
  const affiliate = opts.affiliate ?? DEFAULT_AFFILIATE;
  const prices = await getLiveMarkets(signals.map((s) => s.match_id), { affiliate, now: opts.now });
  if (Object.keys(prices).length === 0) return signals;
  let baselines: Record<string, BaselineOdds> = {};
  try {
    const reqs = Object.values(prices)
      .map((p) => ({ matchId: p.matchId, selections: { home: p.outcomes.home?.id, draw: p.outcomes.draw?.id, away: p.outcomes.away?.id } }))
      .sort((a, b) => (a.matchId < b.matchId ? -1 : 1));
    baselines = await cachedBaselines(reqs, affiliate);
  } catch (err) {
    console.error("affiliate baselines failed:", err); // the "Price moved" marker is optional
  }
  return applyFeedToSignals(signals, prices, { baselines });
}

// ---------------------------------------------------------------- match page (Phase 4)

/**
 * The prediction's goal rates, for EdgeIQ figures beside "More markets"
 * (lib/modelMarkets). Null when the flag is off, the field is missing or unreadable.
 */
export async function getPredictionLambdas(matchId: string): Promise<Lambdas | null> {
  if (!affiliateLiveOddsEnabled() || !matchId) return null;
  try {
    const d = await getDb();
    const p = await d.collection("predictions").findOne({ matchId }, { projection: { _id: 0, lambdas: 1 } });
    return parseLambdas(p?.lambdas);
  } catch (err) {
    console.error("affiliate getPredictionLambdas failed:", err);
    return null;
  }
}

/** Prices frozen at kick-off, from affiliate_kickoff_prices only. */
export async function getKickoffPrices(matchId: string, opts: { affiliate?: AffiliateId } = {}): Promise<FeedKickoffPrices | null> {
  if (!affiliateLiveOddsEnabled() || !matchId) return null;
  try {
    return await cachedKickoffPrices(matchId, opts.affiliate ?? DEFAULT_AFFILIATE);
  } catch (err) {
    console.error("affiliate getKickoffPrices failed:", err);
    return null;
  }
}
