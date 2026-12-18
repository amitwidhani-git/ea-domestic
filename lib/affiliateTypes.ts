/**
 * Shapes of the collections written by the external `affiliate-feed` service
 * (see docs/affiliate-odds/affiliate-odds-brief.md section 2). The site only
 * reads these. Raw* types mirror MongoDB documents (dates may be BSON Dates or
 * ISO strings); the normalised types are what the rest of the site uses and
 * are JSON-safe (ISO strings only), so they can go through unstable_cache and
 * across the server/client boundary.
 */

/** Affiliates the feed writes. LiveScore Bet arrives later with the same shapes. */
export type AffiliateId = "virginbet" | "livescorebet";

export type DateLike = Date | string;

// ---------------------------------------------------------------- raw documents

export interface RawSelection {
  id: string;
  name: string;
  odds: number | null;
  probability: number | null;
  suspended: boolean;
  outcomeType: string | null;
  hcp: number | null;
  displayDecimal?: string | null;
  displayFractional?: string | null;
}

export interface RawMarket {
  affiliate: string;
  brand: string;
  marketId: string;
  eventId: string;
  marketType: string;
  marketKind?: string | null;
  name: string;
  suspended: boolean;
  participantId?: string | null;
  selections: RawSelection[];
  updatedAt: DateLike;
}

export interface RawEventMap {
  affiliate: string;
  brand: string;
  eventId: string;
  matchId: string;
  fixtureId?: number | null;
  status: "auto" | "manual" | "review" | "nomatch" | string;
  confidence?: number | null;
}

export interface RawKickoffPrices {
  affiliate: string;
  brand: string;
  eventId: string;
  takenAt: DateLike;
  /** Same shape as affiliate_markets docs; affiliate/brand/updatedAt may be absent on frozen copies. */
  markets: Array<Omit<RawMarket, "updatedAt" | "affiliate" | "brand"> & { updatedAt?: DateLike; affiliate?: string; brand?: string }>;
}

// ---------------------------------------------------------------- normalised

export type Side = "home" | "draw" | "away";

export interface FeedSelection {
  /** Full selection id incl. prefix (e.g. SBTS_2_4434100496): what the bet-slip link needs. */
  id: string;
  name: string;
  /** Decimal odds; null whenever the selection (or its market) is suspended. */
  odds: number | null;
  /** Bookmaker's own margin-free probability (0-1). Use this for "Market now", never 1/odds. */
  probability: number | null;
  suspended: boolean;
  outcomeType: string | null;
  /** home/draw/away for result-style markets (HOME/TIE/AWAY), else null. */
  side: Side | null;
  hcp: number | null;
}

export interface FeedMarket {
  affiliate: AffiliateId;
  eventId: string;
  marketId: string;
  marketType: string;
  name: string;
  suspended: boolean;
  /** ISO string: when the prices were last known current (see confirmedAsOf). */
  updatedAt: string;
  /** ISO string: when a price in this market last changed, when that differs from updatedAt. */
  priceChangedAt?: string;
  selections: FeedSelection[];
}

export interface FeedKickoffPrices {
  affiliate: AffiliateId;
  eventId: string;
  /** ISO string: when the prices were frozen (kick-off). */
  takenAt: string;
  markets: FeedMarket[];
}

/** Full Time (1X2) prices for one match, keyed by side, for lists. */
export interface FeedMatchPrices {
  matchId: string;
  affiliate: AffiliateId;
  eventId: string;
  marketType: string;
  updatedAt: string;
  priceChangedAt?: string;
  suspended: boolean;
  outcomes: Partial<Record<Side, FeedSelection>>;
}

// ---------------------------------------------------------------- market types

/** Market types kept by affiliate-feed (brief section 2). */
export const MARKET_TYPE = {
  FULL_TIME: "1001159858",
  TOTAL_GOALS: "1001159926",
  BTTS: "1001642858",
  CORRECT_SCORE: "1001159780",
  HOME_TEAM_GOALS: "1001159967",
  AWAY_TEAM_GOALS: "1001159633",
  TOTAL_CORNERS: "1001159897",
  TOTAL_CARDS: "1001159529",
  DOUBLE_CHANCE: "1001159922",
  DRAW_NO_BET: "1001159666",
  HALF_TIME: "1000316018",
  FIRST_HALF_GOALS: "1001159532",
} as const;

export const KEPT_MARKET_TYPES: string[] = Object.values(MARKET_TYPE);
