import { NextRequest, NextResponse } from "next/server";
import { spotifyFetch } from "@/lib/spotify";
import { foreignOrigin } from "@/lib/http";
import { play } from "@/lib/spotifyPlayer";

export const dynamic = "force-dynamic";

const WANT = 20;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function queue(): Promise<any[]> {
  const res = await spotifyFetch("me/player/queue");
  if (!res?.ok) return [];
  return ((await res.json()).queue || []).filter((t: any) => t?.type === "track");
}

// "Similar songs": restart the current song on its own (same position), so Spotify's autoplay
// fills Up Next with songs like it (same vibe, genre and language). If Spotify's queue stays
// empty (autoplay off), queue more songs by the same artist instead.
export async function POST(req: NextRequest) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  const nowRes = await spotifyFetch("me/player");
  if (!nowRes) return NextResponse.json({ error: "not_connected" }, { status: 401 });
  const now = nowRes.status === 200 ? await nowRes.json().catch(() => null) : null;
  const item = now?.item;
  if (!item?.uri || item.type !== "track") return NextResponse.json({ error: "nothing_playing" }, { status: 409 });

  const started = await play({ uris: [item.uri], position_ms: now.progress_ms ?? 0 });
  if (!started.ok) return NextResponse.json(started, { status: started.error === "no_device" ? 404 : started.error === "busy" ? 429 : started.error === "failed" ? 502 : 403 });
  if (!now.is_playing) await spotifyFetch("me/player/pause", { method: "PUT" });

  for (let i = 0; i < 4; i++) {
    await wait(900);
    const q = await queue();
    if (q.length >= 5) return NextResponse.json({ ok: true, count: Math.min(q.length, WANT), source: "spotify" });
  }

  // Fallback: more from the same artist, queued after this song.
  const artist = item.artists?.[0]?.name;
  if (!artist) return NextResponse.json({ ok: true, count: 0, source: "none" });
  const s = await spotifyFetch(`search?type=track&limit=30&q=${encodeURIComponent(`artist:"${artist}"`)}`);
  const found: any[] = s?.ok ? (await s.json()).tracks?.items || [] : [];
  const picks = found.filter((t) => t?.uri && t.id !== item.id).slice(0, WANT);
  let added = 0;
  for (const t of picks) {
    const r = await spotifyFetch(`me/player/queue?uri=${encodeURIComponent(t.uri)}`, { method: "POST" });
    if (r?.ok) added++;
  }
  return NextResponse.json({ ok: true, count: added, source: "artist" });
}
