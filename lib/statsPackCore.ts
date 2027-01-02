/**
 * Stats pack (match page): the pure part, shared by the server loader
 * (lib/statsPack) and the client component (components/match/StatsPack).
 *
 * Every bet is a function of one match, always read home side first. For the
 * away team's record the match is flipped so the away team sits in the away
 * slot: on "Leeds win", the Everton column counts how often Everton's
 * opponents won.
 *
 * EdgeIQ figures exist for result and goal bets only. Combined chances sum the
 * score grid over the scores where every bet lands; separate percentages are
 * never multiplied, because bets on one match are linked.
 */
import { MARKET_TYPE } from "./affiliateTypes";
import type { Lambdas, Probs } from "./modelMarkets";

export type Side = "home" | "away";
export type Outcome = "home" | "draw" | "away";
type Pair = [number, number];

/** One finished league match. Pairs are [this team, its opponent]; null = not recorded. */
export interface TeamGame {
  id: string;
  /** Kick-off, ISO. */
  d: string;
  v: "H" | "A";
  o: string;
  g: Pair;
  ht: Pair | null;
  c: Pair | null;
  y: Pair | null;
  r: Pair | null;
  s: Pair | null;
  so: Pair | null;
  f: Pair | null;
  x: Pair | null;
}
type StatKey = "g" | "ht" | "c" | "y" | "r" | "s" | "so" | "f" | "x";

/** One league start: [1 if at home, minutes, on target, goals, fouls, fouled, tackles, 1 if booked or sent off]. */
export type PlayerStart = [number, number, number, number, number, number, number, number];

export interface PackPlayer {
  id: number;
  n: string;
  t: Side;
  pos: string | null;
  /** Newest first. */
  starts: PlayerStart[];
  /** League matches (with player stats) the team has played since this player's last start. */
  since: number;
  /** Season totals, substitute appearances included. */
  tot: { apps: number; min: number; goals: number; assists: number; on: number; fouls: number; fouled: number; tackles: number; yellow: number };
}

export interface StatsPack {
  /** Competition each record comes from (a cup tie uses each club's own league). */
  league: Record<Side, string>;
  games: Record<Side, TeamGame[]>;
  players: PackPlayer[];
  /** League matches with player stats saved, out of games[side].length. */
  covered: Record<Side, number>;
  probs: Probs | null;
  lambdas: Lambdas | null;
}

// ---------------------------------------------------------------- periods

export type Scope = "venue" | "last5" | "season";

/** Newest first. */
export function inScope(games: TeamGame[], side: Side, scope: Scope): TeamGame[] {
  const rows = [...games].reverse();
  if (scope === "last5") return rows.slice(0, 5);
  return scope === "venue" ? rows.filter((g) => g.v === (side === "home" ? "H" : "A")) : rows;
}

export function startsInScope(p: PackPlayer, scope: Scope): PlayerStart[] {
  if (scope === "last5") return p.starts.slice(0, 5);
  return scope === "venue" ? p.starts.filter((s) => s[0] === (p.t === "home" ? 1 : 0)) : p.starts;
}

/** The game with the home side first, for either team's record. */
function homeFirst(g: TeamGame, side: Side): TeamGame {
  if (side === "home") return g;
  const flip = (p: Pair | null): Pair | null => (p ? [p[1], p[0]] : null);
  return { ...g, g: [g.g[1], g.g[0]], ht: flip(g.ht), c: flip(g.c), y: flip(g.y), r: flip(g.r), s: flip(g.s), so: flip(g.so), f: flip(g.f), x: flip(g.x) };
}

// ---------------------------------------------------------------- bets

export interface PackBet {
  id: string;
  t: string;
  /** Did it land? null when that match has no record of the stat. */
  hit: (g: TeamGame) => boolean | null;
  /** On a final score; set only where EdgeIQ has a figure. */
  score?: (h: number, a: number) => boolean;
  /** Result bets: the outcomes that win, read straight from the published probabilities. */
  outcomes?: Outcome[];
  /** The same bet in the bookmaker feed, for its price. */
  feed?: { type: string; outcomeType: string; line?: number };
}

export const BET_GROUPS = ["Result", "Goals", "Corners", "Cards", "Shots"] as const;
export type BetGroup = (typeof BET_GROUPS)[number];

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** A half-goal style line around what this side usually gets here: its own average and what its opponent allows. */
function usualLine(pack: StatsPack, side: Side, k: StatKey): number | null {
  const i = side === "home" ? 0 : 1;
  const vals = (["home", "away"] as const).map((s) =>
    avg(inScope(pack.games[s], s, "season").map((g) => homeFirst(g, s)[k]?.[i]).filter((v): v is number => v != null)));
  if (vals[0] == null || vals[1] == null) return null;
  return Math.floor((vals[0] + vals[1]) / 2) + 0.5;
}

export function buildBets(pack: StatsPack, home: string, away: string): Record<BetGroup, PackBet[]> {
  const total = (k: StatKey, n: number, over: boolean) => (g: TeamGame) => {
    const p = g[k];
    return p ? (over ? p[0] + p[1] > n : p[0] + p[1] < n) : null;
  };
  const team = (k: StatKey, side: Side, n: number) => (g: TeamGame) => {
    const p = g[k];
    return p ? p[side === "home" ? 0 : 1] > n : null;
  };
  const byScore = (score: (h: number, a: number) => boolean) => ({ score, hit: (g: TeamGame) => score(g.g[0], g.g[1]) });
  const result = (id: string, t: string, outcomes: Outcome[], feed: PackBet["feed"]): PackBet =>
    ({ id, t, outcomes, feed, ...byScore((h, a) => outcomes.includes(h > a ? "home" : h < a ? "away" : "draw")) });
  const goals = (n: number, over: boolean): PackBet =>
    ({ id: `${over ? "o" : "u"}${n}`, t: `${over ? "Over" : "Under"} ${n} goals`, ...byScore((h, a) => (over ? h + a > n : h + a < n)),
      feed: { type: MARKET_TYPE.TOTAL_GOALS, outcomeType: over ? "OVER" : "UNDER", line: n } });
  const teamGoals = (side: Side, n: number, over = true): PackBet => {
    const name = side === "home" ? home : away;
    return { id: `${side}-${over ? "o" : "u"}${n}`, t: n === 0.5 && over ? `${name} to score` : `${name} ${over ? "over" : "under"} ${n} goals`,
      ...byScore((h, a) => { const v = side === "home" ? h : a; return over ? v > n : v < n; }),
      feed: { type: side === "home" ? MARKET_TYPE.HOME_TEAM_GOALS : MARKET_TYPE.AWAY_TEAM_GOALS, outcomeType: over ? "OVER" : "UNDER", line: n } };
  };
  const half = (id: string, t: string, outcomeType: string, f: (h: number, a: number) => boolean): PackBet =>
    ({ id, t, hit: (g) => (g.ht ? f(g.ht[0], g.ht[1]) : null), feed: { type: MARKET_TYPE.HALF_TIME, outcomeType } });
  /** Two lines around the usual figure for each side, e.g. corners 4.5 and 5.5. */
  const teamLines = (k: StatKey, unit: string, step: number): PackBet[] =>
    (["home", "away"] as const).flatMap((side) => {
      const top = usualLine(pack, side, k);
      if (top == null) return [];
      return [...new Set([Math.max(0.5, top - step), top])].map((n) =>
        ({ id: `${k}-${side}-${n}`, t: `${side === "home" ? home : away} over ${n} ${unit}`, hit: team(k, side, n) }));
    });

  const groups: Record<BetGroup, PackBet[]> = {
    Result: [
      result("home", `${home} win`, ["home"], { type: MARKET_TYPE.FULL_TIME, outcomeType: "HOME" }),
      result("draw", "Draw", ["draw"], { type: MARKET_TYPE.FULL_TIME, outcomeType: "TIE" }),
      result("away", `${away} win`, ["away"], { type: MARKET_TYPE.FULL_TIME, outcomeType: "AWAY" }),
      result("1x", `${home} win or draw`, ["home", "draw"], { type: MARKET_TYPE.DOUBLE_CHANCE, outcomeType: "1X" }),
      result("x2", `${away} win or draw`, ["draw", "away"], { type: MARKET_TYPE.DOUBLE_CHANCE, outcomeType: "X2" }),
      half("ht-home", `${home} lead at half-time`, "HOME", (h, a) => h > a),
      half("ht-draw", "Level at half-time", "TIE", (h, a) => h === a),
      half("ht-away", `${away} lead at half-time`, "AWAY", (h, a) => h < a),
    ],
    Goals: [
      goals(1.5, true), goals(2.5, true), goals(2.5, false), goals(3.5, false),
      { id: "btts", t: "Both teams score", ...byScore((h, a) => h > 0 && a > 0), feed: { type: MARKET_TYPE.BTTS, outcomeType: "YES" } },
      { id: "btts-no", t: "Both teams don’t score", ...byScore((h, a) => h === 0 || a === 0), feed: { type: MARKET_TYPE.BTTS, outcomeType: "NO" } },
      teamGoals("home", 0.5), teamGoals("home", 1.5), teamGoals("home", 1.5, false),
      teamGoals("away", 0.5), teamGoals("away", 1.5), teamGoals("away", 1.5, false),
      { id: "ht-goal", t: "Goal in the first half", hit: (g) => (g.ht ? g.ht[0] + g.ht[1] > 0 : null), feed: { type: MARKET_TYPE.FIRST_HALF_GOALS, outcomeType: "OVER", line: 0.5 } },
    ],
    Corners: [
      ...[8.5, 9.5, 10.5].map((n): PackBet => ({ id: `c-o${n}`, t: `Over ${n} corners`, hit: total("c", n, true), feed: { type: MARKET_TYPE.TOTAL_CORNERS, outcomeType: "OVER", line: n } })),
      { id: "c-u9.5", t: "Under 9.5 corners", hit: total("c", 9.5, false), feed: { type: MARKET_TYPE.TOTAL_CORNERS, outcomeType: "UNDER", line: 9.5 } },
      ...teamLines("c", "corners", 1),
      { id: "c-most", t: `${home} win more corners`, hit: (g) => (g.c ? g.c[0] > g.c[1] : null) },
    ],
    Cards: [
      ...[2.5, 3.5, 4.5].map((n): PackBet => ({ id: `y-o${n}`, t: `Over ${n} yellow cards`, hit: total("y", n, true) })),
      { id: "y-home-1.5", t: `${home} over 1.5 yellow cards`, hit: team("y", "home", 1.5) },
      { id: "y-away-1.5", t: `${away} over 1.5 yellow cards`, hit: team("y", "away", 1.5) },
      { id: "y-both", t: "Both teams booked", hit: (g) => (g.y ? g.y[0] > 0 && g.y[1] > 0 : null) },
      { id: "red", t: "Red card in the match", hit: total("r", 0, true) },
    ],
    Shots: [...teamLines("s", "shots", 2), ...teamLines("so", "on target", 1)],
  };
  // Leave out groups neither team has any record for (e.g. corners in the Scottish Championship).
  for (const k of BET_GROUPS) {
    groups[k] = groups[k].filter((b) => (["home", "away"] as const).some((s) => record(pack, s, b.hit, "season").n > 0));
  }
  return groups;
}

export interface BetRecord { hits: boolean[]; k: number; n: number }

/** How often a bet landed in one team's matches, newest first, counting only matches with the stat recorded. */
export function record(pack: StatsPack, side: Side, hit: PackBet["hit"], scope: Scope): BetRecord {
  const hits = inScope(pack.games[side], side, scope).map((g) => hit(homeFirst(g, side))).filter((h): h is boolean => h !== null);
  return { hits, k: hits.filter(Boolean).length, n: hits.length };
}

/** All of them in the same match. null if any is unrecorded for that match. */
export const allHit = (bets: PackBet[]): PackBet["hit"] => (g) => {
  const r = bets.map((b) => b.hit(g));
  return r.includes(null) ? null : r.every(Boolean);
};

// ---------------------------------------------------------------- EdgeIQ

const MAX_GOALS = 12;

/** [home goals, away goals, probability] from the stored goal rates, scores independent (as lib/modelMarkets). */
export function scoreGrid({ home, away }: Lambdas): [number, number, number][] {
  const pmf = (l: number) => { const p = [Math.exp(-l)]; for (let i = 1; i <= MAX_GOALS; i++) p.push((p[i - 1] * l) / i); return p; };
  const h = pmf(home), a = pmf(away);
  return h.flatMap((p, i) => a.map((q, j): [number, number, number] => [i, j, p * q]));
}

const outcomeOf = (h: number, a: number): Outcome => (h > a ? "home" : h < a ? "away" : "draw");

/**
 * EdgeIQ's chance that every bet lands in this match; null when any has no model figure.
 * With a result bet in the mix the grid is scaled so its win, draw and loss totals equal the
 * published probabilities, which include adjustments the goal rates alone don't.
 */
export function edgeChance(bets: PackBet[], probs: Probs | null, lambdas: Lambdas | null): number | null {
  if (bets.length === 0 || bets.some((b) => !b.score)) return null;
  const resultOnly = bets.every((b) => b.outcomes);
  if (resultOnly) {
    if (!probs) return null;
    return (["home", "draw", "away"] as const).filter((o) => bets.every((b) => b.outcomes!.includes(o))).reduce((s, o) => s + probs[o], 0);
  }
  if (!lambdas) return null;
  const grid = scoreGrid(lambdas);
  const scale: Record<Outcome, number> = { home: 1, draw: 1, away: 1 };
  if (bets.some((b) => b.outcomes)) {
    if (!probs) return null;
    const sum: Record<Outcome, number> = { home: 0, draw: 0, away: 0 };
    for (const [h, a, p] of grid) sum[outcomeOf(h, a)] += p;
    for (const o of ["home", "draw", "away"] as const) scale[o] = probs[o] / sum[o];
  }
  return grid.reduce((s, [h, a, p]) => (bets.every((b) => b.score!(h, a)) ? s + p * scale[outcomeOf(h, a)] : s), 0);
}

// ---------------------------------------------------------------- players

export const PLAYER_STATS = {
  "On target": { i: 2, lines: [1, 2], words: (n: number) => `${n}+ shot${n > 1 ? "s" : ""} on target` },
  Goals: { i: 3, lines: [1], words: () => "to score" },
  Fouls: { i: 4, lines: [1, 2], words: (n: number) => `${n}+ foul${n > 1 ? "s" : ""}` },
  Fouled: { i: 5, lines: [1, 2], words: (n: number) => `fouled ${n}+ time${n > 1 ? "s" : ""}` },
  Tackles: { i: 6, lines: [1, 2, 3], words: (n: number) => `${n}+ tackle${n > 1 ? "s" : ""}` },
  Cards: { i: 7, lines: [1], words: () => "to be carded" },
} as const;
export type PlayerStat = keyof typeof PLAYER_STATS;

/** Starts a player needs in the chosen period before a record is shown. */
export const MIN_STARTS = 3;

export function playerRecord(p: PackPlayer, stat: PlayerStat, line: number, scope: Scope): BetRecord & { avg: number; min: number } {
  const rows = startsInScope(p, scope), i = PLAYER_STATS[stat].i;
  const hits = rows.map((r) => r[i] >= line);
  return { hits, k: hits.filter(Boolean).length, n: rows.length, avg: avg(rows.map((r) => r[i])) ?? 0, min: avg(rows.map((r) => r[1])) ?? 0 };
}

/** "Anis Hadj Moussa" and "A. Hadj Moussa" share a key; accents, dots and stored entities don't matter. */
export function nameKey(name: string): string {
  const w = cleanName(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.']/g, " ").replace(/-/g, " ").trim().split(/\s+/);
  return w.length > 1 ? `${w[0][0]} ${w.slice(1).join(" ")}` : w[0];
}
export const cleanName = (n: string) => n.replace(/&apos;|&#0?39;/g, "’").replace(/&amp;/g, "&").trim();

/** Ready-made player card: one on-target, one fouls-won and one tackles line from different regular starters. */
export function playerPreset(players: PackPlayer[]): { p: PackPlayer; stat: PlayerStat; line: number }[] {
  const out: { p: PackPlayer; stat: PlayerStat; line: number }[] = [];
  for (const stat of ["On target", "Fouled", "Tackles"] as const) {
    const best = players
      .filter((p) => p.starts.length >= 6 && p.since < 2 && !out.some((l) => l.p.id === p.id))
      .map((p) => ({ p, r: playerRecord(p, stat, 1, "season") }))
      .sort((a, b) => b.r.k / b.r.n - a.r.k / a.r.n || b.r.n - a.r.n)[0];
    if (best) out.push({ p: best.p, stat, line: 1 });
  }
  return out;
}

// ---------------------------------------------------------------- averages

export const AVERAGES: { t: string; k: StatKey; i: 0 | 1 }[] = [
  { t: "Goals scored", k: "g", i: 0 }, { t: "Goals conceded", k: "g", i: 1 },
  { t: "Expected goals", k: "x", i: 0 }, { t: "Expected goals against", k: "x", i: 1 },
  { t: "Shots", k: "s", i: 0 }, { t: "Shots on target", k: "so", i: 0 }, { t: "Shots faced", k: "s", i: 1 },
  { t: "Corners won", k: "c", i: 0 }, { t: "Corners against", k: "c", i: 1 },
  { t: "Fouls", k: "f", i: 0 }, { t: "Yellow cards", k: "y", i: 0 },
];

export function average(pack: StatsPack, side: Side, k: StatKey, i: 0 | 1, scope: Scope): number | null {
  return avg(inScope(pack.games[side], side, scope).map((g) => g[k]?.[i]).filter((v): v is number => v != null));
}
