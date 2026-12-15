import { describe, expect, it } from "vitest";
import { JAG_PALACE, memoryStore } from "./helpers/sampleStore";
import { loadMatchMarkets } from "@/lib/affiliateOddsCore";
import { feedProbs, freshFullTime, moreMarkets, orderSelections, shouldPollFeed } from "@/lib/affiliateMatch";
import { MARKET_TYPE, type FeedMarket } from "@/lib/affiliateTypes";

const FT_UPDATED = Date.parse("2026-12-10T13:33:48.315Z");
const markets = async () => (await loadMatchMarkets(memoryStore(), JAG_PALACE.matchId, "virginbet"))!.markets;

describe("match page feed helpers", () => {
  it("Full Time is used only while fresh (15 minutes)", async () => {
    const m = await markets();
    expect(freshFullTime(m, FT_UPDATED + 14 * 60_000)?.marketType).toBe(MARKET_TYPE.FULL_TIME);
    expect(freshFullTime(m, FT_UPDATED + 16 * 60_000)).toBeNull();
  });

  it("Market now = 19 / 23 / 59% from probability; null if any side is suspended", async () => {
    const ft = freshFullTime(await markets(), FT_UPDATED)!;
    const p = feedProbs(ft)!;
    expect([p.home, p.draw, p.away].map((x) => Math.round(x * 100))).toEqual([19, 23, 59]);
    const suspended: FeedMarket = { ...ft, selections: ft.selections.map((s) => (s.side === "draw" ? { ...s, suspended: true, odds: null } : s)) };
    expect(feedProbs(suspended)).toBeNull();
  });

  it("polls only pre-match and before kick-off", () => {
    const ko = "2026-12-10T17:45:00Z";
    expect(shouldPollFeed("PRE", ko, Date.parse(ko) - 1)).toBe(true);
    expect(shouldPollFeed("PRE", ko, Date.parse(ko))).toBe(false);
    expect(shouldPollFeed("LIVE", ko, Date.parse(ko) - 60_000)).toBe(false);
    expect(shouldPollFeed("PRE", null, 0)).toBe(false);
  });

  it("More markets: everything but Full Time, fresh only", async () => {
    const m = await markets();
    const more = moreMarkets(m, FT_UPDATED);
    expect(more.map((x) => x.marketType)).not.toContain(MARKET_TYPE.FULL_TIME);
    expect(more.length).toBeGreaterThan(0);
    expect(moreMarkets(m, Date.now() + 365 * 86_400_000)).toEqual([]);
  });

  it("orders lines low to high, Over before Under; correct scores by probability", async () => {
    const m = await markets();
    const tg = orderSelections(m.find((x) => x.marketType === MARKET_TYPE.TOTAL_GOALS)!);
    expect(tg.slice(0, 2).map((s) => `${s.outcomeType} ${s.hcp}`)).toEqual(["OVER 0.5", "UNDER 0.5"]);
    const cs = orderSelections(m.find((x) => x.marketType === MARKET_TYPE.CORRECT_SCORE)!);
    expect((cs[0].probability ?? 0) >= (cs[1].probability ?? 0)).toBe(true);
  });
});
