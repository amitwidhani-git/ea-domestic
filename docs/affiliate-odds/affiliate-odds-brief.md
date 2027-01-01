# Brief for Claude Code: live bookmaker odds and bet-slip deep links on edgeanalysts.com

Put this file and `affiliate-sample-data.json` in the repo (suggested: `docs/affiliate-odds/`).
Work in phases. **Do Phase 0 only, then stop and show me the plan.** Each later phase is its own
branch and pull request, behind a feature flag, and must not change how pages look when the flag is off.

---

## 1. Context

- **Site:** Next.js 15 on Vercel, MongoDB Atlas database `edgeanalysts`.
- **Existing collections** (already used by the site; do not change their shape):
  `matches` (`_id`, `kickoffUtc` ISO string, `status` SCHEDULED/LIVE/FT, team ids),
  `predictions` (`pick` home/draw/away, `probs`, `lambdas`, `marketWarning`, `marketDivergence`),
  `team_stats`, `live_fixtures`, `odds_snapshots` (The Odds API), `teams`.
- **What exists today on the pages** (from the live site): the homepage "Best upcoming edges" list
  with columns *EdgeIQ model / Market now / Best odds* and a green best-odds button with a bookmaker logo;
  a "Value Signal +Npp" pill; "Compare books"; the match page with *Match odds* (EdgeIQ, Market now,
  Value Signal, Best odds) and *Best odds* per outcome ("Go to LiveScore Bet", "Odds at 08:42:38");
  affiliate links through `/go/<bookmaker>`.
- **New data source:** a separate service (`affiliate-feed`, Python, on a GCP VM) consumes Virgin Bet's
  Kafka offer feed and writes the collections in section 2. The site only **reads** them. Do not write to them.
  The service is not live yet: build and test with `affiliate-sample-data.json`.

## 2. New collections (read-only for the site)

All written by `affiliate-feed`. Keys are `{affiliate, brand, ...}`; for now affiliate = `virginbet`, brand = `VB_UK`.
LiveScore Bet will arrive later as another affiliate with the same shapes.

### `affiliate_events` — one per match, overwritten as it changes
`eventId` (e.g. `SBTE_2_1028946564`), `name` ("Home - Away"), `startTime` (date), `kickoffUtc` (ISO string,
same format as `matches.kickoffUtc`), `state` NOTSTARTED | INPLAY | FINISHED, `inplay`, `suspended`,
`competitionId`, `competitionName`, `participants[]`, `scoreboard` (live score, period, clock), `updatedAt`.

### `affiliate_markets` — one per market, overwritten with the latest prices
`marketId`, `eventId`, `marketType` (numeric id string, table below), `marketKind`, `name`, `suspended`,
`updatedAt`, and `selections[]`:

| Field | Meaning |
| --- | --- |
| `id` | Full selection id, e.g. `SBTS_2_4434100496`. **This is what the bet-slip link needs, prefix included.** |
| `name` | e.g. "Crystal Palace", "Over 2.5", "Draw" |
| `odds` | Decimal odds (number). **`null` while suspended.** |
| `probability` | **Virgin Bet's own probability with its margin removed.** Sums to 1.0 across a market. Use this for "Market now", never 1/odds. |
| `suspended` | true during goal checks etc. Show "Suspended", never a price |
| `outcomeType` | HOME / TIE / AWAY on result markets; OVER / UNDER etc. elsewhere |
| `hcp` | line for over/under and handicap markets (e.g. 2.5) |
| `displayDecimal`, `displayFractional` | bookmaker's display strings |

### `affiliate_kickoff_prices` — frozen when the match goes in play, never changed
`eventId`, `takenAt`, `markets[]` (same shape as `affiliate_markets`). The bookmaker deletes events and
markets a few minutes after full time, so this is the only lasting copy. Basis for the track-record comparison.

### `affiliate_event_map` — links a feed event to `matches`
`eventId`, `matchId` (= `matches._id`), `fixtureId`, `status` auto | manual | review | nomatch, `confidence`.
**Only use rows with `status` auto or manual.**

### `affiliate_odds_history` — pre-match price changes (optional use)
One row per selection price change: `eventId`, `marketId`, `marketType`, `selectionId`, `odds`, `suspended`, `ts`.

### Market types kept by the service

| `marketType` | Market | Use on the site |
| --- | --- | --- |
| 1001159858 | Full Time (1X2) | Market now, value signal, best odds |
| 1001159926 | Total Goals (lines 0.5–6.5) | Over/under 2.5 next to model O2.5% |
| 1001642858 | Both Teams To Score | next to model BTTS% |
| 1001159780 | Correct Score | next to model top scorelines |
| 1001159967 / 1001159633 | Home / Away team goals | clean-sheet context (Under 0.5) |
| 1001159897 / 1001159529 | Total Corners / Total Cards | next to expected corners / cards |
| 1001159922, 1001159666, 1000316018, 1001159532 | Double Chance, Draw No Bet, Half Time, 1st-half goals | More markets |

## 3. Rules that matter

1. **Market % = `probability`**, not 1/odds. Recompute the value signal as `EdgeIQ% − probability×100`.
2. **Freshness:** always label the price time (`updatedAt`, "live · 12s ago" or "at 17:41"). Hide a live
   price older than 15 minutes pre-match; fall back to the existing odds source with its own time.
3. **Suspended / null odds:** render "Suspended" (disabled), never 0 or a link.
4. **Match linkage:** feed event → `affiliate_event_map` (auto/manual) → `matches._id`. No name matching on the site.
5. **Kick-off prices:** from `affiliate_kickoff_prices` only; never rebuild them from live data after kick-off.
6. **Affiliate links:** `rel="sponsored nofollow noopener"`, `target="_blank"`; keep the existing 18+,
   BeGambleAware and commission wording wherever prices appear.
7. **Feature flags:** everything new behind `FEATURE_AFFILIATE_LIVE_ODDS` (server) / a matching public flag if
   needed client-side. Off = today's site exactly.

## 4. Deep links

Working Virgin Bet format (confirmed):

```
https://www.virginbet.com/dl/addtobetslip?selectionIds=<SELECTION_ID>&betType=single&btag=<BTAG>
```

- `<SELECTION_ID>` is the full `selections[].id`, e.g. `SBTS_2_4434100496`.
- `btag` comes from an env var `VIRGINBET_BTAG`; never hard-code or expose it in client bundles.
- `stake` is supported by the URL but **leave it out** unless env `VIRGINBET_PREFILL_STAKE` is set
  (pending confirmation from Virgin Bet that pre-filled stakes are allowed).
- Every price button links to the site's own redirect, not straight to Virgin Bet:
  `/go/virginbet?sel=<SELECTION_ID>&event=<eventId>&match=<matchId>&mt=<marketType>&odds=<odds>&src=<page-slot>`
- `/go/virginbet` must:
  - validate `sel` against `^SBTS_\d+_\d+$` (reject anything else: no open redirect);
  - log a click to a new collection `affiliate_clicks` `{ts, affiliate, selectionId, eventId, matchId, marketType, odds, src, referer, ua hash}` (no personal data);
  - 302 to the bet-slip URL built server-side;
  - keep its current behaviour when called without `sel`.

## 5. Phases

### Phase 0 — explore and plan (do this first, change nothing)
- Find: the homepage match list component(s), the match page, where "Market now" / "Best odds" /
  "Compare books" / "Value Signal" are computed, how MongoDB is accessed (driver, helpers, caching,
  `revalidate`), and the `/go/[bookmaker]` route.
- Write `docs/affiliate-odds/PLAN.md`: files to add or change per phase, data-access approach, caching,
  how flags are wired, test approach, open questions. Then stop.

### Phase 1 — data access
- `lib/affiliateOdds.ts` (or the repo's equivalent): typed readers
  `getLiveMarkets(matchIds[])`, `getMatchMarkets(matchId)`, `getKickoffPrices(matchId)`,
  each going through `affiliate_event_map`. Batch the homepage query (one round trip for the list).
- A seed script that loads `affiliate-sample-data.json` into a local/dev database, with real `matches._id`
  values substituted into `affiliate_event_map`.
- Unit tests for: probability vs odds, suspended handling, stale-price fallback, map status filtering.

### Phase 2 — `/go/virginbet` redirect (section 4)
- Tests: valid id → 302 to the exact bet-slip URL with btag; invalid id → 400; click logged once.

### Phase 3 — homepage list
- "Market now" from the feed when fresh, else today's source; time label; value signal from `probability`.
- Best-odds button: Virgin Bet live price with deep link when it is the best or only live price.
- "Price moved" marker when the feed's kick-off-side probability has moved ≥ 3 points since the
  prediction was logged (e.g. "Crystal Palace 1.64 → 1.77").

### Phase 4 — match page
- *Match odds*: live market %, value signal, Virgin Bet button.
- *Best odds*: a live "Go to Virgin Bet" row per outcome above the existing rows (which keep their own time).
- *More markets*: the market types in section 2, with model figures where `predictions` has them, every
  selection a deep link; suspended selections disabled.
- *Market at kick-off* card once `affiliate_kickoff_prices` exists: odds and probability at kick-off,
  result marker after full time (result from `matches`, not the feed).
- Client refresh: poll an API route every 15–30 s on match pages only while the match has not started; no polling on the homepage (use `revalidate`).

### Phase 5 — track record
- "EdgeIQ vs the kick-off market": per settled match, probability each gave the actual result
  (from `matches` result + `affiliate_kickoff_prices`); summary: matches compared, % where EdgeIQ was closer,
  mean log-loss for each. Compute server-side; cache.

## 6. Done means
- Flag off: no visual or behavioural change (compare screenshots of homepage and a match page).
- Flag on with sample data: Jagiellonia v Crystal Palace shows market 19% / 23% / 59% (14:58 data),
  Virgin Bet 4.70 / 3.95 / 1.64, value signal +31pp, and its Palace button resolves via `/go/virginbet` to
  `https://www.virginbet.com/dl/addtobetslip?selectionIds=SBTS_2_4434100498&betType=single&btag=<BTAG>`.
- Kick-off card for that match shows 3.90 / 3.90 / 1.77 (22% / 23% / 54%).
- Lighthouse accessibility not lower than today; all new links keyboard-reachable with visible focus.
- Tests pass in CI.

## 7. Reference
- Working prototype of the intended UX (real data, both pre-match and kick-off views):
  https://claude.ai/artifact/AwkvAH5L1KjdUj641mBz9A
- Do not copy its code; follow the site's existing components and styles.
