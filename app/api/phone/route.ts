import crypto from "crypto";
import { NextRequest, NextResponse, after } from "next/server";
import { API, limitedFor, noteLimit, refresh } from "@/lib/spotify";
import { phoneKey, readGuestPhoneKey, readPhoneKey } from "@/lib/phone";
import { guestUser, validGuestId } from "@/lib/guest";
import { guestCode, spotifyCode } from "@/lib/guestCode";
import { normalize } from "@/lib/matchCore";
import { recordDevice, recordPlay } from "@/lib/db";
import { getJSON, getManyJSON, setJSON, takeJSON } from "@/lib/store";
import type { Track } from "@/lib/client/types";
import {
  bumpKey,
  clockKey,
  commandKey,
  controlKey,
  countryOf,
  phoneSong,
  presenceKey,
  startKey,
  trackFromSpotify,
  type Clock,
  type Command,
  type Control,
  type Presence,
  type QueuedTrack,
} from "@/lib/phoneSong";

export const dynamic = "force-dynamic";

// Polled every few seconds by the WaveMatch Sync shortcut. Returns the song the iPhone should
// play (see PhoneSong in lib/phoneSong.ts): a song picked on the website, otherwise whatever
// Spotify is on. Also tells the website the iPhone is connected. `stop: "yes"` (with a message)
// tells the shortcut to quit.
//
// Apple Music on the iPhone plays one song at a time (queueing in its Up Next stopped the
// shortcut on Rick's iPhone: "Could not communicate with a helper application", 2026-10-24), so
// this server keeps the time: it knows how long Apple Music's version of the song is and when it
// started, and hands out the next song as it ends. `wait` tells the shortcut to check in sooner
// than usual when a song is about to end.
const stop = (message: string) => NextResponse.json({ stop: "yes", message });

/** From our answer to the song playing on the iPhone (the shortcut searches Apple Music, then starts it). */
const START_MS = 2000;
/** Hand out the next song this much before the current one ends there, so it starts as that one ends. */
const LEAD_MS = 2000;
/** The shortcut's usual wait between check-ins, in seconds. */
const CHECK_S = 4;

// Per phone key, while this server instance stays warm: access token, Spotify user id, Spotify's
// last answer, and when we last told the website this iPhone is connected.
type Snap = { at: number; ok: boolean; data: any; nextAt: number };
type Entry = {
  token?: string;
  expiresAt?: number;
  user?: string;
  userTriedAt?: number;
  seenAt?: number;
  seenSong?: string;
  seenAhead?: string | null;
  title?: string;
  artist?: string;
  /** Spotify's last answer, reused until nextAt. */
  snap?: Snap;
  /** false: this sign-in can't move Spotify to the next song (an older grant, or no Premium). */
  canSkip?: boolean;
  /** The account's 4-character code, for the hello. */
  code?: string;
  /** Already written to the database by this server instance. */
  playedFor?: string;
  savedDevice?: string;
};
const cache = new Map<string, Entry>();

// Spotify may send a new refresh token with each refresh (PKCE sign-in) and retire the old one,
// so the newest one is kept in storage, encrypted like the phone key, shared by all servers.
const tokenKey = (id: string) => `wm:rt:${id}`;
const latestToken = async (id: string) => readPhoneKey((await getJSON<string>(tokenKey(id)).catch(() => null)) || "");

async function accessToken(id: string, keyToken: string, force = false): Promise<string> {
  const c = cache.get(id) ?? {};
  cache.set(id, c);
  if (c.token && !force && (c.expiresAt ?? 0) - Date.now() > 60_000) return c.token;
  const used = (await latestToken(id)) || keyToken;
  const renew = (refreshToken: string) => refresh({ accessToken: "", refreshToken, expiresAt: 0 });
  let s;
  try {
    s = await renew(used);
  } catch (e) {
    // Another server may have just swapped it for a newer one.
    const newer = await latestToken(id);
    if (!newer || newer === used) throw e;
    s = await renew(newer);
  }
  if (s.refreshToken !== used) await setJSON(tokenKey(id), phoneKey(s.refreshToken), 180 * 24 * 60 * 60).catch(() => {});
  Object.assign(c, { token: s.accessToken, expiresAt: s.expiresAt });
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

/** What the shortcut tells us on each check-in. */
type CheckIn = {
  /** The song it last started (or was told about). */
  last: string;
  /** The iPhone's name, e.g. "Rohit's iPhone 15 Pro Max", shown on the website. */
  device: string | null;
  /** The title Apple Music is playing right now (guest mode only, see `watch`). */
  playingTitle: string;
  /** The song it couldn't find in Apple Music: WaveMatch moves on to the next one. */
  missed: string;
  country: string;
};

async function poll(req: NextRequest) {
  const h = req.headers;
  const bearer = (h.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const checkIn: CheckIn = {
    last: h.get("x-wavematch-last") || "",
    device: (h.get("x-wavematch-device") || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 60) || null,
    playingTitle: (h.get("x-wavematch-now") || "").trim().slice(0, 300),
    missed: (h.get("x-wavematch-missed") || "").trim(),
    country: countryOf(h),
  };
  const { last, device, missed, country } = checkIn;
  const guest = readGuestPhoneKey(bearer);
  if (guest) return guestPoll(guest, checkIn);
  const refreshToken = readPhoneKey(bearer);
  if (!refreshToken) return stop("This shortcut isn't linked. Open WaveMatch on your iPhone, tap the phone button and install it again.");
  const id = crypto.createHash("sha256").update(refreshToken).digest("hex");

  const spotify = (token: string, path: string, method: string) =>
    fetch(`${API}/${path}`, { method, headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const call = async (path: string, method = "GET") => {
    const res = await spotify(await accessToken(id, refreshToken), path, method);
    const out = res.status === 401 ? await spotify(await accessToken(id, refreshToken, true), path, method) : res;
    noteLimit(out);
    return out;
  };

  // Spotify asked us to wait: keep the current song and don't ask again yet.
  if (limitedFor()) return NextResponse.json({ song: last });

  const c = cache.get(id) ?? {};
  cache.set(id, c);
  try {
    // Who this is: asked once per server instance (retried at most once a minute).
    if (!c.user && Date.now() - (c.userTriedAt ?? 0) > 60_000) {
      c.userTriedAt = Date.now();
      const me = await call("me");
      if (me.ok) c.user = (await me.json().catch(() => null))?.id;
    }
  } catch (e) {
    if (revoked(e)) return stop(SIGNED_OUT);
  }
  const user = c.user;

  // A song picked on the website, when the website last changed Spotify's playback, and the
  // iPhone's song clock (one request).
  const [cmd, bump, clock0] = user
    ? ((await getManyJSON([commandKey(user), bumpKey(user), clockKey(user)]).catch(() => [null, null, null])) as [Command | null, number | null, Clock | null])
    : [null, null, null];
  let clock = clock0;
  // Play/Pause pressed on the website.
  const ctl = user ? await takeJSON<Control>(controlKey(user)).catch(() => null) : null;
  const fresh = ctl && Date.now() - ctl.at < 60_000 ? ctl : null;
  let clockChanged = !!fresh && pauseClock(clock, fresh);
  const ending = endingNow(clock, last, missed);
  const changedAt = Math.max(cmd?.at ?? 0, Number(bump) || 0);

  // Spotify allows each developer account a limited number of requests a day, so the shortcut's
  // check-ins (every few seconds) don't each ask Spotify. Spotify is asked when its song should
  // have ended, when the website just changed something, when the iPhone's song is ending, or every
  // half minute for changes made in Spotify itself.
  let snap = c.snap;
  if (!snap || Date.now() >= snap.nextAt || (changedAt && snap.at < changedAt + 3000) || (ending && !clock?.done && Date.now() - snap.at > 3000)) {
    let res: Response;
    try {
      res = await call("me/player/currently-playing");
    } catch (e) {
      // Only a revoked sign-in stops the shortcut; a busy Spotify just keeps the current song.
      return revoked(e) ? stop(SIGNED_OUT) : NextResponse.json({ song: last });
    }
    if (res.status === 429) return NextResponse.json({ song: last });
    if (res.status === 403) {
      return stop("Spotify blocked this account. It must be on the app's User Management list, and the app owner needs Premium.");
    }
    const data = res.status === 200 ? await res.json().catch(() => null) : null;
    snap = { at: Date.now(), ok: res.status === 200 || res.status === 204, data, nextAt: nextCheck(data) };
    c.snap = snap;
  }
  const data = snap.data;
  // Spotify's song, playing or paused: Apple Music on the iPhone does the playing.
  const track = trackFromSpotify(data?.item);
  const spotifyPlaying = !!data?.is_playing;

  // A song picked on the website wins until Spotify moves to another track.
  const picked = cmd && cmd.spotifyId === (track?.id ?? null) ? cmd : null;

  let out: Record<string, string> = { song: "" };
  let songMs = 0;
  let extra: Partial<Clock> = {};
  // The iPhone went on to Spotify's next song before Spotify did, and Spotify can't be moved from
  // here: the website moves it (to this track).
  let ahead: string | null = null;
  if (picked && user) {
    let cur = picked;
    // Its song ended on the iPhone (or wasn't found there): on to the next one the website lined up.
    if (ending && last === picked.song) {
      const moved = await stepQueue(picked, country);
      if (moved) {
        cur = moved;
        await setJSON(commandKey(user), moved, 6 * 60 * 60).catch(() => {});
        recordPlay({ id: user, guest: false }, played(moved));
      } else clockChanged = markDone(clock) || clockChanged;
    } else prepareNext(picked, user, country);
    out = last === cur.song ? { song: cur.song } : strings(cur);
    songMs = cur.ms ?? 0;
  } else if (track) {
    // The iPhone is on Spotify's song, or on songs after it that Spotify hasn't got to yet.
    const onTrack = last.startsWith(`${track.id}:`);
    const before = !onTrack && !!clock && clock.song === last && (clock.from === track.id || !!clock.led?.includes(track.id));
    if (onTrack || before) {
      out = { song: last };
      // (With nothing after it last time, Spotify's queue is asked again once a minute at most.)
      if (ending && user && Date.now() - (clock?.done ?? 0) > 60_000) {
        // Apple Music got to the end first (Spotify is paused, or its version is longer): on to
        // what Spotify plays next, and move Spotify along too.
        let list: QueuedTrack[] = before ? clock!.queue ?? [] : [];
        if (onTrack) {
          const q = await call("me/player/queue").catch(() => null);
          const body = q?.ok ? await q.json().catch(() => null) : null;
          list = ((body?.queue ?? []) as any[])
            .map(trackFromSpotify)
            .filter((t): t is Track => !!t && t.id !== track.id)
            .slice(0, 20)
            .map(queued);
        }
        const [n, ...rest] = list;
        if (n) {
          const song = await phoneSong({ ...n, artwork: null, isrc: null }, country, "", user);
          const { ms, ...fields } = song;
          out = { ...fields };
          songMs = ms;
          extra = { trackId: n.id, from: before ? clock!.from : track.id, led: [...(before ? clock!.led ?? [] : []), n.id].slice(-30), queue: rest };
          recordPlay({ id: user, guest: false }, { title: n.name, artist: n.artists.join(", "), album: n.album, durationMs: n.durationMs, spotifyId: n.id, source: "spotify" });
          if (onTrack && c.canSkip !== false) {
            after(async () => {
              const r = await call("me/player/next", "POST").catch(() => null);
              if (r?.status === 401 || r?.status === 403) c.canSkip = false;
              else if (r?.ok && !spotifyPlaying) await call("me/player/pause", "PUT").catch(() => null);
              if (c.snap) c.snap.nextAt = 0; // see where Spotify is now
            });
          }
        } else {
          clock!.done = Date.now();
          clockChanged = true;
        }
      }
      if (before && c.canSkip === false && out.song === last && clock?.trackId) ahead = clock.trackId;
    } else {
      const { ms, ...song } = await phoneSong(track, country, "", user);
      out = { ...song };
      songMs = ms;
      // Apple Music already moved on to it by itself: don't start it again.
      if (sameTitle(checkIn.playingTitle, song.apple_title)) out.already = "yes";
      if (user && c.playedFor !== track.id) {
        c.playedFor = track.id;
        recordPlay({ id: user, guest: false }, { title: track.name, artist: track.artists.join(", "), album: track.album, durationMs: track.durationMs, spotifyId: track.id, source: "spotify" });
      }
    }
  }

  if (fresh) out.ctl = fresh.action;
  // The shortcut hasn't started a song yet: Apple Music may have nothing to play or pause.
  if (!last) delete out.ctl;

  const started = startClock(out, last, songMs, extra);
  if (started) [clock, clockChanged] = [started, true];
  waitHint(out, clock);
  if (user && clock && clockChanged) await setJSON(clockKey(user), clock, 6 * 60 * 60).catch(() => {});

  // Let the website know this iPhone is connected (every 20s, or when something changes).
  if (out.title) Object.assign(c, { title: out.title, artist: out.artist });
  if (user && (clockChanged || Date.now() - (c.seenAt ?? 0) > 20_000 || c.seenSong !== out.song || c.seenAhead !== ahead)) {
    const presence: Presence = {
      at: Date.now(),
      title: out.song ? c.title ?? null : null,
      artist: out.song ? c.artist ?? null : null,
      device,
      trackId: ahead ?? (picked ? cmd?.trackId ?? null : null),
      ahead: !!ahead,
      ...songTiming(clock, out.song),
    };
    Object.assign(c, { seenAt: Date.now(), seenSong: out.song, seenAhead: ahead });
    if (device && c.savedDevice !== device) {
      c.savedDevice = device;
      recordDevice({ id: user, guest: false }, device);
    }
    await setJSON(presenceKey(user), presence, 60).catch(() => {});
  }

  // Shown once when the shortcut starts, with the account's code.
  if (!last) {
    if (user) await noteStart(user, device);
    if (user && !c.code) c.code = (await spotifyCode(user).catch(() => null)) ?? undefined;
    const code = c.code ? ` (code ${c.code})` : "";
    out.hello = track
      ? `Connected to your Spotify${code}. Starting its song in Apple Music. Keep this shortcut running.`
      : `Connected to your Spotify${code}, but nothing is on there. Play a song in Spotify and it starts here. Keep this shortcut running.`;
  }
  return NextResponse.json(out);
}

// Guest mode: no Spotify. The iPhone plays what the website picked, then what it lined up after it.
const guestSeen = new Map<string, { at: number; song: string }>();
const guestCodes = new Map<string, string>();
const guestDevices = new Map<string, string>();
async function guestPoll(id: string, { last, device, playingTitle, missed, country }: CheckIn) {
  if (!validGuestId(id)) return stop("This shortcut isn't linked. Open WaveMatch on your iPhone, tap the phone button and install it again.");
  const user = guestUser(id);
  let [cmd, clock] = (await getManyJSON([commandKey(user), clockKey(user)]).catch(() => [null, null])) as [Command | null, Clock | null];
  const ctl = await takeJSON<Control>(controlKey(user)).catch(() => null);
  const fresh = ctl && Date.now() - ctl.at < 60_000 ? ctl : null;
  let clockChanged = !!fresh && pauseClock(clock, fresh);

  let stepped = false;
  if (cmd && clock && clock.song === last && last === cmd.song) {
    // Apple Music reported this song playing: from then on, another title there means Next was
    // pressed on the iPhone (or Apple Music's own autoplay took over).
    if (!clock.seen && sameTitle(playingTitle, cmd.apple_title)) [clock.seen, clockChanged] = [true, true];
    const skipped = !!clock.seen && !!playingTitle && !sameTitle(playingTitle, cmd.apple_title);
    if (skipped || endingNow(clock, last, missed)) {
      const moved = await stepQueue(cmd, country);
      if (moved) {
        [cmd, stepped] = [moved, true];
        await setJSON(commandKey(user), moved, 6 * 60 * 60).catch(() => {});
        recordPlay({ id: user, guest: true }, played(moved));
      } else clockChanged = markDone(clock) || clockChanged;
    }
  }
  if (cmd && !stepped) prepareNext(cmd, user, country);

  const out: Record<string, string> = !cmd ? { song: "" } : last === cmd.song ? { song: cmd.song } : strings(cmd);
  out.watch = "yes"; // read what Apple Music plays, to follow Next on the lock screen
  if (fresh) out.ctl = fresh.action;
  // The shortcut hasn't started a song yet: Apple Music may have nothing to play or pause.
  if (!last) delete out.ctl;

  const started = startClock(out, last, cmd?.ms ?? 0);
  if (started) [clock, clockChanged] = [started, true];
  waitHint(out, clock);
  if (clock && clockChanged) await setJSON(clockKey(user), clock, 6 * 60 * 60).catch(() => {});

  const seen = guestSeen.get(user);
  if (clockChanged || !seen || Date.now() - seen.at > 20_000 || seen.song !== out.song) {
    guestSeen.set(user, { at: Date.now(), song: out.song });
    if (device && guestDevices.get(user) !== device) {
      guestDevices.set(user, device);
      recordDevice({ id: user, guest: true }, device);
    }
    const presence: Presence = {
      at: Date.now(),
      title: cmd?.title ?? null,
      artist: cmd?.artist ?? null,
      device,
      trackId: cmd?.trackId ?? null,
      ...songTiming(clock, out.song),
    };
    await setJSON(presenceKey(user), presence, 60).catch(() => {});
  }
  if (!last) {
    await noteStart(user, device);
    // First check-in: say which guest session this is, and its code for other devices.
    const code = guestCodes.get(user) ?? (await guestCode(id).catch(() => null));
    if (code) guestCodes.set(user, code);
    out.hello = `Connected to WaveMatch guest mode${code ? `, code ${code}` : ""}. Pick songs on WaveMatch${code ? ` (enter ${code} on any other device)` : ""} and they play here. Keep this shortcut running.`;
  }
  return NextResponse.json(out);
}

/* ───────── The iPhone's song clock ───────── */

/** The iPhone's song is ending now (or it couldn't find it): time to hand out the next one. */
function endingNow(k: Clock | null, last: string, missed: string): boolean {
  if (!k || !last || k.song !== last) return false;
  if (missed === last) return true;
  return !k.paused && k.ms > 0 && Date.now() >= k.at + k.ms - LEAD_MS;
}

/** The song ended and nothing comes after it (yet): noted once, so the end isn't handled again and again. */
function markDone(k: Clock | null): boolean {
  if (!k || k.done) return false;
  k.done = Date.now();
  return true;
}

/** A new song is going to the iPhone: its clock starts. */
function startClock(out: Record<string, string>, last: string, ms: number, extra: Partial<Clock> = {}): Clock | null {
  if (!out.song.includes(":") || out.song === last) return null;
  return { ...extra, song: out.song, at: Date.now() + (out.already === "yes" ? 0 : START_MS), ms };
}

/** Pause/Play on the website stops and restarts the clock. */
function pauseClock(k: Clock | null, ctl: Control): boolean {
  if (!k) return false;
  if (ctl.action === "pause" && !k.paused) {
    k.paused = ctl.at;
    return true;
  }
  if (ctl.action === "play" && k.paused) {
    k.at += Math.max(0, ctl.at - k.paused);
    delete k.paused;
    return true;
  }
  return false;
}

/** The song ends before the shortcut's next usual check-in: it checks in just in time instead. */
function waitHint(out: Record<string, string>, k: Clock | null) {
  if (!k || k.song !== out.song || k.paused || !k.ms) return;
  const s = (k.at + k.ms - LEAD_MS - Date.now()) / 1000;
  if (s > 0 && s < CHECK_S) out.wait = String(Math.max(1, Math.ceil(s)));
}

/** For the website: when the iPhone's song started and how long it is on Apple Music. */
function songTiming(k: Clock | null, song: string): Pick<Presence, "songAt" | "songMs" | "paused"> {
  if (!k || k.song !== song) return {};
  return { songAt: k.at, songMs: k.ms, paused: !!k.paused };
}

/* ───────── The website's Up Next ───────── */

/** The first song of the website's Up Next, as the song to play now. */
async function stepQueue(cmd: Command, country: string): Promise<Command | null> {
  const [first, ...rest] = cmd.queue ?? [];
  if (!first) return null;
  const song = cmd.next?.trackId === first.id ? cmd.next.song : await phoneSong({ ...first, artwork: null, isrc: null }, country, `q${Date.now()}-`);
  return { ...song, spotifyId: cmd.spotifyId, at: Date.now(), trackId: first.id, queue: rest };
}

/** Matches the next song to Apple Music ahead of time (after answering), so it starts right away. */
function prepareNext(cmd: Command, user: string, country: string) {
  const first = cmd.queue?.[0];
  if (!first || cmd.next?.trackId === first.id) return;
  after(async () => {
    const song = await phoneSong({ ...first, artwork: null, isrc: null }, country, `up${Date.now()}-`);
    // Only if the website didn't pick something else meanwhile.
    const now = await getJSON<Command>(commandKey(user)).catch(() => null);
    if (now?.song !== cmd.song || now.queue?.[0]?.id !== first.id) return;
    await setJSON(commandKey(user), { ...now, next: { trackId: first.id, song } }, 6 * 60 * 60).catch(() => {});
  });
}

const played = (cmd: Command) => ({ title: cmd.title, artist: cmd.artist, durationMs: cmd.ms ?? null, spotifyId: cmd.trackId ?? null, source: "queue" });
const queued = ({ id, name, artists, album, durationMs }: Track): QueuedTrack => ({ id, name, artists, album, durationMs });

// The shortcut just started (no song yet): tell the website, which then shows "Connected" with
// the iPhone's name and closes the setup window. Once a minute at most while it waits for a song.
const startNoted = new Map<string, number>();
async function noteStart(user: string, device: string | null) {
  if (Date.now() - (startNoted.get(user) ?? 0) < 60_000) return;
  startNoted.set(user, Date.now());
  await setJSON(startKey(user), { at: Date.now(), device }, 10 * 60).catch(() => {});
}

const sameTitle = (a?: string | null, b?: string | null) => !!a && !!b && normalize(a) === normalize(b);

/** The shortcut reads every field as text (numbers and lists stay here). */
function strings(cmd: object): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(cmd)) if (typeof v === "string") out[k] = v;
  return out;
}

const SIGNED_OUT = "Spotify signed this shortcut out. Open WaveMatch on your iPhone, tap the phone button and install it again.";
const revoked = (e: unknown) => /invalid_grant|invalid_client/.test(String((e as Error)?.message));

const PLAYING_CHECK_MS = 30_000;
const IDLE_CHECK_MS = 60_000;

/** When to ask Spotify again: just after this song ends, and at least every half minute. */
function nextCheck(data: any): number {
  const now = Date.now();
  const duration = data?.item?.duration_ms;
  if (!data?.is_playing || !duration) return now + IDLE_CHECK_MS;
  const left = duration - (data.progress_ms ?? 0);
  return now + Math.max(1500, Math.min(PLAYING_CHECK_MS, left + 1000));
}
