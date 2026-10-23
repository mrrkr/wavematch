import { NextRequest, NextResponse } from "next/server";
import { spotifyFetch } from "@/lib/spotify";

export const dynamic = "force-dynamic";

// Controls the listener's Spotify (any device). Follow mode then plays the new song on Apple Music.
const ACTIONS: Record<string, [string, string]> = {
  next: ["POST", "me/player/next"],
  previous: ["POST", "me/player/previous"],
  pause: ["PUT", "me/player/pause"],
  play: ["PUT", "me/player/play"],
};

export async function POST(_req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const a = ACTIONS[(await ctx.params).action];
  if (!a) return NextResponse.json({ error: "unknown_action" }, { status: 404 });
  const res = await spotifyFetch(a[1], { method: a[0] });
  if (!res) return NextResponse.json({ error: "not_connected" }, { status: 401 });
  if (res.ok) return NextResponse.json({ ok: true });
  const body = await res.json().catch(() => null);
  const reason = res.status === 403 ? "scope" : res.status === 404 ? "no_device" : "failed";
  return NextResponse.json({ error: reason, detail: body?.error?.message }, { status: res.status });
}
