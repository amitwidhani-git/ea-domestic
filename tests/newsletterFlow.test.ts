/**
 * The full sign-up journey against a real MongoDB. Skipped unless
 * MONGODB_TEST_URI points at a throwaway server, for example:
 *   docker run -d -p 27099:27017 mongo:7
 *   MONGODB_TEST_URI=mongodb://127.0.0.1:27099 npx vitest run tests/newsletterFlow.test.ts
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MongoClient, Db } from "mongodb";

const uri = process.env.MONGODB_TEST_URI;
const sent: { url: string; body: { to?: { email: string }[]; textContent?: string } }[] = [];
let brevoStatus = 201;

describe.skipIf(!uri)("newsletter journey", () => {
  let client: MongoClient, d: Db;
  let n: typeof import("@/lib/newsletter");
  const SITE = "https://staging.edgeanalysts.com";
  const T0 = new Date();
  const later = (ms: number) => new Date(T0.getTime() + ms);
  const token = () => sent.filter((s) => s.body.textContent).at(-1)!.body.textContent!.match(/token=([0-9a-f]{64})/)![1];
  const get = (email = "a@b.co") => d.collection<{ _id: string; [k: string]: unknown }>("newsletter_subscribers_staging").findOne({ _id: email });

  beforeAll(async () => {
    vi.stubEnv("MONGODB_URI", uri!);
    vi.stubEnv("MONGODB_DB", "newsletter_test");
    vi.stubEnv("BREVO_API_KEY", "key");
    vi.stubEnv("BREVO_STAGING_LIST_ID", "9");
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(brevoStatus === 204 ? null : "{}", { status: brevoStatus });
    });
    n = await import("@/lib/newsletter");
    d = await (await import("@/lib/data")).getDb();
    client = (await global._eaMongoClient)!;
  });
  beforeEach(async () => {
    sent.length = 0;
    brevoStatus = 201;
    for (const c of ["newsletter_subscribers_staging", "newsletter_attempts_staging"]) await d.collection(c).deleteMany({});
  });
  afterAll(async () => { await d.dropDatabase(); await client.close(); });

  it("confirms, welcomes, unsubscribes and lets someone back in only by confirming again", async () => {
    expect(await n.requestSubscription("a@b.co", "match", SITE, T0)).toBe(true);
    expect(await get()).toMatchObject({ status: "pending" });
    const confirm = token();
    expect(await n.confirmSubscription(confirm, SITE, T0)).toBe(true);
    expect(await n.confirmSubscription(confirm, SITE, T0)).toBe(true); // pressed twice
    const doc = await get();
    expect(doc).toMatchObject({ status: "subscribed" });
    expect(doc).not.toHaveProperty("purgeAt");
    expect(doc).not.toHaveProperty("brevoPending");
    expect(sent.map((s) => s.url.replace("https://api.brevo.com/v3", ""))).toEqual(["/smtp/email", "/contacts", "/smtp/email"]);

    await n.requestSubscription("a@b.co", "match", SITE, later(3_600_000)); // already on the list
    expect(sent).toHaveLength(3);

    const unsub = token();
    expect(await n.unsubscribeByToken(unsub)).toBe(true);
    expect(await n.unsubscribeByToken(unsub)).toBe(true);
    expect(await get()).toMatchObject({ status: "unsubscribed", unsubscribeSource: "link" });
    expect(await n.confirmSubscription(confirm, SITE, T0)).toBe(false); // old link is dead

    await n.requestSubscription("a@b.co", "match", SITE, later(7_200_000));
    expect(await get()).toMatchObject({ status: "unsubscribed" });
    expect(await n.confirmSubscription(token(), SITE, later(7_200_000))).toBe(true);
    expect(await get()).toMatchObject({ status: "subscribed" });
  });

  it("doesn't resend straight away, and only the newest unexpired link works", async () => {
    await n.requestSubscription("a@b.co", "match", SITE, T0);
    const first = token();
    await n.requestSubscription("a@b.co", "match", SITE, later(60_000));
    expect(sent).toHaveLength(1);
    await n.requestSubscription("a@b.co", "match", SITE, later(700_000));
    expect(sent).toHaveLength(2);
    expect(await n.confirmSubscription(first, SITE, later(700_000))).toBe(false);
    expect(await n.confirmSubscription(token(), SITE, later(49 * 3_600_000))).toBe(false);
  });

  it("allows an immediate retry when the email fails", async () => {
    brevoStatus = 500;
    expect(await n.requestSubscription("a@b.co", "match", SITE, T0)).toBe(false);
    brevoStatus = 201;
    expect(await n.requestSubscription("a@b.co", "match", SITE, later(1000))).toBe(true);
  });

  it("retries an unsubscribe that Brevo missed", async () => {
    await n.requestSubscription("a@b.co", "match", SITE, T0);
    await n.confirmSubscription(token(), SITE, T0);
    brevoStatus = 500;
    await n.markInactive("a@b.co", "unsubscribed", "link");
    expect(await get()).toMatchObject({ status: "unsubscribed", brevoPending: true });
    brevoStatus = 204;
    await n.syncPending();
    expect(await get()).not.toHaveProperty("brevoPending");
    expect(sent.at(-1)).toMatchObject({ url: "https://api.brevo.com/v3/contacts/a%40b.co", body: { unlinkListIds: [9] } });
  });

  it("limits requests per visitor", async () => {
    const results = [];
    for (let i = 0; i < 11; i++) results.push(await n.allowRequest("1.2.3.4", T0));
    expect(results.filter(Boolean)).toHaveLength(10);
    expect(await n.allowRequest("5.6.7.8", T0)).toBe(true);
  });
});
