/**
 * Stats pack loader (server only): each team's league record this season, match
 * by match, plus per-player starts, from `matches` and `match_stats`. Only
 * matches before this one's kick-off count. Cached, as it changes once a day.
 */
import { unstable_cache } from "next/cache";
import { getDb } from "./data";
import { LEAGUES } from "./leagues";
import { parseLambdas } from "./modelMarkets";
import { cleanName, nameKey, type PackPlayer, type PlayerStart, type Side, type StatsPack, type TeamGame } from "./statsPackCore";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Doc = Record<string, any>;
type Pair = [number, number];

export interface StatsPackInput {
  matchId: string;
  league: string;
  season: string;
  kickoffUtc: string;
  home: { id: string; apiFootballId: number | null };
  away: { id: string; apiFootballId: number | null };
}

/** null when it can't be loaded or neither team has a finished league match; never throws. */
export async function getStatsPack(input: StatsPackInput): Promise<StatsPack | null> {
  try {
    return await cachedPack(input);
  } catch (err) {
    console.error("stats pack failed:", err);
    return null;
  }
}

const cachedPack = unstable_cache(loadPack, ["stats-pack-v1"], { revalidate: 1800 });

const isLeague = (code: string) => code in LEAGUES && !LEAGUES[code as keyof typeof LEAGUES].isCup;

/** The fixture's own league, or for a cup tie the league this club has played most in. */
export function recordLeague(matches: { league: string }[], fixtureLeague: string): string {
  if (isLeague(fixtureLeague)) return fixtureLeague;
  const n = new Map<string, number>();
  for (const m of matches) if (isLeague(m.league)) n.set(m.league, (n.get(m.league) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fixtureLeague;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** [home, away] for one stat. API-Football sends null for a count of zero, and no key at all when it has no stats. */
function statPair(stats: Doc | null | undefined, key: string, zeroWhenNull = true): Pair | null {
  const [h, a] = (["home", "away"] as const).map((s) => {
    const t = stats?.[s] as Doc | undefined;
    if (!t || !(key in t)) return null;
    return num(t[key]) ?? (zeroWhenNull && t[key] == null ? 0 : null);
  });
  return h != null && a != null ? [h, a] : null;
}

/** One finished match from this team's side; null for extra-time games, which bets don't cover. */
export function toTeamGame(m: Doc, ms: Doc | undefined, teamId: string, opponent: string): TeamGame | null {
  if (m.score?.home == null || m.score?.away == null || ["AET", "PEN"].includes(ms?.afStatus)) return null;
  const isHome = m.homeTeamId === teamId;
  const own = (p: Pair | null): Pair | null => (p && !isHome ? [p[1], p[0]] : p);
  const ht = ms?.halftimeScore;
  return {
    id: String(m._id), d: String(m.kickoffUtc), v: isHome ? "H" : "A", o: opponent,
    g: own([m.score.home, m.score.away])!,
    ht: own(ht?.home != null && ht?.away != null ? [ht.home, ht.away] : null),
    c: own(statPair(ms?.stats, "corner_kicks")), y: own(statPair(ms?.stats, "yellow_cards")), r: own(statPair(ms?.stats, "red_cards")),
    s: own(statPair(ms?.stats, "total_shots")), so: own(statPair(ms?.stats, "shots_on_goal")), f: own(statPair(ms?.stats, "fouls")),
    x: own(statPair(ms?.stats, "expected_goals", false)),
  };
}

/**
 * Outfield players of one team, from its matches newest first. Goalkeepers are left out.
 * Player shots are not used: API-Football leaves blocked shots out of them, bookmakers count them.
 */
export function buildPlayers(side: Side, rows: { home: boolean; players: Doc[] }[], squadIds: Set<number>): PackPlayer[] {
  /** in: matches played; at: match index of each start, so two records of one player can be merged in order. */
  type Acc = PackPlayer & { in: Set<number>; at: number[]; lastSeen: number };
  const byId = new Map<number, Acc>();
  rows.forEach(({ home, players }, gi) => {
    // A few matches list the whole squad as starters; their starts can't be trusted.
    const startsKnown = players.filter((p) => p.started === true).length === 11;
    for (const p of players) {
      if (!p.playerId || !p.playerName || p.position === "G" || !(p.minutes > 0)) continue;
      const v = (k: string) => num(p[k]) ?? 0;
      let a = byId.get(p.playerId);
      if (!a) {
        a = { id: p.playerId, n: cleanName(p.playerName), t: side, pos: p.position ?? null, starts: [], since: rows.length, in: new Set(), at: [], lastSeen: gi,
          tot: { apps: 0, min: 0, goals: 0, assists: 0, on: 0, fouls: 0, fouled: 0, tackles: 0, yellow: 0 } };
        byId.set(p.playerId, a);
      }
      a.in.add(gi);
      const t = a.tot;
      t.apps++; t.min += v("minutes"); t.goals += v("goals"); t.assists += v("assists"); t.on += v("shotsOnTarget");
      t.fouls += v("foulsCommitted"); t.fouled += v("foulsWon"); t.tackles += v("tackles"); t.yellow += v("yellowCards");
      if (startsKnown && p.started === true) {
        const row: PlayerStart = [home ? 1 : 0, v("minutes"), v("shotsOnTarget"), v("goals"), v("foulsCommitted"), v("foulsWon"), v("tackles"), v("yellowCards") + v("redCards") > 0 ? 1 : 0];
        a.starts.push(row);
        a.since = Math.min(a.since, gi);
        a.at.push(gi);
      }
    }
  });

  // API-Football sometimes files one player under two ids: same name, never in the same match.
  const merged = new Map<string, Acc>();
  const out: Acc[] = [];
  for (const a of byId.values()) {
    const key = nameKey(a.n), b = merged.get(key);
    if (!b || [...a.in].some((i) => b.in.has(i))) { if (!b) merged.set(key, a); out.push(a); continue; }
    const all = [...b.starts.map((s, i) => ({ s, at: b.at[i] })), ...a.starts.map((s, i) => ({ s, at: a.at[i] }))].sort((x, y) => x.at - y.at);
    b.starts = all.map((x) => x.s); b.at = all.map((x) => x.at);
    a.in.forEach((i) => b.in.add(i));
    b.since = Math.min(a.since, b.since); b.lastSeen = Math.min(a.lastSeen, b.lastSeen);
    if (squadIds.has(a.id)) b.id = a.id;
    if (a.n.length > b.n.length) b.n = a.n;
    for (const k of Object.keys(b.tot) as (keyof PackPlayer["tot"])[]) b.tot[k] += a.tot[k];
  }
  return out
    // Gone from the squad list and not seen for five matches: has left the club.
    .filter((p) => squadIds.size === 0 || squadIds.has(p.id) || p.lastSeen < 5)
    .map(({ id, n, t, pos, starts, since, tot }) => ({ id, n, t, pos, starts, since, tot }));
}

async function loadPack(input: StatsPackInput): Promise<StatsPack | null> {
  const d = await getDb();
  const ids = [input.home.id, input.away.id];
  const [matches, prediction, squads] = await Promise.all([
    d.collection("matches").find(
      { season: input.season, status: "FINISHED", kickoffUtc: { $lt: input.kickoffUtc }, $or: [{ homeTeamId: { $in: ids } }, { awayTeamId: { $in: ids } }] },
      { projection: { league: 1, kickoffUtc: 1, homeTeamId: 1, awayTeamId: 1, score: 1 } },
    ).sort({ kickoffUtc: 1 }).toArray() as Promise<Doc[]>,
    d.collection("predictions").findOne({ matchId: input.matchId }, { projection: { probs: 1, lambdas: 1 } }),
    d.collection("squads").find({ teamId: { $in: ids } }, { projection: { teamId: 1, "players.playerId": 1 } }).toArray(),
  ]);

  const mine = (["home", "away"] as const).map((side) => {
    const id = input[side].id;
    const all = matches.filter((m) => m.homeTeamId === id || m.awayTeamId === id) as (Doc & { league: string })[];
    const league = recordLeague(all, input.league);
    return { side, id, league, rows: all.filter((m) => m.league === league) };
  });
  const used = [...new Map(mine.flatMap((t) => t.rows).map((m) => [String(m._id), m])).values()];
  if (used.length === 0) return null;

  const pf = (k: string) => [`playerStats.${k}`, 1] as const;
  const [statDocs, teamDocs] = await Promise.all([
    d.collection("match_stats").find(
      { matchId: { $in: used.map((m) => String(m._id)) } },
      { projection: {
        matchId: 1, afStatus: 1, halftimeScore: 1,
        ...Object.fromEntries(["home", "away"].flatMap((s) => ["corner_kicks", "yellow_cards", "red_cards", "total_shots", "shots_on_goal", "fouls", "expected_goals"].map((k) => [`stats.${s}.${k}`, 1]))),
        ...Object.fromEntries(["playerId", "playerName", "teamId", "position", "started", "minutes", "goals", "assists", "shotsOnTarget", "foulsCommitted", "foulsWon", "tackles", "yellowCards", "redCards"].map(pf)),
      } },
    ).toArray() as Promise<Doc[]>,
    d.collection("teams").find({ _id: { $in: [...new Set(used.flatMap((m) => [m.homeTeamId, m.awayTeamId]))] as never[] } }, { projection: { name: 1 } }).toArray(),
  ]);
  const statsOf = new Map(statDocs.map((s) => [String(s.matchId), s]));
  const nameOf = new Map(teamDocs.map((t) => [String(t._id), String(t.name)]));

  const pack: StatsPack = {
    league: { home: mine[0].league, away: mine[1].league },
    games: { home: [], away: [] }, players: [], covered: { home: 0, away: 0 },
    probs: prediction?.probs ?? null, lambdas: parseLambdas(prediction?.lambdas),
  };
  for (const { side, id, rows } of mine) {
    const playerRows: { home: boolean; players: Doc[] }[] = [];
    for (const m of rows) {
      const ms = statsOf.get(String(m._id)), opp = String(m.homeTeamId === id ? m.awayTeamId : m.homeTeamId);
      const g = toTeamGame(m, ms, id, nameOf.get(opp) ?? opp);
      if (!g) continue;
      pack.games[side].push(g);
      // playerStats.teamId is API-Football's number, not our team id.
      const players = ((ms?.playerStats ?? []) as Doc[]).filter((p) => p.teamId === input[side].apiFootballId);
      if (players.length > 0) playerRows.unshift({ home: g.v === "H", players });
    }
    const squad = squads.find((s) => s.teamId === id);
    pack.covered[side] = playerRows.length;
    pack.players.push(...buildPlayers(side, playerRows, new Set(((squad?.players ?? []) as Doc[]).map((p) => p.playerId))));
  }
  return pack.games.home.length + pack.games.away.length > 0 ? pack : null;
}
