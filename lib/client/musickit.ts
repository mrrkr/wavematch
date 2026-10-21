declare global {
  interface Window {
    MusicKit: any;
  }
}

let instance: Promise<any> | null = null;

function loadScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.MusicKit) return resolve();
    document.addEventListener("musickitloaded", () => resolve(), { once: true });
    const s = document.createElement("script");
    s.src = "https://js-cdn.music.apple.com/musickit/v3/musickit.js";
    s.async = true;
    s.onerror = () => reject(new Error("Couldn't load Apple MusicKit"));
    document.head.appendChild(s);
  });
}

/** Loads MusicKit v3 and configures it with a developer token minted by our server. */
export function getMusicKit(): Promise<any> {
  if (instance) return instance;
  instance = (async () => {
    await loadScript();
    const res = await fetch("/api/apple/developer-token", { cache: "no-store" });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || "Couldn't get an Apple Music developer token");
    await window.MusicKit.configure({
      developerToken: body.token,
      app: { name: "WaveMatch", build: "1.0.0" },
    });
    return window.MusicKit.getInstance();
  })();
  instance.catch(() => (instance = null));
  return instance;
}

function errorStatus(e: any): number | undefined {
  return e?.status ?? e?.response?.status ?? e?.data?.status ?? e?.errors?.[0]?.status;
}

export function isSubscriptionError(e: any): boolean {
  const code = String(e?.errorCode ?? e?.code ?? e?.name ?? "").toUpperCase();
  return /SUBSCRIPTION|CONTENT_RESTRICTED|ACCESS_DENIED|PREVIEW/.test(code);
}

export type AppleAccess = "subscriber" | "no_subscription" | "unauthorized";

/**
 * Apple doesn't expose a "has subscription" flag to MusicKit on the web.
 * The library endpoint requires an active subscription (403 otherwise), so we use
 * it as the check. Playback errors are also treated as a hard stop in the player.
 */
export async function checkAppleAccess(music: any): Promise<AppleAccess> {
  if (!music.isAuthorized) return "unauthorized";
  try {
    await music.api.music("/v1/me/library/songs", { limit: 1 });
    return "subscriber";
  } catch (e: any) {
    const status = Number(errorStatus(e));
    if (status === 401) return "unauthorized";
    if (status === 403 || isSubscriptionError(e)) return "no_subscription";
    throw e;
  }
}

export const PlaybackStates = {
  playing: 2,
  paused: 3,
  stopped: 4,
  ended: 5,
  completed: 10,
};
