import Link from "next/link";

/** Shared layout for the confirm and unsubscribe pages: a message, then a button that posts the emailed token. */
export default function TokenActionPage({ title, text, form }: {
  title: string;
  text: string;
  form?: { action: string; token: string; button: string };
}) {
  return (
    <div className="mx-auto max-w-md py-12 text-center">
      <h1 className="font-display text-3xl text-ink">{title}</h1>
      <p className="mt-3 font-body text-sm leading-relaxed text-ink">{text}</p>
      {form ? (
        <form action={form.action} method="post" className="mt-6">
          <input type="hidden" name="token" value={form.token} />
          <button type="submit" className="rounded-[9px] bg-accent px-6 py-3 font-body text-sm font-bold text-accent-fg transition-[filter] hover:brightness-105">
            {form.button}
          </button>
        </form>
      ) : (
        <Link href="/" className="mt-6 inline-block font-body text-sm text-accent-ink underline">Back to Edge Analysts</Link>
      )}
    </div>
  );
}
