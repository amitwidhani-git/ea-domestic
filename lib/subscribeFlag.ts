/**
 * Switch for everything to do with email sign-up (buttons, forms, /privacy and
 * the sign-up API). next.config.ts turns it on for preview builds, which
 * includes staging, and leaves it off on the live site until
 * NEXT_PUBLIC_SUBSCRIBE_ENABLED=true is set there. Confirm and unsubscribe
 * links keep working whatever the switch says.
 */
export const SUBSCRIBE_ENABLED = process.env.NEXT_PUBLIC_SUBSCRIBE_ENABLED === "true";

/** Shown beside the tick box and stored with each sign-up as proof of what they agreed to. */
export const CONSENT_TEXT =
  "I'm 18 or over and I'd like the free weekly email from Edge Analysts, which may include bookmaker links and offers.";
