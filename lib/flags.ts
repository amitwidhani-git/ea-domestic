/**
 * Server-only feature flags.
 *
 * FEATURE_AFFILIATE_LIVE_ODDS gates everything built on the affiliate-feed
 * collections (live bookmaker prices and bet-slip deep links). It is read on
 * the server only: client components render new UI only when the server
 * passes them feed data, so flag off = no feed data = today's markup.
 *
 * Read at call time (not module load) so tests can toggle it.
 */
export function affiliateLiveOddsEnabled(): boolean {
  return process.env.FEATURE_AFFILIATE_LIVE_ODDS === "true";
}
