"use client";
import { useEffect, useState } from "react";
import { FEED_POLL_MS } from "@/lib/affiliateMatch";
import type { AffiliateId, FeedMarket } from "@/lib/affiliateTypes";

/**
 * Affiliate-feed markets for one match: the server-rendered copy, refreshed from
 * /api/affiliate-odds/<matchId> every 20 s while `poll` is true (pre-match only;
 * the caller turns it off at kick-off). Skips ticks while the tab is hidden.
 * A failed or unlinked response keeps the last good copy.
 */
export function useAffiliateMarkets(matchId: string, initial: FeedMarket[] | null, affiliate: AffiliateId, poll: boolean): FeedMarket[] | null {
  const [markets, setMarkets] = useState<FeedMarket[] | null>(initial);
  useEffect(() => {
    if (!poll) return;
    let cancelled = false;
    const tick = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      fetch(`/api/affiliate-odds/${encodeURIComponent(matchId)}?affiliate=${affiliate}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { linked?: boolean; markets?: FeedMarket[] } | null) => {
          if (!cancelled && d?.linked && Array.isArray(d.markets)) setMarkets(d.markets);
        })
        .catch(() => {});
    };
    const id = setInterval(tick, FEED_POLL_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, [matchId, affiliate, poll]);
  return markets;
}
