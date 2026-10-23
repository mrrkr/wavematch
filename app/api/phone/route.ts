import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { API, refresh } from "@/lib/spotify";
import { readPhoneKey } from "@/lib/phone";
import { best, normalize } from "@/lib/matchCore";
import { searchItunes } from "@/lib/client/itunes";
import type { Track } from "@/lib/client/types";

export const dynamic = "force-dynamic";

// Polled every few seconds by the WaveMatch Sync shortcut. Returns what Spotify is playing,
// already matched to Apple Music:
//   song   "<spotify id>:<apple id>" (changes when the track changes; "" when nothing is playing)
//   query  "<title> <artist>" as Apple names it, for the shortcut's Search iTunes Store step
//   apple_title / url  Apple's title (to check what's playing) and the song's Apple Music link
//   stop   "yes" (with message) when the shortcut should quit
const stop = (message: string) => NextResponse.json({ stop: "yes", message });

// Access tokens per phone key, reused while this server instance stays warm.
const tokens = new Map<string, { token: string; expiresAt: number }>();

async function accessToken(refreshToken: string, force = false): Promise<string> {
  const id = crypto.createHash("sha256").update(refreshToken).digest("hex");
  const hit = tokens.get(id);
  if (hit && !force && hit.expiresAt - Date.now() > 60_000) return hit.token;
  const s = await refresh({ accessToken: "", refreshToken, expiresAt: 0 }, true);
  tokens.set(id, { token: s.accessToken, expiresAt: s.expiresAt });
  return s.accessToken;
}

export async function GET(req: NextRequest) {
  const refreshToken = readPhoneKey((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim());
  if (!refreshToken) return stop("This shortcut isn't linked. Open WaveMatch on your iPhone, tap \"iPhone sync\" and install it again.");

  const nowPlaying = (token: string) =>
    fetch(`${API}/me/player/currently-playing`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });

  let res: Response;
  try {
    res = await nowPlaying(await accessToken(refreshToken));
    if (res.status === 401) res = await nowPlaying(await accessToken(refreshToken, true));
  } catch {
    return stop("Spotify signed this shortcut out. Open WaveMatch on your iPhone, tap \"iPhone sync\" and install it again.");
  }

  const out: Record<string, string> = { song: "" };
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
  console.log(`phone: new track, ${hit ? "matched on Apple Music" : "no Apple match, searching by name"}`);
  out.apple_title = hit ? hit.name : track.name;
  // Fallback for the shortcut: opens the song (or a search for it) in the Apple Music app.
  out.url = hit
    ? `https://music.apple.com/${country}/song/${hit.id}`
    : `https://music.apple.com/${country}/search?term=${encodeURIComponent(out.query)}`;
  out.title = track.name;
  out.artist = track.artists.join(", ");
  return NextResponse.json(out);
}
