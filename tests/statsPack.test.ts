import { describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ unstable_cache: (f: unknown) => f }));
import { buildPlayers, recordLeague, toTeamGame } from "@/lib/statsPack";
import { allHit, buildBets, edgeChance, nameKey, playerRecord, record, type PackBet, type StatsPack, type TeamGame } from "@/lib/statsPackCore";

const match = (home: string, away: string, h: number, a: number) => ({ _id: `${home}-${away}`, kickoffUtc: "2026-09-01T14:00:00Z", homeTeamId: home, awayTeamId: away, score: { home: h, away: a } });
const stats = (over: Record<string, unknown> = {}) => ({
  afStatus: "FT", halftimeScore: { home: 1, away: 0 },
  stats: { home: { corner_kicks: 6, yellow_cards: null, red_cards: null }, away: { corner_kicks: 3, yellow_cards: 2, red_cards: null } }, ...over,
});
const game = (v: "H" | "A", g: [number, number], more: Partial<TeamGame> = {}): TeamGame =>
  ({ id: "x", d: "2026-09-01T14:00:00Z", v, o: "Opp", g, ht: null, c: null, y: null, r: null, s: null, so: null, f: null, x: null, ...more });
const pack = (over: Partial<StatsPack> = {}): StatsPack => ({
  league: { home: "PL", away: "PL" }, players: [], covered: { home: 0, away: 0 },
  games: { home: [game("H", [2, 0], { c: [6, 2] }), game("A", [0, 1])], away: [game("A", [1, 3]), game("H", [2, 1], { c: [5, 5] })] },
  probs: { home: 0.5, draw: 0.3, away: 0.2 }, lambdas: { home: 1.4, away: 0.9 }, ...over,
});
const bet = (p: StatsPack, id: string): PackBet => Object.values(buildBets(p, "Home", "Away")).flat().find((b) => b.id === id)!;

describe("toTeamGame", () => {
  it("puts the team's own figures first, reads null as zero and a missing key as unrecorded", () => {
    const g = toTeamGame(match("a", "b", 2, 1), stats(), "b", "A")!;
    expect(g).toMatchObject({ v: "A", g: [1, 2], ht: [0, 1], c: [3, 6], y: [2, 0], r: [0, 0], s: null, x: null });
  });
  it("leaves out extra-time matches and keeps goals when there are no stats", () => {
    expect(toTeamGame(match("a", "b", 2, 1), stats({ afStatus: "AET" }), "a", "B")).toBeNull();
    expect(toTeamGame(match("a", "b", 2, 1), undefined, "a", "B")).toMatchObject({ g: [2, 1], ht: null, c: null });
  });
});

describe("recordLeague", () => {
  it("uses the fixture's league, or each club's own league for a cup tie", () => {
    const ms = [{ league: "FAC" }, { league: "FAC" }, { league: "CH" }, { league: "LC" }];
    expect(recordLeague(ms, "PL")).toBe("PL");
    expect(recordLeague(ms, "FAC")).toBe("CH");
    expect(recordLeague([{ league: "UCL" }], "UCL")).toBe("UCL");
  });
});

describe("records", () => {
  it("counts a home-team bet in the away column by what the away team's opponents did", () => {
    const p = pack(), home = bet(p, "home");
    expect(record(p, "home", home.hit, "venue")).toMatchObject({ k: 1, n: 1 });
    expect(record(p, "away", home.hit, "venue")).toMatchObject({ k: 1, n: 1 }); // lost 3-1 away
    expect(record(p, "away", home.hit, "season").hits).toEqual([false, true]); // newest first
  });
  it("counts only matches with the stat recorded", () => {
    const p = pack();
    expect(record(p, "home", bet(p, "c-o8.5").hit, "season")).toMatchObject({ k: 0, n: 1 });
    expect(record(p, "home", allHit([bet(p, "home"), bet(p, "c-u9.5")]), "season")).toMatchObject({ k: 1, n: 1 });
    expect(buildBets(p, "Home", "Away").Cards).toEqual([]);
  });
});

describe("edgeChance", () => {
  const p = pack(), c = (...ids: string[]) => edgeChance(ids.map((i) => bet(p, i)), p.probs, p.lambdas);
  it("matches the published probabilities for result bets", () => {
    expect(c("home")).toBeCloseTo(0.5, 10);
    expect(c("1x")).toBeCloseTo(0.8, 10);
    expect(c("home", "draw")).toBe(0);
  });
  it("sums the score grid, so linked bets aren't multiplied", () => {
    expect(c("o2.5")! + c("u2.5")!).toBeCloseTo(1, 6);
    expect(c("home", "home-o0.5")).toBeCloseTo(0.5, 6); // a win always includes a goal
    expect(c("btts", "btts-no")).toBe(0);
  });
  it("has no figure for corners, without a prediction, or without goal rates", () => {
    expect(c("home", "c-o8.5")).toBeNull();
    expect(edgeChance([bet(p, "home")], null, null)).toBeNull();
    expect(edgeChance([bet(p, "o2.5")], p.probs, null)).toBeNull();
    expect(edgeChance([bet(p, "home")], p.probs, null)).toBeCloseTo(0.5, 10);
  });
});

describe("buildPlayers", () => {
  const pl = (playerId: number, playerName: string, over = {}) => ({ playerId, playerName, position: "M", started: true, minutes: 90, shotsOnTarget: null, ...over });
  const fill = (n: number) => Array.from({ length: n }, (_, i) => pl(100 + i, `Filler${i} Man${i}`));
  it("merges one player filed under two ids, keeping starts newest first", () => {
    const rows = [{ home: true, players: [pl(1, "Ayase Ueda", { shotsOnTarget: 2 }), ...fill(10)] }, { home: false, players: [pl(2, "A. Ueda"), ...fill(10)] }];
    const u = buildPlayers("home", rows, new Set([2])).filter((p) => nameKey(p.n) === "a ueda");
    expect(u).toHaveLength(1);
    expect(u[0]).toMatchObject({ id: 2, n: "Ayase Ueda", since: 0, tot: { apps: 2, on: 2 } });
    expect(playerRecord(u[0], "On target", 1, "season").hits).toEqual([true, false]);
  });
  it("drops starts from matches that list a whole squad as starters, and leaves out keepers", () => {
    const out = buildPlayers("home", [{ home: true, players: [pl(1, "Joe Bloggs"), pl(3, "Kim Keeper", { position: "G" }), ...fill(15)] }], new Set());
    expect(out.find((p) => p.id === 1)).toMatchObject({ starts: [], tot: { apps: 1 } });
    expect(out.some((p) => p.id === 3)).toBe(false);
  });
  it("leaves out players who have left the club", () => {
    const rows = [...Array.from({ length: 5 }, () => ({ home: true, players: fill(11) })), { home: true, players: [pl(1, "Gone Away"), ...fill(10)] }];
    expect(buildPlayers("home", rows, new Set([100])).some((p) => p.id === 1)).toBe(false);
    expect(buildPlayers("home", rows, new Set([1, 100])).some((p) => p.id === 1)).toBe(true);
  });
});
