"use client";

import { useEffect } from "react";
import { AlertIcon, ChevronDown, NextIcon, PauseIcon, PlayIcon, PrevIcon, Spinner, VolumeIcon } from "./Icons";
import { Art, Bars, fmt } from "./Library";
import type { AppleSong, MatchState, Track } from "@/lib/client/types";
import { appleMusicUrl, embedUrl } from "@/lib/client/itunes";

export type Controls = {
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (s: number) => void;
  volume: (v: number) => void;
  jump: (i: number) => void;
};

type PlayerProps = {
  track: Track | null;
  song: AppleSong | null;
  source: string;
  resolving: boolean;
  playing: boolean;
  time: { cur: number; dur: number };
  volume: number;
  locked: string | null;
  queue: Track[];
  index: number;
  matches: Record<string, MatchState>;
  controls: Controls;
  embed: boolean;
  /** Following Spotify: Next/Previous skip on Spotify. */
  follow: boolean;
  /** Music is audibly playing somewhere (drives the waveform). */
  live: boolean;
  /** Free mode: the Apple Music web player is shown only on request. */
  showEmbed: boolean;
  onShowEmbed: () => void;
  phoneConnected: boolean;
};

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
export function LiquidWave({ active, className = "" }: { active: boolean; className?: string }) {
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
}

function Transport({ p, size = "lg" }: { p: PlayerProps; size?: "lg" | "md" }) {
  const big = size === "lg";
  const canPrev = p.follow || p.index > 0;
  const canNext = p.follow || p.index + 1 < p.queue.length;
  return (
    <div className="flex items-center justify-between px-3">
      <button className="wm-icon h-16 w-16" onClick={p.controls.prev} disabled={!canPrev || !!p.locked} aria-label="Previous">
        <PrevIcon className={big ? "h-10 w-10" : "h-8 w-8"} />
      </button>
      <button
        className="flex h-[78px] w-[78px] items-center justify-center rounded-full bg-white text-black shadow-[0_8px_30px_rgba(0,0,0,.35)] transition active:scale-95 disabled:opacity-40"
        onClick={p.controls.toggle}
        disabled={!p.track || !!p.locked}
        aria-label={p.playing ? "Pause" : "Play"}
      >
        {p.playing ? <PauseIcon className="h-9 w-9" /> : <PlayIcon className="ml-1 h-9 w-9" />}
      </button>
      <button className="wm-icon h-16 w-16" onClick={p.controls.next} disabled={!canNext || !!p.locked} aria-label="Next">
        <NextIcon className={big ? "h-10 w-10" : "h-8 w-8"} />
      </button>
    </div>
  );
}

/** The bar that floats above the tab bar, like Music's MiniPlayer. Tap it to open Now Playing. */
export function MiniPlayer({ p, onOpen }: { p: PlayerProps; onOpen: () => void }) {
  const art = p.song?.artwork || p.track?.artwork || null;
  const pct = p.time.dur ? (p.time.cur / p.time.dur) * 100 : 0;
  return (
    <div className="wm-glass relative flex h-16 items-center gap-2 overflow-hidden rounded-[32px] pl-2.5 pr-1.5">
      <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label="Open Now Playing">
        <span id="wm-mini-art" className="relative h-11 w-11 shrink-0 overflow-hidden rounded-[10px] shadow-art">
          <Art src={art} className="h-full w-full" />
          {p.resolving && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/50">
              <Spinner className="h-4 w-4" />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[15px] font-medium">{p.track ? p.song?.name || p.track.name : "Not Playing"}</span>
            {p.live && p.track && (
              <span className="shrink-0 text-apple">
                <Bars />
              </span>
            )}
          </span>
          {p.track && (
            <span className="block truncate text-[13px] text-label2">
              {p.resolving
                ? "Finding on Apple Music…"
                : p.phoneConnected
                  ? `On your iPhone · ${p.song?.artist || p.track.artists.join(", ")}`
                  : p.song?.artist || p.track.artists.join(", ")}
            </span>
          )}
        </span>
      </button>
      <button className="wm-icon h-12 w-12" onClick={p.controls.toggle} disabled={!p.track || !!p.locked} aria-label={p.playing ? "Pause" : "Play"}>
        {p.playing ? <PauseIcon className="h-7 w-7" /> : <PlayIcon className="h-7 w-7" />}
      </button>
      <button className="wm-icon h-12 w-12" onClick={p.controls.next} disabled={(!p.follow && p.index + 1 >= p.queue.length) || !!p.locked} aria-label="Next">
        <NextIcon className="h-7 w-7" />
      </button>
      {!p.embed && p.song && (
        <span className="absolute inset-x-6 bottom-0 h-[2px]" aria-hidden>
          <span className="block h-full rounded-full bg-white/70" style={{ width: `${pct}%` }} />
        </span>
      )}
    </div>
  );
}

/**
 * Full-screen Now Playing. It stays mounted while closed (just moved off screen) so the
 * Apple Music web player, when shown, keeps playing.
 */
export function NowPlaying({ p, open, onClose }: { p: PlayerProps; open: boolean; onClose: () => void }) {
  const art = p.song?.artwork || p.track?.artwork || null;
  const pct = p.time.dur ? (p.time.cur / p.time.dur) * 100 : 0;
  const upNext = p.queue.slice(p.index + 1, p.index + 31);
  // Like Music: the artwork shrinks a little while paused.
  const shrink = !p.embed && !!p.track && !p.playing;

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
      {/* The artwork's colors wash the background, like Music. */}
      {/* Blurred at a quarter size, then scaled up: same look, a fraction of the work. */}
      {art && open && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={art} alt="" className="absolute left-0 top-0 h-1/4 w-1/4 origin-top-left scale-[4] object-cover opacity-70 blur-xl saturate-150" />
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/30 to-black/70" />
      {open && <LiquidWave active={p.live} className="pointer-events-none absolute inset-x-0 bottom-0 h-[42%] opacity-60" />}

      <div className="relative mx-auto flex h-full max-w-lg flex-col overflow-y-auto px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between">
          <button onClick={onClose} className="wm-icon -ml-2 h-11 w-11 text-white/80" aria-label="Close Now Playing">
            <ChevronDown className="h-6 w-6" />
          </button>
          <span className="h-[5px] w-9 rounded-full bg-white/40" aria-hidden />
          <span className="h-11 w-11" />
        </div>
        {p.source && <p className="-mt-1 truncate text-center text-[13px] text-white/70">Playing from {p.source}</p>}

        <div className="flex justify-center pt-6">
          <div
            id="wm-now-art"
            className={`relative aspect-square w-full max-w-[360px] overflow-hidden rounded-xl shadow-[0_24px_60px_-12px_rgba(0,0,0,.6)] transition-transform duration-500 ease-[cubic-bezier(.32,.72,0,1)] ${
              shrink ? "scale-[.86]" : ""
            }`}
          >
            <Art src={art} className="h-full w-full" />
            {p.resolving && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/50 text-[15px] text-white/90 backdrop-blur-sm">
                <Spinner className="h-6 w-6" /> Finding on Apple Music…
              </div>
            )}
          </div>
        </div>

        <div className="mt-7 flex items-end gap-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[22px] font-semibold leading-tight">{p.track ? p.song?.name || p.track.name : "Not Playing"}</div>
            <div className="truncate text-[20px] text-white/70">
              {p.track ? p.song?.artist || p.track.artists.join(", ") : "Pick a song from your Spotify library."}
            </div>
          </div>
          {p.song && !p.resolving && (
            <a
              href={appleMusicUrl(p.song.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 rounded-full bg-white/15 px-3 py-1.5 text-[13px] font-semibold backdrop-blur-md active:bg-white/25"
            >
              Open in Music
            </a>
          )}
        </div>

        {p.locked && (
          <div className="mt-4 flex gap-2 rounded-xl bg-black/30 p-3 text-[15px] text-white/90">
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-apple" /> {p.locked}
          </div>
        )}

        {p.embed ? (
          <div className="mt-8">
            {p.phoneConnected && p.track && (
              <p className="mb-4 flex items-center justify-center gap-2 text-[13px] font-medium text-white/80">
                <span className="h-2 w-2 rounded-full bg-apple" /> Playing in Apple Music on your iPhone
              </p>
            )}
            <Transport p={p} />
            <div className="mt-6 flex justify-center">
              <button onClick={p.onShowEmbed} className="rounded-full px-3 py-2 text-[13px] font-medium text-white/70 active:bg-white/10">
                {p.showEmbed ? "Hide player on this device" : "Listen on this device instead"}
              </button>
            </div>
            {p.showEmbed &&
              (p.song && !p.resolving ? (
                <iframe
                  key={p.song.id}
                  src={embedUrl(p.song.id)}
                  title={`${p.song.name} on Apple Music`}
                  allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write"
                  sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
                  className="mt-2 h-[175px] w-full overflow-hidden rounded-xl border-0"
                />
              ) : (
                <div className="mt-2 flex h-[175px] items-center justify-center rounded-xl bg-black/25 text-[15px] text-white/70">
                  {p.resolving ? "Finding on Apple Music…" : "Pick a song from Spotify"}
                </div>
              ))}
          </div>
        ) : (
          <>
            <div className="mt-6">
              <input
                type="range"
                className="wm-range w-full"
                min={0}
                max={p.time.dur || 0}
                step={0.5}
                value={Math.min(p.time.cur, p.time.dur || 0)}
                style={{ ["--p" as any]: `${pct}%` }}
                onChange={(e) => p.controls.seek(Number(e.target.value))}
                disabled={!p.song || !!p.locked}
                aria-label="Seek"
              />
              <div className="mt-1.5 flex justify-between text-[12px] font-medium tabular-nums text-white/60">
                <span>{fmt(p.time.cur)}</span>
                <span>-{fmt(Math.max(p.time.dur - p.time.cur, 0))}</span>
              </div>
            </div>
            <div className="mt-4">
              <Transport p={p} />
            </div>
            <div className="mt-4 flex items-center gap-3 text-white/60">
              <VolumeIcon className="h-4 w-4" muted />
              <input
                type="range"
                className="wm-range flex-1"
                min={0}
                max={1}
                step={0.01}
                value={p.volume}
                style={{ ["--p" as any]: `${p.volume * 100}%` }}
                onChange={(e) => p.controls.volume(Number(e.target.value))}
                aria-label="Volume"
              />
              <VolumeIcon className="h-5 w-5" />
            </div>
          </>
        )}

        <h2 className="mt-8 text-[17px] font-semibold">Up Next</h2>
        <ul className="mt-1">
          {upNext.length === 0 && <li className="py-3 text-[15px] text-white/60">Nothing queued. Spotify&apos;s next song plays here when you follow it.</li>}
          {upNext.map((t, k) => {
            const i = p.index + 1 + k;
            const m = p.matches[t.id];
            return (
              <li key={`${t.id}-${i}`}>
                <button onClick={() => p.controls.jump(i)} disabled={!!p.locked} className="flex w-full items-center gap-3 py-2 text-left active:opacity-60">
                  <Art src={t.artwork} className="h-11 w-11 rounded-md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px]">{t.name}</span>
                    <span className="block truncate text-[13px] text-white/60">{t.artists.join(", ")}</span>
                  </span>
                  {m === "missing" && (
                    <span className="text-apple" title="Not on Apple Music, will be skipped" aria-label="Not on Apple Music">
                      <AlertIcon className="h-4 w-4" />
                    </span>
                  )}
                  {m === "pending" && <Spinner className="h-3.5 w-3.5 text-white/60" />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

export type { PlayerProps };
