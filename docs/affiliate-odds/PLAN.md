# Affiliate live odds: implementation plan (Phase 0)

Plan for the work in [affiliate-odds-brief.md](affiliate-odds-brief.md), using
[affiliate-sample-data.json](affiliate-sample-data.json). Nothing has been changed yet.
Each later phase is its own branch and PR. Everything new sits behind the
`FEATURE_AFFILIATE_LIVE_ODDS` flag; with it off, the site is unchanged.

---

## 1. What exists today

| Area | Where | How it works |
| --- | --- | --- |
| MongoDB access | `lib/data.ts` → `getDb()` | Official driver, one cached `MongoClient` per instance. Several older modules open their own client (`lib/results.ts`, `lib/matchDetail.ts`, `lib/clicks.ts`, `app/teams/page.tsx`). New code uses `getDb()`. |
| Caching | `unstable_cache` across `lib/data.ts`, `lib/results.ts`, `lib/trackRecord.ts` | Pages are `force-dynamic`; heavy loaders sit in a shared Vercel data cache (60s for signals, fixtures, results). Time-sensitive filters such as "has it kicked off?" are re-applied on every request, outside the cache. |
| Homepage list | `app/page.tsx` → `EdgesExplorer` → `ValueSignalCard` | Data comes from `getEvSignals()` in `lib/data.ts`. The same card renders the Insights odds feed (`getOddsFeed()`). |
| "Market now" (homepage) | `getEvSignals()` → `resolveOutcome()` | `market_prob = 1 / best live price` across `odds_snapshots`. Not margin-removed. Tooltip says so (`TOOLTIP.marketNow`). |
| "Best odds" (homepage) | `ValueSignalCard` → `OddsCell` | Partner bookmakers first, then best price (`lib/bestPrice.ts`). Partner prices link to `/go/<affiliateId>`; others show the name with no link. |
| "Value Signal" pill | `ValueSignalCard` → `ValueSignalPill` | Shown when an `ev_signals` doc has EV ≥ `MIN_EV` (0.05). The pill shows `model − market` in pp for the best-EV outcome. |
| "Compare books" | `ValueSignalCard` drawer | Client fetch of `/api/odds/[matchId]` (latest `odds_snapshots` row per bookmaker). |
| Match page | `app/matches/[matchId]/page.tsx` → `MatchLiveUpdater` → `MatchMarket` (`MatchOddsTable`, `BestOddsPanel`) | Server loads `getMatchDetail()`. The client fetches `/api/odds/[matchId]` once (`useOddsSnapshots`). Market now = `marketFromBest()` (1/best price); value signal is computed client-side from `evSignals` and the market. |
| Live strip | `LiveMatchesBar` | "Best odds / Go to …". Out of scope for this brief. |
| Affiliate redirect | `app/go/[bookmaker]/route.ts` | Fuzzy-matches the key to the `affiliates` collection (`lib/affiliates.ts`, fallback `data/affiliates.json`). Logs to `clicks` via `after()` (`lib/clicks.ts`), then 302s to the affiliate `href`. `/go/virginbet` already resolves to Virgin Bet's tracked link. |
| Feature flags | e.g. `lib/game.ts` | `process.env.X === "true"`. The existing ones are `NEXT_PUBLIC_*`. |
| Tests / CI | none | `package.json` only has `dev`, `build` and `start`. No test runner, linter or CI workflow. |
| Compliance text | `GlobalFooter` (site-wide 18+, BeGambleAware, commission wording); promo components | Existing affiliate links use `rel="sponsored nofollow" target="_blank"`, without `noopener`. |

**Sample data:**
- The sample events map to real site matches: `2026-12-10-UEL-jagiellonia-crystal-palace` and `2026-12-10-UEL-ac-milan-sunderland`.
- Expected figures check out against the sample:
  - Full Time probabilities: 0.188 / 0.227 / 0.585, i.e. 19% / 23% / 59%.
  - Kick-off: 3.90 / 3.90 / 1.77, i.e. 22% / 23% / 54%.
- `affiliate_odds_history` is not in the sample.

---

## 2. Design decisions

### Data access
- **New module `lib/affiliateOdds.ts`, server-only.**
  - It uses `getDb()` from `lib/data.ts` (no new `MongoClient`) and is read-only.
  - All lookups go `matchId → affiliate_event_map (status ∈ auto|manual) → eventId → markets`. No name matching.
  - Every function takes an `affiliate` argument (default `virginbet`), so LiveScore Bet can slot in later with the same shapes.
- **Batching for the homepage:** one aggregation per list.
  - `affiliate_event_map.find({ matchId: {$in}, status: {$in: ["auto","manual"]} })`.
  - Then `affiliate_markets.find({ eventId: {$in}, marketType: "1001159858" })`.
  - Projections throughout. The homepage only needs the Full Time market, never all 12.
- **Normalisation in one place:**
  - BSON dates become ISO strings, so the result is safe for `unstable_cache` and serialisation to the client.
  - `outcomeType` HOME/TIE/AWAY maps to `home/draw/away`.
  - `odds: null` or `suspended: true` becomes a `suspended` state with no price.
- **Pure helpers in `lib/affiliateMarket.ts`**, unit-tested and with no DB imports:
  - `marketProbFromFeed()`: uses `probability`, never `1/odds`.
  - `isFresh(updatedAt, now, 15 min)`.
  - `valueGapPp(model, probability)`.
  - `buildGoHref(...)`.
  - `selectionIdIsValid()`: checks `^SBTS_\d+_\d+$`.

### Caching
- Feed reads are cached with `unstable_cache` for 30s, under their own keys (`affiliate-ft-v1`, `affiliate-match-v1`). Feed prices move faster than our 60s signal cache.
- **The freshness rule (hide a price more than 15 minutes old) runs on every request, outside the cache**, the same way the kick-off filter does today. A cached price can therefore never display past its 15-minute limit.
- Kick-off prices never change once written, so they're cached for 1h.
- Payload size stays small (well under Vercel's 2 MB cache item limit): homepage data is the Full Time market only, and the match page holds one match's markets.

### Feature flag wiring
- **`FEATURE_AFFILIATE_LIVE_ODDS`** is server-only, read in one helper (`lib/flags.ts` → `affiliateLiveOddsEnabled()`).
- **No client flag needed:**
  - Server loaders only attach feed data when the flag is on.
  - Components render the new UI only when that data is present.
  - Flag off means no feed data is passed and the markup is identical.
- **Match page polling** runs only when the server provided feed data. The polling API route returns 404 when the flag is off, the same convention as the game routes.
- **`/go/virginbet?sel=…`:** with the flag off, or without `sel`, behaviour is unchanged (the existing affiliate redirect).

### Compliance and accessibility
- New price links use `rel="sponsored nofollow noopener"`, `target="_blank"`, a visible focus ring (the existing `focus-visible` utilities), and an `aria-label` with bookmaker, price, outcome and time.
- Suspended prices render as a disabled `<span>` showing "Suspended": never a link, never 0.
- Every feed price carries its time ("live · 12s ago" / "at 17:41").
- The existing 18+, BeGambleAware and commission wording stays wherever prices appear. The site-wide footer already covers this.
- A compact "18+ · Ad" marker sits beside new price blocks, matching `AffiliateCta`.

---

## 3. Phases: files to add or change

### Phase 1: data access (no UI change)
| Action | File |
| --- | --- |
| add | `lib/flags.ts`: `affiliateLiveOddsEnabled()` |
| add | `lib/affiliateTypes.ts`: types for events, markets, selections, kick-off prices and the map |
| add | `lib/affiliateMarket.ts`: pure helpers (see above) |
| add | `lib/affiliateOddsCore.ts`: lookup logic over a small `AffiliateStore` interface, with no MongoDB or Next.js imports, so it can be tested in memory |
| add | `lib/affiliateOdds.ts`: the MongoDB store, `unstable_cache` and the flag gate. Exposes `getLiveMarkets(matchIds[])` (Full Time only, batched, fresh only), `getMatchMarkets(matchId)` (all kept market types) and `getKickoffPrices(matchId)` |
| add | `scripts/seed-affiliate-sample.mjs`: loads the sample into a **non-production** DB. It refuses `edgeanalysts`. Options: `--shift-to-now`, `--copy-from <db>`, `--dry-run` (see section 5) |
| add | Test runner: Vitest, plus `"test"`, `"typecheck"` and `"seed:affiliate-sample"` scripts in `package.json` |
| add | `tests/affiliateMarket.test.ts`: probability vs odds, suspended handling, stale-price fallback, map status filtering (`review`/`nomatch` ignored), outcome mapping, the brief's expected figures |
| add | `tests/affiliateOdds.test.ts`: flag off never touches MongoDB; freshness applied per request; read errors return empty |
| add | `.github/workflows/ci.yml`: `npm ci`, `tsc --noEmit`, `npm test` on PRs |
| change | `.env.example`: document `FEATURE_AFFILIATE_LIVE_ODDS`, `VIRGINBET_BTAG`, `VIRGINBET_PREFILL_STAKE`, `LIVESCOREBET_BTAG`, `LIVESCOREBET_PREFILL_STAKE` |

### Phase 2: bet-slip deep links (`/go/virginbet`, `/go/livescorebet`)

Virgin Bet and LiveScore Bet use the same bet-slip link format. Only the base URL differs:

| Affiliate | Bet-slip URL (built server-side) |
| --- | --- |
| `virginbet` | `https://www.virginbet.com/dl/addtobetslip?selectionIds=<SEL>&betType=single&btag=<BTAG>` |
| `livescorebet` | `https://www.livescorebet.com/uk/dl/addtobetslip?selectionIds=<SEL>&betType=single&btag=<BTAG>` |

All other parameters are identical for both:
- `selectionIds` is the full selection id, prefix included.
- `betType` is always `single`.
- `btag` comes from server env.
- `stake` is only added when that affiliate's prefill env var is set.

Both go through the site's own redirect with the same query string:
`/go/<affiliate>?sel=…&event=…&match=…&mt=…&odds=…&src=…`.

| Action | File |
| --- | --- |
| add | `lib/affiliateDeepLink.ts`: one config table plus one builder, so adding a bookmaker is a single entry rather than a new code path. The table below shows the config. |
| change | `app/go/[bookmaker]/route.ts`: when `bookmaker` has an entry in `DEEP_LINKS`, the flag is on, and `sel` is present, it validates `sel`, logs the click, then 302s to `buildBetSlipUrl(bookmaker, sel)`. An invalid `sel` → 400. Without `sel`, with the flag off, or for any other bookmaker → today's behaviour (the existing affiliate redirect). A missing btag env → fall back to today's redirect and log a warning. It never builds a link without a btag. |
| add | `lib/affiliateClicks.ts`: inserts into `affiliate_clicks` `{ts, affiliate, selectionId, eventId, matchId, marketType, odds, src, referer, uaHash}`. `affiliate` is `virginbet` or `livescorebet`. The UA is hashed with SHA-256 plus a server salt (`AFFILIATE_CLICK_SALT`); IP is not stored. Malformed params are stored as null. It runs in `after()` so the redirect isn't delayed. |
| add | `tests/goDeepLink.test.ts`: a table-driven test run for **both** affiliates: valid id → exact URL with the right base and btag; stake only when the env var is set; invalid id → 400; click logged exactly once with the correct `affiliate`; no `sel` → unchanged redirect; flag off → unchanged redirect; an unknown bookmaker with `sel` → unchanged redirect, with `sel` ignored. |

The `DEEP_LINKS` config in `lib/affiliateDeepLink.ts`:

```ts
const DEEP_LINKS = {
  virginbet:    { base: "https://www.virginbet.com/dl/addtobetslip",       btagEnv: "VIRGINBET_BTAG",    stakeEnv: "VIRGINBET_PREFILL_STAKE" },
  livescorebet: { base: "https://www.livescorebet.com/uk/dl/addtobetslip", btagEnv: "LIVESCOREBET_BTAG", stakeEnv: "LIVESCOREBET_PREFILL_STAKE" },
} as const;
```

Ids are validated against `^SBTS_\d+_\d+$`. Phases 3 and 4 only render LiveScore Bet buttons once `affiliate-feed` writes `affiliate = livescorebet` data. The redirect is ready before then.

### Phase 3: homepage list
| Action | File |
| --- | --- |
| change | `lib/types.ts`: optional `feed?: { odds, probability, selectionId, eventId, marketType, updatedAt, suspended }` on `EvOutcome`. Optional, so flag-off output is identical. |
| change | `lib/data.ts`: `getEvSignals()` wrapper. After the cached build, if the flag is on, attach `getLiveMarkets()` per match and apply freshness per request. When a feed price is fresh, `market_prob` comes from `probability`. |
| change | `components/ValueSignalCard.tsx`: "Market now" cell shows the feed probability with a time label; the pill gap is `EdgeIQ% − probability×100`; the Best odds cell shows the Virgin Bet deep link when it's the best or only live price; "Suspended" state; "Price moved" marker. |
| check | `components/InsightsFixtures.tsx` renders the same card, so feed data would appear on Insights too. Gate with a prop if Insights should stay as it is (open question 6). |

### Phase 4: match page
| Action | File |
| --- | --- |
| change | `app/matches/[matchId]/page.tsx`: load `getMatchMarkets` and `getKickoffPrices` server-side when the flag is on; pass them as props |
| change | `components/MatchLiveUpdater.tsx`: feed-based market and value signal; poll the new route every 20s only while `PRE`, stopping at kick-off |
| change | `components/MatchMarket.tsx`: `MatchOddsTable` gets the live market %, value signal and a Virgin Bet button; `BestOddsPanel` gets a live "Go to Virgin Bet" row per outcome above the existing rows, which keep their own time |
| add | `components/MoreMarkets.tsx`: the kept market types, each selection a deep link, suspended selections disabled. Model figures alongside where available (open question 4). |
| add | `components/KickoffMarketCard.tsx`: kick-off odds and probability; result marker from `matches`, not from the feed |
| add | `app/api/affiliate-odds/[matchId]/route.ts`: the poll endpoint; 404 when the flag is off; `Cache-Control: s-maxage=15` |

### Phases 3–4: as built (defaults taken for open questions)
- **Homepage only (Q6):** the feed overlay runs in `app/page.tsx` (`withAffiliateOdds`), not inside `getEvSignals()`, so Insights and every other caller see exactly today's data. Pure logic in `lib/affiliateSignals.ts`.
- **Value qualification (Q3):** option (a). `hasValue` still comes from `ev_signals`; only the displayed gap uses the feed's `probability`.
- **Price moved (Q5):** baseline = the latest unsuspended `affiliate_odds_history` price at or before `predictions.frozenAt`, margin removed. If history is empty, no marker shows. It does not fall back to "since first seen".
- **Model figures (Q4):** Full Time, Double Chance and Draw No Bet come from `probs`. Total Goals, team goals, BTTS and Correct Score are derived from `predictions.lambdas` (independent Poisson, `lib/modelMarkets.ts`) when that field exists. Corners, cards and half-time markets have no model figure.
- **Compare books (Q10):** unchanged.
- **Match page:**
  - The server loads markets, kick-off prices and lambdas only when the flag is on and the match is linked. Otherwise the `affiliate` prop is absent and the page is unchanged.
  - Polling: `/api/affiliate-odds/<matchId>` every 20s while pre-match. It stops at kick-off and skips while the tab is hidden. The route uses `s-maxage=15`.
  - Every feed price is hidden once its `updatedAt` is over 15 minutes old.
  - More markets shows pre-match only.
  - The kick-off card shows once the match is live or finished.
- **Click `src` values:** `home-card`, `match-odds`, `match-best-odds`, `match-more-markets`, and `staging-check` (diagnostic endpoint).

### Phase 5: track record
| Action | File |
| --- | --- |
| add | `lib/marketComparison.ts`: for each settled match with kick-off prices, the probability EdgeIQ gave the actual result and the probability the kick-off market gave it. Summary: number of matches compared, % where EdgeIQ was closer, mean log-loss for each. Server-side, `unstable_cache` 1h, tagged so `/api/revalidate/track-record` refreshes it. |
| change | `app/track-record/page.tsx` + `components/track-record/*`: an "EdgeIQ vs the kick-off market" section, flag-gated |

---

## 4. Test approach

- **Unit (Vitest):**
  - The pure helpers.
  - The `/go` route handler, called directly with a `NextRequest` and the DB click writer mocked.
  - Loaders tested against fixture data from `affiliate-sample-data.json`, with the DB mocked at the `getDb()` boundary.
- **Fixed clock:** freshness and kick-off logic take `now` as a parameter, so tests can pin it to 10 Dec 2026 14:58.
- **Seeded staging check:** this is needed because the sample matches kicked off on 10 Dec.
  - The seed script loads the sample into the staging DB.
  - It sets `affiliate_event_map.matchId` to the real ids.
  - With `--shift-to-now`, it moves `kickoffUtc`, `startTime` and `updatedAt` forward by the same offset, so the events look upcoming and fresh.
  - With `--shift-to-now`, it also writes copies of those two matches and their predictions into the staging DB, so they appear in the upcoming list.
- **"Done means" checks:**
  - Jagiellonia v Crystal Palace shows 19% / 23% / 59%, VB 4.70 / 3.95 / 1.64, +31pp.
  - The Palace button resolves to `…selectionIds=SBTS_2_4434100498&betType=single&btag=<BTAG>`.
  - The kick-off card shows 3.90 / 3.90 / 1.77 (22% / 23% / 54%).
  - Automated as unit tests, and checked by eye on staging.
- **Flag off = no change:**
  - Screenshot comparison of the homepage and a match page, flag on vs off, on staging.
  - A test asserting `getEvSignals()` output is deep-equal with the flag off.
- **Accessibility:** Lighthouse on the homepage and a match page before and after; new links keyboard-reachable with visible focus.

---

## 5. Open questions

1. **Seed target database.** There is currently one Atlas database (`edgeanalysts`), shared by production and staging. The seed script must not write to production. Should staging get its own DB (`MONGODB_DB=edgeanalysts_staging`, with copies of the read collections), or should seeding target a local MongoDB? Until this is settled, the script refuses to run against `edgeanalysts`.
2. **What `updatedAt` means.** In the sample, market `updatedAt` is 13:33 UTC but the data is described as "as at 14:58". If `updatedAt` only changes when a price changes, the 15-minute freshness rule would hide prices that are actually current. Can `affiliate-feed` write a heartbeat field (e.g. `lastSeenAt`) per market or event, so freshness measures feed health and not price movement?
3. **Value signal qualification.** Today a match is a "value" match only when the pipeline's `ev_signals` clears EV ≥ 5%. With the feed, should:
   - (a) qualification stay with `ev_signals`, with only the displayed gap recomputed from `probability`; or
   - (b) a match also qualify (or stop qualifying) on the feed price?

   Recommend (a) for Phase 3.
4. **Model figures for "More markets".** The site does not currently read `lambdas` or any O2.5, BTTS, scoreline, corners or cards figures from `predictions`; `MatchPrediction` exposes only `probs`. Are these fields present on `predictions` documents? Should O2.5 and BTTS be derived from `lambdas` (Poisson) on the site, or written by the pipeline?
5. **"Price moved" baseline.** "Moved ≥ 3 points since the prediction was logged" needs the price at `predictions.frozenAt`. The only source is `affiliate_odds_history`, which is optional and absent from the sample. Is the history collection going to be populated? If not, the alternative is "moved since first seen".
6. **Insights odds feed.** It uses the same card. Show feed prices there too, or keep Phase 3 to the homepage only?
7. **btags.** `VIRGINBET_BTAG` and `LIVESCOREBET_BTAG` must be set in Vercel (Production + Preview). Is each one the same tag as in that bookmaker's `href` in the `affiliates` collection?
   - LiveScore Bet isn't in the local `data/affiliates.json` fallback; it only exists in the Mongo collection.
   - Does LiveScore Bet also need its own pre-filled-stake confirmation, like Virgin Bet?
11. **LiveScore Bet selection ids.** Are they the same `SBTS_<n>_<n>` format as Virgin Bet, which is the same platform? If not, `DEEP_LINKS` needs a per-affiliate id pattern. Please send one sample LiveScore Bet selection id, or a working bet-slip link, to confirm.
8. **Indexes.** The reads need indexes on:
   - `affiliate_event_map {matchId, status}` and `{eventId}`
   - `affiliate_markets {eventId, marketType}`
   - `affiliate_kickoff_prices {eventId}`
   - `affiliate_clicks {ts}`

   Are these created by `affiliate-feed`, or should this repo ship an index script?
9. **`noopener` on existing links.** New links get `noopener` per the brief. Should existing affiliate links be updated too? That would be a separate small PR, and it changes nothing visible.
10. **"Compare books" drawer.** Not mentioned in the brief. Should the Virgin Bet feed price appear there as a row when the flag is on?
