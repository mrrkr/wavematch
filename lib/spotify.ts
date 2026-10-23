import { cookies } from "next/headers";
import { SESSION_COOKIE, cookieOptions, seal, unseal, type SpotifySession } from "./session";

const ACCOUNTS = "https://accounts.spotify.com";
export const API = "https://api.spotify.com/v1";

// Only what WaveMatch uses: your library to pick from, and control of your Spotify playback
// (Spotify's own algorithm picks what's next; WaveMatch follows it).
export const SCOPES = [
  "user-read-private",
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-read-recently-played",
  "user-library-read",
  "user-read-currently-playing",
  "user-read-playback-state",
  "user-modify-playback-state",
].join(" ");

// The iPhone shortcut only reads what's playing.
export const PHONE_SCOPES = ["user-read-currently-playing", "user-read-playback-state"].join(" ");

export function env(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

// Falls back to the URL the request came in on, so a missing or mistyped env var
// can't silently send Spotify a localhost redirect URI.
export function appUrl(requestOrigin?: string): string {
  const v = process.env.NEXT_PUBLIC_APP_URL?.trim() || requestOrigin || "http://127.0.0.1:3000";
  return v.replace(/\/+$/, "");
}

export function redirectUri(requestOrigin?: string): string {
  return process.env.SPOTIFY_REDIRECT_URI?.trim().replace(/\/+$/, "") || `${appUrl(requestOrigin)}/callback`;
}

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
};

// The website uses Authorization Code with PKCE, so it needs no client secret. The iPhone
// shortcut uses the classic flow with SPOTIFY_CLIENT_SECRET instead: PKCE refresh tokens are
// single-use, while classic ones stay valid, so the shortcut can keep one key forever.
async function tokenRequest(body: Record<string, string>, withSecret = false): Promise<TokenResponse> {
  const id = env("SPOTIFY_CLIENT_ID");
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" };
  if (withSecret) headers.Authorization = `Basic ${Buffer.from(`${id}:${env("SPOTIFY_CLIENT_SECRET")}`).toString("base64")}`;
  const res = await fetch(`${ACCOUNTS}/api/token`, {
    method: "POST",
    headers,
    body: new URLSearchParams({ ...body, client_id: id }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Spotify token request failed (${res.status}): ${await res.text()}`);
  return res.json();
}

export async function exchangeCode(code: string, verifier: string | null, requestOrigin?: string): Promise<SpotifySession> {
  const body: Record<string, string> = { grant_type: "authorization_code", code, redirect_uri: redirectUri(requestOrigin) };
  if (verifier) body.code_verifier = verifier;
  const t = await tokenRequest(body, !verifier);
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token!,
    expiresAt: Date.now() + t.expires_in * 1000,
    scope: t.scope,
  };
}

export async function refresh(session: SpotifySession, withSecret = false): Promise<SpotifySession> {
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: session.refreshToken }, withSecret);
  return {
    accessToken: t.access_token,
    // Spotify may rotate the refresh token; keep the old one if it doesn't.
    refreshToken: t.refresh_token || session.refreshToken,
    expiresAt: Date.now() + t.expires_in * 1000,
    scope: t.scope || session.scope,
  };
}

async function save(session: SpotifySession) {
  (await cookies()).set(SESSION_COOKIE, seal(session), cookieOptions);
}

/** Returns a session with a fresh access token, silently refreshing (and re-saving the cookie) if needed. */
export async function getSession(force = false): Promise<SpotifySession | null> {
  const jar = await cookies();
  let session = unseal(jar.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  if (force || session.expiresAt - Date.now() < 60_000) {
    try {
      session = await refresh(session);
      await save(session);
    } catch {
      jar.delete(SESSION_COOKIE);
      return null;
    }
  }
  return session;
}

/** Calls the Spotify Web API as the signed-in user, retrying once after a refresh on 401. */
export async function spotifyFetch(path: string, init: RequestInit = {}): Promise<Response | null> {
  let session = await getSession();
  if (!session) return null;
  const call = (token: string) =>
    fetch(path.startsWith("http") ? path : `${API}/${path.replace(/^\//, "")}`, {
      ...init,
      headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
  let res = await call(session.accessToken);
  if (res.status === 401) {
    session = await getSession(true);
    if (!session) return null;
    res = await call(session.accessToken);
  }
  return res;
}
