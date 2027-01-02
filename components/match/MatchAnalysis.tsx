"use client";
import Link from "next/link";
import { useState } from "react";
import type { Analysis, DayRow, Outcome } from "@/lib/matchReports/types";
import styles from "./MatchAnalysis.module.css";

/** A chart's title: a heading on its own, a small label when it sits inside an article section. */
function ChartTitle({ inline, children }: { inline: boolean; children: React.ReactNode }) {
  return inline
    ? <p className="font-body text-xs font-medium text-muted">{children}</p>
    : <h3 className="font-body text-[15px] font-semibold leading-tight text-ink">{children}</h3>;
}

/** The market chart's colours (components/MatchMarket LINE_VAR): home blue, draw grey, away orange. */
const TEAM_COLOR: Record<Outcome, string> = { home: "var(--info)", draw: "var(--muted)", away: "var(--warn)" };

const OUTCOME_LABEL = (home: string, away: string, o: Outcome) => (o === "draw" ? "The draw" : o === "home" ? `${home} win` : `${away} win`);

/** EdgeIQ vs the market vs what average finishing from the xG would give, for the result that actually happened.
 *  Doubles as the lead chart for both the "close" lead (edge vs market gap) and "chances" lead (the xG row). */
export function ResultComparisonChart({ analysis, inline = false }: { analysis: Analysis; inline?: boolean }) {
  const { home, away, result, edge, market, chances } = analysis;
  // Inline (report pilot): every bar in the result's colour from the market chart; EdgeIQ faded,
  // as EdgeIQ's lines are there (dashed, lighter). Otherwise the original per-source colours.
  const c = TEAM_COLOR[result];
  const rows: { label: string; value: number; color: string; opacity?: number }[] = inline ? [
    { label: "EdgeIQ", value: edge[result], color: c, opacity: 0.55 },
    { label: "Market", value: market[result], color: c },
    ...(chances ? [{ label: "Chances (xG)", value: chances[result], color: c }] : []),
  ] : [
    { label: "EdgeIQ", value: edge[result], color: "var(--ea-model)" },
    { label: "Market", value: market[result], color: "var(--ea-market)" },
    ...(chances ? [{ label: "Chances (xG)", value: chances[result], color: "var(--ea-signal)" }] : []),
  ];
  return (
    <div className="space-y-3">
      <ChartTitle inline={inline}>{OUTCOME_LABEL(home, away, result)}: what each view gave it</ChartTitle>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[88px_1fr_40px] items-center gap-2 font-data text-xs">
            <span className="text-muted">{r.label}</span>
            <span className="flex h-2 overflow-hidden rounded-full bg-line/30" aria-hidden="true">
              <span className="h-full rounded-full transition-[width] duration-700" style={{ width: `${r.value}%`, background: r.color, opacity: r.opacity }} />
            </span>
            <b className="text-right font-semibold" style={{ color: inline ? "var(--ink)" : r.color }}>{r.value}%</b>
          </div>
        ))}
      </div>
    </div>
  );
}

/** How the pick's live win probability moved across the match, one point per step in the chain. */
export function ProbabilityTimeline({ analysis, inline = false }: { analysis: Analysis; inline?: boolean }) {
  const { steps, pick, home, away } = analysis;
  if (steps.length === 0) return null;
  const values = [steps[0].from[pick], ...steps.map((s) => s.to[pick])];
  const labels = ["Kick-off", ...steps.map((s) => s.label)];
  // Inside an article section the scale fits the values (no empty band below a line that stays
  // high) and the chart is shorter; a caption carries the start and end figures.
  const lo = inline ? Math.max(0, Math.floor((Math.min(...values) - 5) / 10) * 10) : 0;
  const hi = inline ? Math.min(100, Math.ceil((Math.max(...values) + 3) / 10) * 10) : 100;
  const W = 300, H = inline ? 56 : 90, pad = 6;
  const x = (i: number) => pad + (i / (values.length - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - ((v - lo) / Math.max(1, hi - lo)) * (H - pad * 2);
  const path = values.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const pickName = pick === "draw" ? "The draw" : pick === "home" ? home : away;
  const line = inline ? TEAM_COLOR[pick] : "var(--ea-pick)";
  return (
    <div className="space-y-3">
      <ChartTitle inline={inline}>{pickName}&apos;s live win chance, kick-off to full time</ChartTitle>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${pickName}'s live win chance over the match`}>
        {lo < 50 && hi > 50 && <line x1={pad} y1={y(50)} x2={W - pad} y2={y(50)} stroke="var(--line)" strokeWidth={1} strokeDasharray="3,3" />}
        <path d={path} fill="none" stroke={line} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={styles.timelinePath} />
        {values.map((v, i) => (
          <circle key={i} cx={x(i)} cy={y(v)} r={3} fill={line}>
            <title>{`${labels[i]}: ${v}%`}</title>
          </circle>
        ))}
      </svg>
      {inline && (
        <p className="font-data text-xs text-muted">
          <b className="font-semibold text-ink">{values[0]}%</b> at kick-off → <b className="font-semibold text-ink">{values[values.length - 1]}%</b> at full time
        </p>
      )}
    </div>
  );
}

const LEAD_COLOR_DEFAULT: Record<Outcome, string> = { home: "var(--accent)", away: "var(--ea-market)", draw: "var(--line)" };

/** Who was ahead, minute by minute, on a 90-minute clock. */
export function LeadTimeline({ analysis, inline = false }: { analysis: Analysis; inline?: boolean }) {
  const { state, home, away, minutes } = analysis;
  const LEAD_COLOR = inline ? TEAM_COLOR : LEAD_COLOR_DEFAULT;
  if (state.length === 0) return null;
  return (
    <div className="space-y-3">
      <ChartTitle inline={inline}>Who led, minute by minute</ChartTitle>
      <div className="flex h-3 w-full overflow-hidden rounded-full" aria-hidden="true">
        {state.map((s, i) => (
          <span key={i} style={{ width: `${((s.to - s.from) / 90) * 100}%`, background: LEAD_COLOR[s.lead] }} title={`${s.from}'–${s.to}': ${s.score}`} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 font-data text-[11px] text-muted">
        <span><span className="inline-block h-2 w-2 rounded-full align-middle" style={{ background: LEAD_COLOR.home }} /> {home} {minutes.home}&apos;</span>
        <span><span className="inline-block h-2 w-2 rounded-full align-middle" style={{ background: LEAD_COLOR.draw }} /> Level {minutes.draw}&apos;</span>
        <span><span className="inline-block h-2 w-2 rounded-full align-middle" style={{ background: LEAD_COLOR.away }} /> {away} {minutes.away}&apos;</span>
      </div>
    </div>
  );
}

const STAT_ITEMS: { key: keyof Analysis["stats"]; label: string; unit?: string }[] = [
  { key: "shots", label: "Shots" }, { key: "onTarget", label: "On target" }, { key: "possession", label: "Possession", unit: "%" },
  { key: "corners", label: "Corners" }, { key: "saves", label: "Saves" }, { key: "fouls", label: "Fouls" }, { key: "yellows", label: "Yellow cards" },
];

/** Full-match stat bars from API-Football — broader than the existing in-play xG/corners strip. */
export function StatBars({ analysis, inline = false }: { analysis: Analysis; inline?: boolean }) {
  const rows = STAT_ITEMS.map((it) => ({ ...it, pair: analysis.stats[it.key] })).filter((it): it is typeof it & { pair: [number, number] } => !!it.pair);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-3">
      <ChartTitle inline={inline}>Match stats</ChartTitle>
      <div className="space-y-2">
        {rows.map((r) => {
          const [h, a] = r.pair, total = h + a, homePct = total > 0 ? (h / total) * 100 : 0;
          return (
            <div key={r.key} className="grid grid-cols-[80px_36px_1fr_36px] items-center gap-2 font-data text-xs">
              <span className="text-muted">{r.label}</span>
              <b className="text-right font-semibold">{h}{r.unit ?? ""}</b>
              <span className="flex h-1.5 overflow-hidden rounded-full bg-line/30" aria-hidden="true">
                <span className="h-full bg-[var(--ea-model)]" style={{ width: `${homePct}%` }} />
              </span>
              <b className="font-semibold">{a}{r.unit ?? ""}</b>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Track Record page: the latest matchday's reports, ranked by EdgeIQ's margin over the market on the
 *  result that happened. The five biggest calls show first; the rest open with "Show all", and every
 *  game (each linking to its match page and report) is in the Game record tab. */
const DAY_BOARD_FIRST = 5;
export function DayBoard({ rows, date }: { rows: DayRow[]; date: string }) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => b.edge - b.market - (a.edge - a.market));
  const shown = all ? sorted : sorted.slice(0, DAY_BOARD_FIRST);
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return (
    <section aria-labelledby="day-board-heading" className="space-y-3">
      <h2 id="day-board-heading" className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">{day}&apos;s reports</h2>
      <p className="font-body text-xs text-muted">
        EdgeIQ&apos;s biggest calls against the market: what <span className="text-[var(--ea-model)]">EdgeIQ</span> and
        the <span className="text-[var(--ea-market)]">market</span> gave the result that actually happened.
      </p>
      <div>
        <div aria-hidden="true" className="flex justify-end pb-1.5 font-body text-[11px] font-medium text-muted">
          <span className="whitespace-nowrap"><span className="text-[var(--ea-model)]">EdgeIQ</span> vs <span className="text-[var(--ea-market)]">Market</span></span>
        </div>
        <ul className="divide-y divide-line/60 border-y border-line">
          {shown.map((r) => (
            <li key={r.id}>
              <Link href={`/matches/${r.id}`} className="flex items-center justify-between gap-3 py-2 hover:text-accent">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-body text-sm">{r.label}</span>
                  <span className="block font-data text-[11px] text-muted">{r.league} · {r.score}</span>
                </span>
                <span className="shrink-0 text-right font-data text-xs tabular-nums" aria-label={`EdgeIQ ${r.edge}% against the market's ${r.market}% for the result`}>
                  <span className="text-[var(--ea-model)]">{r.edge}%</span>
                  <span className="text-muted"> vs </span>
                  <span className="text-[var(--ea-market)]">{r.market}%</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        {!all && sorted.length > DAY_BOARD_FIRST && (
          <button type="button" onClick={() => setAll(true)} className="inline-flex min-h-9 items-center font-body text-[13px] font-medium text-accent-ink underline-offset-4 hover:underline">
            Show all {sorted.length}
          </button>
        )}
        <Link href="/track-record?tab=games" className="inline-flex min-h-9 items-center font-body text-[13px] font-medium text-accent-ink underline-offset-4 hover:underline">
          Every game in the Game record →
        </Link>
      </div>
    </section>
  );
}
