import { spotifyFetch } from "./spotify";

// Spotify Connect playback control. Spotify plays on one of the listener's devices, its own
// algorithm (autoplay) picks what comes next, and WaveMatch + the iPhone follow along.

export type Device = { id: string; name: string; type: string; is_active: boolean; is_restricted: boolean };

const TRACK = /^spotify:track:[A-Za-z0-9]{22}$/;
const CONTEXT = /^spotify:(playlist|album|artist):[A-Za-z0-9]{22}$/;

export const validTrack = (u: unknown): u is string => typeof u === "string" && TRACK.test(u);
export const validContext = (u: unknown): u is string => typeof u === "string" && CONTEXT.test(u);

export async function devices(): Promise<Device[]> {
  const res = await spotifyFetch("me/player/devices");
  if (!res?.ok) return [];
  return ((await res.json()).devices || []) as Device[];
}

/** The device to play on when nothing is active: a computer first, then anything usable. */
export function pickDevice(list: Device[]): Device | null {
  const usable = list.filter((d) => !d.is_restricted);
  return usable.find((d) => d.is_active) || usable.find((d) => d.type === "Computer") || usable[0] || null;
}

export type PlayError = "no_device" | "scope" | "premium" | "busy" | "failed";
export type PlayResult = { ok: true; device: string | null } | { ok: false; error: PlayError; detail?: string };

/** What a failed Spotify player call means for the listener. */
export function playError(status: number, detail?: string): PlayError {
  if (status === 404) return "no_device";
  if (status === 429) return "busy";
  if (status === 403) return /premium/i.test(detail || "") ? "premium" : "scope";
  return "failed";
}

/** PUT me/player/play, waking up one of the listener's devices if none is active. */
export async function play(body: Record<string, unknown>): Promise<PlayResult> {
  const send = (deviceId?: string) =>
    spotifyFetch(`me/player/play${deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : ""}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  let res = await send();
  let device: string | null = null;
  if (res?.status === 404) {
    const d = pickDevice(await devices());
    if (!d) return { ok: false, error: "no_device" };
    device = d.name;
    res = await send(d.id);
  }
  if (!res) return { ok: false, error: "failed", detail: "not_connected" };
  if (res.ok) return { ok: true, device };
  const detail = (await res.json().catch(() => null))?.error?.message;
  return { ok: false, error: playError(res.status, detail), detail };
}
