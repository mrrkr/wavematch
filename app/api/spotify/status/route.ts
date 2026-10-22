import { NextResponse } from "next/server";
import { spotifyFetch } from "@/lib/spotify";

export const dynamic = "force-dynamic";

export async function GET() {
  const res = await spotifyFetch("me");
  if (!res) return NextResponse.json({ connected: false });
  if (!res.ok) {
    const body = await res.text();
    let message = body;
    try {
      message = JSON.parse(body)?.error?.message || body;
    } catch {}
    return NextResponse.json({ connected: false, signedIn: true, status: res.status, error: message.slice(0, 300) });
  }
  const me = await res.json();
  return NextResponse.json({
    connected: true,
    user: { id: me.id, name: me.display_name || me.id, image: me.images?.[0]?.url ?? null },
    // Extended Quota apps still get `product`; Development Mode apps no longer do
    // (Feb 2026), so the client falls back to the Web Playback SDK check.
    product: me.product ?? null,
  });
}
