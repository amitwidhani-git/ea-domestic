import type { StoredReport } from './types';

/** Call from generateMetadata() on the match page. Returns null when there is no live report, so the prediction title stays. */
export function reportMetadata(r: StoredReport | null) {
  if (!r || r.status !== 'published' || !r.report) return null;
  return {
    title: { absolute: r.title }, description: r.report.metaDescription,
    openGraph: { title: r.title, description: r.report.metaDescription, type: 'article' as const, publishedTime: r.datePublished?.toISOString(), modifiedTime: r.dateModified.toISOString() },
  };
}
/** The page keeps its own SportsEvent schema, this only adds the Article. */
export function reportJsonLd(r: StoredReport, url: string) {
  return {
    '@context': 'https://schema.org', '@type': 'Article', headline: r.h1, description: r.report!.metaDescription,
    mainEntityOfPage: url, url, datePublished: r.datePublished?.toISOString(), dateModified: r.dateModified.toISOString(),
    author: { '@type': 'Organization', name: 'Edge Analysts', url: 'https://www.edgeanalysts.com/about' },
    publisher: { '@type': 'Organization', name: 'Edge Analysts', url: 'https://www.edgeanalysts.com' },
  };
}
