"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { trackSectionView } from "@/lib/gtag";

/** The agent's article sections, open as plain text so readers and search engines get the whole piece.
 *  Each section fires `section_view` once, when half of it has scrolled into view. */
export default function ReportSections({
  sections, matchId, prefix, after, paragraphs = false,
}: {
  sections: { heading: string; body: string }[];
  matchId: string;
  prefix: "report" | "preview";
  /** Content to show at the end of a section, by section index (e.g. a chart or a price line). */
  after?: Record<number, ReactNode>;
  /** Split each body on the agent's blank lines into paragraphs; only the first shows until
   *  "Read more". The rest stays in the page (hidden, not loaded on click) so search engines read it. */
  paragraphs?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const seen = new Set<string>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const i = (e.target as HTMLElement).dataset.section;
        if (!e.isIntersecting || i == null || seen.has(i)) continue;
        seen.add(i);
        trackSectionView({ section: `${prefix}_${i}`, matchId });
        io.unobserve(e.target);
      }
    }, { threshold: 0.5 });
    root.querySelectorAll("[data-section]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [sections, matchId, prefix]);

  if (sections.length === 0) return null;
  return (
    <div ref={ref} className={paragraphs ? "divide-y divide-line/60" : "space-y-8"}>
      {sections.map((s, i) => (
        <div key={i} data-section={i} className={paragraphs ? "py-6 first:pt-0 last:pb-0" : ""}>
          {paragraphs ? (
            <CollapsibleSection heading={s.heading} body={s.body} onExpand={() => trackSectionView({ section: `${prefix}_${i}_more`, matchId })} />
          ) : (
            <>
              <h3 className="font-body text-[15px] font-semibold leading-tight text-ink">{s.heading}</h3>
              <p className="mt-3 font-body text-sm leading-relaxed text-ink/90">{s.body}</p>
            </>
          )}
          {after?.[i] && <div className="mt-3">{after[i]}</div>}
        </div>
      ))}
    </div>
  );
}

/** Heading with a "+" at its right edge; the first paragraph always shows, the rest open with the "+".
 *  Hidden paragraphs stay in the page (not loaded on click), so search engines read them. */
function CollapsibleSection({ heading, body, onExpand }: { heading: string; body: string; onExpand: () => void }) {
  const [open, setOpen] = useState(false);
  const [first, ...rest] = body.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
  const toggle = () => { if (!open) onExpand(); setOpen(!open); };
  const p = "font-body text-sm leading-relaxed text-ink/90";
  return (
    <>
      {rest.length > 0 ? (
        // The "+" sits beside the heading, not inside it, so the heading's text is only the heading.
        <div className="group flex items-start justify-between gap-4">
          <h3 className="font-body text-[15px] font-semibold leading-tight text-ink">
            <button type="button" onClick={toggle} aria-expanded={open} className="text-left group-hover:text-accent">{heading}</button>
          </h3>
          <button type="button" onClick={toggle} tabIndex={-1} aria-hidden="true"
            className={`-mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-data text-lg leading-none text-muted transition-[transform,background-color] group-hover:bg-chip group-hover:text-ink ${open ? "rotate-45" : ""}`}>+</button>
        </div>
      ) : (
        <h3 className="font-body text-[15px] font-semibold leading-tight text-ink">{heading}</h3>
      )}
      <div className="mt-3">
        <p className={p}>{first}</p>
        {rest.length > 0 && (
          <div hidden={!open} className="mt-3 space-y-3">
            {rest.map((t, j) => <p key={j} className={p}>{t}</p>)}
          </div>
        )}
      </div>
    </>
  );
}
