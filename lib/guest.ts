import crypto from "crypto";
import { cookies } from "next/headers";

// Guest mode: no Spotify sign-in. A random id in an httpOnly cookie ties this browser to its
// iPhone shortcut (the songs it picks, play/pause, and whether the iPhone is connected).
export const GUEST_COOKIE = "wm_guest";
const ID = /^[A-Za-z0-9_-]{32}$/;

export const newGuestId = () => crypto.randomBytes(24).toString("base64url");
export const validGuestId = (v: unknown): v is string => typeof v === "string" && ID.test(v);

/** The name used for storage keys: a hash, so the cookie value itself is never stored. */
export const guestUser = (id: string) => `guest-${crypto.createHash("sha256").update(id).digest("hex").slice(0, 32)}`;

export async function guestId(): Promise<string | null> {
  const v = (await cookies()).get(GUEST_COOKIE)?.value;
  return validGuestId(v) ? v : null;
}
