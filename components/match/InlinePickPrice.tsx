"use client";
import BookmakerLogo from "@/components/BookmakerLogo";
import { splitBestPrice, type Outcome, type PriceRow } from "@/lib/bestPrice";
import { trackAffiliateClick } from "@/lib/gtag";

/** A line straight after the text that argues for EdgeIQ's pick, set like the paragraph: the bet on
 *  the left, the best partner price as the site's price button on the right. Shown only when a partner bookmaker prices
 *  it, so it is always a real, tracked link. */
export default function InlinePickPrice({ rows, pick, label, matchId, league, placement = "preview_inline_result" }: {
  rows: PriceRow[] | null;
  pick: Outcome;
  /** e.g. "Hull City to win" or "The draw". */
  label: string;
  matchId: string;
  league: string;
  /** Reported with the click, so placements can be compared in Analytics. */
  placement?: string;
}) {
  // Best bookmaker price (exchanges have their own column elsewhere, see lib/bookmakers).
  const b = splitBestPrice(rows ?? [], pick).bookmaker.best;
  if (!b || !b.partner || !b.cta) return null;
  return (
    <a
      href={`/go/${b.cta.affiliateId}`} rel="sponsored nofollow" target="_blank"
      onClick={() => trackAffiliateClick({ bookmaker: b.cta!.affiliateId, matchId, league, odds: b.price, placement })}
      className="group flex items-center justify-between gap-3 rounded-[8px] bg-chip py-2 pl-3 pr-2 transition-colors hover:bg-chip/70"
      aria-label={`${label}, best price ${b.price.toFixed(2)} at ${b.name}`}
    >
      <span className="min-w-0 truncate font-body text-sm text-ink/90">
        <b className="font-semibold text-ink group-hover:text-accent">{label}</b>
        <span className="hidden text-muted sm:inline"> · best price with {b.name}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] bg-[var(--ea-signal)] px-2.5 py-1.5 font-data text-[13px] font-semibold text-accent-fg transition-[filter] group-hover:brightness-105 group-active:brightness-95">
        <BookmakerLogo cta={b.cta} name={b.name} />
        {b.price.toFixed(2)}
        <span aria-hidden="true">›</span>
      </span>
    </a>
  );
}
