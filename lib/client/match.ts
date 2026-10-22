import type { AppleSong, Track } from "./types";
import { ensureIsrc } from "./spotifyApi";
import { searchItunes } from "./itunes";
import { best, normalize } from "../matchCore";

// Spotify track → Apple Music catalog song.
// With MusicKit: 1) exact ISRC lookup, 2) "track + artist" search.
// Without (free mode): "track + artist" via the iTunes Search API. Results are scored against
// name / artist / duration so we don't play the wrong version.

const cache = new Map<string, Promise<AppleSong | null>>();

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
