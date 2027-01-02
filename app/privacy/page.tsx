import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { SUBSCRIBE_ENABLED } from "@/lib/subscribeFlag";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What personal information Edge Analysts collects, why, and your rights.",
};

const A = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} className="underline hover:text-accent-ink">{children}</a>
);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line pt-4">
      <h2 className="font-display text-2xl tracking-wide">{title}</h2>
      <div className="mt-2 max-w-2xl space-y-3 text-sm leading-relaxed text-ink">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  if (!SUBSCRIBE_ENABLED) notFound();
  return (
    <div className="space-y-10">
      <section>
        <h1 className="font-display text-4xl tracking-wide">Privacy Policy</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink">
          Edge Analysts Ltd (company number 17294865, registered in England and Wales) runs this site and is responsible
          for your personal information. Our ICO registration is ZC180294. Contact us at{" "}
          <A href="mailto:contactus@edgeanalysts.com">contactus@edgeanalysts.com</A>.
        </p>
      </section>

      <Section title="If you sign up for our weekly email">
        <p>
          We keep your email address, the page you signed up on, the wording you agreed to, and when you signed up,
          confirmed or unsubscribed. We use this to send you the email and to show that you asked for it. Our legal
          basis is your consent, which you can withdraw at any time with the unsubscribe link in our emails.
        </p>
        <p>
          The weekly email may include links to bookmakers and their offers. We don&apos;t give or sell your email
          address to bookmakers.
        </p>
        <p>
          Our emails are sent by <A href="https://www.brevo.com/legal/privacypolicy/">Brevo</A>, which handles your
          address on our behalf and tells us about deliveries, opens, clicks, bounces and unsubscribes.
        </p>
        <p>
          If you never confirm, we delete your request after 30 days. If you unsubscribe, we keep your address on a
          do-not-email record so that we don&apos;t contact you again. Ask us if you would like it deleted instead.
        </p>
      </Section>

      <Section title="When you use the site">
        <p>
          To stop misuse of the sign-up form, we keep a scrambled version of your internet address for up to two hours.
        </p>
        <p>
          When you follow a link to a bookmaker, we record the link, the time, the page you came from and basic browser
          details. We don&apos;t record your name or internet address with it. The bookmaker&apos;s own privacy policy
          applies once you are on its site.
        </p>
        <p>
          If you accept analytics cookies, Google Analytics tells us how the site is used. Our{" "}
          <Link href="/cookies" className="underline hover:text-accent-ink">Cookie Policy</Link> explains this and lets you change your choice.
        </p>
      </Section>

      <Section title="Who else handles your information">
        <p>
          The companies that host our site and database, send our emails and provide our analytics handle information for
          us. Some of them may process it outside the UK, under the safeguards that UK law requires.
        </p>
      </Section>

      <Section title="Your rights">
        <p>
          You can ask for a copy of your information, or ask us to correct it, delete it or stop using it. Email{" "}
          <A href="mailto:contactus@edgeanalysts.com">contactus@edgeanalysts.com</A> and we&apos;ll reply within one month.
          If you&apos;re unhappy with our answer, you can complain to the{" "}
          <A href="https://ico.org.uk/make-a-complaint/">Information Commissioner&apos;s Office</A>.
        </p>
      </Section>

      <Section title="Under 18s">
        <p>Our weekly email is only for people aged 18 or over.</p>
      </Section>
    </div>
  );
}
