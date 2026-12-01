// SEO helpers shared by match and team pages.

// The teams collection stores short display names ("Leicester") but the id slug
// carries the full club name ("leicester-city"). For SEO text, extend the short
// name with the slug's extra words when the slug starts with that name; otherwise
// keep the stored name (e.g. "1-fc-heidenheim" for "Heidenheim" stays as is).
const UPPER = new Set(["fc", "afc", "sc", "ac", "cf", "sv", "rb", "vfb", "vfl", "psv", "az"]);

export function seoTeamName(t: { id: string; name: string }): string {
  const nameWords = t.name.trim().split(/\s+/);
  const slugWords = t.id.split("-");
  if (slugWords.length <= nameWords.length) return t.name;
  const matches = nameWords.every((w, i) => w.toLowerCase() === slugWords[i]);
  if (!matches) return t.name;
  const extra = slugWords
    .slice(nameWords.length)
    .map((w) => (UPPER.has(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)));
  return [...nameWords, ...extra].join(" ");
}

// Probabilities are stored as 0-1; tolerate 0-100 too.
export const pct = (x: number) => Math.round(x <= 1 ? x * 100 : x);

// "Sat 6 Dec" in UK time.
export const ukDay = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/London" });
