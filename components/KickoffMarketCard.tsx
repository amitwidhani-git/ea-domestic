"use client";
/**
 * Market at kick-off (docs/affiliate-odds/PLAN.md, Phase 4): the bookmaker's Full
 * Time odds and probabilities frozen when the match went in play, from
 * affiliate_kickoff_prices only (never rebuilt from live data). After full time a
 * result marker shows, from the match result, not the feed. Archive: no links.
 */
import { fullTimeMarket, sidesOf } from "@/lib/affiliateMatch";
import { pct } from "@/lib/marketDisplay";
import type { FeedKickoffPrices, Side } from "@/lib/affiliateTypes";
import { FEED_BOOK_NAME } from "@/components/AffiliatePrice";

const SIDES: Side[] = ["home", "draw", "away"];

const ukClock = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

export default function KickoffMarketCard({ kickoff, names, result, edgeiq }: {
  kickoff: FeedKickoffPrices;
  names: Record<Side, string>;
  /** Full-time result from the match itself; null until it is settled. */
  result: Side | null;
  edgeiq: Record<Side, number> | null;
}) {
  const sides = sidesOf(fullTimeMarket(kickoff.markets));
  if (!sides.home || !sides.draw || !sides.away) return null;
  const th = "pb-2 text-right font-body text-[11px] font-medium text-[var(--ea-muted)]";
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h2 className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">Market at kick-off</h2>
        <span className="font-data text-[10.5px] text-[var(--ea-muted)]">
          {FEED_BOOK_NAME[kickoff.affiliate]} at <time dateTime={kickoff.takenAt}>{ukClock(kickoff.takenAt)}</time>
        </span>
      </div>
      <table className="w-full max-w-xl table-fixed border-collapse font-data text-[14px]">
        <thead>
          <tr>
            <th className="w-[36%] pb-2 text-left"><span className="sr-only">Outcome</span></th>
            {edgeiq && <th className={th}>EdgeIQ</th>}
            <th className={th}>Odds</th>
            <th className={th} title="The bookmaker's own probability with its margin removed">Market</th>
            {result && <th className={th}>Result</th>}
          </tr>
        </thead>
        <tbody>
          {SIDES.map((side) => {
            const s = sides[side]!;
            return (
              <tr key={side} className="border-t border-line/60">
                <td className="py-2 pr-2 font-body text-[14px] font-semibold">{side === "draw" ? "Draw" : names[side]}</td>
                {edgeiq && <td className="py-2 text-right text-[var(--ea-model)]">{pct(edgeiq[side])}</td>}
                <td className="py-2 text-right">{s.odds != null ? s.odds.toFixed(2) : "–"}</td>
                <td className="py-2 text-right text-[var(--ea-market)]">{s.probability != null ? pct(s.probability) : "–"}</td>
                {result && <td className="py-2 text-right">{result === side ? <span aria-label="Result">✓</span> : null}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 font-data text-[10px] text-[var(--ea-muted)]">Frozen when the match went in play. Archived, not available to bet.</p>
    </div>
  );
}
