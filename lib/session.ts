import crypto from "crypto";

// Spotify tokens live only in an httpOnly cookie: page JavaScript can't read them,
// only our API routes can. With SESSION_SECRET set, the cookie is also AES-256-GCM encrypted.

export const SESSION_COOKIE = "wm_session";
export const STATE_COOKIE = "wm_oauth_state";
export const VERIFIER_COOKIE = "wm_pkce";
// Set while connecting the iPhone shortcut, which gets its own Spotify grant (see app/api/phone).
export const PURPOSE_COOKIE = "wm_for";
export const PHONE_KEY_COOKIE = "wm_phone";
const MAX_AGE = 60 * 60 * 24 * 180; // Spotify refresh token lifetime

export type SpotifySession = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
  scope?: string;
  /** Who signed in, saved once so we don't ask Spotify (/me) on every request. */
  user?: SessionUser;
};

export type SessionUser = { id: string; name: string; image: string | null };

function key(): Buffer | null {
  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) return null;
  return crypto.createHash("sha256").update(`wavematch-session:${secret}`).digest();
}

export function seal(data: SpotifySession): string {
  const k = key();
  if (!k) return "p." + Buffer.from(JSON.stringify(data)).toString("base64url");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", k, iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return "e." + Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64url");
}

export function unseal(value: string | undefined): SpotifySession | null {
  if (!value) return null;
  try {
    if (value.startsWith("p.")) return JSON.parse(Buffer.from(value.slice(2), "base64url").toString("utf8"));
    const k = key();
    if (!k || !value.startsWith("e.")) return null;
    const raw = Buffer.from(value.slice(2), "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12));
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
