"use client";

import { memo, useEffect, useState } from "react";
import { ChevronRight, PhoneIcon, SearchIcon, SpotifyLogo } from "./Icons";
import { guestPlayed } from "@/lib/client/guestApi";
import { CodeEntry } from "./Onboarding";
import { Art, PlaylistPage, useList, type OnPlay, type RowState } from "./Library";
import type { Playlist, Track } from "@/lib/client/types";
import { getPlaylists, getRecentTracks, type Device } from "@/lib/client/spotifyApi";

export type PhoneState = { connected: boolean; title: string | null; artist: string | null; device: string | null };

export default memo(function HomeView({
  onPlay,
  row,
  device,
  onDevices,
  phone,
  onPhoneSync,
  account,
}: {
  onPlay: OnPlay;
  row: RowState;
  /** The Spotify device that's playing. */
  device: Device | null;
  onDevices: () => void;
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
      <div className="mt-10 flex items-end justify-between lg:mt-6">
        <h1 className="wm-title">Home</h1>
        {account}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        {/* The bridge: Spotify picks (and plays muted on a computer), Apple Music on the iPhone plays it. */}
        <button onClick={onDevices} className="overflow-hidden rounded-2xl bg-surface text-left active:bg-surface2 lg:hover:bg-surface2">
          <span className="flex items-center gap-3 p-4">
            <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black">
              <SpotifyLogo className="h-7 w-7 text-spotify" />
              {device && <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-surface bg-spotify" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[17px] font-semibold">Spotify</span>
              <span className="block truncate text-[15px] text-label2">
                {device ? `${row.playing ? "Playing" : "Paused"} on ${device.name}` : "Open Spotify on your computer to start."}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-label3" />
          </span>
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
              className={row.playing ? "wm-wave" : "opacity-30"}
            />
          </svg>
        </button>

        <PhoneCard phone={phone} onPhoneSync={onPhoneSync} idle="Apple Music follows your Spotify." />
      </div>

      <Shelf title="Recently Played" loading={recent.loading} error={recent.error}>
        {recentUnique.slice(0, 20).map((t, i) => (
          <button
            key={t.id}
            // One song on its own: Spotify's algorithm carries on from it.
            onClick={() => onPlay(recentUnique, i, "Recently Played", { single: true })}
            className="w-[42vw] max-w-[170px] shrink-0 snap-start rounded-lg text-left active:opacity-60 lg:p-2 lg:hover:bg-white/[0.06]"
          >
            <Art src={t.artwork} className="aspect-square w-full rounded-lg shadow-art" />
            <span className={`mt-2 block truncate text-[15px] ${t.id === row.currentId ? "text-apple" : ""}`}>{t.name}</span>
            <span className="block truncate text-[13px] text-label2">{t.artists.join(", ")}</span>
          </button>
        ))}
      </Shelf>

      <Shelf title="Your Playlists" loading={playlists.loading} error={playlists.error}>
        {playlists.items.slice(0, 20).map((p) => (
          <button
            key={p.id}
            onClick={() => setOpen(p)}
            className="w-[42vw] max-w-[170px] shrink-0 snap-start rounded-lg text-left active:opacity-60 lg:p-2 lg:hover:bg-white/[0.06]"
          >
            <Art src={p.image} className="aspect-square w-full rounded-lg shadow-art" />
            <span className="mt-2 block truncate text-[15px]">{p.name}</span>
            <span className="block truncate text-[13px] text-label2">{p.owner}</span>
          </button>
        ))}
      </Shelf>
    </div>
  );
});

function PhoneCard({ phone, onPhoneSync, idle }: { phone: PhoneState; onPhoneSync: () => void; idle: string }) {
  return (
    <button onClick={onPhoneSync} className="flex w-full items-center gap-3 rounded-2xl bg-surface p-4 text-left active:bg-surface2 lg:hover:bg-surface2">
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${phone.connected ? "bg-apple" : "bg-surface2"}`}>
        <PhoneIcon className="h-6 w-6" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[17px] font-semibold">{phone.connected ? phone.device || "iPhone Connected" : "iPhone Sync"}</span>
        <span className="block truncate text-[15px] text-label2">
          {phone.connected
            ? phone.title
              ? `In Apple Music: ${phone.title}${phone.artist ? ` · ${phone.artist}` : ""}`
              : idle
            : "Play in the Apple Music app on your iPhone."}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-label3" />
    </button>
  );
}

/** Home in guest mode: no Spotify sign-in, so search is the way in. */
export const GuestHome = memo(function GuestHome({
  onPlay,
  row,
  phone,
  code,
  onPhoneSync,
  onSearch,
  account,
}: {
  onPlay: OnPlay;
  row: RowState;
  phone: PhoneState;
  code: string | null;
  onPhoneSync: () => void;
  onSearch: () => void;
  account: React.ReactNode;
}) {
  const [played, setPlayed] = useState<Track[]>([]);
  // What you played here, freshest whenever Home is shown.
  useEffect(() => setPlayed(guestPlayed()), [row.currentId]);

  return (
    <div className="wm-page">
      <div className="mt-10 flex items-end justify-between lg:mt-6">
        <h1 className="wm-title">Home</h1>
        {account}
      </div>

      <button
        onClick={onSearch}
        className="mt-3 flex h-12 w-full items-center gap-2 rounded-xl bg-fill px-3 text-left text-[17px] text-label2 active:bg-surface2 lg:hover:bg-surface2"
      >
        <SearchIcon className="h-[18px] w-[18px] shrink-0" /> What do you want to listen to?
      </button>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
        <PhoneCard phone={phone} onPhoneSync={onPhoneSync} idle="Ready for your songs." />
        <div className="flex items-center gap-4 rounded-2xl bg-surface p-4">
          <span className="min-w-0 flex-1 text-[15px] text-label2">
            <span className="block text-[17px] font-semibold text-white">Guest mode</span>
            {code ? "Your code. Enter it on another device to control this iPhone from there." : "Search songs and they play in Apple Music on your iPhone."}
          </span>
          {code && <span className="shrink-0 text-[32px] font-bold tracking-[0.18em] tabular-nums">{code}</span>}
        </div>
      </div>

      {/* Already set up the iPhone from another device? Use that device's code here. */}
      <div className="mt-3 rounded-2xl bg-surface px-4 py-2 lg:max-w-md">
        <CodeEntry onJoined={() => window.location.reload()} label="Connect to another device's code" />
      </div>

      {played.length > 0 && (
        <Shelf title="Played Here" loading={false}>
          {played.slice(0, 20).map((t, i) => (
            <button
              key={t.id}
              onClick={() => onPlay(played, i, "Played Here")}
              className="w-[42vw] max-w-[170px] shrink-0 snap-start rounded-lg text-left active:opacity-60 lg:p-2 lg:hover:bg-white/[0.06]"
            >
              <Art src={t.artwork} className="aspect-square w-full rounded-lg shadow-art" />
              <span className={`mt-2 block truncate text-[15px] ${t.id === row.currentId ? "text-apple" : ""}`}>{t.name}</span>
              <span className="block truncate text-[13px] text-label2">{t.artists.join(", ")}</span>
            </button>
          ))}
        </Shelf>
      )}
    </div>
  );
});

function Shelf({ title, loading, error, children }: { title: string; loading: boolean; error?: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="wm-h2">{title}</h2>
      <div className="no-scrollbar -mx-4 mt-3 flex snap-x gap-4 overflow-x-auto scroll-px-4 px-4 lg:gap-1">
        {children}
        {loading && Array.from({ length: 3 }, (_, i) => <div key={i} className="aspect-square w-[42vw] max-w-[170px] shrink-0 animate-pulse rounded-lg bg-surface" />)}
      </div>
      {error && <p className="mt-2 text-[15px] text-label2">{error}</p>}
    </section>
  );
}
