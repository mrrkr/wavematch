"use client";

import { useEffect, useState } from "react";
import { AppleMusicLogo, CheckIcon, Spinner } from "./Icons";

// "Set up iPhone sync": gives the WaveMatch Sync shortcut its own Spotify grant, copies that
// key to the clipboard (the shortcut picks it up on first run) and opens the one-tap install.

const isIOS = () =>
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export default function PhoneSync({ onClose }: { onClose: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<"connect" | "install" | "installed">("connect");
  const [ios, setIos] = useState(true);

  useEffect(() => {
    setIos(isIOS());
    const url = new URL(window.location.href);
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

  async function install() {
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
    } catch {}
    setStep("installed");
    const file = `${window.location.origin}/api/shortcut`;
    window.location.href = `shortcuts://import-shortcut?url=${encodeURIComponent(file)}&name=${encodeURIComponent("WaveMatch Sync")}`;
  }

  async function copyAgain() {
    if (key) await navigator.clipboard.writeText(key).catch(() => {});
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="glass-strong w-full max-w-md rounded-3xl p-6" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center gap-3">
          <AppleMusicLogo className="h-9 w-9" />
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
            <ol className="mb-5 space-y-2 text-sm text-white/70">
              <li className="flex gap-2">
                <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-spotify" /> Spotify connected for this iPhone.
              </li>
              <li>Tap Install, then <b>Add Shortcut</b>. Your sync key is copied for you; the shortcut saves it on its first run.</li>
              <li>
                Run <b>WaveMatch Sync</b> from the Shortcuts app (or say &ldquo;Hey Siri, WaveMatch Sync&rdquo;). Allow it to
                reach {typeof window !== "undefined" ? window.location.host : "WaveMatch"} and Apple Music when asked.
              </li>
            </ol>
            <button onClick={install} className="btn w-full justify-center bg-apple py-3 text-sm text-white">
              {step === "installed" ? "Install again" : "Install WaveMatch Sync"}
            </button>
            {step === "installed" && (
              <div className="mt-3 space-y-2 text-center text-xs text-white/50">
                <p>
                  Shortcuts didn&apos;t open?{" "}
                  <a href="/api/shortcut" className="underline">
                    Download the shortcut file
                  </a>{" "}
                  and open it.
                </p>
                <p>
                  First run says it isn&apos;t linked?{" "}
                  <button onClick={copyAgain} className="underline">
                    Copy my key again
                  </button>
                  , then run it.
                </p>
              </div>
            )}
          </>
        )}

        <button onClick={onClose} className="btn-ghost mt-4 w-full justify-center py-2 text-xs">
          Close
        </button>
      </div>
    </div>
  );
}
