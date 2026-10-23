import { NextRequest, NextResponse } from "next/server";
import { foreignOrigin } from "@/lib/http";
import { play, validContext, validTrack } from "@/lib/spotifyPlayer";

export const dynamic = "force-dynamic";

// Start something on the listener's Spotify. A single song lets Spotify's autoplay continue
// with songs like it; a playlist plays on from the chosen song.
// Body: { uris: ["spotify:track:…", …] } or { context: "spotify:playlist:…", offset: "spotify:track:…" }
export async function POST(req: NextRequest) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  const b = await req.json().catch(() => null);
  let body: Record<string, unknown>;
  if (validContext(b?.context)) {
    body = { context_uri: b.context, ...(validTrack(b.offset) ? { offset: { uri: b.offset } } : {}) };
  } else if (Array.isArray(b?.uris) && b.uris.length && b.uris.length <= 100 && b.uris.every(validTrack)) {
    body = { uris: b.uris };
  } else {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const r = await play(body);
  return NextResponse.json(r, { status: r.ok ? 200 : r.error === "no_device" ? 404 : r.error === "busy" ? 429 : r.error === "scope" || r.error === "premium" ? 403 : 502 });
}
