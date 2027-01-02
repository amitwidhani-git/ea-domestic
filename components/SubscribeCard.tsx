import SubscribeForm from "@/components/SubscribeForm";
import { SUBSCRIBE_ENABLED } from "@/lib/subscribeFlag";

/** Newsletter sign-up for the foot of a page: flat, like every other section (a divider above, no box). Renders nothing while sign-up is switched off. */
export default function SubscribeCard({ source }: { source: string }) {
  if (!SUBSCRIBE_ENABLED) return null;
  return (
    <section aria-labelledby={`subscribe-${source}`} className="relative border-t border-line pt-6">
      <h2 id={`subscribe-${source}`} className="font-body text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink">Get the edge, every week</h2>
      <p className="mt-2 font-body text-[13px] leading-relaxed text-muted">One free email a week: our picks for the weekend and how last week&apos;s did.</p>
      {/* The form keeps a readable width on desktop; the text above runs full width. */}
      <div className="max-w-xl"><SubscribeForm source={source} /></div>
    </section>
  );
}
