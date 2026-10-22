import type { AppleSong, Track } from "./types";
import { ensureIsrc } from "./spotifyApi";
import { searchItunes } from "./itunes";

// Spotify track → Apple Music catalog song.
// With MusicKit: 1) exact ISRC lookup, 2) "track + artist" search.
// Without (free mode): "track + artist" via the iTunes Search API. Results are scored against
// name / artist / duration so we don't play the wrong version.

const cache = new Map<string, Promise<AppleSong | null>>();

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s*[\(\[].*?[\)\]]/g, "") // (feat. x), [Remastered]
    .replace(/\s+-\s+.*(remaster|version|edit|mix|live|mono|stereo).*$/i, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function similarity(a: string, b: string): number {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.85;
  const xs = new Set(x.split(" "));
  const ys = new Set(y.split(" "));
  const inter = [...xs].filter((w) => ys.has(w)).length;
  return inter / new Set([...xs, ...ys]).size;
}

function toSong(d: any, via: AppleSong["via"]): AppleSong {
  const a = d.attributes || {};
  return {
    id: d.id,
    name: a.name,
    artist: a.artistName,
    album: a.albumName,
    artwork: a.artwork?.url ? a.artwork.url.replace("{w}", "600").replace("{h}", "600") : null,
    durationMs: a.durationInMillis ?? 0,
    via,
  };
}

function score(t: Track, s: AppleSong): number {
  const name = similarity(t.name, s.name);
  const artist = Math.max(0, ...t.artists.map((a) => similarity(a, s.artist)), similarity(t.artists.join(" "), s.artist));
  const diff = Math.abs(t.durationMs - s.durationMs);
  const duration = !t.durationMs || !s.durationMs ? 0.5 : diff < 3000 ? 1 : diff < 10000 ? 0.6 : diff < 30000 ? 0.2 : 0;
  return name * 0.5 + artist * 0.35 + duration * 0.15;
}

function best(t: Track, songs: AppleSong[], threshold: number): AppleSong | null {
  let top: AppleSong | null = null;
  let topScore = threshold;
  for (const s of songs) {
    const sc = score(t, s);
    if (sc >= topScore) {
      top = s;
      topScore = sc;
    }
  }
  return top;
}

async function lookupFree(t: Track): Promise<AppleSong | null> {
  const artist = normalize(t.artists[0] || "");
  const hit = best(t, await searchItunes(`${normalize(t.name)} ${artist}`.trim()), 0.62);
  if (hit) return hit;
  // Retry with the raw title in case normalizing stripped something meaningful.
  return best(t, await searchItunes(`${t.name} ${t.artists[0] || ""}`.trim()), 0.62);
}

async function lookup(music: any, track: Track): Promise<AppleSong | null> {
  if (!music) return lookupFree(track);
  const sf = music.storefrontId || "us";
  const t = await ensureIsrc(track);

  if (t.isrc) {
    try {
      const r = await music.api.music(`/v1/catalog/${sf}/songs`, { "filter[isrc]": t.isrc });
      const songs = (r?.data?.data || []).map((d: any) => toSong(d, "isrc"));
      // Same ISRC = same recording, so a low bar is fine; scoring just picks the best edition.
      const hit = best(t, songs, 0) ?? songs[0];
      if (hit) return hit;
    } catch {
      // fall through to search
    }
  }

  const term = `${normalize(t.name)} ${normalize(t.artists[0] || "")}`.trim();
  const r = await music.api.music(`/v1/catalog/${sf}/search`, { term, types: "songs", limit: 10 });
  const songs = (r?.data?.results?.songs?.data || []).map((d: any) => toSong(d, "search"));
  return best(t, songs, 0.62);
}

export function resolveOnApple(music: any, track: Track): Promise<AppleSong | null> {
  let p = cache.get(track.id);
  if (!p) {
    p = lookup(music, track);
    p.catch(() => cache.delete(track.id)); // allow retry after network errors
    cache.set(track.id, p);
  }
  return p;
}
