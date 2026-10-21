import { NextResponse } from "next/server";
import { getSession } from "@/lib/spotify";

export const dynamic = "force-dynamic";

// Short-lived access token for the Web Playback SDK's Premium check only.
// The refresh token never leaves the server.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "not_connected" }, { status: 401 });
  return NextResponse.json({ accessToken: session.accessToken, expiresAt: session.expiresAt });
}
