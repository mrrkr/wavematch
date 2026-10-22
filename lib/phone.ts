import crypto from "crypto";

// The iPhone shortcut authenticates with a "phone key": its Spotify refresh token, AES-256-GCM
// encrypted with a server-only secret and baked into that person's signed shortcut. It's sent as
// a Bearer header, and only this server can decrypt it.
const PREFIX = "wmp.";

function key(): Buffer {
  const secret = process.env.SESSION_SECRET?.trim() || process.env.SPOTIFY_CLIENT_SECRET?.trim();
  if (!secret) throw new Error("Missing environment variable SPOTIFY_CLIENT_SECRET");
  return crypto.createHash("sha256").update(`wavematch-phone:${secret}`).digest();
}

export function phoneKey(refreshToken: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(refreshToken, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64url");
}

export function readPhoneKey(value: string | null | undefined): string | null {
  if (!value?.startsWith(PREFIX)) return null;
  try {
    const raw = Buffer.from(value.slice(PREFIX.length), "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
