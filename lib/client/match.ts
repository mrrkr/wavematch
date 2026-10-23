import type { AppleSong, Track } from "./types";
import { searchItunes } from "./itunes";
import { best, normalize } from "../matchCore";

// Spotify track → the same song in the Apple Music catalog (for "Open in Music"), via the iTunes
// Search API. Results are scored against name / artist / duration so we don't pick the wrong version.

const cache = new Map<string, Promise<AppleSong | null>>();

async function lookup(t: Track): Promise<AppleSong | null> {
  const artist = normalize(t.artists[0] || "");
  const hit = best(t, await searchItunes(`${normalize(t.name)} ${artist}`.trim()), 0.62);
  if (hit) return hit;
  // Retry with the raw title in case normalizing stripped something meaningful.
  return best(t, await searchItunes(`${t.name} ${t.artists[0] || ""}`.trim()), 0.62);
}

export function resolveOnApple(track: Track): Promise<AppleSong | null> {
  let p = cache.get(track.id);
  if (!p) {
    p = lookup(track);
    p.catch(() => cache.delete(track.id)); // allow retry after network errors
    cache.set(track.id, p);
  }
  return p;
}
