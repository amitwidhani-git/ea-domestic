import type { Metadata } from "next";
import Link from "next/link";
import TopPromoCarousel from "@/components/TopPromoCarousel";
import FooterPromoCarousel from "@/components/FooterPromoCarousel";
import SubscribeCard from "@/components/SubscribeCard";
import InsightsFixtures from "@/components/InsightsFixtures";
import SettledSignalsSection from "@/components/SettledSignalsSection";
import { getArticles, getEvSignals, getKickedOffTodayCount, getOddsFeed, getSettledEvSignals } from "@/lib/data";

export const dynamic = "force-dynamic";

// The matchday hub: one stable page whose fixtures change, so it needs its own title and description
// rather than the site default it used to share with the homepage.
export const metadata: Metadata = {
  title: "Football Predictions Today & This Week: Odds & Value",
  description: "Today's and this week's football fixtures with EdgeIQ probabilities, the best bookmaker and exchange odds, and value signals, all logged before kick-off.",
  alternates: { canonical: "https://www.edgeanalysts.com/insights" },
  openGraph: { title: "Football Predictions Today & This Week: Odds & Value | Edge Analysts", description: "Today's and this week's football fixtures with EdgeIQ probabilities, the best bookmaker and exchange odds, and value signals, all logged before kick-off." },
};

export default async function InsightsPage() {
  const [signals, feed, kickedOffToday, settled, articles] = await Promise.all([
    getEvSignals(), getOddsFeed(), getKickedOffTodayCount(), getSettledEvSignals(), getArticles(),
  ]);

  return (
    <div className="space-y-10 sm:space-y-12">
      <TopPromoCarousel />

      <InsightsFixtures signals={signals} feed={feed} kickedOffToday={kickedOffToday} />

      <SettledSignalsSection settled={settled} />

      <section id="top-stories">
        <h2 className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">Top Stories</h2>
        {articles.length === 0 ? (
          <p className="mt-3 font-body text-[13px] text-muted">Top stories publish here automatically as the season unfolds.</p>
        ) : (
          <ul className="mt-3 space-y-6">
            {articles.map((a) => (
              <li key={a.slug}>
                <p className="font-body text-xs text-muted">{a.published_at.slice(0, 10)}</p>
                <h3 className="mt-1 font-body text-[16px] font-semibold leading-snug tracking-[-0.01em]">
                  <Link href={`/insights/articles/${a.slug}`} className="underline-offset-4 hover:underline">
                    {a.title}
                  </Link>
                </h3>
                <p className="mt-1.5 max-w-3xl font-body text-[13px] leading-relaxed text-muted">{a.summary}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <FooterPromoCarousel />

      {/* Email sign-up: moved here from the retired Schedule page, which now redirects to Insights. */}
      <SubscribeCard source="insights" />
    </div>
  );
}
