/** POST /api/unsubscribe — the button on /unsubscribe. A POST for the same reason as /api/subscribe/confirm. */
import { NextRequest, NextResponse, after } from "next/server";
import { syncPending, unsubscribeByToken } from "@/lib/newsletter";

export async function POST(req: NextRequest) {
  let result = "error";
  try {
    const token = String((await req.formData()).get("token") ?? "");
    result = (await unsubscribeByToken(token)) ? "done" : "invalid";
    after(syncPending);
  } catch (err) {
    console.error("Unsubscribe API error:", err);
  }
  return new NextResponse(null, { status: 303, headers: { Location: `/unsubscribe?result=${result}` } });
}
