"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { GoogleAnalytics } from "@next/third-parties/google";
import { hasAnalyticsConsent, CONSENT_EVENT } from "@/lib/consent";

export default function Analytics() {
  const pathname = usePathname();
  const [consent, setConsent] = useState(false);

  useEffect(() => {
    setConsent(hasAnalyticsConsent());
    const handler = () => setConsent(hasAnalyticsConsent());
    window.addEventListener(CONSENT_EVENT, handler);
    return () => window.removeEventListener(CONSENT_EVENT, handler);
  }, []);

  const gaId = process.env.NEXT_PUBLIC_GA_ID;
  // These two addresses carry a private link token, which must not reach Google.
  const isPrivate = pathname === "/unsubscribe" || pathname === "/subscribe/confirm";
  if (!consent || !gaId || isPrivate) return null;
  return <GoogleAnalytics gaId={gaId} />;
}
