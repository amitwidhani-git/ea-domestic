import SubscribeForm from "@/components/SubscribeForm";
import { SUBSCRIBE_ENABLED } from "@/lib/subscribeFlag";

/** Newsletter sign-up box for the foot of a page. Renders nothing while sign-up is switched off. */
export default function SubscribeCard({ source }: { source: string }) {
  if (!SUBSCRIBE_ENABLED) return null;
  return (
    <section aria-label="Weekly email" className="relative rounded-2xl border border-line bg-panel p-6">
      <div className="max-w-lg">
        <h2 className="font-display text-2xl text-ink">Get the edge, every week</h2>
        <p className="mt-2 font-body text-sm text-muted">One free email a week: our picks for the weekend and how last week&apos;s did.</p>
        <SubscribeForm source={source} />
      </div>
    </section>
  );
}
