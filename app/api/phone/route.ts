import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { API, limitedFor, noteLimit, refresh } from "@/lib/spotify";
import { readPhoneKey } from "@/lib/phone";
import { getJSON, setJSON, takeJSON } from "@/lib/store";
import { controlKey, type Control, commandKey, countryOf, phoneSong, presenceKey, trackFromSpotify, type Command, type Presence } from "@/lib/phoneSong";

export const dynamic = "force-dynamic";

// Polled every few seconds by the WaveMatch Sync shortcut. Returns the song the iPhone should
// play (see PhoneSong in lib/phoneSong.ts): a song picked on the website, otherwise whatever
// Spotify is playing. Also tells the website the iPhone is connected. `stop: "yes"` (with a
// message) tells the shortcut to quit.
const stop = (message: string) => NextResponse.json({ stop: "yes", message });

// Per phone key, while this server instance stays warm: access token, Spotify user id, and
// when we last told the website this iPhone is connected.
type Entry = { token?: string; expiresAt?: number; user?: string; userTriedAt?: number; seenAt?: number; seenSong?: string; title?: string; artist?: string; playing?: boolean };
const cache = new Map<string, Entry>();

async function accessToken(id: string, refreshToken: string, force = false): Promise<string> {
  const c = cache.get(id) ?? {};
  if (c.token && !force && (c.expiresAt ?? 0) - Date.now() > 60_000) return c.token;
  const s = await refresh({ accessToken: "", refreshToken, expiresAt: 0 }, true);
  cache.set(id, { ...c, token: s.accessToken, expiresAt: s.expiresAt });
  return s.accessToken;
}

export async function GET(req: NextRequest) {
  try {
    return await poll(req);
  } catch (e) {
    // Never hand the shortcut an error page (it stops with "unknown error"): keep the current song.
    console.error("phone poll failed", e);
    return NextResponse.json({ song: req.headers.get("x-wavematch-last") || "" });
  }
}

async function poll(req: NextRequest) {
  const refreshToken = readPhoneKey((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim());
  if (!refreshToken) return stop("This shortcut isn't linked. Open WaveMatch on your iPhone, tap the phone button and install it again.");
  const id = crypto.createHash("sha256").update(refreshToken).digest("hex");

  const spotify = (token: string, path: string) =>
    fetch(`${API}/${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const call = async (path: string) => {
    const res = await spotify(await accessToken(id, refreshToken), path);
    return res.status === 401 ? spotify(await accessToken(id, refreshToken, true), path) : res;
  };

  const last = req.headers.get("x-wavematch-last") || "";
  // Spotify asked us to wait: keep the current song and don't ask again yet.
  if (limitedFor()) return NextResponse.json({ song: last });

  let res: Response;
  try {
    res = await call("me/player/currently-playing");
    noteLimit(res);
  } catch (e) {
    // Only a revoked sign-in stops the shortcut; a busy Spotify just keeps the current song.
    if (!/invalid_grant|invalid_client/.test(String((e as Error)?.message))) return NextResponse.json({ song: last });
    return stop("Spotify signed this shortcut out. Open WaveMatch on your iPhone, tap the phone button and install it again.");
  }
  if (res.status === 429) return NextResponse.json({ song: last });
  if (res.status === 403) {
    return stop("Spotify blocked this account. It must be on the app's User Management list, and the app owner needs Premium.");
  }

  const data = res.status === 200 ? await res.json().catch(() => null) : null;
  const track = data?.is_playing ? trackFromSpotify(data.item) : null;
  const c = cache.get(id) ?? {};
  if (!c.user && Date.now() - (c.userTriedAt ?? 0) > 60_000) {
    c.userTriedAt = Date.now();
    const me = await call("me").then((r) => (noteLimit(r), r.ok ? r.json() : null)).catch(() => null);
    c.user = me?.id;
    cache.set(id, c);
  }
  const user = c.user;

  // A song picked on the website wins until Spotify moves to another track.
  const cmd = user ? await getJSON<Command>(commandKey(user)).catch(() => null) : null;
  const picked = cmd && cmd.spotifyId === (track?.id ?? null) ? cmd : null;

  let out: Record<string, string> = { song: "" };
  if (picked) {
    out = last === picked.song ? { song: picked.song } : { ...picked, spotifyId: "", at: "" };
  } else if (track) {
    // Same track as last time: skip the Apple lookup.
    out = last.startsWith(`${track.id}:`) ? { song: last } : { ...(await phoneSong(track, countryOf(req.headers))) };
  }

  // Spotify was paused or resumed (on any device): do the same in Apple Music.
  if (res.status === 200 || res.status === 204) {
    const isPlaying = !!data?.is_playing;
    // (A new song starts by itself, so "play" is only for resuming the same one.)
    if (c.playing !== undefined && c.playing !== isPlaying && !picked && (!isPlaying || out.song === last)) out.ctl = isPlaying ? "play" : "pause";
    c.playing = isPlaying;
  }
  // Play/Pause pressed on the website.
  const ctl = user ? await takeJSON<Control>(controlKey(user)).catch(() => null) : null;
  if (ctl && Date.now() - ctl.at < 60_000) out.ctl = ctl.action;

  // Let the website know this iPhone is connected (every 20s, or when the song changes).
  if (out.title) Object.assign(c, { title: out.title, artist: out.artist });
  if (user && (Date.now() - (c.seenAt ?? 0) > 20_000 || c.seenSong !== out.song)) {
    const presence: Presence = { at: Date.now(), title: out.song ? c.title ?? null : null, artist: out.song ? c.artist ?? null : null };
    Object.assign(c, { seenAt: Date.now(), seenSong: out.song });
    await setJSON(presenceKey(user), presence, 60).catch(() => {});
  }
  cache.set(id, c);

  return NextResponse.json(out);
}
