/**
 * A club badge for the weekly newsletter, by API-Football team id. Emails can't
 * carry images inside them (Gmail blocks that), so they load them from here.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  if (!/^[1-9]\d{0,6}$/.test(teamId)) return new Response(null, { status: 404 });
  try {
    const r = await fetch(`https://media.api-sports.io/football/teams/${teamId}.png`, { signal: AbortSignal.timeout(5000), next: { revalidate: 86400 } });
    const png = Buffer.from(await r.arrayBuffer());
    if (!r.ok || png.subarray(1, 4).toString() !== "PNG") return new Response(null, { status: 404 });
    // A week in inboxes' image caches, so opening an email rarely reaches us or API-Football.
    return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=604800, s-maxage=604800, stale-while-revalidate=2592000" } });
  } catch {
    return new Response(null, { status: 502 });
  }
}
