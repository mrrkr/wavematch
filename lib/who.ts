import { guestId, guestUser } from "./guest";
import { sessionUserId } from "./spotifyUser";

/** Who the iPhone routes work for: the guest (if this browser chose guest mode), else the Spotify user. */
export async function currentUser(): Promise<{ id: string; guest: boolean } | null> {
  const g = await guestId();
  if (g) return { id: guestUser(g), guest: true };
  const id = await sessionUserId();
  return id ? { id, guest: false } : null;
}
