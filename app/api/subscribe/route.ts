/**
 * POST /api/subscribe — asks for a confirmation email. The answer is the same
 * whether or not the address is already on the list, so it can't be used to
 * find out who subscribes.
 */
import { NextRequest, NextResponse, after } from "next/server";
import { brevoReady } from "@/lib/brevo";
import { allowRequest, cleanEmail, requestSubscription, syncPending } from "@/lib/newsletter";
import { siteUrl } from "@/lib/siteUrl";
import { SUBSCRIBE_ENABLED } from "@/lib/subscribeFlag";

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  if (!SUBSCRIBE_ENABLED) return fail("Not found", 404);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const email = cleanEmail(body?.email);
  if (!email) return fail("Enter a valid email address.", 400);
  if (body?.consent !== true) return fail("Please tick the box to continue.", 400);
  // Hidden field that people never see. Bots that fill it in get a normal-looking answer.
  if (body?.website) return NextResponse.json({ status: "check_inbox" });

  if (!brevoReady()) {
    console.error("Newsletter sign-up is on but Brevo is not configured");
    return fail("Sign-up isn't available right now. Please try again later.", 503);
  }

  try {
    const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";
    if (!(await allowRequest(ip))) return fail("Too many attempts. Please try again in an hour.", 429);

    const source = typeof body?.source === "string" && /^[a-z-]{1,30}$/.test(body.source) ? body.source : "unknown";
    const ok = await requestSubscription(email, source, siteUrl(req.headers.get("host")));
    after(syncPending);
    return ok ? NextResponse.json({ status: "check_inbox" }) : fail("We couldn't send your confirmation email. Please try again.", 502);
  } catch (err) {
    console.error("Subscribe API error:", err);
    return fail("Something went wrong. Please try again.", 500);
  }
}
