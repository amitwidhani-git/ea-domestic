"use client";
/**
 * Small shared pieces for affiliate-feed prices (FEATURE_AFFILIATE_LIVE_ODDS):
 * the price link, the "Suspended" state, the price-time label and the Ad·18+
 * marker. Used by the homepage card and the match page. Rendered only when the
 * server attached feed data, so with the flag off none of this appears.
 */
import { useEffect, useState } from "react";
import BookmakerLogo from "@/components/BookmakerLogo";
import { trackAffiliateClick } from "@/lib/gtag";
import type { CtaAffiliate } from "@/lib/affiliates";

export type FeedAffiliate = "virginbet" | "livescorebet";

export const FEED_BOOK_NAME: Record<FeedAffiliate, string> = { virginbet: "Virgin Bet", livescorebet: "LiveScore Bet" };

/** Logo badge input for a feed affiliate (a direct partner, never a stand-in). */
export function feedCta(affiliate: FeedAffiliate): CtaAffiliate {
  return { affiliateId: affiliate, name: FEED_BOOK_NAME[affiliate], logoInitials: affiliate === "virginbet" ? "VB" : "LS", isFallback: false };
}

/** Same link attributes everywhere a feed price links out (brief rule 6). */
export const AFFILIATE_REL = "sponsored nofollow noopener";
export const FOCUS_RING = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const ukClock = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

/** "live · 12s ago" / "live · 4m ago" within 15 minutes, else "at 17:41". */
export function priceTimeLabel(updatedAt: string, nowMs: number): string {
  const age = Math.max(0, Math.round((nowMs - Date.parse(updatedAt)) / 1000));
  if (age < 60) return `live · ${age}s ago`;
  if (age < 15 * 60) return `live · ${Math.floor(age / 60)}m ago`;
  return `at ${ukClock(updatedAt)}`;
}

/**
 * The price time. Server render and first client render both show the clock
 * time ("at 17:41"), so hydration matches; the relative label takes over after
 * mount and ticks every 15 seconds.
 */
export function PriceTime({ updatedAt, className = "" }: { updatedAt: string; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);
  return (
    <time dateTime={updatedAt} className={className}>
      {now == null ? `at ${ukClock(updatedAt)}` : priceTimeLabel(updatedAt, now)}
    </time>
  );
}

export function AdMark() {
  return <span className="font-data text-[9px] uppercase tracking-widest text-muted" aria-label="Advertisement, 18 plus">Ad·18+</span>;
}

/** Disabled "Suspended" state: never a price, never a link. */
export function SuspendedPrice({ className = "" }: { className?: string }) {
  return (
    <span aria-disabled="true" className={`inline-flex cursor-not-allowed items-center justify-end rounded-[8px] px-2 py-1 font-data text-[11px] text-muted ${className}`}>
      Suspended
    </span>
  );
}

/** A feed price linking through /go/<affiliate>?sel=… (built on the server or by goHref). */
export function FeedPriceLink({ href, affiliate, odds, outcomeLabel, updatedAt, matchId, league, className, children, position }: {
  href: string;
  affiliate: FeedAffiliate;
  odds: number;
  /** e.g. "Crystal Palace", "the draw", "Over 2.5". */
  outcomeLabel: string;
  updatedAt: string;
  matchId: string;
  league?: string | null;
  className: string;
  children: React.ReactNode;
  position?: number;
}) {
  const book = FEED_BOOK_NAME[affiliate];
  return (
    <a
      href={href} rel={AFFILIATE_REL} target="_blank"
      onClick={() => trackAffiliateClick({ bookmaker: affiliate, matchId, league: league ?? null, odds, position: position ?? null })}
      aria-label={`${book} ${odds.toFixed(2)} on ${outcomeLabel}, price at ${ukClock(updatedAt)} (opens in a new tab)`}
      title={`${book} ${odds.toFixed(2)}`}
      className={`${className} ${FOCUS_RING}`}
    >
      {children}
    </a>
  );
}

export function FeedLogo({ affiliate }: { affiliate: FeedAffiliate }) {
  return <BookmakerLogo cta={feedCta(affiliate)} name={FEED_BOOK_NAME[affiliate]} />;
}
