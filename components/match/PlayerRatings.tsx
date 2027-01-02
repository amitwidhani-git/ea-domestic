"use client";
import { useState } from "react";
import { optClass } from "@/components/FilterTabs";
import type { PlayerRating } from "@/lib/playerRatings";

type Side = "home" | "away";

/** Rows shown before "Show all", so a full squad doesn't run to a screen and a half on phones. */
const FIRST_ROWS = 8;

// Standout ratings in green; everything else plain. No red: a low rating is the player's day, not a warning.
const ratingColor = (r: number | null) => (r == null ? "text-muted" : r >= 7.5 ? "text-accent-ink" : "text-ink");

function Card({ red }: { red: boolean }) {
  return <span role="img" aria-label={red ? "Red card" : "Yellow card"} className={`ml-1.5 inline-block h-2.5 w-[7px] rounded-[1px] ${red ? "bg-loss" : "bg-caution"}`} />;
}

function TeamTable({ team, players, top, colour, captionClass }: { team: string; players: PlayerRating[]; top: number; colour: string; captionClass: string }) {
  const [all, setAll] = useState(false);
  const num = "py-1.5 pl-2 text-right";
  const shown = all ? players : players.slice(0, FIRST_ROWS);
  return (
    <div>
      <table className="w-full border-collapse font-data text-[13px]">
        <caption className={`${captionClass} pb-2 text-left`}>
          <span className="border-l-[3px] pl-2 font-body text-[13px] font-semibold text-ink" style={{ borderColor: colour }}>{team}</span>
        </caption>
        <thead>
          <tr className="border-b border-line text-[11px] text-muted">
            <th scope="col" className="py-1.5 text-left font-medium">Player</th>
            {[["Mins", "Minutes"], ["G", "Goals"], ["A", "Assists"], ["Sh", "Shots"], ["Rating", "Rating"]].map(([short, full]) => (
              <th key={short} scope="col" className={`${num} font-medium`}><abbr title={full} className="no-underline">{short}</abbr></th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p.id} className={`border-b border-line/60 ${p.rating === top ? "bg-accent/10" : ""}`}>
              <th scope="row" className="py-1.5 text-left font-normal text-ink">
                {p.name}
                {p.position && <span className="ml-1.5 text-[11px] text-muted">{p.position}{p.started === false ? " · sub" : ""}</span>}
                {(p.red || p.yellow) && <Card red={p.red} />}
              </th>
              <td className={`${num} text-muted`}>{p.minutes}</td>
              {/* A dash for zero so real goals, assists and shots stand out. */}
              {[p.goals, p.assists, p.shots].map((n, i) => <td key={i} className={`${num} ${n > 0 ? "font-semibold text-ink" : "text-muted/60"}`}>{n > 0 ? n : "–"}</td>)}
              <td className={`${num} font-semibold ${ratingColor(p.rating)}`}>{p.rating?.toFixed(1) ?? "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {players.length > FIRST_ROWS && (
        <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all}
          className="min-h-11 font-body text-[13px] font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
          {all ? "Show fewer" : `Show all ${players.length}`}
        </button>
      )}
    </div>
  );
}

/** Full-time player ratings: both teams side by side, one at a time (tabs) on phones. The match's best rating is highlighted. */
export default function PlayerRatings({ home, away, homeName, awayName }: { home: PlayerRating[]; away: PlayerRating[]; homeName: string; awayName: string }) {
  const [side, setSide] = useState<Side>("home");
  const top = Math.max(...[...home, ...away].map((p) => p.rating ?? 0));
  const best = [...home.map((p) => ({ p, team: homeName })), ...away.map((p) => ({ p, team: awayName }))].filter(({ p }) => p.rating === top);
  const tabs: [Side, string][] = [["home", homeName], ["away", awayName]];
  return (
    <div className="space-y-3">
      <p className="font-body text-[13px] text-ink">
        Top rated: {best.map(({ p, team }) => `${p.name} (${team})`).join(", ")} <span className="font-semibold text-accent-ink">{top.toFixed(1)}</span>
      </p>
      {/* Phones: underline tabs like the rest of the site. The tab names the team, so the table caption is hidden there. */}
      <div role="group" aria-label="Team" className="-mx-4 flex gap-x-5 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] md:hidden [&::-webkit-scrollbar]:hidden">
        {tabs.map(([v, t]) => (
          <button key={v} type="button" aria-pressed={side === v} onClick={() => setSide(v)} className={`${optClass(side === v)} -mb-px min-h-11 text-[14px] font-medium`}>
            <span aria-hidden="true" className="inline-block h-2 w-2 self-center rounded-full" style={{ background: v === "home" ? "var(--info)" : "var(--warn)" }} />
            {t}
          </button>
        ))}
      </div>
      <div className="grid gap-x-10 md:grid-cols-2 md:items-start">
        <div className={side === "home" ? "" : "hidden md:block"}><TeamTable team={homeName} players={home} top={top} colour="var(--info)" captionClass="sr-only md:not-sr-only" /></div>
        <div className={side === "away" ? "" : "hidden md:block"}><TeamTable team={awayName} players={away} top={top} colour="var(--warn)" captionClass="sr-only md:not-sr-only" /></div>
      </div>
      <p className="font-data text-[11px] text-muted">Ratings out of 10. G goals, A assists, Sh shots.</p>
    </div>
  );
}
