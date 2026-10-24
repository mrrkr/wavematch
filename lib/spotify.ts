import { cookies } from "next/headers";
import { SESSION_COOKIE, cookieOptions, seal, unseal, type SessionUser, type SpotifySession } from "./session";
import { setJSON } from "./store";
import { bumpKey } from "./phoneSong";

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

// The iPhone shortcut reads what's playing, and moves Spotify on to the next song when Apple Music
// finishes one first (Spotify paused, or its version of the song is longer).
export const PHONE_SCOPES = ["user-read-currently-playing", "user-read-playback-state", "user-modify-playback-state"].join(" ");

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

// The Spotify app people sign in to. Sign-in uses PKCE, which needs no client secret, so this
// public id is all it takes; SPOTIFY_USER_CLIENT_ID overrides it. It's the app in Rick's own
// developer dashboard (where User Management lists who may sign in). SPOTIFY_CLIENT_ID and
// SPOTIFY_CLIENT_SECRET are only used for guest catalog search (Client Credentials).
export const USER_CLIENT_ID = process.env.SPOTIFY_USER_CLIENT_ID?.trim() || "416743c30994400cbb308c2ce5b10027";

type TokenResponse = {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
};

// Sign-ins (website and iPhone) use Authorization Code with PKCE under USER_CLIENT_ID, so they
// need no client secret. Spotify may hand back a new refresh token on each refresh; the iPhone
// keeps its latest one in storage (see app/api/phone/route.ts). Only guest catalog search uses
// the client secret (`withSecret`), with SPOTIFY_CLIENT_ID.
async function tokenRequest(body: Record<string, string>, withSecret = false): Promise<TokenResponse> {
  const id = withSecret ? env("SPOTIFY_CLIENT_ID") : USER_CLIENT_ID;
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

export async function exchangeCode(code: string, verifier: string, requestOrigin?: string): Promise<SpotifySession> {
  const body: Record<string, string> = { grant_type: "authorization_code", code, redirect_uri: redirectUri(requestOrigin), code_verifier: verifier };
  const t = await tokenRequest(body);
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token!,
    expiresAt: Date.now() + t.expires_in * 1000,
    scope: t.scope,
  };
}

export async function refresh(session: SpotifySession): Promise<SpotifySession> {
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: session.refreshToken });
  return {
    accessToken: t.access_token,
    // Spotify may rotate the refresh token; keep the old one if it doesn't.
    refreshToken: t.refresh_token || session.refreshToken,
    expiresAt: Date.now() + t.expires_in * 1000,
    scope: t.scope || session.scope,
    user: session.user,
  };
}

/* Guest mode: Spotify's catalog with the app's own token (Client Credentials), no user sign-in.
   It draws on the same daily allowance, so searches are cached and the caller falls back to
   Apple's catalog whenever Spotify says no. */
let appToken: { token: string; expiresAt: number } | null = null;

export async function catalogFetch(path: string): Promise<Response | null> {
  if (limitedFor()) return null;
  try {
    if (!appToken || appToken.expiresAt - Date.now() < 60_000) {
      const t = await tokenRequest({ grant_type: "client_credentials" }, true);
      appToken = { token: t.access_token, expiresAt: Date.now() + t.expires_in * 1000 };
    }
    const res = await fetch(`${API}/${path}`, { headers: { Authorization: `Bearer ${appToken.token}` }, cache: "no-store" });
    noteLimit(res);
    if (res.status === 401) appToken = null;
    return res;
  } catch {
    return null;
  }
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
    } catch (e) {
      // Only a revoked or expired sign-in ends the session; a busy or rate-limited Spotify doesn't.
      if (/invalid_grant|invalid_client/.test(String((e as Error)?.message))) jar.delete(SESSION_COOKIE);
      return null;
    }
  }
  return session;
}

/* Spotify rate-limits the whole app. Once it says "too many requests", this server instance stops
   calling it until Spotify's Retry-After has passed: calls made during the wait only extend it. */
let limitedUntil = 0;

/** Seconds left on Spotify's rate limit, or 0. */
export const limitedFor = () => Math.max(0, Math.ceil((limitedUntil - Date.now()) / 1000));

/** Remembers Spotify's Retry-After when a response is a 429. */
export function noteLimit(res: Response) {
  if (res.status !== 429) return;
  const secs = Number(res.headers.get("retry-after")) || 30;
  limitedUntil = Math.max(limitedUntil, Date.now() + secs * 1000);
}

export function limitedResponse(): Response {
  const secs = String(limitedFor() || 30);
  return new Response(JSON.stringify({ error: { status: 429, message: "Too many requests" } }), {
    status: 429,
    headers: { "Content-Type": "application/json", "Retry-After": secs },
  });
}

/** Calls the Spotify Web API as the signed-in user, retrying once after a refresh on 401. */
export async function spotifyFetch(path: string, init: RequestInit = {}): Promise<Response | null> {
  let session = await getSession();
  if (!session) return null;
  if (limitedFor()) return limitedResponse();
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
  noteLimit(res);
  // Playback changed from the website: tell the iPhone to look at Spotify again now
  // (otherwise it only checks when a song ends, or every half minute).
  if (res.ok && (init.method ?? "GET") !== "GET" && /^\/?me\/player/.test(path) && session.user?.id) {
    await setJSON(bumpKey(session.user.id), Date.now(), 600).catch(() => {});
  }
  return res;
}

export const toSessionUser = (me: any): SessionUser => ({ id: me.id, name: me.display_name || me.id, image: me.images?.[0]?.url ?? null });

/**
 * The signed-in user. Read from the session cookie; Spotify's /me is asked only the first time
 * (it's rate-limited like everything else, and every page and iPhone check needs the user).
 * Returns the failed /me response when Spotify refuses.
 */
export async function sessionUser(): Promise<{ user: SessionUser } | { user: null; res: Response | null }> {
  let session = await getSession();
  if (!session) return { user: null, res: null };
  if (session.user?.id) return { user: session.user };
  if (limitedFor()) return { user: null, res: limitedResponse() };
  const me = (token: string) => fetch(`${API}/me`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  let res = await me(session.accessToken);
  if (res.status === 401) {
    session = await getSession(true);
    if (!session) return { user: null, res: null };
    res = await me(session.accessToken);
  }
  noteLimit(res);
  if (!res.ok) return { user: null, res };
  const profile = await res.json().catch(() => null);
  if (!profile?.id) return { user: null, res: null };
  const user = toSessionUser(profile);
  await save({ ...session, user });
  return { user };
}
