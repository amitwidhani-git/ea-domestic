/**
 * A just-finished match straight from API-Football. The pipeline's results and
 * stats jobs can take hours to save a match (GitHub starts its 15-minute
 * schedule only a few times a day, and player ratings wait for the morning
 * run), and until they do the database still says the match hasn't started.
 */
import { toFixtureStats, toRawEvents, type ApiFootballEvent, type ApiFootballTeamStats, type LiveFixtureStats } from "./liveScores";
import type { LineupTeam } from "./matchDetail";
import type { RawMatchEvent } from "./matchEvents";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;

export interface FullTime {
  afStatus: "FT" | "AET" | "PEN";
  score: { home: number; away: number };
  penaltyScore: { home: number; away: number } | null;
  stats: LiveFixtureStats | null;
  events: RawMatchEvent[];
  lineups: { home: LineupTeam; away: LineupTeam } | null;
  /** Same shape as match_stats.playerStats, limited to what the ratings table reads. */
  playerStats: Doc[];
}

const MIN = 60_000;
/** No match ends sooner than this after kick-off; after two days the pipeline has had its chances. */
const EARLIEST_MS = 95 * MIN, LATEST_MS = 48 * 60 * MIN;

/** Whether the saved data is still missing the result, the final stats or the ratings of a match that should be over. */
export function needsFullTime(match: Doc, matchStats: Doc | null, now = Date.now()): boolean {
  const since = now - Date.parse(match.kickoffUtc ?? "");
  if (!(since >= EARLIEST_MS && since <= LATEST_MS)) return false;
  return match.status !== "FINISHED" || matchStats?.status !== "FINISHED" || !matchStats.playerStats?.length;
}

/** One `/fixtures?id=` item -> full-time data, or null while the match isn't finished. */
export function mapFullTime(f: Doc | undefined, homeApiFootballId: number | null): FullTime | null {
  const afStatus = f?.fixture?.status?.short;
  if (!f || !["FT", "AET", "PEN"].includes(afStatus) || f.goals?.home == null || f.goals?.away == null) return null;
  const pens = f.score?.penalty;
  const lineup = (l: Doc): LineupTeam => {
    const players = (list: Doc[] | undefined) =>
      (list ?? []).map(({ player: p }) => ({ number: p?.number ?? null, name: p?.name ?? null, pos: p?.pos ?? null, grid: p?.grid ?? null, rating: null }));
    return { formation: l.formation ?? null, coach: l.coach?.name ?? null, startXI: players(l.startXI), substitutes: players(l.substitutes) };
  };
  const lineups = (f.lineups ?? []) as Doc[];
  const home = lineups.find((l) => l.team?.id === homeApiFootballId), away = lineups.find((l) => l !== home);
  return {
    afStatus,
    score: { home: f.goals.home, away: f.goals.away },
    penaltyScore: afStatus === "PEN" && pens?.home != null && pens?.away != null ? { home: pens.home, away: pens.away } : null,
    stats: f.statistics?.length ? toFixtureStats(f.statistics as ApiFootballTeamStats[], homeApiFootballId) : null,
    events: toRawEvents((f.events ?? []) as ApiFootballEvent[]),
    lineups: home && away ? { home: lineup(home), away: lineup(away) } : null,
    playerStats: ((f.players ?? []) as Doc[]).flatMap((t) => ((t.players ?? []) as Doc[]).map((p) => {
      const s = p.statistics?.[0] ?? {};
      return {
        playerId: p.player?.id, playerName: p.player?.name, teamId: t.team?.id,
        position: s.games?.position, started: s.games?.substitute == null ? null : !s.games.substitute,
        rating: s.games?.rating, minutes: s.games?.minutes, goals: s.goals?.total, assists: s.goals?.assists,
        shots: s.shots?.total, yellowCards: s.cards?.yellow, redCards: s.cards?.red,
      };
    })),
  };
}

/** One API call per match every five minutes at most, however many people open the page. */
export async function getFullTime(apiFixtureId: number | null, homeApiFootballId: number | null): Promise<FullTime | null> {
  const apiKey = process.env.API_FOOTBALL_KEY;
  if (apiFixtureId == null || !apiKey) return null;
  try {
    const res = await fetch(`https://v3.football.api-sports.io/fixtures?id=${apiFixtureId}`, {
      headers: { "x-apisports-key": apiKey },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(String(res.status));
    return mapFullTime((await res.json())?.response?.[0], homeApiFootballId);
  } catch (err) {
    console.error("API-Football full-time request failed:", err);
    return null;
  }
}
