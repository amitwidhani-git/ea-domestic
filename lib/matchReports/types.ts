export type Side = 'home' | 'away';
export type Outcome = 'home' | 'draw' | 'away';

export interface MatchEvent {
  minute: number; extra: number | null; team: string; teamId: number;
  player: string | null; assist: string | null; type: string; detail: string; comments: string | null;
}
export interface OddsPoint { minute: number; polledAt: string; home: string | number; draw: string | number; away: string | number }
export interface ResultMatch {
  matchId: string; league: string; kickoffUtc: string;
  homeTeam: { id: string; name: string; apiFootballId: number };
  awayTeam: { id: string; name: string; apiFootballId: number };
  finalScore: { home: number; away: number };
  penaltyScore: { home: number; away: number } | null;
  prediction: { pick: Outcome; probs: Record<Outcome, number>; modelCorrect: boolean; frozenAt: string } | null;
  evSignals: { selection: Outcome; ev: number; bestPrice: number; settledResult: string }[] | null;
  apiFootballFixtureId: number;
  prematchOdds: Record<Outcome, string | number> | null;
  oddsHistory: OddsPoint[] | null;
  events: MatchEvent[] | null;
}
/** Optional, fetched from API-Football. Keys are the API's own stat names. */
export interface TeamStats { home: Record<string, string | number | null>; away: Record<string, string | number | null> }

export interface Step { kind: 'goal' | 'time'; label: string; detail: string; from: Record<Outcome, number>; to: Record<Outcome, number> }
export interface DayRow { id: string; label: string; league: string; score: string; edge: number; market: number }
/** Everything the charts draw. All probabilities are whole percentages. */
export interface Analysis {
  home: string; away: string; pick: Outcome; result: Outcome;
  edge: Record<Outcome, number>; market: Record<Outcome, number>; chances: Record<Outcome, number> | null;
  gap: number;                           // EdgeIQ minus market on what actually happened, in points
  steps: Step[];
  state: { from: number; to: number; lead: Outcome; score: string }[];
  minutes: Record<Outcome, number>;
  peak: { minute: number; value: number } | null; covered: number; readings: number; flips: number;
  finishing: Record<Side, { goals: number; own: number; xg: number }> | null;
  stats: Record<'shots' | 'onTarget' | 'possession' | 'corners' | 'saves' | 'fouls' | 'yellows', [number, number] | null>;
  form: Partial<Record<Side, Form>>;
}
/** The five matches before this one. BTTS and over 2.5 are counts out of `played`. */
export interface Form { played: number; w: number; d: number; l: number; scored: number; conceded: number; btts?: number; over25?: number }
/** Passed in by the match page, so it always shows the real next fixture. Never stored in the report. */
export interface NextMatch { matchId: string; opponent: string; atHome: boolean; kickoffUtc: string; win: number; draw: number; lose: number; loggedAt?: string }
/** One document per day, for the Track Record page. */
export interface DayBoardData { _id: string; rows: DayRow[] }
export type Size = 'full' | 'standard' | 'short';
export type Lead = 'close' | 'moved' | 'chances';
export interface MatchFacts {
  matchId: string; kickoffUtc: string; league: string; leagueName: string; home: string; away: string; score: string;
  lines: string[];                       // the ONLY things the writer may state
  names: string[];                       // every proper noun the writer may use
  angles: { id: string; score: number; brief: string }[];
  analysis: Analysis | null;
  size: Size;
  problems: string[];                    // anything here = hold, do not write
}
export interface Report {
  verdict: string;                       // one line, the first thing read
  summary: string;
  takeaways: { home: string; away: string };
  sections: { heading: string; body: string }[];
  metaDescription: string;
}
export interface StoredReport {
  _id: string;                           // matchId
  status: 'published' | 'draft' | 'held';
  reasons: string[]; angle: string | null; factsHash: string;
  title: string; h1: string; report: Report | null; analysis: Analysis | null; size: Size; lead: Lead; kickoffUtc: string; score: string;
  datePublished: Date | null; dateModified: Date;
}
