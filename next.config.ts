import type { NextConfig } from "next";
// Email sign-up: on for preview builds (staging included), off on the live site
// unless the variable is set there. See lib/subscribeFlag.ts.
const subscribeEnabled = process.env.NEXT_PUBLIC_SUBSCRIBE_ENABLED || String(process.env.VERCEL_ENV === "preview");

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_SUBSCRIBE_ENABLED: subscribeEnabled },
  async redirects() {
    return [
      // Live hub retired (22 Nov 2026): live matches now open their own match page,
      // which carries the Live now rail. The route files stay; this 301 sits in front.
      { source: "/live", destination: "/#live", statusCode: 301 },
    ];
  },
};
export default nextConfig;
