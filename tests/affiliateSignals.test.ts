import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSampleDb } from "./helpers/fakeDb";
import { JAG_PALACE, MILAN_SUNDERLAND, memoryStore } from "./helpers/sampleStore";
import { loadLiveMarkets } from "@/lib/affiliateOddsCore";
import { applyFeedToSignals, priceMove } from "@/lib/affiliateSignals";
import type { FeedMatchPrices } from "@/lib/affiliateTypes";
import type { EvOutcome, EvSignal } from "@/lib/types";

vi.mock("next/cache", () => ({ unstable_cache: <T>(fn: T) => fn }));
let extraCollections: Record<string, Record<string, unknown>[]> = {};
const getDb = vi.fn(async () => fakeSampleDb(extraCollections));
vi.mock("@/lib/data", () => ({ getDb }));

const { withAffiliateOdds } = await import("@/lib/affiliateOdds");

const FT_UPDATED = Date.parse("2026-12-10T13:33:48.315Z");

async function samplePrices(): Promise<Record<string, FeedMatchPrices>> {
  return Object.fromEntries(await loadLiveMarkets(memoryStore(), [JAG_PALACE.matchId], "virginbet"));
}

function outcome(selection: EvOutcome["selection"], model: number, bestPrice: number): EvOutcome {
  return { selection, model_prob: model, market_prob: 1 / bestPrice, ev: model * bestPrice - 1, best_price: bestPrice, best_bookmaker: "bet365", cta: null };
}

/** Jagiellonia v Crystal Palace as getEvSignals builds it (odds_snapshots best prices). */
function jagPalace(best = { home: 4.5, draw: 3.8, away: 1.6 }): EvSignal {
  const outcomes = { home: outcome("home", 0.04, best.home), draw: outcome("draw", 0.065, best.draw), away: outcome("away", 0.895, best.away) };
  return {
    match_id: JAG_PALACE.matchId, league: "UEL" as EvSignal["league"], season: "2026", created_at: "2026-12-10T09:00:00Z",
    home_team: "Jagiellonia", away_team: "Crystal Palace", kickoff_utc: "2026-12-10T17:45:00Z",
    home_team_id: "jag", away_team_id: "cry", home_api_football_id: null, away_api_football_id: null,
    model: outcomes.away, bestValue: outcomes.away, sameAsModel: true, outcomes, hasValue: true,
  };
}

describe("applyFeedToSignals (homepage list)", () => {
  it("Market now = the feed's probability (19 / 23 / 59%), never 1/odds; value signal +31pp", async () => {
    const [s] = applyFeedToSignals([jagPalace()], await samplePrices());
    expect(s.outcomes.home.market_prob).toBeCloseTo(0.188, 3);
    expect(s.outcomes.draw.market_prob).toBeCloseTo(0.227, 3);
    expect(s.outcomes.away.market_prob).toBeCloseTo(0.585, 3);
    expect(s.outcomes.away.market_prob).not.toBeCloseTo(1 / 1.64, 2);
    expect(Math.round((s.outcomes.away.model_prob - s.outcomes.away.market_prob) * 100)).toBe(31);
    expect(s.bestValue.market_prob).toBe(s.outcomes.away.market_prob); // pill + homepage ordering use the same figure
    expect(s.model.market_prob).toBe(s.outcomes.away.market_prob);
  });

  it("Virgin Bet 4.70 / 3.95 / 1.64, Palace deep link via /go/virginbet", async () => {
    const [s] = applyFeedToSignals([jagPalace()], await samplePrices());
    expect([s.outcomes.home.feed!.odds, s.outcomes.draw.feed!.odds, s.outcomes.away.feed!.odds]).toEqual([4.7, 3.95, 1.64]);
    expect(s.outcomes.away.feed!.href).toBe(
      `/go/virginbet?sel=SBTS_2_4434100498&event=${JAG_PALACE.eventId}&match=${JAG_PALACE.matchId}&mt=1001159858&odds=1.64&src=home-card`,
    );
  });

  it("links the feed price only when it is the best or only live price", async () => {
    const prices = await samplePrices();
    const [beaten] = applyFeedToSignals([jagPalace({ home: 4.5, draw: 3.8, away: 1.7 })], prices);
    expect(beaten.outcomes.away.feed!.isBest).toBe(false); // 1.70 elsewhere beats VB 1.64: existing cell stays
    expect(beaten.outcomes.home.feed!.isBest).toBe(true); // VB 4.70 beats 4.50
    const only = jagPalace();
    only.outcomes.away = { ...only.outcomes.away, best_price: 0 };
    expect(applyFeedToSignals([only], prices)[0].outcomes.away.feed!.isBest).toBe(true);
  });

  it("suspended selection: no price, no link, Market now falls back to today's figure", async () => {
    const prices = await samplePrices();
    const p = prices[JAG_PALACE.matchId];
    p.outcomes.away = { ...p.outcomes.away!, suspended: true, odds: null };
    const input = jagPalace();
    const [s] = applyFeedToSignals([input], prices);
    expect(s.outcomes.away.feed).toMatchObject({ suspended: true, odds: null, href: null, isBest: false });
    expect(s.outcomes.away.market_prob).toBe(input.outcomes.away.market_prob);
  });

  it("a match without a feed price is returned untouched (same object)", async () => {
    const other = { ...jagPalace(), match_id: MILAN_SUNDERLAND.matchId + "-x" };
    const out = applyFeedToSignals([other], await samplePrices());
    expect(out[0]).toBe(other);
  });
});

describe("priceMove ('Price moved' marker)", () => {
  it("flags the biggest move of at least 3pp since the prediction was logged", async () => {
    const p = (await samplePrices())[JAG_PALACE.matchId];
    // Logged at the kick-off-style prices 3.90 / 3.90 / 1.77 (Palace 54%) -> now 59%.
    const m = priceMove({ home: 3.9, draw: 3.9, away: 1.77 }, p)!;
    expect(m).toMatchObject({ selection: "away", from: 1.77, to: 1.64 });
    expect(m.pp).toBeGreaterThanOrEqual(3);
  });

  it("no marker under 3pp or without a full baseline", async () => {
    const p = (await samplePrices())[JAG_PALACE.matchId];
    expect(priceMove({ home: 4.7, draw: 3.95, away: 1.64 }, p)).toBeNull();
    expect(priceMove({ home: 3.9, away: 1.77 }, p)).toBeNull();
    expect(priceMove(null, p)).toBeNull();
  });
});

describe("withAffiliateOdds (server wrapper)", () => {
  const prev = process.env.FEATURE_AFFILIATE_LIVE_ODDS;
  beforeEach(() => { getDb.mockClear(); extraCollections = {}; });
  afterEach(() => { process.env.FEATURE_AFFILIATE_LIVE_ODDS = prev; });

  it("flag off: the exact same list, MongoDB never touched", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "false";
    const list = [jagPalace()];
    expect(await withAffiliateOdds(list)).toBe(list);
    expect(getDb).not.toHaveBeenCalled();
  });

  it("flag on: stale feed prices leave the list unchanged", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "true";
    const list = [jagPalace()];
    expect(await withAffiliateOdds(list, { now: FT_UPDATED + 16 * 60_000 })).toBe(list);
  });

  it("flag on: applies fresh prices and the price-moved marker from affiliate_odds_history", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "true";
    const frozenAt = new Date("2026-12-10T09:00:00Z");
    const at = (iso: string) => new Date(iso);
    extraCollections = {
      predictions: [{ matchId: JAG_PALACE.matchId, frozenAt }],
      affiliate_odds_history: [
        { affiliate: "virginbet", selectionId: "SBTS_2_4434100496", odds: 3.9, suspended: false, ts: at("2026-12-10T08:00:00Z") },
        { affiliate: "virginbet", selectionId: "SBTS_2_4434100497", odds: 3.9, suspended: false, ts: at("2026-12-10T08:00:00Z") },
        { affiliate: "virginbet", selectionId: "SBTS_2_4434100498", odds: 1.77, suspended: false, ts: at("2026-12-10T08:30:00Z") },
        // After frozenAt: ignored for the baseline.
        { affiliate: "virginbet", selectionId: "SBTS_2_4434100498", odds: 1.7, suspended: false, ts: at("2026-12-10T10:00:00Z") },
      ],
    };
    const [s] = await withAffiliateOdds([jagPalace()], { now: FT_UPDATED + 60_000 });
    expect(s.outcomes.away.feed?.odds).toBe(1.64);
    expect(s.priceMoved).toMatchObject({ selection: "away", from: 1.77, to: 1.64 });
  });

  it("flag on: no history -> prices applied, no marker", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "true";
    const [s] = await withAffiliateOdds([jagPalace()], { now: FT_UPDATED + 60_000 });
    expect(s.outcomes.away.market_prob).toBeCloseTo(0.585, 3);
    expect(s.priceMoved).toBeNull();
  });
});
