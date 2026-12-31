"use client";
import Link from "next/link";
import type { Analysis, DayRow, Outcome } from "@/lib/matchReports/types";
import styles from "./MatchAnalysis.module.css";

const OUTCOME_LABEL = (home: string, away: string, o: Outcome) => (o === "draw" ? "The draw" : o === "home" ? `${home} win` : `${away} win`);

/** EdgeIQ vs the market vs what average finishing from the xG would give, for the result that actually happened.
 *  Doubles as the lead chart for both the "close" lead (edge vs market gap) and "chances" lead (the xG row). */
export function ResultComparisonChart({ analysis }: { analysis: Analysis }) {
  const { home, away, result, edge, market, chances } = analysis;
  const rows: { label: string; value: number; color: string }[] = [
    { label: "EdgeIQ", value: edge[result], color: "var(--ea-model)" },
    { label: "Market", value: market[result], color: "var(--ea-market)" },
    ...(chances ? [{ label: "Chances (xG)", value: chances[result], color: "var(--ea-signal)" }] : []),
  ];
  return (
    <div className="space-y-2.5 rounded-[14px] border border-line bg-panel p-4 shadow-[var(--shadow)]">
      <p className="font-body text-xs font-medium text-muted">{OUTCOME_LABEL(home, away, result)} — what each view gave it</p>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[88px_1fr_40px] items-center gap-2 font-data text-xs">
            <span className="text-muted">{r.label}</span>
            <span className="flex h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
              <span className="h-full rounded-full transition-[width] duration-700" style={{ width: `${r.value}%`, background: r.color }} />
            </span>
            <b className="text-right font-semibold" style={{ color: r.color }}>{r.value}%</b>
          </div>
        ))}
      </div>
    </div>
  );
}

/** How the pick's live win probability moved across the match, one point per step in the chain. */
export function ProbabilityTimeline({ analysis }: { analysis: Analysis }) {
  const { steps, pick, home, away } = analysis;
  if (steps.length === 0) return null;
  const values = [steps[0].from[pick], ...steps.map((s) => s.to[pick])];
  const labels = ["Kick-off", ...steps.map((s) => s.label)];
  const W = 300, H = 90, pad = 6;
  const x = (i: number) => pad + (i / (values.length - 1)) * (W - pad * 2);
  const y = (v: number) => H - pad - (v / 100) * (H - pad * 2);
  const path = values.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const pickName = pick === "draw" ? "The draw" : pick === "home" ? home : away;
  return (
    <div className="space-y-2 rounded-[14px] border border-line bg-panel p-4 shadow-[var(--shadow)]">
      <p className="font-body text-xs font-medium text-muted">{pickName}&apos;s live win chance, kick-off to full time</p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${pickName}'s live win chance over the match`}>
        <line x1={pad} y1={y(50)} x2={W - pad} y2={y(50)} stroke="var(--line)" strokeWidth={1} strokeDasharray="3,3" />
        <path d={path} fill="none" stroke="var(--ea-pick)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={styles.timelinePath} />
        {values.map((v, i) => (
          <circle key={i} cx={x(i)} cy={y(v)} r={3} fill="var(--ea-pick)">
            <title>{`${labels[i]}: ${v}%`}</title>
          </circle>
        ))}
      </svg>
    </div>
  );
}

const LEAD_COLOR: Record<Outcome, string> = { home: "var(--accent)", away: "var(--ea-market)", draw: "var(--line)" };

/** Who was ahead, minute by minute, on a 90-minute clock. */
export function LeadTimeline({ analysis }: { analysis: Analysis }) {
  const { state, home, away, minutes } = analysis;
  if (state.length === 0) return null;
  return (
    <div className="space-y-2 rounded-[14px] border border-line bg-panel p-4 shadow-[var(--shadow)]">
      <p className="font-body text-xs font-medium text-muted">Who led, minute by minute</p>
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
export function StatBars({ analysis }: { analysis: Analysis }) {
  const rows = STAT_ITEMS.map((it) => ({ ...it, pair: analysis.stats[it.key] })).filter((it): it is typeof it & { pair: [number, number] } => !!it.pair);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-2.5 rounded-[14px] border border-line bg-panel p-4 shadow-[var(--shadow)]">
      <p className="font-body text-xs font-medium text-muted">Match stats</p>
      <div className="space-y-2">
        {rows.map((r) => {
          const [h, a] = r.pair, total = h + a, homePct = total > 0 ? (h / total) * 100 : 0;
          return (
            <div key={r.key} className="grid grid-cols-[80px_36px_1fr_36px] items-center gap-2 font-data text-xs">
              <span className="text-muted">{r.label}</span>
              <b className="text-right font-semibold">{h}{r.unit ?? ""}</b>
              <span className="flex h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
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

/** Track Record page: the latest matchday's reports, ranked by EdgeIQ's margin over the market. */
export function DayBoard({ rows, date }: { rows: DayRow[]; date: string }) {
  if (rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => b.edge - b.market - (a.edge - a.market));
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  return (
    <div className="space-y-3 rounded-[14px] border border-line bg-panel p-4 shadow-[var(--shadow)]">
      <p className="font-body text-sm font-semibold text-ink">{day}&apos;s reports</p>
      <ul className="divide-y divide-line">
        {sorted.map((r) => (
          <li key={r.id}>
            <Link href={`/matches/${r.id}`} className="flex items-center justify-between gap-3 py-2 hover:text-accent">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-body text-sm">{r.label}</span>
                <span className="block font-data text-[11px] text-muted">{r.league} · {r.score}</span>
              </span>
              <span className="shrink-0 text-right font-data text-xs">
                <span className="text-[var(--ea-model)]">{r.edge}%</span>
                <span className="text-muted"> vs </span>
                <span className="text-[var(--ea-market)]">{r.market}%</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
