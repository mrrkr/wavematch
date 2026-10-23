"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import Library from "./Library";
import PlayerPanel from "./PlayerPanel";
import Toasts, { type Toast } from "./Toasts";
import { SpotifyLogo } from "./Icons";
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

  const queueRef = useRef<Track[]>([]);
  const indexRef = useRef(-1);
  const token = useRef(0); // increments on every play request; stale async work checks it
  const switching = useRef(false); // true while we're swapping the MusicKit queue
  const advancedFor = useRef(-1);
  const lastTime = useRef({ cur: 0, dur: 0 });
  const missingStreak = useRef(0);
  const sourceRef = useRef("");
  const root = useRef<HTMLDivElement>(null);

  const toast = useCallback((text: string, tone: Toast["tone"] = "info") => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  const setMatch = (id: string, s: MatchState) => setMatches((m) => (m[id] === s ? m : { ...m, [id]: s }));

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from("[data-panel]", { y: 30, opacity: 0, duration: 1, stagger: 0.15, ease: "expo.out" });
    }, root);
    return () => ctx.revert();
  }, []);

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
      bridge(track, found);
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

  useEffect(() => {
    if (!follow) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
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
      if (!stopped) timer = setTimeout(tick, FOLLOW_INTERVAL_MS);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [follow, playAt, toast]);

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
      if (res?.ok) toast(`Sent "${track.name}" to your iPhone.`);
      else toast("Couldn't reach your iPhone. Is WaveMatch Sync running?", "error");
    },
    [toast],
  );

  const startQueue = useCallback(
    (tracks: Track[], i: number, label: string) => {
      if (phoneRef.current && tracks[i]) sendToPhone(tracks[i]);
      if (locked) return;
      if (follow) {
        setFollow(false);
        toast("Stopped following Spotify. Turn it back on at the top.");
      }
      sourceRef.current = label;
      queueRef.current = tracks;
      setQueue(tracks);
      setSource(label);
      missingStreak.current = 0;
      playAt(i);
    },
    [locked, playAt, follow, toast, sendToPhone],
  );

  const controls = {
    toggle: () => {
      if (locked || !music) return;
      if (playing) music.pause();
      else if (song) music.play();
      else if (queueRef.current.length) playAt(Math.max(indexRef.current, 0));
    },
    next: () => playAt(indexRef.current + 1),
    prev: () => {
      if (music && lastTime.current.cur > 3) music.seekToTime(0);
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

  return (
    <div ref={root} className="safe-x mx-auto flex min-h-screen max-w-[1500px] flex-col px-4 pb-6 pt-4 sm:px-6 lg:h-screen">
      <header className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-spotify/80 via-[#6d4aff]/70 to-apple/80">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round">
              <path d="M2 12c2.5-5 5-5 7.5 0s5 5 7.5 0 3.5-3 5-1.5" />
            </svg>
          </div>
          <span className="hidden text-lg font-semibold tracking-tight min-[400px]:inline">WaveMatch</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={() => {
              lastFollowed.current = null;
              setFollow((f) => !f);
            }}
            className={`btn px-3 py-2 text-xs sm:px-4 ${follow ? "bg-spotify text-black" : "border border-white/10 bg-white/5 text-white/70 hover:bg-white/10"}`}
            title="Play whatever your Spotify is playing on Apple Music"
          >
            <span className={`h-2 w-2 rounded-full ${follow ? "animate-pulse bg-black" : "bg-white/40"}`} />
            <span className="sm:hidden">{follow ? "Live" : "Follow"}</span>
            <span className="hidden sm:inline">{follow ? "Following Spotify" : "Follow Spotify"}</span>
          </button>
          <button
            onClick={onPhoneSync}
            className={`px-3 py-2 text-xs sm:px-4 ${phone.connected ? "btn bg-apple text-white" : "btn-ghost"}`}
            title="Play Spotify songs in the Apple Music app on your iPhone"
            aria-label="iPhone sync"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <rect x="6" y="2" width="12" height="20" rx="3" />
              <path d="M11 18h2" />
            </svg>
            {phone.connected && <span className="h-2 w-2 animate-pulse rounded-full bg-white" />}
            <span className="hidden sm:inline">{phone.connected ? "iPhone connected" : "iPhone sync"}</span>
          </button>
          <div className="relative">
            <button
              onClick={() => setMenu((m) => !m)}
              className="glass flex items-center gap-2 rounded-full p-1 text-sm sm:pr-3"
              aria-label="Account"
            >
              {user.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={user.image} alt="" className="h-7 w-7 rounded-full object-cover" />
              ) : (
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-xs">{user.name[0]}</span>
              )}
              <span className="hidden max-w-[10rem] truncate text-white/80 sm:inline">{user.name}</span>
            </button>
            {menu && <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />}
            {menu && (
              <div className="glass-strong absolute right-0 top-11 z-40 w-48 rounded-2xl p-2 text-sm">
                <div className="truncate px-3 py-2 text-white/60">{user.name}</div>
                <button onClick={onSignOut} className="w-full rounded-xl px-3 py-2 text-left text-white/85 hover:bg-white/10">
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {phone.connected && (
        <div className="glass mb-4 flex items-center gap-3 rounded-2xl px-4 py-3 text-sm">
          <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-apple" />
          <span className="min-w-0 truncate text-white/80">
            <b className="text-white">iPhone connected.</b>{" "}
            {phone.title ? (
              <>
                Apple Music on your iPhone: <b className="text-white">{phone.title}</b>
                {phone.artist ? ` by ${phone.artist}` : ""}.
              </>
            ) : (
              "Play something on Spotify, or tap a song here, and it plays on your iPhone."
            )}
          </span>
        </div>
      )}

      {follow && (
        <div className="glass mb-4 flex items-center gap-3 rounded-2xl px-4 py-3 text-sm">
          <SpotifyLogo className="h-5 w-5 shrink-0 text-spotify" />
          {spotifyNow ? (
            <span className="min-w-0 truncate text-white/80">
              {spotifyNow.isPlaying ? "Spotify is playing" : "Spotify is paused on"} <b className="text-white">{spotifyNow.name}</b> by {spotifyNow.artist}
              <span className="text-white/45"> · it plays here on Apple Music. Turn Spotify's volume down so you only hear Apple Music.</span>
            </span>
          ) : (
            <span className="text-white/60">Play anything in Spotify on your phone or computer, and WaveMatch will play it here on Apple Music.</span>
          )}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-2">
        <div data-panel className="order-2 min-h-[60vh] min-w-0 lg:order-1 lg:min-h-0">
          <Library onPlay={startQueue} currentId={current?.id ?? null} matches={matches} playing={playing} />
        </div>
        <div data-panel className="order-1 min-w-0 lg:order-2 lg:min-h-0">
          <PlayerPanel
            track={current}
            song={song}
            source={source}
            resolving={resolving}
            playing={playing}
            time={time}
            volume={volume}
            locked={locked}
            queue={queue}
            index={index}
            matches={matches}
            controls={controls}
            embed={embed}
          />
        </div>
      </div>

      <Toasts toasts={toasts} />
    </div>
  );
}

/** The "bridge": the Spotify artwork flies across into the Apple Music player. */
function bridge(track: Track, song: AppleSong) {
  const target = document.getElementById("wm-now-art");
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
    borderRadius: 24,
    boxShadow: "0 0 0 1px rgba(255,255,255,.2), 0 30px 80px rgba(250,45,72,.55)",
    duration: 0.95,
    ease: "expo.inOut",
  })
    .to(target, { opacity: 1, duration: 0.25 }, "-=0.15")
    .to(ghost, { opacity: 0, duration: 0.25 }, "<");
}
