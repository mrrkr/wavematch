import { searchItunes } from "./itunes";
import type { Page } from "./spotifyApi";
import type { Track } from "./types";

// Guest mode: song search without a Spotify sign-in. Spotify's catalog when Spotify allows it,
// otherwise Apple's (the same songs the iPhone plays), searched straight from this browser.

const fromApple = async (term: string, limit: number): Promise<Track[]> =>
  (await searchItunes(term, limit)).map((s) => ({
    id: `am${s.id}`,
    name: s.name,
    artists: [s.artist],
    album: s.album,
    artwork: s.artwork,
    durationMs: s.durationMs,
    isrc: null,
  }));

/** Spotify's catalog via WaveMatch's server, or null when Spotify can't answer right now. */
async function spotifySearch(q: string, offset = 0): Promise<Page<Track> | null> {
  const d = await fetch(`/api/guest/search?${new URLSearchParams({ q, offset: String(offset) })}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  return d && !d.fallback && Array.isArray(d.items) ? { items: d.items, next: d.next ?? null } : null;
}

export async function guestSearch(q: string, offset = 0): Promise<Page<Track>> {
  const page = await spotifySearch(q, offset);
  if (page && (page.items.length || offset)) return page;
  // Apple returns everything in one go.
  return offset ? { items: [], next: null } : { items: await fromApple(q, 30), next: null };
}

/** "Similar Songs" for a guest: a radio mix of artists like this one, or else more by the same artist. */
export async function guestSimilar(t: Track): Promise<{ tracks: Track[]; radio: boolean }> {
  const artist = t.artists[0];
  if (!artist) return { tracks: [], radio: false };
  const radio = await fetch(`/api/guest/similar?${new URLSearchParams({ artist, title: t.name })}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (Array.isArray(radio?.items) && radio.items.length >= 5) return { tracks: radio.items, radio: true };
  return { tracks: await sameArtist(t, artist), radio: false };
}

async function sameArtist(t: Track, artist: string): Promise<Track[]> {
  const q = `artist:"${artist}"`;
  const first = await spotifySearch(q);
  let items = first?.items ?? [];
  if (first?.next) items = items.concat((await spotifySearch(q, first.next))?.items ?? []);
  if (!items.length) items = await fromApple(artist, 30).catch(() => []);
  const seen = new Set([t.id, t.name.toLowerCase()]);
  return items.filter((x) => !seen.has(x.id) && !seen.has(x.name.toLowerCase()) && !!seen.add(x.id) && !!seen.add(x.name.toLowerCase())).slice(0, 20);
}

/** Songs played in guest mode on this browser, newest first. */
const PLAYED_KEY = "wm_guest_played";
export function guestPlayed(): Track[] {
  try {
    const v = JSON.parse(localStorage.getItem(PLAYED_KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
export function rememberGuestPlay(t: Track) {
  try {
    const next = [t, ...guestPlayed().filter((x) => x.id !== t.id)].slice(0, 40);
    localStorage.setItem(PLAYED_KEY, JSON.stringify(next));
  } catch {}
}
