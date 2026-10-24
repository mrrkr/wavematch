import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { API, limitedFor, noteLimit, refresh } from "@/lib/spotify";
import { phoneKey, readGuestPhoneKey, readPhoneKey } from "@/lib/phone";
import { guestUser, validGuestId } from "@/lib/guest";
import { guestCode, spotifyCode } from "@/lib/guestCode";
import { normalize } from "@/lib/matchCore";
import { recordDevice, recordPlay } from "@/lib/db";
import { getJSON, getManyJSON, setJSON, takeJSON } from "@/lib/store";
import { bumpKey, startKey, controlKey, type Control, type PhoneSong, commandKey, countryOf, phoneSong, presenceKey, trackFromSpotify, type Command, type Presence } from "@/lib/phoneSong";

export const dynamic = "force-dynamic";

// Polled every few seconds by the WaveMatch Sync shortcut. Returns the song the iPhone should
// play (see PhoneSong in lib/phoneSong.ts): a song picked on the website, otherwise whatever
// Spotify is playing. Also tells the website the iPhone is connected. `stop: "yes"` (with a
// message) tells the shortcut to quit.
const stop = (message: string) => NextResponse.json({ stop: "yes", message });

// With a Spotify sign-in the shortcut sticks to the one Apple Music action that never failed for
// Rick: Play Music. Queueing Spotify's next song, reading what Apple Music plays, and following
// Spotify's own pause/resume (Play/Pause) made his iPhone stop the shortcut with
// MPCPlayerRequestError 1001 (2026-10-24), while guest mode, which uses them too, works. Likely
// because Spotify also runs on the iPhone and takes Apple Music's song away. Play/Pause pressed
// on the website still goes through. Set to true to try them again.
const QUEUE_WITH_SPOTIFY = false;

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
  title?: string;
  artist?: string;
  playing?: boolean;
  /** Spotify's last answer, reused until nextAt. */
  snap?: Snap;
  /** What Spotify plays after `forTrack` (its queue, then autoplay), matched to Apple Music. */
  up?: { forTrack: string; trackId: string; song: PhoneSong } | null;
  upFor?: string;
  /** The Apple Music title of the song Spotify is playing (to tell it apart from `up`). */
  nowFor?: string;
  nowApple?: string;
  seenAhead?: string | null;
  upSentFor?: string;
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

async function poll(req: NextRequest) {
  // The title Apple Music is playing right now (to notice when it moved on to the queued song).
  const playingTitle = (req.headers.get("x-wavematch-now") || "").trim().slice(0, 300);
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  // The iPhone's name, e.g. "Rohit's iPhone 15 Pro Max", shown on the website.
  const device = (req.headers.get("x-wavematch-device") || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 60) || null;
  const guest = readGuestPhoneKey(bearer);
  if (guest) return guestPoll(guest, req.headers.get("x-wavematch-last") || "", device, playingTitle);
  const refreshToken = readPhoneKey(bearer);
  if (!refreshToken) return stop("This shortcut isn't linked. Open WaveMatch on your iPhone, tap the phone button and install it again.");
  const id = crypto.createHash("sha256").update(refreshToken).digest("hex");

  const spotify = (token: string, path: string) =>
    fetch(`${API}/${path}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const call = async (path: string) => {
    const res = await spotify(await accessToken(id, refreshToken), path);
    const out = res.status === 401 ? await spotify(await accessToken(id, refreshToken, true), path) : res;
    noteLimit(out);
    return out;
  };

  const last = req.headers.get("x-wavematch-last") || "";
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

  // A song picked on the website, and when the website last changed Spotify's playback (one request).
  const [cmd, bump, upSent, noUp0] = user
    ? ((await getManyJSON([commandKey(user), bumpKey(user), upSentKey(user), noUpKey(user)]).catch(() => [null, null, null, null])) as [
        Command | null,
        number | null,
        number | null,
        number | null,
      ])
    : [null, null, null, null];
  const noUp = !!noUp0 || (user ? await crashedAfterUp(user, last, upSent) : false);
  const changedAt = Math.max(cmd?.at ?? 0, Number(bump) || 0);

  // Spotify allows each developer account a limited number of requests a day, so the shortcut's
  // check-ins (every few seconds) don't each ask Spotify. Spotify is asked when the song should
  // have ended, when the website just changed something, or every half minute for changes made
  // in Spotify itself.
  let snap = c.snap;
  if (!snap || Date.now() >= snap.nextAt || (changedAt && snap.at < changedAt + 3000)) {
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
  const track = data?.is_playing ? trackFromSpotify(data.item) : null;

  // A song picked on the website wins until Spotify moves to another track.
  const picked = cmd && cmd.spotifyId === (track?.id ?? null) ? cmd : null;

  let out: Record<string, string> = { song: "" };
  // Spotify's next song that Apple Music already moved on to (Next pressed on the iPhone).
  let ahead: string | null = null;
  if (picked) {
    out = last === picked.song ? { song: picked.song } : { ...picked, spotifyId: "", at: "" };
  } else if (track) {
    // Same track as last time: skip the Apple lookup. The song queued last time is already matched.
    if (last.startsWith(`${track.id}:`)) out = { song: last };
    else {
      const song = c.up?.trackId === track.id ? c.up.song : await phoneSong(track, countryOf(req.headers));
      out = { ...song };
      // Apple Music already moved on to it by itself (we queued it): don't start it again.
      if (sameTitle(playingTitle, song.apple_title)) out.already = "yes";
      Object.assign(c, { nowFor: track.id, nowApple: song.apple_title });
      if (user && c.playedFor !== track.id) {
        c.playedFor = track.id;
        recordPlay({ id: user, guest: false }, { title: track.name, artist: track.artists.join(", "), album: track.album, durationMs: track.durationMs, spotifyId: track.id, source: "spotify" });
      }
    }

    // Spotify's next song goes in Apple Music's Up Next, so when this one ends Apple Music plays
    // Spotify's pick, not its own autoplay. Looked up once per song.
    if (QUEUE_WITH_SPOTIFY && c.upFor !== track.id) {
      c.upFor = track.id;
      c.up = null;
      try {
        const q = await call("me/player/queue");
        const next = q.ok ? trackFromSpotify((await q.json().catch(() => null))?.queue?.[0]) : null;
        if (next && next.id !== track.id) c.up = { forTrack: track.id, trackId: next.id, song: await phoneSong(next, countryOf(req.headers)) };
      } catch {
        // No Up Next this time; Apple Music's autoplay fills the gap until Spotify moves on.
      }
    }
    if (c.up?.forTrack === track.id && !noUp) {
      Object.assign(out, { up: c.up.song.song, upQuery: c.up.song.query });
      if (user && c.upSentFor !== out.up) {
        c.upSentFor = out.up;
        await setJSON(upSentKey(user), Date.now(), 300).catch(() => {});
      }
    }

    // Next was pressed on the iPhone: Apple Music is on Spotify's next song while Spotify is still on
    // this one. The website then skips Spotify too, so both play the same song again.
    if (
      c.up?.forTrack === track.id &&
      playingTitle &&
      sameTitle(playingTitle, c.up.song.apple_title) &&
      !(c.nowFor === track.id && sameTitle(playingTitle, c.nowApple))
    )
      ahead = c.up.trackId;
  }

  // Spotify was paused or resumed (on any device): do the same in Apple Music.
  if (QUEUE_WITH_SPOTIFY && snap.ok) {
    const isPlaying = !!data?.is_playing;
    // (A new song starts by itself, so "play" is only for resuming the same one.)
    if (c.playing !== undefined && c.playing !== isPlaying && !picked && (!isPlaying || out.song === last)) out.ctl = isPlaying ? "play" : "pause";
    c.playing = isPlaying;
  }
  // Play/Pause pressed on the website.
  const ctl = user ? await takeJSON<Control>(controlKey(user)).catch(() => null) : null;
  if (ctl && Date.now() - ctl.at < 60_000) out.ctl = ctl.action;
  // The shortcut hasn't started a song yet: Apple Music may have nothing to play or pause.
  if (!last) delete out.ctl;

  // Let the website know this iPhone is connected (every 20s, or when the song changes).
  if (out.title) Object.assign(c, { title: out.title, artist: out.artist });
  if (user && (Date.now() - (c.seenAt ?? 0) > 20_000 || c.seenSong !== out.song || c.seenAhead !== ahead)) {
    const presence: Presence = {
      at: Date.now(),
      title: out.song ? c.title ?? null : null,
      artist: out.song ? c.artist ?? null : null,
      device,
      trackId: ahead,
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
    const id = c.code ? ` (code ${c.code})` : "";
    out.hello = track
      ? `Connected to your Spotify${id}. Starting what it's playing in Apple Music. Keep this shortcut running.`
      : `Connected to your Spotify${id}, but nothing is playing there. Play a song in Spotify and it starts here. Keep this shortcut running.`;
  }
  return NextResponse.json(out);
}

// Guest mode: no Spotify. The iPhone plays whatever the website picked, and follows its Play/Pause.
const guestSeen = new Map<string, { at: number; song: string }>();
const guestCodes = new Map<string, string>();
const guestDevices = new Map<string, string>();
const guestUpSent = new Map<string, string>();
async function guestPoll(id: string, last: string, device: string | null, playingTitle: string) {
  if (!validGuestId(id)) return stop("This shortcut isn't linked. Open WaveMatch on your iPhone, tap the phone button and install it again.");
  const user = guestUser(id);
  let [cmd, upSent, noUp0] = (await getManyJSON([commandKey(user), upSentKey(user), noUpKey(user)]).catch(() => [null, null, null])) as [
    Command | null,
    number | null,
    number | null,
  ];
  const noUp = !!noUp0 || (await crashedAfterUp(user, last, upSent));
  let already = false;
  // Apple Music moved on to the queued song by itself (Next on the lock screen, or the song
  // ended): that's now the current song, and the website follows.
  if (cmd?.up && last === cmd.song && playingTitle && sameTitle(playingTitle, cmd.upAppleTitle) && !sameTitle(playingTitle, cmd.apple_title)) {
    cmd = {
      ...cmd,
      song: cmd.up,
      query: cmd.upQuery ?? "",
      apple_title: cmd.upAppleTitle ?? "",
      url: "",
      title: cmd.upTitle ?? "",
      artist: cmd.upArtist ?? "",
      trackId: cmd.upTrackId,
      at: Date.now(),
      up: undefined,
      upQuery: undefined,
      upAppleTitle: undefined,
      upTitle: undefined,
      upArtist: undefined,
      upTrackId: undefined,
    };
    await setJSON(commandKey(user), cmd, 6 * 60 * 60).catch(() => {});
    already = true;
  }
  const out: Record<string, string> = !cmd ? { song: "" } : last === cmd.song && !already ? { song: cmd.song } : { ...strings(cmd) };
  if (already) out.already = "yes"; // the iPhone is playing it already: don't start it again
  out.watch = "yes"; // read what Apple Music plays, to follow Next on the lock screen
  // What to queue after it (the shortcut adds it to Up Next once).
  if (cmd?.up && !noUp) {
    Object.assign(out, { up: cmd.up, upQuery: cmd.upQuery ?? "" });
    if (guestUpSent.get(user) !== cmd.up) {
      guestUpSent.set(user, cmd.up);
      await setJSON(upSentKey(user), Date.now(), 300).catch(() => {});
    }
  }
  const ctl = await takeJSON<Control>(controlKey(user)).catch(() => null);
  if (ctl && Date.now() - ctl.at < 60_000) out.ctl = ctl.action;
  // The shortcut hasn't started a song yet: Apple Music may have nothing to play or pause.
  if (!last) delete out.ctl;
  const seen = guestSeen.get(user);
  if (already || !seen || Date.now() - seen.at > 20_000 || seen.song !== out.song) {
    guestSeen.set(user, { at: Date.now(), song: out.song });
    if (device && guestDevices.get(user) !== device) {
      guestDevices.set(user, device);
      recordDevice({ id: user, guest: true }, device);
    }
    const presence: Presence = { at: Date.now(), title: cmd?.title ?? null, artist: cmd?.artist ?? null, device, trackId: cmd?.trackId ?? null };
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

// The shortcut just started (no song yet): tell the website, which then shows "Connected" with
// the iPhone's name and closes the setup window. Once a minute at most while it waits for a song.
const startNoted = new Map<string, number>();
async function noteStart(user: string, device: string | null) {
  if (Date.now() - (startNoted.get(user) ?? 0) < 60_000) return;
  startNoted.set(user, Date.now());
  await setJSON(startKey(user), { at: Date.now(), device }, 10 * 60).catch(() => {});
}

// Safety net for queueing the next song in Apple Music (Add to Up Next): if it fails on someone's
// iPhone, iOS stops the whole shortcut. A shortcut starting over (no song yet) within 2 minutes of
// being sent a song to queue most likely stopped because of it, so this account gets no more
// queueing for a day: songs still play, one after another, as WaveMatch sends them.
const upSentKey = (user: string) => `wm:upsent:${user}`;
const noUpKey = (user: string) => `wm:noup:${user}`;
async function crashedAfterUp(user: string, last: string, upSent: number | null) {
  if (last || !upSent || Date.now() - upSent > 2 * 60_000) return false;
  await setJSON(noUpKey(user), Date.now(), 24 * 60 * 60).catch(() => {});
  return true;
}

const sameTitle = (a?: string | null, b?: string | null) => !!a && !!b && normalize(a) === normalize(b);

/** The shortcut reads every field as text. */
function strings(cmd: Command): Record<string, string> {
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
