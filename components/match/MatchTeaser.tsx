import Link from "next/link";

/** Mongo projection for list-page teaser queries — one query per page, never one per row. */
export const TEASER_FIELDS = { "report.verdict": 1, dateModified: 1 } as const;

export interface TeaserItem {
  _id: string;
  report?: { verdict?: string } | null;
}

/** Accessible link text for every link to a match page, per the agent's "Search" conventions. */
export function linkText(home: string, away: string, score: string): string {
  return `${home} ${score} ${away}: report`;
}

export default function MatchTeaser({ item, label }: { item: TeaserItem; label: string }) {
  const verdict = item.report?.verdict;
  return (
    <Link href={`/matches/${item._id}`} className="block rounded-[14px] border border-line bg-panel p-3 hover:border-muted">
      <span className="block font-body text-sm font-medium text-ink">{label}</span>
      {verdict && <span className="mt-1 line-clamp-2 block font-body text-xs text-muted">{verdict}</span>}
    </Link>
  );
}
