import { describe, expect, it } from "vitest";
import { mapFullTime, needsFullTime } from "@/lib/fullTime";

const KO = "2027-01-01T20:00:00Z";
const at = (iso: string) => Date.parse(iso);

describe("needsFullTime", () => {
  const saved = { status: "FINISHED", playerStats: [{ playerId: 1 }] };
  it("asks while the pipeline hasn't saved the result, the final stats or the ratings", () => {
    const now = at("2027-01-01T22:00:00Z");
    expect(needsFullTime({ status: "SCHEDULED", kickoffUtc: KO }, null, now)).toBe(true);
    expect(needsFullTime({ status: "FINISHED", kickoffUtc: KO }, { status: "LIVE", playerStats: [] }, now)).toBe(true);
    expect(needsFullTime({ status: "FINISHED", kickoffUtc: KO }, { status: "FINISHED", playerStats: [] }, now)).toBe(true);
    expect(needsFullTime({ status: "FINISHED", kickoffUtc: KO }, saved, now)).toBe(false);
  });
  it("never asks before a match could have ended, or days later", () => {
    const m = { status: "SCHEDULED", kickoffUtc: KO };
    expect(needsFullTime(m, null, at("2027-01-01T19:00:00Z"))).toBe(false);
    expect(needsFullTime(m, null, at("2027-01-01T21:20:00Z"))).toBe(false);
    expect(needsFullTime(m, null, at("2027-01-05T20:00:00Z"))).toBe(false);
    expect(needsFullTime({ status: "SCHEDULED" }, null)).toBe(false);
  });
});

describe("mapFullTime", () => {
  const item = (short: string, over = {}) => ({
    fixture: { status: { short } }, goals: { home: 1, away: 1 }, score: { penalty: { home: 4, away: 3 } },
    // Away side listed first: sides must come from the team number, not the order.
    statistics: [{ team: { id: 45 }, statistics: [{ type: "Total Shots", value: 5 }] }, { team: { id: 63 }, statistics: [{ type: "Total Shots", value: 9 }] }],
    lineups: [{ team: { id: 45 }, formation: "4-4-2" }, { team: { id: 63 }, formation: "3-5-2", startXI: [{ player: { name: "A", number: 1, pos: "G", grid: "1:1" } }] }],
    players: [{ team: { id: 63 }, players: [{ player: { id: 7, name: "A" }, statistics: [{ games: { rating: "7.2", minutes: 90, substitute: false }, goals: { total: 1 } }] }] }],
    ...over,
  });
  it("is null until the match has finished", () => {
    expect(mapFullTime(undefined, 63)).toBeNull();
    for (const s of ["2H", "PST", "ABD"]) expect(mapFullTime(item(s), 63)).toBeNull();
  });
  it("maps score, stats, lineups and ratings by team", () => {
    const ft = mapFullTime(item("FT"), 63)!;
    expect(ft.score).toEqual({ home: 1, away: 1 });
    expect(ft.penaltyScore).toBeNull();
    expect([ft.stats?.home.total_shots, ft.stats?.away.total_shots]).toEqual([9, 5]);
    expect(ft.lineups?.home.formation).toBe("3-5-2");
    expect(ft.playerStats[0]).toMatchObject({ playerId: 7, teamId: 63, rating: "7.2", minutes: 90, started: true, goals: 1 });
    expect(mapFullTime(item("PEN"), 63)?.penaltyScore).toEqual({ home: 4, away: 3 });
  });
  it("copes with matches that have no stats, lineups or players", () => {
    expect(mapFullTime(item("FT", { statistics: [], lineups: [], players: [] }), 63)).toMatchObject({ stats: null, lineups: null, playerStats: [] });
  });
});
