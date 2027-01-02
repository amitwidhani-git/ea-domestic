/**
 * POST /api/subscribe/confirm — the button on /subscribe/confirm. It is a POST
 * because email security scanners open every link, and opening one must not
 * subscribe anybody.
 */
import { NextRequest, NextResponse, after } from "next/server";
import { confirmSubscription, syncPending } from "@/lib/newsletter";
import { siteUrl } from "@/lib/siteUrl";

export async function POST(req: NextRequest) {
  let result = "error";
  try {
    const token = String((await req.formData()).get("token") ?? "");
    result = (await confirmSubscription(token, siteUrl(req.headers.get("host")))) ? "done" : "expired";
    after(syncPending);
  } catch (err) {
    console.error("Confirm API error:", err);
  }
  return new NextResponse(null, { status: 303, headers: { Location: `/subscribe/confirm?result=${result}` } });
}
