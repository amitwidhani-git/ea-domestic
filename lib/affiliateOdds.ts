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
import { freshOrNull, USABLE_MAP_STATUSES } from "./affiliateMarket";
import {
  loadKickoffPrices,
  loadLiveMarkets,
  loadMatchMarkets,
  type AffiliateStore,
  type MatchMarkets,
} from "./affiliateOddsCore";
import type { AffiliateId, FeedKickoffPrices, FeedMatchPrices, RawEventMap, RawKickoffPrices, RawMarket } from "./affiliateTypes";

export type { MatchMarkets } from "./affiliateOddsCore";

const DEFAULT_AFFILIATE: AffiliateId = "virginbet";

/** MongoDB implementation of the store: filtered, projected reads only. */
export function mongoAffiliateStore(d: Db): AffiliateStore {
  return {
    findMappings: (matchIds, affiliate) =>
      d.collection<RawEventMap>("affiliate_event_map")
        .find(
          { affiliate, matchId: { $in: matchIds }, status: { $in: [...USABLE_MAP_STATUSES] } },
          { projection: { _id: 0, affiliate: 1, brand: 1, eventId: 1, matchId: 1, status: 1, confidence: 1 } },
        )
        .toArray(),
    findMarkets: (eventIds, affiliate, marketTypes) =>
      d.collection<RawMarket>("affiliate_markets")
        .find(
          { affiliate, eventId: { $in: eventIds }, marketType: { $in: marketTypes } },
          { projection: { _id: 0, affiliate: 1, brand: 1, marketId: 1, eventId: 1, marketType: 1, name: 1, suspended: 1, updatedAt: 1, selections: 1 } },
        )
        .toArray(),
    findKickoffPrices: (eventIds, affiliate) =>
      d.collection<RawKickoffPrices>("affiliate_kickoff_prices")
        .find({ affiliate, eventId: { $in: eventIds } }, { projection: { _id: 0 } })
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
    const rows = await cachedLiveMarkets(sortedIds, opts.affiliate ?? DEFAULT_AFFILIATE);
    const out: Record<string, FeedMatchPrices> = {};
    for (const r of rows) {
      const fresh = freshOrNull(r, now);
      if (fresh) out[r.matchId] = fresh;
    }
    return out;
  } catch (err) {
    console.error("affiliate getLiveMarkets failed:", err);
    return {};
  }
}

/**
 * Every kept market for one match. Freshness is left to the caller: the match
 * page shows a time on every price and decides per phase what to hide.
 */
export async function getMatchMarkets(matchId: string, opts: { affiliate?: AffiliateId } = {}): Promise<MatchMarkets | null> {
  if (!affiliateLiveOddsEnabled() || !matchId) return null;
  try {
    return await cachedMatchMarkets(matchId, opts.affiliate ?? DEFAULT_AFFILIATE);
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
    affiliate: opts.affiliate ?? DEFAULT_AFFILIATE,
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
