import type { Playlist, Track } from "./types";

export class SpotifyError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function get<T = any>(path: string): Promise<T> {
  const res = await fetch(`/api/spotify/${path}`, { cache: "no-store" });
  if (!res.ok) {
    let msg = `Spotify request failed (${res.status})`;
    try {
      msg = (await res.json())?.error?.message || msg;
    } catch {}
    throw new SpotifyError(res.status, msg);
  }
  return res.json();
}

export function toTrack(t: any): Track | null {
  if (!t || t.type !== "track" || t.is_local || !t.id) return null;
  return {
    id: t.id,
    name: t.name,
    artists: (t.artists || []).map((a: any) => a.name),
    album: t.album?.name ?? "",
    artwork: t.album?.images?.[0]?.url ?? null,
    durationMs: t.duration_ms ?? 0,
    isrc: t.external_ids?.isrc ?? null,
  };
}

const tracksFrom = (items: any[], pick: (i: any) => any) =>
  items.map((i) => toTrack(pick(i))).filter((t): t is Track => !!t);

export type Page<T> = { items: T[]; next: number | null };

const nextOffset = (data: any, offset: number, limit: number) =>
  data.next ? offset + limit : null;

export async function getPlaylists(offset = 0, limit = 50): Promise<Page<Playlist>> {
  const d = await get(`me/playlists?limit=${limit}&offset=${offset}`);
  return {
    items: (d.items || []).filter(Boolean).map((p: any) => ({
      id: p.id,
      name: p.name,
      image: p.images?.[0]?.url ?? null,
      owner: p.owner?.display_name ?? "",
      // `tracks` was renamed `items` for Development Mode apps in Feb 2026.
      total: p.items?.total ?? p.tracks?.total ?? null,
    })),
    next: nextOffset(d, offset, limit),
  };
}

export async function getPlaylistTracks(id: string, offset = 0, limit = 50): Promise<Page<Track>> {
  const d = await get(`playlists/${id}/items?limit=${limit}&offset=${offset}`);
  return { items: tracksFrom(d.items || [], (i) => i.item ?? i.track), next: nextOffset(d, offset, limit) };
}

export async function getLikedTracks(offset = 0, limit = 50): Promise<Page<Track>> {
  const d = await get(`me/tracks?limit=${limit}&offset=${offset}`);
  return { items: tracksFrom(d.items || [], (i) => i.track), next: nextOffset(d, offset, limit) };
}

export async function getRecentTracks(): Promise<Page<Track>> {
  const d = await get(`me/player/recently-played?limit=50`);
  const seen = new Set<string>();
  const items = tracksFrom(d.items || [], (i) => i.track).filter((t) => !seen.has(t.id) && !!seen.add(t.id));
  return { items, next: null };
}

/** Spotify track search. Development Mode apps get at most 10 results per page. */
export async function searchTracks(q: string, offset = 0, limit = 10): Promise<Page<Track>> {
  const params = new URLSearchParams({ q, type: "track", limit: String(limit), offset: String(offset) });
  const d = await get(`search?${params}`);
  const items = (d.tracks?.items || []).map(toTrack).filter((t: Track | null): t is Track => !!t);
  return { items, next: d.tracks?.next && offset + limit < 100 ? offset + limit : null };
}

export type NowPlaying = { track: Track | null; isPlaying: boolean };

/** What the user's Spotify (phone, desktop, anywhere) is playing right now. */
export async function getNowPlaying(): Promise<NowPlaying> {
  const d = await get(`me/player/currently-playing`);
  return { track: toTrack(d?.item), isPlaying: !!d?.is_playing };
}

/** Fills in a missing ISRC (some endpoints omit external_ids) from the single-track endpoint. */
export async function ensureIsrc(t: Track): Promise<Track> {
  if (t.isrc) return t;
  try {
    const full = toTrack(await get(`tracks/${t.id}`));
    return full?.isrc ? { ...t, isrc: full.isrc } : t;
  } catch {
    return t;
  }
}
