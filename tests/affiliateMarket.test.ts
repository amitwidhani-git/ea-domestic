import { describe, expect, it } from "vitest";
import {
  FRESH_MS,
  freshOrNull,
  isBettable,
  isFresh,
  isUsableMapping,
  marketProbability,
  normaliseMarket,
  normaliseSelection,
  toIso,
  valueGapPp,
} from "@/lib/affiliateMarket";
import { loadKickoffPrices, loadLiveMarkets, loadMatchMarkets, resolveEventIds } from "@/lib/affiliateOddsCore";
import { KEPT_MARKET_TYPES, MARKET_TYPE, type RawEventMap } from "@/lib/affiliateTypes";
import { JAG_PALACE, MILAN_SUNDERLAND, loadSample, memoryStore } from "./helpers/sampleStore";

const pct = (p: number | null | undefined) => (p == null ? null : Math.round(p * 100));

describe("market probability vs odds", () => {
  it("uses the feed's margin-free probability, never 1/odds", async () => {
    const prices = (await loadLiveMarkets(memoryStore(), [JAG_PALACE.matchId], "virginbet")).get(JAG_PALACE.matchId)!;
    const palace = prices.outcomes.away!;
    expect(palace.odds).toBe(1.64);
    expect(marketProbability(palace)).toBeCloseTo(0.5852285, 6);
    expect(marketProbability(palace)).not.toBeCloseTo(1 / 1.64, 2); // 0.61 would include the margin
  });

  it("matches the brief: market 19% / 23% / 59%, Virgin Bet 4.70 / 3.95 / 1.64", async () => {
    const p = (await loadLiveMarkets(memoryStore(), [JAG_PALACE.matchId], "virginbet")).get(JAG_PALACE.matchId)!;
    expect([pct(p.outcomes.home!.probability), pct(p.outcomes.draw!.probability), pct(p.outcomes.away!.probability)]).toEqual([19, 23, 59]);
    expect([p.outcomes.home!.odds, p.outcomes.draw!.odds, p.outcomes.away!.odds]).toEqual([4.7, 3.95, 1.64]);
    expect(p.outcomes.away!.id).toBe("SBTS_2_4434100498");
    expect(p.outcomes.draw!.side).toBe("draw"); // TIE -> draw
  });

  it("value gap is EdgeIQ% − probability×100", () => {
    const sel = normaliseSelection({ id: "SBTS_1_1", name: "X", odds: 1.64, probability: 0.5852285, suspended: false, outcomeType: "AWAY", hcp: null });
    expect(Math.round(valueGapPp(0.9, sel)!)).toBe(31);
    expect(valueGapPp(null, sel)).toBeNull();
    expect(valueGapPp(0.5, { ...sel, probability: null })).toBeNull();
  });

  it("rejects out-of-range probabilities", () => {
    expect(normaliseSelection({ id: "a", name: "a", odds: 2, probability: 1.2, suspended: false, outcomeType: null, hcp: null }).probability).toBeNull();
  });
});

describe("suspended handling", () => {
  it("a suspended selection has no price, even if odds are present", () => {
    const s = normaliseSelection({ id: "SBTS_2_4434083103", name: "Under 4.5", odds: 1.01, probability: 0.95, suspended: true, outcomeType: "UNDER", hcp: 4.5 });
    expect(s.suspended).toBe(true);
    expect(s.odds).toBeNull();
    expect(isBettable(s)).toBe(false);
    expect(s.probability).toBeCloseTo(0.95); // probability is still informative
  });

  it("null odds count as suspended, never 0", () => {
    const s = normaliseSelection({ id: "a", name: "Under 3.5", odds: null, probability: 0.97, suspended: false, outcomeType: "UNDER", hcp: 3.5 });
    expect(s.suspended).toBe(true);
    expect(s.odds).toBeNull();
  });

  it("a suspended market suspends every selection", () => {
    const raw = loadSample().markets.find((m) => m.eventId === JAG_PALACE.eventId && m.marketType === MARKET_TYPE.FULL_TIME)!;
    const m = normaliseMarket({ ...raw, suspended: true })!;
    expect(m.selections.every((s) => s.suspended && s.odds === null)).toBe(true);
  });

  it("sample suspended selections come through suspended", async () => {
    const mm = (await loadMatchMarkets(memoryStore(), JAG_PALACE.matchId, "virginbet"))!;
    const totals = mm.markets.find((m) => m.marketType === MARKET_TYPE.TOTAL_GOALS)!;
    const over05 = totals.selections.find((s) => s.name === "Over 0.5")!;
    expect(over05.suspended).toBe(true);
    expect(over05.odds).toBeNull();
  });
});

describe("stale-price fallback", () => {
  const updatedAt = "2026-12-10T13:33:48.315Z";
  const t = Date.parse(updatedAt);

  it("fresh up to 15 minutes, stale after", () => {
    expect(isFresh(updatedAt, t + FRESH_MS)).toBe(true);
    expect(isFresh(updatedAt, t + FRESH_MS + 1)).toBe(false);
    expect(isFresh(null, t)).toBe(false);
    expect(isFresh("not a date", t)).toBe(false);
  });

  it("freshOrNull drops stale prices so the caller falls back to the existing source", () => {
    expect(freshOrNull({ updatedAt }, t + 60_000)).not.toBeNull();
    expect(freshOrNull({ updatedAt }, t + 16 * 60_000)).toBeNull();
    expect(freshOrNull(null, t)).toBeNull();
  });

  it("normalises BSON dates and offset strings to ISO", () => {
    expect(toIso(new Date("2026-12-10T13:33:48.315Z"))).toBe("2026-12-10T13:33:48.315Z");
    expect(toIso("2026-12-10T13:33:48.315526+00:00")).toBe("2026-12-10T13:33:48.315Z");
    expect(toIso("garbage")).toBeNull();
  });
});

describe("event map status filtering", () => {
  const row = (status: string, extra: Partial<RawEventMap> = {}): RawEventMap =>
    ({ affiliate: "virginbet", brand: "VB_UK", eventId: "SBTE_1", matchId: "m1", status, confidence: 90, ...extra });

  it("only auto and manual rows are usable", () => {
    expect(["auto", "manual", "review", "nomatch"].map((s) => isUsableMapping(row(s)))).toEqual([true, true, false, false]);
  });

  it("review / nomatch rows never link a match, even if the store returns them", async () => {
    const data = loadSample();
    data.maps = data.maps.map((m) => (m.eventId === JAG_PALACE.eventId ? { ...m, status: "review" } : m));
    const store = memoryStore(data);
    const live = await loadLiveMarkets(store, [JAG_PALACE.matchId, MILAN_SUNDERLAND.matchId], "virginbet");
    expect(live.has(JAG_PALACE.matchId)).toBe(false);
    expect(live.has(MILAN_SUNDERLAND.matchId)).toBe(true);
    expect(await loadKickoffPrices(store, JAG_PALACE.matchId, "virginbet")).toBeNull();
  });

  it("manual beats auto, then higher confidence", () => {
    const m = resolveEventIds([row("auto", { eventId: "A", confidence: 100 }), row("manual", { eventId: "M", confidence: 50 })], ["m1"]);
    expect(m.get("m1")).toBe("M");
    const c = resolveEventIds([row("auto", { eventId: "low", confidence: 60 }), row("auto", { eventId: "high", confidence: 95 })], ["m1"]);
    expect(c.get("m1")).toBe("high");
  });
});

describe("readers over the sample data", () => {
  it("batches the homepage list: one call per collection for many matches", async () => {
    const store = memoryStore();
    const live = await loadLiveMarkets(store, [JAG_PALACE.matchId, MILAN_SUNDERLAND.matchId, "unmapped-match"], "virginbet");
    expect([...live.keys()].sort()).toEqual([MILAN_SUNDERLAND.matchId, JAG_PALACE.matchId].sort());
    expect(store.calls).toEqual({ findMappings: 1, findMarkets: 1, findKickoffPrices: 0 });
  });

  it("match markets: all 12 kept types, in a fixed order", async () => {
    const mm = (await loadMatchMarkets(memoryStore(), JAG_PALACE.matchId, "virginbet"))!;
    expect(mm.eventId).toBe(JAG_PALACE.eventId);
    expect(mm.markets).toHaveLength(12);
    expect(mm.markets[0].marketType).toBe(MARKET_TYPE.FULL_TIME);
    const idx = mm.markets.map((m) => KEPT_MARKET_TYPES.indexOf(m.marketType));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
  });

  it("kick-off prices: 3.90 / 3.90 / 1.77 (22% / 23% / 54%), stamped with takenAt", async () => {
    const ko = (await loadKickoffPrices(memoryStore(), JAG_PALACE.matchId, "virginbet"))!;
    const ft = ko.markets.find((m) => m.marketType === MARKET_TYPE.FULL_TIME)!;
    const by = (side: string) => ft.selections.find((s) => s.side === side)!;
    expect([by("home").odds, by("draw").odds, by("away").odds]).toEqual([3.9, 3.9, 1.77]);
    expect([pct(by("home").probability), pct(by("draw").probability), pct(by("away").probability)]).toEqual([22, 23, 54]);
    expect(ko.takenAt).toBe("2026-12-10T17:45:29.049Z");
  });

  it("returns nothing for an unmapped match or another affiliate", async () => {
    expect(await loadMatchMarkets(memoryStore(), "unknown", "virginbet")).toBeNull();
    expect((await loadLiveMarkets(memoryStore(), [JAG_PALACE.matchId], "livescorebet")).size).toBe(0);
  });
});

describe("kick-off prices as the live feed writes them", () => {
  it("markets without their own affiliate field inherit the parent document's", async () => {
    const { normaliseKickoffPrices } = await import("@/lib/affiliateMarket");
    const { loadSample } = await import("./helpers/sampleStore");
    const raw = loadSample().kickoff[0];
    const stripped = { ...raw, affiliate: "lsbet_uk", markets: raw.markets.map(({ affiliate: _a, brand: _b, ...m }) => m) };
    const k = normaliseKickoffPrices(stripped)!;
    expect(k.affiliate).toBe("livescorebet");
    expect(k.markets.length).toBe(raw.markets.length);
    expect(k.markets.every((m) => m.affiliate === "livescorebet")).toBe(true);
  });
});
