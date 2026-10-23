import { NextResponse } from "next/server";
import { getJSON, storeConfigured } from "@/lib/store";
import { presenceKey, type Presence } from "@/lib/phoneSong";
import { currentUser } from "@/lib/who";

export const dynamic = "force-dynamic";

// Is this user's WaveMatch Sync shortcut running? The shortcut checks in every few seconds.
export async function GET() {
  if (!storeConfigured()) return NextResponse.json({ configured: false, connected: false });
  const who = await currentUser();
  const user = who?.id;
  if (!user) return NextResponse.json({ configured: true, connected: false }, { status: 401 });
  const p = await getJSON<Presence>(presenceKey(user)).catch(() => null);
  const connected = !!p && Date.now() - p.at < 45_000;
  return NextResponse.json({
    configured: true,
    connected,
    title: connected ? p!.title : null,
    artist: connected ? p!.artist : null,
    device: connected ? p!.device ?? null : null,
    trackId: connected ? p!.trackId ?? null : null,
  });
}
