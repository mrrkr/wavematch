import { NextRequest, NextResponse } from "next/server";
import { spotifyFetch } from "@/lib/spotify";

export const dynamic = "force-dynamic";

// Skips on the listener's Spotify (any device). Follow mode then plays the new song on Apple Music.
const ACTIONS: Record<string, string> = { next: "me/player/next", previous: "me/player/previous" };

export async function POST(_req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const path = ACTIONS[(await ctx.params).action];
  if (!path) return NextResponse.json({ error: "unknown_action" }, { status: 404 });
  const res = await spotifyFetch(path, { method: "POST" });
  if (!res) return NextResponse.json({ error: "not_connected" }, { status: 401 });
  if (res.ok) return NextResponse.json({ ok: true });
  const body = await res.json().catch(() => null);
  const reason = res.status === 403 ? "scope" : res.status === 404 ? "no_device" : "failed";
  return NextResponse.json({ error: reason, detail: body?.error?.message }, { status: res.status });
}
