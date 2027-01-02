import { mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { MatchDetail } from "@/lib/matchDetail";
import { buildMatchCard, matchCardMeta, matchCardPath } from "@/lib/matchCard";

const h = vi.hoisted(() => ({ detail: null as unknown }));
vi.mock("@/lib/matchDetail", () => ({ getMatchDetail: async () => h.detail }));
vi.mock("@/lib/data", () => ({ getDb: async () => ({ collection: () => ({ findOne: async () => ({ lambdas: { home: 1.6, away: 1.1 } }) }) }) }));

const team = (id: string, name: string) => ({ id, name, elo: null, league: "PL", apiFootballId: null, att: null, deff: null, coach: null, venue: null });
const form = (s: string) => [...s].map((result) => ({ matchId: "m", opponent: "o", homeOrAway: "H", goalsFor: 1, goalsAgainst: 0, result }));
function match(fixture = {}, prediction: object | null = {}): MatchDetail {
  return {
    fixture: { matchId: "2027-01-02-PL-home-away", league: "PL", kickoffUtc: "2027-01-02T15:00:00.000Z", status: "SCHEDULED", afStatus: null, score: null, penaltyScore: null, ...fixture },
    homeTeam: team("home", "Wolverhampton Wanderers"), awayTeam: team("away", "Beşiktaş Łódź"),
    prediction: prediction && { probs: { home: 0.52, draw: 0.24, away: 0.24 }, pick: "home", frozen_at: "2027-01-01T09:00:00.000Z", model_correct: null, ...prediction },
    homeForm: form("WWDLL"), awayForm: form("LDW"),
  } as unknown as MatchDetail;
}
const L = { home: 1.6, away: 1.1 };

describe("buildMatchCard", () => {
  it("before kick-off: pick, chances, goal figures, UK time and form oldest first", () => {
    const c = buildMatchCard(match(), L);
    expect(c).toMatchObject({ league: "Premier League", when: "Sat 2 Jan, 15:00", headline: "EdgeIQ picks Wolverhampton Wanderers to win", score: null, frozen: "Frozen before kick-off: 1 Jan, 09:00" });
    expect(c.outcomes!.map((o) => [o.chance, o.pick])).toEqual([["52%", true], ["24%", false], ["24%", false]]);
    expect(c.home.form.join("")).toBe("LLDWW");
    // Poisson(2.7) over 2.5 = 50.6%; BTTS = (1-e^-1.6)(1-e^-1.1) = 53.2%.
    expect(c.stats.map((s) => s.value)).toEqual(["51%", "53%", "1–1"]);
  });

  it("only says frozen before kick-off when it was", () => {
    expect(buildMatchCard(match({}, { frozen_at: "2027-01-02T15:00:01.000Z" }), L).frozen).toBeNull();
    expect(buildMatchCard(match({}, { frozen_at: null }), L).frozen).toBeNull();
  });

  it("leaves a live score off, as the saved image would go out of date", () => {
    expect(buildMatchCard(match({ status: "LIVE", score: { home: 1, away: 0 } }), L).score).toBeNull();
  });

  it("full time: says plainly whether EdgeIQ was right", () => {
    const ft = { status: "FINISHED", afStatus: "FT", score: { home: 0, away: 2 } };
    const wrong = buildMatchCard(match(ft, { model_correct: false }), L);
    expect(wrong).toMatchObject({ headline: "EdgeIQ got it wrong with Wolverhampton Wanderers", score: { home: 0, away: 2, note: "Full time" }, stats: [] });
    expect(buildMatchCard(match(ft, { model_correct: true }), L).headline).toMatch(/got it right/);
    expect(buildMatchCard(match(ft), L).headline).toBe("EdgeIQ picked Wolverhampton Wanderers");
  });

  it("works with no prediction and for postponed matches", () => {
    expect(buildMatchCard(match({}, null), L)).toMatchObject({ outcomes: null, frozen: null, stats: [], headline: "No EdgeIQ prediction yet" });
    expect(buildMatchCard(match({ afStatus: "PST" }), L)).toMatchObject({ when: "Postponed", stats: [] });
  });
});

describe("match card address", () => {
  it("changes at full time and when the pick is settled", () => {
    const ft = { status: "FINISHED", score: { home: 0, away: 2 } };
    const paths = [match(), match({}, null), match(ft), match(ft, { model_correct: false })].map((d) => matchCardPath(d, "post"));
    expect(new Set(paths).size).toBe(4);
    expect(matchCardMeta(match()).url).toMatch(/^\/matches\/2027-01-02-PL-home-away\/card\?size=preview&v=/);
  });
});

describe("card image", () => {
  const ft = { status: "FINISHED", afStatus: "FT", score: { home: 0, away: 2 } };
  it.each([["pre", match()], ["ft", match(ft, { model_correct: false })], ["none", match({}, null)]] as const)("draws the %s card in both sizes", async (name, detail) => {
    h.detail = detail;
    const { GET } = await import("@/app/matches/[matchId]/card/route");
    for (const [size, w, ht] of [["post", 1080, 1350], ["preview", 1200, 630]] as const) {
      const r = await GET(new Request(`http://x/card?size=${size}`), { params: Promise.resolve({ matchId: "m" }) });
      const png = Buffer.from(await r.arrayBuffer());
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([w, ht]);
      expect(r.headers.get("cache-control")).toContain("max-age=300");
      if (process.env.CARD_OUT) { mkdirSync(process.env.CARD_OUT, { recursive: true }); writeFileSync(`${process.env.CARD_OUT}/${name}-${size}.png`, png); }
    }
  });

  it("answers 404 for an unknown match", async () => {
    h.detail = null;
    const { GET } = await import("@/app/matches/[matchId]/card/route");
    expect((await GET(new Request("http://x/card"), { params: Promise.resolve({ matchId: "m" }) })).status).toBe(404);
  });
});
