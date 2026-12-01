import type { Metadata } from "next";
import NavLogo from "@/components/NavLogo";
import NavTabs from "@/components/NavTabs";
import MobileNav from "@/components/MobileNav";
import ThemeToggle from "@/components/ThemeToggle";
import SubscribeModal, { SubscribeButton } from "@/components/SubscribeModal";
import GlobalFooter from "@/components/GlobalFooter";
import CookieConsentBanner from "@/components/CookieConsentBanner";
import Analytics from "@/components/Analytics";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.edgeanalysts.com"),
  title: {
    default: "Edge Analysts | Football Predictions & Odds Intelligence",
    template: "%s | Edge Analysts",
  },
  description:
    "Football predictions and odds intelligence powered by EdgeIQ, our proprietary model. Every prediction logged before kick-off. Transparent, auditable track record.",
  openGraph: {
    siteName: "Edge Analysts",
    type: "website",
    description:
      "Football predictions and odds intelligence powered by EdgeIQ. Every prediction logged before kick-off.",
  },
  twitter: {
    card: "summary_large_image",
    description:
      "Football predictions and odds intelligence powered by EdgeIQ. Every prediction logged before kick-off.",
  },
};

// Applies the saved theme before first paint to avoid a light/dark flash.
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('ea-theme');if(t==='dark'||t==='light'){document.documentElement.setAttribute('data-theme',t);}}catch(e){}})();`;

// Sitewide structured data: who runs the site (Organization), the site itself
// (WebSite, for the site name in results) and EdgeIQ as Edge Analysts' model,
// which keeps it distinct from other companies using the EdgeIQ name.
const SITE = "https://www.edgeanalysts.com";
const SITE_SCHEMA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE}/#organization`,
      name: "Edge Analysts",
      legalName: "Edge Analysts Ltd",
      url: SITE,
      logo: `${SITE}/apple-icon`,
      description:
        "Edge Analysts is a UK football intelligence platform built around EdgeIQ, a proprietary AI-assisted prediction model. Every prediction is logged and timestamped before kick-off, creating a permanent, publicly checkable track record.",
      identifier: { "@type": "PropertyValue", propertyID: "Companies House", value: "17294865" },
      email: "contactus@edgeanalysts.com",
      sameAs: [
        "https://www.instagram.com/edgeanalysts",
        "https://x.com/EdgeAnalysts",
        "https://www.linkedin.com/company/edge-analysts",
      ],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE}/#website`,
      name: "Edge Analysts",
      url: SITE,
      inLanguage: "en-GB",
      publisher: { "@id": `${SITE}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${SITE}/#edgeiq`,
      name: "EdgeIQ",
      description: "EdgeIQ, Edge Analysts' football prediction model.",
      applicationCategory: "SportsApplication",
      operatingSystem: "Web",
      url: `${SITE}/about#what-is-edgeiq`,
      creator: { "@id": `${SITE}/#organization` },
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(SITE_SCHEMA) }} />
      </head>
      <body className="min-h-screen bg-bg antialiased">

        {/* ── HEADER ───────────────────────────────────────────────── */}
        <header className="sticky top-0 z-50 border-b border-line bg-panel">
          <div className="mx-auto flex h-[60px] max-w-6xl items-center gap-4 px-4 sm:gap-5 sm:px-6">
            <MobileNav />
            <NavLogo />
            <div className="hidden sm:block">
              <NavTabs />
            </div>
            <div className="ml-auto flex items-center gap-2.5">
              <div className="hidden sm:block">
                <ThemeToggle />
              </div>
              <SubscribeButton className="rounded-[9px] bg-accent px-4 py-2 font-body text-[13px] font-bold text-accent-fg transition-[filter] hover:brightness-105">
                Subscribe
              </SubscribeButton>
            </div>
          </div>
        </header>

        {/* ── PAGE CONTENT ─────────────────────────────────────────── */}
        <main className="mx-auto max-w-6xl px-4 pb-24 pt-8 sm:px-6 sm:pb-8">
          {children}
        </main>

        {/* ── FOOTER ───────────────────────────────────────────────── */}
        <GlobalFooter />

        <SubscribeModal />
        <CookieConsentBanner />
        <Analytics />

      </body>
    </html>
  );
}
