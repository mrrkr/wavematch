"use client";

import { useEffect, useState } from "react";
import { AlertIcon, Spinner, SpotifyLogo } from "./Icons";

export type ConnectedUser = { id: string; name: string; image: string | null };

type Phase = "loading" | "disconnected" | "error" | "blocked" | "busy";

const URL_ERRORS: Record<string, string> = {
  spotify_denied: "Spotify access was cancelled. Connect again to continue.",
  state_mismatch: "That sign-in link expired. Please try connecting Spotify again.",
  spotify_token: "Spotify sign-in failed. Please try again.",
  spotify_client: "Spotify rejected the app's client ID. Check SPOTIFY_CLIENT_ID in Vercel, then redeploy.",
  spotify_env: "SPOTIFY_CLIENT_ID is missing in Vercel. Add it, then redeploy.",
  phone_secret: "iPhone sync needs SPOTIFY_CLIENT_SECRET in Vercel. Add it, redeploy, then tap iPhone sync again.",
};

// The only sign-in is Spotify. Apple Music needs no login here: the WaveMatch Sync shortcut
// plays songs in the Apple Music app on the iPhone, which is already signed in.
export default function Onboarding({ onReady, onSignOut }: { onReady: (user: ConnectedUser) => void; onSignOut: () => void }) {
  const [state, setState] = useState<{ phase: Phase; msg?: string }>({ phase: "loading" });

  useEffect(() => {
    const err = new URLSearchParams(window.location.search).get("error");
    if (err) window.history.replaceState(null, "", "/");
    (async () => {
      try {
        const s = await fetch("/api/spotify/status", { cache: "no-store" }).then((r) => r.json());
        if (s.connected) return onReady(s.user);
        if (s.signedIn && s.status === 429) return setState({ phase: "busy", msg: waitText(s.retryAfter) });
        if (s.signedIn) return setState({ phase: "blocked", msg: explainSpotifyError(s.status, s.error) });
        setState({ phase: "disconnected", msg: err ? URL_ERRORS[err] : undefined });
      } catch (e: any) {
        setState({ phase: "error", msg: e?.message || "Couldn't reach Spotify." });
      }
    })();
  }, [onReady]);

  return (
    <main className="safe-x flex min-h-[100dvh] flex-col items-center justify-center pb-[env(safe-area-inset-bottom)] text-center">
      {/* Only the sign-in screen has the moving glow; the app itself stays light. */}
      <div className="aurora" aria-hidden>
        <span />
        <span />
        <span />
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon-192.png" alt="" className="h-24 w-24 rounded-[22px] shadow-[0_20px_50px_-12px_rgba(250,45,72,.5)]" />
      <h1 className="mt-6 text-[34px] font-bold tracking-tight">WaveMatch</h1>
      <p className="mt-2 max-w-xs text-[17px] text-label2">Spotify picks the music. Apple Music on your iPhone plays it.</p>

      <div className="mt-10 w-full max-w-xs">
        {state.phase === "loading" && (
          <div className="flex justify-center text-label2">
            <Spinner className="h-6 w-6" />
          </div>
        )}
        {(state.phase === "disconnected" || state.phase === "error") && (
          <>
            {state.msg && <p className="mb-4 text-[15px] text-apple">{state.msg}</p>}
            <a
              href="/api/auth/spotify/login"
              className="flex h-[50px] w-full items-center justify-center gap-2 rounded-full bg-spotify text-[17px] font-semibold text-black transition active:scale-[0.98]"
            >
              <SpotifyLogo className="h-6 w-6" /> Continue with Spotify
            </a>
            <p className="mt-4 text-[13px] text-label2">
              WaveMatch reads your library and controls your Spotify playback. It never sees your password.
            </p>
          </>
        )}
        {state.phase === "busy" && (
          <div className="rounded-2xl bg-surface p-4 text-left">
            <div className="mb-1 flex items-center gap-2 font-semibold">
              <AlertIcon className="h-4 w-4 text-apple" /> Spotify needs a short break
            </div>
            <p className="mb-4 text-[15px] text-label2">
              Spotify limits how often apps can ask it things, and WaveMatch hit that limit. You&apos;re still signed in. {state.msg}
            </p>
            <button onClick={() => window.location.reload()} className="text-[17px] font-semibold text-apple">
              Try Again
            </button>
          </div>
        )}
        {state.phase === "blocked" && (
          <div className="rounded-2xl bg-surface p-4 text-left">
            <div className="mb-1 flex items-center gap-2 font-semibold">
              <AlertIcon className="h-4 w-4 text-apple" /> Spotify blocked this login
            </div>
            <p className="mb-4 text-[15px] text-label2">{state.msg}</p>
            <button onClick={onSignOut} className="text-[17px] font-semibold text-apple">
              Try Again
            </button>
          </div>
        )}
      </div>
    </main>
  );
}

function waitText(secs?: number): string {
  const s = Number(secs) || 30;
  if (s < 90) return "Try again in a minute.";
  if (s < 3600) return `Try again in about ${Math.ceil(s / 60)} minutes.`;
  return `Spotify says to wait about ${Math.round(s / 3600)} hour${Math.round(s / 3600) === 1 ? "" : "s"}.`;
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
