import type { NextConfig } from "next";
// Email sign-up: on for every Vercel build except production (so on for staging), off on the live site
// unless the variable is set there. See lib/subscribeFlag.ts.
const subscribeEnabled = process.env.NEXT_PUBLIC_SUBSCRIBE_ENABLED || String(Boolean(process.env.VERCEL_ENV) && process.env.VERCEL_ENV !== "production");

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_SUBSCRIBE_ENABLED: subscribeEnabled },
  async redirects() {
    return [
      // Live hub retired (22 Nov 2026): live matches now open their own match page,
      // which carries the Live now rail. The route files stay; this 301 sits in front.
      { source: "/live", destination: "/#live", statusCode: 301 },
      // Schedule retired (2 Jan 2027): it duplicated Insights & Odds, the homepage and the league hubs,
      // and drew its fixtures in the browser, so search engines saw none. Insights is the matchday hub.
      { source: "/schedule", destination: "/insights", statusCode: 301 },
      // Results retired (2 Jan 2027): replaced by the Track Record page's Game record tab.
      { source: "/results", destination: "/track-record?tab=games", statusCode: 301 },
    ];
  },
};
export default nextConfig;
