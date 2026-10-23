import { NextRequest, NextResponse } from "next/server";
import { foreignOrigin } from "@/lib/http";
import { spotifyFetch } from "@/lib/spotify";
import { setJSON, storeConfigured } from "@/lib/store";
import { commandKey, countryOf, phoneSong, type Command } from "@/lib/phoneSong";
import { currentUser } from "@/lib/who";
import type { Track } from "@/lib/client/types";

export const dynamic = "force-dynamic";

// The website picked a song: the iPhone shortcut plays it on its next check-in (a few seconds),
// and keeps it until Spotify itself moves to another track.
export async function POST(req: NextRequest) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  if (!storeConfigured()) return NextResponse.json({ error: "iPhone sync storage isn't set up." }, { status: 501 });
  const who = await currentUser();
  const user = who?.id;
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const body = await req.json().catch(() => null);
  const t = body?.track;
  if (!t?.id || !t?.name || !Array.isArray(t?.artists)) return NextResponse.json({ error: "Missing track." }, { status: 400 });
  const track: Track = {
    id: String(t.id),
    name: String(t.name),
    artists: t.artists.map(String),
    album: String(t.album ?? ""),
    artwork: null,
    durationMs: Number(t.durationMs) || 0,
    isrc: null,
  };

  // Remember what Spotify is on now, so a later Spotify track change takes over again.
  // (A guest has no Spotify: the song stays until the website picks another.)
  const now = who?.guest ? null : await spotifyFetch("me/player/currently-playing");
  const playing = now?.status === 200 ? await now.json().catch(() => null) : null;
  const spotifyId: string | null = playing?.is_playing && playing.item?.id ? playing.item.id : null;

  const song = await phoneSong(track, countryOf(req.headers), `web${Date.now()}-`);
  const cmd: Command = { ...song, spotifyId, at: Date.now() };
  await setJSON(commandKey(user), cmd, 6 * 60 * 60);
  return NextResponse.json({ ok: true, title: song.title });
}
