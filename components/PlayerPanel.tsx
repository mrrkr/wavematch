"use client";

import { AlertIcon, AppleMusicLogo, NextIcon, PauseIcon, PlayIcon, PrevIcon, Spinner, VolumeIcon } from "./Icons";
import { Art, fmt } from "./Library";
import type { AppleSong, MatchState, Track } from "@/lib/client/types";
import { appleMusicUrl, embedUrl } from "@/lib/client/itunes";

type Controls = {
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (s: number) => void;
  volume: (v: number) => void;
  jump: (i: number) => void;
};

export default function PlayerPanel({
  track,
  song,
  source,
  resolving,
  playing,
  time,
  volume,
  locked,
  queue,
  index,
  matches,
  controls,
  embed = false,
}: {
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
  embed?: boolean;
}) {
  const art = song?.artwork || track?.artwork || null;
  const pct = time.dur ? (time.cur / time.dur) * 100 : 0;
  const upNext = queue.slice(index + 1, index + 31);

  return (
    <section className="glass-strong relative flex h-full min-h-0 flex-col overflow-hidden">
      {/* Blurred artwork glow behind the glass */}
      {art && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={art} alt="" aria-hidden className="pointer-events-none absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-30 blur-3xl" />
      )}

      <div className="flex items-center gap-2 border-b border-white/5 px-5 pb-3 pt-5">
        <AppleMusicLogo className="h-5 w-5 text-apple" />
        <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-white/60">Apple Music player</h2>
        {source && <span className="ml-auto truncate text-xs text-white/40">Playing from {source}</span>}
      </div>

      <div className="flex flex-col items-center px-6 pb-4 pt-6 sm:flex-row sm:items-end sm:gap-6 lg:flex-col lg:items-center xl:flex-row xl:items-end">
        <div id="wm-now-art" className="relative aspect-square w-56 shrink-0 overflow-hidden rounded-3xl shadow-glow sm:w-48 lg:w-60 xl:w-52 2xl:w-64">
          <Art src={art} className="h-full w-full" />
          {resolving && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/50 text-xs text-white/80 backdrop-blur-sm">
              <Spinner className="h-6 w-6" /> Finding on Apple Music…
            </div>
          )}
        </div>

        <div className="mt-5 w-full min-w-0 text-center sm:mt-0 sm:text-left lg:mt-5 lg:text-center xl:mt-0 xl:text-left">
          {track ? (
            <>
              <div className="truncate text-2xl font-semibold tracking-tight">{song?.name || track.name}</div>
              <div className="truncate text-white/60">{song?.artist || track.artists.join(", ")}</div>
              <div className="truncate text-sm text-white/40">{song?.album || track.album}</div>
              {song && !resolving && (
                <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-white/60">
                  <span className="h-1.5 w-1.5 rounded-full bg-apple" />
                  {song.via === "isrc" ? "Exact match by ISRC" : "Matched by title & artist"}
                </span>
              )}
              {song && !resolving && (
                <a
                  href={appleMusicUrl(song.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ml-2 mt-3 inline-flex items-center gap-1.5 rounded-full bg-apple px-3 py-1 text-[11px] font-semibold text-white hover:brightness-110"
                >
                  Open in Apple Music app ↗
                </a>
              )}
            </>
          ) : (
            <>
              <div className="text-2xl font-semibold tracking-tight">Nothing playing</div>
              <div className="text-white/50">Pick a song or playlist from your Spotify library.</div>
            </>
          )}
        </div>
      </div>

      {locked && (
        <div className="mx-6 mb-3 flex gap-2 rounded-2xl border border-apple/30 bg-apple/10 p-3 text-sm text-white/80">
          <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-apple" /> {locked}
        </div>
      )}

      {embed && (
        <div className="px-6 pb-4">
          {song && !resolving ? (
            <>
              <iframe
                key={song.id}
                src={embedUrl(song.id)}
                title={`${song.name} on Apple Music`}
                allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write"
                sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
                className="h-[175px] w-full overflow-hidden rounded-2xl border-0"
              />
              <p className="mt-2 text-xs text-white/45">
                Tap Play in the Apple Music player. Only hearing a preview? Click Sign In at its top right with your Apple Music Apple ID.
              </p>
            </>
          ) : (
            <div className="flex h-[175px] items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03] text-sm text-white/40">
              {resolving ? "Finding on Apple Music…" : "Pick a song from Spotify"}
            </div>
          )}
          <div className="mt-3 flex items-center justify-center gap-3">
            <button className="icon-btn h-12 w-12" onClick={controls.prev} disabled={index <= 0} aria-label="Previous">
              <PrevIcon className="h-6 w-6" />
            </button>
            <button className="icon-btn h-12 w-12" onClick={controls.next} disabled={index + 1 >= queue.length} aria-label="Next">
              <NextIcon className="h-6 w-6" />
            </button>
          </div>
        </div>
      )}

      {!embed && (
      <>
      {/* Progress */}
      <div className="px-6">
        <input
          type="range"
          className="wm-range w-full"
          min={0}
          max={time.dur || 0}
          step={0.5}
          value={Math.min(time.cur, time.dur || 0)}
          style={{ ["--p" as any]: `${pct}%` }}
          onChange={(e) => controls.seek(Number(e.target.value))}
          disabled={!song || !!locked}
          aria-label="Seek"
        />
        <div className="mt-1 flex justify-between text-[11px] tabular-nums text-white/40">
          <span>{fmt(time.cur)}</span>
          <span>-{fmt(Math.max(time.dur - time.cur, 0))}</span>
        </div>
      </div>

      {/* Transport + volume */}
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 px-6 pb-4 pt-1">
        <div className="flex items-center gap-3">
          <button className="icon-btn h-12 w-12" onClick={controls.prev} disabled={!track || !!locked} aria-label="Previous">
            <PrevIcon className="h-6 w-6" />
          </button>
          <button
            className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-black shadow-[0_0_40px_rgba(255,255,255,0.25)] transition hover:scale-105 active:scale-95 disabled:opacity-30"
            onClick={controls.toggle}
            disabled={(!track && !queue.length) || !!locked}
            aria-label={playing ? "Pause" : "Play"}
          >
            {playing ? <PauseIcon className="h-7 w-7" /> : <PlayIcon className="ml-1 h-7 w-7" />}
          </button>
          <button className="icon-btn h-12 w-12" onClick={controls.next} disabled={index + 1 >= queue.length || !!locked} aria-label="Next">
            <NextIcon className="h-6 w-6" />
          </button>
        </div>
        <div className="flex w-44 items-center gap-2 text-white/60">
          <button className="icon-btn h-8 w-8" onClick={() => controls.volume(volume > 0 ? 0 : 0.8)} aria-label="Mute">
            <VolumeIcon className="h-5 w-5" muted={volume === 0} />
          </button>
          <input
            type="range"
            className="wm-range flex-1"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            style={{ ["--p" as any]: `${volume * 100}%` }}
            onChange={(e) => controls.volume(Number(e.target.value))}
            aria-label="Volume"
          />
        </div>
      </div>

      </>
      )}

      {/* Queue */}
      <div className="flex min-h-0 flex-1 flex-col border-t border-white/5">
        <div className="px-6 pb-2 pt-4 text-xs font-semibold uppercase tracking-[0.18em] text-white/40">Up next</div>
        <ul className="max-h-72 min-h-0 flex-1 overflow-y-auto px-3 pb-4 scroll-soft lg:max-h-none">
          {upNext.length === 0 && <li className="px-3 py-4 text-sm text-white/35">Your queue is empty.</li>}
          {upNext.map((t, k) => {
            const i = index + 1 + k;
            const m = matches[t.id];
            return (
              <li key={`${t.id}-${i}`}>
                <button
                  onClick={() => controls.jump(i)}
                  disabled={!!locked}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-white/[0.06]"
                >
                  <Art src={t.artwork} className="h-9 w-9 rounded-md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{t.name}</span>
                    <span className="block truncate text-xs text-white/45">{t.artists.join(", ")}</span>
                  </span>
                  {m === "matched" && <span className="h-1.5 w-1.5 rounded-full bg-apple" title="Ready on Apple Music" />}
                  {m === "missing" && (
                    <span className="text-apple" title="Not on Apple Music, will be skipped">
                      <AlertIcon className="h-4 w-4" />
                    </span>
                  )}
                  {m === "pending" && <Spinner className="h-3.5 w-3.5 text-white/40" />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
