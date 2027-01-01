import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSampleDb } from "./helpers/fakeDb";
import { JAG_PALACE } from "./helpers/sampleStore";

vi.mock("next/cache", () => ({ unstable_cache: <T>(fn: T) => fn }));
vi.mock("@/lib/data", () => ({ getDb: vi.fn(async () => fakeSampleDb()) }));

const { NextRequest } = await import("next/server");
const matchRoute = await import("@/app/api/affiliate-odds/[matchId]/route");
const indexRoute = await import("@/app/api/affiliate-odds/route");
const affiliateOdds = await import("@/lib/affiliateOdds");

const FT_UPDATED = Date.parse("2026-12-10T13:33:48.315Z");
const BASE = "https://staging.edgeanalysts.com";

function getMatch(matchId: string, qs = "") {
  return matchRoute.GET(new NextRequest(`${BASE}/api/affiliate-odds/${encodeURIComponent(matchId)}${qs}`), {
    params: Promise.resolve({ matchId: encodeURIComponent(matchId) }),
  });
}

const saved = { flag: process.env.FEATURE_AFFILIATE_LIVE_ODDS, env: process.env.VERCEL_ENV };
beforeEach(() => {
  process.env.FEATURE_AFFILIATE_LIVE_ODDS = "true";
  process.env.VERCEL_ENV = "preview";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FT_UPDATED + 5 * 60_000);
});
afterEach(() => {
  vi.useRealTimers();
  process.env.FEATURE_AFFILIATE_LIVE_ODDS = saved.flag;
  process.env.VERCEL_ENV = saved.env;
});

describe("GET /api/affiliate-odds/[matchId]", () => {
  it("404 when the flag is off", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "false";
    expect((await getMatch(JAG_PALACE.matchId)).status).toBe(404);
  });

  it("returns fresh Full Time prices with /go deep links, all markets and kick-off prices", async () => {
    const res = await getMatch(JAG_PALACE.matchId);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, s-maxage=15, stale-while-revalidate=15");
    const body = await res.json();
    expect(body).toMatchObject({ linked: true, eventId: JAG_PALACE.eventId, affiliate: "virginbet" });
    expect(body.fullTime.fresh).toBe(true);
    // Feed-alive rule: confirmed at the feed's latest write (another sample market, 4s newer), price last changed at FT_UPDATED.
    expect(body.fullTime.ageSeconds).toBe(296);
    expect(body.fullTime.priceChangedAt).toBe(new Date(FT_UPDATED).toISOString());
    expect(body.feedAsOf).toBe(body.fullTime.updatedAt);
    const palace = body.fullTime.selections.find((s: { side: string }) => s.side === "away");
    expect(palace).toMatchObject({ odds: 1.64, selectionId: "SBTS_2_4434100498", suspended: false });
    expect(palace.goHref).toBe(
      `/go/virginbet?sel=SBTS_2_4434100498&event=${JAG_PALACE.eventId}&match=${JAG_PALACE.matchId}&mt=1001159858&odds=1.64&src=staging-check`,
    );
    expect(body.markets).toHaveLength(12);
    expect(body.kickoff.eventId).toBe(JAG_PALACE.eventId);
  });

  it("marks prices older than 15 minutes as not fresh (lists fall back)", async () => {
    vi.setSystemTime(FT_UPDATED + 20 * 60_000);
    const body = await (await getMatch(JAG_PALACE.matchId)).json();
    expect(body.fullTime.fresh).toBe(false);
  });

  it("unlinked match: linked false, no prices", async () => {
    const body = await (await getMatch("2026-12-20-PL-nobody-noone")).json();
    expect(body).toMatchObject({ linked: false, fullTime: null, markets: [], kickoff: null });
  });

  it("400 on an unknown affiliate", async () => {
    expect((await getMatch(JAG_PALACE.matchId, "?affiliate=betano")).status).toBe(400);
  });
});

describe("GET /api/affiliate-odds (index)", () => {
  it("404 when the flag is off, and always 404 in production", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "false";
    expect((await indexRoute.GET(new NextRequest(`${BASE}/api/affiliate-odds`))).status).toBe(404);
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "true";
    process.env.VERCEL_ENV = "production";
    expect((await indexRoute.GET(new NextRequest(`${BASE}/api/affiliate-odds`))).status).toBe(404);
  });

  it("lists linked events with check links and per-status counts", async () => {
    const spy = vi.spyOn(affiliateOdds, "listLinkedEvents").mockResolvedValue({
      counts: { auto: 1, review: 1 },
      events: [
        { matchId: JAG_PALACE.matchId, eventId: JAG_PALACE.eventId, eventName: "Jagiellonia - Palace", startTime: "2026-12-10T17:45:00.000Z", status: "auto", confidence: 100 },
        { matchId: null, eventId: "SBTE_2_9", eventName: "Unknown - Team", startTime: "2026-12-10T18:00:00.000Z", status: "review", confidence: 40 },
      ],
    });
    const body = await (await indexRoute.GET(new NextRequest(`${BASE}/api/affiliate-odds?hoursAhead=999`))).json();
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ hoursAhead: 36, hoursBack: 3 })); // out-of-range clamps to default
    expect(body.counts).toEqual({ auto: 1, review: 1 });
    expect(body.events[0]).toMatchObject({ usable: true, check: `/api/affiliate-odds/${JAG_PALACE.matchId}?affiliate=virginbet` });
    expect(body.events[1]).toMatchObject({ usable: false, check: null });
    spy.mockRestore();
  });
});
