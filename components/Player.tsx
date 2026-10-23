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
  /** Music is audibly playing somewhere (drives the equalizer). */
  live: boolean;
};

const BARS = 36;
// Fixed pseudo-random timing per bar, so the motion looks organic but never re-randomizes.
const bar = (i: number) => {
  const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
  return { dur: 0.55 + r(1) * 0.9, delay: -r(2) * 1.5, peak: 0.35 + r(3) * 0.65 };
};

/** A soft, live equalizer that rises behind the app while music plays. */
export function Equalizer({ active, className = "" }: { active: boolean; className?: string }) {
  return (
    <div
      aria-hidden
      className={`flex items-end gap-[3px] px-1 [mask-image:linear-gradient(to_top,black_10%,transparent)] ${className}`}
    >
      {Array.from({ length: BARS }, (_, i) => {
        const b = bar(i);
        return (
          <span
            key={i}
            className="wm-eq flex-1 origin-bottom rounded-t-full bg-gradient-to-t from-apple via-[#ff5e7e] to-[#bf5af2]"
            style={{
              height: `${Math.round(b.peak * 100)}%`,
              animationDuration: `${b.dur}s`,
              animationDelay: `${b.delay}s`,
              animationName: active ? undefined : "none",
              transform: active ? undefined : "scaleY(.06)",
            }}
          />
        );
      })}
    </div>
  );
}

/** The bar that floats above the tab bar, like Music's MiniPlayer. Tap it to open Now Playing. */
export function MiniPlayer({ p, onOpen }: { p: PlayerProps; onOpen: () => void }) {
  const art = p.song?.artwork || p.track?.artwork || null;
  const pct = p.time.dur ? (p.time.cur / p.time.dur) * 100 : 0;
  return (
    <div className="wm-glass relative flex h-14 items-center gap-3 overflow-hidden rounded-[28px] pl-2 pr-1.5">
      <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label="Open Now Playing">
        <span id="wm-mini-art" className="relative h-10 w-10 shrink-0 overflow-hidden rounded-[10px] shadow-art">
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
                : p.embed && p.song
                  ? "Tap to play in Apple Music"
                  : p.song?.artist || p.track.artists.join(", ")}
            </span>
          )}
        </span>
      </button>
      {!p.embed && (
        <button className="wm-icon h-11 w-11" onClick={p.controls.toggle} disabled={!p.track || !!p.locked} aria-label={p.playing ? "Pause" : "Play"}>
          {p.playing ? <PauseIcon className="h-6 w-6" /> : <PlayIcon className="h-6 w-6" />}
        </button>
      )}
      <button className="wm-icon h-11 w-11" onClick={p.controls.next} disabled={(!p.follow && p.index + 1 >= p.queue.length) || !!p.locked} aria-label="Next">
        <NextIcon className="h-6 w-6" />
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
 * Apple Music embed keeps playing.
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
      {art && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={art} alt="" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full scale-150 object-cover opacity-60 blur-[80px] saturate-150" />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/30 to-black/70" />
      <Equalizer active={p.live} className="pointer-events-none absolute inset-x-0 bottom-0 h-[38%] opacity-30" />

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
          <div className="mt-5">
            {p.song && !p.resolving ? (
              <iframe
                key={p.song.id}
                src={embedUrl(p.song.id)}
                title={`${p.song.name} on Apple Music`}
                allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write"
                sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
                className="h-[175px] w-full overflow-hidden rounded-xl border-0"
              />
            ) : (
              <div className="flex h-[175px] items-center justify-center rounded-xl bg-black/25 text-[15px] text-white/70">
                {p.resolving ? "Finding on Apple Music…" : "Pick a song from Spotify"}
              </div>
            )}
            <p className="mt-2 text-center text-[13px] text-white/70">
              Tap Play in the Apple Music player. Only hearing a preview? Tap Sign In in it.
            </p>
            <div className="mt-2 flex items-center justify-center gap-10">
              <button className="wm-icon h-14 w-14" onClick={p.controls.prev} disabled={!p.follow && p.index <= 0} aria-label="Previous">
                <PrevIcon className="h-8 w-8" />
              </button>
              <button className="wm-icon h-14 w-14" onClick={p.controls.next} disabled={!p.follow && p.index + 1 >= p.queue.length} aria-label="Next">
                <NextIcon className="h-8 w-8" />
              </button>
            </div>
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
            <div className="mt-3 flex items-center justify-center gap-10">
              <button className="wm-icon h-14 w-14" onClick={p.controls.prev} disabled={!p.track || !!p.locked} aria-label="Previous">
                <PrevIcon className="h-9 w-9" />
              </button>
              <button className="wm-icon h-20 w-20" onClick={p.controls.toggle} disabled={(!p.track && !p.queue.length) || !!p.locked} aria-label={p.playing ? "Pause" : "Play"}>
                {p.playing ? <PauseIcon className="h-12 w-12" /> : <PlayIcon className="h-12 w-12" />}
              </button>
              <button className="wm-icon h-14 w-14" onClick={p.controls.next} disabled={(!p.follow && p.index + 1 >= p.queue.length) || !!p.locked} aria-label="Next">
                <NextIcon className="h-9 w-9" />
              </button>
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
