import { NextRequest, NextResponse } from "next/server";
import { catalogFetch } from "@/lib/spotify";
import { guestId } from "@/lib/guest";
import { SESSION_COOKIE } from "@/lib/session";
import { countryOf } from "@/lib/phoneSong";

export const dynamic = "force-dynamic";

const PAGE = 10; // Spotify gives Development Mode apps at most 10 results per page
// The same searches come up again and again; each one asks Spotify once an hour at most.
const cache = new Map<string, { at: number; body: unknown }>();
const HOUR = 60 * 60 * 1000;

// Song search without a Spotify sign-in. Answers { fallback: true } when Spotify can't help
// right now; the page then searches Apple's catalog itself.
export async function GET(req: NextRequest) {
  if (!(await guestId()) && !req.cookies.get(SESSION_COOKIE)) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 200);
  const offset = Math.min(90, Math.max(0, Math.floor(Number(req.nextUrl.searchParams.get("offset")) || 0)));
  if (!q) return NextResponse.json({ items: [], next: null });
  const market = countryOf(req.headers).toUpperCase();
  const id = `${market}|${offset}|${q.toLowerCase()}`;
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < HOUR) return NextResponse.json(hit.body);

  const params = new URLSearchParams({ q, type: "track", limit: String(PAGE), offset: String(offset), market });
  const res = await catalogFetch(`search?${params}`);
  if (!res?.ok) return NextResponse.json({ fallback: true });
  const d = await res.json().catch(() => null);
  const items = (d?.tracks?.items || [])
    .filter((t: any) => t?.id && t?.name)
    .map((t: any) => ({
      id: t.id,
      name: t.name,
      artists: (t.artists || []).map((a: any) => a.name),
      album: t.album?.name ?? "",
      artwork: t.album?.images?.[0]?.url ?? null,
      durationMs: t.duration_ms ?? 0,
      isrc: t.external_ids?.isrc ?? null,
    }));
  const body = { items, next: d?.tracks?.next && offset + PAGE < 100 ? offset + PAGE : null, source: "spotify" };
  if (cache.size > 500) cache.clear();
  cache.set(id, { at: Date.now(), body });
  return NextResponse.json(body);
}
