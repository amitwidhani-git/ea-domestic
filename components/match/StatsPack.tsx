"use client";
/**
 * Stats pack (match page): how often each bet landed in both teams' league
 * matches, player records, EdgeIQ's figure and a price where there is one, and
 * a tip card built from the lines the reader adds. Logic in lib/statsPackCore.
 */
import { Suspense, use, useMemo, useState } from "react";
import { FeedPriceLink, type FeedAffiliate } from "@/components/AffiliatePrice";
import { goHref } from "@/lib/affiliateDeepLink";
import { isBettable } from "@/lib/affiliateMarket";
import type { FeedMarket } from "@/lib/affiliateTypes";
import { splitBestPrice, type PriceRow } from "@/lib/bestPrice";
import { trackAffiliateClick, trackStatsPack } from "@/lib/gtag";
import { LEAGUES } from "@/lib/leagues";
import { pct } from "@/lib/marketDisplay";
import type { LineupPlayer, MatchDetail } from "@/lib/matchDetail";
import {
  AVERAGES, BET_GROUPS, MIN_STARTS, PLAYER_STATS, allHit, average, buildBets, edgeChance, inScope, nameKey, playerPreset, playerRecord, record, scoreGrid,
  type BetGroup, type BetRecord, type PackBet, type PackPlayer, type PlayerStat, type Scope, type Side, type StatsPack as Pack,
} from "@/lib/statsPackCore";

const COLOR: Record<Side, string> = { home: "var(--info)", away: "var(--warn)" };
const SIDES: Side[] = ["home", "away"];
/** "Brighton’s", "Queens Park’s", "Rangers’". */
const poss = (n: string) => (/s$/i.test(n) ? `${n}’` : `${n}’s`);
const ukDate = (iso: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", ...opts }).format(new Date(iso));
const leagueName = (code: string) => LEAGUES[code as keyof typeof LEAGUES]?.name ?? code;

interface Props {
  pack: Promise<Pack | null>;
  data: MatchDetail;
  /** Best-price rows and fresh feed markets; empty once the match has started. */
  rows: PriceRow[] | null;
  markets: FeedMarket[];
  affiliate: FeedAffiliate | null;
}

export default function StatsPack(props: Props) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-[14px] bg-line/40" aria-label="Loading the stats pack" />}>
      <Loaded {...props} />
    </Suspense>
  );
}

function Loaded({ pack, ...rest }: Props) {
  const p = use(pack);
  if (!p) return <p className="font-body text-sm text-muted">The stats pack opens once these teams have played league matches this season.</p>;
  return <PackView pack={p} {...rest} />;
}

// ---------------------------------------------------------------- pieces

function Chips<T extends string>({ options, value, onPick, label }: { options: [T, string][]; value: T; onPick: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([v, t]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onPick(v)}
          className={`min-h-10 rounded-full px-3.5 font-body text-[13px] font-semibold transition-colors ${v === value ? "bg-ink text-panel" : "bg-chip text-muted hover:text-ink"}`}>
          {t}
        </button>
      ))}
    </div>
  );
}

/** One block per match, newest first; filled = landed. */
function Blocks({ r, side, name }: { r: BetRecord; side: Side; name: string }) {
  if (r.n === 0) return <span className="font-data text-[13px] text-muted">No record</span>;
  return (
    <div className="flex items-center gap-2" role="img" aria-label={`${name}: ${r.k} of ${r.n}`}>
      <span className="flex min-w-0 flex-wrap gap-[2px]" aria-hidden="true">
        {r.hits.map((h, i) => <i key={i} className="h-4 w-[7px] rounded-[2px]" style={{ backgroundColor: h ? COLOR[side] : "var(--line)" }} />)}
      </span>
      <span className="shrink-0 font-data text-[13px] font-semibold text-ink" aria-hidden="true">{r.k}/{r.n}</span>
    </div>
  );
}

function AddButton({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} aria-label={`${on ? "Remove" : "Add"} ${label}`} onClick={onClick}
      className={`flex h-10 w-10 shrink-0 items-center justify-center justify-self-end rounded-[8px] border text-lg leading-none transition-colors ${on ? "border-accent bg-accent text-accent-fg" : "border-line text-ink hover:border-muted"}`}>
      {on ? "✓" : "+"}
    </button>
  );
}

const PRICE_CLASS = "inline-flex min-h-9 min-w-[52px] items-center justify-center rounded-[8px] border border-line px-2 font-data text-[13px] font-semibold text-ink transition-colors hover:border-muted";

const MobileLabel = ({ children }: { children: string }) => <span className="mr-1 font-body text-[12px] font-normal text-muted @2xl:hidden">{children}</span>;

/** Players listed before "Show all". */
const FIRST_PLAYERS = 8;

type Leg = { key: string; t: string; note: string; bet?: PackBet };

// ---------------------------------------------------------------- the pack

function PackView({ pack, data, rows, markets, affiliate }: Omit<Props, "pack"> & { pack: Pack }) {
  const { fixture, homeTeam, awayTeam } = data;
  const matchId = fixture.matchId, league = fixture.league ?? "";
  const names: Record<Side, string> = { home: homeTeam.name, away: awayTeam.name };
  const bets = useMemo(() => buildBets(pack, homeTeam.name, awayTeam.name), [pack, homeTeam.name, awayTeam.name]);
  const groups = BET_GROUPS.filter((g) => bets[g].length > 0);
  const betById = useMemo(() => new Map(Object.values(bets).flat().map((b) => [b.id, b])), [bets]);
  const { players, confirmed } = useMemo(() => likelyPlayers(pack.players, data), [pack.players, data]);
  const hasPlayers = players.some((p) => p.starts.length >= MIN_STARTS);

  const [mode, setMode] = useState<"players" | "match">(hasPlayers ? "players" : "match");
  const [scope, setScope] = useState<Scope>("venue");
  const [pScope, setPScope] = useState<Scope>("season");
  const [group, setGroup] = useState<BetGroup>(groups[0] ?? "Result");
  const [stat, setStat] = useState<PlayerStat>("On target");
  const [line, setLine] = useState(1);
  const [side, setSide] = useState<Side>("home");
  const [allPlayers, setAllPlayers] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  const scopes = (split: string): [Scope, string][] => [["venue", split], ["last5", mode === "players" ? "Last 5 starts" : "Last 5"], ["season", "All season"]];
  const venueLabel = `${names.home} home, ${names.away} away`;
  const scopeLabel: Record<Scope, string> = { venue: venueLabel, last5: "last 5", season: "all season" };

  const toggle = (key: string) => {
    if (!picked.includes(key)) trackStatsPack({ action: "add_line", matchId, line: key });
    setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key]));
  };

  // ── card ──
  const toLeg = (key: string): Leg | null => {
    const [kind, id, s, n] = key.split("|");
    if (kind === "p") {
      const p = pack.players.find((q) => q.id === Number(id));
      if (!p) return null;
      const r = playerRecord(p, s as PlayerStat, Number(n), pScope);
      const when = pScope === "season" ? "league starts" : pScope === "last5" ? "last league starts" : p.t === "home" ? "home league starts" : "away league starts";
      return { key, t: `${p.n} ${PLAYER_STATS[s as PlayerStat].words(Number(n))}`, note: `${r.k} of ${r.n} ${when}` };
    }
    const bet = betById.get(id);
    if (!bet) return null;
    const rec = SIDES.map((sd) => { const r = record(pack, sd, bet.hit, scope); return `${names[sd]} ${r.k} of ${r.n}`; });
    return { key, t: bet.t, note: `${rec.join(", ")} (${scopeLabel[scope]})`, bet };
  };
  const legs = picked.map(toLeg).filter((l): l is Leg => l !== null);

  const presets = useMemo(() => buildPresets(pack, bets, players), [pack, bets, players]);

  // ── prices ──
  const feedSel = (b: PackBet) => {
    const m = b.feed && markets.find((x) => x.marketType === b.feed!.type);
    const s = m?.selections.find((x) => x.outcomeType === b.feed!.outcomeType && (b.feed!.line == null || x.hcp === b.feed!.line));
    return m && isBettable(s) ? { m, s } : null;
  };
  const price = (b: PackBet): React.ReactNode => {
    const f = affiliate ? feedSel(b) : null;
    if (f && affiliate) {
      return (
        <FeedPriceLink href={goHref(affiliate, { sel: f.s.id, event: f.m.eventId, match: matchId, mt: f.m.marketType, odds: f.s.odds, src: "match-stats-pack" })}
          affiliate={affiliate} odds={f.s.odds} outcomeLabel={b.t} updatedAt={f.m.updatedAt} matchId={matchId} league={league} className={PRICE_CLASS}>
          {f.s.odds.toFixed(2)}
        </FeedPriceLink>
      );
    }
    if (b.outcomes?.length !== 1 || !rows) return null;
    const best = splitBestPrice(rows, b.outcomes[0]).bookmaker.best;
    if (!best) return null;
    return best.partner && best.cta ? (
      <a href={`/go/${best.cta.affiliateId}`} rel="sponsored nofollow noopener" target="_blank" title={best.name} className={PRICE_CLASS}
        aria-label={`${b.t}, ${best.price.toFixed(2)} at ${best.name} (opens in a new tab)`}
        onClick={() => trackAffiliateClick({ bookmaker: best.cta!.affiliateId, matchId, league, odds: best.price, placement: "stats_pack" })}>
        {best.price.toFixed(2)}
      </a>
    ) : <span className="font-data text-[13px]" title={best.name}>{best.price.toFixed(2)}</span>;
  };

  const groupBets = (bets[group] ?? []).map((b) => ({ b, edge: edgeChance([b], pack.probs, pack.lambdas), price: price(b) }));
  const hasEdge = groupBets.some((x) => x.edge != null), hasPrice = groupBets.some((x) => x.price != null);
  // A variable, because Tailwind only generates classes written out in full.
  const betCols = { "--cols": `minmax(0,1.25fr) minmax(0,1.2fr) minmax(0,1.2fr)${hasEdge ? " 52px" : ""}${hasPrice ? " 60px" : ""} 40px` } as React.CSSProperties;
  const sidePlayers = players.filter((p) => p.t === side).map((p) => ({ p, r: playerRecord(p, stat, line, pScope) })).filter((x) => x.r.n >= MIN_STARTS)
    // Players out of the team lately go last, however good their record.
    .sort((a, b) => Number(a.p.since >= 3) - Number(b.p.since >= 3) || b.r.k / b.r.n - a.r.k / a.r.n || b.r.n - a.r.n);
  const shown = allPlayers ? sidePlayers : sidePlayers.slice(0, FIRST_PLAYERS);
  const gaps = SIDES.filter((s) => pack.covered[s] < pack.games[s].length);

  return (
    <div className="@container space-y-10">
      <div className="grid gap-4 @2xl:grid-cols-2">
        {SIDES.map((s) => <VenueRecord key={s} pack={pack} side={s} name={names[s]} />)}
      </div>

      <div className="grid items-start gap-8 @4xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <div className="space-y-3">
            <h3 className="font-body text-[15px] font-semibold leading-tight text-ink">How often each bet would have landed</h3>
            {hasPlayers && <Chips label="Players or teams" options={[["players", "Players"], ["match", "Match and teams"]]} value={mode} onPick={setMode} />}
            <p className="max-w-[70ch] font-body text-[13px] leading-relaxed text-muted">
              {mode === "players"
                ? `One block per league start, newest first, filled when it landed. Starts only, because most player bets assume the player starts.${confirmed ? " Line-ups are out, so only confirmed starters are listed." : ""}`
                : `One block per league match, newest first, filled when it landed. On ${names.home} bets, the ${names.away} column counts how often ${poss(names.away)} opponents did it, and the reverse.`}
            </p>
          </div>

          {mode === "players" ? (
            <>
              <Chips label="Player stat" options={(Object.keys(PLAYER_STATS) as PlayerStat[]).map((k) => [k, k])} value={stat} onPick={(v) => { setStat(v); setLine(1); }} />
              <Chips label="Period" options={scopes(venueLabel)} value={pScope} onPick={setPScope} />
              <div className="flex flex-wrap gap-x-6 gap-y-3 border-t border-line pt-4">
                <Chips label="Team" options={[["home", names.home], ["away", names.away]]} value={side} onPick={setSide} />
                {PLAYER_STATS[stat].lines.length > 1 && (
                  <Chips label="Line" options={PLAYER_STATS[stat].lines.map((n) => [String(n), `${n}+`])} value={String(line)} onPick={(v) => setLine(Number(v))} />
                )}
              </div>
              {sidePlayers.length === 0 ? (
                <p className="py-4 font-body text-sm text-muted">{pack.covered[side] === 0 ? `No player stats are published for ${poss(names[side])} league.` : `No ${names[side]} player has ${MIN_STARTS} starts in this period.`}</p>
              ) : (
                <>
                <ul>
                  {shown.map(({ p, r }) => {
                    const key = `p|${p.id}|${stat}|${line}`;
                    return (
                      <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_40px] items-center gap-x-3 gap-y-1.5 border-t border-line/60 py-2.5 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_84px_40px]">
                        <div className="min-w-0">
                          <p className="truncate font-body text-sm font-semibold text-ink">{p.n}</p>
                          <p className="font-body text-[12px] text-muted">
                            {Math.round(r.min)} min a start{p.since >= 2 ? <span className="text-warn"> · not started in last {p.since}</span> : null}
                          </p>
                        </div>
                        <div className="col-start-1 row-start-2 @2xl:col-start-2 @2xl:row-start-1"><Blocks r={r} side={side} name={p.n} /></div>
                        <span className="hidden text-right font-data text-[13px] text-muted @2xl:block">{r.avg.toFixed(1)} a start</span>
                        <div className="col-start-2 row-span-2 row-start-1 @2xl:col-start-4 @2xl:row-span-1">
                          <AddButton on={picked.includes(key)} label={`${p.n} ${PLAYER_STATS[stat].words(line)}`} onClick={() => toggle(key)} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {shown.length < sidePlayers.length && (
                  <button type="button" onClick={() => setAllPlayers(true)} className="min-h-10 font-body text-[13px] font-medium text-accent-ink underline-offset-4 hover:underline">
                    Show all {sidePlayers.length} players
                  </button>
                )}
                </>
              )}
            </>
          ) : (
            <>
              <Chips label="Bet type" options={groups.map((g) => [g, g])} value={group} onPick={setGroup} />
              <Chips label="Period" options={scopes(venueLabel)} value={scope} onPick={setScope} />
              <div>
                <div style={betCols} className="hidden gap-3 pb-2 font-body text-[12px] font-medium text-muted @2xl:grid @2xl:grid-cols-[var(--cols)]" aria-hidden="true">
                  <span>Bet</span><span style={{ color: COLOR.home }}>{names.home}</span><span style={{ color: COLOR.away }}>{names.away}</span>
                  {hasEdge && <span className="text-right">EdgeIQ</span>}{hasPrice && <span className="text-right">Price</span>}<span />
                </div>
                <ul>
                  {groupBets.map(({ b, edge, price: pr }) => (
                    <li key={b.id} style={betCols} className="relative grid grid-cols-2 items-center gap-x-3 gap-y-1.5 border-t border-line/60 py-2.5 pr-12 @2xl:grid-cols-[var(--cols)] @2xl:pr-0">
                      <span className="col-span-2 font-body text-sm font-semibold text-ink @2xl:col-span-1">{b.t}</span>
                      {SIDES.map((s) => <Blocks key={s} r={record(pack, s, b.hit, scope)} side={s} name={names[s]} />)}
                      {hasEdge && <span className="font-data text-[13px] font-semibold text-[var(--ea-model)] @2xl:text-right"><MobileLabel>EdgeIQ</MobileLabel>{edge != null ? pct(edge) : "–"}</span>}
                      {hasPrice && <span className="@2xl:text-right">{pr ? <><MobileLabel>Price</MobileLabel>{pr}</> : <span className="hidden text-muted @2xl:inline">–</span>}</span>}
                      <div className="absolute right-0 top-2.5 @2xl:static"><AddButton on={picked.includes(`b|${b.id}`)} label={b.t} onClick={() => toggle(`b|${b.id}`)} /></div>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
          <p className="max-w-[70ch] font-body text-[12px] leading-relaxed text-muted">
            {SIDES.map((s) => pack.league[s]).every((l) => l === pack.league.home) ? `${leagueName(pack.league.home)} matches this season only.` : `League matches this season only: ${names.home} in the ${leagueName(pack.league.home)}, ${names.away} in the ${leagueName(pack.league.away)}.`}
            {" "}Short records swing easily, so check how many matches each one covers.
            {hasPlayers && gaps.length > 0 ? ` Player stats cover ${gaps.map((s) => `${pack.covered[s]} of ${poss(names[s])} ${pack.games[s].length} matches`).join(" and ")}.` : ""}
          </p>
          {legs.length > 0 && (
            <a href="#stats-card" className="sticky bottom-4 z-10 mx-auto flex min-h-11 w-fit items-center rounded-full bg-ink px-5 font-body text-sm font-semibold text-panel shadow-[var(--shadow)] @4xl:hidden">
              Your card: {legs.length} {legs.length === 1 ? "line" : "lines"} ↓
            </a>
          )}
        </div>

        <TipCard legs={legs} pack={pack} names={names} scope={scope} kickoff={fixture.kickoffUtc} matchId={matchId}
          presets={presets} onRemove={toggle} onPreset={(name, keys) => { trackStatsPack({ action: "preset", matchId, line: name }); setPicked(keys); }} />
      </div>

      <div className="grid gap-10 @3xl:grid-cols-2">
        <Averages pack={pack} names={names} scope={scope} label={scopeLabel[scope]} />
        {pack.lambdas && <LikelyScores pack={pack} names={names} />}
      </div>

      <div>
        {hasPlayers && SIDES.map((s) => <SeasonTotals key={s} players={pack.players.filter((p) => p.t === s)} name={names[s]} />)}
        {SIDES.map((s) => <GameLog key={s} pack={pack} side={s} name={names[s]} />)}
      </div>
    </div>
  );
}

/** Once line-ups are out, only confirmed starters; before that, everyone. */
function likelyPlayers(players: PackPlayer[], data: MatchDetail): { players: PackPlayer[]; confirmed: boolean } {
  const keep = new Set<number>();
  for (const s of SIDES) {
    const xi: LineupPlayer[] = data.lineups?.[s]?.startXI ?? [];
    if (xi.length < 11) return { players, confirmed: false };
    const squad = (s === "home" ? data.homeSquad : data.awaySquad)?.players ?? [];
    const numbers = new Set(xi.map((p) => p.number).filter((n) => n != null));
    const keys = new Set(xi.map((p) => nameKey(p.name ?? "")));
    const ids = new Set(squad.filter((p) => p.number != null && numbers.has(p.number)).map((p) => p.playerId));
    const mine = players.filter((p) => p.t === s && (ids.has(p.id) || keys.has(nameKey(p.n))));
    // Names didn't line up (new signings, different spellings): better to show everyone than hide starters.
    if (players.some((p) => p.t === s) && mine.length < 6) return { players, confirmed: false };
    mine.forEach((p) => keep.add(p.id));
  }
  return { players: players.filter((p) => keep.has(p.id)), confirmed: true };
}

function buildPresets(pack: Pack, bets: Record<BetGroup, PackBet[]>, players: PackPlayer[]): [string, string[]][] {
  const out: [string, string[]][] = [];
  const all = Object.values(bets).flat(), has = (id: string) => all.some((b) => b.id === id);
  const p = (id: string): number => { const b = all.find((x) => x.id === id); return (b && edgeChance([b], pack.probs, pack.lambdas)) ?? 0; };
  const add = (name: string, ids: string[]) => { if (ids.length > 1 && ids.every(has)) out.push([name, ids.map((i) => `b|${i}`)]); };
  if (pack.probs && pack.lambdas) {
    const { home, draw, away } = pack.probs;
    add("Result card", home >= away && home >= draw ? ["home", "away-u1.5"] : away >= draw ? ["away", "home-u1.5"] : ["draw", "u2.5"]);
    add("Goals card", [p("u3.5") >= p("o1.5") ? "u3.5" : "o1.5", p("btts") >= 0.5 ? "btts" : "btts-no"]);
  }
  // The highest line that landed in most of both teams' matches, else the lowest line.
  const usual = (ids: string[]) => [...ids].reverse().find((id) => {
    const b = all.find((x) => x.id === id);
    if (!b) return false;
    const r = SIDES.map((s) => record(pack, s, b.hit, "venue")), n = r[0].n + r[1].n;
    return n > 0 && (r[0].k + r[1].k) / n >= 0.6;
  }) ?? ids[0];
  add("Corners and cards", [usual(["c-o8.5", "c-o9.5", "c-o10.5"]), usual(["y-o2.5", "y-o3.5", "y-o4.5"])]);
  const pl = playerPreset(players);
  if (pl.length > 1) out.push(["Player card", pl.map((l) => `p|${l.p.id}|${l.stat}|${l.line}`)]);
  return out;
}

function VenueRecord({ pack, side, name }: { pack: Pack; side: Side; name: string }) {
  const g = inScope(pack.games[side], side, "venue");
  if (g.length === 0) return null;
  const n = (f: (x: (typeof g)[number]) => boolean) => g.filter(f).length, sum = (i: 0 | 1) => g.reduce((s, x) => s + x.g[i], 0);
  return (
    <div className="border-t-2 pt-3" style={{ borderColor: COLOR[side] }}>
      <p className="font-body text-[13px] text-muted">{name} {side === "home" ? "at home" : "away"}, {leagueName(pack.league[side])}</p>
      <p className="mt-1 font-data text-lg font-semibold leading-snug text-ink">
        Won {n((x) => x.g[0] > x.g[1])}, drew {n((x) => x.g[0] === x.g[1])}, lost {n((x) => x.g[0] < x.g[1])}
      </p>
      <p className="font-body text-[13px] text-muted">Scored {sum(0)} and conceded {sum(1)} in {g.length} {g.length === 1 ? "match" : "matches"}</p>
    </div>
  );
}

function TipCard({ legs, pack, names, scope, kickoff, matchId, presets, onRemove, onPreset }: {
  legs: Leg[]; pack: Pack; names: Record<Side, string>; scope: Scope; kickoff: string | null; matchId: string;
  presets: [string, string[]][]; onRemove: (key: string) => void; onPreset: (name: string, keys: string[]) => void;
}) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const legBets = legs.map((l) => l.bet).filter((b): b is PackBet => !!b);
  const teamOnly = legBets.length === legs.length;
  const chance = teamOnly ? edgeChance(legBets, pack.probs, pack.lambdas) : null;
  const together = teamOnly && legs.length > 1 ? SIDES.map((s) => ({ s, r: record(pack, s, allHit(legBets), scope) })) : null;
  const when = kickoff ? ukDate(kickoff, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const impossible = chance != null && chance < 1e-6;

  const copy = async () => {
    const text = [
      `${names.home} v ${names.away}${when ? `, ${when}` : ""}`,
      ...legs.map((l) => `• ${l.t}: ${l.note}`),
      ...(chance != null && !impossible ? [`EdgeIQ chance${legs.length > 1 ? " of all landing" : ""}: ${pct(chance)}`] : []),
      `https://www.edgeanalysts.com/matches/${encodeURIComponent(matchId)}`,
      "18+. Model probability, not a betting recommendation. BeGambleAware.org",
    ].join("\n");
    try { await navigator.clipboard.writeText(text); setCopied("yes"); trackStatsPack({ action: "copy_card", matchId, line: String(legs.length) }); } catch { setCopied("failed"); }
    setTimeout(() => setCopied(null), 2500);
  };

  return (
    <aside id="stats-card" className="promo-card scroll-mt-28 rounded-[14px] bg-panel p-5 @4xl:sticky @4xl:top-28" aria-label="Your card">
      <h3 className="font-body text-lg font-semibold leading-tight text-ink">{names.home} v {names.away}</h3>
      {when && <p className="mt-0.5 font-body text-[13px] text-muted">{when}</p>}
      <div aria-live="polite">
        {legs.length === 0 ? (
          <p className="mt-4 font-body text-sm leading-relaxed text-ink">Tap + on any line to add it to your card.</p>
        ) : (
          <>
            <ul className="mt-3">
              {legs.map((l) => (
                <li key={l.key} className="grid grid-cols-[minmax(0,1fr)_40px] items-start gap-2 border-t border-line py-2.5">
                  <div>
                    <p className="font-body text-sm font-semibold text-ink">{l.t}</p>
                    <p className="font-body text-[12px] text-muted">{l.note}</p>
                  </div>
                  <button type="button" aria-label={`Remove ${l.t}`} onClick={() => onRemove(l.key)} className="flex h-10 w-10 items-center justify-center rounded-[8px] text-lg text-muted hover:text-ink">×</button>
                </li>
              ))}
            </ul>
            <div className="border-t border-line pt-3">
              {impossible ? (
                <p className="font-body text-sm font-semibold text-ink">These can’t all land in the same match.</p>
              ) : chance != null ? (
                <>
                  <p className="font-data text-4xl font-semibold leading-none text-[#00FFA8]">{pct(chance)}</p>
                  <p className="mt-1.5 font-body text-[13px] text-muted">EdgeIQ’s chance of {legs.length > 1 ? "all landing together" : "this landing"}. Fair odds {(1 / chance).toFixed(2)}.</p>
                </>
              ) : (
                <p className="font-body text-[13px] leading-relaxed text-muted">
                  {teamOnly && legBets.every((b) => b.score) ? "No EdgeIQ prediction for this match yet." : "No EdgeIQ figure for this mix. Players, corners, cards, shots and half-time have records only."}
                </p>
              )}
              {together && !impossible && (
                <p className="mt-2 font-body text-[13px] leading-relaxed text-muted">
                  All landed in the same match in {together.map(({ s, r }) => `${r.k} of ${r.n} for ${names[s]}`).join(" and ")}.
                </p>
              )}
            </div>
            <button type="button" onClick={copy} className="mt-4 min-h-11 w-full rounded-[8px] bg-[#00FFA8] font-body text-sm font-semibold text-[#0A0E13] hover:brightness-95">
              {copied === "yes" ? "Copied" : copied === "failed" ? "Couldn’t copy" : "Copy card"}
            </button>
          </>
        )}
      </div>
      {presets.length > 0 && (
        <div className="mt-5">
          <p className="mb-2 font-body text-[12px] text-muted">Start from a ready-made card</p>
          <div className="flex flex-wrap gap-1.5">
            {presets.map(([name, keys]) => (
              <button key={name} type="button" onClick={() => onPreset(name, keys)} className="min-h-10 rounded-full border border-line px-3 font-body text-[13px] font-semibold text-ink hover:border-muted">{name}</button>
            ))}
          </div>
        </div>
      )}
      <p className="mt-4 font-body text-[11px] leading-relaxed text-muted">Model probability, not a betting recommendation. 18+. BeGambleAware.org</p>
    </aside>
  );
}

function Averages({ pack, names, scope, label }: { pack: Pack; names: Record<Side, string>; scope: Scope; label: string }) {
  const rows = AVERAGES.map((a) => ({ t: a.t, h: average(pack, "home", a.k, a.i, scope), a: average(pack, "away", a.k, a.i, scope) })).filter((r) => r.h != null && r.a != null) as { t: string; h: number; a: number }[];
  return (
    <div>
      <h3 className="font-body text-[15px] font-semibold leading-tight text-ink">Averages per match</h3>
      <p className="mb-3 mt-0.5 font-body text-[12px] text-muted">{label[0].toUpperCase() + label.slice(1)}</p>
      <div className="flex justify-between pb-1 font-body text-[13px] font-semibold"><span style={{ color: COLOR.home }}>{names.home}</span><span style={{ color: COLOR.away }}>{names.away}</span></div>
      {rows.map((r) => {
        const max = Math.max(r.h, r.a, 0.01);
        return (
          <div key={r.t} className="grid grid-cols-[34px_minmax(0,1fr)_minmax(96px,auto)_minmax(0,1fr)_34px] items-center gap-2 py-1.5 font-data text-[13px]">
            <b className="font-semibold">{r.h.toFixed(1)}</b>
            <i className="ml-auto h-2.5 rounded-[2px]" style={{ width: `${Math.round((r.h / max) * 100)}%`, backgroundColor: COLOR.home }} />
            <span className="text-center font-body text-[12px] text-muted">{r.t}</span>
            <i className="h-2.5 rounded-[2px]" style={{ width: `${Math.round((r.a / max) * 100)}%`, backgroundColor: COLOR.away }} />
            <b className="text-right font-semibold">{r.a.toFixed(1)}</b>
          </div>
        );
      })}
    </div>
  );
}

function LikelyScores({ pack, names }: { pack: Pack; names: Record<Side, string> }) {
  const top = scoreGrid(pack.lambdas!).sort((a, b) => b[2] - a[2]).slice(0, 6);
  return (
    <div>
      <h3 className="font-body text-[15px] font-semibold leading-tight text-ink">Most likely scores</h3>
      <p className="mb-3 mt-0.5 font-body text-[12px] text-muted">From EdgeIQ’s expected goals: {names.home} {pack.lambdas!.home.toFixed(2)}, {names.away} {pack.lambdas!.away.toFixed(2)}</p>
      {top.map(([h, a, p]) => (
        <div key={`${h}-${a}`} className="grid grid-cols-[48px_minmax(0,1fr)_40px] items-center gap-2 py-1.5 font-data text-sm">
          <b className="font-semibold">{h}–{a}</b>
          <i className="h-4 rounded-[2px]" style={{ width: `${Math.round((p / top[0][2]) * 100)}%`, backgroundColor: h > a ? COLOR.home : h < a ? COLOR.away : "var(--muted)" }} />
          <b className="text-right font-semibold">{pct(p)}</b>
        </div>
      ))}
    </div>
  );
}

function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group border-t border-line last:border-b">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-body text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
        {title}<span className="text-muted transition-transform group-open:rotate-180" aria-hidden="true">▾</span>
      </summary>
      <div className="overflow-x-auto pb-4">{children}</div>
    </details>
  );
}

const TH = "whitespace-nowrap py-1.5 pr-4 text-left font-body text-[12px] font-medium text-muted";
const TD = "whitespace-nowrap border-t border-line/60 py-1.5 pr-4";

function SeasonTotals({ players, name }: { players: PackPlayer[]; name: string }) {
  const rows = players.filter((p) => p.tot.min > 0).sort((a, b) => b.tot.min - a.tot.min);
  if (rows.length === 0) return null;
  return (
    <Fold title={`${name} player season totals`}>
      <table className="w-full border-collapse font-data text-[13px]">
        <thead><tr>{["Player", "Starts", "Minutes", "Goals", "Assists", "On target", "Fouls", "Fouled", "Tackles", "Yellow cards"].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <td className={`${TD} font-body font-semibold`}>{p.n}</td>
              {[p.starts.length, p.tot.min, p.tot.goals, p.tot.assists, p.tot.on, p.tot.fouls, p.tot.fouled, p.tot.tackles, p.tot.yellow].map((v, i) => <td key={i} className={TD}>{v}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </Fold>
  );
}

function GameLog({ pack, side, name }: { pack: Pack; side: Side; name: string }) {
  const games = inScope(pack.games[side], side, "season");
  if (games.length === 0) return null;
  const cols = ([["Half-time", "ht"], ["Shots", "s"], ["On target", "so"], ["Corners", "c"], ["Yellow cards", "y"]] as const).filter(([, k]) => games.some((g) => g[k]));
  return (
    <Fold title={`Every ${name} league match this season`}>
      <table className="w-full border-collapse font-data text-[13px]">
        <thead><tr>{["Date", "Opponent", "Score", ...cols.map(([t]) => t)].map((h) => <th key={h} className={TH}>{h}</th>)}</tr></thead>
        <tbody>
          {games.map((g) => (
            <tr key={g.id}>
              <td className={TD}>{ukDate(g.d, { day: "numeric", month: "short" })}</td>
              <td className={`${TD} font-body`}><a href={`/matches/${g.id}`} className="hover:text-accent-ink hover:underline">{g.o}</a> <span className="text-muted">({g.v === "H" ? "home" : "away"})</span></td>
              <td className={`${TD} font-semibold`}>{g.g[0] > g.g[1] ? "W" : g.g[0] < g.g[1] ? "L" : "D"} {g.g[0]}–{g.g[1]}</td>
              {cols.map(([t, k]) => <td key={t} className={TD}>{g[k] ? `${g[k]![0]}–${g[k]![1]}` : "–"}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </Fold>
  );
}
