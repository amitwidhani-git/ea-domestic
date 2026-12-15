/**
 * Homepage list overlay (docs/affiliate-odds/PLAN.md, Phase 3). Pure: no DB or
 * Next.js imports, so it is unit tested directly.
 *
 * Given the cached EvSignal rows and the fresh affiliate-feed Full Time prices:
 *  - "Market now" becomes the feed's margin-free `probability` (never 1/odds)
 *    while the price is fresh and not suspended; otherwise today's figure stays.
 *  - Each outcome carries its feed price and /go deep link, flagged `isBest`
 *    when it is the best or only live price, so the Best odds cell links to it.
 *  - The Value Signal gap follows automatically (the card shows model − market).
 *  - Qualification is unchanged: hasValue still comes from ev_signals (open
 *    question 3, option a).
 * A match with no feed price is returned as the same object, so flag off (no
 * prices) leaves the list exactly as it was.
 */
import { goHref } from "./affiliateDeepLink";
import { deVig } from "./marketDisplay";
import { isBettable } from "./affiliateMarket";
import type { FeedMatchPrices, FeedSelection, Side } from "./affiliateTypes";
import type { EvOutcome, EvOutcomeFeed, EvSignal } from "./types";

const SIDES: Side[] = ["home", "draw", "away"];

/** "Price moved" threshold in percentage points (brief, Phase 3). */
export const PRICE_MOVED_PP = 3;

/** Decimal odds per side at the time the prediction was logged. */
export type BaselineOdds = Partial<Record<Side, number>>;

export function feedForOutcome(
  o: EvOutcome,
  sel: FeedSelection,
  prices: FeedMatchPrices,
  src: string,
): EvOutcomeFeed {
  const bettable = isBettable(sel);
  return {
    affiliate: prices.affiliate,
    odds: sel.odds,
    probability: sel.probability,
    suspended: sel.suspended,
    selectionId: sel.id,
    eventId: prices.eventId,
    marketType: prices.marketType,
    updatedAt: prices.updatedAt,
    href: bettable
      ? goHref(prices.affiliate, { sel: sel.id, event: prices.eventId, match: prices.matchId, mt: prices.marketType, odds: sel.odds, src })
      : null,
    isBest: bettable && (!(o.best_price > 0) || (sel.odds as number) >= o.best_price),
  };
}

function withFeed(o: EvOutcome, prices: FeedMatchPrices, src: string): EvOutcome {
  const sel = prices.outcomes[o.selection];
  if (!sel) return o;
  const usable = !sel.suspended && sel.probability != null;
  return { ...o, market_prob: usable ? (sel.probability as number) : o.market_prob, feed: feedForOutcome(o, sel, prices, src) };
}

/**
 * Largest move since the prediction was logged, when it is at least 3pp:
 * baseline = margin-free probabilities from the logged odds; now = the feed's
 * `probability`. Shown as "<team> 1.64 → 1.77". Null without a full baseline.
 */
export function priceMove(baseline: BaselineOdds | null | undefined, prices: FeedMatchPrices): EvSignal["priceMoved"] {
  if (!baseline || baseline.home == null || baseline.draw == null || baseline.away == null) return null;
  const base = deVig({ home: baseline.home, draw: baseline.draw, away: baseline.away });
  if (!base) return null;
  let best: NonNullable<EvSignal["priceMoved"]> | null = null;
  for (const side of SIDES) {
    const sel = prices.outcomes[side];
    if (!isBettable(sel) || sel.probability == null) continue;
    const pp = (sel.probability - base[side]) * 100;
    if (Math.abs(pp) >= PRICE_MOVED_PP && (!best || Math.abs(pp) > Math.abs(best.pp))) {
      best = { selection: side, from: baseline[side] as number, to: sel.odds, pp };
    }
  }
  return best;
}

export function applyFeedToSignals(
  signals: EvSignal[],
  prices: Record<string, FeedMatchPrices>,
  opts: { baselines?: Record<string, BaselineOdds>; src?: string } = {},
): EvSignal[] {
  const src = opts.src ?? "home-card";
  return signals.map((s) => {
    const p = prices[s.match_id];
    if (!p) return s;
    const outcomes = Object.fromEntries(SIDES.map((side) => [side, withFeed(s.outcomes[side], p, src)])) as EvSignal["outcomes"];
    return {
      ...s,
      outcomes,
      model: withFeed(s.model, p, src),
      bestValue: withFeed(s.bestValue, p, src),
      priceMoved: priceMove(opts.baselines?.[s.match_id], p),
    };
  });
}
