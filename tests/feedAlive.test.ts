import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSampleDb } from "./helpers/fakeDb";
import { JAG_PALACE, loadSample } from "./helpers/sampleStore";
import { confirmedAsOf, feedKey, fromFeedAffiliate, isFeedAlive, normaliseMarket } from "@/lib/affiliateMarket";

vi.mock("next/cache", () => ({ unstable_cache: <T>(fn: T) => fn }));
let db = fakeSampleDb();
vi.mock("@/lib/data", () => ({ getDb: vi.fn(async () => db) }));
const { getLiveMarkets, getMatchMarkets, getFeedAsOf } = await import("@/lib/affiliateOdds");

const FT_UPDATED = Date.parse("2026-12-10T13:33:48.315Z");
const iso = (ms: number) => new Date(ms).toISOString();

/** Sample collections, optionally re-keyed to another feed affiliate value, plus a heartbeat market written at `beatMs`. */
function dbWith(opts: { beatMs?: number; feedAffiliate?: string } = {}) {
  const s = loadSample();
  const key = opts.feedAffiliate ?? "virginbet";
  const rekey = <T extends { affiliate: string }>(xs: T[]) => xs.map((x) => ({ ...x, affiliate: key }) as unknown as Record<string, unknown>);
  const markets = rekey(s.markets);
  if (opts.beatMs != null) markets.push({ affiliate: key, eventId: "SBTE_2_999", marketType: "1001159858", updatedAt: iso(opts.beatMs), selections: [] });
  return fakeSampleDb({ affiliate_event_map: rekey(s.maps), affiliate_markets: markets, affiliate_kickoff_prices: rekey(s.kickoff) });
}

describe("LiveScore Bet feed key", () => {
  it("the feed writes lsbet_uk; the site calls it livescorebet", () => {
    expect(feedKey("livescorebet")).toBe("lsbet_uk");
    expect(feedKey("virginbet")).toBe("virginbet");
    expect(fromFeedAffiliate("lsbet_uk")).toBe("livescorebet");
    expect(fromFeedAffiliate("livescorebet")).toBe("livescorebet");
    expect(fromFeedAffiliate("betano")).toBeNull();
    const raw = { ...loadSample().markets[0], affiliate: "lsbet_uk" };
    expect(normaliseMarket(raw)?.affiliate).toBe("livescorebet");
  });
});

describe("feed-alive rule", () => {
  const m = { updatedAt: iso(FT_UPDATED) };
  it("re-stamps an unchanged price while the feed has written in the last 5 minutes", () => {
    const now = FT_UPDATED + 60 * 60_000; // price unchanged for an hour
    const beat = iso(now - 2 * 60_000);
    expect(isFeedAlive(beat, now)).toBe(true);
    expect(confirmedAsOf(m, beat, now)).toEqual({ updatedAt: beat, priceChangedAt: m.updatedAt });
  });
  it("leaves the price alone when the feed is quiet or missing", () => {
    const now = FT_UPDATED + 60 * 60_000;
    expect(confirmedAsOf(m, iso(now - 6 * 60_000), now)).toBe(m);
    expect(confirmedAsOf(m, null, now)).toBe(m);
  });
});

describe("loaders with the feed-alive rule", () => {
  const prev = process.env.FEATURE_AFFILIATE_LIVE_ODDS;
  beforeEach(() => { process.env.FEATURE_AFFILIATE_LIVE_ODDS = "true"; });
  afterEach(() => { process.env.FEATURE_AFFILIATE_LIVE_ODDS = prev; });

  it("an hour-old unchanged price is shown while the feed is alive", async () => {
    const now = FT_UPDATED + 60 * 60_000;
    db = dbWith({ beatMs: now - 60_000 });
    const live = await getLiveMarkets([JAG_PALACE.matchId], { now });
    expect(live[JAG_PALACE.matchId]?.outcomes.away?.odds).toBe(1.64);
    expect(live[JAG_PALACE.matchId]?.priceChangedAt).toBe(iso(FT_UPDATED));
    const mm = await getMatchMarkets(JAG_PALACE.matchId, { now });
    expect(mm!.markets.every((x) => x.updatedAt === iso(now - 60_000))).toBe(true);
  });

  it("everything is hidden once the feed has been quiet for over 5 minutes (and the price is over 15)", async () => {
    const now = FT_UPDATED + 60 * 60_000;
    db = dbWith({ beatMs: now - 6 * 60_000 });
    expect(await getLiveMarkets([JAG_PALACE.matchId], { now })).toEqual({});
  });

  it("LiveScore Bet: lsbet_uk documents are read for affiliate=livescorebet", async () => {
    const now = FT_UPDATED + 60_000;
    db = dbWith({ feedAffiliate: "lsbet_uk" });
    const live = await getLiveMarkets([JAG_PALACE.matchId], { affiliate: "livescorebet", now });
    expect(live[JAG_PALACE.matchId]).toMatchObject({ affiliate: "livescorebet", eventId: JAG_PALACE.eventId });
    expect(await getFeedAsOf("livescorebet")).not.toBeNull();
    expect(await getLiveMarkets([JAG_PALACE.matchId], { affiliate: "virginbet", now })).toEqual({});
  });
});
