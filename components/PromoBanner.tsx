"use client";
import { trackAffiliateClick } from "@/lib/gtag";

const External = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
    <path d="M14 4h6v6" /><path d="M20 4 10 14" /><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
  </svg>
);

/**
 * Operator promotion as one clickable surface: the headline is the tracked
 * /go/ link (same destination, rel and affiliate_click event the Claim Offer
 * button had), stretched over the whole banner so logo, terms and the
 * "Claim Offer" cue all click through. There are no other interactive
 * elements inside, so nothing is nested in the link.
 */
export default function PromoBanner({ id, name, logo, logoClass, headline, extras = null, terms, compactLogo = false }: {
  /** Affiliate id: the /go/ path segment and the tracked bookmaker. */
  id: string;
  name: string;
  logo: string;
  logoClass: string;
  headline: React.ReactNode;
  extras?: React.ReactNode;
  terms: React.ReactNode;
  /**
   * For small square logos: instead of reserving the standard 148px logo column
   * (desktop) and a logo row of its own (mobile), the text starts right beside
   * the logo, so lines run longer and the card is shorter. On mobile the logo
   * floats beside the headline, with a float on the right keeping the first line
   * clear of the "Ad" label (width from --promo-ad-gap, which the top carousel
   * widens to also clear its dots).
   */
  compactLogo?: boolean;
}) {
  return (
    <section aria-label={`Advertisement: ${name}`}
      className={`promo-card promo-flat group relative -mx-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 rounded-[6px] px-3 py-3 transition-colors ${compactLogo ? "sm:grid-cols-[auto_minmax(0,1fr)_auto]" : "sm:grid-cols-[148px_minmax(0,1fr)_auto]"}`}>
      <img src={logo} alt={name} className={`col-start-1 row-start-1 max-w-[148px] shrink-0 object-contain object-left sm:row-span-2 ${compactLogo ? "hidden sm:block" : ""} ${logoClass}`} />

      <span className="col-start-2 row-start-1 justify-self-end self-start font-data text-[10.5px] text-muted sm:col-start-3">Ad</span>

      <div className={`col-span-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-span-2 sm:row-start-1 ${compactLogo ? "col-start-1 row-start-1 self-start" : "row-start-2"}`}>
        {compactLogo && <>
          <span aria-hidden="true" className="float-right h-5 w-[var(--promo-ad-gap,1.75rem)] sm:hidden" />
          <img src={logo} alt={name} className={`float-left mb-1 mr-3 object-contain sm:hidden ${logoClass}`} />
        </>}
        <p className="font-display text-lg uppercase leading-tight tracking-wide text-ink sm:text-xl">
          <a href={`/go/${id}`} target="_blank" rel="sponsored noopener"
            onClick={() => trackAffiliateClick({ bookmaker: id })}
            className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">
            <span className="sr-only">{name}: </span>
            {headline}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
        {extras}
        <p className="mt-1.5 font-data text-[10.5px] leading-relaxed text-muted">{terms}</p>
      </div>

      <span aria-hidden="true"
        className={`col-span-2 ${compactLogo ? "row-start-2" : "row-start-3"} inline-flex items-center gap-1.5 font-body text-[13px] font-medium text-ink underline-offset-4 group-hover:underline sm:col-span-1 sm:col-start-3 sm:row-start-2 sm:justify-self-end sm:self-end`}>
        Claim Offer <External />
      </span>
    </section>
  );
}
