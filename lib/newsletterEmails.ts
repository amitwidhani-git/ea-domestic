/** The two automatic emails: "confirm your address" and "you're in". Links are built by us, never from user input. */
import type { EmailContent } from "./brevo";

const LEGAL = "Edge Analysts Ltd · Company No. 17294865 · Registered in England and Wales";

function layout(heading: string, body: string, footer: string): string {
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#f3f3f0;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px">
<tr><td style="padding:22px 28px;background:#111111;border-radius:12px 12px 0 0;color:#ffffff;font-size:17px;font-weight:bold">Edge Analysts</td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 14px;font-size:22px;line-height:1.3">${heading}</h1>${body}</td></tr>
<tr><td style="padding:18px 28px 24px;border-top:1px solid #e6e6e2;font-size:12px;line-height:1.6;color:#5c5c58">${footer}<br>18+ · Gamble responsibly · <a href="https://www.begambleaware.org" style="color:#5c5c58">BeGambleAware.org</a><br>${LEGAL}</td></tr>
</table></td></tr></table></body></html>`;
}

const p = (s: string) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6">${s}</p>`;

export function confirmEmail(url: string): EmailContent {
  const ignore = "If you didn't ask for this, ignore it and you won't hear from us again.";
  return {
    subject: "Confirm your email for Edge Analysts",
    html: layout(
      "One click to confirm",
      p("Thanks for asking for our free weekly email. Confirm your address and we'll add you to the list.") +
        `<p style="margin:22px 0"><a href="${url}" style="display:inline-block;padding:13px 24px;background:#00d68f;border-radius:8px;color:#06231a;font-size:15px;font-weight:bold;text-decoration:none">Confirm my email</a></p>` +
        p("The link works for 48 hours."),
      ignore,
    ),
    text: `Thanks for asking for our free weekly email.\n\nConfirm your address (the link works for 48 hours):\n${url}\n\n${ignore}\n\n18+ · Gamble responsibly · BeGambleAware.org\n${LEGAL}`,
  };
}

export function welcomeEmail(unsubscribeUrl: string): EmailContent {
  return {
    subject: "You're on the list",
    html: layout(
      "You're on the list",
      p("Your address is confirmed. We'll send you one email a week with our picks for the weekend and an honest look at how last week's did.") +
        p(`Until then, every prediction we've made is on our <a href="https://www.edgeanalysts.com/track-record" style="color:#00734d">track record</a>, right or wrong.`),
      `You're getting this because you signed up at edgeanalysts.com. <a href="${unsubscribeUrl}" style="color:#5c5c58">Unsubscribe</a>`,
    ),
    text: `Your address is confirmed. We'll send you one email a week with our picks for the weekend and an honest look at how last week's did.\n\nOur track record: https://www.edgeanalysts.com/track-record\n\nUnsubscribe: ${unsubscribeUrl}\n\n18+ · Gamble responsibly · BeGambleAware.org\n${LEGAL}`,
  };
}
