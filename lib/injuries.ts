import { cleanName } from "@/lib/statsPackCore";

/**
 * Absences come from `fixture_absences`: one document per fixture (keyed by the
 * API-Football fixture id) with everyone reported out of that match, replaced by
 * the daily fetch_injuries job. The older `injuries` collection holds only one
 * row per player, for the first match they ever missed, so it can't say who is
 * out now.
 */
export type InjurySeverity = "suspension" | "high" | "medium";

export interface FixtureAbsences {
  _id: number;
  fixtureDate: string;
  updatedAt: string;
  players: { playerId: number; playerName: string | null; afTeamId: number; status: "out" | "doubtful"; reason: string | null }[];
}

export interface Absence {
  playerId: number;
  playerName: string | null;
  severity: InjurySeverity;
  reason: string | null;
}

/** An upcoming match's list older than this means the daily job has stopped, so it isn't shown. */
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

const RANK: Record<InjurySeverity, number> = { suspension: 0, high: 1, medium: 2 };

function severityOf(p: FixtureAbsences["players"][number]): InjurySeverity {
  if (/\bcards?\b|suspen/i.test(p.reason ?? "")) return "suspension";
  return p.status === "doubtful" ? "medium" : "high";
}

/** One team's absences for one fixture, or null when there is no usable list for it. */
export function teamAbsences(doc: FixtureAbsences | null, afTeamId: number | null, now = Date.now()): Absence[] | null {
  if (!doc || afTeamId == null) return null;
  if (Date.parse(doc.fixtureDate) > now && now - Date.parse(doc.updatedAt) > MAX_AGE_MS) return null;
  return doc.players
    .filter((p) => p.afTeamId === afTeamId)
    .map((p) => ({ playerId: p.playerId, playerName: p.playerName && cleanName(p.playerName), severity: severityOf(p), reason: p.reason }))
    .sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}
