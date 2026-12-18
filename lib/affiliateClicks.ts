/**
 * Click log for bet-slip deep links: one document per click in
 * `affiliate_clicks`. No personal data: no IP, no cookies, and the user agent
 * is stored only as a salted SHA-256 hash (useful for de-duplicating bots,
 * not for identifying anyone). Query params are validated and dropped to null
 * when malformed, so nothing arbitrary is written.
 */
import { createHash } from "node:crypto";
import { getDb } from "./data";
import type { AffiliateId } from "./affiliateTypes";

export interface AffiliateClick {
  ts: Date;
  affiliate: AffiliateId;
  selectionId: string;
  eventId: string | null;
  matchId: string | null;
  marketType: string | null;
  odds: number | null;
  src: string | null;
  referer: string | null;
  uaHash: string | null;
  /** Vercel environment ("production" | "preview" | "development"): staging shares the
   *  production database, so test clicks must be separable from real ones. */
  env: string;
}

const EVENT_ID_RE = /^SBTE_\d+_\d+$/;
// Match ids are slugs and may contain accented letters (e.g. "…-1-fc-köln-…").
const MATCH_ID_RE = /^[\p{L}\p{N}_.%-]{1,160}$/u;
const MARKET_TYPE_RE = /^\d{1,15}$/;
const SRC_RE = /^[a-z0-9_.:-]{1,40}$/i;

const ok = (v: string | null, re: RegExp) => (v != null && re.test(v) ? v : null);

export function hashUserAgent(ua: string | null | undefined, salt = process.env.AFFILIATE_CLICK_SALT ?? ""): string | null {
  if (!ua) return null;
  return createHash("sha256").update(`${salt}\u0000${ua}`).digest("hex").slice(0, 32);
}

/** Build the click document from the request's query string and headers. */
export function buildAffiliateClick(
  affiliate: AffiliateId,
  selectionId: string,
  query: URLSearchParams,
  headers: { referer: string | null; userAgent: string | null },
  now = new Date(),
): AffiliateClick {
  const oddsRaw = query.get("odds");
  const odds = oddsRaw != null && /^\d{1,4}(\.\d{1,3})?$/.test(oddsRaw) && Number(oddsRaw) > 1 ? Number(oddsRaw) : null;
  return {
    ts: now,
    affiliate,
    selectionId,
    eventId: ok(query.get("event"), EVENT_ID_RE),
    matchId: ok(query.get("match"), MATCH_ID_RE),
    marketType: ok(query.get("mt"), MARKET_TYPE_RE),
    odds,
    src: ok(query.get("src"), SRC_RE),
    referer: headers.referer ? headers.referer.slice(0, 500) : null,
    uaHash: hashUserAgent(headers.userAgent),
    env: process.env.VERCEL_ENV ?? "development",
  };
}

/** Insert one click. Never throws: a logging failure must not break the redirect. */
export async function recordAffiliateClick(click: AffiliateClick): Promise<void> {
  try {
    const d = await getDb();
    await d.collection("affiliate_clicks").insertOne({ ...click });
  } catch (err) {
    console.error(JSON.stringify({ sink: "affiliate_clicks-fallback", ...click, ts: click.ts.toISOString(), error: err instanceof Error ? err.message : String(err) }));
  }
}
