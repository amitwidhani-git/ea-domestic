import type { MetadataRoute } from "next";
import { getDb, getArticles } from "@/lib/data";
import { LEAGUE_CODES, leagueHubPath } from "@/lib/leagues";
import { articleDates } from "@/lib/matchReports/sitemap";

// Served at /sitemap.xml. Rebuilt at most once an hour so new fixtures are
// listed days before kick-off.
export const revalidate = 3600;

const BASE = "https://www.edgeanalysts.com";
const DAY = 24 * 60 * 60 * 1000;
const url = (path: string) => `${BASE}${encodeURI(path)}`;

// Core pages. Offers, cookies, the game, live and /go/ are left out on purpose.
const STATIC_PAGES: { path: string; changeFrequency: "hourly" | "daily" | "weekly" | "monthly"; priority: number }[] = [
  { path: "/", changeFrequency: "hourly", priority: 1 },
  { path: "/insights", changeFrequency: "hourly", priority: 0.9 },
  { path: "/schedule", changeFrequency: "hourly", priority: 0.8 },
  { path: "/track-record", changeFrequency: "daily", priority: 0.8 },
  { path: "/results", changeFrequency: "daily", priority: 0.6 },
  { path: "/teams", changeFrequency: "weekly", priority: 0.6 },
  { path: "/about", changeFrequency: "monthly", priority: 0.4 },
  { path: "/faqs", changeFrequency: "monthly", priority: 0.4 },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const d = await getDb();
  const now = Date.now();

  // Match pages: upcoming fortnight plus the last 30 days (post-match audits).
  const matches = await d
    .collection("matches")
    .find(
      { kickoffUtc: { $gte: new Date(now - 30 * DAY).toISOString(), $lte: new Date(now + 14 * DAY).toISOString() } },
      { projection: { _id: 1, kickoffUtc: 1, status: 1, league: 1 } },
    )
    .toArray();

  // Team pages: every team assigned to a league.
  const teams = await d
    .collection("teams")
    .find({ league: { $exists: true, $ne: null } }, { projection: { _id: 1 } })
    .toArray();

  const articles = await getArticles();
  const dates = await articleDates(d, matches.map((m) => String(m._id)));

  return [
    ...STATIC_PAGES.map((p) => ({ url: url(p.path), changeFrequency: p.changeFrequency, priority: p.priority })),
    // League hubs: only competitions with upcoming fixtures (empty hubs are noindexed).
    ...[...new Set(matches.filter((m) => String(m.kickoffUtc) >= new Date(now).toISOString()).map((m) => String(m.league)))]
      .filter((code) => (LEAGUE_CODES as string[]).includes(code))
      .map((code) => ({ url: url(leagueHubPath(code as (typeof LEAGUE_CODES)[number])), changeFrequency: "daily" as const, priority: 0.9 })),
    ...matches.map((m) => {
      const id = String(m._id);
      const upcoming = String(m.kickoffUtc) >= new Date(now).toISOString();
      const lastModified = dates.get(id);
      return {
        url: url(`/matches/${id}`),
        ...(lastModified && { lastModified }),
        changeFrequency: upcoming ? ("hourly" as const) : ("weekly" as const),
        priority: upcoming ? 0.9 : 0.5,
      };
    }),
    ...teams.map((t) => ({ url: url(`/teams/${String(t._id)}`), changeFrequency: "daily" as const, priority: 0.5 })),
    ...articles.map((a) => ({
      url: url(`/insights/articles/${a.slug}`),
      lastModified: new Date(a.published_at),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
  ];
}
