"use client";

import { useState } from "react";
import { ChevronRight, PhoneIcon, SpotifyLogo } from "./Icons";
import { Art, PlaylistPage, useList, type OnPlay, type RowState } from "./Library";
import type { Playlist, Track } from "@/lib/client/types";
import { getPlaylists, getRecentTracks } from "@/lib/client/spotifyApi";

export type PhoneState = { connected: boolean; title: string | null; artist: string | null };
export type SpotifyNow = { name: string; artist: string; isPlaying: boolean } | null;

export default function HomeView({
  onPlay,
  row,
  follow,
  onFollow,
  spotifyNow,
  phone,
  onPhoneSync,
  account,
}: {
  onPlay: OnPlay;
  row: RowState;
  follow: boolean;
  onFollow: (on: boolean) => void;
  spotifyNow: SpotifyNow;
  phone: PhoneState;
  onPhoneSync: () => void;
  account: React.ReactNode;
}) {
  const [open, setOpen] = useState<Playlist | null>(null);
  const [recent] = useList<Track>(() => getRecentTracks(), "home-recent");
  const [playlists] = useList<Playlist>((o) => getPlaylists(o), "home-playlists");

  if (open) return <PlaylistPage playlist={open} back="Home" onBack={() => setOpen(null)} onPlay={onPlay} row={row} />;

  // Recently played often repeats a song; show each once.
  const seen = new Set<string>();
  const recentUnique = recent.items.filter((t) => !seen.has(t.id) && seen.add(t.id));

  return (
    <div className="wm-page">
      <div className="mt-10 flex items-end justify-between">
        <h1 className="wm-title">Home</h1>
        {account}
      </div>

      {/* The bridge: Spotify picks, Apple Music plays. */}
      <div className="mt-3 overflow-hidden rounded-2xl bg-surface">
        <div className="flex items-center gap-3 p-4">
          <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black">
            <SpotifyLogo className="h-7 w-7 text-spotify" />
            {follow && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-surface bg-apple" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[17px] font-semibold">Follow Spotify</div>
            <div className="truncate text-[15px] text-label2">
              {!follow
                ? "Off. Songs you pick here play instead."
                : spotifyNow
                  ? `${spotifyNow.isPlaying ? "Now" : "Paused"}: ${spotifyNow.name} · ${spotifyNow.artist}`
                  : "Play anything on Spotify to hear it here."}
            </div>
          </div>
          <Switch on={follow} onChange={onFollow} label="Follow Spotify" />
        </div>
        <svg viewBox="0 0 400 24" preserveAspectRatio="none" className="block h-6 w-full" aria-hidden>
          <defs>
            <linearGradient id="wm-bridge" x1="0" x2="1">
              <stop offset="0" stopColor="#1ed760" />
              <stop offset="1" stopColor="#fa2d48" />
            </linearGradient>
          </defs>
          <path
            d="M0 12 C 25 0, 50 0, 75 12 S 125 24, 150 12 S 200 0, 225 12 S 275 24, 300 12 S 350 0, 400 12"
            fill="none"
            stroke="url(#wm-bridge)"
            strokeWidth="2.5"
            className={follow ? "wm-wave" : "opacity-30"}
          />
        </svg>
      </div>

      <button onClick={onPhoneSync} className="mt-3 flex w-full items-center gap-3 rounded-2xl bg-surface p-4 text-left active:bg-surface2">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${phone.connected ? "bg-apple" : "bg-surface2"}`}>
          <PhoneIcon className="h-6 w-6" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-semibold">{phone.connected ? "iPhone Connected" : "iPhone Sync"}</span>
          <span className="block truncate text-[15px] text-label2">
            {phone.connected
              ? phone.title
                ? `In Apple Music: ${phone.title}${phone.artist ? ` · ${phone.artist}` : ""}`
                : "Songs you pick play in Apple Music on it."
              : "Play in the Apple Music app on your iPhone."}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-label3" />
      </button>

      <Shelf title="Recently Played" loading={recent.loading} error={recent.error}>
        {recentUnique.slice(0, 20).map((t, i) => (
          <button
            key={t.id}
            onClick={() => onPlay(recentUnique, i, "Recently Played")}
            className="w-[42vw] max-w-[170px] shrink-0 snap-start text-left active:opacity-60"
          >
            <span className="relative block" data-track-art={t.id}>
              <Art src={t.artwork} className="aspect-square w-full rounded-lg shadow-art" />
            </span>
            <span className={`mt-2 block truncate text-[15px] ${t.id === row.currentId ? "text-apple" : ""}`}>{t.name}</span>
            <span className="block truncate text-[13px] text-label2">{t.artists.join(", ")}</span>
          </button>
        ))}
      </Shelf>

      <Shelf title="Your Playlists" loading={playlists.loading} error={playlists.error}>
        {playlists.items.slice(0, 20).map((p) => (
          <button key={p.id} onClick={() => setOpen(p)} className="w-[42vw] max-w-[170px] shrink-0 snap-start text-left active:opacity-60">
            <Art src={p.image} className="aspect-square w-full rounded-lg shadow-art" />
            <span className="mt-2 block truncate text-[15px]">{p.name}</span>
            <span className="block truncate text-[13px] text-label2">{p.owner}</span>
          </button>
        ))}
      </Shelf>
    </div>
  );
}

function Shelf({ title, loading, error, children }: { title: string; loading: boolean; error?: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="wm-h2">{title}</h2>
      <div className="no-scrollbar -mx-4 mt-3 flex snap-x gap-4 overflow-x-auto scroll-px-4 px-4">
        {children}
        {loading && Array.from({ length: 3 }, (_, i) => <div key={i} className="aspect-square w-[42vw] max-w-[170px] shrink-0 animate-pulse rounded-lg bg-surface" />)}
      </div>
      {error && <p className="mt-2 text-[15px] text-label2">{error}</p>}
    </section>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors ${on ? "bg-[#34c759]" : "bg-surface2"}`}
    >
      <span className={`absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow transition-[left] ${on ? "left-[22px]" : "left-[2px]"}`} />
    </button>
  );
}
