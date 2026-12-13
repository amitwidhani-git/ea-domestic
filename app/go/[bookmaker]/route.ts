import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { getAffiliateForBookmaker } from "@/lib/affiliates";
import { recordClick } from "@/lib/clicks";
import { affiliateLiveOddsEnabled } from "@/lib/flags";
import { buildBetSlipUrl, isDeepLinkAffiliate, isValidSelectionId } from "@/lib/affiliateDeepLink";
import { buildAffiliateClick, recordAffiliateClick } from "@/lib/affiliateClicks";

export async function GET(req: NextRequest, { params }: { params: Promise<{ bookmaker: string }> }) {
  const { bookmaker } = await params;

  // Bet-slip deep link (/go/virginbet?sel=SBTS_…, /go/livescorebet?sel=…): only
  // for deep-link affiliates, with the flag on and a `sel` present. Without
  // `sel`, with the flag off, or for any other bookmaker, behaviour is unchanged.
  const sel = req.nextUrl.searchParams.get("sel");
  const key = bookmaker.toLowerCase();
  if (sel !== null && isDeepLinkAffiliate(key) && affiliateLiveOddsEnabled()) {
    if (!isValidSelectionId(sel)) {
      return NextResponse.json({ error: "invalid selection id" }, { status: 400 });
    }
    const slip = buildBetSlipUrl(key, sel);
    if (slip) {
      const click = buildAffiliateClick(key, sel, req.nextUrl.searchParams, {
        referer: req.headers.get("referer"),
        userAgent: req.headers.get("user-agent"),
      });
      after(() => recordAffiliateClick(click));
      return NextResponse.redirect(slip, 302);
    }
    // No btag configured: never send a link that can't earn. Fall through to the
    // existing affiliate redirect below.
    console.warn(`go/${key}: no btag configured for deep links; using the affiliate link instead`);
  }

  // Callers (odds/value-signal cards) pass the raw odds-feed key (e.g. "betano_uk"),
  // not necessarily our affiliate id ("betano") — resolve with the same fuzzy
  // id/name/alias matching used for EV card CTAs (includes an exact-id match too).
  const target = await getAffiliateForBookmaker(bookmaker);
  if (!target) return NextResponse.redirect(new URL("/", req.url));
  after(() => recordClick({ event: "affiliate_click", bookmaker: target.id, referer: req.headers.get("referer"), ua: req.headers.get("user-agent"), ts: new Date() }));
  return NextResponse.redirect(target.href, 302);
}
