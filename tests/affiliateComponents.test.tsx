/**
 * Server-rendered markup checks for the feed UI (no browser needed): the brief's
 * "done means" figures, link attributes, suspended handling, and flag-off output.
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { JAG_PALACE, memoryStore } from "./helpers/sampleStore";
import { loadKickoffPrices, loadLiveMarkets, loadMatchMarkets } from "@/lib/affiliateOddsCore";
import { applyFeedToSignals } from "@/lib/affiliateSignals";
import { MARKET_TYPE } from "@/lib/affiliateTypes";
import type { EvOutcome, EvSignal } from "@/lib/types";

vi.mock("@/lib/useBackFrom", () => ({ useBackFrom: () => "%2F" }));

const { default: KickoffMarketCard } = await import("@/components/KickoffMarketCard");
const { default: MoreMarkets } = await import("@/components/MoreMarkets");
const { default: ValueSignalCard } = await import("@/components/ValueSignalCard");
const { BestOddsPanel, MatchOddsTable } = await import("@/components/MatchMarket");

const names = { home: "Jagiellonia", draw: "Draw", away: "Crystal Palace" };
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

function outcome(selection: EvOutcome["selection"], model: number, bestPrice: number): EvOutcome {
  return { selection, model_prob: model, market_prob: 1 / bestPrice, ev: model * bestPrice - 1, best_price: bestPrice, best_bookmaker: "bet365", cta: null };
}
function jagPalace(): EvSignal {
  const outcomes = { home: outcome("home", 0.04, 4.5), draw: outcome("draw", 0.065, 3.8), away: outcome("away", 0.895, 1.6) };
  return {
    match_id: JAG_PALACE.matchId, league: "UEL" as EvSignal["league"], season: "2026", created_at: "2026-12-10T09:00:00Z",
    home_team: "Jagiellonia", away_team: "Crystal Palace", kickoff_utc: "2026-12-10T17:45:00Z",
    home_team_id: "jag", away_team_id: "cry", home_api_football_id: null, away_api_football_id: null,
    model: outcomes.away, bestValue: outcomes.away, sameAsModel: true, outcomes, hasValue: true,
  };
}

describe("homepage card", () => {
  it("flag on: 19 / 23 / 59%, Virgin Bet deep links with sponsored nofollow noopener, +31pp, Ad·18+", async () => {
    const prices = Object.fromEntries(await loadLiveMarkets(memoryStore(), [JAG_PALACE.matchId], "virginbet"));
    const [s] = applyFeedToSignals([jagPalace()], prices);
    const html = renderToStaticMarkup(<ValueSignalCard signal={s} oddsFmt="dec" flat />);
    const t = text(html);
    expect(t).toContain("19%");
    expect(t).toContain("23%");
    expect(t).toContain("59%");
    expect(t).toContain("+31pp");
    expect(t).toContain("4.70");
    expect(t).toContain("3.95");
    expect(t).toContain("1.64");
    expect(t).toContain("Ad·18+");
    expect(html).toContain('href="/go/virginbet?sel=SBTS_2_4434100498&amp;event=SBTE_2_1028946564');
    expect(html).toMatch(/rel="sponsored nofollow noopener" target="_blank"[^>]*href="\/go\/virginbet\?sel=|href="\/go\/virginbet\?sel=[^"]*" rel="sponsored nofollow noopener" target="_blank"/);
  });

  it("flag off (no feed data): no feed markup at all", () => {
    const html = renderToStaticMarkup(<ValueSignalCard signal={jagPalace()} oddsFmt="dec" flat />);
    expect(html).not.toContain("Ad·18+");
    expect(html).not.toContain("?sel=");
    expect(html).not.toContain("Market now: Virgin Bet");
  });
});

describe("match page", () => {
  it("Market at kick-off: 3.90 / 3.90 / 1.77 (22% / 23% / 54%), result marker from the match", async () => {
    const kickoff = (await loadKickoffPrices(memoryStore(), JAG_PALACE.matchId, "virginbet"))!;
    const t = text(renderToStaticMarkup(<KickoffMarketCard kickoff={kickoff} names={names} result="away" edgeiq={null} />));
    expect(t).toMatch(/Jagiellonia 3\.90 22%/);
    expect(t).toMatch(/Draw 3\.90 23%/);
    expect(t).toMatch(/Crystal Palace 1\.77 54% ✓/);
  });

  it("More markets: every bettable selection is a deep link; suspended ones are disabled", async () => {
    const all = (await loadMatchMarkets(memoryStore(), JAG_PALACE.matchId, "virginbet"))!.markets;
    const tg = all.filter((m) => m.marketType === MARKET_TYPE.TOTAL_GOALS);
    const html = renderToStaticMarkup(
      <MoreMarkets markets={tg} affiliate="virginbet" matchId={JAG_PALACE.matchId} league="UEL" model={{ probs: null, lambdas: { home: 1, away: 1.5 } }} />,
    );
    const bettable = tg[0].selections.filter((s) => !s.suspended).length;
    expect(html.match(/href="\/go\/virginbet\?sel=SBTS_/g)?.length).toBe(bettable);
    expect(html).toContain("src=match-more-markets");
    expect(text(html)).toContain("Suspended"); // "Over 0.5" has null odds in the sample
    expect(text(html)).toContain("EdgeIQ");
  });

  it("Match odds + Best odds: Virgin Bet button / Go to row only when feed data is passed", async () => {
    const ft = (await loadMatchMarkets(memoryStore(), JAG_PALACE.matchId, "virginbet"))!.markets.find((m) => m.marketType === MARKET_TYPE.FULL_TIME)!;
    const feed = { affiliate: "virginbet" as const, market: ft };
    const common = { phase: "PRE" as const, names, edgeiq: { home: 0.04, draw: 0.065, away: 0.895 }, kickoff: null, now: { home: 0.188, draw: 0.227, away: 0.585 },
      result: null, valueSignal: null, rows: [], selected: "away" as const, onSelect: () => {}, matchId: JAG_PALACE.matchId, league: "UEL" };
    const on = renderToStaticMarkup(<MatchOddsTable {...common} feed={feed} />);
    expect(on).toContain("src=match-odds");
    expect(text(on)).toContain("Virgin Bet");
    const off = renderToStaticMarkup(<MatchOddsTable {...common} />);
    expect(off).not.toContain("?sel=");

    const best = renderToStaticMarkup(<BestOddsPanel names={names} phase="PRE" rows={[]} matchId={JAG_PALACE.matchId} league="UEL" feed={feed} />);
    expect(text(best)).toContain("Go to Virgin Bet");
    expect(best).toContain("src=match-best-odds");
    const bestOff = renderToStaticMarkup(<BestOddsPanel names={names} phase="PRE" rows={[]} matchId={JAG_PALACE.matchId} league="UEL" />);
    expect(text(bestOff)).toContain("Odds unavailable");
  });
});
