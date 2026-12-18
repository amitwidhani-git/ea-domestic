/**
 * Match page helpers for affiliate-feed prices (docs/affiliate-odds/PLAN.md,
 * Phase 4). Pure and client-safe: the server loads the data, these decide what
 * the page shows.
 */
import { isFresh } from "./affiliateMarket";
import { MARKET_TYPE, type AffiliateId, type FeedKickoffPrices, type FeedMarket, type FeedSelection, type Side } from "./affiliateTypes";
import type { Lambdas, Probs } from "./modelMarkets";

/** Everything the match page gets from the feed; absent when the flag is off or the match isn't linked. */
export interface MatchAffiliateData {
  affiliate: AffiliateId;
  markets: FeedMarket[];
  kickoff: FeedKickoffPrices | null;
  lambdas: Lambdas | null;
}

/** Match page poll interval while the match has not started (brief: 15-30 s). */
export const FEED_POLL_MS = 20_000;

export function fullTimeMarket(markets: FeedMarket[] | null | undefined): FeedMarket | null {
  return markets?.find((m) => m.marketType === MARKET_TYPE.FULL_TIME) ?? null;
}

/** home / draw / away selections of a Full Time market. */
export function sidesOf(market: FeedMarket | null | undefined): Partial<Record<Side, FeedSelection>> {
  const out: Partial<Record<Side, FeedSelection>> = {};
  for (const s of market?.selections ?? []) if (s.side) out[s.side] = s;
  return out;
}

/**
 * Live Full Time market for the pre-match odds modules: only while fresh
 * (15 minutes), so a stale price is never shown and the page falls back to
 * today's odds source.
 */
export function freshFullTime(markets: FeedMarket[] | null | undefined, nowMs: number): FeedMarket | null {
  const ft = fullTimeMarket(markets);
  return ft && isFresh(ft.updatedAt, nowMs) ? ft : null;
}

/** Market now from the feed: the three margin-free probabilities, or null if any side is suspended or missing. */
export function feedProbs(market: FeedMarket | null | undefined): Probs | null {
  const s = sidesOf(market);
  const p = (x?: FeedSelection) => (x && !x.suspended && x.probability != null ? x.probability : null);
  const h = p(s.home), d = p(s.draw), a = p(s.away);
  return h != null && d != null && a != null ? { home: h, draw: d, away: a } : null;
}

/** Poll only before kick-off. */
export function shouldPollFeed(phase: string, kickoffUtc: string | null | undefined, nowMs: number): boolean {
  if (phase !== "PRE" || !kickoffUtc) return false;
  const ko = Date.parse(kickoffUtc);
  return Number.isFinite(ko) && nowMs < ko;
}

/** Other markets, fresh only, in the feed's kept order. Full Time is shown in the main odds table. */
export function moreMarkets(markets: FeedMarket[] | null | undefined, nowMs: number): FeedMarket[] {
  return (markets ?? []).filter((m) => m.marketType !== MARKET_TYPE.FULL_TIME && isFresh(m.updatedAt, nowMs));
}

/**
 * Selections in reading order: lines low to high with Over before Under;
 * correct scores and other long lists by the bookmaker's probability.
 */
export function orderSelections(market: FeedMarket): FeedSelection[] {
  const sel = [...market.selections];
  if (market.marketType === MARKET_TYPE.CORRECT_SCORE) {
    return sel.sort((a, b) => (b.probability ?? -1) - (a.probability ?? -1));
  }
  if (sel.some((s) => s.hcp != null)) {
    const rank = (t: string | null) => (t === "OVER" ? 0 : t === "UNDER" ? 1 : 2);
    return sel.sort((a, b) => (a.hcp ?? 0) - (b.hcp ?? 0) || rank(a.outcomeType) - rank(b.outcomeType));
  }
  return sel;
}
