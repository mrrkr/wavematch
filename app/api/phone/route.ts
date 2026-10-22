import { NextRequest, NextResponse } from "next/server";
import { API, refresh } from "@/lib/spotify";
import { phoneKey, readPhoneKey } from "@/lib/phone";
import { best, normalize } from "@/lib/matchCore";
import { searchItunes } from "@/lib/client/itunes";
import type { Track } from "@/lib/client/types";
import type { SpotifySession } from "@/lib/session";

export const dynamic = "force-dynamic";

// Polled every few seconds by the WaveMatch Sync shortcut. Returns what Spotify is playing,
// already matched to Apple Music:
//   song   "<spotify id>:<apple id>" (changes when the track changes; "" when nothing is playing)
//   query  "<title> <artist>" as Apple names it, for the shortcut's Search iTunes Store step
//   key    a replacement phone key, only when Spotify's tokens were refreshed
//   stop   "yes" (with message) when the shortcut should quit
const stop = (message: string) => NextResponse.json({ stop: "yes", message });

export async function GET(req: NextRequest) {
  const key = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  let session = readPhoneKey(key);
  if (!session) return stop("This iPhone isn't linked yet. Open WaveMatch on your iPhone and tap \"Set up iPhone sync\".");

  let rotated = false;
  const renew = async (s: SpotifySession) => {
    rotated = true;
    return refresh(s);
  };
  const nowPlaying = (s: SpotifySession) =>
    fetch(`${API}/me/player/currently-playing`, { headers: { Authorization: `Bearer ${s.accessToken}` }, cache: "no-store" });

  let res: Response;
  try {
    if (session.expiresAt - Date.now() < 60_000) session = await renew(session);
    res = await nowPlaying(session);
    if (res.status === 401) {
      session = await renew(session);
      res = await nowPlaying(session);
    }
  } catch {
    return stop("Spotify signed this iPhone out. Open WaveMatch on your iPhone and tap \"Set up iPhone sync\" again.");
  }

  const out: Record<string, string> = { song: "" };
  if (rotated) out.key = phoneKey(session);

  if (res.status === 403) {
    return stop("Spotify blocked this account. It must be on the app's User Management list, and the app owner needs Premium.");
  }
  if (res.status === 204 || !res.ok) return NextResponse.json(out);

  const data = await res.json().catch(() => null);
  const item = data?.item;
  if (!data?.is_playing || item?.type !== "track" || !item.id) return NextResponse.json(out);

  // Same track as last time: skip the Apple lookup.
  const last = req.headers.get("x-wavematch-last") || "";
  if (last.startsWith(`${item.id}:`)) {
    out.song = last;
    return NextResponse.json(out);
  }

  const track: Track = {
    id: item.id,
    name: item.name,
    artists: (item.artists || []).map((a: any) => a.name),
    album: item.album?.name ?? "",
    artwork: null,
    durationMs: item.duration_ms ?? 0,
    isrc: null,
  };
  const country = (req.headers.get("x-vercel-ip-country") || "us").toLowerCase();
  let hit = null;
  try {
    hit =
      best(track, await searchItunes(`${normalize(track.name)} ${normalize(track.artists[0] || "")}`.trim(), 10, country), 0.62) ??
      best(track, await searchItunes(`${track.name} ${track.artists[0] || ""}`.trim(), 10, country), 0.62);
  } catch {
    // Apple search hiccup: fall back to Spotify's own title below.
  }

  out.song = `${track.id}:${hit?.id ?? "search"}`;
  out.query = hit ? `${hit.name} ${hit.artist}` : `${track.name} ${track.artists[0] || ""}`.trim();
  out.title = track.name;
  out.artist = track.artists.join(", ");
  return NextResponse.json(out);
}
