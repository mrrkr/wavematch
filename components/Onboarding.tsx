"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { AlertIcon, AppleMusicLogo, CheckIcon, Spinner, SpotifyLogo } from "./Icons";
import { verifySpotifyPremium } from "@/lib/client/premium";
import { checkAppleAccess, getMusicKit } from "@/lib/client/musickit";
import { embedUrl, searchItunes } from "@/lib/client/itunes";

// Premium gates are off unless NEXT_PUBLIC_REQUIRE_PREMIUM=true is set in Vercel.
const REQUIRE_PREMIUM = process.env.NEXT_PUBLIC_REQUIRE_PREMIUM === "true";

export type ConnectedUser = { id: string; name: string; image: string | null };

type SpotifyPhase = "loading" | "disconnected" | "checking" | "ok" | "not_premium" | "unknown" | "error" | "blocked";
type ApplePhase = "idle" | "working" | "ok" | "no_sub" | "error";

const URL_ERRORS: Record<string, string> = {
  spotify_denied: "Spotify access was cancelled. Connect again to continue.",
  state_mismatch: "That sign-in link expired. Please try connecting Spotify again.",
  spotify_token: "Spotify sign-in failed. Please try again.",
  spotify_client: "Spotify rejected the app's client ID. Check SPOTIFY_CLIENT_ID in Vercel, then redeploy.",
  spotify_env: "SPOTIFY_CLIENT_ID is missing in Vercel. Add it, then redeploy.",
  phone_secret: "iPhone sync needs SPOTIFY_CLIENT_SECRET in Vercel. Add it, redeploy, then tap iPhone sync again.",
};

export default function Onboarding({
  onReady,
  onSignOut,
}: {
  onReady: (music: any, user: ConnectedUser) => void;
  onSignOut: () => void;
}) {
  const [sp, setSp] = useState<{ phase: SpotifyPhase; user?: ConnectedUser; msg?: string }>({ phase: "loading" });
  const [am, setAm] = useState<{ phase: ApplePhase; msg?: string; previewOnly?: boolean; free?: boolean }>({ phase: "idle" });
  const musicRef = useRef<any>(null);
  const root = useRef<HTMLDivElement>(null);
  const autoTried = useRef(false);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from("[data-anim]", { y: 24, opacity: 0, duration: 0.9, stagger: 0.12, ease: "expo.out" });
    }, root);
    return () => ctx.revert();
  }, []);

  // 1) Spotify session + Premium check
  useEffect(() => {
    const err = new URLSearchParams(window.location.search).get("error");
    if (err) window.history.replaceState(null, "", "/");
    (async () => {
      try {
        const r = await fetch("/api/spotify/status", { cache: "no-store" });
        const s = await r.json();
        if (!s.connected && s.signedIn) return setSp({ phase: "blocked", msg: explainSpotifyError(s.status, s.error) });
        if (!s.connected) return setSp({ phase: "disconnected", msg: err ? URL_ERRORS[err] : undefined });
        if (!REQUIRE_PREMIUM) return setSp({ phase: "ok", user: s.user });
        setSp({ phase: "checking", user: s.user });
        const result = await verifySpotifyPremium(s.product);
        setSp({
          phase: result === "premium" ? "ok" : result === "not_premium" ? "not_premium" : "unknown",
          user: s.user,
        });
      } catch (e: any) {
        setSp({ phase: "error", msg: e?.message || "Couldn't reach Spotify." });
      }
    })();
  }, []);

  const verifyApple = useCallback(async (interactive: boolean) => {
    setAm({ phase: "working" });
    try {
      const probe = await fetch("/api/apple/developer-token", { cache: "no-store" });
      if (probe.status === 501) {
        musicRef.current = null;
        return setAm({ phase: "ok", free: true });
      }
      const music = await getMusicKit();
      musicRef.current = music;
      if (!music.isAuthorized) {
        if (!interactive) return setAm({ phase: "idle" });
        await music.authorize();
      }
      const access = await checkAppleAccess(music);
      if (access === "subscriber") setAm({ phase: "ok" });
      else if (access === "no_subscription") setAm(REQUIRE_PREMIUM ? { phase: "no_sub" } : { phase: "ok", previewOnly: true });
      else setAm({ phase: "idle", msg: interactive ? "Apple Music sign-in was cancelled." : undefined });
    } catch (e: any) {
      setAm({ phase: "error", msg: e?.message || "Apple Music sign-in failed." });
    }
  }, []);

  // 2) If the user already authorized Apple Music on this browser, re-check silently.
  useEffect(() => {
    if ((sp.phase === "ok" || !REQUIRE_PREMIUM) && !autoTried.current) {
      autoTried.current = true;
      verifyApple(false);
    }
  }, [sp.phase, verifyApple]);

  // 3) Both verified → open the player
  useEffect(() => {
    if (sp.phase === "ok" && am.phase === "ok" && sp.user && (musicRef.current || am.free)) {
      const t = setTimeout(() => {
        gsap.to(root.current, {
          opacity: 0,
          scale: 0.97,
          filter: "blur(8px)",
          duration: 0.5,
          ease: "power2.in",
          onComplete: () => onReady(musicRef.current, sp.user!),
        });
      }, 650);
      return () => clearTimeout(t);
    }
  }, [sp, am.phase, am.free, onReady]);

  const spotifyDone = sp.phase === "ok";

  return (
    <main ref={root} className="relative mx-auto flex min-h-screen max-w-5xl flex-col items-center justify-center px-4 py-16 sm:px-6">
      {sp.user && (
        <div className="glass absolute right-4 top-4 flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm sm:right-6">
          {sp.user.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={sp.user.image} alt="" className="h-7 w-7 rounded-full object-cover" />
          ) : (
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-spotify text-xs font-semibold text-black">
              {sp.user.name[0]?.toUpperCase()}
            </span>
          )}
          <SpotifyLogo className="h-4 w-4 text-spotify" />
          <span className="max-w-[12rem] truncate text-white/85">{sp.user.name}</span>
        </div>
      )}
      <div data-anim className="mb-12 text-center">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-spotify/80 via-[#6d4aff]/70 to-apple/80 shadow-glow">
          <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round">
            <path d="M2 12c2.5-5 5-5 7.5 0s5 5 7.5 0 3.5-3 5-1.5" />
          </svg>
        </div>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">WaveMatch</h1>
        <p className="mx-auto mt-4 max-w-md text-base text-white/60 sm:text-lg">
          Pick music in Spotify. Hear it on Apple Music.{REQUIRE_PREMIUM ? " Requires Premium on both." : ""}
        </p>
      </div>

      <div className="grid w-full grid-cols-1 gap-5 md:grid-cols-2 [&>*]:min-w-0">
        {/* Step 1 */}
        <div data-anim>
        <section className={`glass h-full p-6 sm:p-8 ${spotifyDone ? "shadow-glowGreen" : ""}`}>
          <StepHeader n={1} title={REQUIRE_PREMIUM ? "Spotify Premium" : "Spotify"} icon={<SpotifyLogo className="h-6 w-6 text-spotify" />} done={spotifyDone} />
          <p className="mb-6 text-sm text-white/55">Your library, playlists and listening history. Used to choose what plays.</p>

          {sp.phase === "loading" && <Status spinner text="Checking your session…" />}
          {sp.phase === "checking" && <Status spinner text={`Hi ${sp.user?.name}. Verifying Premium…`} />}
          {sp.phase === "ok" && <Status ok text={`Connected as ${sp.user?.name}${REQUIRE_PREMIUM ? " · Premium" : ""}`} />}
          {sp.phase === "not_premium" && (
            <Blocked
              title="Spotify Premium required"
              text={`${sp.user?.name}'s account is on Spotify Free. WaveMatch only works with Spotify Premium.`}
              action={<button className="btn-ghost" onClick={onSignOut}>Use another account</button>}
            />
          )}
          {sp.phase === "unknown" && (
            <Blocked
              title="Couldn't verify Premium"
              text="Spotify didn't confirm your plan. Use a desktop browser (Chrome, Edge, Firefox or Safari) with protected media enabled, then retry."
              action={<button className="btn-ghost" onClick={() => window.location.reload()}>Retry</button>}
            />
          )}
          {sp.phase === "blocked" && (
            <Blocked
              title="Spotify blocked this login"
              text={sp.msg || "Spotify refused the request."}
              action={<button className="btn-ghost" onClick={onSignOut}>Try again</button>}
            />
          )}
          {(sp.phase === "disconnected" || sp.phase === "error") && (
            <>
              {sp.msg && <p className="mb-4 text-sm text-apple">{sp.msg}</p>}
              <a href="/api/auth/spotify/login" className="btn bg-spotify text-black hover:brightness-110">
                <SpotifyLogo /> Connect Spotify
              </a>
            </>
          )}
        </section>
        </div>

        {/* Step 2 */}
        <div data-anim>
        <section
          className={`glass h-full p-6 transition-opacity sm:p-8 ${spotifyDone || !REQUIRE_PREMIUM ? "" : "pointer-events-none opacity-40"} ${am.phase === "ok" ? "shadow-glow" : ""}`}
        >
          <StepHeader n={2} title="Apple Music" icon={<AppleMusicLogo className="h-6 w-6 text-apple" />} done={am.phase === "ok"} />
          <p className="mb-6 text-sm text-white/55">The playback engine. Every track you pick is matched and played here.</p>

          {am.phase === "working" && <Status spinner text="Connecting to Apple Music…" />}
          {am.phase === "ok" && (
            <>
              <Status
                ok
                text={
                  am.free
                    ? "Free Apple Music player ready, no setup needed"
                    : am.previewOnly
                      ? "Apple Music connected (no subscription found, 30-second previews only)"
                      : "Apple Music connected"
                }
              />
              {am.free ? <AppleEmbedTest /> : <AppleTest music={musicRef.current} />}
            </>
          )}
          {am.phase === "no_sub" && (
            <Blocked
              title="Apple Music subscription required"
              text="This Apple ID doesn't have an active Apple Music subscription. WaveMatch needs one to play full tracks."
              action={
                <button
                  className="btn-ghost"
                  onClick={async () => {
                    await musicRef.current?.unauthorize();
                    setAm({ phase: "idle" });
                  }}
                >
                  Use another Apple ID
                </button>
              }
            />
          )}
          {(am.phase === "idle" || am.phase === "error") && (
            <>
              {am.msg && <p className="mb-4 text-sm text-apple">{am.msg}</p>}
              <button
                disabled={REQUIRE_PREMIUM && !spotifyDone}
                onClick={() => verifyApple(true)}
                className="btn bg-gradient-to-r from-apple to-[#fb5c74] text-white hover:brightness-110"
              >
                <AppleMusicLogo /> Connect Apple Music
              </button>
            </>
          )}
        </section>
        </div>
      </div>

      {sp.user && (
        <button data-anim onClick={onSignOut} className="mt-10 text-xs text-white/40 underline-offset-4 hover:text-white/70 hover:underline">
          Sign out
        </button>
      )}
    </main>
  );
}

/** Free mode: find a song with Apple's free search and load it in the Apple Music embed player. */
function AppleEmbedTest() {
  const [term, setTerm] = useState("Blinding Lights The Weeknd");
  const [state, setState] = useState<{ busy?: boolean; id?: string; text?: string; error?: boolean }>({});

  async function run() {
    setState({ busy: true });
    try {
      const results = await searchItunes(term, 10);
      // Prefer the original over remixes/live versions unless the search asks for one.
      const variant = /remix|live|acoustic|version|edit/i;
      const song = (variant.test(term) ? null : results.find((r) => !variant.test(r.name))) ?? results[0];
      if (!song) return setState({ text: "No song found on Apple Music for that search.", error: true });
      setState({ id: song.id, text: `Found on Apple Music: ${song.name} by ${song.artist}` });
    } catch (e: any) {
      setState({ text: e?.message || "Apple search failed.", error: true });
    }
  }

  return (
    <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-white/45">Play a song on Apple Music</div>
      <div className="flex gap-2">
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && run()}
          className="min-w-0 flex-1 rounded-full border border-white/10 bg-black/30 px-4 py-2 text-sm outline-none focus:border-white/30"
          aria-label="Song to find on Apple Music"
        />
        <button onClick={run} disabled={state.busy} className="btn bg-white px-4 py-2 text-black">
          {state.busy ? <Spinner /> : "Find"}
        </button>
      </div>
      {state.text && <p className={`mt-3 text-sm ${state.error ? "text-apple" : "text-white/75"}`}>{state.text}</p>}
      {state.id && (
        <>
          <iframe
            key={state.id}
            src={embedUrl(state.id)}
            title="Apple Music test player"
            allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write"
            sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
            className="mt-3 h-[175px] w-full overflow-hidden rounded-2xl border-0"
          />
          <p className="mt-2 text-sm text-white/70">
            Hearing only a short preview? Click <b className="text-white">Sign In</b> at the top right of the Apple player and sign in with
            the Apple ID that has your Apple Music subscription. After that, songs play in full.
          </p>
        </>
      )}
    </div>
  );
}

/** Quick standalone check that Apple Music search + playback work, without Spotify. */
function AppleTest({ music }: { music: any }) {
  const [term, setTerm] = useState("Blinding Lights The Weeknd");
  const [state, setState] = useState<{ busy?: boolean; text?: string; error?: boolean }>({});
  const [playing, setPlaying] = useState(false);

  async function run() {
    if (!music) return;
    setState({ busy: true });
    try {
      const sf = music.storefrontId || "us";
      const r = await music.api.music(`/v1/catalog/${sf}/search`, { term, types: "songs", limit: 1 });
      const song = r?.data?.results?.songs?.data?.[0];
      if (!song) return setState({ text: "No song found on Apple Music for that search.", error: true });
      await music.setQueue({ song: song.id, startPlaying: true });
      await music.play().catch(() => {});
      setPlaying(true);
      setState({ text: `Playing on Apple Music: ${song.attributes.name} by ${song.attributes.artistName}` });
    } catch (e: any) {
      setState({ text: `Apple Music error: ${e?.message || e?.errorCode || "playback failed"}`, error: true });
    }
  }

  return (
    <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-white/45">Test Apple Music</div>
      <div className="flex gap-2">
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && run()}
          className="min-w-0 flex-1 rounded-full border border-white/10 bg-black/30 px-4 py-2 text-sm outline-none focus:border-white/30"
          aria-label="Song to test"
        />
        <button onClick={run} disabled={state.busy} className="btn bg-white px-4 py-2 text-black">
          {state.busy ? <Spinner /> : "Play"}
        </button>
        {playing && (
          <button
            onClick={() => {
              music.pause();
              setPlaying(false);
            }}
            className="btn-ghost px-4 py-2"
          >
            Stop
          </button>
        )}
      </div>
      {state.text && <p className={`mt-3 text-sm ${state.error ? "text-apple" : "text-white/75"}`}>{state.text}</p>}
    </div>
  );
}

function explainSpotifyError(status: number, message: string): string {
  if (/premium subscription required for the owner/i.test(message)) {
    return "The Spotify account that owns this app (in the Spotify Developer Dashboard) doesn't have Premium. Spotify blocks every login until the app owner has Premium. After upgrading it can take a few hours to start working.";
  }
  if (status === 403) {
    return "This Spotify account isn't on the app's allowed list. Add its name and email under User Management in the Spotify Developer Dashboard, then try again.";
  }
  return message || `Spotify returned an error (${status}).`;
}

function StepHeader({ n, title, icon, done }: { n: number; title: string; icon: React.ReactNode; done: boolean }) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/5">{icon}</span>
      <div className="flex-1">
        <div className="text-[11px] font-medium uppercase tracking-[0.2em] text-white/40">Step {n}</div>
        <h2 className="text-lg font-semibold">{title}</h2>
      </div>
      {done && (
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-black">
          <CheckIcon className="h-4 w-4" />
        </span>
      )}
    </div>
  );
}

function Status({ text, spinner, ok }: { text: string; spinner?: boolean; ok?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 text-sm text-white/80">
      {spinner && <Spinner />}
      {ok && <CheckIcon className="h-4 w-4 text-spotify" />}
      {text}
    </div>
  );
}

function Blocked({ title, text, action }: { title: string; text: string; action: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-apple/30 bg-apple/10 p-4">
      <div className="mb-1 flex items-center gap-2 font-semibold text-white">
        <AlertIcon className="h-4 w-4 text-apple" /> {title}
      </div>
      <p className="mb-4 text-sm text-white/70">{text}</p>
      {action}
    </div>
  );
}
