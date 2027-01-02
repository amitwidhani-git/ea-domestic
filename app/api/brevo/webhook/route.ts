/**
 * POST /api/brevo/webhook — Brevo tells us about unsubscribes, spam reports and
 * bounces. In Brevo, give the webhook a bearer token equal to
 * BREVO_WEBHOOK_SECRET. Calls are refused if that is not set.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { cleanEmail, markInactive } from "@/lib/newsletter";

const digest = (s: string) => createHash("sha256").update(s).digest();

// Campaign emails send "unsubscribe"; one-off emails send "unsubscribed".
const ACTIONS: Record<string, "unsubscribed" | "bounced"> = {
  unsubscribe: "unsubscribed",
  unsubscribed: "unsubscribed",
  spam: "unsubscribed",
  hard_bounce: "bounced",
  invalid_email: "bounced",
};

export async function POST(req: NextRequest) {
  const secret = process.env.BREVO_WEBHOOK_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(digest(auth), digest(`Bearer ${secret}`))) {
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const email = cleanEmail(body?.email);
  const event = String(body?.event ?? "");
  const status = Object.hasOwn(ACTIONS, event) ? ACTIONS[event] : undefined;
  if (!email || !status) return NextResponse.json({ received: true });

  try {
    await markInactive(email, status, `brevo_${event}`);
    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("Brevo webhook error:", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 }); // Brevo tries again
  }
}
