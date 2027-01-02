/**
 * The match card as an image, for next/og (Satori: inline styles and flexbox
 * only). "post" is 1080x1350 for social posts, "preview" 1200x630 for links.
 */
import type { CardSize, MatchCard } from "@/lib/matchCard";

export const CARD_SIZE: Record<CardSize, { width: number; height: number }> = {
  post: { width: 1080, height: 1350 },
  preview: { width: 1200, height: 630 },
};

const C = { bg: "#0A0E13", ink: "#E8ECF1", muted: "#93A0AF", line: "#2A3542", mint: "#00FFA8" };
const LEGAL = "18+. Model probability, not a betting recommendation. BeGambleAware.org";

const DIM = {
  post: { pad: 72, logo: 46, small: 30, crest: 184, name: 50, score: 132, mid: 260, headline: 50, chance: 112, label: 32, bar: 22, legal: 24 },
  preview: { pad: 52, logo: 34, small: 24, crest: 104, name: 38, score: 96, mid: 220, headline: 34, chance: 76, label: 25, bar: 14, legal: 19 },
};

/** A long club name drops both names a size, so they match and stay on two lines. */
const nameSize = (longest: number, base: number) => (longest > 20 ? base * 0.72 : longest > 13 ? base * 0.84 : base);

const row = { display: "flex", alignItems: "center" } as const;
const col = { display: "flex", flexDirection: "column" } as const;

export default function MatchCardImage({ card, crests, size }: {
  card: MatchCard;
  /** Crests as data addresses; null draws the club's initials. */
  crests: { home: string | null; away: string | null };
  size: CardSize;
}) {
  const d = DIM[size], post = size === "post";

  const crest = (side: "home" | "away") => (
    // A light disc, because many crests are navy or black.
    <div style={{ ...row, justifyContent: "center", width: d.crest, height: d.crest, borderRadius: d.crest, background: "#F4F5F7", color: C.bg, fontSize: d.crest * 0.34, fontWeight: 700 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {crests[side] ? <img src={crests[side]!} width={d.crest * 0.66} height={d.crest * 0.66} style={{ objectFit: "contain" }} alt="" /> : card[side].name.slice(0, 2).toUpperCase()}
    </div>
  );

  const team = (side: "home" | "away") => (
    <div style={{ ...col, alignItems: "center", flex: 1, minWidth: 0 }}>
      {crest(side)}
      <div style={{ display: "flex", justifyContent: "center", textAlign: "center", marginTop: d.crest * 0.14, fontSize: nameSize(Math.max(card.home.name.length, card.away.name.length), d.name), fontWeight: 700, lineHeight: 1.12, letterSpacing: "-0.02em" }}>
        {card[side].name}
      </div>
      {post && card[side].form.length > 0 && (
        <div style={{ ...row, marginTop: 20, fontSize: 28, fontWeight: 700 }}>
          {card[side].form.map((r, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "center", width: 36, color: r === "W" ? C.mint : r === "D" ? C.muted : "#E5695B" }}>{r}</div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div style={{ ...col, justifyContent: "space-between", width: "100%", height: "100%", padding: d.pad, background: C.bg, color: C.ink, fontFamily: "Inter, Inter Ext", fontWeight: 500 }}>
      <div style={{ ...row, justifyContent: "space-between" }}>
        <div style={{ ...row, fontFamily: "Bebas Neue", fontSize: d.logo, letterSpacing: 1.5 }}>
          <svg width={d.logo * 0.86} height={d.logo * 0.78} viewBox="1 -1 62 58" fill="none" style={{ marginRight: d.logo * 0.3 }}>
            <path d="M4 22 L32 2 L60 22" stroke={C.ink} strokeWidth="6" fill="none" />
            <path d="M4 38 L32 18 L60 38" stroke={C.ink} strokeWidth="6" fill="none" />
            <path d="M4 54 L32 34 L60 54" stroke={C.ink} strokeWidth="6" fill="none" />
          </svg>
          Edge Analysts
        </div>
        <div style={{ display: "flex", fontSize: d.small, color: C.muted }}>{card.league}</div>
      </div>

      <div style={{ display: "flex", alignItems: "flex-start" }}>
        {team("home")}
        <div style={{ ...col, alignItems: "center", justifyContent: "center", width: d.mid, height: d.crest }}>
          {card.score ? (
            <div style={{ ...col, alignItems: "center" }}>
              <div style={{ display: "flex", fontSize: d.score * (card.score.home + card.score.away > 9 ? 0.8 : 1), fontWeight: 700, lineHeight: 1, letterSpacing: "-0.03em" }}>{`${card.score.home}–${card.score.away}`}</div>
              <div style={{ display: "flex", marginTop: 12, fontSize: d.small * 0.86, color: C.muted }}>{card.score.note}</div>
            </div>
          ) : (
            <div style={{ ...col, alignItems: "center" }}>
              {card.when.split(", ").map((t, i) => <div key={t} style={{ display: "flex", fontSize: d.small * (i ? 1.9 : 1.1), fontWeight: i ? 700 : 500, color: i ? C.ink : C.muted, lineHeight: 1.25 }}>{t}</div>)}
            </div>
          )}
        </div>
        {team("away")}
      </div>

      <div style={{ ...col }}>
        <div style={{ display: "flex", fontSize: d.headline * (card.headline.length > 40 ? 0.84 : 1), fontWeight: 700, lineHeight: 1.15, letterSpacing: "-0.02em", textWrap: "balance" }}>{card.headline}</div>
        {card.outcomes && (
          <div style={{ ...col, marginTop: d.headline * 0.6 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              {card.outcomes.map((o, i) => (
                <div key={o.key} style={{ ...col, flex: 1, alignItems: i === 0 ? "flex-start" : i === 1 ? "center" : "flex-end", color: o.pick ? C.mint : C.ink }}>
                  <div style={{ display: "flex", fontSize: d.chance, fontWeight: 700, lineHeight: 1, letterSpacing: "-0.04em" }}>{o.chance}</div>
                  <div style={{ display: "flex", marginTop: 10, fontSize: d.label * (o.label.length > 17 ? 0.84 : 1), color: o.pick ? C.mint : C.muted }}>{o.label}</div>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", marginTop: d.bar * 1.3, height: d.bar }}>
              {card.outcomes.map((o, i) => (
                <div key={o.key} style={{ display: "flex", flexGrow: Math.max(o.share, 0.01), flexBasis: 0, marginLeft: i ? 6 : 0, borderRadius: 4, background: o.pick ? C.mint : "#3A4757" }} />
              ))}
            </div>
          </div>
        )}
      </div>

      {post && card.stats.length > 0 && (
        <div style={{ ...col }}>
          {card.stats.map((s) => (
            <div key={s.label} style={{ ...row, justifyContent: "space-between", padding: "14px 0", borderTop: `2px solid ${C.line}`, fontSize: 34 }}>
              <div style={{ display: "flex", color: C.muted }}>{s.label}</div>
              <div style={{ display: "flex", fontWeight: 700 }}>{s.value}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{ ...col }}>
        <div style={{ ...row, justifyContent: "space-between", fontSize: d.small * 0.94 }}>
          <div style={{ display: "flex", color: C.muted }}>{card.frozen ?? (card.score ? card.when : "")}</div>
          <div style={{ display: "flex", fontWeight: 700 }}>edgeanalysts.com</div>
        </div>
        <div style={{ display: "flex", marginTop: 12, fontSize: d.legal, color: C.muted }}>{LEGAL}</div>
      </div>
    </div>
  );
}
