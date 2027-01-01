import { timingSafeEqual } from "crypto";
import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/data";
import { LEAGUE_CODES, leagueHubPath, type League } from "@/lib/leagues";

/**
 * On-demand refresh after the match-report agent publishes, called by the
 * pipeline repo's scripts/match-reports.ts:
 *   POST /api/revalidate/match-reports?matchId=2026-12-27-PPL-estoril-alverca,2026-12-27-PPL-benfica-sporting-cp
 *   Authorization: Bearer <REVALIDATE_SECRET>
 * matchId takes a comma-separated list (one call per publish run); omit it to
 * just refresh the generic list pages.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) return NextResponse.json({ error: "Not configured" }, { status: 503 });

  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(given), b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const matchIds = (req.nextUrl.searchParams.get("matchId") ?? "")
    .split(",").map((s) => s.trim()).filter(Boolean);

  // Generic list pages that surface report teasers, regardless of which match(es) changed.
  revalidatePath("/");
  revalidatePath("/results");
  revalidatePath("/track-record");

  if (matchIds.length > 0) {
    const db = await getDb();
    const matches = await db
      .collection("matches")
      .find({ _id: { $in: matchIds as never[] } }, { projection: { league: 1, homeTeamId: 1, awayTeamId: 1 } })
      .toArray();

    const leagues = new Set<League>();
    const teamIds = new Set<string>();
    for (const m of matches) {
      if ((LEAGUE_CODES as string[]).includes(String(m.league))) leagues.add(m.league as League);
      teamIds.add(String(m.homeTeamId));
      teamIds.add(String(m.awayTeamId));
    }

    for (const id of matchIds) revalidatePath(`/matches/${id}`);
    for (const league of leagues) revalidatePath(leagueHubPath(league));
    for (const teamId of teamIds) revalidatePath(`/teams/${teamId}`);
  }

  return NextResponse.json({ revalidated: true, matchIds, at: new Date().toISOString() });
}
