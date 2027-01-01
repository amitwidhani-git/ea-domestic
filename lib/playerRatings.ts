import { cleanName } from "@/lib/statsPackCore";

/** One player's line in the full-time ratings table. */
export interface PlayerRating {
  id: number | string;
  name: string;
  position: string | null;
  started: boolean | null;
  minutes: number;
  rating: number | null;
  goals: number;
  assists: number;
  shots: number;
  yellow: boolean;
  red: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

/**
 * One team's players who got on the pitch, best rating first and unrated last.
 * `playerStats` is match_stats.playerStats: its teamId is API-Football's number,
 * not our team id, ratings are strings, and null counts mean none. Unused subs
 * can carry a rating, so minutes decide who is listed.
 */
export function teamRatings(playerStats: Doc[], apiFootballId: number | null): PlayerRating[] {
  if (apiFootballId == null) return [];
  return playerStats
    .filter((p) => p.teamId === apiFootballId && p.minutes > 0)
    .map((p) => {
      const rating = parseFloat(p.rating);
      return {
        id: p.playerId ?? p.playerName, name: cleanName(p.playerName ?? "Unknown"), position: p.position ?? null, started: p.started ?? null,
        minutes: p.minutes, rating: Number.isFinite(rating) ? rating : null,
        goals: p.goals ?? 0, assists: p.assists ?? 0, shots: p.shots ?? 0,
        yellow: (p.yellowCards ?? 0) > 0, red: (p.redCards ?? 0) > 0,
      };
    })
    .sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || b.minutes - a.minutes);
}
