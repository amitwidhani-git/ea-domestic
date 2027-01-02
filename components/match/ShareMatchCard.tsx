"use client";
/** "Share match card" on the match page: the card image to share or save, plus links to the match. */
import { useEffect, useRef, useState } from "react";
import ArticleShare from "@/components/ArticleShare";
import { trackShare } from "@/lib/gtag";

const BUTTON = "flex min-h-11 flex-1 items-center justify-center rounded-[8px] px-4 font-body text-sm font-semibold";

export default function ShareMatchCard({ matchId, text, image }: {
  matchId: string;
  /** Posted with the link. */
  text: string;
  /** Site-relative address of the large card. */
  image: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState<{ file: File; src: string; canShare: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const url = `https://www.edgeanalysts.com/matches/${encodeURIComponent(matchId)}`;
  const fileName = `${matchId}-edge-analysts.png`;

  // Loaded when the panel opens, not on tap: iPhones only open the share sheet straight after a tap.
  useEffect(() => {
    if (!open) return;
    const ctl = new AbortController();
    let src: string | null = null;
    setFailed(false);
    fetch(image, { signal: ctl.signal })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
      .then((blob) => {
        if (ctl.signal.aborted) return;
        const file = new File([blob], fileName, { type: "image/png" });
        src = URL.createObjectURL(blob);
        setCard({ file, src, canShare: typeof navigator.canShare === "function" && navigator.canShare({ files: [file] }) });
      })
      .catch(() => { if (!ctl.signal.aborted) setFailed(true); });
    return () => { ctl.abort(); if (src) URL.revokeObjectURL(src); setCard(null); };
  }, [open, image, fileName]);

  const show = () => { dialog.current?.showModal(); setOpen(true); trackShare({ method: "open_card", slug: matchId, type: "match_card" }); };
  const share = async () => {
    if (!card) return;
    try {
      await navigator.share({ files: [card.file], text: `${text} ${url}` });
      trackShare({ method: "native_image", slug: matchId, type: "match_card" });
    } catch { /* closed without sharing */ }
  };

  return (
    <>
      <button type="button" onClick={show} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-line px-4 font-body text-[13px] font-semibold text-ink transition-colors hover:border-muted">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 15V3m0 0L8 7m4-4 4 4" /><path d="M5 12v8h14v-8" />
        </svg>
        Share match card
      </button>
      <dialog ref={dialog} aria-label="Share match card" onClose={() => setOpen(false)} onClick={(e) => { if (e.target === e.currentTarget) dialog.current?.close(); }}
        className="m-auto max-h-[92dvh] w-[min(92vw,400px)] overflow-y-auto rounded-2xl border border-line bg-panel p-0 text-ink backdrop:bg-black/60">
        <div className="space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-body text-lg font-semibold leading-tight">Share match card</h2>
            <button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className="-mr-2 flex h-10 w-10 items-center justify-center rounded-[8px] text-2xl leading-none text-muted hover:text-ink">×</button>
          </div>
          <div className="mx-auto flex aspect-[4/5] w-full max-w-[300px] items-center justify-center overflow-hidden rounded-[8px] bg-chip" aria-live="polite">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {card ? <img src={card.src} alt={text} className="h-full w-full" />
              : <p className="px-6 text-center font-body text-sm text-muted">{failed ? "The card couldn’t be made just now. You can still share the link below." : "Making the card…"}</p>}
          </div>
          {card && (
            <div className="flex gap-2">
              {card.canShare && <button type="button" onClick={share} className={`${BUTTON} bg-accent text-accent-fg hover:brightness-95`}>Share image</button>}
              <a href={card.src} download={fileName} onClick={() => trackShare({ method: "download", slug: matchId, type: "match_card" })}
                className={`${BUTTON} ${card.canShare ? "border border-line hover:border-muted" : "bg-accent text-accent-fg hover:brightness-95"}`}>
                Save image
              </a>
            </div>
          )}
          <ArticleShare url={url} title={text} slug={matchId} kind="match" />
        </div>
      </dialog>
    </>
  );
}
