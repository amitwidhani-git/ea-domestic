/**
 * GET /api/affiliate-odds/[matchId]?affiliate=virginbet
 *
 * Affiliate-feed prices for one match, as the site reads them: the fresh Full
 * Time prices (what lists will show), every kept market, kick-off prices, and
 * the site's own /go deep link for each Full Time selection. Used for staging
 * validation and as the match-page poll endpoint (Phase 4).
 *
 * 404 when FEATURE_AFFILIATE_LIVE_ODDS is off. Read-only.
 */
import { NextRequest, NextResponse } from "next/server";
import { affiliateLiveOddsEnabled } from "@/lib/flags";
import { getFeedAsOf, getKickoffPrices, getLiveMarkets, getMatchMarkets } from "@/lib/affiliateOdds";
import { FRESH_MS, isBettable, toAffiliateId } from "@/lib/affiliateMarket";
import { goHref } from "@/lib/affiliateDeepLink";
import { MARKET_TYPE } from "@/lib/affiliateTypes";
import { decodeParam } from "@/lib/decodeParam";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ matchId: string }> }) {
  if (!affiliateLiveOddsEnabled()) return NextResponse.json({ error: "not found" }, { status: 404 });

  const { matchId: raw } = await params;
  const matchId = decodeParam(raw);
  const affiliate = toAffiliateId(req.nextUrl.searchParams.get("affiliate") ?? "virginbet");
  if (!affiliate) return NextResponse.json({ error: "unknown affiliate" }, { status: 400 });

  const now = Date.now();
  const [live, markets, kickoff, feedAsOf] = await Promise.all([
    getLiveMarkets([matchId], { affiliate, now }),
    getMatchMarkets(matchId, { affiliate, now }),
    getKickoffPrices(matchId, { affiliate }),
    getFeedAsOf(affiliate),
  ]);

  const ft = markets?.markets.find((m) => m.marketType === MARKET_TYPE.FULL_TIME) ?? null;
  const ageSeconds = ft ? Math.round((now - Date.parse(ft.updatedAt)) / 1000) : null;

  return NextResponse.json(
    {
      matchId,
      affiliate,
      now: new Date(now).toISOString(),
      linked: !!markets, // false = no auto/manual affiliate_event_map row for this match
      // Feed heartbeat: while under 5 minutes old, every pre-match price counts as current.
      feedAsOf,
      eventId: markets?.eventId ?? null,
      fullTime: ft && {
        updatedAt: ft.updatedAt,
        priceChangedAt: ft.priceChangedAt ?? ft.updatedAt,
        ageSeconds,
        // Hidden on lists when older than 15 minutes (lists fall back to the existing odds source).
        fresh: !!live[matchId],
        freshLimitSeconds: FRESH_MS / 1000,
        selections: ft.selections.map((s) => ({
          side: s.side,
          name: s.name,
          odds: s.odds,
          probability: s.probability,
          suspended: s.suspended,
          selectionId: s.id,
          goHref: isBettable(s)
            ? goHref(affiliate, { sel: s.id, event: ft.eventId, match: matchId, mt: ft.marketType, odds: s.odds, src: "staging-check" })
            : null,
        })),
      },
      markets: markets?.markets ?? [],
      kickoff,
    },
    // Match page poll endpoint (every 20s pre-match): a short shared cache absorbs many viewers of one match.
    { headers: { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=15" } },
  );
}
