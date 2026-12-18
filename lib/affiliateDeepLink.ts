/**
 * Bet-slip deep links (docs/affiliate-odds/PLAN.md, Phase 2).
 *
 * Virgin Bet and LiveScore Bet share one link format; only the base differs:
 *   <base>?selectionIds=<SEL>&betType=single&btag=<BTAG>[&stake=<STAKE>]
 *
 * The link is always built server-side in /go/<affiliate>: btag comes from
 * server env (never a client bundle), and `stake` is added only when that
 * affiliate's prefill env var is set. Adding a bookmaker = one DEEP_LINKS entry.
 */
import type { AffiliateId } from "./affiliateTypes";

export interface DeepLinkConfig {
  base: string;
  btagEnv: string;
  stakeEnv: string;
}

export const DEEP_LINKS: Record<AffiliateId, DeepLinkConfig> = {
  virginbet:    { base: "https://www.virginbet.com/dl/addtobetslip",       btagEnv: "VIRGINBET_BTAG",    stakeEnv: "VIRGINBET_PREFILL_STAKE" },
  livescorebet: { base: "https://www.livescorebet.com/uk/dl/addtobetslip", btagEnv: "LIVESCOREBET_BTAG", stakeEnv: "LIVESCOREBET_PREFILL_STAKE" },
};

/** Full selection id, prefix included (e.g. SBTS_2_4434100496). Anything else is rejected: no open redirect. */
export const SELECTION_ID_RE = /^SBTS_\d+_\d+$/;

export function isDeepLinkAffiliate(key: string): key is AffiliateId {
  return Object.prototype.hasOwnProperty.call(DEEP_LINKS, key);
}

export function isValidSelectionId(sel: string | null | undefined): sel is string {
  return typeof sel === "string" && sel.length <= 64 && SELECTION_ID_RE.test(sel);
}

type Env = Record<string, string | undefined>;

/** A positive stake with at most 2 decimals, else null. */
function stakeFrom(raw: string | undefined): string | null {
  const v = raw?.trim();
  if (!v || !/^\d{1,6}(\.\d{1,2})?$/.test(v) || !(Number(v) > 0)) return null;
  return v;
}

/**
 * The bet-slip URL, or null when it can't be built safely (unknown affiliate,
 * invalid selection id, or no btag configured: a link without a btag would
 * earn nothing, so the caller falls back to the existing affiliate link).
 */
export function buildBetSlipUrl(affiliate: string, sel: string, env: Env = process.env): string | null {
  if (!isDeepLinkAffiliate(affiliate) || !isValidSelectionId(sel)) return null;
  const cfg = DEEP_LINKS[affiliate];
  const btag = env[cfg.btagEnv]?.trim();
  if (!btag) return null;
  const params = new URLSearchParams({ selectionIds: sel, betType: "single", btag });
  const stake = stakeFrom(env[cfg.stakeEnv]);
  if (stake) params.set("stake", stake);
  return `${cfg.base}?${params.toString()}`;
}

/**
 * The site's own redirect for a price button:
 * /go/<affiliate>?sel=…&event=…&match=…&mt=…&odds=…&src=…
 */
export function goHref(
  affiliate: AffiliateId,
  p: { sel: string; event: string; match: string; mt: string; odds: number | null; src: string },
): string {
  const q = new URLSearchParams({ sel: p.sel, event: p.event, match: p.match, mt: p.mt });
  if (p.odds != null) q.set("odds", String(p.odds));
  q.set("src", p.src);
  return `/go/${affiliate}?${q.toString()}`;
}
