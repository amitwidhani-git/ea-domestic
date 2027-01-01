/**
 * GET /api/affiliate-odds?affiliate=virginbet&hoursBack=3&hoursAhead=36
 *
 * Staging validation index: which feed events around now are linked to site
 * matches (status auto/manual, usable) and how many are awaiting review or
 * unmatched. Each usable row links to /api/affiliate-odds/<matchId>.
 *
 * 404 when FEATURE_AFFILIATE_LIVE_ODDS is off, and always 404 in production
 * (VERCEL_ENV=production). Read-only.
 */
import { NextRequest, NextResponse } from "next/server";
import { affiliateLiveOddsEnabled } from "@/lib/flags";
import { listLinkedEvents } from "@/lib/affiliateOdds";
import { isUsableMapping, toAffiliateId } from "@/lib/affiliateMarket";

export const dynamic = "force-dynamic";

const clampHours = (v: string | null, def: number) => {
  if (v === null || v.trim() === "") return def; // Number(null) is 0, not "missing"
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 168 ? n : def;
};

export async function GET(req: NextRequest) {
  // Diagnostic only: never served in production, even with the flag on.
  if (!affiliateLiveOddsEnabled() || process.env.VERCEL_ENV === "production") {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  const q = req.nextUrl.searchParams;
  const affiliate = toAffiliateId(q.get("affiliate") ?? "virginbet");
  if (!affiliate) return NextResponse.json({ error: "unknown affiliate" }, { status: 400 });

  try {
    const { counts, events } = await listLinkedEvents({
      affiliate,
      hoursBack: clampHours(q.get("hoursBack"), 3),
      hoursAhead: clampHours(q.get("hoursAhead"), 36),
    });
    return NextResponse.json(
      {
        affiliate,
        now: new Date().toISOString(),
        counts,
        events: events.map((e) => ({
          ...e,
          usable: isUsableMapping({ status: e.status, matchId: e.matchId ?? "", eventId: e.eventId }),
          check: e.matchId ? `/api/affiliate-odds/${encodeURIComponent(e.matchId)}?affiliate=${affiliate}` : null,
          page: e.matchId ? `/matches/${encodeURIComponent(e.matchId)}` : null,
        })),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    console.error("affiliate-odds index failed:", err);
    return NextResponse.json({ error: "read failed" }, { status: 500 });
  }
}
