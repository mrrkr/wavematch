import { best, normalize } from "./matchCore";
import { searchItunes } from "./client/itunes";
import type { Track } from "./client/types";

// A Spotify track, matched to Apple Music, in the shape the WaveMatch Sync shortcut reads:
//   song   "<spotify id>:<apple id>" (a new value means "play this")
//   query  "<title> <artist>" as Apple names it, for the shortcut's Search iTunes Store step
//   apple_title / url  Apple's title (to check what's playing) and the song's Apple Music link
export type PhoneSong = { song: string; query: string; apple_title: string; url: string; title: string; artist: string };

export function trackFromSpotify(item: any): Track | null {
  if (item?.type !== "track" || !item.id) return null;
  return {
    id: item.id,
    name: item.name,
    artists: (item.artists || []).map((a: any) => a.name),
    album: item.album?.name ?? "",
    artwork: null,
    durationMs: item.duration_ms ?? 0,
    isrc: null,
  };
}

export async function phoneSong(track: Track, country: string, tag = ""): Promise<PhoneSong> {
  let hit = null;
  try {
    hit =
      best(track, await searchItunes(`${normalize(track.name)} ${normalize(track.artists[0] || "")}`.trim(), 10, country), 0.62) ??
      best(track, await searchItunes(`${track.name} ${track.artists[0] || ""}`.trim(), 10, country), 0.62);
  } catch {
    // Apple search hiccup: fall back to Spotify's own title below.
  }
  const query = hit ? `${hit.name} ${hit.artist}` : `${track.name} ${track.artists[0] || ""}`.trim();
  return {
    song: `${tag}${track.id}:${hit?.id ?? "search"}`,
    query,
    apple_title: hit ? hit.name : track.name,
    // Fallback for the shortcut: opens the song (or a search for it) in the Apple Music app.
    url: hit ? `https://music.apple.com/${country}/song/${hit.id}` : `https://music.apple.com/${country}/search?term=${encodeURIComponent(query)}`,
    title: track.name,
    artist: track.artists.join(", "),
  };
}

export const countryOf = (headers: Headers) => (headers.get("x-vercel-ip-country") || "us").toLowerCase();

// Store keys, per Spotify user.
export const presenceKey = (user: string) => `wm:phone:${user}`;
/** When the shortcut last started running (its first check-in), so the website can say "Connected". */
export const startKey = (user: string) => `wm:start:${user}`;
export const commandKey = (user: string) => `wm:cmd:${user}`;
// Play/Pause pressed on the website, picked up once by the shortcut.
/** When the website last changed what Spotify plays (next, play, pause…), so the iPhone looks again. */
export const bumpKey = (user: string) => `wm:bump:${user}`;
export const controlKey = (user: string) => `wm:ctl:${user}`;
export type Control = { action: "pause" | "play"; at: number };

export type Presence = { at: number; title: string | null; artist: string | null; device?: string | null; trackId?: string | null };
// A song sent from the website. It wins until Spotify moves to a different track.
export type Command = PhoneSong & {
  spotifyId: string | null;
  at: number;
  /** WaveMatch's id for this song, so the website knows which one the iPhone is on. */
  trackId?: string;
  /** Guest mode: the song after this one, queued in Apple Music's Up Next on the iPhone so its
   *  lock-screen Next button (or the song ending) goes there. */
  up?: string;
  upQuery?: string;
  upAppleTitle?: string;
  upTitle?: string;
  upArtist?: string;
  upTrackId?: string;
};
