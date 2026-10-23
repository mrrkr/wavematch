"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { AlertIcon, BackIcon, ChevronRight, ClockIcon, HeartIcon, PlayIcon, PlaylistIcon, SearchIcon, ShuffleIcon, Spinner } from "./Icons";
import type { Playlist, Track } from "@/lib/client/types";
import { guestPlayed, guestSearch } from "@/lib/client/guestApi";
import {
  SpotifyError,
  getLikedTracks,
  getPlaylistTracks,
  getPlaylists,
  getRecentTracks,
  searchTracks,
  type Page,
} from "@/lib/client/spotifyApi";

/** Play `tracks[index]` on Spotify. `context` plays a whole playlist from there; `single` plays just
 *  that song so Spotify's autoplay continues with songs like it. */
export type PlayOptions = { context?: string; single?: boolean };
export type OnPlay = (tracks: Track[], index: number, label: string, opts?: PlayOptions) => void;
export type RowState = { currentId: string | null; playing: boolean };

type ListState<T> = { items: T[]; next: number | null; loading: boolean; error?: string };
const empty = <T,>(): ListState<T> => ({ items: [], next: 0, loading: false });

/** A paged Spotify list. Loads its first page on its own unless `idle`. */
export function useList<T>(fetcher: (offset: number) => Promise<Page<T>>, key: string, idle = false) {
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
      const offset = s.next ?? 0;
      const page = await fetcher(offset);
      // A newer search replaced this one while it was loading.
      if (currentKey.current !== startedFor) return;
      // The first page replaces (a repeated first load must not duplicate rows).
      setS((p) => ({ items: offset === 0 ? page.items : [...p.items, ...page.items], next: page.next, loading: false }));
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
  useEffect(() => {
    if (!idle && s.items.length === 0 && s.next === 0 && !s.loading && !s.error) load();
  }, [s, load, idle]);
  return [s, load] as const;
}

/* ───────────────────────── Library tab ───────────────────────── */

export type LibraryPage = "playlists" | "liked" | "recent" | Playlist;

export const LibraryView = memo(function LibraryView({
  onPlay,
  row,
  openRequest,
}: {
  onPlay: OnPlay;
  row: RowState;
  /** A page picked in the desktop sidebar. */
  openRequest?: { page: LibraryPage; n: number } | null;
}) {
  const [stack, setStack] = useState<LibraryPage[]>([]);
  useEffect(() => {
    if (openRequest) setStack([openRequest.page]);
  }, [openRequest]);
  const page = stack[stack.length - 1];
  const push = (p: LibraryPage) => setStack((s) => [...s, p]);
  const pop = () => setStack((s) => s.slice(0, -1));
  const [playlists, loadPlaylists] = useList<Playlist>((o) => getPlaylists(o), "playlists");

  if (page === "liked") return <TrackPage title="Liked Songs" back="Library" onBack={pop} fetcher={getLikedTracks} listKey="liked" onPlay={onPlay} row={row} />;
  if (page === "recent")
    return (
      <TrackPage
        title="Recently Played"
        back="Library"
        onBack={pop}
        fetcher={() => getRecentTracks()}
        listKey="recent"
        onPlay={(t, i, l) => onPlay(t, i, l, { single: true })}
        row={row}
      />
    );
  if (page === "playlists")
    return (
      <div className="wm-page">
        <NavBack label="Library" onClick={pop} />
        <h1 className="wm-title">Playlists</h1>
        <PlaylistGrid list={playlists} load={loadPlaylists} onOpen={push} />
      </div>
    );
  if (page) return <PlaylistPage playlist={page} back={stack.length > 1 ? "Playlists" : "Library"} onBack={pop} onPlay={onPlay} row={row} />;

  return (
    <div className="wm-page">
      <h1 className="wm-title mt-10">Library</h1>
      <ul className="mt-2">
        {(
          [
            ["playlists", "Playlists", PlaylistIcon],
            ["liked", "Liked Songs", HeartIcon],
            ["recent", "Recently Played", ClockIcon],
          ] as const
        ).map(([id, label, Icon]) => (
          <li key={id}>
            <button onClick={() => push(id)} className="wm-row flex w-full items-center gap-4 py-3 text-left">
              <Icon className="h-6 w-6 shrink-0 text-apple" />
              <span className="wm-sep flex flex-1 items-center py-1 text-[19px]">
                {label}
                <ChevronRight className="ml-auto h-4 w-4 text-label3" />
              </span>
            </button>
          </li>
        ))}
      </ul>
      <h2 className="wm-h2 mt-8">Your Playlists</h2>
      <PlaylistGrid list={playlists} load={loadPlaylists} onOpen={push} />
    </div>
  );
});

function PlaylistGrid({ list, load, onOpen }: { list: ListState<Playlist>; load: () => void; onOpen: (p: Playlist) => void }) {
  return (
    <>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {list.items.map((p) => (
          <button key={p.id} onClick={() => onOpen(p)} className="min-w-0 text-left transition active:opacity-60">
            <Art src={p.image} className="aspect-square w-full rounded-lg shadow-art" />
            <div className="mt-2 truncate text-[15px]">{p.name}</div>
            <div className="truncate text-[13px] text-label2">{p.owner}</div>
          </button>
        ))}
      </div>
      <ListFooter list={list} load={load} />
    </>
  );
}

export function PlaylistPage({
  playlist,
  back,
  onBack,
  onPlay,
  row,
}: {
  playlist: Playlist;
  back: string;
  onBack: () => void;
  onPlay: OnPlay;
  row: RowState;
}) {
  const [tracks, load] = useList<Track>((o) => getPlaylistTracks(playlist.id, o), playlist.id);
  const context = `spotify:playlist:${playlist.id}`;
  return (
    <div className="wm-page">
      <NavBack label={back} onClick={onBack} />
      <div className="mt-2 flex flex-col items-center text-center">
        <Art src={playlist.image} className="aspect-square w-[min(64vw,240px)] rounded-xl shadow-art" />
        <h1 className="mt-5 text-[22px] font-bold leading-tight">{playlist.name}</h1>
        <p className="text-[17px] text-apple">{playlist.owner}</p>
        <div className="mt-4 grid w-full max-w-sm grid-cols-2 gap-3">
          <button className="wm-pill" disabled={!tracks.items.length} onClick={() => onPlay(tracks.items, 0, playlist.name, { context })}>
            <PlayIcon className="h-4 w-4" /> Play
          </button>
          <button
            className="wm-pill"
            disabled={!tracks.items.length}
            onClick={() => {
              const s = [...tracks.items].sort(() => Math.random() - 0.5);
              onPlay(s, 0, playlist.name);
            }}
          >
            <ShuffleIcon className="h-4 w-4" />
            Shuffle
          </button>
        </div>
      </div>
      <TrackList list={tracks} load={load} label={playlist.name} onPlay={onPlay} row={row} context={context} className="mt-6" />
    </div>
  );
}

function TrackPage({
  title,
  back,
  onBack,
  fetcher,
  listKey,
  onPlay,
  row,
}: {
  title: string;
  back: string;
  onBack: () => void;
  fetcher: (o: number) => Promise<Page<Track>>;
  listKey: string;
  onPlay: OnPlay;
  row: RowState;
}) {
  const [list, load] = useList<Track>(fetcher, listKey);
  return (
    <div className="wm-page">
      <NavBack label={back} onClick={onBack} />
      <h1 className="wm-title">{title}</h1>
      <TrackList list={list} load={load} label={title} onPlay={onPlay} row={row} className="mt-2" />
    </div>
  );
}

/* ───────────────────────── Search tab ───────────────────────── */

const RECENT_KEY = "wm_recent_searches";
const readRecent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").slice(0, 8);
  } catch {
    return [];
  }
};

export const SearchView = memo(function SearchView({ onPlay, row, guest = false }: { onPlay: OnPlay; row: RowState; guest?: boolean }) {
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  useEffect(() => setRecentSearches(readRecent()), []);
  const remember = (q: string) => {
    const next = [q, ...readRecent().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
    setRecentSearches(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {}
  };
  const clearRecent = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_KEY);
    } catch {}
  };

  // Search as you type, with a short pause so we don't hit Spotify on every key.
  useEffect(() => {
    const t = setTimeout(() => setQuery(draft.trim()), 350);
    return () => clearTimeout(t);
  }, [draft]);

  // A guest searches without a Spotify sign-in (Spotify's catalog, or Apple's when Spotify is busy).
  const [found, load] = useList<Track>((o) => (guest ? guestSearch(query, o) : searchTracks(query, o)), `search:${guest}:${query}`, !query);
  // Shown before you type, like Spotify: what you actually played on Spotify lately
  // (a guest: what you played here).
  const [recent, loadRecent] = useList<Track>(
    async () => (guest ? { items: guestPlayed(), next: null } : getRecentTracks()),
    `search-recent:${guest}`,
  );
  // A song from search plays on its own, so Spotify's autoplay continues with songs like it.
  const playFound: OnPlay = (tracks, i, label) => {
    remember(query);
    onPlay(tracks, i, label, { single: true });
  };

  return (
    <div className="wm-page">
      <h1 className="wm-title mt-10">Search</h1>
      {/* See-through, so the light rays show behind it; results blur as they scroll under. */}
      <div className="sticky top-0 z-10 -mx-4 bg-black/25 px-4 pb-4 pt-[max(.5rem,env(safe-area-inset-top))] backdrop-blur-xl [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">
        <label className="flex h-11 items-center gap-2 rounded-xl bg-fill px-3">
          <SearchIcon className="h-[18px] w-[18px] shrink-0 text-label2" />
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setQuery(draft.trim());
                (e.target as HTMLInputElement).blur();
              }
            }}
            type="search"
            enterKeyHint="search"
            placeholder="What do you want to listen to?"
            className="min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-label2"
            aria-label={guest ? "Search songs" : "Search Spotify"}
          />
          {draft && (
            <button onClick={() => setDraft("")} aria-label="Clear search" className="flex h-7 w-7 items-center justify-center">
              <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-label3 text-[11px] font-bold text-black">✕</span>
            </button>
          )}
        </label>
      </div>
      {query ? (
        <TrackList list={found} load={load} label={`Search: ${query}`} onPlay={playFound} row={row} empty="No songs found. Try another spelling." />
      ) : (
        <>
          {recentSearches.length > 0 && (
            <section className="mt-2">
              <div className="flex items-baseline justify-between">
                <h2 className="wm-h2">Recent Searches</h2>
                <button onClick={clearRecent} className="text-[15px] text-apple">
                  Clear
                </button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {recentSearches.map((q) => (
                  <button key={q} onClick={() => setDraft(q)} className="rounded-full bg-surface px-3.5 py-2 text-[15px] active:bg-surface2">
                    {q}
                  </button>
                ))}
              </div>
            </section>
          )}
          <h2 className="wm-h2 mt-7">{guest ? "Played Here" : "Recently Played on Spotify"}</h2>
          <TrackList
            list={recent}
            load={loadRecent}
            label="Recently Played"
            onPlay={(t, i, l) => onPlay(t, i, l, { single: true })}
            row={row}
            className="mt-2"
            empty={guest ? "Songs you play show up here." : undefined}
          />
        </>
      )}
    </div>
  );
});

/* ───────────────────────── Shared pieces ───────────────────────── */

export function TrackList({
  list,
  load,
  label,
  onPlay,
  row,
  className = "",
  empty = "Nothing here yet.",
  limit,
  context,
}: {
  list: ListState<Track>;
  load: () => void;
  label: string;
  onPlay: OnPlay;
  row: RowState;
  /** Spotify playlist the songs belong to, so it plays on from the tapped song. */
  context?: string;
  className?: string;
  empty?: string;
  limit?: number;
}) {
  const items = limit ? list.items.slice(0, limit) : list.items;
  return (
    <div className={className}>
      <ul>
        {items.map((t, i) => (
          <TrackRow
            key={`${t.id}-${i}`}
            track={t}
            current={t.id === row.currentId}
            playing={row.playing}
            onClick={() => onPlay(list.items, i, label, context ? { context } : undefined)}
          />
        ))}
      </ul>
      {!limit && <ListFooter list={list} load={load} empty={empty} />}
      {limit && list.loading && <Loading />}
      {limit && list.error && <ErrorNote text={list.error} />}
    </div>
  );
}

/** Loading, errors, empty state, and loading the next page when it scrolls into view. */
function ListFooter<T>({ list, load, empty = "Nothing here yet." }: { list: ListState<T>; load: () => void; empty?: string }) {
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !list.next || list.loading) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && load(), { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [list.next, list.loading, load]);
  return (
    <>
      {list.loading && <Loading />}
      {list.error && <ErrorNote text={list.error} />}
      {!list.loading && !list.error && list.next === null && list.items.length === 0 && (
        <p className="py-12 text-center text-[15px] text-label2">{empty}</p>
      )}
      <div ref={sentinel} />
    </>
  );
}

const Loading = () => (
  <div className="flex justify-center py-6 text-label2">
    <Spinner className="h-5 w-5" />
  </div>
);

const ErrorNote = ({ text }: { text: string }) => (
  <div className="my-4 flex gap-2 rounded-xl bg-surface p-4 text-[15px] text-label2">
    <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-apple" /> {text}
  </div>
);

export function NavBack({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="-ml-2 flex h-11 items-center pr-3 text-[17px] text-apple active:opacity-50">
      <BackIcon className="h-6 w-6" />
      {label}
    </button>
  );
}

function TrackRow({
  track,
  current,
  playing,
  onClick,
}: {
  track: Track;
  current: boolean;
  playing: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button onClick={onClick} className="wm-row flex w-full items-center gap-3 text-left">
        <span className="relative shrink-0 py-1.5" data-track-art={track.id}>
          <Art src={track.artwork} className="h-12 w-12 rounded-md" />
          {current && (
            <span className="absolute inset-y-1.5 inset-x-0 flex items-center justify-center rounded-md bg-black/45">
              {playing ? <Bars /> : <PlayIcon className="h-4 w-4" />}
            </span>
          )}
        </span>
        <span className="wm-sep flex min-w-0 flex-1 items-center gap-2 self-stretch">
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-[16px] ${current ? "text-apple" : ""}`}>{track.name}</span>
            <span className="block truncate text-[14px] text-label2">{track.artists.join(", ")}</span>
          </span>
        </span>
      </button>
    </li>
  );
}

export function Art({ src, className = "" }: { src: string | null; className?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" className={`bg-surface object-cover ${className}`} />
  ) : (
    <div className={`flex items-center justify-center bg-gradient-to-br from-surface2 to-surface text-label3 ${className}`}>
      <svg viewBox="0 0 24 24" className="h-1/3 w-1/3" fill="currentColor">
        <path d="M18.5 3.1 9.3 5a1 1 0 0 0-.8 1v9.4a3 3 0 1 0 1.8 2.75V9.6l7.4-1.5v5.3a3 3 0 1 0 1.8 2.75V4.08a1 1 0 0 0-1-.98Z" />
      </svg>
    </div>
  );
}

export function Bars() {
  return (
    <span className="inline-flex h-3.5 items-end gap-[2px]" aria-label="Playing">
      {[0, 1, 2].map((i) => (
        <span key={i} className="h-full w-[3px] origin-bottom rounded-sm bg-current" style={{ animation: `wm-bar .9s ${i * 0.15}s ease-in-out infinite alternate` }} />
      ))}
    </span>
  );
}

export const fmt = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};
