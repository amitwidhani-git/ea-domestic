import { describe, expect, it } from "vitest";
import { teamRatings } from "@/lib/playerRatings";

const p = (playerId: number, over = {}) => ({ playerId, playerName: `P${playerId}`, teamId: 66, minutes: 90, rating: "7.0", goals: null, yellowCards: 0, redCards: 0, ...over });

describe("teamRatings", () => {
  it("matches on API-Football's team number and sorts by rating, unrated last", () => {
    const rows = teamRatings([p(1, { rating: null, minutes: 3 }), p(2, { rating: "6.3" }), p(3, { rating: "10" }), p(4, { teamId: 40 })], 66);
    expect(rows.map((r) => [r.id, r.rating])).toEqual([[3, 10], [2, 6.3], [1, null]]);
    expect(rows[0].goals).toBe(0);
  });

  it("leaves out players who never came on, even when they carry a rating", () => {
    expect(teamRatings([p(1, { minutes: null }), p(2, { minutes: 0 })], 66)).toEqual([]);
  });

  it("shows apostrophes the feed sends as HTML codes", () => {
    expect(teamRatings([p(1, { playerName: "C. O&apos;Brien" })], 66)[0].name).toBe("C. O’Brien");
  });

  it("returns nothing when the team has no API-Football number", () => {
    expect(teamRatings([p(1, { teamId: null })], null)).toEqual([]);
  });
});
