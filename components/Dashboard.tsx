"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { LibraryView, SearchView } from "./Library";
import HomeView from "./Home";
import { LiquidWave, MiniPlayer, NowPlaying } from "./Player";
import Toasts, { type Toast } from "./Toasts";
import { HomeIcon, LibraryIcon, PhoneIcon, SearchIcon } from "./Icons";
import type { ConnectedUser } from "./Onboarding";
import type { AppleSong, MatchState, Track } from "@/lib/client/types";
import { resolveOnApple } from "@/lib/client/match";
import { SpotifyError, getNowPlaying } from "@/lib/client/spotifyApi";
import { PlaybackStates, isSubscriptionError } from "@/lib/client/musickit";

const MAX_MISSING_STREAK = 8;
const FOLLOW_INTERVAL_MS = 3000;
const PHONE_INTERVAL_MS = 8000;
const FOLLOW_LABEL = "Live from your Spotify";

// `music` is a MusicKit instance, or null in free mode (Apple embed player, no developer key).
export default function Dashboard({
  music,
  user,
  onSignOut,
  onPhoneSync,
}: {
  music: any | null;
  user: ConnectedUser;
  onSignOut: () => void;
  onPhoneSync: () => void;
}) {
  const embed = !music;
  const [queue, setQueue] = useState<Track[]>([]);
  const [index, setIndex] = useState(-1);
  const [source, setSource] = useState("");
  const [matches, setMatches] = useState<Record<string, MatchState>>({});
  const [song, setSong] = useState<AppleSong | null>(null);
  const [resolving, setResolving] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState({ cur: 0, dur: 0 });
  const [volume, setVolumeState] = useState<number>(typeof music?.volume === "number" ? music.volume : 1);
  const [locked, setLocked] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [paused, setPaused] = useState(false);
  const [showEmbed, setShowEmbed] = useState(false);

  const queueRef = useRef<Track[]>([]);
  const indexRef = useRef(-1);
  const token = useRef(0); // increments on every play request; stale async work checks it
  const switching = useRef(false); // true while we're swapping the MusicKit queue
  const advancedFor = useRef(-1);
  const lastTime = useRef({ cur: 0, dur: 0 });
  const missingStreak = useRef(0);
  const sourceRef = useRef("");
  // Set once the iPhone check below exists: sends a song picked here to the iPhone.
  const toPhone = useRef<(t: Track) => void>(() => {});

  const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const setMatch = (id: string, s: MatchState) => setMatches((m) => (m[id] === s ? m : { ...m, [id]: s }));

  const prefetch = useCallback(
    (from: number) => {
      queueRef.current.slice(from, from + 3).forEach((t) => {
        resolveOnApple(music, t)
          .then((s) => setMatch(t.id, s ? "matched" : "missing"))
          .catch(() => {});
      });
    },
    [music],
  );

  const playAt = useCallback(
    async (i: number, auto = false): Promise<void> => {
      const q = queueRef.current;
      if (i < 0 || i >= q.length) {
        // In follow mode the next song comes from Spotify, so there's no "end" to announce.
        if (auto && sourceRef.current !== FOLLOW_LABEL) toast(`Reached the end of ${source || "the queue"}.`);
        return;
      }
      const my = ++token.current;
      switching.current = true;
      indexRef.current = i;
      setIndex(i);
      const track = q[i];
      setResolving(true);
      setMatch(track.id, "pending");

      let found: AppleSong | null = null;
      try {
        found = await resolveOnApple(music, track);
      } catch {
        if (my !== token.current) return;
        switching.current = false;
        setResolving(false);
        toast("Couldn't reach Apple Music. Check your connection and try again.", "error");
        return;
      }
      if (my !== token.current) return;

      if (!found) {
        setMatch(track.id, "missing");
        setResolving(false);
        missingStreak.current += 1;
        if (missingStreak.current >= MAX_MISSING_STREAK) {
          switching.current = false;
          missingStreak.current = 0;
          toast("Several tracks in a row aren't on Apple Music, so playback stopped.", "error");
          return;
        }
        toast(`"${track.name}" by ${track.artists[0]} isn't on Apple Music in your region. Skipping.`, "error");
        setTimeout(() => my === token.current && playAt(i + 1, true), 1400);
        return;
      }

      missingStreak.current = 0;
      setMatch(track.id, "matched");
      setSong(found);
      setPaused(false);
      bridge(track, found);
      // Songs picked here (a tap, Next, Previous, Up Next) go to the iPhone too. While following,
      // the iPhone follows Spotify by itself.
      if (sourceRef.current !== FOLLOW_LABEL) toPhone.current(track);
      if (!music) {
        // Free mode: the embed loads the song; the listener taps Play inside it.
        switching.current = false;
        setResolving(false);
        setPlaying(false);
        prefetch(i + 1);
        return;
      }
      try {
        await music.setQueue({ song: found.id, startPlaying: true });
        if (my === token.current) await music.play().catch(() => {});
      } catch (e: any) {
        if (my !== token.current) return;
        if (isSubscriptionError(e)) {
          setLocked("Apple Music refused full playback for this account. An active Apple Music subscription is required.");
        } else {
          toast(`Apple Music couldn't play "${found.name}". ${e?.message || ""}`.trim(), "error");
        }
      } finally {
        if (my === token.current) {
          switching.current = false;
          setResolving(false);
          advancedFor.current = -1;
        }
      }
      prefetch(i + 1);
    },
    [music, prefetch, source, toast],
  );

  // MusicKit events → UI state, plus auto-advance to the next Spotify track.
  useEffect(() => {
    if (!music) return;
    const onState = ({ state }: { state: number }) => {
      setPlaying(state === PlaybackStates.playing);
      const finished = state === PlaybackStates.ended || state === PlaybackStates.completed;
      const { cur, dur } = lastTime.current;
      const nearEnd = dur > 0 && cur >= dur - 2.5;
      if (finished && !switching.current && nearEnd && advancedFor.current !== token.current) {
        advancedFor.current = token.current;
        playAt(indexRef.current + 1, true);
      }
    };
    const onTime = () => {
      const t = { cur: music.currentPlaybackTime || 0, dur: music.currentPlaybackDuration || 0 };
      lastTime.current = t;
      setTime(t);
    };
    const onVolume = () => setVolumeState(music.volume);
    const onError = (e: any) => {
      if (isSubscriptionError(e)) {
        setLocked("Apple Music refused full playback for this account. An active Apple Music subscription is required.");
        music.stop?.();
      } else {
        toast("Playback error on Apple Music. Skipping to the next track.", "error");
        playAt(indexRef.current + 1, true);
      }
    };
    music.addEventListener("playbackStateDidChange", onState);
    music.addEventListener("playbackTimeDidChange", onTime);
    music.addEventListener("playbackVolumeDidChange", onVolume);
    music.addEventListener("mediaPlaybackError", onError);
    return () => {
      music.removeEventListener("playbackStateDidChange", onState);
      music.removeEventListener("playbackTimeDidChange", onTime);
      music.removeEventListener("playbackVolumeDidChange", onVolume);
      music.removeEventListener("mediaPlaybackError", onError);
    };
  }, [music, playAt, toast]);

  // Follow mode: whatever Spotify is playing (on your phone, desktop, anywhere, including
  // Spotify's own radio and autoplay picks) is matched and played on Apple Music.
  const [follow, setFollow] = useState(true);
  const [spotifyNow, setSpotifyNow] = useState<{ name: string; artist: string; isPlaying: boolean } | null>(null);
  const lastFollowed = useRef<string | null>(null);
  const followSoon = useRef<() => void>(() => {});

  useEffect(() => {
    if (!follow) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let busy = false;
    let soon = false;
    // After a skip, look at Spotify again right away instead of waiting for the next poll.
    followSoon.current = () => {
      if (busy) soon = true;
      else {
        clearTimeout(timer);
        timer = setTimeout(tick, 600);
      }
    };
    const tick = async () => {
      busy = true;
      if (document.visibilityState === "visible") {
        try {
          const now = await getNowPlaying();
          if (stopped) return;
          setSpotifyNow(now.track ? { name: now.track.name, artist: now.track.artists[0] ?? "", isPlaying: now.isPlaying } : null);
          if (now.track && now.track.id !== lastFollowed.current) {
            lastFollowed.current = now.track.id;
            const fromFollow = sourceRef.current === FOLLOW_LABEL;
            const q = fromFollow ? [...queueRef.current.slice(-49), now.track] : [now.track];
            queueRef.current = q;
            setQueue(q);
            setSource(FOLLOW_LABEL);
            sourceRef.current = FOLLOW_LABEL;
            playAt(q.length - 1);
          }
        } catch (e) {
          if (e instanceof SpotifyError && (e.status === 401 || e.status === 403)) {
            toast("Sign out and connect Spotify again so WaveMatch can see what's playing.", "error");
            setFollow(false);
            return;
          }
        }
      }
      busy = false;
      if (!stopped) timer = setTimeout(tick, soon ? 600 : FOLLOW_INTERVAL_MS);
      soon = false;
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      followSoon.current = () => {};
    };
  }, [follow, playAt, toast]);

  // Next/Previous while following: skip on Spotify itself, and the new song follows here (and to the iPhone).
  const skipSpotify = useCallback(
    async (action: "next" | "previous") => {
      const res = await fetch(`/api/spotify/player/${action}`, { method: "POST" }).catch(() => null);
      if (res?.ok) return followSoon.current();
      const d = await res?.json().catch(() => null);
      if (d?.error === "scope") toast("To skip songs on Spotify, sign out and connect Spotify again (one time).", "error");
      else if (d?.error === "no_device") toast("Open Spotify on a device and play something first.", "error");
      else toast("Spotify didn't skip. Try again.", "error");
    },
    [toast],
  );

  // iPhone sync: is the WaveMatch Sync shortcut running? If so, songs picked here go to it.
  const [phone, setPhone] = useState<{ connected: boolean; title: string | null; artist: string | null }>({
    connected: false,
    title: null,
    artist: null,
  });
  const phoneRef = useRef(false);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (document.visibilityState === "visible") {
        const s = await fetch("/api/phone/status", { cache: "no-store" })
          .then((r) => r.json())
          .catch(() => null);
        if (stopped) return;
        if (s) {
          if (s.connected && !phoneRef.current) toast("Your iPhone is connected. Songs you pick here play in Apple Music on it.");
          phoneRef.current = !!s.connected;
          setPhone({ connected: !!s.connected, title: s.title ?? null, artist: s.artist ?? null });
          if (s.configured === false) return; // no storage set up: nothing to show
        }
      }
      if (!stopped) timer = setTimeout(tick, PHONE_INTERVAL_MS);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [toast]);

  const sendToPhone = useCallback(
    async (track: Track) => {
      const res = await fetch("/api/phone/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ track }),
      }).catch(() => null);
      if (res?.ok) toast(`Playing "${track.name}" on your iPhone.`);
      else toast("Couldn't reach your iPhone. Is WaveMatch Sync running?", "error");
    },
    [toast],
  );

  toPhone.current = (t: Track) => {
    if (phoneRef.current) sendToPhone(t);
  };

  const startQueue = useCallback(
    (tracks: Track[], i: number, label: string) => {
      if (locked) return;
      if (follow) {
        setFollow(false);
        toast("Stopped following Spotify. Turn it back on in Home.");
      }
      sourceRef.current = label;
      queueRef.current = tracks;
      setQueue(tracks);
      setSource(label);
      missingStreak.current = 0;
      playAt(i);
    },
    [locked, playAt, follow, toast],
  );

  // Free mode has no player to pause here, so Play/Pause acts on Spotify (when following) and the iPhone.
  const remoteToggle = async () => {
    const action = paused ? "play" : "pause";
    if (!follow && !phoneRef.current) {
      setShowEmbed(true);
      toast("Use the Apple Music player below to play or pause on this device.");
      return;
    }
    setPaused(!paused);
    const calls: Promise<Response | null>[] = [];
    if (follow) calls.push(fetch(`/api/spotify/player/${action}`, { method: "POST" }).catch(() => null));
    if (phoneRef.current)
      calls.push(
        fetch("/api/phone/control", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        }).catch(() => null),
      );
    const results = await Promise.all(calls);
    if (results.some((r) => !r?.ok)) {
      const d = await results.find((r) => r && !r.ok)?.json().catch(() => null);
      toast(d?.error === "scope" ? "Sign out and connect Spotify again (one time) to control Spotify from here." : `Couldn't ${action} everywhere. Try again.`, "error");
    }
  };

  const controls = {
    toggle: () => {
      if (!music) return void remoteToggle();
      if (locked) return;
      if (playing) music.pause();
      else if (song) music.play();
      else if (queueRef.current.length) playAt(Math.max(indexRef.current, 0));
    },
    next: () => (follow ? skipSpotify("next") : playAt(indexRef.current + 1)),
    prev: () => {
      if (follow) skipSpotify("previous");
      else if (music && lastTime.current.cur > 3) music.seekToTime(0);
      else playAt(indexRef.current - 1);
    },
    seek: (s: number) => music?.seekToTime(s),
    volume: (v: number) => {
      if (music) music.volume = v;
      setVolumeState(v);
    },
    jump: (i: number) => playAt(i),
  };

  // Space = play/pause, Shift+→/← = next/prev
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea")) return;
      if (e.code === "Space") {
        e.preventDefault();
        controls.toggle();
      } else if (e.shiftKey && e.key === "ArrowRight") controls.next();
      else if (e.shiftKey && e.key === "ArrowLeft") controls.prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const current = index >= 0 ? queue[index] : null;
  const [menu, setMenu] = useState(false);
  const [tab, setTab] = useState<TabId>("home");
  const [nowOpen, setNowOpen] = useState(false);
  const row = { currentId: current?.id ?? null, matches, playing: embed ? !paused : playing };
  const play = (tracks: Track[], i: number, label: string) => {
    startQueue(tracks, i, label);
  };
  // Something is audibly playing: Apple Music here, or the Spotify song being followed, or the iPhone.
  const live = !paused && (playing || (follow && !!spotifyNow?.isPlaying) || (phone.connected && !!phone.title));
  // In free mode "playing" means: not paused from here.
  const shownPlaying = embed ? !!current && !paused : playing;
  const player = {
    track: current, song, source, resolving, playing: shownPlaying, time, volume, locked, queue, index, matches, controls, embed, follow, live,
    showEmbed, onShowEmbed: () => setShowEmbed((v) => !v), phoneConnected: phone.connected,
  };

  const account = (
    <div className="relative">
      <button onClick={() => setMenu((m) => !m)} className="mb-1 rounded-full active:opacity-60" aria-label="Account" aria-expanded={menu}>
        {user.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={user.image} alt="" className="h-9 w-9 rounded-full object-cover" />
        ) : (
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-surface2 text-[15px] font-semibold">{user.name[0]}</span>
        )}
      </button>
      {menu && <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />}
      {menu && (
        <div className="wm-glass absolute right-0 top-11 z-40 w-60 overflow-hidden rounded-2xl text-[17px]">
          <div className="truncate border-b border-sep px-4 py-3 text-[13px] text-label2">Signed in to Spotify as {user.name}</div>
          <button
            onClick={() => {
              setMenu(false);
              onPhoneSync();
            }}
            className="flex w-full items-center justify-between border-b border-sep px-4 py-3 text-left active:bg-white/10"
          >
            iPhone Sync <PhoneIcon className="h-5 w-5 text-label2" />
          </button>
          <button onClick={onSignOut} className="w-full px-4 py-3 text-left text-apple active:bg-white/10">
            Sign Out
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <LiquidWave active={live} className="pointer-events-none fixed inset-x-0 bottom-0 h-[34vh] opacity-40" />
      {(["home", "library", "search"] as const).map((id) => (
        <main
          key={id}
          hidden={tab !== id}
          className="safe-x h-full overflow-y-auto overflow-x-hidden overscroll-contain pb-[calc(env(safe-area-inset-bottom)+10rem)]"
        >
          <div className="mx-auto max-w-3xl">
            {id === "home" && (
              <HomeView
                onPlay={play}
                row={row}
                follow={follow}
                onFollow={(on) => {
                  lastFollowed.current = null;
                  setFollow(on);
                }}
                spotifyNow={spotifyNow}
                phone={phone}
                onPhoneSync={onPhoneSync}
                account={account}
              />
            )}
            {id === "library" && <LibraryView onPlay={play} row={row} />}
            {id === "search" && <SearchView onPlay={play} row={row} active={tab === "search"} />}
          </div>
        </main>
      ))}

      {/* Floating bottom bar: MiniPlayer above the tab bar, like Music. */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black via-black/70 to-transparent pb-[max(.5rem,env(safe-area-inset-bottom))] pt-8">
        <div className="safe-x pointer-events-auto mx-auto max-w-xl space-y-2">
          <MiniPlayer p={player} onOpen={() => setNowOpen(true)} />
          <TabBar tab={tab} onTab={setTab} />
        </div>
      </div>

      <NowPlaying p={player} open={nowOpen} onClose={() => setNowOpen(false)} />
      <Toasts toasts={toasts} />
    </div>
  );
}

type TabId = "home" | "library" | "search";

function TabBar({ tab, onTab }: { tab: TabId; onTab: (t: TabId) => void }) {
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
        {item("library", "Library", LibraryIcon)}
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

/** The "bridge": the Spotify artwork flies across into the Apple Music player. */
function bridge(track: Track, song: AppleSong) {
  // Fly to whichever artwork is on screen: Now Playing if it's open, otherwise the MiniPlayer.
  const target = ["wm-now-art", "wm-mini-art"]
    .map((id) => document.getElementById(id))
    .find((el) => {
      const r = el?.getBoundingClientRect();
      return r && r.height > 0 && r.top < window.innerHeight && r.bottom > 0;
    });
  if (!target) return;
  const from = Array.from(document.querySelectorAll<HTMLElement>(`[data-track-art="${track.id}"]`)).find(
    (el) => el.getBoundingClientRect().height > 0,
  );
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const art = track.artwork || song.artwork;

  if (!from || !art || reduce) {
    gsap.fromTo(target, { scale: 0.94, opacity: 0.2 }, { scale: 1, opacity: 1, duration: 0.6, ease: "expo.out" });
    return;
  }

  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const ghost = document.createElement("img");
  ghost.src = art;
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${a.left}px`,
    top: `${a.top}px`,
    width: `${a.width}px`,
    height: `${a.height}px`,
    borderRadius: "10px",
    objectFit: "cover",
    zIndex: "60",
    pointerEvents: "none",
    boxShadow: "0 0 0 1px rgba(255,255,255,.2), 0 0 40px rgba(30,215,96,.6)",
  });
  document.body.appendChild(ghost);

  gsap.set(target, { opacity: 0.15 });
  const tl = gsap.timeline({ onComplete: () => ghost.remove() });
  tl.to(ghost, {
    left: b.left,
    top: b.top,
    width: b.width,
    height: b.height,
    borderRadius: 10,
    boxShadow: "0 0 0 1px rgba(255,255,255,.2), 0 20px 50px rgba(250,45,72,.45)",
    duration: 0.95,
    ease: "expo.inOut",
  })
    .to(target, { opacity: 1, duration: 0.25 }, "-=0.15")
    .to(ghost, { opacity: 0, duration: 0.25 }, "<");
}
