"use client";
/**
 * More markets (docs/affiliate-odds/PLAN.md, Phase 4): the bookmaker's other kept
 * markets for this match, each selection a deep link through /go/<affiliate>?sel=…,
 * suspended selections disabled, with EdgeIQ figures where the prediction has
 * them (lib/modelMarkets). Pre-match only; stale markets are left out by the caller.
 */
import { goHref } from "@/lib/affiliateDeepLink";
import { isBettable } from "@/lib/affiliateMarket";
import { orderSelections } from "@/lib/affiliateMatch";
import { modelProbability, type ModelInputs } from "@/lib/modelMarkets";
import { pct } from "@/lib/marketDisplay";
import type { FeedMarket } from "@/lib/affiliateTypes";
import { AdMark, FEED_BOOK_NAME, FeedPriceLink, PriceTime, SuspendedPrice, type FeedAffiliate } from "@/components/AffiliatePrice";

/** Markets open on first view; the rest start collapsed. */
const OPEN_BY_DEFAULT = 2;

const MODEL_TIP = "EdgeIQ's pre-match figure. Goal markets are derived from the model's expected goals";
const MARKET_TIP = "The bookmaker's own probability with its margin removed";

export default function MoreMarkets({ markets, affiliate, matchId, league, model }: {
  markets: FeedMarket[];
  affiliate: FeedAffiliate;
  matchId: string;
  league: string;
  model: ModelInputs;
}) {
  if (markets.length === 0) return null;
  const book = FEED_BOOK_NAME[affiliate];
  const latest = markets.reduce((a, m) => (m.updatedAt > a ? m.updatedAt : a), markets[0].updatedAt);
  const th = "pb-1.5 text-right font-body text-[11px] font-medium text-[var(--ea-muted)]";

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">More markets</h2>
        <span className="font-data text-[10.5px] text-[var(--ea-muted)]">{book} <PriceTime updatedAt={latest} /></span>
        <AdMark />
      </div>
      <div className="grid gap-x-8 gap-y-2 md:grid-cols-2">
        {markets.map((m, i) => {
          const rows = orderSelections(m).map((s) => ({ s, model: modelProbability(m.marketType, s, model) }));
          const hasModel = rows.some((r) => r.model != null);
          return (
            <details key={m.marketId} open={i < OPEN_BY_DEFAULT} className="group min-w-0 border-t border-line/60 py-2">
              <summary className={`flex cursor-pointer list-none items-center justify-between gap-2 rounded-sm font-body text-[14px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden`}>
                <span className="truncate">{m.name}</span>
                <span className="text-muted transition-transform group-open:rotate-180" aria-hidden="true">▾</span>
              </summary>
              <table className="mt-2 w-full table-fixed border-collapse font-data text-[13px]">
                <thead>
                  <tr>
                    <th className={`${th} w-[42%] text-left`}><span className="sr-only">Selection</span></th>
                    {hasModel && <th className={th} title={MODEL_TIP}>EdgeIQ</th>}
                    <th className={th} title={MARKET_TIP}>Market</th>
                    <th className={`${th} w-[30%]`}>Odds</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ s, model: mp }) => (
                    <tr key={s.id} className="border-t border-line/40">
                      <td className="truncate py-1.5 pr-2 font-body text-[13px]" title={s.name}>{s.name}</td>
                      {hasModel && <td className="py-1.5 text-right text-[var(--ea-model)]">{mp != null ? pct(mp) : "–"}</td>}
                      <td className="py-1.5 text-right text-[var(--ea-market)]">{!s.suspended && s.probability != null ? pct(s.probability) : "–"}</td>
                      <td className="py-1 pl-2 text-right">
                        {isBettable(s) ? (
                          <FeedPriceLink
                            href={goHref(affiliate, { sel: s.id, event: m.eventId, match: matchId, mt: m.marketType, odds: s.odds, src: "match-more-markets" })}
                            affiliate={affiliate} odds={s.odds} outcomeLabel={`${s.name} (${m.name})`} updatedAt={m.updatedAt} matchId={matchId} league={league}
                            className="inline-flex min-w-[56px] items-center justify-center rounded-[8px] border border-line px-2 py-1 font-semibold text-ink transition-colors hover:border-muted"
                          >
                            {s.odds.toFixed(2)}
                          </FeedPriceLink>
                        ) : (
                          <SuspendedPrice />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          );
        })}
      </div>
      <p className="mt-2 font-data text-[10px] text-[var(--ea-muted)]">
        Prices from {book}; market % is the bookmaker&apos;s own probability with its margin removed. EdgeIQ figures are pre-match, where the model covers the market.
      </p>
    </div>
  );
}
