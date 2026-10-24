import { best, normalize } from "./matchCore";
import { searchItunes } from "./client/itunes";
import type { AppleSong, Track } from "./client/types";
import { getManyJSON, setJSON } from "./store";

// A Spotify track, matched to Apple Music, in the shape the WaveMatch Sync shortcut reads:
//   song   "<spotify id>:<apple id>" (a new value means "play this")
//   query  "<title> <artist>" as Apple names it, for the shortcut's Search iTunes Store step
//   query2 a plainer search ("<title> <first artist>", no "(feat. …)" or " - Remastered"), tried
//          when the first finds nothing; "" when it would be the same
//   apple_title / url  Apple's title (to check what's playing) and the song's Apple Music link
export type PhoneSong = { song: string; query: string; query2: string; apple_title: string; url: string; title: string; artist: string };
/** A song for the iPhone, and how long Apple Music's version of it is (0 if unknown). */
export type Matched = PhoneSong & { ms: number };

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

/** Apple Music's version of a song, as found before: by this server (for everyone) or by the
 *  person's own browser (`user`; Apple's search answers it reliably, while this server's searches
 *  can be refused, which left Spotify songs with no match). */
export type AppleMatch = Pick<AppleSong, "id" | "name" | "artist" | "durationMs">;
const MATCH_DAYS = 30;
export const matchKey = (trackId: string, user?: string) => (user ? `wm:am:${user}:${trackId}` : `wm:am:${trackId}`);
export const saveMatch = (trackId: string, m: AppleMatch, user?: string) =>
  setJSON(matchKey(trackId, user), { id: m.id, name: m.name, artist: m.artist, durationMs: m.durationMs }, MATCH_DAYS * 24 * 60 * 60).catch(() => {});

export async function phoneSong(track: Track, country: string, tag = "", user?: string): Promise<Matched> {
  const keys = user ? [matchKey(track.id, user), matchKey(track.id)] : [matchKey(track.id)];
  const known = ((await getManyJSON(keys).catch(() => [])) as (AppleMatch | null)[]).find((m) => m?.id);
  let hit: AppleMatch | null = known ?? null;
  if (!hit) {
    try {
      hit =
        best(track, await searchItunes(`${normalize(track.name)} ${normalize(track.artists[0] || "")}`.trim(), 10, country), 0.62) ??
        best(track, await searchItunes(`${track.name} ${track.artists[0] || ""}`.trim(), 10, country), 0.62);
    } catch {
      // Apple refused or hiccuped: the plainer search below usually still finds it on the iPhone.
    }
    if (hit) await saveMatch(track.id, hit);
  }
  // With Apple's own names the search finds it. Without them, Spotify's "Song - From \"Film\"" or
  // "Song - Remastered" often finds nothing on Apple, so the plain title and first artist go first.
  const raw = `${track.name} ${track.artists[0] || ""}`.trim();
  const simple = `${plain(track.name)} ${firstArtist(track.artists[0] ?? "")}`.trim();
  const query = hit ? `${hit.name} ${hit.artist}` : simple;
  const query2 = hit ? `${plain(hit.name)} ${firstArtist(hit.artist)}`.trim() : raw;
  return {
    song: `${tag}${track.id}:${hit?.id ?? "search"}`,
    query,
    query2: query2.toLowerCase() === query.toLowerCase() ? "" : query2,
    apple_title: hit ? hit.name : track.name,
    // Fallback for the shortcut: opens the song (or a search for it) in the Apple Music app.
    url: hit ? `https://music.apple.com/${country}/song/${hit.id}` : `https://music.apple.com/${country}/search?term=${encodeURIComponent(query)}`,
    title: track.name,
    artist: track.artists.join(", "),
    // Apple Music's own length, so the next song starts when this one really ends there.
    ms: hit?.durationMs || track.durationMs || 0,
  };
}

/** "Song (feat. X) - Remastered 2011" → "Song", keeping letters of any script. */
const plain = (title: string) =>
  title
    .replace(/\s*[(\[].*?[)\]]/g, "")
    .replace(/\s+-\s+.*$/, "")
    .replace(/\s+/g, " ")
    .trim() || title;
/** "A, B & C" → "A". */
const firstArtist = (artist: string) => artist.split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)[0]?.trim() || artist;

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

export type Presence = {
  at: number;
  title: string | null;
  artist: string | null;
  device?: string | null;
  /** WaveMatch's id for the song the iPhone is on (website picks), or the Spotify song it moved on to. */
  trackId?: string | null;
  /** The iPhone moved on to `trackId` before Spotify did, and only the website can move Spotify. */
  ahead?: boolean;
  /** When the song started on the iPhone (estimated), how long Apple Music's version is, and
   *  whether it's paused (from the website). */
  songAt?: number;
  songMs?: number;
  paused?: boolean;
};

/** A song waiting its turn: just enough to match it to Apple Music and show it. */
export type QueuedTrack = Pick<Track, "id" | "name" | "artists" | "album" | "durationMs">;
// A song sent from the website. It wins until Spotify moves to a different track.
export type Command = PhoneSong & {
  spotifyId: string | null;
  at: number;
  /** WaveMatch's id for this song, so the website knows which one the iPhone is on. */
  trackId?: string;
  /** Apple Music's length of this song. */
  ms?: number;
  /** What plays after it, in order (the website's Up Next). The server moves on to the first one
   *  when this song ends on the iPhone, so it keeps going with the website closed. */
  queue?: QueuedTrack[];
  /** queue[0], already matched to Apple Music. */
  next?: { trackId: string; song: Matched };
};

/** The song the iPhone is playing and when it started there (estimated), so WaveMatch knows when
 *  Apple Music gets to the end of it (`ms`, Apple's length). `paused`: when Pause was pressed on the
 *  website. `seen`: the iPhone reported this song's title playing (so a different title later means
 *  Next was pressed there). */
export type Clock = {
  song: string;
  at: number;
  ms: number;
  paused?: number;
  seen?: boolean;
  /** It ended with nothing to play after it (when we last looked). */
  done?: number;
  /** With Spotify, when Apple Music finished first and the iPhone went on to Spotify's next songs
   *  before Spotify did: the song it's on, Spotify's song back then, the ones played since, and
   *  what's left of Spotify's queue. */
  trackId?: string;
  from?: string;
  led?: string[];
  queue?: QueuedTrack[];
};
export const clockKey = (user: string) => `wm:clock:${user}`;
