"use client";

// Prototype (Rick, 2026-10-24): pick a song from Spotify's search, see which Apple Music song
// WaveMatch matched it to, and send that Apple Music song to the iPhone. Also at /PROTO.html.

import { useEffect, useRef, useState } from "react";
import { searchTracks } from "@/lib/client/spotifyApi";
import { appleMusicUrl, searchItunes } from "@/lib/client/itunes";
import { best, normalize, score } from "@/lib/matchCore";
import type { AppleSong, Track } from "@/lib/client/types";
import Credit from "@/components/Credit";

type Me = { state: "loading" } | { state: "signedOut" } | { state: "error"; msg: string } | { state: "in"; name: string };
type Match = { pick: AppleSong | null; candidates: { song: AppleSong; score: number }[] };

const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}`;

/** The same search WaveMatch uses: cleaned-up title and first artist, then the raw title. */
async function matchOnApple(t: Track): Promise<Match> {
  const first = await searchItunes(`${normalize(t.name)} ${normalize(t.artists[0] || "")}`.trim(), 10);
  let pick = best(t, first, 0.62);
  let pool = first;
  if (!pick) {
    const second = await searchItunes(`${t.name} ${t.artists[0] || ""}`.trim(), 10);
    pick = best(t, second, 0.62);
    pool = [...first, ...second.filter((s) => !first.some((f) => f.id === s.id))];
  }
  const candidates = pool
    .map((song) => ({ song, score: score(t, song) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  return { pick, candidates };
}

export default function Proto() {
  const [me, setMe] = useState<Me>({ state: "loading" });
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState("");
  const [picked, setPicked] = useState<Track | null>(null);
  const [match, setMatch] = useState<Match | null>(null);
  const [matching, setMatching] = useState(false);
  const [chosen, setChosen] = useState<AppleSong | null>(null);
  const [phone, setPhone] = useState<{ connected: boolean; device?: string | null; title?: string | null }>({ connected: false });
  const [sent, setSent] = useState("");

  // Signed in with Spotify? If not, off to Spotify's sign-in, which comes back here.
  useEffect(() => {
    fetch("/api/spotify/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d?.connected) setMe({ state: "in", name: d.user?.name ?? "you" });
        else if (d?.signedIn) setMe({ state: "error", msg: d.error || "Spotify didn't answer. Try again in a bit." });
        else {
          setMe({ state: "signedOut" });
          setTimeout(() => (window.location.href = "/api/auth/spotify/login?return=proto"), 1200);
        }
      })
      .catch(() => setMe({ state: "error", msg: "Couldn't reach WaveMatch." }));
  }, []);

  // Is the iPhone's shortcut running?
  useEffect(() => {
    if (me.state !== "in") return;
    let stop = false;
    const tick = async () => {
      const s = await fetch("/api/phone/status", { cache: "no-store" })
        .then((r) => r.json())
        .catch(() => null);
      if (!stop && s) setPhone({ connected: !!s.connected, device: s.device, title: s.title });
      if (!stop) setTimeout(tick, 5000);
    };
    tick();
    return () => {
      stop = true;
    };
  }, [me.state]);

  // Spotify search, a moment after typing stops.
  const seq = useRef(0);
  useEffect(() => {
    if (me.state !== "in" || !q.trim()) return setResults([]);
    const n = ++seq.current;
    const t = setTimeout(async () => {
      setSearching(true);
      setSearchErr("");
      try {
        const page = await searchTracks(q.trim(), 0, 10); // Spotify allows at most 10 per search now
        if (n === seq.current) setResults(page.items);
      } catch (e) {
        if (n === seq.current) setSearchErr((e as Error).message || "Spotify search failed.");
      } finally {
        if (n === seq.current) setSearching(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [q, me.state]);

  async function pick(t: Track) {
    setPicked(t);
    setMatch(null);
    setChosen(null);
    setSent("");
    setMatching(true);
    try {
      const m = await matchOnApple(t);
      setMatch(m);
      setChosen(m.pick);
    } catch {
      setMatch({ pick: null, candidates: [] });
    } finally {
      setMatching(false);
    }
  }

  async function sendToPhone() {
    if (!picked || !chosen) return;
    setSent("Sending…");
    // Apple's exact song for this track, so the iPhone plays exactly this one.
    await fetch("/api/phone/match", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ trackId: picked.id, apple: { id: chosen.id, name: chosen.name, artist: chosen.artist, durationMs: chosen.durationMs } }] }),
    }).catch(() => null);
    const res = await fetch("/api/phone/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ track: picked, queue: [], source: "search" }),
    }).catch(() => null);
    setSent(res?.ok ? (phone.connected ? `Playing on ${phone.device || "your iPhone"} in a few seconds.` : "Sent. It plays as soon as the iPhone shortcut runs.") : "Couldn't send it. Try again.");
  }

  if (me.state !== "in") {
    return (
      <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 px-6 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon-192.png" alt="" className="h-16 w-16 rounded-[16px]" />
        <h1 className="text-[28px] font-bold">WaveMatch prototype</h1>
        {me.state === "loading" && <p className="text-label2">Checking your Spotify sign-in…</p>}
        {me.state === "signedOut" && (
          <>
            <p className="text-label2">Taking you to Spotify to sign in…</p>
            <a href="/api/auth/spotify/login?return=proto" className="rounded-full bg-[#1ed760] px-6 py-3 font-semibold text-black">
              Sign in with Spotify
            </a>
          </>
        )}
        {me.state === "error" && (
          <>
            <p className="max-w-sm text-label2">{me.msg}</p>
            <a href="/api/auth/spotify/login?return=proto" className="rounded-full bg-white px-6 py-3 font-semibold text-black">
              Sign in again
            </a>
          </>
        )}
        <Credit className="mt-8 justify-center" />
      </main>
    );
  }

  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-6xl flex-col px-4 pb-6 pt-[max(1rem,env(safe-area-inset-top))]">
      <header className="flex items-center justify-between py-3">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon-192.png" alt="" className="h-9 w-9 rounded-[9px]" />
          <div>
            <h1 className="text-[20px] font-bold leading-tight">WaveMatch prototype</h1>
            <p className="text-[13px] text-label2">Spotify search → Apple Music match → iPhone</p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-full bg-white/[0.08] px-3 py-1.5 text-[13px]">
          <span className={`h-2 w-2 rounded-full ${phone.connected ? "bg-[#1ed760]" : "bg-white/30"}`} />
          {phone.connected ? phone.device || "iPhone connected" : "iPhone not connected"}
        </div>
      </header>

      <div className="mt-2 grid flex-1 gap-4 md:grid-cols-2">
        {/* Left: Spotify */}
        <section className="flex min-h-0 flex-col rounded-2xl bg-[#121212] p-4">
          <h2 className="flex items-center gap-2 text-[15px] font-bold">
            <span className="h-2.5 w-2.5 rounded-full bg-[#1ed760]" /> Spotify
          </h2>
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search songs on Spotify"
            aria-label="Search songs on Spotify"
            className="mt-3 h-11 rounded-xl bg-white/[0.08] px-4 text-[16px] outline-none ring-1 ring-white/10 placeholder:text-white/35 focus:ring-white/30"
          />
          {searchErr && <p className="mt-2 text-[14px] text-apple">{searchErr}</p>}
          <ul className="scroll-soft mt-3 min-h-0 flex-1 overflow-y-auto md:max-h-[70vh]">
            {searching && !results.length && <li className="p-2 text-[14px] text-label2">Searching…</li>}
            {results.map((t) => (
              <li key={t.id}>
                <button
                  onClick={() => pick(t)}
                  className={`flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-white/[0.07] ${picked?.id === t.id ? "bg-white/[0.1]" : ""}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {t.artwork ? <img src={t.artwork} alt="" className="h-11 w-11 shrink-0 rounded" /> : <span className="h-11 w-11 shrink-0 rounded bg-white/10" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px]">{t.name}</span>
                    <span className="block truncate text-[13px] text-label2">
                      {t.artists.join(", ")} · {t.album}
                    </span>
                  </span>
                  <span className="text-[12px] tabular-nums text-label2">{fmt(t.durationMs)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* Right: Apple Music */}
        <section className="rounded-2xl bg-[#121212] p-4">
          <h2 className="flex items-center gap-2 text-[15px] font-bold">
            <span className="h-2.5 w-2.5 rounded-full bg-apple" /> Apple Music
          </h2>
          {!picked && <p className="mt-6 text-[15px] text-label2">Pick a song on the left. Its Apple Music match shows here.</p>}
          {picked && (
            <div className="mt-3">
              <p className="text-[13px] text-label2">
                From Spotify: <span className="text-white">{picked.name}</span> · {picked.artists.join(", ")} · {fmt(picked.durationMs)}
              </p>
              {matching && <p className="mt-6 text-[15px] text-label2">Searching Apple Music…</p>}
              {match && !chosen && <p className="mt-6 text-[15px] text-apple">No confident match on Apple Music. Pick one below if it&apos;s right.</p>}
              {chosen && (
                <div className="mt-4 flex gap-4 rounded-xl bg-white/[0.05] p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {chosen.artwork ? <img src={chosen.artwork} alt="" className="h-28 w-28 shrink-0 rounded-lg" /> : <span className="h-28 w-28 shrink-0 rounded-lg bg-white/10" />}
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold uppercase tracking-wide text-apple">Will play on iPhone</p>
                    <p className="mt-1 text-[18px] font-bold leading-tight">{chosen.name}</p>
                    <p className="text-[14px] text-label2">{chosen.artist}</p>
                    <p className="text-[13px] text-label2">
                      {chosen.album} · {fmt(chosen.durationMs)}
                    </p>
                    <a href={appleMusicUrl(chosen.id)} target="_blank" rel="noopener noreferrer" className="mt-1 block truncate text-[13px] text-white/60 underline">
                      {appleMusicUrl(chosen.id)}
                    </a>
                  </div>
                </div>
              )}
              {chosen && (
                <button onClick={sendToPhone} className="mt-4 h-12 w-full rounded-full bg-apple text-[16px] font-semibold text-white active:opacity-80">
                  Play on iPhone
                </button>
              )}
              {sent && <p className="mt-2 text-center text-[14px] text-label2">{sent}</p>}
              {match && match.candidates.length > 0 && (
                <>
                  <h3 className="mt-6 text-[13px] font-semibold text-label2">Apple Music results (match score)</h3>
                  <ul className="mt-1">
                    {match.candidates.map(({ song, score: sc }) => (
                      <li key={song.id}>
                        <button
                          onClick={() => setChosen(song)}
                          className={`flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-white/[0.07] ${chosen?.id === song.id ? "bg-white/[0.1]" : ""}`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {song.artwork ? <img src={song.artwork} alt="" className="h-10 w-10 shrink-0 rounded" /> : <span className="h-10 w-10 shrink-0 rounded bg-white/10" />}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px]">{song.name}</span>
                            <span className="block truncate text-[12px] text-label2">
                              {song.artist} · {song.album} · {fmt(song.durationMs)}
                            </span>
                          </span>
                          <span className={`text-[12px] tabular-nums ${sc >= 0.62 ? "text-[#1ed760]" : "text-label2"}`}>{Math.round(sc * 100)}%</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </section>
      </div>
      <Credit className="mt-6 justify-center" />
    </div>
  );
}
