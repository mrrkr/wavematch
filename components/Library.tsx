"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { AlertIcon, BackIcon, PlayIcon, Spinner, SpotifyLogo } from "./Icons";
import type { MatchState, Playlist, Track } from "@/lib/client/types";
import {
  SpotifyError,
  getLikedTracks,
  getPlaylistTracks,
  getPlaylists,
  getRecentTracks,
  searchTracks,
  type Page,
} from "@/lib/client/spotifyApi";

type Tab = "search" | "playlists" | "recent" | "liked";
const TABS: { id: Tab; label: string }[] = [
  { id: "search", label: "Search" },
  { id: "playlists", label: "Playlists" },
  { id: "recent", label: "Recently played" },
  { id: "liked", label: "Liked songs" },
];

type ListState<T> = { items: T[]; next: number | null; loading: boolean; error?: string };
const empty = <T,>(): ListState<T> => ({ items: [], next: 0, loading: false });

function useList<T>(fetcher: (offset: number) => Promise<Page<T>>, key: string) {
  const [s, setS] = useState<ListState<T>>(empty);
  const busy = useRef(false);
  const currentKey = useRef(key);
  currentKey.current = key;
  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const startedFor = key;
    setS((p) => ({ ...p, loading: true, error: undefined }));
    try {
      const page = await fetcher(s.next ?? 0);
      // A newer search replaced this one while it was loading.
      if (currentKey.current !== startedFor) return;
      setS((p) => ({ items: [...p.items, ...page.items], next: page.next, loading: false }));
    } catch (e: any) {
      if (currentKey.current !== startedFor) return;
      const msg =
        e instanceof SpotifyError && e.status === 403
          ? "Spotify only lets apps open playlists you own or collaborate on. Followed and Spotify-made playlists can't be read."
          : e?.message || "Couldn't load from Spotify.";
      setS((p) => ({ ...p, loading: false, next: null, error: msg }));
    } finally {
      busy.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.next, key]);
  useEffect(() => {
    busy.current = false;
    setS(empty());
  }, [key]);
  return [s, load] as const;
}

export default function Library({
  onPlay,
  currentId,
  matches,
  playing,
}: {
  onPlay: (tracks: Track[], index: number, label: string) => void;
  currentId: string | null;
  matches: Record<string, MatchState>;
  playing: boolean;
}) {
  const [tab, setTab] = useState<Tab>("playlists");
  const [open, setOpen] = useState<Playlist | null>(null);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const body = useRef<HTMLDivElement>(null);

  // Search as you type, with a short pause so we don't hit Spotify on every key.
  useEffect(() => {
    const t = setTimeout(() => setQuery(draft.trim()), 400);
    return () => clearTimeout(t);
  }, [draft]);

  const [playlists, loadPlaylists] = useList<Playlist>((o) => getPlaylists(o), "playlists");
  const [recent, loadRecent] = useList<Track>(() => getRecentTracks(), "recent");
  const [liked, loadLiked] = useList<Track>((o) => getLikedTracks(o), "liked");
  const [plTracks, loadPlTracks] = useList<Track>((o) => getPlaylistTracks(open!.id, o), open?.id ?? "none");
  const [found, loadFound] = useList<Track>((o) => searchTracks(query, o), `search:${query}`);

  const active = open
    ? plTracks
    : tab === "search"
      ? found
      : tab === "playlists"
        ? playlists
        : tab === "recent"
          ? recent
          : liked;
  const loadActive = open
    ? loadPlTracks
    : tab === "search"
      ? loadFound
      : tab === "playlists"
        ? loadPlaylists
        : tab === "recent"
          ? loadRecent
          : loadLiked;
  const searchIdle = !open && tab === "search" && !query;

  // First page for each view
  useEffect(() => {
    if (searchIdle) return;
    if (active.items.length === 0 && active.next === 0 && !active.loading && !active.error) loadActive();
  }, [active, loadActive, searchIdle]);

  useEffect(() => {
    if (!body.current) return;
    body.current.scrollTop = 0;
    gsap.fromTo(body.current, { opacity: 0, x: open ? 24 : -12 }, { opacity: 1, x: 0, duration: 0.5, ease: "expo.out" });
  }, [tab, open]);

  const label = open ? open.name : tab === "search" ? `Search: ${query}` : TABS.find((t) => t.id === tab)!.label;

  return (
    <section className="glass flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex items-center gap-2 border-b border-white/5 px-5 pb-3 pt-5">
        <SpotifyLogo className="h-5 w-5 text-spotify" />
        <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-white/60">Spotify library</h2>
      </div>

      {open ? (
        <div className="flex items-center gap-3 px-4 py-3">
          <button className="icon-btn h-9 w-9" onClick={() => setOpen(null)} aria-label="Back to playlists">
            <BackIcon />
          </button>
          <Art src={open.image} className="h-12 w-12 rounded-lg" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{open.name}</div>
            <div className="truncate text-xs text-white/50">{open.owner}</div>
          </div>
          <button
            className="btn bg-spotify px-4 py-2 text-black hover:brightness-110"
            disabled={!plTracks.items.length}
            onClick={() => onPlay(plTracks.items, 0, open.name)}
          >
            <PlayIcon className="h-4 w-4" /> Play
          </button>
        </div>
      ) : (
        <div className="flex gap-1.5 overflow-x-auto px-4 py-3 scroll-soft">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`whitespace-nowrap rounded-full px-4 py-1.5 text-sm transition ${
                tab === t.id ? "bg-white text-black" : "bg-white/5 text-white/70 hover:bg-white/10"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {!open && tab === "search" && (
        <div className="px-4 pb-2">
          <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/30 px-4 py-2 focus-within:border-white/30">
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-white/50" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && setQuery(draft.trim())}
              placeholder="Search songs or artists on Spotify"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/35"
              aria-label="Search Spotify"
            />
            {draft && (
              <button onClick={() => setDraft("")} className="text-xs text-white/50 hover:text-white" aria-label="Clear search">
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      <div ref={body} className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 scroll-soft">
        {!open && tab === "playlists" ? (
          <div className="grid grid-cols-2 gap-3 p-2 sm:grid-cols-3">
            {playlists.items.map((p) => (
              <button
                key={p.id}
                onClick={() => setOpen(p)}
                className="group rounded-2xl p-2 text-left transition hover:bg-white/[0.06]"
              >
                <Art src={p.image} className="aspect-square w-full rounded-xl shadow-lg transition group-hover:scale-[1.02]" />
                <div className="mt-2 truncate text-sm font-medium">{p.name}</div>
                <div className="truncate text-xs text-white/45">
                  {p.owner}
                  {p.total != null ? ` · ${p.total} songs` : ""}
                </div>
              </button>
            ))}
          </div>
        ) : (
          <ul className="space-y-0.5">
            {(active.items as Track[]).map((t, i) => (
              <TrackRow
                key={`${t.id}-${i}`}
                track={t}
                n={i + 1}
                current={t.id === currentId}
                playing={playing}
                match={matches[t.id]}
                onClick={() => onPlay(active.items as Track[], i, label)}
              />
            ))}
          </ul>
        )}

        {active.loading && (
          <div className="flex justify-center py-6 text-white/50">
            <Spinner className="h-5 w-5" />
          </div>
        )}
        {active.error && (
          <div className="mx-3 my-4 flex gap-2 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-white/70">
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-apple" /> {active.error}
          </div>
        )}
        {searchIdle && <p className="py-10 text-center text-sm text-white/40">Type a song or artist to search Spotify.</p>}
        {!searchIdle && !active.loading && !active.error && active.next === null && active.items.length === 0 && (
          <p className="py-10 text-center text-sm text-white/40">{tab === "search" && !open ? "No songs found." : "Nothing here yet."}</p>
        )}
        {!active.loading && !!active.next && (
          <div className="flex justify-center py-4">
            <button className="btn-ghost" onClick={loadActive}>
              Load more
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function TrackRow({
  track,
  n,
  current,
  playing,
  match,
  onClick,
}: {
  track: Track;
  n: number;
  current: boolean;
  playing: boolean;
  match?: MatchState;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        onClick={onClick}
        className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${
          current ? "bg-white/[0.09]" : "hover:bg-white/[0.05]"
        }`}
      >
        <span className="w-6 text-right text-xs tabular-nums text-white/35">
          {current && playing ? <Bars /> : n}
        </span>
        <span className="relative" data-track-art={track.id}>
          <Art src={track.artwork} className="h-11 w-11 rounded-md" />
          <span className="absolute inset-0 flex items-center justify-center rounded-md bg-black/50 opacity-0 transition group-hover:opacity-100">
            <PlayIcon className="h-4 w-4" />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-sm font-medium ${current ? "text-spotify" : ""}`}>{track.name}</span>
          <span className="block truncate text-xs text-white/50">{track.artists.join(", ")}</span>
        </span>
        {match === "missing" && (
          <span title="Not available on Apple Music" className="text-apple">
            <AlertIcon className="h-4 w-4" />
          </span>
        )}
        {match === "pending" && <Spinner className="h-3.5 w-3.5 text-white/40" />}
        <span className="hidden w-10 text-right text-xs tabular-nums text-white/40 sm:block">{fmt(track.durationMs / 1000)}</span>
      </button>
    </li>
  );
}

export function Art({ src, className = "" }: { src: string | null; className?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" className={`bg-white/5 object-cover ${className}`} />
  ) : (
    <div className={`bg-gradient-to-br from-white/10 to-white/[0.02] ${className}`} />
  );
}

function Bars() {
  return (
    <span className="inline-flex h-3 items-end gap-[2px]">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-[3px] rounded-sm bg-spotify"
          style={{ animation: `wm-bar .9s ${i * 0.15}s ease-in-out infinite alternate` }}
        />
      ))}
      <style>{`@keyframes wm-bar{from{height:3px}to{height:12px}}`}</style>
    </span>
  );
}

export const fmt = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};
