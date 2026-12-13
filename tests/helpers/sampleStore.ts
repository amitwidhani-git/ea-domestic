/**
 * In-memory AffiliateStore over docs/affiliate-odds/affiliate-sample-data.json,
 * with the placeholder matchIds replaced by the real matches._id values.
 */
import sample from "../../docs/affiliate-odds/affiliate-sample-data.json";
import type { AffiliateStore } from "@/lib/affiliateOddsCore";
import type { RawEventMap, RawKickoffPrices, RawMarket } from "@/lib/affiliateTypes";

export const JAG_PALACE = { matchId: "2026-12-10-UEL-jagiellonia-crystal-palace", eventId: "SBTE_2_1028946564" };
export const MILAN_SUNDERLAND = { matchId: "2026-12-10-UEL-ac-milan-sunderland", eventId: "SBTE_2_1028946547" };

const REAL_MATCH_ID: Record<string, string> = {
  [JAG_PALACE.eventId]: JAG_PALACE.matchId,
  [MILAN_SUNDERLAND.eventId]: MILAN_SUNDERLAND.matchId,
};

export interface SampleData {
  maps: RawEventMap[];
  markets: RawMarket[];
  kickoff: RawKickoffPrices[];
}

/** Fresh deep copy each call, so tests can mutate freely. */
export function loadSample(): SampleData {
  const s = JSON.parse(JSON.stringify(sample)) as {
    affiliate_event_map: RawEventMap[];
    affiliate_markets: RawMarket[];
    affiliate_kickoff_prices: RawKickoffPrices[];
  };
  return {
    maps: s.affiliate_event_map.map((m) => ({ ...m, matchId: REAL_MATCH_ID[m.eventId] ?? m.matchId })),
    markets: s.affiliate_markets,
    kickoff: s.affiliate_kickoff_prices,
  };
}

/** Store that filters like the Mongo implementation except for map status (the core must filter that itself). */
export function memoryStore(data: SampleData = loadSample()): AffiliateStore & { calls: Record<string, number> } {
  const calls = { findMappings: 0, findMarkets: 0, findKickoffPrices: 0 };
  return {
    calls,
    async findMappings(matchIds, affiliate) {
      calls.findMappings++;
      return data.maps.filter((m) => m.affiliate === affiliate && matchIds.includes(m.matchId));
    },
    async findMarkets(eventIds, affiliate, marketTypes) {
      calls.findMarkets++;
      return data.markets.filter((m) => m.affiliate === affiliate && eventIds.includes(m.eventId) && marketTypes.includes(m.marketType));
    },
    async findKickoffPrices(eventIds, affiliate) {
      calls.findKickoffPrices++;
      return data.kickoff.filter((k) => k.affiliate === affiliate && eventIds.includes(k.eventId));
    },
  };
}
