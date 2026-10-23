import { NextRequest, NextResponse } from "next/server";
import { spotifyFetch } from "@/lib/spotify";
import { foreignOrigin } from "@/lib/http";
import { playError } from "@/lib/spotifyPlayer";

export const dynamic = "force-dynamic";

// Controls the listener's Spotify (any device). WaveMatch and the iPhone follow whatever it plays.
const ACTIONS: Record<string, [string, string]> = {
  next: ["POST", "me/player/next"],
  previous: ["POST", "me/player/previous"],
  pause: ["PUT", "me/player/pause"],
  play: ["PUT", "me/player/play"],
  seek: ["PUT", "me/player/seek"],
  volume: ["PUT", "me/player/volume"],
  shuffle: ["PUT", "me/player/shuffle"],
  repeat: ["PUT", "me/player/repeat"],
  transfer: ["PUT", "me/player"],
};

const DEVICE = /^[A-Za-z0-9_-]{1,100}$/;

export async function POST(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  const action = (await ctx.params).action;
  const a = ACTIONS[action];
  if (!a) return NextResponse.json({ error: "unknown_action" }, { status: 404 });
  const q = req.nextUrl.searchParams;
  const int = (k: string, max: number) => Math.min(max, Math.max(0, Math.floor(Number(q.get(k)) || 0)));
  let path = a[1];
  let body: string | undefined;
  if (action === "seek") path += `?position_ms=${int("ms", 24 * 3600 * 1000)}`;
  if (action === "volume") path += `?volume_percent=${int("pct", 100)}`;
  if (action === "shuffle") path += `?state=${q.get("state") === "true"}`;
  if (action === "repeat") {
    const state = q.get("state") || "";
    if (!["off", "context", "track"].includes(state)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    path += `?state=${state}`;
  }
  if (action === "transfer") {
    const device = q.get("device") || "";
    if (!DEVICE.test(device)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    body = JSON.stringify({ device_ids: [device], play: true });
  }
  const res = await spotifyFetch(path, { method: a[0], ...(body ? { body, headers: { "Content-Type": "application/json" } } : {}) });
  if (!res) return NextResponse.json({ error: "not_connected" }, { status: 401 });
  if (res.ok) return NextResponse.json({ ok: true });
  const detail = (await res.json().catch(() => null))?.error?.message;
  return NextResponse.json({ error: playError(res.status, detail), detail }, { status: res.status });
}
