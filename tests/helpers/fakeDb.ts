/**
 * Minimal in-memory stand-in for a MongoDB Db over the affiliate sample data.
 * Supports what lib/affiliateOdds uses: equality, $in, $lte/$gte (same-type
 * values only, like MongoDB), $or, and find().sort().limit().toArray().
 */
import { loadSample } from "./sampleStore";

type Doc = Record<string, unknown>;

const cmpValue = (v: unknown) => (v instanceof Date ? v.getTime() : v);
const sameType = (a: unknown, b: unknown) => (a instanceof Date) === (b instanceof Date) && typeof a === typeof b;

function fieldMatches(value: unknown, cond: unknown): boolean {
  if (cond && typeof cond === "object" && !(cond instanceof Date) && !Array.isArray(cond)) {
    return Object.entries(cond as Doc).every(([op, arg]) => {
      switch (op) {
        case "$in": return (arg as unknown[]).includes(value);
        case "$lte": return sameType(value, arg) && (cmpValue(value) as number) <= (cmpValue(arg) as number);
        case "$gte": return sameType(value, arg) && (cmpValue(value) as number) >= (cmpValue(arg) as number);
        default: throw new Error(`fakeDb: unsupported operator ${op}`);
      }
    });
  }
  return value === cond;
}

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([k, v]) =>
    k === "$or" ? (v as Doc[]).some((f) => matches(doc, f)) : fieldMatches(doc[k], v));
}

export function fakeSampleDb(extra: Record<string, Doc[]> = {}) {
  const s = loadSample();
  const collections: Record<string, Doc[]> = {
    affiliate_event_map: s.maps as unknown as Doc[],
    affiliate_markets: s.markets as unknown as Doc[],
    affiliate_kickoff_prices: s.kickoff as unknown as Doc[],
    ...extra,
  };
  return {
    collection: (name: string) => ({
      find: (filter: Doc) => {
        let rows = (collections[name] ?? []).filter((d) => matches(d, filter));
        const cursor = {
          sort(spec: Record<string, 1 | -1>) {
            const [[key, dir]] = Object.entries(spec);
            rows = [...rows].sort((a, b) => ((cmpValue(a[key]) as number) < (cmpValue(b[key]) as number) ? -dir : dir));
            return cursor;
          },
          limit(n: number) { rows = rows.slice(0, n); return cursor; },
          toArray: async () => rows,
        };
        return cursor;
      },
      // Only the heartbeat pipeline: [{$match}, {$group: {_id: null, t: {$max: {$toDate: "$field"}}}}].
      aggregate: (pipeline: Doc[]) => {
        const match = (pipeline[0]?.$match ?? {}) as Doc;
        const field = String((((pipeline[1]?.$group as Doc)?.t as Doc)?.$max as Doc)?.$toDate ?? "").replace(/^\$/, "");
        const ts = (collections[name] ?? []).filter((d) => matches(d, match))
          .map((d) => new Date(d[field] as string | Date).getTime()).filter(Number.isFinite);
        return { toArray: async () => (ts.length ? [{ _id: null, t: new Date(Math.max(...ts)) }] : []) };
      },
    }),
  };
}
