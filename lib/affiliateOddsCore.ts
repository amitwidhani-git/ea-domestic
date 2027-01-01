/**
 * Affiliate-feed lookup logic, independent of MongoDB and Next.js so it can be
 * unit tested against in-memory data (see tests/). lib/affiliateOdds.ts wires
 * it to MongoDB, caching and the feature flag.
 *
 * Linkage is always matchId -> affiliate_event_map (status auto|manual) ->
 * eventId -> markets. No name matching.
 */
import {
  fromFeedAffiliate,
  isUsableMapping,
  normaliseKickoffPrices,
  normaliseMarket,
  toMatchPrices,
} from "./affiliateMarket";
import {
  KEPT_MARKET_TYPES,
  MARKET_TYPE,
  type AffiliateId,
  type FeedKickoffPrices,
  type FeedMarket,
  type FeedMatchPrices,
  type RawEventMap,
  type RawKickoffPrices,
  type RawMarket,
} from "./affiliateTypes";

/** The three reads the site needs. Implementations should already filter by their arguments. */
export interface AffiliateStore {
  findMappings(matchIds: string[], affiliate: AffiliateId): Promise<RawEventMap[]>;
  findMarkets(eventIds: string[], affiliate: AffiliateId, marketTypes: string[]): Promise<RawMarket[]>;
  findKickoffPrices(eventIds: string[], affiliate: AffiliateId): Promise<RawKickoffPrices[]>;
}

/**
 * matchId -> eventId for usable rows only. If a match somehow has more than
 * one usable row, a manual link beats an auto one, then higher confidence wins.
 */
export function resolveEventIds(rows: RawEventMap[], matchIds: string[]): Map<string, string> {
  const wanted = new Set(matchIds);
  const best = new Map<string, RawEventMap>();
  for (const r of rows) {
    if (!isUsableMapping(r) || !wanted.has(r.matchId)) continue;
    const cur = best.get(r.matchId);
    const rank = (x: RawEventMap) => (x.status === "manual" ? 1_000 : 0) + (x.confidence ?? 0);
    if (!cur || rank(r) > rank(cur)) best.set(r.matchId, r);
  }
  return new Map([...best].map(([matchId, r]) => [matchId, r.eventId]));
}

/** Full Time prices per match (one round trip per collection, batched for lists). No freshness filter. */
export async function loadLiveMarkets(store: AffiliateStore, matchIds: string[], affiliate: AffiliateId): Promise<Map<string, FeedMatchPrices>> {
  const ids = [...new Set(matchIds.filter(Boolean))];
  if (ids.length === 0) return new Map();

  const eventByMatch = resolveEventIds(await store.findMappings(ids, affiliate), ids);
  if (eventByMatch.size === 0) return new Map();

  const markets = await store.findMarkets([...new Set(eventByMatch.values())], affiliate, [MARKET_TYPE.FULL_TIME]);
  const marketByEvent = new Map<string, FeedMarket>();
  for (const raw of markets) {
    const m = normaliseMarket(raw);
    if (!m || m.affiliate !== affiliate || m.marketType !== MARKET_TYPE.FULL_TIME) continue;
    const cur = marketByEvent.get(m.eventId);
    if (!cur || m.updatedAt > cur.updatedAt) marketByEvent.set(m.eventId, m); // latest wins if duplicated
  }

  const out = new Map<string, FeedMatchPrices>();
  for (const [matchId, eventId] of eventByMatch) {
    const market = marketByEvent.get(eventId);
    const prices = market ? toMatchPrices(matchId, market) : null;
    if (prices) out.set(matchId, prices);
  }
  return out;
}

export interface MatchMarkets {
  matchId: string;
  affiliate: AffiliateId;
  eventId: string;
  markets: FeedMarket[];
}

/** Every kept market type for one match, ordered as KEPT_MARKET_TYPES. No freshness filter. */
export async function loadMatchMarkets(store: AffiliateStore, matchId: string, affiliate: AffiliateId): Promise<MatchMarkets | null> {
  const eventId = resolveEventIds(await store.findMappings([matchId], affiliate), [matchId]).get(matchId);
  if (!eventId) return null;
  const order = new Map(KEPT_MARKET_TYPES.map((t, i) => [t, i]));
  const markets = (await store.findMarkets([eventId], affiliate, KEPT_MARKET_TYPES))
    .map((raw) => normaliseMarket(raw))
    .filter((m): m is FeedMarket => m !== null && m.eventId === eventId && m.affiliate === affiliate && order.has(m.marketType))
    .sort((a, b) => order.get(a.marketType)! - order.get(b.marketType)! || a.name.localeCompare(b.name));
  return { matchId, affiliate, eventId, markets };
}

/** Prices frozen at kick-off. Never rebuilt from live data. */
export async function loadKickoffPrices(store: AffiliateStore, matchId: string, affiliate: AffiliateId): Promise<FeedKickoffPrices | null> {
  const eventId = resolveEventIds(await store.findMappings([matchId], affiliate), [matchId]).get(matchId);
  if (!eventId) return null;
  const docs = await store.findKickoffPrices([eventId], affiliate);
  const doc = docs.find((d) => d.eventId === eventId && fromFeedAffiliate(d.affiliate) === affiliate);
  return doc ? normaliseKickoffPrices(doc) : null;
}
