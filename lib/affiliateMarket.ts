/**
 * Pure helpers for affiliate-feed data: normalisation, freshness, market
 * probability and value gap. No DB or server-only imports, so these are unit
 * tested directly and safe to use from client components.
 *
 * Rules (docs/affiliate-odds/affiliate-odds-brief.md section 3):
 *  - Market % comes from the bookmaker's own `probability`, never 1/odds.
 *  - A pre-match price older than 15 minutes is hidden (callers fall back to
 *    the existing odds source).
 *  - Suspended / null odds are "Suspended": no price, never 0, never a link.
 *  - Only affiliate_event_map rows with status auto|manual link events to matches.
 */
import {
  MARKET_TYPE,
  type AffiliateId,
  type DateLike,
  type FeedKickoffPrices,
  type FeedMarket,
  type FeedMatchPrices,
  type FeedSelection,
  type RawEventMap,
  type RawKickoffPrices,
  type RawMarket,
  type RawSelection,
  type Side,
} from "./affiliateTypes";

/** Pre-match prices older than this are hidden. */
export const FRESH_MS = 15 * 60 * 1000;

/** Map rows the site may use; review / nomatch rows are ignored. */
export const USABLE_MAP_STATUSES = ["auto", "manual"] as const;

const AFFILIATES: readonly AffiliateId[] = ["virginbet", "livescorebet"];

export function toAffiliateId(v: unknown): AffiliateId | null {
  return typeof v === "string" && (AFFILIATES as readonly string[]).includes(v) ? (v as AffiliateId) : null;
}

/**
 * The value affiliate-feed writes in each document's `affiliate` field, per site
 * affiliate id. The site's own id (URLs, /go routes, env vars) stays "livescorebet";
 * only the database reads use the feed's key.
 */
export const FEED_AFFILIATE_KEY: Record<AffiliateId, string> = { virginbet: "virginbet", livescorebet: "lsbet_uk" };

export function feedKey(affiliate: AffiliateId): string {
  return FEED_AFFILIATE_KEY[affiliate];
}

/** A document's `affiliate` value (feed key or site id) -> site affiliate id. */
export function fromFeedAffiliate(v: unknown): AffiliateId | null {
  const site = (Object.keys(FEED_AFFILIATE_KEY) as AffiliateId[]).find((a) => FEED_AFFILIATE_KEY[a] === v);
  return site ?? toAffiliateId(v);
}

/** BSON Date or ISO-ish string -> ISO string (UTC, ms precision); null if unparseable. */
export function toIso(d: DateLike | null | undefined): string | null {
  if (d == null) return null;
  const t = d instanceof Date ? d.getTime() : Date.parse(d);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

export function isUsableMapping(row: Pick<RawEventMap, "status" | "matchId" | "eventId"> | null | undefined): boolean {
  return !!row && !!row.matchId && !!row.eventId && (USABLE_MAP_STATUSES as readonly string[]).includes(row.status);
}

/** HOME / TIE / AWAY (result-style markets) -> home / draw / away. */
export function outcomeSide(outcomeType: string | null | undefined): Side | null {
  switch (outcomeType) {
    case "HOME": return "home";
    case "TIE": return "draw";
    case "AWAY": return "away";
    default: return null;
  }
}

const finiteOrNull = (n: unknown): number | null => (typeof n === "number" && Number.isFinite(n) ? n : null);

/**
 * A selection is suspended when it says so, when its market is suspended, or
 * when it has no usable price. A suspended selection never carries odds.
 */
export function normaliseSelection(raw: RawSelection, marketSuspended = false): FeedSelection {
  const odds = finiteOrNull(raw.odds);
  const suspended = !!raw.suspended || marketSuspended || odds == null || odds <= 1;
  const p = finiteOrNull(raw.probability);
  return {
    id: String(raw.id),
    name: String(raw.name ?? ""),
    odds: suspended ? null : odds,
    probability: p != null && p >= 0 && p <= 1 ? p : null,
    suspended,
    outcomeType: raw.outcomeType ?? null,
    side: outcomeSide(raw.outcomeType),
    hcp: finiteOrNull(raw.hcp),
  };
}

export function normaliseMarket(
  raw: Omit<RawMarket, "updatedAt"> & { updatedAt?: DateLike },
  fallbackUpdatedAt: string | null = null,
): FeedMarket | null {
  const affiliate = fromFeedAffiliate(raw.affiliate);
  const updatedAt = toIso(raw.updatedAt) ?? fallbackUpdatedAt;
  if (!affiliate || !updatedAt || !Array.isArray(raw.selections)) return null;
  const suspended = !!raw.suspended;
  return {
    affiliate,
    eventId: String(raw.eventId),
    marketId: String(raw.marketId),
    marketType: String(raw.marketType),
    name: String(raw.name ?? ""),
    suspended,
    updatedAt,
    selections: raw.selections.map((s) => normaliseSelection(s, suspended)),
  };
}

export function normaliseKickoffPrices(raw: RawKickoffPrices): FeedKickoffPrices | null {
  const affiliate = fromFeedAffiliate(raw.affiliate);
  const takenAt = toIso(raw.takenAt);
  if (!affiliate || !takenAt || !Array.isArray(raw.markets)) return null;
  return {
    affiliate,
    eventId: String(raw.eventId),
    takenAt,
    // Frozen copies are stamped with takenAt: that is when these prices applied. The
    // feed writes `affiliate` on the parent document only, so markets inherit it.
    markets: raw.markets
      .map((m) => normaliseMarket({ ...m, affiliate: m.affiliate ?? raw.affiliate, brand: m.brand ?? raw.brand }, takenAt))
      .filter((m): m is FeedMarket => m !== null),
  };
}

/** Full Time (1X2) market -> per-side prices for one match. Null if it isn't a usable 1X2 market. */
export function toMatchPrices(matchId: string, market: FeedMarket): FeedMatchPrices | null {
  if (market.marketType !== MARKET_TYPE.FULL_TIME) return null;
  const outcomes: FeedMatchPrices["outcomes"] = {};
  for (const s of market.selections) if (s.side) outcomes[s.side] = s;
  if (!outcomes.home || !outcomes.draw || !outcomes.away) return null;
  return {
    matchId,
    affiliate: market.affiliate,
    eventId: market.eventId,
    marketType: market.marketType,
    updatedAt: market.updatedAt,
    suspended: market.suspended,
    outcomes,
  };
}

/** True when `updatedAt` is no older than `maxAgeMs` at `nowMs`. Future stamps (clock skew) count as fresh. */
export function isFresh(updatedAt: string | null | undefined, nowMs: number, maxAgeMs = FRESH_MS): boolean {
  if (!updatedAt) return false;
  const t = Date.parse(updatedAt);
  return Number.isFinite(t) && nowMs - t <= maxAgeMs;
}

/**
 * Feed-alive rule. affiliate-feed only rewrites a market when one of its prices
 * changes, so `updatedAt` is "last price change", not "last confirmed". While
 * the feed as a whole has written something within FEED_ALIVE_MS, every
 * pre-match price it holds is current; if the feed goes quiet, none is.
 */
export const FEED_ALIVE_MS = 5 * 60 * 1000;

export function isFeedAlive(asOf: string | null | undefined, nowMs: number): boolean {
  return isFresh(asOf, nowMs, FEED_ALIVE_MS);
}

/**
 * Re-stamps a market (or Full Time prices) as confirmed at `asOf`, the feed's
 * latest write, when the feed is alive; the original time is kept as
 * `priceChangedAt`. Otherwise returned unchanged, so the 15-minute freshness
 * check hides it once its own price is older than that.
 */
export function confirmedAsOf<T extends { updatedAt: string; priceChangedAt?: string }>(m: T, asOf: string | null | undefined, nowMs: number): T {
  if (!asOf || !isFeedAlive(asOf, nowMs) || Date.parse(asOf) <= Date.parse(m.updatedAt)) return m;
  return { ...m, updatedAt: asOf, priceChangedAt: m.priceChangedAt ?? m.updatedAt };
}

/** The prices if still fresh, else null so the caller falls back to the existing odds source. */
export function freshOrNull<T extends { updatedAt: string }>(prices: T | null | undefined, nowMs: number, maxAgeMs = FRESH_MS): T | null {
  return prices && isFresh(prices.updatedAt, nowMs, maxAgeMs) ? prices : null;
}

/** Market probability for display: the feed's margin-free `probability`, never 1/odds. */
export function marketProbability(sel: FeedSelection | null | undefined): number | null {
  return sel?.probability ?? null;
}

/** Value signal in percentage points: EdgeIQ% − market probability × 100. Null when either is missing. */
export function valueGapPp(modelProb: number | null | undefined, sel: FeedSelection | null | undefined): number | null {
  const p = marketProbability(sel);
  return modelProb == null || !Number.isFinite(modelProb) || p == null ? null : (modelProb - p) * 100;
}

/** A selection can be shown as a bettable price (and linked) only when not suspended and priced. */
export function isBettable(sel: FeedSelection | null | undefined): sel is FeedSelection & { odds: number } {
  return !!sel && !sel.suspended && sel.odds != null;
}
