import type { Form, Outcome, Report, Side, Size } from './types';

/** One match in predictions_YYYY-MM-DD.json. `trends`, `indicators`, `top_scorelines` and `confidence` are ignored on purpose. */
export interface PreviewMatch {
  matchId: string; kickoffUtc: string; league: string;
  home: { teamId: string; teamName: string; apiFootballId?: number };
  away: { teamId: string; teamName: string; apiFootballId?: number };
  prediction: { pick: Outcome; probs: Record<Outcome, number> };
  market: { implied_pct: Record<Outcome, number> } | null;
  goalMarkets: { xg_home: number; xg_away: number; xg_total: number; over_1_5: number; over_2_5: number; over_3_5: number; over_4_5: number; btts_pct: number; cs_home_pct: number; cs_away_pct: number } | null;
  // Not in the export yet. Each one is used as soon as it appears.
  loggedAt?: string;
  form?: Partial<Record<Side, Form>>;
  absences?: Partial<Record<Side, { player: string; status: 'out' | 'doubt'; reason?: string }[]>>;
}
export interface LastMatch { matchId: string; line: string; kickoffUtc: string }
/** What the preview charts draw. Whole percentages. */
export interface PreviewData {
  home: string; away: string; leagueName: string; pick: Outcome;
  edge: Record<Outcome, number>; market: Record<Outcome, number> | null;
  goals: { home: number; away: number; over: [string, number][]; btts: number; cleanHome: number; cleanAway: number } | null;
  last: Partial<Record<Side, LastMatch>>; form: Partial<Record<Side, Form>>; loggedAt: string | null;
}
export interface PreviewFacts { matchId: string; kickoffUtc: string; size: Size; lines: string[]; names: string[]; angles: { id: string; score: number; brief: string }[]; problems: string[]; data: PreviewData }
export interface StoredPreview {
  _id: string; status: 'published' | 'draft' | 'held'; reasons: string[]; angle: string | null; factsHash: string;
  lock: string;                          // EdgeIQ's numbers when first saved. They may never change afterwards.
  report: Report | null; data: PreviewData; size: Size; lead: 'outlook' | 'goals'; kickoffUtc: string;
  datePublished: Date | null; dateModified: Date;
}
