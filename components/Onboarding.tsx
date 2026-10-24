"use client";

import { useEffect, useState } from "react";
import Credit from "./Credit";
import Halftone from "./Halftone";
import { AlertIcon, AppleMusicLogo, LockIcon, PhoneIcon, SparklesIcon, Spinner, SpotifyLogo } from "./Icons";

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
export default function Onboarding({
  onReady,
  onGuest,
  startGuest,
  onSignOut,
}: {
  onReady: (user: ConnectedUser) => void;
  /** This browser already chose guest mode. */
  onGuest: () => void;
  /** "Continue as Guest": resolves false if it couldn't start. */
  startGuest: () => Promise<boolean>;
  onSignOut: () => void;
}) {
  const [state, setState] = useState<{ phase: Phase; msg?: string }>({ phase: "loading" });
  const [guestBusy, setGuestBusy] = useState(false);
  const guest = async () => {
    setGuestBusy(true);
    if (!(await startGuest())) setGuestBusy(false);
  };

  useEffect(() => {
    const err = new URLSearchParams(window.location.search).get("error");
    if (err) window.history.replaceState(null, "", "/");
    (async () => {
      try {
        const s = await fetch("/api/spotify/status", { cache: "no-store" }).then((r) => r.json());
        if (s.connected) return onReady(s.user);
        if (s.guest) return onGuest();
        if (s.signedIn && s.status === 429) return setState({ phase: "busy", msg: waitText(s.retryAfter) });
        if (s.signedIn) return setState({ phase: "blocked", msg: explainSpotifyError(s.status, s.error) });
        setState({ phase: "disconnected", msg: err ? URL_ERRORS[err] : undefined });
      } catch (e: any) {
        setState({ phase: "error", msg: e?.message || "Couldn't reach Spotify." });
      }
    })();
  }, [onReady, onGuest]);

  const blocked = state.phase === "busy" || state.phase === "blocked";

  return (
    <main className="safe-x relative flex min-h-[100dvh] flex-col items-center justify-center pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]">
      <Halftone className="-z-10">
        <div className="wm-onb-bg" />
      </Halftone>
      {/* Keeps the sign-in card readable over the dots. */}
      <div aria-hidden className="wm-onb-veil" />

      <div className="flex w-full max-w-sm flex-col">
        {/* Header: icon, name, one line on what it does */}
        <div className="wm-rise flex flex-col items-center text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icon-192.png"
            alt=""
            className="h-16 w-16 rounded-[16px] sm:h-[88px] sm:w-[88px] sm:rounded-[22px] shadow-[0_0_0_1px_rgba(255,255,255,.08),0_24px_60px_-16px_rgba(250,45,72,.6)]"
          />
          <h1 className="mt-4 text-[34px] font-bold leading-none tracking-[-0.02em] sm:mt-6 sm:text-[40px]">WaveMatch</h1>
          <p className="mt-2.5 max-w-[20rem] text-[17px] leading-snug text-label2">Spotify picks the music. Apple Music plays it.</p>
        </div>

        {/* The bridge */}
        <div className="wm-rise mt-6 flex items-center justify-center gap-3 sm:mt-9" style={{ animationDelay: "80ms" }} aria-hidden>
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.08] ring-1 ring-white/10">
            <SpotifyLogo className="h-7 w-7 text-spotify" />
          </span>
          <svg viewBox="0 0 120 24" className="h-6 w-28">
            <defs>
              <linearGradient id="wm-onb-bridge" x1="0" x2="1">
                <stop offset="0" stopColor="#1ed760" />
                <stop offset="1" stopColor="#fa2d48" />
              </linearGradient>
            </defs>
            <path d="M2 12 C 17 0, 32 0, 47 12 S 77 24, 92 12 S 110 4, 118 12" fill="none" stroke="url(#wm-onb-bridge)" strokeWidth="2.5" strokeLinecap="round" className="wm-wave" />
          </svg>
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-b from-[#fb5c74] to-[#fa233b] shadow-[0_8px_24px_-8px_rgba(250,45,72,.7)]">
            <AppleMusicLogo className="h-6 w-6 text-white" />
          </span>
        </div>

        {/* What happens, like an Apple welcome sheet */}
        {/* Hidden while there's a problem to explain, so the explanation fits on screen. */}
        <ul className={`wm-rise mt-7 space-y-4 sm:mt-10 sm:space-y-5 ${blocked ? "hidden" : ""}`} style={{ animationDelay: "160ms" }}>
          <Feature icon={<SparklesIcon className="h-6 w-6" />} tint="text-spotify" title="Spotify's picks">
            Search, your playlists and Spotify&apos;s algorithm choose what plays next.
          </Feature>
          <Feature icon={<PhoneIcon className="h-6 w-6" />} tint="text-apple" title="Heard in Apple Music">
            The WaveMatch Sync shortcut plays every song in Apple Music on your iPhone.
          </Feature>
          <Feature icon={<LockIcon className="h-6 w-6" />} tint="text-[#0a84ff]" title="Private by design">
            Only Spotify signs in. WaveMatch never sees your passwords.
          </Feature>
        </ul>
      </div>

      {/* Bottom: the one action, or what's wrong and what to do */}
      <div className="wm-rise w-full max-w-sm pt-7" style={{ animationDelay: "240ms" }}>
        {state.phase === "loading" && (
          <div className="flex h-[50px] items-center justify-center text-label2">
            <Spinner className="h-6 w-6" />
          </div>
        )}

        {(state.phase === "disconnected" || state.phase === "error") && (
          <>
            {state.msg && (
              <p className="mb-4 flex items-start gap-2 rounded-2xl bg-white/[0.06] p-3 text-[15px] text-label2 ring-1 ring-white/10">
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-apple" />
                {state.msg}
              </p>
            )}
            <a
              href="/api/auth/spotify/login"
              className="flex h-[52px] w-full items-center justify-center gap-2.5 rounded-[14px] bg-white text-[17px] font-semibold text-black transition active:scale-[0.98] active:opacity-90"
            >
              <SpotifyLogo className="h-6 w-6 text-[#1db954]" /> Continue with Spotify
            </a>
            <GuestButton busy={guestBusy} onClick={guest} />
            <CodeEntry onJoined={onGuest} />
            <p className="mt-3 text-center text-[13px] text-label3">Guest mode needs no sign-in: search songs and play them on your iPhone.</p>
          </>
        )}

        {blocked && (
          <div className="overflow-hidden rounded-[20px] bg-[#1c1c1e]/90 ring-1 ring-white/10">
            <div className="px-5 pb-4 pt-4 text-center">
              <span className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-apple/15">
                <AlertIcon className="h-5 w-5 text-apple" />
              </span>
              <h2 className="mt-2.5 text-[17px] font-semibold">{state.phase === "busy" ? "Spotify needs a short break" : "Spotify blocked this sign-in"}</h2>
              <p className="mt-1 text-[14px] leading-snug text-label2 sm:text-[15px]">
                {state.phase === "busy"
                  ? `Spotify limits how often apps can ask it things, and WaveMatch hit that limit. ${state.msg ?? ""}`
                  : state.msg}
              </p>
            </div>
            {/* Centered, one above the other: the main action, then the way out. */}
            <div className="flex flex-col items-center gap-1 px-5 pb-4">
              <button
                onClick={() => window.location.reload()}
                className="h-[50px] w-full rounded-[14px] bg-white text-[17px] font-semibold text-black transition active:scale-[0.98] active:opacity-90"
              >
                Try Again
              </button>
              <GuestButton busy={guestBusy} onClick={guest} />
              <CodeEntry onJoined={onGuest} />
              <button onClick={onSignOut} className="h-11 w-full rounded-[14px] text-[17px] text-apple transition active:bg-white/10">
                Sign Out
              </button>
            </div>
          </div>
        )}
      </div>
      {/* On a computer, in the corner, on a dark pill so it reads over the dots. */}
      <Credit className="wm-rise mt-10 justify-center sm:absolute sm:bottom-5 sm:right-6 sm:mt-0 sm:rounded-full sm:bg-black/70 sm:py-1 sm:pl-4 sm:pr-1 sm:ring-1 sm:ring-white/10 sm:backdrop-blur-md" />
    </main>
  );
}

/** "Have a code?": joins a guest session started on another device (same iPhone, same songs). */
export function CodeEntry({ onJoined, label = "Have a code? Connect to it" }: { onJoined: () => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const join = async (value: string) => {
    if (!/^[0-9A-Z]{4}$/.test(value) || busy) return;
    setBusy(true);
    setErr("");
    const res = await fetch("/api/guest/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: value }) }).catch(() => null);
    const d = await res?.json().catch(() => null);
    setBusy(false);
    if (res?.ok) return onJoined();
    setErr(d?.error || "Couldn't connect. Try again.");
  };
  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="mt-1 h-11 w-full rounded-[14px] text-[15px] text-label2 transition active:bg-white/10">
        {label}
      </button>
    );
  return (
    <div className="mt-3 w-full">
      <label className="block text-center text-[13px] text-label2" htmlFor="wm-code">
        Enter the 4-character code shown on your other device
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id="wm-code"
          autoFocus
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          maxLength={4}
          value={code}
          onChange={(e) => {
            const v = e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 4);
            setCode(v);
            if (v.length === 4) join(v);
          }}
          placeholder="K7QM"
          className="h-[50px] min-w-0 flex-1 rounded-[14px] bg-white/[0.08] text-center text-[24px] font-semibold tracking-[0.5em] outline-none ring-1 ring-white/10 placeholder:text-white/20 focus:ring-white/30"
        />
        <button
          onClick={() => join(code)}
          disabled={code.length !== 4 || busy}
          className="flex h-[50px] w-24 items-center justify-center rounded-[14px] bg-white text-[17px] font-semibold text-black disabled:opacity-40"
        >
          {busy ? <Spinner className="h-5 w-5" /> : "Connect"}
        </button>
      </div>
      {err && <p className="mt-2 text-center text-[14px] text-apple">{err}</p>}
    </div>
  );
}

function GuestButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="mt-2 flex h-[50px] w-full items-center justify-center gap-2 rounded-[14px] bg-white/[0.12] text-[17px] font-semibold text-white transition active:scale-[0.98] active:bg-white/20 disabled:opacity-60"
    >
      {busy ? <Spinner className="h-5 w-5" /> : null}
      Continue as Guest
    </button>
  );
}

function Feature({ icon, tint, title, children }: { icon: React.ReactNode; tint: string; title: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-4">
      <span className={`mt-0.5 shrink-0 ${tint}`}>{icon}</span>
      <span>
        <span className="block text-[15px] font-semibold">{title}</span>
        <span className="block text-[14px] leading-snug text-label2 sm:text-[15px]">{children}</span>
      </span>
    </li>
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
  if (status === 403 && (!message || /not registered|developer dashboard|user management/i.test(message))) {
    return "This Spotify account isn't on the app's allowed list. Add its name and email under User Management in the Spotify Developer Dashboard, then try again.";
  }
  if (status === 403) return `Spotify refused this sign-in. Spotify's words: "${message}"`;
  return message || `Spotify returned an error (${status}).`;
}
