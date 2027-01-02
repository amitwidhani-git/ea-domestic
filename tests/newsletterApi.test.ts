import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => { void fn(); } }));
const flag = vi.hoisted(() => ({ SUBSCRIBE_ENABLED: true }));
vi.mock("@/lib/subscribeFlag", () => ({ get SUBSCRIBE_ENABLED() { return flag.SUBSCRIBE_ENABLED; }, CONSENT_TEXT: "consent" }));
vi.mock("@/lib/data", () => ({ getDb: vi.fn() }));
const lib = vi.hoisted(() => ({
  allowRequest: vi.fn(async () => true),
  requestSubscription: vi.fn(async () => true),
  markInactive: vi.fn(async () => {}),
  syncPending: vi.fn(async () => {}),
}));
vi.mock("@/lib/newsletter", async (orig) => ({ ...(await orig<typeof import("@/lib/newsletter")>()), ...lib }));

const { POST: subscribe } = await import("@/app/api/subscribe/route");
const { POST: webhook } = await import("@/app/api/brevo/webhook/route");
const { addToList, brevoReady, removeFromList } = await import("@/lib/brevo");
const { cleanEmail } = await import("@/lib/newsletter");
const { siteUrl } = await import("@/lib/siteUrl");
const { NextRequest } = await import("next/server");

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`https://staging.edgeanalysts.com${path}`, { method: "POST", body: JSON.stringify(body), headers });
const good = { email: " Fan@Example.com ", consent: true, source: "match" };

beforeEach(() => {
  vi.clearAllMocks();
  flag.SUBSCRIBE_ENABLED = true;
  vi.stubEnv("BREVO_API_KEY", "key");
  vi.stubEnv("BREVO_LIST_ID", "2");
  vi.stubEnv("BREVO_WEBHOOK_SECRET", "s3cret");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("POST /api/subscribe", () => {
  it("does nothing while the switch is off", async () => {
    flag.SUBSCRIBE_ENABLED = false;
    expect((await subscribe(post("/api/subscribe", good))).status).toBe(404);
    expect(lib.requestSubscription).not.toHaveBeenCalled();
  });

  it("requires a valid email and the ticked box", async () => {
    expect((await subscribe(post("/api/subscribe", { ...good, email: "nope" }))).status).toBe(400);
    expect((await subscribe(post("/api/subscribe", { ...good, consent: "yes" }))).status).toBe(400);
    expect(lib.requestSubscription).not.toHaveBeenCalled();
  });

  it("sends the confirmation with a cleaned address", async () => {
    const res = await subscribe(post("/api/subscribe", good, { host: "staging.edgeanalysts.com" }));
    expect(await res.json()).toEqual({ status: "check_inbox" });
    expect(lib.requestSubscription).toHaveBeenCalledWith("fan@example.com", "match", "https://staging.edgeanalysts.com");
  });

  it("ignores bots, and limits repeat requests", async () => {
    expect((await subscribe(post("/api/subscribe", { ...good, website: "x" }))).status).toBe(200);
    lib.allowRequest.mockResolvedValueOnce(false);
    expect((await subscribe(post("/api/subscribe", good))).status).toBe(429);
    expect(lib.requestSubscription).not.toHaveBeenCalled();
  });

  it("says so when Brevo is missing or the email fails", async () => {
    lib.requestSubscription.mockResolvedValueOnce(false);
    expect((await subscribe(post("/api/subscribe", good))).status).toBe(502);
    vi.stubEnv("BREVO_API_KEY", "");
    expect((await subscribe(post("/api/subscribe", good))).status).toBe(503);
  });
});

describe("POST /api/brevo/webhook", () => {
  const send = (event: string, auth?: string) =>
    webhook(post("/api/brevo/webhook", { event, email: "Fan@example.com" }, auth ? { authorization: auth } : {}));

  it("refuses calls without the right token, or when none is set", async () => {
    expect((await send("spam")).status).toBe(401);
    expect((await send("spam", "Bearer wrong")).status).toBe(401);
    vi.stubEnv("BREVO_WEBHOOK_SECRET", "");
    expect((await send("spam", "Bearer ")).status).toBe(401);
    expect(lib.markInactive).not.toHaveBeenCalled();
  });

  it.each([["unsubscribe", "unsubscribed"], ["unsubscribed", "unsubscribed"], ["spam", "unsubscribed"], ["hard_bounce", "bounced"]])("handles %s", async (event, status) => {
    expect((await send(event, "Bearer s3cret")).status).toBe(200);
    expect(lib.markInactive).toHaveBeenCalledWith("fan@example.com", status, `brevo_${event}`);
  });

  it("ignores other events", async () => {
    for (const e of ["soft_bounce", "delivered", "constructor"]) expect((await send(e, "Bearer s3cret")).status).toBe(200);
    expect(lib.markInactive).not.toHaveBeenCalled();
  });
});

describe("Brevo lists", () => {
  it("never touches the live list from staging", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await addToList("a@b.co")).toBe(true);
    expect(await removeFromList("a@b.co")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("BREVO_STAGING_LIST_ID", "9");
    await addToList("a@b.co");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).listIds).toEqual([9]);
    vi.stubEnv("VERCEL_ENV", "production");
    await addToList("a@b.co");
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body)).listIds).toEqual([2]);
    vi.stubEnv("BREVO_LIST_ID", "");
    expect(brevoReady()).toBe(false);
  });
});

it("cleans emails and only trusts our own hosts", () => {
  expect(cleanEmail("a@b")).toBeNull();
  expect(cleanEmail({ $ne: null })).toBeNull();
  expect(cleanEmail("x<script>@b.co")).toBeNull();
  expect(siteUrl("evil.example")).toBe("https://www.edgeanalysts.com");
});
