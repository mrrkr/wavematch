"use client";

import { useEffect, useState } from "react";
import { CheckIcon, Spinner } from "./Icons";

// "Set up iPhone sync": gives the WaveMatch Sync shortcut its own Spotify grant, then opens a
// one-tap install of a shortcut that already carries that (encrypted) key.

const isIOS = () =>
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export default function PhoneSync({ onClose }: { onClose: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<"connect" | "install" | "installed">("connect");
  const [ios, setIos] = useState(true);
  const [needsSecret, setNeedsSecret] = useState(false);

  useEffect(() => {
    setIos(isIOS());
    const url = new URL(window.location.href);
    if (url.searchParams.get("error") === "phone_secret") {
      setNeedsSecret(true);
      url.searchParams.delete("error");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
    if (url.searchParams.get("phone") !== "ready") {
      setLoading(false);
      return;
    }
    url.searchParams.delete("phone");
    window.history.replaceState(null, "", url.pathname + url.search);
    fetch("/api/phone/key", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.key) {
          setKey(d.key);
          setStep("install");
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const fileUrl = key ? `/api/shortcut?k=${encodeURIComponent(key)}` : "";

  function install() {
    if (!key) return;
    setStep("installed");
    const file = `${window.location.origin}${fileUrl}`;
    window.location.href = `shortcuts://import-shortcut?url=${encodeURIComponent(file)}&name=${encodeURIComponent("WaveMatch Sync")}`;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div
        className="glass-strong w-full max-w-md rounded-t-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon-192.png" alt="" className="h-12 w-12 rounded-[14px] shadow-glow" />
          <div>
            <h2 className="text-lg font-semibold">iPhone sync</h2>
            <p className="text-sm text-white/60">Spotify picks the song, the Apple Music app on your iPhone plays it.</p>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-6">
            <Spinner className="h-6 w-6" />
          </div>
        ) : step === "connect" ? (
          <>
            {needsSecret && (
              <p className="mb-4 rounded-2xl border border-apple/30 bg-apple/10 p-3 text-sm text-white/80">
                iPhone sync needs <b>SPOTIFY_CLIENT_SECRET</b> in Vercel (Settings → Environment Variables), from your Spotify
                app&apos;s dashboard. Add it, redeploy, then tap Set up iPhone sync again.
              </p>
            )}
            {!ios && (
              <p className="mb-4 rounded-2xl bg-white/5 p-3 text-sm text-white/70">
                Open <b>{typeof window !== "undefined" ? window.location.host : "this site"}</b> in Safari on your iPhone and tap this
                button there. The shortcut installs on the phone that does the setup.
              </p>
            )}
            <ol className="mb-5 space-y-2 text-sm text-white/70">
              <li>1. Approve Spotify once more. This gives the shortcut its own sign-in.</li>
              <li>2. Tap Install. Shortcuts opens and adds WaveMatch Sync.</li>
              <li>3. Run WaveMatch Sync. Whatever plays on Spotify starts in Apple Music.</li>
            </ol>
            <a href="/api/auth/spotify/login?for=phone" className="btn w-full justify-center bg-spotify py-3 text-sm text-black">
              Set up iPhone sync
            </a>
          </>
        ) : (
          <>
            <ol className="mb-5 space-y-3 text-sm text-white/70">
              <li className="flex gap-2">
                <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-spotify" /> Spotify connected for this iPhone.
              </li>
              <li>
                <b className="text-white">1.</b> Tap Install, then <b>Add Shortcut</b>. It&apos;s already linked to your Spotify.
              </li>
              <li>
                <b className="text-white">2.</b> Run WaveMatch Sync (or say &ldquo;Hey Siri, WaveMatch Sync&rdquo;) and allow what it asks.
                Whatever plays on Spotify starts in Apple Music.
              </li>
            </ol>
            <button onClick={install} className="btn w-full justify-center bg-apple py-3 text-sm text-white">
              {step === "installed" ? "Install again" : "Install WaveMatch Sync"}
            </button>
            {step === "installed" && (
              <p className="mt-3 text-center text-xs text-white/50">
                Shortcuts didn&apos;t open?{" "}
                <a href={fileUrl} className="underline">
                  Download the shortcut file
                </a>{" "}
                and open it.
              </p>
            )}
          </>
        )}

        {ios && (
          <p className="mt-4 text-center text-xs text-white/45">
            Tip: in Safari tap Share, then <b>Add to Home Screen</b>, to get WaveMatch as an app.
          </p>
        )}
        <button onClick={onClose} className="btn-ghost mt-4 w-full justify-center py-2 text-xs">
          Close
        </button>
      </div>
    </div>
  );
}
