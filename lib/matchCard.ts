/**
 * What the shareable match card says (client-safe, no drawing). The image is
 * drawn in components/match/MatchCardImage and served by
 * app/matches/[matchId]/card. No bookmaker prices or offers belong on it.
 */
import { LEAGUES } from "./leagues";
import { pct } from "./marketDisplay";
import type { MatchDetail } from "./matchDetail";
import type { Lambdas } from "./modelMarkets";
import { scoreGrid } from "./statsPackCore";

type Outcome = "home" | "draw" | "away";
type CardTeam = { name: string; crestId: number | null; form: ("W" | "D" | "L")[] };

export interface MatchCard {
  league: string;
  /** "Sat 2 Jan, 15:00" in UK time, or why the match is off. */
  when: string;
  home: CardTeam;
  away: CardTeam;
  /** Final score, full time only; a live score would be out of date as soon as the image is saved. */
  score: { home: number; away: number; note: string } | null;
  outcomes: { key: Outcome; label: string; chance: string; share: number; pick: boolean }[] | null;
  headline: string;
  /** Goal figures from EdgeIQ's goal rates, before full time only. */
  stats: { label: string; value: string }[];
  /** "Frozen before kick-off: 1 Jan, 09:00"; null unless the stored time really is before it. */
  frozen: string | null;
}

const OFF: Record<string, string> = { PST: "Postponed", CANC: "Cancelled", ABD: "Abandoned", SUSP: "Suspended", INT: "Interrupted", AWD: "Awarded", WO: "Walkover" };

const uk = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false, day: "numeric", month: "short", ...opts })
    .formatToParts(new Date(iso)).reduce<Record<string, string>>((o, p) => ({ ...o, [p.type]: p.value }), {});

function goalStats(l: Lambdas): MatchCard["stats"] {
  const grid = scoreGrid(l), sum = (f: (h: number, a: number) => boolean) => grid.reduce((s, [h, a, p]) => (f(h, a) ? s + p : s), 0);
  const [h, a] = grid.reduce((best, s) => (s[2] > best[2] ? s : best));
  return [
    { label: "Over 2.5 goals", value: pct(sum((x, y) => x + y > 2)) },
    { label: "Both teams to score", value: pct(sum((x, y) => x > 0 && y > 0)) },
    { label: "Most likely score", value: `${h}–${a}` },
  ];
}

export function buildMatchCard(d: MatchDetail, lambdas: Lambdas | null): MatchCard {
  const { fixture: f, prediction } = d;
  const off = OFF[f.afStatus ?? ""];
  const names: Record<Outcome, string> = { home: d.homeTeam.name, draw: "Draw", away: d.awayTeam.name };
  const final = !off && f.status === "FINISHED" && f.score?.home != null && f.score?.away != null ? f.score : null;
  const pens = f.penaltyScore;
  const probs = prediction?.probs ?? null, pick = prediction?.pick ?? null;

  let when = off ?? "";
  if (!off && f.kickoffUtc) {
    const p = uk(f.kickoffUtc, { weekday: "short" });
    when = `${p.weekday} ${p.day} ${p.month}${final ? "" : `, ${p.hour}:${p.minute}`}`;
  }

  const picked = pick === "draw" ? "the draw" : pick ? names[pick] : "";
  const headline = !probs || !pick ? (final ? "Full time" : "No EdgeIQ prediction yet")
    : final && prediction?.model_correct === true ? `EdgeIQ got it right with ${picked}`
    : final && prediction?.model_correct === false ? `EdgeIQ got it wrong with ${picked}`
    : final ? `EdgeIQ picked ${picked}`
    : pick === "draw" ? "EdgeIQ picks the draw" : `EdgeIQ picks ${picked} to win`;

  let frozen: string | null = null;
  if (probs && prediction?.frozen_at && f.kickoffUtc && Date.parse(prediction.frozen_at) < Date.parse(f.kickoffUtc)) {
    const p = uk(prediction.frozen_at, {});
    frozen = `Frozen before kick-off: ${p.day} ${p.month}, ${p.hour}:${p.minute}`;
  }

  const team = (t: MatchDetail["homeTeam"], form: MatchDetail["homeForm"]): CardTeam =>
    // Stored newest first; the card reads left to right, oldest first.
    ({ name: t.name, crestId: t.apiFootballId, form: form.map((r) => r.result).reverse() });

  return {
    league: (f.league && LEAGUES[f.league as keyof typeof LEAGUES]?.name) || f.league || "",
    when,
    home: team(d.homeTeam, d.homeForm),
    away: team(d.awayTeam, d.awayForm),
    score: final ? { ...final, note: pens ? `${pens.home}–${pens.away} on penalties` : f.afStatus === "AET" ? "After extra time" : "Full time" } : null,
    outcomes: probs ? (["home", "draw", "away"] as const).map((k) => ({ key: k, label: names[k], chance: pct(probs[k]), share: probs[k], pick: k === pick })) : null,
    headline,
    stats: !final && !off && probs && lambdas ? goalStats(lambdas) : [],
    frozen,
  };
}

export type CardSize = "post" | "preview";

/**
 * Site-relative address of the card. `v` changes when the card's content does (prediction
 * logged, full time, pick settled), so social sites and caches fetch the new one.
 */
export function matchCardPath(d: MatchDetail, size: CardSize): string {
  const { fixture: f, prediction: p } = d;
  const v = [f.status === "FINISHED" ? `ft${f.score?.home ?? ""}-${f.score?.away ?? ""}` : f.afStatus && f.afStatus in OFF ? f.afStatus : "pre",
    p?.probs ? Math.round(p.probs.home * 1000) : "none", p?.model_correct == null ? "" : p.model_correct ? "y" : "n"].filter((x) => x !== "").join("_");
  return `/matches/${encodeURIComponent(f.matchId)}/card?size=${size}&v=${v}`;
}

/** og:image / twitter:image entry for the match page. */
export function matchCardMeta(d: MatchDetail) {
  const p = d.prediction?.probs, home = d.homeTeam.name, away = d.awayTeam.name;
  return {
    url: matchCardPath(d, "preview"), width: 1200, height: 630,
    alt: `${home} v ${away}${p ? `. EdgeIQ: ${home} ${pct(p.home)}, draw ${pct(p.draw)}, ${away} ${pct(p.away)}` : ""}`,
  };
}
