/**
 * Minimal in-memory stand-in for a MongoDB Db over the affiliate sample data.
 * Supports the equality and $in filters lib/affiliateOdds uses.
 */
import { loadSample } from "./sampleStore";

type Doc = Record<string, unknown>;

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([k, v]) =>
    v && typeof v === "object" && "$in" in (v as object) ? (v as { $in: unknown[] }).$in.includes(doc[k]) : doc[k] === v);
}

export function fakeSampleDb() {
  const s = loadSample();
  const collections: Record<string, Doc[]> = {
    affiliate_event_map: s.maps as unknown as Doc[],
    affiliate_markets: s.markets as unknown as Doc[],
    affiliate_kickoff_prices: s.kickoff as unknown as Doc[],
  };
  return {
    collection: (name: string) => ({
      find: (filter: Doc) => ({ toArray: async () => (collections[name] ?? []).filter((d) => matches(d, filter)) }),
    }),
  };
}
