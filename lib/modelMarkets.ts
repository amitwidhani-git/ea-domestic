/**
 * EdgeIQ figures next to the bookmaker's "More markets" (docs/affiliate-odds/PLAN.md,
 * Phase 4). Pure, client-safe.
 *
 * - Result-style markets (Full Time, Double Chance, Draw No Bet) come straight
 *   from the frozen prediction's `probs`.
 * - Goal markets (Total Goals, team goals, BTTS, Correct Score) are derived from
 *   the prediction's goal rates (`lambdas`) with independent Poisson scores, when
 *   the prediction has them (open question 4). Otherwise no model figure is shown.
 * - Corners, cards, half-time and first-half markets have no model figure.
 */
import { MARKET_TYPE, type FeedSelection } from "./affiliateTypes";

export type Probs = { home: number; draw: number; away: number };
export type Lambdas = { home: number; away: number };

export interface ModelInputs {
  probs: Probs | null;
  lambdas: Lambdas | null;
}

const okRate = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0 && n < 10;

/** Accepts {home, away}, {h, a}, {lambdaHome, lambdaAway} or [home, away]; null otherwise. */
export function parseLambdas(raw: unknown): Lambdas | null {
  if (Array.isArray(raw)) return okRate(raw[0]) && okRate(raw[1]) ? { home: raw[0], away: raw[1] } : null;
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const h = r.home ?? r.h ?? r.lambdaHome, a = r.away ?? r.a ?? r.lambdaAway;
  return okRate(h) && okRate(a) ? { home: h, away: a } : null;
}

function poissonPmf(k: number, lambda: number): number {
  let p = Math.exp(-lambda);
  for (let i = 1; i <= k; i++) p *= lambda / i;
  return p;
}

/** P(N <= k) for N ~ Poisson(lambda). */
function poissonCdf(k: number, lambda: number): number {
  let sum = 0;
  for (let i = 0; i <= k; i++) sum += poissonPmf(i, lambda);
  return Math.min(1, sum);
}

/** Over/Under a half-goal line (e.g. 2.5) for N ~ Poisson(lambda). Null for whole or quarter lines. */
function overUnder(outcomeType: string | null, line: number | null, lambda: number): number | null {
  if (line == null || Math.abs(line - Math.floor(line) - 0.5) > 1e-9) return null;
  const under = poissonCdf(Math.floor(line), lambda);
  return outcomeType === "OVER" ? 1 - under : outcomeType === "UNDER" ? under : null;
}

const SCORE_RE = /^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$/;

/** EdgeIQ probability for one bookmaker selection, or null when the model has no figure for it. */
export function modelProbability(marketType: string, sel: FeedSelection, m: ModelInputs): number | null {
  const { probs, lambdas } = m;
  switch (marketType) {
    case MARKET_TYPE.FULL_TIME:
      return probs && sel.side ? probs[sel.side] : null;
    case MARKET_TYPE.DOUBLE_CHANCE:
      if (!probs) return null;
      return sel.outcomeType === "1X" ? probs.home + probs.draw
        : sel.outcomeType === "12" ? probs.home + probs.away
        : sel.outcomeType === "X2" ? probs.draw + probs.away : null;
    case MARKET_TYPE.DRAW_NO_BET: {
      if (!probs || !(probs.home + probs.away > 0)) return null;
      return sel.side === "home" ? probs.home / (probs.home + probs.away) : sel.side === "away" ? probs.away / (probs.home + probs.away) : null;
    }
    case MARKET_TYPE.TOTAL_GOALS:
      return lambdas ? overUnder(sel.outcomeType, sel.hcp, lambdas.home + lambdas.away) : null;
    case MARKET_TYPE.HOME_TEAM_GOALS:
      return lambdas ? overUnder(sel.outcomeType, sel.hcp, lambdas.home) : null;
    case MARKET_TYPE.AWAY_TEAM_GOALS:
      return lambdas ? overUnder(sel.outcomeType, sel.hcp, lambdas.away) : null;
    case MARKET_TYPE.BTTS: {
      if (!lambdas) return null;
      const yes = (1 - Math.exp(-lambdas.home)) * (1 - Math.exp(-lambdas.away));
      return sel.outcomeType === "YES" ? yes : sel.outcomeType === "NO" ? 1 - yes : null;
    }
    case MARKET_TYPE.CORRECT_SCORE: {
      const s = lambdas ? SCORE_RE.exec(sel.name) : null;
      return s && lambdas ? poissonPmf(Number(s[1]), lambdas.home) * poissonPmf(Number(s[2]), lambdas.away) : null;
    }
    default:
      return null;
  }
}
