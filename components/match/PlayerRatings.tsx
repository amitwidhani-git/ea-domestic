"use client";
import { useState } from "react";
import { shortCode } from "@/lib/marketDisplay";
import type { PlayerRating } from "@/lib/playerRatings";

type Side = "home" | "away";

const ratingColor = (r: number | null) => (r == null ? "text-muted" : r >= 7.5 ? "text-accent-ink" : r < 6 ? "text-loss" : "text-ink");

function Card({ red }: { red: boolean }) {
  return <span role="img" aria-label={red ? "Red card" : "Yellow card"} className={`ml-1.5 inline-block h-2.5 w-[7px] rounded-[1px] ${red ? "bg-loss" : "bg-caution"}`} />;
}

function TeamTable({ team, players, top }: { team: string; players: PlayerRating[]; top: number }) {
  const num = "py-1.5 pl-2 text-right";
  return (
    <table className="w-full border-collapse font-data text-[13px]">
      <caption className="pb-1.5 text-left font-body text-xs font-medium text-muted">{team}</caption>
      <thead>
        <tr className="border-b border-line text-[11px] text-muted">
          <th scope="col" className="py-1.5 text-left font-medium">Player</th>
          {[["Mins", "Minutes"], ["G", "Goals"], ["A", "Assists"], ["Sh", "Shots"], ["Rating", "Rating"]].map(([short, full]) => (
            <th key={short} scope="col" className={`${num} font-medium`}><abbr title={full} className="no-underline">{short}</abbr></th>
          ))}
        </tr>
      </thead>
      <tbody>
        {players.map((p) => (
          <tr key={p.id} className={`border-b border-line/60 ${p.rating === top ? "bg-accent/10" : ""}`}>
            <th scope="row" className="py-1.5 text-left font-normal text-ink">
              {p.name}
              {p.position && <span className="ml-1.5 text-[11px] text-muted">{p.position}{p.started === false ? " · sub" : ""}</span>}
              {(p.red || p.yellow) && <Card red={p.red} />}
            </th>
            <td className={`${num} text-muted`}>{p.minutes}</td>
            {[p.goals, p.assists, p.shots].map((n, i) => <td key={i} className={`${num} ${n > 0 ? "text-ink" : "text-muted"}`}>{n}</td>)}
            <td className={`${num} font-semibold ${ratingColor(p.rating)}`}>{p.rating?.toFixed(1) ?? "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Full-time player ratings: both teams side by side, one at a time on phones. The match's best rating is highlighted. */
export default function PlayerRatings({ home, away, homeName, awayName }: { home: PlayerRating[]; away: PlayerRating[]; homeName: string; awayName: string }) {
  const [side, setSide] = useState<Side>("home");
  const top = Math.max(...[...home, ...away].map((p) => p.rating ?? 0));
  const best = [...home.map((p) => ({ p, team: homeName })), ...away.map((p) => ({ p, team: awayName }))].filter(({ p }) => p.rating === top);
  const toggle = (active: boolean) => `rounded-full px-2.5 py-1 font-body text-[11px] font-semibold ${active ? "bg-ink text-panel" : "text-muted hover:text-ink"}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-body text-[13px] text-ink">
          Top rated: {best.map(({ p, team }) => `${p.name} (${team})`).join(", ")} <span className="font-semibold text-accent-ink">{top.toFixed(1)}</span>
        </p>
        <div className="flex gap-1 md:hidden" role="group" aria-label="Team">
          <button className={toggle(side === "home")} aria-pressed={side === "home"} onClick={() => setSide("home")} title={homeName}>{shortCode(homeName)}</button>
          <button className={toggle(side === "away")} aria-pressed={side === "away"} onClick={() => setSide("away")} title={awayName}>{shortCode(awayName)}</button>
        </div>
      </div>
      <div className="grid gap-x-10 md:grid-cols-2 md:items-start">
        <div className={side === "home" ? "" : "hidden md:block"}><TeamTable team={homeName} players={home} top={top} /></div>
        <div className={side === "away" ? "" : "hidden md:block"}><TeamTable team={awayName} players={away} top={top} /></div>
      </div>
      <p className="font-data text-[11px] text-muted">Ratings out of 10 from API-Football. G goals, A assists, Sh shots.</p>
    </div>
  );
}
