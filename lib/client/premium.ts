// Spotify Development Mode apps no longer receive `product` from /me (Feb 2026),
// so we verify Premium with the Web Playback SDK: it raises `account_error`
// for non-Premium accounts and `ready` for Premium ones. We disconnect right away;
// audio is never played through Spotify.

declare global {
  interface Window {
    Spotify: any;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

let sdkPromise: Promise<void> | null = null;

function loadSdk(): Promise<void> {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    if (window.Spotify) return resolve();
    window.onSpotifyWebPlaybackSDKReady = () => resolve();
    const s = document.createElement("script");
    s.src = "https://sdk.scdn.co/spotify-player.js";
    s.async = true;
    s.onerror = () => {
      sdkPromise = null;
      reject(new Error("Couldn't load the Spotify SDK"));
    };
    document.head.appendChild(s);
  });
  return sdkPromise;
}

export type PremiumResult = "premium" | "not_premium" | "unknown";

export async function verifySpotifyPremium(product: string | null): Promise<PremiumResult> {
  if (product) return product === "premium" ? "premium" : "not_premium";

  await loadSdk();
  return new Promise<PremiumResult>((resolve) => {
    const player = new window.Spotify.Player({
      name: "WaveMatch (account check)",
      volume: 0,
      getOAuthToken: async (cb: (t: string) => void) => {
        const r = await fetch("/api/spotify/token", { cache: "no-store" });
        const { accessToken } = await r.json();
        cb(accessToken);
      },
    });
    let done = false;
    const finish = (v: PremiumResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      player.disconnect();
      resolve(v);
    };
    const timer = setTimeout(() => finish("unknown"), 15000);
    player.addListener("ready", () => finish("premium"));
    player.addListener("account_error", () => finish("not_premium"));
    player.addListener("authentication_error", () => finish("unknown"));
    player.addListener("initialization_error", () => finish("unknown"));
    player.connect();
  });
}
