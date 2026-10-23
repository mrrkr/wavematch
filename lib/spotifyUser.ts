import { spotifyFetch } from "./spotify";

/** The signed-in website user's Spotify id, or null. */
export async function sessionUserId(): Promise<string | null> {
  const res = await spotifyFetch("me");
  if (!res?.ok) return null;
  return (await res.json().catch(() => null))?.id ?? null;
}
