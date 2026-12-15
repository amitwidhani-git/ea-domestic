"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import BetfredPromo from "@/components/BetfredPromo";
import LivescorebetPromo from "@/components/LivescorebetPromo";
import MatchbookPromo from "@/components/MatchbookPromo";

const SLIDES = [
  { id: "betfred", Promo: BetfredPromo },
  { id: "livescorebet", Promo: LivescorebetPromo },
  { id: "matchbook", Promo: MatchbookPromo },
];

/** How long each offer stays up before the carousel moves on. */
const INTERVAL_MS = 6000;
/** After a swipe, scroll or dot tap, hold the user's chosen offer this long before auto-advancing again. */
const RESUME_AFTER_MS = 10000;

/**
 * Top-of-page partner banner: Betfred, LiveScoreBet and Matchbook as swipeable slides
 * (native scroll-snap, so touch swiping and trackpad scrolling just work),
 * with dots underneath that show there is more than one offer and jump to it.
 *
 * Auto-advances every few seconds, but pauses while the banner is hovered or
 * holds keyboard focus, for a while after the user moves it themselves, while
 * the tab is hidden, and entirely for prefers-reduced-motion.
 */
export default function TopPromoCarousel() {
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [heldUntil, setHeldUntil] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const goTo = useCallback((i: number) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: reducedMotion ? "auto" : "smooth" });
  }, [reducedMotion]);

  const onScroll = () => {
    const el = trackRef.current;
    if (!el || !el.clientWidth) return;
    setActive(Math.max(0, Math.min(SLIDES.length - 1, Math.round(el.scrollLeft / el.clientWidth))));
  };

  const hold = () => setHeldUntil(Date.now() + RESUME_AFTER_MS);

  useEffect(() => {
    if (reducedMotion || hovered || focused) return;
    const wait = Math.max(INTERVAL_MS, heldUntil - Date.now());
    const t = window.setTimeout(() => {
      if (document.visibilityState === "visible") goTo((active + 1) % SLIDES.length);
      else setHeldUntil(Date.now()); // re-arm the timer while the tab is hidden
    }, wait);
    return () => window.clearTimeout(t);
  }, [active, hovered, focused, heldUntil, reducedMotion, goTo]);

  return (
    <section aria-roledescription="carousel" aria-label="Partner offers" className="relative [--promo-ad-gap:5.75rem]"
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false); }}>
      <div ref={trackRef} onScroll={onScroll}
        onPointerDown={hold} onTouchStart={hold} onWheel={hold}
        className="-mx-3 flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {SLIDES.map(({ id, Promo }, i) => (
          <div key={id} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${SLIDES.length}`}
            className="grid w-full shrink-0 snap-start px-3">
            <Promo />
          </div>
        ))}
      </div>

      {/* Dots sit inside the banner, on the "Ad" label's line (whose right edge is
          the carousel's right edge), so they add no height of their own. Fixed
          light colours: the promo surface is dark in both themes. */}
      <div className="absolute right-6 top-[7px] z-10 flex">
        {SLIDES.map(({ id }, i) => (
          <button key={id} type="button" onClick={() => { hold(); goTo(i); }}
            aria-label={`Show offer ${i + 1} of ${SLIDES.length}`} aria-current={i === active ? "true" : undefined}
            className="group/dot grid h-6 w-5 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]">
            <span className={`block h-1.5 rounded-full transition-all duration-300 ${
              i === active ? "w-4 bg-[#E8ECF1]" : "w-1.5 bg-[#93A0AF]/60 group-hover/dot:bg-[#93A0AF]"}`} />
          </button>
        ))}
      </div>
    </section>
  );
}
