import { sessionUser } from "./spotify";

/** The signed-in website user's Spotify id, or null. */
export async function sessionUserId(): Promise<string | null> {
  return (await sessionUser()).user?.id ?? null;
}
