import { NextRequest, NextResponse } from "next/server";
import { foreignOrigin } from "@/lib/http";
import { spotifyFetch } from "@/lib/spotify";
import { getJSON, setJSON, storeConfigured } from "@/lib/store";
import { commandKey, countryOf, phoneSong, type Command } from "@/lib/phoneSong";
import { currentUser } from "@/lib/who";
import type { Track } from "@/lib/client/types";
import { recordPlay } from "@/lib/db";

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
  const track = toTrack(body?.track);
  if (!track) return NextResponse.json({ error: "Missing track." }, { status: 400 });
  const next = toTrack(body?.next);
  const country = countryOf(req.headers);
  const prev = await getJSON<Command>(commandKey(user)).catch(() => null);

  let cmd: Command;
  if (body?.keep && prev?.trackId === track.id) {
    // The iPhone is already on this song (it moved on by itself): only its Up Next changes.
    cmd = { ...prev, at: Date.now() };
  } else {
    // Remember what Spotify is on now, so a later Spotify track change takes over again.
    // (A guest has no Spotify: the song stays until the website picks another.)
    const now = who?.guest ? null : await spotifyFetch("me/player/currently-playing");
    const playing = now?.status === 200 ? await now.json().catch(() => null) : null;
    const spotifyId: string | null = playing?.is_playing && playing.item?.id ? playing.item.id : null;
    const song = await phoneSong(track, country, `web${Date.now()}-`);
    cmd = { ...song, spotifyId, at: Date.now(), trackId: track.id };
  }

  // Guest mode: queue the following song in Apple Music, so Next on the iPhone goes there.
  for (const k of ["up", "upQuery", "upAppleTitle", "upTitle", "upArtist", "upTrackId"] as const) delete cmd[k];
  if (next && who?.guest) {
    const n =
      prev?.upTrackId === next.id && prev.up
        ? { song: prev.up, query: prev.upQuery!, apple_title: prev.upAppleTitle!, title: prev.upTitle!, artist: prev.upArtist! }
        : await phoneSong(next, country, `up${Date.now()}-`);
    Object.assign(cmd, { up: n.song, upQuery: n.query, upAppleTitle: n.apple_title, upTitle: n.title, upArtist: n.artist, upTrackId: next.id });
  }
  await setJSON(commandKey(user), cmd, 6 * 60 * 60);
  const art = typeof body.track.artwork === "string" && body.track.artwork.startsWith("https://") ? body.track.artwork : null;
  const source = ["search", "similar", "queue", "spotify"].includes(body?.source) ? body.source : body?.keep ? "queue" : "search";
  recordPlay(who!, { title: track.name, artist: track.artists.join(", "), album: track.album, artwork: art, durationMs: track.durationMs, spotifyId: track.id, source });
  return NextResponse.json({ ok: true, title: cmd.title });
}

function toTrack(t: any): Track | null {
  if (!t?.id || !t?.name || !Array.isArray(t?.artists)) return null;
  return {
    id: String(t.id).slice(0, 100),
    name: String(t.name).slice(0, 300),
    artists: t.artists.slice(0, 10).map(String),
    album: String(t.album ?? "").slice(0, 300),
    artwork: null,
    durationMs: Number(t.durationMs) || 0,
    isrc: null,
  };
}
