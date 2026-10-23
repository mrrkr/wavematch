"use client";

import { memo, useEffect, useRef, useState } from "react";
import {
  CheckIcon,
  ChevronDown,
  DeviceIcon,
  NextIcon,
  PauseIcon,
  PhoneIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  RepeatIcon,
  ShuffleIcon,
  SparklesIcon,
  Spinner,
  VolumeIcon,
} from "./Icons";
import { Art, Bars, fmt } from "./Library";
import type { AppleSong, Track } from "@/lib/client/types";
import { appleMusicUrl } from "@/lib/client/itunes";
import { getDevices, type Device, type Repeat } from "@/lib/client/spotifyApi";

export type PlayerState = {
  track: Track | null;
  /** The same song on Apple Music, for "Open in Music". */
  song: AppleSong | null;
  resolving: boolean;
  playing: boolean;
  /** Music is audibly playing somewhere (drives the waveform). */
  live: boolean;
  /** Spotify's playback position, read at `at`. */
  progressMs: number;
  at: number;
  upNext: Track[];
  /** The Spotify device that's playing, e.g. "Rick's PC". */
  device: Device | null;
  shuffle: boolean;
  repeat: Repeat;
  phoneConnected: boolean;
  /** No Spotify device: WaveMatch sends songs straight to the iPhone, without Spotify's picks. */
  manual: boolean;
  /** Guest mode: no Spotify sign-in at all, so no Spotify devices, volume, shuffle or repeat. */
  guest: boolean;
};

export type Controls = {
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (ms: number) => void;
  jump: (i: number) => void;
  similar: () => void;
  similarBusy: boolean;
  shuffle: () => void;
  repeat: () => void;
  volume: (pct: number) => void;
  transfer: (device: Device) => void;
  /** Show the device list. */
  devices: () => void;
};

type P = { p: PlayerState; c: Controls };

/* ───────────── Liquid waveform ───────────── */

const LOOP = 1200; // one seamless loop, in SVG units
const H = 200;

// A filled sine wave from x=0 to 2·LOOP (so sliding it left by half loops seamlessly).
function wave(period: number, amp: number, base: number) {
  let d = `M0 ${base} Q${period / 4} ${base - 2 * amp} ${period / 2} ${base}`;
  for (let x = period; x <= 2 * LOOP; x += period / 2) d += ` T${x} ${base}`;
  return `${d} L${2 * LOOP} ${H} L0 ${H}Z`;
}

const LAYERS = [
  { d: wave(600, 24, 92), from: "#fa2d48", dur: 11, swell: 5.5, opacity: 0.55 },
  { d: wave(400, 18, 112), from: "#ff5e8a", dur: 7.5, swell: 4.2, opacity: 0.45, reverse: true },
  { d: wave(300, 13, 132), from: "#bf5af2", dur: 5.5, swell: 3.4, opacity: 0.4 },
];

/**
 * Layers of liquid waves that flow behind the app while music plays and settle low when it stops.
 * Only transforms animate, so it stays smooth on iPhone.
 */
export const LiquidWave = memo(function LiquidWave({ active, className = "" }: { active: boolean; className?: string }) {
  return (
    <div aria-hidden className={`wm-liquid overflow-hidden ${active ? "is-live" : ""} ${className}`}>
      {LAYERS.map((l, i) => (
        <div key={i} className="wm-liquid-layer absolute inset-0" style={{ animationDuration: `${l.swell}s`, opacity: l.opacity }}>
          <svg
            viewBox={`0 0 ${2 * LOOP} ${H}`}
            preserveAspectRatio="none"
            className="wm-liquid-slide absolute bottom-0 left-0 h-full w-[200%]"
            style={{ animationDuration: `${l.dur}s`, animationDirection: l.reverse ? "reverse" : "normal" }}
          >
            <defs>
              <linearGradient id={`wm-lq-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={l.from} />
                <stop offset="1" stopColor={l.from} stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={l.d} fill={`url(#wm-lq-${i})`} />
          </svg>
        </div>
      ))}
    </div>
  );
});

/* ───────────── Pieces ───────────── */

/** Progress bar with its own 1-second clock, so the rest of the app doesn't re-render. */
function Progress({ p, c, compact = false }: P & { compact?: boolean }) {
  const dur = p.track?.durationMs ?? 0;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!p.playing || p.manual) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [p.playing, p.manual]);
  if (p.manual || !dur) return compact ? null : <div className="h-[30px]" />;
  const ms = Math.min(dur, p.progressMs + (p.playing ? Date.now() - p.at : 0));
  const pct = (ms / dur) * 100;
  return (
    <div className={compact ? "flex w-full items-center gap-2 text-[11px] tabular-nums text-label2" : ""}>
      {compact && <span className="w-9 text-right">{fmt(ms / 1000)}</span>}
      <input
        type="range"
        className="wm-range w-full"
        min={0}
        max={dur}
        step={1000}
        value={ms}
        style={{ ["--p" as any]: `${pct}%` }}
        onChange={(e) => c.seek(Number(e.target.value))}
        aria-label="Seek"
      />
      {compact ? (
        <span className="w-9">{fmt(dur / 1000)}</span>
      ) : (
        <div className="mt-1.5 flex justify-between text-[12px] font-medium tabular-nums text-white/60">
          <span>{fmt(ms / 1000)}</span>
          <span>-{fmt((dur - ms) / 1000)}</span>
        </div>
      )}
    </div>
  );
}

function Transport({ p, c, size = "lg" }: P & { size?: "lg" | "sm" }) {
  const lg = size === "lg";
  const off = !p.track || p.manual;
  return (
    <div className={`flex items-center ${lg ? "justify-between" : "justify-center gap-4"}`}>
      <Toggle on={p.shuffle} disabled={off} onClick={c.shuffle} label="Shuffle" lg={lg}>
        <ShuffleIcon className={lg ? "h-6 w-6" : "h-[18px] w-[18px]"} />
      </Toggle>
      <button className={`wm-icon ${lg ? "h-16 w-16" : "h-9 w-9 text-label2 hover:text-white"}`} onClick={c.prev} disabled={!p.track} aria-label="Previous">
        <PrevIcon className={lg ? "h-10 w-10" : "h-5 w-5"} />
      </button>
      <button
        className={`flex items-center justify-center rounded-full bg-white text-black transition active:scale-95 disabled:opacity-40 ${
          lg ? "h-[78px] w-[78px] shadow-[0_8px_30px_rgba(0,0,0,.35)]" : "h-9 w-9 hover:scale-105"
        }`}
        onClick={c.toggle}
        disabled={!p.track}
        aria-label={p.playing ? "Pause" : "Play"}
      >
        {p.playing ? <PauseIcon className={lg ? "h-9 w-9" : "h-[18px] w-[18px]"} /> : <PlayIcon className={`${lg ? "ml-1 h-9 w-9" : "ml-0.5 h-[18px] w-[18px]"}`} />}
      </button>
      <button className={`wm-icon ${lg ? "h-16 w-16" : "h-9 w-9 text-label2 hover:text-white"}`} onClick={c.next} disabled={!p.track} aria-label="Next">
        <NextIcon className={lg ? "h-10 w-10" : "h-5 w-5"} />
      </button>
      <Toggle on={p.repeat !== "off"} disabled={off} onClick={c.repeat} label={`Repeat: ${p.repeat}`} lg={lg}>
        <RepeatIcon one={p.repeat === "track"} className={lg ? "h-6 w-6" : "h-[18px] w-[18px]"} />
      </Toggle>
    </div>
  );
}

/** Shuffle / Repeat: green with a dot when on, like Spotify. */
function Toggle({ on, disabled, onClick, label, lg, children }: { on: boolean; disabled: boolean; onClick: () => void; label: string; lg: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={on}
      title={label}
      className={`wm-icon relative ${lg ? "h-11 w-11" : "h-8 w-8"} ${on ? "text-spotify" : lg ? "text-white/70" : "text-label2 hover:text-white"}`}
    >
      {children}
      {on && <span className="absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-spotify" />}
    </button>
  );
}

/** "Similar Songs": Spotify queues songs like this one next (same vibe, genre and language). */
function SimilarButton({ p, c, variant = "pill" }: P & { variant?: "pill" | "icon" }) {
  const disabled = !p.track || (p.manual && !p.guest) || c.similarBusy;
  if (variant === "icon")
    return (
      <button className="wm-icon h-10 w-10 text-label2 hover:text-white" onClick={c.similar} disabled={disabled} title="Similar Songs" aria-label="Similar Songs">
        {c.similarBusy ? <Spinner className="h-5 w-5" /> : <SparklesIcon className="h-5 w-5" />}
      </button>
    );
  return (
    <button
      onClick={c.similar}
      disabled={disabled}
      className="inline-flex h-10 items-center gap-2 rounded-full bg-white/15 px-4 text-[15px] font-semibold transition active:scale-95 active:bg-white/25 disabled:opacity-40"
    >
      {c.similarBusy ? <Spinner className="h-4 w-4" /> : <SparklesIcon className="h-4 w-4" />}
      Similar Songs
    </button>
  );
}

/** Where it's playing. Tap to pick another Spotify device. */
function Where({ p, c }: P) {
  if (!p.track && !p.device) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[13px] font-medium text-white/75">
      {!p.guest && (
        <button onClick={c.devices} className="flex items-center gap-1.5 rounded-full px-2 py-1 active:bg-white/10">
          <DeviceIcon className="h-4 w-4 text-spotify" /> {p.device ? `Spotify on ${p.device.name}` : "Pick a Spotify device"}
        </button>
      )}
      {p.phoneConnected && (
        <span className="flex items-center gap-1.5">
          <PhoneIcon className="h-4 w-4 text-apple" /> Apple Music on iPhone
        </span>
      )}
    </div>
  );
}

/** Spotify's "Connect to a device": move playback to the computer, phone or a speaker. */
export function DevicePicker({ p, c, open, onClose }: P & { open: boolean; onClose: () => void }) {
  const [list, setList] = useState<Device[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!open) return;
    setError(false);
    getDevices()
      .then(setList)
      .catch(() => setError(true));
    // Escape closes only this sheet, not Now Playing underneath it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Connect to a device">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="wm-glass absolute inset-x-2 bottom-[max(.5rem,env(safe-area-inset-bottom))] mx-auto max-w-md rounded-3xl p-4 lg:inset-x-auto lg:bottom-24 lg:right-4 lg:w-80 lg:rounded-xl">
        <h2 className="text-[17px] font-semibold">Connect to a device</h2>
        <p className="mt-1 text-[13px] text-label2">
          Keep Spotify on your computer (it can be muted) so Apple Music on your iPhone plays the songs. An iPhone can only play one music app at a time.
        </p>
        <ul className="mt-3">
          {list === null && !error && (
            <li className="flex justify-center py-4 text-label2">
              <Spinner className="h-5 w-5" />
            </li>
          )}
          {error && <li className="py-3 text-[15px] text-label2">Couldn&apos;t load your devices. Try again.</li>}
          {list?.length === 0 && <li className="py-3 text-[15px] text-label2">No devices. Open Spotify on your computer, then try again.</li>}
          {list?.map((d) => {
            const current = d.active || d.id === p.device?.id;
            return (
              <li key={d.id}>
                <button
                  onClick={() => {
                    if (!current) c.transfer(d);
                    onClose();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left active:bg-white/10 lg:hover:bg-white/[0.06]"
                >
                  {d.type === "Smartphone" ? <PhoneIcon className="h-6 w-6 shrink-0 text-label2" /> : <DeviceIcon className="h-6 w-6 shrink-0 text-label2" />}
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-[16px] ${current ? "text-spotify" : ""}`}>{d.name}</span>
                    <span className="block text-[12px] text-label2">{current ? "Playing now" : d.type}</span>
                  </span>
                  {current && <CheckIcon className="h-5 w-5 text-spotify" />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** Spotify volume for the device that's playing, sent once you stop dragging. */
function Volume({ p, c }: P) {
  const remote = p.device?.volume ?? null;
  const [v, setV] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const before = useRef(50);
  const shown = v ?? remote ?? 0;
  useEffect(() => () => clearTimeout(timer.current), []);
  if (remote === null) return null;
  const set = (pct: number) => {
    setV(pct);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      c.volume(pct);
      // Let Spotify report the new volume before showing its value again.
      setTimeout(() => setV(null), 2500);
    }, 250);
  };
  return (
    <div className="flex w-32 items-center gap-1.5">
      <button
        className="wm-icon h-8 w-8 shrink-0 text-label2 hover:text-white"
        onClick={() => {
          if (shown > 0) before.current = shown;
          set(shown > 0 ? 0 : before.current || 50);
        }}
        aria-label={shown > 0 ? "Mute Spotify" : "Unmute Spotify"}
        title={shown > 0 ? "Mute Spotify" : "Unmute Spotify"}
      >
        <VolumeIcon muted={shown === 0} className="h-[18px] w-[18px]" />
      </button>
      <input
        type="range"
        className="wm-range w-full"
        min={0}
        max={100}
        value={shown}
        style={{ ["--p" as any]: `${shown}%` }}
        onChange={(e) => set(Number(e.target.value))}
        aria-label="Spotify volume"
      />
    </div>
  );
}

function UpNext({ p, c, dark = false }: P & { dark?: boolean }) {
  const list = p.upNext.slice(0, 30);
  return (
    <ul className="mt-1">
      {list.length === 0 && (
        <li className={`py-3 text-[15px] ${dark ? "text-label2" : "text-white/60"}`}>
          {p.guest
            ? "Tap Similar Songs to line up more songs like this."
            : p.manual
              ? "Open Spotify on any device to get its picks here."
              : "Spotify's next songs show up here. Tap Similar Songs to fill it."}
        </li>
      )}
      {list.map((t, i) => (
        <li key={`${t.id}-${i}`}>
          <button onClick={() => c.jump(i)} className="flex w-full items-center gap-3 rounded-lg py-2 text-left transition active:opacity-60 lg:px-2 lg:hover:bg-white/[0.06]">
            <Art src={t.artwork} className="h-11 w-11 rounded-md" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px]">{t.name}</span>
              <span className={`block truncate text-[13px] ${dark ? "text-label2" : "text-white/60"}`}>{t.artists.join(", ")}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const title = (p: PlayerState) => (p.track ? p.track.name : "Not Playing");
const artist = (p: PlayerState) => (p.track ? p.track.artists.join(", ") : "");
const artOf = (p: PlayerState) => p.track?.artwork || p.song?.artwork || null;

/* ───────────── Phone: MiniPlayer + full-screen Now Playing ───────────── */

/** The bar that floats above the tab bar, like Music's MiniPlayer. Tap it to open Now Playing. */
export const MiniPlayer = memo(function MiniPlayer({ p, c, onOpen }: P & { onOpen: () => void }) {
  return (
    <div className="wm-glass relative flex h-16 items-center gap-2 overflow-hidden rounded-[32px] pl-2.5 pr-1.5">
      <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label="Open Now Playing">
        <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-[10px] shadow-art">
          <Art src={artOf(p)} className="h-full w-full" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[15px] font-medium">{title(p)}</span>
            {p.live && p.track && (
              <span className="shrink-0 text-apple">
                <Bars />
              </span>
            )}
          </span>
          {p.track && <span className="block truncate text-[13px] text-label2">{artist(p)}</span>}
        </span>
      </button>
      <button className="wm-icon h-12 w-12" onClick={c.toggle} disabled={!p.track} aria-label={p.playing ? "Pause" : "Play"}>
        {p.playing ? <PauseIcon className="h-7 w-7" /> : <PlayIcon className="h-7 w-7" />}
      </button>
      <button className="wm-icon h-12 w-12" onClick={c.next} disabled={!p.track} aria-label="Next">
        <NextIcon className="h-7 w-7" />
      </button>
    </div>
  );
});

/** Full-screen Now Playing on the phone. */
export function NowPlaying({ p, c, open, onClose }: P & { open: boolean; onClose: () => void }) {
  const art = artOf(p);
  // Like Music: the artwork shrinks a little while paused.
  const shrink = !!p.track && !p.playing;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
      aria-hidden={!open}
      inert={!open}
      className={`fixed inset-0 z-40 overflow-hidden bg-[#1a1a1c] transition-transform duration-500 ease-[cubic-bezier(.32,.72,0,1)] motion-reduce:transition-none ${
        open ? "translate-y-0" : "translate-y-full"
      }`}
    >
      {open && (
        <>
          {/* Blurred at a quarter size, then scaled up: same look, a fraction of the work. */}
          {art && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={art} alt="" className="absolute left-0 top-0 h-1/4 w-1/4 origin-top-left scale-[4] object-cover opacity-70 blur-xl saturate-150" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/30 to-black/75" />
          <LiquidWave active={p.live} className="pointer-events-none absolute inset-x-0 bottom-0 h-[40%] opacity-50" />
        </>
      )}

      <div className="relative mx-auto flex h-full max-w-lg flex-col overflow-y-auto px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between">
          <button onClick={onClose} className="wm-icon -ml-2 h-11 w-11 text-white/80" aria-label="Close Now Playing">
            <ChevronDown className="h-6 w-6" />
          </button>
          <span className="h-[5px] w-9 rounded-full bg-white/40" aria-hidden />
          <span className="h-11 w-11" />
        </div>

        <div className="flex justify-center pt-4">
          <div
            className={`relative aspect-square w-full max-w-[min(340px,38dvh)] overflow-hidden rounded-xl shadow-[0_24px_60px_-12px_rgba(0,0,0,.6)] transition-transform duration-500 ease-[cubic-bezier(.32,.72,0,1)] ${
              shrink ? "scale-[.86]" : ""
            }`}
          >
            <Art src={art} className="h-full w-full" />
          </div>
        </div>

        <div className="mt-7 flex items-end gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[22px] font-semibold leading-tight">{title(p)}</div>
            <div className="truncate text-[20px] text-white/70">{p.track ? artist(p) : "Pick a song from your Spotify library."}</div>
          </div>
          {p.song && (
            <a
              href={appleMusicUrl(p.song.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 rounded-full bg-white/15 px-3 py-1.5 text-[13px] font-semibold active:bg-white/25"
            >
              Open in Music
            </a>
          )}
        </div>

        <div className="mt-5">
          <Progress p={p} c={c} />
        </div>
        <div className="mt-2">
          <Transport p={p} c={c} />
        </div>
        <div className="mt-5 flex justify-center">
          <SimilarButton p={p} c={c} />
        </div>
        <div className="mt-5">
          <Where p={p} c={c} />
        </div>

        <h2 className="mt-8 text-[17px] font-semibold">Up Next{p.manual ? "" : " on Spotify"}</h2>
        <UpNext p={p} c={c} />
      </div>
    </section>
  );
}

/* ───────────── Computer: bottom bar + Now Playing panel, like Spotify desktop ───────────── */

export const DesktopBar = memo(function DesktopBar({ p, c, panel, onPanel }: P & { panel: boolean; onPanel: () => void }) {
  return (
    <div className="grid h-[76px] grid-cols-[minmax(0,1fr)_minmax(0,600px)_minmax(0,1fr)] items-center gap-4 px-2">
      <div className="flex min-w-0 items-center gap-3">
        <Art src={artOf(p)} className="h-14 w-14 shrink-0 rounded-md" />
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <span className="truncate text-[14px] font-medium">{title(p)}</span>
            {p.live && p.track && (
              <span className="shrink-0 text-spotify">
                <Bars />
              </span>
            )}
          </span>
          <span className="block truncate text-[12px] text-label2">{artist(p)}</span>
        </span>
      </div>
      <div className="flex flex-col items-center gap-1">
        <Transport p={p} c={c} size="sm" />
        <Progress p={p} c={c} compact />
      </div>
      <div className="flex min-w-0 items-center justify-end gap-1 text-label2">
        {p.phoneConnected && (
          <span className="mr-1 hidden items-center gap-1.5 text-[12px] xl:flex" title="Apple Music on your iPhone is following">
            <PhoneIcon className="h-4 w-4 text-apple" /> iPhone
          </span>
        )}
        <SimilarButton p={p} c={c} variant="icon" />
        <button
          className={`wm-icon h-9 w-9 ${panel ? "text-spotify" : "hover:text-white"}`}
          onClick={onPanel}
          aria-label="Now Playing and Up Next"
          aria-pressed={panel}
          title="Now Playing and Up Next"
        >
          <QueueIcon className="h-[18px] w-[18px]" />
        </button>
        {!p.guest && (
          <>
            <button
              className={`wm-icon h-9 w-9 ${p.device ? "text-spotify" : "hover:text-white"}`}
              onClick={c.devices}
              aria-label="Connect to a device"
              title={p.device ? `Playing on ${p.device.name}` : "Connect to a device"}
            >
              <DeviceIcon className="h-[18px] w-[18px]" />
            </button>
            <Volume p={p} c={c} />
          </>
        )}
      </div>
    </div>
  );
});

export function NowPlayingPanel({ p, c }: P) {
  return (
    <div className="scroll-soft flex h-full flex-col overflow-y-auto rounded-lg bg-[#121212] p-4">
      <h2 className="text-[16px] font-bold">{p.track ? p.track.album || "Now Playing" : "Now Playing"}</h2>
      <Art src={artOf(p)} className="mt-4 aspect-square w-full rounded-lg shadow-art" />
      <div className="mt-4 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[22px] font-bold leading-tight">{title(p)}</div>
          <div className="truncate text-[15px] text-label2">{artist(p)}</div>
        </div>
        {p.song && (
          <a href={appleMusicUrl(p.song.id)} target="_blank" rel="noopener noreferrer" className="mt-1 shrink-0 text-[12px] font-semibold text-apple hover:underline">
            Open in Music
          </a>
        )}
      </div>
      <div className="mt-4">
        <SimilarButton p={p} c={c} />
      </div>
      <div className="mt-4 rounded-lg bg-white/[0.06] p-3">
        {!p.guest && (
          <button onClick={c.devices} className="mb-1.5 flex w-full items-center gap-2 text-left text-[13px] hover:underline">
            <DeviceIcon className="h-4 w-4 shrink-0 text-spotify" />
            <span className="truncate">{p.device ? `Spotify on ${p.device.name}` : "No Spotify device. Connect one"}</span>
          </button>
        )}
        <div className="flex items-center gap-2 text-[13px] text-label2">
          <PhoneIcon className={`h-4 w-4 shrink-0 ${p.phoneConnected ? "text-apple" : ""}`} />
          {p.phoneConnected ? "Apple Music on iPhone is following" : "iPhone not connected"}
        </div>
      </div>
      <h3 className="mt-6 text-[16px] font-bold">Up Next</h3>
      <UpNext p={p} c={c} dark />
    </div>
  );
}
