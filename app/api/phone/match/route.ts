import { NextRequest, NextResponse } from "next/server";
import { foreignOrigin } from "@/lib/http";
import { storeConfigured } from "@/lib/store";
import { saveMatch } from "@/lib/phoneSong";
import { currentUser } from "@/lib/who";

export const dynamic = "force-dynamic";

// The website found songs on Apple Music (its own search, from this person's browser): kept for
// this account, so the iPhone gets Apple's exact names for them and its search finds them.
export async function POST(req: NextRequest) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  if (!storeConfigured()) return NextResponse.json({ ok: false });
  const user = (await currentUser())?.id;
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const items = (await req.json().catch(() => null))?.items;
  if (!Array.isArray(items)) return NextResponse.json({ error: "Missing items." }, { status: 400 });
  let saved = 0;
  for (const it of items.slice(0, 10)) {
    const a = it?.apple;
    if (typeof it?.trackId !== "string" || !/^[\w-]{1,64}$/.test(it.trackId)) continue;
    if (!/^\d{1,15}$/.test(String(a?.id)) || typeof a?.name !== "string" || typeof a?.artist !== "string") continue;
    await saveMatch(it.trackId, { id: String(a.id), name: a.name.slice(0, 300), artist: a.artist.slice(0, 300), durationMs: Number(a.durationMs) || 0 }, user);
    saved++;
  }
  return NextResponse.json({ ok: true, saved });
}
