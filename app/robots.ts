import type { MetadataRoute } from "next";

// Served at /robots.txt. Everything is crawlable except API routes and the
// affiliate redirects (/go/*), which have no content of their own. AI search
// crawlers (OAI-SearchBot, PerplexityBot, ClaudeBot, Google-Extended) fall under
// the "*" rule, so they are allowed too.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/go/"] }],
    sitemap: "https://www.edgeanalysts.com/sitemap.xml",
    host: "https://www.edgeanalysts.com",
  };
}
