import type { Playlist, Track } from "./types";

export class SpotifyError extends Error {
  /** For 429: seconds Spotify wants us to wait. */
  constructor(public status: number, message: string, public retryAfter = 0) {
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
    if (res.status === 429) msg = "Spotify is busy. Try again in a moment.";
    throw new SpotifyError(res.status, msg, Number(res.headers.get("retry-after")) || 30);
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

/* ───────── Spotify playback (Spotify plays; WaveMatch and the iPhone follow) ───────── */

export type Device = { id: string; name: string; type: string; active: boolean; volume: number | null };
export type Repeat = "off" | "context" | "track";

export type Playback = {
  track: Track | null;
  isPlaying: boolean;
  progressMs: number;
  /** When progressMs was read, to move the progress bar between polls. */
  at: number;
  device: Device | null;
  shuffle: boolean;
  repeat: Repeat;
};

const toDevice = (d: any): Device => ({
  id: d.id,
  name: d.name,
  type: d.type,
  active: !!d.is_active,
  volume: typeof d.volume_percent === "number" ? d.volume_percent : null,
});

export async function getPlayback(): Promise<Playback> {
  const d = await get(`me/player`);
  return {
    track: toTrack(d?.item),
    isPlaying: !!d?.is_playing,
    progressMs: d?.progress_ms ?? 0,
    at: Date.now(),
    device: d?.device ? toDevice(d.device) : null,
    shuffle: !!d?.shuffle_state,
    repeat: d?.repeat_state === "context" || d?.repeat_state === "track" ? d.repeat_state : "off",
  };
}

/** Spotify's Up Next: the queue plus what autoplay (its algorithm) will play after it. */
export async function getQueue(): Promise<Track[]> {
  const d = await get(`me/player/queue`);
  const seen = new Set<string>();
  // Spotify repeats a short queue to fill the list; show each song once.
  return (d?.queue || [])
    .map(toTrack)
    .filter((t: Track | null): t is Track => !!t && !seen.has(t.id) && !!seen.add(t.id));
}

/** Every device the listener's Spotify can play on (computer, phone, speakers…). */
export async function getDevices(): Promise<Device[]> {
  const d = await get(`me/player/devices`);
  return (d?.devices || []).filter((x: any) => x?.id && !x.is_restricted).map(toDevice);
}

export type ControlError = "no_device" | "scope" | "premium" | "busy" | "failed";

async function post(path: string, body?: unknown): Promise<{ ok: boolean; error?: ControlError; [k: string]: any }> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, ...d } : { ok: false, error: d.error || "failed", ...d };
  } catch {
    return { ok: false, error: "failed" };
  }
}

export const trackUri = (t: Track) => `spotify:track:${t.id}`;

/** Play on Spotify: a list of songs, or a playlist starting at a song. */
export const playOnSpotify = (p: { uris: string[] } | { context: string; offset?: string }) => post("/api/spotify/play", p);
export const spotifyControl = (action: "next" | "previous" | "pause" | "play") => post(`/api/spotify/player/${action}`);
export const spotifySeek = (ms: number) => post(`/api/spotify/player/seek?ms=${Math.round(ms)}`);
export const spotifyVolume = (pct: number) => post(`/api/spotify/player/volume?pct=${Math.round(pct)}`);
export const spotifyShuffle = (on: boolean) => post(`/api/spotify/player/shuffle?state=${on}`);
export const spotifyRepeat = (state: Repeat) => post(`/api/spotify/player/repeat?state=${state}`);
/** Move playback to another device, like Spotify's "Connect to a device". */
export const spotifyTransfer = (deviceId: string) => post(`/api/spotify/player/transfer?device=${encodeURIComponent(deviceId)}`);
/** Queue songs like the current one (Spotify's own suggestions). */
export const similarSongs = () => post("/api/spotify/radio");
