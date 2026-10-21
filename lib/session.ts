import crypto from "crypto";

// Spotify tokens live only in an AES-256-GCM encrypted, httpOnly cookie.
// The browser can't read them; only our API routes can decrypt them.

export const SESSION_COOKIE = "wm_session";
export const STATE_COOKIE = "wm_oauth_state";
const MAX_AGE = 60 * 60 * 24 * 180; // Spotify refresh token lifetime

export type SpotifySession = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
  scope?: string;
};

// SESSION_SECRET is optional: without it the key is derived from the Spotify
// client secret (server-only too). Rotating that secret then signs everyone out.
function key(): Buffer {
  const own = process.env.SESSION_SECRET?.trim();
  const secret = own && own.length >= 32 ? own : process.env.SPOTIFY_CLIENT_SECRET?.trim();
  if (!secret) {
    throw new Error("Missing environment variable SPOTIFY_CLIENT_SECRET");
  }
  return crypto.createHash("sha256").update(`wavematch-session:${secret}`).digest();
}

export function seal(data: SpotifySession): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64url");
}

export function unseal(value: string | undefined): SpotifySession | null {
  if (!value) return null;
  try {
    const raw = Buffer.from(value, "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const dec = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    return JSON.parse(dec.toString("utf8")) as SpotifySession;
  } catch {
    return null;
  }
}

export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: MAX_AGE,
};
