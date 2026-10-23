import { NextRequest, NextResponse } from "next/server";
import { spotifyFetch } from "@/lib/spotify";

export const dynamic = "force-dynamic";

// Read-only proxy to the Spotify Web API. Only the endpoints the app needs are allowed.
const ALLOWED = [
  /^me$/,
  /^search$/,
  /^me\/playlists$/,
  /^me\/tracks$/,
  /^me\/player\/recently-played$/,
  /^me\/player\/currently-playing$/,
  /^me\/player$/,
  /^me\/player\/queue$/,
  /^me\/player\/devices$/,
  /^playlists\/[A-Za-z0-9]+$/,
  /^playlists\/[A-Za-z0-9]+\/items$/,
  /^tracks\/[A-Za-z0-9]+$/,
];

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const path = (await ctx.params).path.join("/");
  if (!ALLOWED.some((r) => r.test(path))) {
    return NextResponse.json({ error: "endpoint_not_allowed" }, { status: 404 });
  }
  const res = await spotifyFetch(`${path}${req.nextUrl.search}`);
  if (!res) return NextResponse.json({ error: "not_connected" }, { status: 401 });
  // 204 = nothing playing right now
  if (res.status === 204) return NextResponse.json({});
  const body = await res.text();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const retry = res.headers.get("retry-after");
  if (res.status === 429 && retry) headers["Retry-After"] = retry;
  return new NextResponse(body || "{}", { status: res.status, headers });
}
