/**
 * The shareable match card as a PNG: ?size=post (1080x1350, default) or
 * ?size=preview (1200x630, the image shown when a match link is pasted).
 * Not under /api, which robots.txt closes to the crawlers that fetch previews.
 */
import { readFile } from "fs/promises";
import { join } from "path";
import { ImageResponse } from "next/og";
import MatchCardImage, { CARD_SIZE } from "@/components/match/MatchCardImage";
import { getDb } from "@/lib/data";
import { decodeParam } from "@/lib/decodeParam";
import { buildMatchCard } from "@/lib/matchCard";
import { getMatchDetail } from "@/lib/matchDetail";
import { parseLambdas } from "@/lib/modelMarkets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const dir = join(process.cwd(), "assets/fonts");
let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 500 | 700; style: "normal" }[]> | undefined;
const loadFonts = () => (fonts ??= Promise.all([
  // Latin-ext is its own family because Satori falls back between families, not between files of one.
  ...([500, 700] as const).flatMap((w) => ([["Inter", "latin"], ["Inter Ext", "latin-ext"]] as const).map(async ([name, set]) => (
    { name, data: await readFile(join(dir, `inter-${set}-${w}-normal.woff`)), weight: w, style: "normal" as const }))),
  readFile(join(dir, "BebasNeue-Regular.ttf")).then((data) => ({ name: "Bebas Neue", data, weight: 400 as const, style: "normal" as const })),
]));

/** The crest as a data address; null (initials) when it is missing, slow or not a PNG. */
async function crest(id: number | null): Promise<string | null> {
  if (id == null) return null;
  try {
    const r = await fetch(`https://media.api-sports.io/football/teams/${id}.png`, { signal: AbortSignal.timeout(3000), next: { revalidate: 86400 } });
    const b = Buffer.from(await r.arrayBuffer());
    return r.ok && b.subarray(1, 4).toString() === "PNG" ? `data:image/png;base64,${b.toString("base64")}` : null;
  } catch {
    return null;
  }
}

async function goalRates(matchId: string) {
  try {
    const p = await (await getDb()).collection("predictions").findOne({ matchId }, { projection: { _id: 0, lambdas: 1 } });
    return parseLambdas(p?.lambdas);
  } catch {
    return null;
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ matchId: string }> }) {
  const matchId = decodeParam((await params).matchId);
  const size = new URL(req.url).searchParams.get("size") === "preview" ? "preview" : "post";
  const [detail, lambdas] = await Promise.all([getMatchDetail(matchId), goalRates(matchId)]);
  if (!detail) return new Response("No such match", { status: 404 });

  const card = buildMatchCard(detail, lambdas);
  const [home, away, fontData] = await Promise.all([crest(card.home.crestId), crest(card.away.crestId), loadFonts()]);
  return new ImageResponse(<MatchCardImage card={card} crests={{ home, away }} size={size} />, {
    ...CARD_SIZE[size],
    fonts: fontData,
    headers: { "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=3600" },
  });
}
