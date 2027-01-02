import type { Metadata } from "next";
import TokenActionPage from "@/components/TokenActionPage";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false }, referrer: "no-referrer" };

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { token, result } = await searchParams;
  if (result === "done") return <TokenActionPage title="You're unsubscribed" text="We won't send you any more weekly emails." />;
  if (result === "error") return <TokenActionPage title="Something went wrong" text="We couldn't unsubscribe you just now. Please try the link again in a few minutes, or email contactus@edgeanalysts.com and we'll do it for you." />;
  if (typeof token === "string" && token) {
    return (
      <TokenActionPage title="Unsubscribe" text="Press the button to stop getting our weekly email."
        form={{ action: "/api/unsubscribe", token, button: "Unsubscribe" }} />
    );
  }
  return <TokenActionPage title="This link isn't valid" text="Please use the unsubscribe link in our latest email, or email contactus@edgeanalysts.com and we'll do it for you." />;
}
