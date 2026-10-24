"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckIcon, PhoneIcon, Spinner } from "./Icons";
import ShortcutQR from "./ShortcutQR";

// "Set up iPhone sync": gives the WaveMatch Sync shortcut its own Spotify grant, then opens a
// download of a signed shortcut that already carries that (encrypted) key. (Shortcuts' own
// import-shortcut link only accepts iCloud links, so the file goes through Safari's downloads.)
// On a computer the same download link is shown as a QR code for the iPhone's camera.

const isIOS = () =>
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export default function PhoneSync({ query, guest = false, onClose }: { query: string; guest?: boolean; onClose: () => void }) {
  const [key, setKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<"connect" | "install">("connect");
  const [ios, setIos] = useState(true);
  const [needsSecret, setNeedsSecret] = useState(false);

  useEffect(() => {
    setIos(isIOS());
    const q = new URLSearchParams(query);
    window.history.replaceState(null, "", "/");
    if (q.get("error") === "phone_secret") setNeedsSecret(true);
    if (q.get("phone") !== "ready") {
      // Still have this tab's key from a recent setup? Go straight to the download.
      let saved: string | null = null;
      try {
        saved = sessionStorage.getItem("wm_phone_key");
      } catch {}
      // A Spotify key and a guest key aren't interchangeable.
      if (saved && saved.startsWith("wmg.") !== guest) saved = null;
      if (saved) {
        setKey(saved);
        setStep("install");
      }
      setLoading(false);
      return;
    }
    fetch("/api/phone/key", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.key) {
          setKey(d.key);
          try {
            sessionStorage.setItem("wm_phone_key", d.key);
          } catch {}
          setStep("install");
        }
      })
      .finally(() => setLoading(false));
  }, [query, guest]);

  // Guest mode: no Spotify approval, the key comes straight from WaveMatch.
  const [guestErr, setGuestErr] = useState("");
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/account/code", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setCode(d?.code ?? null))
      .catch(() => {});
  }, [guest]);
  const [guestBusy, setGuestBusy] = useState(false);
  async function guestKey() {
    setGuestBusy(true);
    setGuestErr("");
    const d = await fetch("/api/guest/key", { method: "POST" })
      .then((r) => r.json())
      .catch(() => null);
    setGuestBusy(false);
    if (!d?.key) return setGuestErr(d?.error || "Couldn't set up iPhone sync. Try again.");
    setKey(d.key);
    try {
      sessionStorage.setItem("wm_phone_key", d.key);
    } catch {}
    setStep("install");
  }

  // The key never goes in a URL: the server swaps it for a download link that expires in 15 minutes.
  const [fileUrl, setFileUrl] = useState("");
  const [fileName, setFileName] = useState("WaveMatch-Sync");
  const linkAt = useRef(0);
  const newLink = useCallback(async (): Promise<string> => {
    const res = await fetch("/api/phone/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok || !d?.url) throw new Error(d?.error || "Couldn't prepare the download. Set up iPhone sync again.");
    linkAt.current = Date.now();
    setFileUrl(d.url);
    if (d.name) setFileName(d.name);
    return d.url;
  }, [key]);
  useEffect(() => {
    if (!key) return;
    newLink().catch((e) => setErr((e as Error).message));
    // Links last 15 minutes; a QR code left on screen gets a new one before that.
    const t = setInterval(() => newLink().catch(() => {}), 10 * 60_000);
    return () => clearInterval(t);
  }, [key, newLink]);
  const fresh = () => fileUrl && Date.now() - linkAt.current < 10 * 60_000;
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  // The iPhone connects (the shortcut starts and checks in): show "Connected" with its name, then
  // close by itself. Checked every 3 seconds while this window is open.
  const [linked, setLinked] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const opened = Date.now();
    let wasConnected: boolean | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const s = await fetch("/api/phone/status", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      if (stopped) return;
      if (s) {
        // A shortcut that started after this window opened, or a phone that wasn't connected before.
        const fresh = s.startedAt && s.startedAt > opened - 3000;
        const newly = s.connected && wasConnected === false;
        if (s.connected && (fresh || newly)) return setLinked(s.device || s.startedOn || "Your iPhone");
        wasConnected ??= !!s.connected;
      }
      timer = setTimeout(check, 3000);
    };
    check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!linked) return;
    const a = setTimeout(() => setLeaving(true), 2600);
    const b = setTimeout(() => close.current(), 3000);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [linked]);

  // A Home Screen app can't download files (it shows a blank page), so hand the download to Safari.
  const [standalone, setStandalone] = useState(false);
  useEffect(() => {
    setStandalone(
      (navigator as Navigator & { standalone?: boolean }).standalone === true ||
        !!window.matchMedia?.("(display-mode: standalone)").matches,
    );
  }, []);

  // Fetch the signed file here (signing takes a few seconds) and save it without leaving the page,
  // so there's never a blank screen to get stuck on.
  async function download() {
    if (!key || busy) return;
    if (standalone && fresh()) {
      window.location.href = `x-safari-${window.location.origin}${fileUrl}`;
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const link = fresh() ? fileUrl : await newLink();
      if (standalone) {
        window.location.href = `x-safari-${window.location.origin}${link}`;
        return;
      }
      const res = await fetch(link, { cache: "no-store" });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        throw new Error(d?.error || `Download failed (${res.status}).`);
      }
      const blob = new Blob([await res.arrayBuffer()], {
        type: "application/octet-stream",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileName}.shortcut`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setDone(true);
    } catch (e) {
      setErr((e as Error).message || "Download failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4 ${leaving ? "wm-fade-out" : ""}`}
      onClick={onClose}
    >
      <div
        className={`glass-strong w-full max-w-md rounded-t-3xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:rounded-3xl ${leaving ? "wm-leave" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        {linked ? (
          <Connected device={linked} />
        ) : (
          <>
            <div className="mb-4 flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icon-192.png" alt="" className="h-12 w-12 rounded-[14px] shadow-glow" />
              <div>
                <h2 className="text-lg font-semibold">iPhone sync</h2>
                <p className="text-sm text-white/60">
                  {guest
                    ? "Songs you pick here play in the Apple Music app on your iPhone."
                    : "Spotify picks the song, the Apple Music app on your iPhone plays it."}
                </p>
              </div>
            </div>

            {code && (
              <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-white/5 p-3">
                <span className="text-sm text-white/70">
                  {guest
                    ? "Your code. The shortcut shows it too. Enter it on another device to control this iPhone from there."
                    : "Your code. The shortcut is named after it and shows it when it starts."}
                </span>
                <span className="shrink-0 text-[28px] font-bold tracking-[0.18em] tabular-nums">{code}</span>
              </div>
            )}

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
                    Setting up from a computer? Go ahead: you&apos;ll get a QR code to scan with your iPhone&apos;s camera, and the shortcut
                    installs on the iPhone.
                  </p>
                )}
                {guest ? (
                  <>
                    <ol className="mb-5 space-y-2 text-sm text-white/70">
                      <li>1. Download the shortcut and add it in Shortcuts.</li>
                      <li>2. Run WaveMatch Sync. Songs you pick here start in Apple Music.</li>
                    </ol>
                    <button
                      onClick={guestKey}
                      disabled={guestBusy}
                      className="btn w-full justify-center bg-apple py-3 text-sm text-white disabled:opacity-70"
                    >
                      {guestBusy ? <Spinner className="h-4 w-4" /> : null} Set up iPhone sync
                    </button>
                    {guestErr && (
                      <p className="mt-3 rounded-2xl border border-apple/30 bg-apple/10 p-3 text-center text-sm text-white/80">
                        {guestErr}
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <ol className="mb-5 space-y-2 text-sm text-white/70">
                      <li>1. Approve Spotify once more. This gives the shortcut its own sign-in.</li>
                      <li>2. Download the shortcut and add it in Shortcuts.</li>
                      <li>3. Run WaveMatch Sync. Whatever plays on Spotify starts in Apple Music.</li>
                    </ol>
                    <a href="/api/auth/spotify/login?for=phone" className="btn w-full justify-center bg-spotify py-3 text-sm text-black">
                      Set up iPhone sync
                    </a>
                  </>
                )}
              </>
            ) : !ios ? (
              <>
                <div className="flex flex-col items-center">
                  {fileUrl ? (
                    <ShortcutQR url={`${window.location.origin}${fileUrl}`} />
                  ) : (
                    <div className="flex h-[232px] w-[232px] items-center justify-center rounded-2xl bg-white/5">
                      <Spinner className="h-6 w-6" />
                    </div>
                  )}
                  <p className="mt-3 text-center text-[13px] text-white/50">
                    Installs as <b className="text-white/80">{fileName}</b>, already linked to {guest ? "this WaveMatch" : "your Spotify"}.
                  </p>
                </div>
                <ol className="mb-1 mt-5 space-y-2 text-sm text-white/70">
                  <li>
                    <b className="text-white">1.</b> Open the <b>Camera</b> on your iPhone and point it at the code. Tap the link that
                    appears.
                  </li>
                  <li>
                    <b className="text-white">2.</b> Safari asks to download: tap <b>Download</b>. Then tap the download arrow in the
                    address bar, then the file. Shortcuts opens: tap <b>Add Shortcut</b>.
                  </li>
                  <li>
                    <b className="text-white">3.</b> Run it.{" "}
                    {guest ? "Songs you pick here start in Apple Music." : "Whatever plays on Spotify starts in Apple Music."}
                  </li>
                </ol>
                {err && <p className="mt-3 rounded-2xl border border-apple/30 bg-apple/10 p-3 text-center text-sm text-white/80">{err}</p>}
              </>
            ) : (
              <>
                <ol className="mb-5 space-y-3 text-sm text-white/70">
                  <li className="flex gap-2">
                    <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-spotify" />{" "}
                    {guest ? "Ready for this iPhone (guest mode)." : "Spotify connected for this iPhone."}
                  </li>
                  <li>
                    <b className="text-white">1.</b> Tap <b>Download shortcut</b>, then <b>Download</b> when Safari asks.
                  </li>
                  <li>
                    <b className="text-white">2.</b> Tap the download arrow in Safari&apos;s address bar, then <b>WaveMatch-Sync</b>.
                    Shortcuts opens: tap <b>Add Shortcut</b>. It&apos;s already linked to {guest ? "this WaveMatch" : "your Spotify"}.
                  </li>
                  <li>
                    <b className="text-white">3.</b> Run WaveMatch Sync (or say &ldquo;Hey Siri, WaveMatch Sync&rdquo;) and allow what it
                    asks.
                    {guest ? "Songs you pick on WaveMatch start in Apple Music." : "Whatever plays on Spotify starts in Apple Music."}
                  </li>
                </ol>
                <button
                  onClick={download}
                  disabled={busy}
                  className="btn w-full justify-center bg-apple py-3 text-sm text-white disabled:opacity-70"
                >
                  {busy ? (
                    <>
                      <Spinner className="h-4 w-4" /> Preparing your shortcut…
                    </>
                  ) : standalone ? (
                    "Download in Safari"
                  ) : done ? (
                    "Download again"
                  ) : (
                    "Download shortcut"
                  )}
                </button>
                {err && <p className="mt-3 rounded-2xl border border-apple/30 bg-apple/10 p-3 text-center text-sm text-white/80">{err}</p>}
                {done && !err && (
                  <p className="mt-3 text-center text-xs text-white/60">
                    Downloaded. Open it from the arrow in Safari&apos;s address bar (or Files → Downloads).
                  </p>
                )}
                {standalone && (
                  <p className="mt-3 text-center text-xs text-white/50">
                    Home Screen apps can&apos;t download files, so this opens Safari to get it. Come back here after.
                  </p>
                )}
                {fileUrl && (
                  <a href={fileUrl} className="mt-2 block text-center text-xs text-white/40 underline">
                    Download not starting? Tap here
                  </a>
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
          </>
        )}
      </div>
    </div>
  );
}

/** The iPhone checked in: a tick that draws itself, "Connected", and the phone's name. */
function Connected({ device }: { device: string }) {
  return (
    <div className="flex flex-col items-center py-8 text-center" role="status" aria-live="polite">
      <svg viewBox="0 0 72 72" className="wm-ok-pop h-24 w-24" aria-hidden>
        <circle cx="36" cy="36" r="32" fill="rgba(30,215,96,.12)" />
        <circle
          className="wm-ok-ring"
          cx="36"
          cy="36"
          r="32"
          fill="none"
          stroke="#1ed760"
          strokeWidth="4"
          strokeLinecap="round"
          transform="rotate(-90 36 36)"
        />
        <path
          className="wm-ok-tick"
          d="M23 37 l9 9 l17 -19"
          fill="none"
          stroke="#1ed760"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="wm-ok-text">
        <h2 className="mt-5 text-[26px] font-bold tracking-tight">Connected</h2>
        <p className="mt-1.5 flex items-center justify-center gap-1.5 text-[17px] font-semibold text-white/85">
          <PhoneIcon className="h-[18px] w-[18px] text-apple" />
          {device}
        </p>
        <p className="mt-2 text-sm text-white/55">Apple Music on it plays what you pick here.</p>
      </div>
    </div>
  );
}
