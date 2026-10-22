import { seal, unseal, type SpotifySession } from "./session";

// The iPhone shortcut authenticates with a "phone key": its own sealed Spotify session,
// sent as a Bearer header (never in the URL, so it stays out of request logs).
const PREFIX = "wmp.";

export function phoneKey(session: SpotifySession): string {
  return PREFIX + seal(session);
}

export function readPhoneKey(key: string | null | undefined): SpotifySession | null {
  if (!key?.startsWith(PREFIX)) return null;
  return unseal(key.slice(PREFIX.length));
}
