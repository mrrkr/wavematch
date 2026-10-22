import { NextRequest, NextResponse } from "next/server";
import { appUrl } from "@/lib/spotify";
import { SHORTCUT_TEMPLATE } from "@/lib/shortcutTemplate";

export const dynamic = "force-dynamic";

// iOS only imports signed shortcuts, and signing normally needs a Mac. RoutineHub's HubSign
// service (also used by the Cherri compiler) signs it for us; the result is cached per instance.
const HUBSIGN = "https://hubsign.routinehub.services/sign";
const NAME = "WaveMatch Sync";
const cache = new Map<string, Buffer>();

async function signed(origin: string): Promise<Buffer> {
  const hit = cache.get(origin);
  if (hit) return hit;
  const res = await fetch(HUBSIGN, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "cherri/1.5.0" },
    body: JSON.stringify({ shortcutName: NAME, shortcut: SHORTCUT_TEMPLATE.replaceAll("__WAVEMATCH_ORIGIN__", origin) }),
    cache: "no-store",
  });
  const body = Buffer.from(await res.arrayBuffer());
  if (!res.ok || body.subarray(0, 4).toString() !== "AEA1") {
    throw new Error(`Signing failed (${res.status}): ${body.subarray(0, 200).toString()}`);
  }
  cache.set(origin, body);
  return body;
}

export async function GET(req: NextRequest) {
  try {
    const file = await signed(appUrl(req.nextUrl.origin));
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${NAME}.shortcut"`,
        "Cache-Control": "public, max-age=3600, s-maxage=86400",
      },
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: "Couldn't prepare the shortcut right now. Try again in a minute.", detail: String((e as Error)?.message || e) },
      { status: 502 },
    );
  }
}
