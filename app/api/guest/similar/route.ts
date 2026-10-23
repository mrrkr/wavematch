import { NextRequest, NextResponse } from "next/server";
import { guestId } from "@/lib/guest";

export const dynamic = "force-dynamic";

// "Similar Songs" in guest mode. Spotify only shares its picks (the queue its autoplay fills)
// with a signed-in account, and closed its recommendations to new apps, so guests get a radio
// mix from Deezer's public catalog instead: songs by artists like this one, at most three each.
// Answers { items: [] } when Deezer can't help; the page then falls back to the same artist.

const WANT = 20;
const PER_ARTIST = 3;
const cache = new Map<string, { at: number; items: unknown[] }>();
const DAY = 24 * 60 * 60 * 1000;

const deezer = async (path: string): Promise<any> => {
  const res = await fetch(`https://api.deezer.com/${path}`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
  const d = res.ok ? await res.json().catch(() => null) : null;
  return d && !d.error ? d : null;
};

const toTrack = (t: any) => ({
  id: `dz${t.id}`,
  name: String(t.title_short || t.title),
  artists: [String(t.artist?.name ?? "")],
  album: String(t.album?.title ?? ""),
  artwork: t.album?.cover_xl || t.album?.cover_big || t.album?.cover_medium || null,
  durationMs: (Number(t.duration) || 0) * 1000,
  isrc: t.isrc ?? null,
});

const key = (s: string) => s.toLowerCase().replace(/\s*[([].*$/, "").trim();

export async function GET(req: NextRequest) {
  if (!(await guestId())) return NextResponse.json({ error: "Not in guest mode." }, { status: 401 });
  const artist = (req.nextUrl.searchParams.get("artist") || "").trim().slice(0, 200);
  const title = (req.nextUrl.searchParams.get("title") || "").trim().slice(0, 200);
  if (!artist) return NextResponse.json({ items: [] });
  const id = `${artist}|${title}`.toLowerCase();
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < DAY) return NextResponse.json({ items: hit.items, source: "radio" });

  try {
    // The artist, found through the song itself when possible (names can be ambiguous).
    const song = title ? await deezer(`search?limit=1&q=${encodeURIComponent(`artist:"${artist}" track:"${title}"`)}`) : null;
    let artistId = song?.data?.[0]?.artist?.id;
    if (!artistId) artistId = (await deezer(`search/artist?limit=1&q=${encodeURIComponent(artist)}`))?.data?.[0]?.id;
    if (!artistId) return NextResponse.json({ items: [] });

    let pool: any[] = (await deezer(`artist/${artistId}/radio?limit=60`))?.data ?? [];
    if (pool.filter((t) => t?.artist?.id !== artistId).length < 10) {
      // A thin radio: top songs of related artists instead.
      const related: any[] = ((await deezer(`artist/${artistId}/related?limit=10`))?.data ?? []).slice(0, 10);
      const tops = await Promise.all(related.map((a) => deezer(`artist/${a.id}/top?limit=${PER_ARTIST}`).catch(() => null)));
      // Round-robin, so the list isn't one artist after another.
      const lists = tops.map((d) => (d?.data ?? []) as any[]);
      for (let i = 0; i < PER_ARTIST; i++) for (const l of lists) if (l[i]) pool.push(l[i]);
    }

    const seen = new Set([key(title)]);
    const perArtist = new Map<string, number>();
    const items = [];
    for (const t of pool) {
      if (!t?.id || !t?.title || !t?.artist?.name || t.readable === false) continue;
      const k = key(t.title_short || t.title);
      const a = String(t.artist.name).toLowerCase();
      if (seen.has(k) || (perArtist.get(a) ?? 0) >= PER_ARTIST) continue;
      seen.add(k);
      perArtist.set(a, (perArtist.get(a) ?? 0) + 1);
      items.push(toTrack(t));
      if (items.length >= WANT) break;
    }
    if (cache.size > 300) cache.clear();
    if (items.length) cache.set(id, { at: Date.now(), items });
    return NextResponse.json({ items, source: "radio" });
  } catch {
    return NextResponse.json({ items: [] });
  }
}
