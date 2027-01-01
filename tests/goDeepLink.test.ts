import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Run after() callbacks immediately (there is no request scope in tests).
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => { void fn(); } }));

const recordAffiliateClick = vi.fn(async () => {});
vi.mock("@/lib/affiliateClicks", async (orig) => ({ ...(await orig<typeof import("@/lib/affiliateClicks")>()), recordAffiliateClick }));
vi.mock("@/lib/data", () => ({ getDb: vi.fn() })); // affiliateClicks imports it; never reached here

const recordClick = vi.fn(async () => {});
vi.mock("@/lib/clicks", () => ({ recordClick }));

const AFFILIATE_HREF: Record<string, string> = {
  virginbet: "https://wl-uk.virginbet.com/C.ashx?btag=existing",
  livescorebet: "https://www.livescorebet.com/uk/promo?btag=existing",
  betano: "https://www.betano.co.uk/?btag=existing",
};
vi.mock("@/lib/affiliates", () => ({
  getAffiliateForBookmaker: vi.fn(async (b: string) => (AFFILIATE_HREF[b] ? { id: b, href: AFFILIATE_HREF[b] } : null)),
}));

const { GET } = await import("@/app/go/[bookmaker]/route");
const { buildBetSlipUrl, goHref, isValidSelectionId } = await import("@/lib/affiliateDeepLink");
const { buildAffiliateClick, hashUserAgent } = await import("@/lib/affiliateClicks");
const { NextRequest } = await import("next/server");

const SEL = "SBTS_2_4434100498";
const QS = `sel=${SEL}&event=SBTE_2_1028946564&match=2026-12-10-UEL-jagiellonia-crystal-palace&mt=1001159858&odds=1.64&src=home-best-odds`;

function call(bookmaker: string, qs = "") {
  const req = new NextRequest(`https://www.edgeanalysts.com/go/${bookmaker}${qs ? `?${qs}` : ""}`, {
    headers: { referer: "https://www.edgeanalysts.com/", "user-agent": "Mozilla/5.0 test" },
  });
  return GET(req, { params: Promise.resolve({ bookmaker }) });
}

const CASES = [
  { affiliate: "virginbet", base: "https://www.virginbet.com/dl/addtobetslip", btagEnv: "VIRGINBET_BTAG", stakeEnv: "VIRGINBET_PREFILL_STAKE", btag: "a_vb_tag" },
  { affiliate: "livescorebet", base: "https://www.livescorebet.com/uk/dl/addtobetslip", btagEnv: "LIVESCOREBET_BTAG", stakeEnv: "LIVESCOREBET_PREFILL_STAKE", btag: "a_lsb_tag" },
] as const;

const ENV_KEYS = ["FEATURE_AFFILIATE_LIVE_ODDS", "VIRGINBET_BTAG", "LIVESCOREBET_BTAG", "VIRGINBET_PREFILL_STAKE", "LIVESCOREBET_PREFILL_STAKE"];
let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.FEATURE_AFFILIATE_LIVE_ODDS = "true";
  process.env.VIRGINBET_BTAG = "a_vb_tag";
  process.env.LIVESCOREBET_BTAG = "a_lsb_tag";
  recordAffiliateClick.mockClear();
  recordClick.mockClear();
});
afterEach(() => {
  for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

describe.each(CASES)("/go/$affiliate deep link", ({ affiliate, base, stakeEnv, btagEnv, btag }) => {
  it("valid selection id -> 302 to the exact bet-slip URL with btag", async () => {
    const res = await call(affiliate, QS);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${base}?selectionIds=${SEL}&betType=single&btag=${btag}`);
  });

  it("adds stake only when the prefill env var is set", async () => {
    process.env[stakeEnv] = "5";
    expect((await call(affiliate, QS)).headers.get("location")).toBe(`${base}?selectionIds=${SEL}&betType=single&btag=${btag}&stake=5`);
    process.env[stakeEnv] = "not-a-number";
    expect((await call(affiliate, QS)).headers.get("location")).not.toContain("stake=");
  });

  it("logs the click exactly once, with no personal data", async () => {
    await call(affiliate, QS);
    expect(recordAffiliateClick).toHaveBeenCalledTimes(1);
    expect(recordClick).not.toHaveBeenCalled();
    const click = (recordAffiliateClick.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(click).toMatchObject({
      affiliate,
      selectionId: SEL,
      eventId: "SBTE_2_1028946564",
      matchId: "2026-12-10-UEL-jagiellonia-crystal-palace",
      marketType: "1001159858",
      odds: 1.64,
      src: "home-best-odds",
      referer: "https://www.edgeanalysts.com/",
    });
    expect(click.uaHash).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(click)).not.toContain("Mozilla");
    expect(Object.keys(click)).not.toContain("ip");
  });

  it.each([
    "https://evil.example.com",
    "SBTS_2_abc",
    "sbts_2_1",
    "SBTS_2_1&btag=x",
    "SBTS_2_1/../x",
    "",
  ])("invalid selection id %j -> 400, nothing logged", async (bad) => {
    const res = await call(affiliate, `sel=${encodeURIComponent(bad)}`);
    expect(res.status).toBe(400);
    expect(res.headers.get("location")).toBeNull();
    expect(recordAffiliateClick).not.toHaveBeenCalled();
  });

  it("no sel -> unchanged: existing affiliate redirect and existing click log", async () => {
    const res = await call(affiliate);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(AFFILIATE_HREF[affiliate]);
    expect(recordClick).toHaveBeenCalledTimes(1);
    expect(recordAffiliateClick).not.toHaveBeenCalled();
  });

  it("flag off -> unchanged, even with sel (and no 400)", async () => {
    process.env.FEATURE_AFFILIATE_LIVE_ODDS = "false";
    const res = await call(affiliate, "sel=not-valid");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(AFFILIATE_HREF[affiliate]);
    expect(recordAffiliateClick).not.toHaveBeenCalled();
  });

  it("no btag configured -> falls back to the existing affiliate link, never a tagless slip", async () => {
    delete process.env[btagEnv];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await call(affiliate, QS);
    expect(res.headers.get("location")).toBe(AFFILIATE_HREF[affiliate]);
    expect(recordAffiliateClick).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("other bookmakers", () => {
  it("sel is ignored for non deep-link bookmakers (unchanged redirect)", async () => {
    const res = await call("betano", `sel=${SEL}`);
    expect(res.headers.get("location")).toBe(AFFILIATE_HREF.betano);
    expect(recordAffiliateClick).not.toHaveBeenCalled();
    expect(recordClick).toHaveBeenCalledTimes(1);
  });

  it("unknown bookmaker still redirects home", async () => {
    const res = await call("nope", `sel=${SEL}`);
    expect(res.headers.get("location")).toBe("https://www.edgeanalysts.com/");
  });
});

describe("helpers", () => {
  it("brief's done-means link for the Palace button", () => {
    expect(buildBetSlipUrl("virginbet", SEL, { VIRGINBET_BTAG: "<BTAG>" })).toBe(
      "https://www.virginbet.com/dl/addtobetslip?selectionIds=SBTS_2_4434100498&betType=single&btag=%3CBTAG%3E",
    );
  });

  it("buildBetSlipUrl refuses unknown affiliates and bad ids", () => {
    expect(buildBetSlipUrl("betano", SEL, { VIRGINBET_BTAG: "x" })).toBeNull();
    expect(buildBetSlipUrl("virginbet", "x", { VIRGINBET_BTAG: "x" })).toBeNull();
    expect(isValidSelectionId(`SBTS_1_${"9".repeat(80)}`)).toBe(false);
  });

  it("goHref builds the site's own redirect with every tracking param", () => {
    expect(goHref("livescorebet", { sel: SEL, event: "SBTE_2_1", match: "m-1", mt: "1001159858", odds: 1.64, src: "match-odds" }))
      .toBe(`/go/livescorebet?sel=${SEL}&event=SBTE_2_1&match=m-1&mt=1001159858&odds=1.64&src=match-odds`);
  });

  it("click builder drops malformed params to null and accepts accented match ids", () => {
    const q = new URLSearchParams({ event: "javascript:alert(1)", match: "2026-11-28-BL1-1-fc-köln-sv-elversberg", mt: "abc", odds: "0.5", src: "<script>" });
    const c = buildAffiliateClick("virginbet", SEL, q, { referer: null, userAgent: null });
    expect(c).toMatchObject({ eventId: null, matchId: "2026-11-28-BL1-1-fc-köln-sv-elversberg", marketType: null, odds: null, src: null, uaHash: null });
  });

  it("UA hash is salted and stable", () => {
    expect(hashUserAgent("ua", "s1")).toBe(hashUserAgent("ua", "s1"));
    expect(hashUserAgent("ua", "s1")).not.toBe(hashUserAgent("ua", "s2"));
  });
});
