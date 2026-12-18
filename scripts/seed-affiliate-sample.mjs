#!/usr/bin/env node
/**
 * Load docs/affiliate-odds/affiliate-sample-data.json into a NON-PRODUCTION
 * database, in the shapes affiliate-feed writes (dates as BSON Dates,
 * kickoffUtc as an ISO string), with the placeholder matchIds in
 * affiliate_event_map replaced by the real matches._id values.
 *
 * Usage:
 *   node scripts/seed-affiliate-sample.mjs --db <name> [--shift-to-now] [--copy-from <db>] [--dry-run]
 *
 *   --db <name>         Target database. Required. "edgeanalysts" (production) is refused.
 *   --shift-to-now      Move every timestamp forward by one offset so the latest sample
 *                       price is ~1 min old: the events then look upcoming (first kick-off
 *                       ~4h away, as in the sample) and fresh. Relative timings are kept.
 *                       Kick-off prices are not seeded in this mode (the match hasn't started).
 *   --copy-from <db>    Also copy the two sample matches (+ their predictions and teams)
 *                       from <db> (read-only) into the target, so they exist there. With
 *                       --shift-to-now their kickoffUtc moves too and status becomes SCHEDULED.
 *   --dry-run           Print what would be written; connect only if --copy-from is given.
 *
 * Reads MONGODB_URI from the environment or .env.local. Never prints the URI.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SAMPLE = path.join(ROOT, "docs", "affiliate-odds", "affiliate-sample-data.json");
const PRODUCTION_DBS = new Set(["edgeanalysts"]);

/** Real matches._id for each sample event (the sample carries placeholders). */
const MATCH_ID_BY_EVENT = {
  SBTE_2_1028946564: "2026-12-10-UEL-jagiellonia-crystal-palace",
  SBTE_2_1028946547: "2026-12-10-UEL-ac-milan-sunderland",
};

// ---------------------------------------------------------------- args / env
function parseArgs(argv) {
  const a = { db: null, shift: false, copyFrom: null, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--db") a.db = argv[++i];
    else if (k === "--shift-to-now") a.shift = true;
    else if (k === "--copy-from") a.copyFrom = argv[++i];
    else if (k === "--dry-run") a.dryRun = true;
    else if (k === "--help" || k === "-h") { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]); process.exit(0); }
    else { console.error(`Unknown argument: ${k}`); process.exit(2); }
  }
  return a;
}

function mongoUri() {
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI;
  const f = path.join(ROOT, ".env.local");
  if (!fs.existsSync(f)) return null;
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^MONGODB_URI=(.*)$/);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return null;
}

// ---------------------------------------------------------------- transforms
const DATE_FIELDS = new Set(["startTime", "updatedAt", "takenAt"]);

/** Deep-convert the brief's date fields to Date, optionally shifted. kickoffUtc stays an ISO string (shifted). */
function reviveDates(value, offsetMs) {
  if (Array.isArray(value)) return value.map((v) => reviveDates(v, offsetMs));
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (DATE_FIELDS.has(k) && typeof v === "string") out[k] = new Date(Date.parse(v) + offsetMs);
    else if (k === "kickoffUtc" && typeof v === "string") out[k] = shiftIso(v, offsetMs);
    else out[k] = reviveDates(v, offsetMs);
  }
  return out;
}

/** Shift an ISO string, keeping the site's "…Z" second-precision format. */
function shiftIso(iso, offsetMs) {
  return new Date(Date.parse(iso) + offsetMs).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function computeOffset(sample) {
  const firstKickoff = Math.min(...sample.affiliate_events.map((e) => Date.parse(e.kickoffUtc)));
  const latestPrice = Math.max(...sample.affiliate_markets.map((m) => Date.parse(m.updatedAt)));
  // Prefer "prices ~1 minute old" so the 15-minute freshness rule shows them.
  const offset = Date.now() - 60_000 - latestPrice;
  return { offset, kickoffIn: Math.round((firstKickoff + offset - Date.now()) / 60_000) };
}

// ---------------------------------------------------------------- main
async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.db) { console.error("Refusing to run: --db <name> is required (a non-production database)."); process.exit(2); }
  if (PRODUCTION_DBS.has(args.db)) { console.error(`Refusing to write to production database "${args.db}". Use a staging or local database.`); process.exit(2); }
  if (args.copyFrom && args.copyFrom === args.db) { console.error("--copy-from must differ from --db."); process.exit(2); }

  const sample = JSON.parse(fs.readFileSync(SAMPLE, "utf8"));
  const { offset, kickoffIn } = args.shift ? computeOffset(sample) : { offset: 0, kickoffIn: null };

  const events = reviveDates(sample.affiliate_events, offset);
  const markets = reviveDates(sample.affiliate_markets, offset);
  const kickoff = reviveDates(sample.affiliate_kickoff_prices, offset);
  const maps = reviveDates(sample.affiliate_event_map, offset).map((m) => {
    const matchId = MATCH_ID_BY_EVENT[m.eventId];
    if (!matchId) throw new Error(`No real matchId known for ${m.eventId}`);
    return { ...m, matchId };
  });

  const plan = [
    ["affiliate_events", events, (d) => ({ affiliate: d.affiliate, brand: d.brand, eventId: d.eventId })],
    ["affiliate_markets", markets, (d) => ({ affiliate: d.affiliate, brand: d.brand, marketId: d.marketId })],
    // With --shift-to-now the matches look upcoming, so frozen kick-off prices would be
    // contradictory: only seed them when not shifting.
    ...(args.shift ? [] : [["affiliate_kickoff_prices", kickoff, (d) => ({ affiliate: d.affiliate, brand: d.brand, eventId: d.eventId })]]),
    ["affiliate_event_map", maps, (d) => ({ affiliate: d.affiliate, brand: d.brand, eventId: d.eventId })],
  ];

  console.log(`Target db: ${args.db}${args.shift ? ` | shifted: first kick-off in ${kickoffIn} min, prices ~1 min old` : ""}`);
  for (const [name, docs] of plan) console.log(`  ${name}: ${docs.length} docs`);
  for (const m of maps) console.log(`  map ${m.eventId} -> ${m.matchId} (${m.status})`);

  if (args.dryRun && !args.copyFrom) { console.log("Dry run: nothing written."); return; }

  const uri = mongoUri();
  if (!uri) { console.error("MONGODB_URI not set (env or .env.local)."); process.exit(2); }
  const { MongoClient } = await import("mongodb");
  const client = await new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 }).connect();
  try {
    const target = client.db(args.db);

    let copies = [];
    if (args.copyFrom) {
      const src = client.db(args.copyFrom);
      const matchIds = Object.values(MATCH_ID_BY_EVENT);
      const srcMatches = await src.collection("matches").find({ _id: { $in: matchIds } }).toArray();
      const srcPreds = await src.collection("predictions").find({ matchId: { $in: matchIds } }).toArray();
      const teamIds = [...new Set(srcMatches.flatMap((m) => [m.homeTeamId, m.awayTeamId]))];
      const srcTeams = await src.collection("teams").find({ _id: { $in: teamIds } }).toArray();
      const firstKickoff = Math.min(...sample.affiliate_events.map((e) => Date.parse(e.kickoffUtc)));
      const matchOffset = args.shift ? offset : 0;
      const shiftedMatches = srcMatches.map((m) => ({
        ...m,
        ...(args.shift ? { kickoffUtc: shiftIso(m.kickoffUtc ?? new Date(firstKickoff).toISOString(), matchOffset), status: "SCHEDULED", score: { home: null, away: null } } : {}),
      }));
      console.log(`  copy from ${args.copyFrom}: matches ${srcMatches.length}, predictions ${srcPreds.length}, teams ${srcTeams.length}`);
      copies = [["matches", shiftedMatches], ["predictions", srcPreds], ["teams", srcTeams]];
    }

    if (args.dryRun) { console.log("Dry run: nothing written."); return; }

    for (const [name, docs, key] of plan) {
      if (docs.length === 0) continue;
      const r = await target.collection(name).bulkWrite(docs.map((d) => ({ replaceOne: { filter: key(d), replacement: d, upsert: true } })));
      console.log(`  wrote ${name}: upserted ${r.upsertedCount}, replaced ${r.modifiedCount}`);
    }
    for (const [name, docs] of copies) {
      if (docs.length === 0) continue;
      const r = await target.collection(name).bulkWrite(docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })));
      console.log(`  wrote ${name}: upserted ${r.upsertedCount}, replaced ${r.modifiedCount}`);
    }
    console.log("Done.");
  } finally {
    await client.close();
  }
}

main().catch((err) => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
