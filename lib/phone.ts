import crypto from "crypto";

// The iPhone shortcut authenticates with a "phone key": its Spotify refresh token (or, in guest
// mode, the guest id), AES-256-GCM encrypted with a server-only secret and baked into that
// person's signed shortcut. It's sent as a Bearer header, and only this server can decrypt it.
const PREFIX = "wmp.";
const GUEST_PREFIX = "wmg.";

function key(): Buffer {
  const secret = process.env.SESSION_SECRET?.trim() || process.env.SPOTIFY_CLIENT_SECRET?.trim();
  if (!secret) throw new Error("Missing environment variable SPOTIFY_CLIENT_SECRET");
  return crypto.createHash("sha256").update(`wavematch-phone:${secret}`).digest();
}

function seal(value: string, prefix: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return prefix + Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64url");
}

function open(value: string | null | undefined, prefix: string): string | null {
  if (!value?.startsWith(prefix)) return null;
  try {
    const raw = Buffer.from(value.slice(prefix.length), "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export const phoneKey = (refreshToken: string) => seal(refreshToken, PREFIX);
export const readPhoneKey = (value: string | null | undefined) => open(value, PREFIX);
export const guestPhoneKey = (guestId: string) => seal(guestId, GUEST_PREFIX);
export const readGuestPhoneKey = (value: string | null | undefined) => open(value, GUEST_PREFIX);
