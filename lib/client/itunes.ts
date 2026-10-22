import type { AppleSong } from "./types";

// Apple's free iTunes Search API: no key or developer account, callable from the browser.
// Its trackId is the same id the Apple Music catalog and embed player use.

export function storefront(): string {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    if (region && /^[A-Z]{2}$/.test(region)) return region.toLowerCase();
  } catch {}
  return "us";
}

export async function searchItunes(term: string, limit = 10, country = storefront()): Promise<AppleSong[]> {
  const params = new URLSearchParams({ term, entity: "song", limit: String(limit), country });
  const res = await fetch(`https://itunes.apple.com/search?${params}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Apple search failed (${res.status})`);
  const data = await res.json();
  return (data.results || [])
    .filter((r: any) => r.kind === "song" && r.trackId)
    .map((r: any) => ({
      id: String(r.trackId),
      name: r.trackName,
      artist: r.artistName,
      album: r.collectionName ?? "",
      artwork: r.artworkUrl100 ? r.artworkUrl100.replace(/\d+x\d+bb/, "600x600bb") : null,
      durationMs: r.trackTimeMillis ?? 0,
      via: "search" as const,
    }));
}

export function embedUrl(songId: string): string {
  return `https://embed.music.apple.com/${storefront()}/song/${songId}`;
}

/** On iPhone/iPad/Mac (and Android with Apple Music installed) this opens the song in the Apple Music app. */
export function appleMusicUrl(songId: string): string {
  return `https://music.apple.com/${storefront()}/song/${songId}`;
}
