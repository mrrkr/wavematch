import { NextResponse } from "next/server";
import { getManyJSON, storeConfigured } from "@/lib/store";
import { presenceKey, startKey, type Presence } from "@/lib/phoneSong";
import { currentUser } from "@/lib/who";

export const dynamic = "force-dynamic";

// Is this user's WaveMatch Sync shortcut running? The shortcut checks in every few seconds.
export async function GET() {
  if (!storeConfigured()) return NextResponse.json({ configured: false, connected: false });
  const who = await currentUser();
  const user = who?.id;
  if (!user) return NextResponse.json({ configured: true, connected: false }, { status: 401 });
  const [p, start] = (await getManyJSON([presenceKey(user), startKey(user)]).catch(() => [null, null])) as [
    Presence | null,
    { at: number; device: string | null } | null,
  ];
  const connected = !!p && Date.now() - p.at < 45_000;
  return NextResponse.json({
    configured: true,
    connected,
    title: connected ? p!.title : null,
    artist: connected ? p!.artist : null,
    device: connected ? p!.device ?? null : null,
    trackId: connected ? p!.trackId ?? null : null,
    ahead: connected && !!p!.ahead,
    // The iPhone's song: when it started there, and how long Apple Music's version is.
    songAt: connected ? p!.songAt ?? null : null,
    songMs: connected ? p!.songMs ?? null : null,
    paused: connected && !!p!.paused,
    // When the shortcut last started (its first check-in), and on which device.
    startedAt: start?.at ?? null,
    startedOn: start?.device ?? null,
  });
}
