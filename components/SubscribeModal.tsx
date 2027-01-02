"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import SubscribeForm from "@/components/SubscribeForm";
import { SUBSCRIBE_ENABLED } from "@/lib/subscribeFlag";

const OPEN_EVENT = "ea:subscribe-open";

export { SUBSCRIBE_ENABLED };

export function openSubscribe() {
  if (!SUBSCRIBE_ENABLED) return;
  window.dispatchEvent(new CustomEvent(OPEN_EVENT));
}

/** Reusable trigger — dispatches the open event picked up by <SubscribeModal>. */
export function SubscribeButton({ className, children }: { className?: string; children: React.ReactNode }) {
  if (!SUBSCRIBE_ENABLED) return null;
  return (
    <button type="button" onClick={() => openSubscribe()} className={className}>
      {children}
    </button>
  );
}

export default function SubscribeModal() {
  // Hook-free gate so the early return never sits above conditional hooks.
  if (!SUBSCRIBE_ENABLED) return null;
  return <SubscribeModalInner />;
}

function SubscribeModalInner() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open]);

  if (!open) return null;

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-5"
    >
      <div role="dialog" aria-modal="true" aria-labelledby="subscribe-title" className="relative w-full max-w-[400px] rounded-2xl border border-line bg-panel p-7 shadow-[var(--shadow)]">
        <button onClick={() => setOpen(false)} aria-label="Close"
          className="absolute right-4 top-4 flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-line bg-chip text-muted hover:text-ink">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        <h3 id="subscribe-title" className="pr-10 font-display text-xl">Get the edge, every week</h3>
        <p className="mt-2 font-body text-sm text-muted">One free email a week: our picks for the weekend and how last week&apos;s did.</p>
        <SubscribeForm source="modal" />
      </div>
    </div>
  );
}
