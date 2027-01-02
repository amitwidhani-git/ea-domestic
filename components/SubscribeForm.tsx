"use client";
import { useId, useState, type FormEvent } from "react";
import Link from "next/link";
import { CONSENT_TEXT } from "@/lib/subscribeFlag";

/** Email sign-up form, shared by the pop-up and the sign-up at the foot of match pages and Insights. */
export default function SubscribeForm({ source }: { source: string }) {
  const id = useId();
  const [status, setStatus] = useState<"idle" | "loading" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setStatus("loading");
    setError(null);
    try {
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), website: form.get("website"), consent: form.get("consent") === "on", source }),
      });
      if (res.ok) return setStatus("done");
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Something went wrong. Please try again.");
    } catch {
      setError("Something went wrong. Please try again.");
    }
    setStatus("idle");
  }

  if (status === "done") {
    return (
      <div role="status" className="mt-4 border-l-[3px] border-accent pl-3 font-body text-sm text-ink">
        <p className="font-bold">Check your inbox</p>
        <p className="mt-1 text-muted">
          Press the button in our email to confirm. Nothing there? Look in your spam folder. If you&apos;re already on the list, we won&apos;t send another.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-4">
      <div className="flex gap-2">
        <input type="email" name="email" required maxLength={254} autoComplete="email" placeholder="you@email.com" aria-label="Email"
          className="min-w-0 flex-1 rounded-[9px] border border-line bg-panel2 px-3 py-2.5 font-body text-base text-ink placeholder:text-muted sm:text-sm" />
        <button type="submit" disabled={status === "loading"}
          className="shrink-0 rounded-[9px] bg-accent px-4 py-2.5 font-body text-sm font-bold text-accent-fg transition-[filter] hover:brightness-105 disabled:opacity-60">
          {status === "loading" ? "Sending…" : "Subscribe"}
        </button>
      </div>
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <input type="text" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <div className="mt-3 flex items-start gap-2.5">
        <input id={`${id}-consent`} type="checkbox" name="consent" required className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]" />
        <label htmlFor={`${id}-consent`} className="font-body text-xs leading-relaxed text-ink">{CONSENT_TEXT}</label>
      </div>
      {error && <p role="alert" className="mt-2 font-body text-xs text-loss">{error}</p>}
      <p className="mt-3 font-body text-[11px] text-muted">
        Unsubscribe at any time. See our <Link href="/privacy" className="underline hover:text-ink">privacy policy</Link>.
      </p>
    </form>
  );
}
