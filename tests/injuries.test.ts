import { describe, expect, it } from "vitest";
import { teamAbsences, type FixtureAbsences } from "@/lib/injuries";

const NOW = Date.parse("2027-01-02T09:00:00Z");
const doc = (over: Partial<FixtureAbsences> = {}): FixtureAbsences => ({
  _id: 1,
  fixtureDate: "2027-01-02T15:00:00+00:00",
  updatedAt: "2027-01-01T14:12:00+00:00",
  players: [
    { playerId: 1, playerName: "Doubt", afTeamId: 10, status: "doubtful", reason: "Ankle Injury" },
    { playerId: 2, playerName: "Out", afTeamId: 10, status: "out", reason: "Ankle Injury" },
    { playerId: 3, playerName: "Banned", afTeamId: 10, status: "out", reason: "Yellow Cards" },
    { playerId: 4, playerName: "Opponent", afTeamId: 20, status: "out", reason: null },
  ],
  ...over,
});

describe("teamAbsences", () => {
  it("lists only the team's players, suspensions first, doubts last", () => {
    expect(teamAbsences(doc(), 10, NOW)?.map((a) => [a.playerName, a.severity])).toEqual([
      ["Banned", "suspension"], ["Out", "high"], ["Doubt", "medium"],
    ]);
  });

  it("tells nobody out apart from no list", () => {
    expect(teamAbsences(doc({ players: [] }), 10, NOW)).toEqual([]);
    expect(teamAbsences(null, 10, NOW)).toBeNull();
    expect(teamAbsences(doc(), null, NOW)).toBeNull();
  });

  it("drops an out-of-date list for an upcoming match but keeps a finished match's list", () => {
    const old = "2026-12-20T14:00:00+00:00";
    expect(teamAbsences(doc({ updatedAt: old }), 10, NOW)).toBeNull();
    expect(teamAbsences(doc({ updatedAt: old, fixtureDate: old }), 10, NOW)).toHaveLength(3);
  });
});
