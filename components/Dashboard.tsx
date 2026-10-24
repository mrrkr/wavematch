"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Art, LibraryView, SearchView, useList, type LibraryPage, type OnPlay } from "./Library";
import HomeView, { GuestHome, type PhoneState } from "./Home";
import { DesktopBar, DevicePicker, MiniPlayer, artOf, NowPlaying, NowPlayingPanel, type Controls, type PlayerState } from "./Player";
import Toasts, { type Toast } from "./Toasts";
import LightRays from "./LightRays";
import Credit from "./Credit";
import { useCoverColor } from "@/lib/client/coverColor";
import { ClockIcon, HeartIcon, HomeIcon, LibraryIcon, PhoneIcon, SearchIcon, SpotifyLogo } from "./Icons";
import { guestSimilar, rememberGuestPlay } from "@/lib/client/guestApi";
import { CodeEntry, type ConnectedUser } from "./Onboarding";
import type { AppleSong, Playlist, Track } from "@/lib/client/types";
import { resolveOnApple } from "@/lib/client/match";
import {
  SpotifyError,
  getPlayback,
  getPlaylists,
  getQueue,
  playOnSpotify,
  similarSongs,
  spotifyControl,
  spotifyRepeat,
  spotifySeek,
  spotifyShuffle,
  spotifyTransfer,
  spotifyVolume,
  trackUri,
  type ControlError,
  type Device,
  type Playback,
  type Repeat,
} from "@/lib/client/spotifyApi";

// Spotify plays (on the listener's computer, any device really) and its algorithm picks what's
// next. This screen and the iPhone follow it, so a change made anywhere shows up everywhere.
// Spotify allows each developer account a limited number of requests a day, so WaveMatch only
// asks when a song should have ended, after a button press, when you come back to the page, and
// otherwise every 20s (45s while paused) to catch changes made in Spotify itself.
const POLL_MS = 20_000;
const IDLE_POLL_MS = 45_000;
// Coming back to the page asks again only if the last look is older than this.
const WAKE_MS = 8_000;
const PHONE_MS = 8000;

type TabId = "home" | "library" | "search";
/** What a Spotify poll must show before it replaces what we just did here. */
type Expect = { id?: string; playing?: boolean; ms?: number; set: number; until: number };
/** No Spotify device anywhere (or guest mode): songs go straight to the iPhone, without Spotify's
 *  picks. `pos` is how far into the song it was at `at`, to move on when the song ends. */
type Manual = { tracks: Track[]; index: number; playing: boolean; at: number; pos: number };

const positionOf = (p: Playback, now = Date.now()) => p.progressMs + (p.isPlaying ? now - p.at : 0);

// Polls that only moved the clock forward keep the old object, so nothing re-renders.
function samePlayback(a: Playback | null, b: Playback): boolean {
  if (!a) return false;
  return (
    a.track?.id === b.track?.id &&
    a.isPlaying === b.isPlaying &&
    a.shuffle === b.shuffle &&
    a.repeat === b.repeat &&
    a.device?.id === b.device?.id &&
    a.device?.volume === b.device?.volume &&
    Math.abs(positionOf(a, b.at) - b.progressMs) < 1500
  );
}

function useDesktop() {
  const query = "(min-width: 1024px)";
  const [on, setOn] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const f = () => setOn(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return on;
}

export default function Dashboard({
  user,
  guest = false,
  onSignOut,
  onPhoneSync,
}: {
  user: ConnectedUser;
  /** Guest mode: no Spotify sign-in. Search plays songs straight in Apple Music on the iPhone. */
  guest?: boolean;
  onSignOut: () => void;
  onPhoneSync: () => void;
}) {
  const desktop = useDesktop();
  const [pb, setPb] = useState<Playback | null>(null);
  const [upNext, setUpNext] = useState<Track[]>([]);
  const [queueNonce, setQueueNonce] = useState(0);
  const [manual, setManual] = useState<Manual | null>(null);
  const [song, setSong] = useState<AppleSong | null>(null);
  const [phone, setPhone] = useState<PhoneState>({ connected: false, title: null, artist: null, device: null });
  // This account's 4-character code (guest or Spotify). A guest's code joins it from another device.
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/account/code", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setCode(d?.code ?? null))
      .catch(() => {});
  }, [guest]);
  const [similarBusy, setSimilarBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [tab, setTabState] = useState<TabId>("home");
  // A tab loads its Spotify lists the first time it's opened, then stays as you left it.
  const [opened, setOpened] = useState<Record<TabId, boolean>>({ home: true, library: false, search: false });
  const setTab = useCallback((t: TabId) => {
    setTabState(t);
    setOpened((o) => (o[t] ? o : { ...o, [t]: true }));
  }, []);
  const [nowOpen, setNowOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [panel, setPanel] = useState(true);
  const [libraryRequest, setLibraryRequest] = useState<{ page: LibraryPage; n: number } | null>(null);

  const pbRef = useRef<Playback | null>(null);
  pbRef.current = pb;
  const upNextRef = useRef<Track[]>([]);
  upNextRef.current = upNext;
  const manualRef = useRef<Manual | null>(null);
  manualRef.current = manual;
  const phoneRef = useRef(false);
  phoneRef.current = phone.connected;
  const epoch = useRef(0); // bumped by every action; polls that started before it are stale
  const expect = useRef<Expect | null>(null);

  const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const explain = useCallback(
    (e?: ControlError) => {
      if (e === "scope") toast("Sign out and connect Spotify again (one time) so WaveMatch can control your Spotify.", "error");
      else if (e === "premium") toast("Spotify only lets Premium accounts control playback from other apps.", "error");
      else if (e === "no_device") toast("Open Spotify on your computer (or any device) first, then try again.", "error");
      else if (e === "busy") toast("Spotify is busy right now. Try again in a minute.", "error");
      else toast("Spotify didn't respond. Try again.", "error");
    },
    [toast],
  );

  /* ───────── Spotify state, kept in sync everywhere ───────── */

  const busy = useRef(false);
  const signedOutWarned = useRef(false);
  // Spotify said "too many requests": stay quiet until it says we may ask again.
  const quietUntil = useRef(0);
  const lastLook = useRef(0);
  const refresh = useCallback(async () => {
    if (busy.current || Date.now() < quietUntil.current) return;
    busy.current = true;
    lastLook.current = Date.now();
    const started = epoch.current;
    try {
      const next = await getPlayback();
      if (started !== epoch.current) return; // something was pressed meanwhile; a fresh read follows
      const e = expect.current;
      if (e && Date.now() < e.until) {
        const stale =
          (e.id !== undefined && next.track?.id !== e.id) ||
          (e.playing !== undefined && next.isPlaying !== e.playing) ||
          (e.ms !== undefined && Math.abs(next.progressMs - (e.ms + Date.now() - e.set)) > 4000);
        if (stale) return; // Spotify hasn't caught up with the button yet
      }
      expect.current = null;
      setPb((prev) => (samePlayback(prev, next) ? prev : next));
    } catch (err) {
      if (err instanceof SpotifyError && err.status === 429) {
        const wait = Math.max(20, err.retryAfter);
        if (Date.now() > quietUntil.current + 60_000) {
          toast(`Spotify asked WaveMatch to slow down. Syncing again in ${wait < 90 ? `${wait} seconds` : `${Math.ceil(wait / 60)} minutes`}.`, "error");
        }
        quietUntil.current = Date.now() + wait * 1000;
      } else if (err instanceof SpotifyError && err.status === 401 && !signedOutWarned.current) {
        signedOutWarned.current = true;
        toast("Spotify signed you out. Sign out here and connect Spotify again.", "error");
      }
    } finally {
      busy.current = false;
    }
  }, [toast]);

  // After a button press: look again shortly, and once more when Spotify has surely caught up.
  const soon = useCallback(() => {
    setTimeout(refresh, 600);
    setTimeout(refresh, 1800);
  }, [refresh]);

  useEffect(() => {
    if (guest) return; // no Spotify to follow
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      if (document.visibilityState === "visible") await refresh();
      if (!stopped) timer = setTimeout(loop, pbRef.current && !pbRef.current.isPlaying ? IDLE_POLL_MS : POLL_MS);
    };
    loop();
    // Coming back to the app (or the tab) catches up at once, no refresh needed.
    const wake = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastLook.current < WAKE_MS) return;
      refresh();
      setQueueNonce((n) => n + 1);
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
    };
  }, [refresh, guest]);

  // Catch the next song the moment this one ends.
  useEffect(() => {
    if (!pb?.isPlaying || !pb.track?.durationMs) return;
    const left = pb.track.durationMs - positionOf(pb);
    if (left < -POLL_MS) return;
    const t = setTimeout(refresh, Math.min(30 * 60_000, Math.max(300, left + 500)));
    return () => clearTimeout(t);
  }, [pb, refresh]);

  // Spotify started playing again: leave iPhone-only mode.
  useEffect(() => {
    if (pb?.isPlaying && manualRef.current) setManual(null);
  }, [pb?.isPlaying]);

  // Spotify's Up Next (its queue, then its autoplay picks).
  const trackId = pb?.track?.id ?? null;
  useEffect(() => {
    if (!trackId || manualRef.current || Date.now() < quietUntil.current) return;
    let live = true;
    const t = setTimeout(() => {
      getQueue()
        .then((q) => live && setUpNext(q[0]?.id === trackId ? q.slice(1) : q))
        .catch(() => {});
    }, 500);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [trackId, queueNonce]);

  const current = manual ? manual.tracks[manual.index] ?? null : pb?.track ?? null;
  const playing = manual ? manual.playing : !!pb?.isPlaying;

  // The same song on Apple Music, for "Open in Music".
  const currentRef = useRef(current);
  currentRef.current = current;
  const currentId = current?.id ?? null;
  useEffect(() => {
    setSong(null);
    const t = currentRef.current;
    if (!t) return;
    let live = true;
    resolveOnApple(t)
      .then((s) => live && setSong(s))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [currentId]);

  /* ───────── iPhone ───────── */

  // Find this song and the next few on Apple Music here (Apple's search always answers this
  // browser) and tell WaveMatch, so the iPhone searches with Apple's exact names and finds them.
  const told = useRef(new Set<string>());
  const upIds = upNext.slice(0, 5).map((t) => t.id).join(",");
  useEffect(() => {
    if (!phone.connected) return;
    const list = [currentRef.current, ...upNextRef.current.slice(0, 5)].filter((t): t is Track => !!t && !told.current.has(t.id));
    if (!list.length) return;
    let live = true;
    (async () => {
      const items = [];
      for (const t of list) {
        const a = await resolveOnApple(t).catch(() => null);
        if (!live) return;
        told.current.add(t.id);
        if (a) items.push({ trackId: t.id, apple: { id: a.id, name: a.name, artist: a.artist, durationMs: a.durationMs } });
      }
      if (items.length)
        fetch("/api/phone/match", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) }).catch(() => null);
    })();
    return () => {
      live = false;
    };
  }, [currentId, upIds, phone.connected]);


  const skippedFor = useRef<string | null>(null);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      // In a background tab only while the iPhone is connected, to keep following its Next button.
      const visible = document.visibilityState === "visible";
      if (visible || phoneRef.current) {
        const s = await fetch("/api/phone/status", { cache: "no-store" })
          .then((r) => r.json())
          .catch(() => null);
        if (stopped) return;
        if (s) {
          if (s.connected && !phoneRef.current) {
            const name = s.device || "Your iPhone";
            toast(guest ? `${name} is connected. Songs you pick here play in Apple Music on it.` : `${name} is connected. Apple Music on it follows your Spotify.`);
          }
          const m = manualRef.current;
          if (m && s.trackId) {
            const now = m.tracks[m.index];
            // The iPhone moved on through Up Next by itself (the song ended there, or Next was
            // pressed on it): follow it here.
            const index = now?.id === s.trackId ? m.index : m.tracks.findIndex((t, i) => i > m.index && t.id === s.trackId);
            const songMs = Number(s.songMs) || 0;
            const songAt = Number(s.songAt) || 0;
            if (index > m.index) {
              const tracks = songMs ? m.tracks.map((t, i) => (i === index ? { ...t, durationMs: songMs } : t)) : m.tracks;
              setManual({ ...m, tracks, index, playing: true, at: songAt || Date.now(), pos: 0 });
              if (guest) rememberGuestPlay(m.tracks[index]);
            } else if (index === m.index && m.playing && !s.paused && songAt) {
              // Same song: keep the time and length exactly as Apple Music has them.
              const off = Math.abs(m.at - m.pos - songAt) > 1500;
              const longer = songMs && Math.abs((now.durationMs || 0) - songMs) > 1000;
              if (off || longer)
                setManual({
                  ...m,
                  tracks: longer ? m.tracks.map((t, i) => (i === index ? { ...t, durationMs: songMs } : t)) : m.tracks,
                  at: songAt,
                  pos: 0,
                });
            }
          }
          // Spotify mode: the iPhone finished a song before Spotify did and went on to Spotify's
          // next one, and only this page can move Spotify (older iPhone sign-ins): skip it too.
          const cur = pbRef.current?.track?.id;
          if (!m && s.ahead && s.trackId && cur && s.trackId !== cur && skippedFor.current !== s.trackId) {
            skippedFor.current = s.trackId;
            implRef.current.next();
          }
          setPhone((prev) =>
            prev.connected === !!s.connected && prev.title === (s.title ?? null) && prev.artist === (s.artist ?? null) && prev.device === (s.device ?? null)
              ? prev
              : { connected: !!s.connected, title: s.title ?? null, artist: s.artist ?? null, device: s.device ?? null },
          );
          if (s.configured === false) return; // no storage set up: nothing to show
        }
      }
      if (!stopped) timer = setTimeout(tick, document.visibilityState === "visible" ? PHONE_MS : 15_000);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [toast, guest]);

  const phoneControl = (action: "pause" | "play") =>
    fetch("/api/phone/control", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }).catch(() => null);

  /** `queue`: what plays after it, in order. WaveMatch moves the iPhone on to each one as the song
   *  before ends there, even with this page closed. `keep`: the iPhone is already on `track`; only
   *  what comes after it changes. */
  const sendToPhone = useCallback(
    async (track: Track, queue: Track[] = [], keep = false) => {
      const res = await fetch("/api/phone/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ track, queue: queue.slice(0, 30).map(({ id, name, artists, album, durationMs }) => ({ id, name, artists, album, durationMs })), keep }),
      }).catch(() => null);
      if (!res?.ok) toast("Couldn't reach your iPhone. Is WaveMatch Sync running?", "error");
    },
    [toast],
  );

  /* ───────── Actions ───────── */

  // Show a change right away; the next polls confirm it.
  const optimistic = (patch: Partial<Playback>, e: Omit<Expect, "set" | "until">, ms = 4000) => {
    epoch.current++;
    expect.current = { ...e, set: Date.now(), until: Date.now() + ms };
    setPb((prev) => ({
      track: null,
      isPlaying: false,
      progressMs: 0,
      device: null,
      shuffle: false,
      repeat: "off",
      ...prev,
      at: Date.now(),
      ...(prev && !("progressMs" in patch) ? { progressMs: positionOf(prev) } : {}),
      ...patch,
    }));
  };
  const settle = (r: { ok: boolean; error?: ControlError }) => {
    if (!r.ok) {
      expect.current = null;
      explain(r.error);
    }
    soon();
  };

  const startManual = (tracks: Track[], index: number) => {
    setManual({ tracks, index, playing: true, at: Date.now(), pos: 0 });
    sendToPhone(tracks[index], tracks.slice(index + 1));
    if (guest) rememberGuestPlay(tracks[index]);
  };

  // Without Spotify nothing moves on by itself: go to the next song when this one ends.
  useEffect(() => {
    const t = manual?.playing ? manual.tracks[manual.index] : null;
    if (!manual || !t?.durationMs || manual.index + 1 >= manual.tracks.length) return;
    const left = t.durationMs - manual.pos - (Date.now() - manual.at);
    // WaveMatch moves the iPhone on by itself when the song ends there, and this page follows it;
    // this is only in case the iPhone stops checking in.
    const timer = setTimeout(() => implRef.current.next(), Math.max(1000, left + 25_000));
    return () => clearTimeout(timer);
  }, [manual]);

  const play: OnPlay = useCallback(
    async (tracks, i, _label, opts) => {
      const t = tracks[i];
      if (!t) return;
      if (guest || (manualRef.current && !pbRef.current?.device)) {
        // Still no Spotify device: keep sending songs to the iPhone.
        return startManual(tracks, i);
      }
      optimistic({ track: t, isPlaying: true, progressMs: 0 }, { id: t.id });
      setUpNext(opts?.single ? [] : tracks.slice(i + 1, i + 31));
      const r = opts?.context
        ? await playOnSpotify({ context: opts.context, offset: trackUri(t) })
        : await playOnSpotify({ uris: (opts?.single ? [t] : tracks.slice(i, i + 50)).map(trackUri) });
      if (r.ok) {
        setManual(null);
        if (r.device) toast(`Playing on ${r.device}.`);
        setQueueNonce((n) => n + 1);
        return soon();
      }
      expect.current = null;
      if (r.error === "no_device" && phoneRef.current) {
        startManual(tracks, i);
        toast("Spotify isn't open anywhere, so this plays on your iPhone without Spotify's picks. Open Spotify on your computer for Next and Similar Songs.");
        return;
      }
      explain(r.error);
      soon();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [explain, soon, toast, sendToPhone, guest],
  );

  const step = (by: number) => {
    const m = manualRef.current!;
    const index = m.index + by;
    if (index < 0 || index >= m.tracks.length) return;
    startManual(m.tracks, index);
  };

  const seekTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const impl = {
    toggle() {
      const m = manualRef.current;
      if (m) {
        const now = Date.now();
        setManual({ ...m, playing: !m.playing, at: now, pos: m.playing ? m.pos + now - m.at : m.pos });
        phoneControl(m.playing ? "pause" : "play");
        return;
      }
      const cur = pbRef.current;
      if (!cur?.track) return;
      const action = cur.isPlaying ? "pause" : "play";
      optimistic({ isPlaying: !cur.isPlaying }, { playing: !cur.isPlaying }, 3500);
      spotifyControl(action).then(settle);
      // The iPhone also follows Spotify's pause by itself; this makes it immediate.
      if (phoneRef.current) phoneControl(action);
    },
    next() {
      if (manualRef.current) return step(1);
      const after = upNextRef.current[0];
      if (after) {
        optimistic({ track: after, isPlaying: true, progressMs: 0 }, { id: after.id });
        setUpNext((u) => u.slice(1));
      } else epoch.current++;
      spotifyControl("next").then(settle);
    },
    prev() {
      if (manualRef.current) return step(-1);
      epoch.current++;
      expect.current = null;
      spotifyControl("previous").then(settle);
    },
    seek(ms: number) {
      if (manualRef.current || !pbRef.current?.track) return;
      optimistic({ progressMs: ms }, { ms }, 2500);
      clearTimeout(seekTimer.current);
      seekTimer.current = setTimeout(() => spotifySeek(ms).then(settle), 200);
    },
    jump(i: number) {
      const m = manualRef.current;
      if (m) return startManual(m.tracks, m.index + 1 + i);
      const list = upNextRef.current;
      const t = list[i];
      if (!t) return;
      optimistic({ track: t, isPlaying: true, progressMs: 0 }, { id: t.id });
      setUpNext(list.slice(i + 1));
      playOnSpotify({ uris: list.slice(i, i + 50).map(trackUri) }).then((r) => {
        settle(r);
        setQueueNonce((n) => n + 1);
      });
    },
    async similar() {
      const m = manualRef.current;
      if (guest && m) {
        // Songs like this one, lined up right after it: all of them go in Up Next.
        const t = m.tracks[m.index];
        setSimilarBusy(true);
        const { tracks: more, radio } = await guestSimilar(t).catch(() => ({ tracks: [] as Track[], radio: false }));
        setSimilarBusy(false);
        if (!more.length) return toast("Couldn't find more songs like this one. Try searching instead.", "error");
        setManual((cur) => (cur ? { ...cur, tracks: [...cur.tracks.slice(0, cur.index + 1), ...more] } : cur));
        sendToPhone(t, more, true); // the iPhone goes through them too
        toast(radio ? `Added ${more.length} songs like this to Up Next.` : `Added ${more.length} songs by ${t.artists[0]} to Up Next.`);
        return;
      }
      if (!pbRef.current?.track) return;
      setSimilarBusy(true);
      epoch.current++;
      const r = await similarSongs();
      setSimilarBusy(false);
      if (r.ok) {
        toast(
          r.count
            ? r.source === "artist"
              ? `Added ${r.count} more songs by this artist to Up Next.`
              : `Spotify lined up ${r.count} songs like this in Up Next.`
            : "Spotify has no suggestions for this song yet.",
        );
        setQueueNonce((n) => n + 1);
      } else if ((r.error as string) === "nothing_playing") toast("Play a song on Spotify first.");
      else explain(r.error);
      soon();
    },
    shuffle() {
      const cur = pbRef.current;
      if (!cur?.track) return;
      optimistic({ shuffle: !cur.shuffle }, {}, 2500);
      spotifyShuffle(!cur.shuffle).then((r) => {
        settle(r);
        setTimeout(() => setQueueNonce((n) => n + 1), 600);
      });
    },
    repeat() {
      const cur = pbRef.current;
      if (!cur?.track) return;
      const next: Repeat = cur.repeat === "off" ? "context" : cur.repeat === "context" ? "track" : "off";
      optimistic({ repeat: next }, {}, 2500);
      spotifyRepeat(next).then(settle);
    },
    volume(pct: number) {
      const cur = pbRef.current;
      if (!cur?.device) return;
      optimistic({ device: { ...cur.device, volume: pct } }, {}, 2500);
      spotifyVolume(pct).then((r) => {
        if (!r.ok) toast("Spotify can't change the volume on this device.", "error");
        soon();
      });
    },
    transfer(d: Device) {
      optimistic({ device: { ...d, active: true } }, {}, 3000);
      spotifyTransfer(d.id).then((r) => {
        if (r.ok) toast(`Spotify is now playing on ${d.name}.`);
        settle(r);
      });
    },
  };
  const implRef = useRef(impl);
  implRef.current = impl;

  // Stable for the memoized player bars; always runs the latest version.
  const c: Controls = useMemo(
    () => ({
      toggle: () => implRef.current.toggle(),
      next: () => implRef.current.next(),
      prev: () => implRef.current.prev(),
      seek: (ms) => implRef.current.seek(ms),
      jump: (i) => implRef.current.jump(i),
      similar: () => implRef.current.similar(),
      shuffle: () => implRef.current.shuffle(),
      repeat: () => implRef.current.repeat(),
      volume: (pct) => implRef.current.volume(pct),
      transfer: (d) => implRef.current.transfer(d),
      devices: () => setDevicesOpen(true),
      similarBusy,
    }),
    [similarBusy],
  );

  // Space = play/pause, Shift+→/← = next/previous (computer).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, button, a")) return;
      if (e.code === "Space") {
        e.preventDefault();
        c.toggle();
      } else if (e.shiftKey && e.key === "ArrowRight") c.next();
      else if (e.shiftKey && e.key === "ArrowLeft") c.prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [c]);

  const p: PlayerState = useMemo(
    () => ({
      track: current,
      song,
      resolving: false,
      playing,
      live: playing,
      // Without Spotify: how far the iPhone is into the song (its time, as Apple Music has it).
      progressMs: manual ? manual.pos : pb?.progressMs ?? 0,
      at: manual ? manual.at : pb?.at ?? Date.now(),
      upNext: manual ? manual.tracks.slice(manual.index + 1, manual.index + 31) : upNext,
      device: pb?.device ?? null,
      shuffle: !!pb?.shuffle,
      repeat: pb?.repeat ?? "off",
      phoneConnected: phone.connected,
      manual: !!manual,
      guest,
    }),
    [current, song, playing, manual, pb, upNext, phone.connected, guest],
  );

  const row = useMemo(() => ({ currentId, playing }), [currentId, playing]);
  const rays = useCoverColor(artOf(p));
  const openLibrary = useCallback(
    (page: LibraryPage) => {
      setTab("library");
      setLibraryRequest((r) => ({ page, n: (r?.n ?? 0) + 1 }));
    },
    [setTab],
  );
  const openDevices = useCallback(() => setDevicesOpen(true), []);
  const closeDevices = useCallback(() => setDevicesOpen(false), []);
  const closeNow = useCallback(() => setNowOpen(false), []);
  const togglePanel = useCallback(() => setPanel((v) => !v), []);

  // On a computer the profile button stays in the top right on every page; on a phone it sits in the Home header.
  const account = <Account user={user} guest={guest} code={code} onPhoneSync={onPhoneSync} onSignOut={onSignOut} wide={desktop} />;
  const headerAccount = desktop ? null : account;
  const openSearch = useCallback(() => setTab("search"), [setTab]);

  return (
    <div className="fixed inset-0 flex flex-col bg-black lg:gap-2 lg:p-2">
      <div className="flex min-h-0 flex-1 lg:gap-2">
        {desktop && <Sidebar tab={tab} onTab={setTab} onOpen={openLibrary} phone={phone} onPhoneSync={onPhoneSync} guest={guest} code={code} />}

        <div className="relative min-w-0 flex-1 overflow-hidden lg:rounded-lg lg:bg-[#121212]">
          {/* Light rays in the playing song's cover color (paused while Now Playing covers it). */}
          <LightRays color={rays} active={p.live} paused={nowOpen} className="absolute inset-0 opacity-50 lg:opacity-40" />
          {desktop && <div className="absolute right-4 top-3 z-20">{account}</div>}
          {(["home", "library", "search"] as const).map((id) => (
            <main
              key={id}
              hidden={tab !== id}
              className="safe-x scroll-soft relative h-full overflow-y-auto overflow-x-hidden overscroll-contain pb-[calc(env(safe-area-inset-bottom)+10rem)] lg:px-4 lg:pb-12"
            >
              <div className="mx-auto max-w-3xl lg:max-w-6xl">
                {id === "home" &&
                  (guest ? (
                    <GuestHome onPlay={play} row={row} phone={phone} code={code} onPhoneSync={onPhoneSync} onSearch={openSearch} account={headerAccount} />
                  ) : (
                    <HomeView onPlay={play} row={row} device={p.device} onDevices={openDevices} phone={phone} onPhoneSync={onPhoneSync} account={headerAccount} />
                  ))}
                {id === "library" && opened.library && !guest && <LibraryView onPlay={play} row={row} openRequest={libraryRequest} />}
                {id === "search" && opened.search && <SearchView onPlay={play} row={row} guest={guest} />}
                {id === "home" && !desktop && <Credit className="mt-12 justify-center" />}
              </div>
            </main>
          ))}
        </div>

        {desktop && panel && (
          <aside className="w-[300px] shrink-0 xl:w-[340px]">
            <NowPlayingPanel p={p} c={c} />
          </aside>
        )}
      </div>

      {desktop ? (
        <DesktopBar p={p} c={c} panel={panel} onPanel={togglePanel} />
      ) : (
        <>
          {/* Floating bottom bar: MiniPlayer above the tab bar, like Music. */}
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black via-black/70 to-transparent pb-[max(.5rem,env(safe-area-inset-bottom))] pt-8">
            <div className="safe-x pointer-events-auto mx-auto max-w-xl space-y-2">
              <MiniPlayer p={p} c={c} onOpen={() => setNowOpen(true)} />
              <TabBar tab={tab} onTab={setTab} guest={guest} />
            </div>
          </div>
          <NowPlaying p={p} c={c} open={nowOpen} onClose={closeNow} />
        </>
      )}

      {!guest && <DevicePicker p={p} c={c} open={devicesOpen} onClose={closeDevices} />}
      <Toasts toasts={toasts} />
    </div>
  );
}

/* ───────── Account menu ───────── */

function Account({
  user,
  guest,
  code,
  onPhoneSync,
  onSignOut,
  wide = false,
}: {
  user: ConnectedUser;
  guest: boolean;
  code: string | null;
  onPhoneSync: () => void;
  onSignOut: () => void;
  /** Computer: a pill with the name and code, not just the picture. */
  wide?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const avatar = user.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={user.image} alt="" className={`${wide ? "h-8 w-8" : "h-9 w-9"} rounded-full object-cover`} />
  ) : (
    <span className={`flex ${wide ? "h-8 w-8" : "h-9 w-9"} items-center justify-center rounded-full bg-surface2 text-[15px] font-semibold`}>
      {guest ? "G" : user.name[0]}
    </span>
  );
  return (
    <div className="relative">
      {wide ? (
        <button
          onClick={() => setMenu((m) => !m)}
          className="flex items-center gap-2.5 rounded-full bg-black/60 py-1 pl-1 pr-4 ring-1 ring-white/10 backdrop-blur-md transition hover:bg-black/80"
          aria-label="Account"
          aria-expanded={menu}
        >
          {avatar}
          <span className="max-w-[10rem] truncate text-[14px] font-semibold">{guest ? "Guest" : user.name}</span>
          {code && <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[12px] font-bold tracking-[0.15em] tabular-nums">{code}</span>}
        </button>
      ) : (
        <button onClick={() => setMenu((m) => !m)} className="mb-1 rounded-full active:opacity-60" aria-label="Account" aria-expanded={menu}>
          {avatar}
        </button>
      )}
      {menu && <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />}
      {menu && (
        <div className="wm-glass absolute right-0 top-11 z-40 w-60 overflow-hidden rounded-2xl text-[17px]">
          <div className="truncate border-b border-sep px-4 py-3 text-[13px] text-label2">
            {guest ? "Guest mode: no Spotify sign-in" : `Signed in to Spotify as ${user.name}`}
          </div>
          {code && (
            <div className="border-b border-sep px-4 py-3">
              <div className="text-[13px] text-label2">Your code</div>
              <div className="text-[28px] font-bold tracking-[0.2em] tabular-nums">{code}</div>
              <div className="text-[13px] text-label2">
                {guest
                  ? "Enter it on another device to control this iPhone from there."
                  : `Your iPhone shortcut is named WaveMatch-${code}. On another device, sign in with Spotify to connect.`}
              </div>
            </div>
          )}
          <button
            onClick={() => {
              setMenu(false);
              onPhoneSync();
            }}
            className="flex w-full items-center justify-between border-b border-sep px-4 py-3 text-left active:bg-white/10"
          >
            iPhone Sync <PhoneIcon className="h-5 w-5 text-label2" />
          </button>
          {guest && (
            <a href="/api/auth/spotify/login" className="flex w-full items-center justify-between border-b border-sep px-4 py-3 text-left active:bg-white/10">
              Sign in with Spotify <SpotifyLogo className="h-5 w-5 text-spotify" />
            </a>
          )}
          <button onClick={onSignOut} className="w-full px-4 py-3 text-left text-apple active:bg-white/10">
            {guest ? "Leave Guest Mode" : "Sign Out"}
          </button>
          <Credit className="border-t border-sep px-2 py-2" />
        </div>
      )}
    </div>
  );
}

/* ───────── Phone: tab bar ───────── */

function TabBar({ tab, onTab, guest }: { tab: TabId; onTab: (t: TabId) => void; guest: boolean }) {
  const item = (id: TabId, label: string, Icon: (p: { className?: string }) => React.ReactElement) => (
    <button
      key={id}
      onClick={() => onTab(id)}
      aria-current={tab === id ? "page" : undefined}
      className={`flex h-full flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-semibold transition-colors ${
        tab === id ? "bg-white/10 text-apple" : "text-label"
      }`}
    >
      <Icon className="h-6 w-6" />
      {label}
    </button>
  );
  return (
    <nav className="flex gap-2" aria-label="Sections">
      <div className="wm-glass flex h-[62px] flex-1 items-stretch rounded-full p-1">
        {item("home", "Home", HomeIcon)}
        {!guest && item("library", "Library", LibraryIcon)}
      </div>
      {/* Search sits on its own at the trailing end, like Music. */}
      <button
        onClick={() => onTab("search")}
        aria-label="Search"
        aria-current={tab === "search" ? "page" : undefined}
        className={`wm-glass flex h-[62px] w-[62px] items-center justify-center rounded-full ${tab === "search" ? "text-apple" : "text-label"}`}
      >
        <SearchIcon className="h-6 w-6" />
      </button>
    </nav>
  );
}

/* ───────── Computer: sidebar, like Spotify desktop ───────── */

const Sidebar = memo(function Sidebar({
  tab,
  onTab,
  onOpen,
  phone,
  onPhoneSync,
  guest,
  code,
}: {
  tab: TabId;
  onTab: (t: TabId) => void;
  onOpen: (page: LibraryPage) => void;
  phone: PhoneState;
  onPhoneSync: () => void;
  guest: boolean;
  code: string | null;
}) {
  // A guest has no Spotify library (nothing to load).
  const [playlists] = useList<Playlist>((o) => getPlaylists(o), "sidebar-playlists", guest);
  const nav = (id: TabId, label: string, Icon: (p: { className?: string }) => React.ReactElement) => (
    <button
      onClick={() => onTab(id)}
      aria-current={tab === id ? "page" : undefined}
      className={`flex w-full items-center gap-4 rounded-md px-3 py-2.5 text-[15px] font-bold transition-colors ${tab === id ? "text-white" : "text-label2 hover:text-white"}`}
    >
      <Icon className="h-6 w-6" />
      {label}
    </button>
  );
  const entry = (key: string, onClick: () => void, art: React.ReactNode, title: string, sub: string) => (
    <li key={key}>
      <button onClick={onClick} className="flex w-full items-center gap-3 rounded-md p-2 text-left transition-colors hover:bg-white/[0.07] active:bg-white/10">
        {art}
        <span className="min-w-0">
          <span className="block truncate text-[15px]">{title}</span>
          <span className="block truncate text-[13px] text-label2">{sub}</span>
        </span>
      </button>
    </li>
  );
  return (
    <nav className="flex w-[260px] shrink-0 flex-col gap-2 xl:w-[300px]" aria-label="Sections">
      <div className="rounded-lg bg-[#121212] p-2">
        {nav("home", "Home", HomeIcon)}
        {nav("search", "Search", SearchIcon)}
      </div>
      {guest ? (
        <div className="flex min-h-0 flex-1 flex-col rounded-lg bg-[#121212] p-5 text-[14px] text-label2">
          <span className="text-[15px] font-bold text-white">Guest mode</span>
          <span className="mt-1">Search any song and it plays in Apple Music on your iPhone. Sign in with Spotify for your library and Spotify&apos;s picks.</span>
          {code && (
            <span className="mt-4 rounded-lg bg-white/[0.06] p-3">
              <span className="block text-[13px]">Your code</span>
              <span className="block text-[26px] font-bold tracking-[0.2em] text-white tabular-nums">{code}</span>
              <span className="block text-[13px]">Enter it on another device to control this iPhone from there.</span>
            </span>
          )}
          <CodeEntry onJoined={() => window.location.reload()} label="Connect to another device's code" />
          <a href="/api/auth/spotify/login" className="mt-4 inline-flex h-9 w-fit items-center gap-2 rounded-full bg-white px-4 text-[14px] font-bold text-black hover:scale-[1.03]">
            <SpotifyLogo className="h-4 w-4 text-[#1db954]" /> Sign in with Spotify
          </a>
        </div>
      ) : (
      <div className="flex min-h-0 flex-1 flex-col rounded-lg bg-[#121212]">
        <button
          onClick={() => onTab("library")}
          className={`flex items-center gap-3 px-5 pb-2 pt-4 text-[15px] font-bold transition-colors ${tab === "library" ? "text-white" : "text-label2 hover:text-white"}`}
        >
          <LibraryIcon className="h-6 w-6" /> Your Library
        </button>
        <ul className="scroll-soft min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {entry(
            "liked",
            () => onOpen("liked"),
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#450af5] to-[#c4efd9]">
              <HeartIcon className="h-5 w-5" />
            </span>,
            "Liked Songs",
            "Playlist",
          )}
          {entry(
            "recent",
            () => onOpen("recent"),
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-surface2">
              <ClockIcon className="h-5 w-5 text-label2" />
            </span>,
            "Recently Played",
            "From your Spotify",
          )}
          {playlists.items.map((pl) => entry(pl.id, () => onOpen(pl), <Art src={pl.image} className="h-12 w-12 shrink-0 rounded-md" />, pl.name, `Playlist · ${pl.owner}`))}
          {playlists.next !== null && playlists.items.length > 0 &&
            entry("all", () => onOpen("playlists"), <span className="h-12 w-12 shrink-0" />, "Show all playlists", "")}
        </ul>
      </div>
      )}
      <button onClick={onPhoneSync} className="flex items-center gap-3 rounded-lg bg-[#121212] p-3 text-left transition-colors hover:bg-[#1a1a1a]">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${phone.connected ? "bg-apple" : "bg-surface2"}`}>
          <PhoneIcon className="h-5 w-5" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-semibold">{phone.connected ? phone.device || "iPhone Connected" : "iPhone Sync"}</span>
          <span className="block truncate text-[12px] text-label2">
            {phone.connected
              ? phone.title
                ? `Apple Music: ${phone.title}`
                : guest
                  ? "Ready for your songs"
                  : "Apple Music follows Spotify"
              : "Set up Apple Music on iPhone"}
          </span>
        </span>
      </button>
      <Credit className="px-2" />
    </nav>
  );
});
