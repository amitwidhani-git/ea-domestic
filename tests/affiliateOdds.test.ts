import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JAG_PALACE, MILAN_SUNDERLAND } from "./helpers/sampleStore";
import { fakeSampleDb } from "./helpers/fakeDb";

// unstable_cache needs the Next.js runtime; in tests it is a pass-through.
vi.mock("next/cache", () => ({ unstable_cache: <T>(fn: T) => fn }));

const getDb = vi.fn(async () => fakeSampleDb());
vi.mock("@/lib/data", () => ({ getDb }));

const { getLiveMarkets, getMatchMarkets, getKickoffPrices } = await import("@/lib/affiliateOdds");

const FT_UPDATED = Date.parse("2026-12-10T13:33:48.315Z");

describe("lib/affiliateOdds (flag + freshness wrapper)", () => {
  const prev = process.env.FEATURE_AFFILIATE_LIVE_ODDS;
  beforeEach(() => getDb.mockClear());
  afterEach(() => { process.env.FEATURE_AFFILIATE_LIVE_ODDS = prev; });

  it("flag off: returns nothing and never touches MongoDB", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "false";
    expect(await getLiveMarkets([JAG_PALACE.matchId])).toEqual({});
    expect(await getMatchMarkets(JAG_PALACE.matchId)).toBeNull();
    expect(await getKickoffPrices(JAG_PALACE.matchId)).toBeNull();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("flag on: returns fresh Full Time prices keyed by matchId", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "true";
    const live = await getLiveMarkets([MILAN_SUNDERLAND.matchId, JAG_PALACE.matchId], { now: FT_UPDATED + 5 * 60_000 });
    expect(Object.keys(live).sort()).toEqual([MILAN_SUNDERLAND.matchId, JAG_PALACE.matchId].sort());
    expect(live[JAG_PALACE.matchId].outcomes.away!.odds).toBe(1.64);
  });

  it("flag on: stale prices are dropped per request (fall back to the existing source)", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "true";
    expect(await getLiveMarkets([JAG_PALACE.matchId], { now: FT_UPDATED + 16 * 60_000 })).toEqual({});
  });

  it("flag on: match markets and kick-off prices resolve through the event map", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "true";
    expect((await getMatchMarkets(JAG_PALACE.matchId))?.markets).toHaveLength(12);
    expect((await getKickoffPrices(JAG_PALACE.matchId))?.eventId).toBe(JAG_PALACE.eventId);
  });

  it("read errors never break a page", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "true";
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    getDb.mockRejectedValueOnce(new Error("down"));
    expect(await getLiveMarkets([JAG_PALACE.matchId], { now: FT_UPDATED })).toEqual({});
    spy.mockRestore();
  });
});
