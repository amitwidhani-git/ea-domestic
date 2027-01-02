import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/email/badge/[teamId]/route";

const get = (teamId: string) => GET(new Request("https://x"), { params: Promise.resolve({ teamId }) });
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]);
afterEach(() => vi.unstubAllGlobals());

describe("newsletter badge", () => {
  it("serves the badge with a long cache", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(PNG)));
    const r = await get("51");
    expect([r.status, r.headers.get("content-type")]).toEqual([200, "image/png"]);
    expect(r.headers.get("cache-control")).toContain("max-age=604800");
  });
  it("only ever fetches a team number", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    for (const id of ["../x", "0", "51.png", "12345678", ""]) expect((await get(id)).status).toBe(404);
    expect(f).not.toHaveBeenCalled();
  });
  it("is missing, not broken, when the badge is", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200 })));
    expect((await get("51")).status).toBe(404);
  });
});
