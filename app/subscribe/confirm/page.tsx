import type { Metadata } from "next";
import TokenActionPage from "@/components/TokenActionPage";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false }, referrer: "no-referrer" };

export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token, result } = await searchParams;
  if (result === "done") return <TokenActionPage title="You're on the list" text="Your email is confirmed. Look out for your first weekly email." />;
  if (result === "error") return <TokenActionPage title="Something went wrong" text="We couldn't confirm your email just now. Please use the link in our email again in a few minutes." />;
  if (typeof token === "string" && token) {
    return (
      <TokenActionPage title="Confirm your email" text="Press the button to get our free weekly email. You can unsubscribe at any time."
        form={{ action: "/api/subscribe/confirm", token, button: "Confirm my email" }} />
    );
  }
  return <TokenActionPage title="This link has expired" text="Confirmation links work for 48 hours, and only the newest one counts. Sign up again and we'll send you a new one." />;
}
