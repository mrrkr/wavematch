import { NextRequest, NextResponse } from "next/server";
import { foreignOrigin } from "@/lib/http";
import { guestId } from "@/lib/guest";
import { guestPhoneKey } from "@/lib/phone";

export const dynamic = "force-dynamic";

// The guest's iPhone shortcut key (no Spotify approval needed): the page trades it for a download link.
export async function POST(req: NextRequest) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  const id = await guestId();
  if (!id) return NextResponse.json({ error: "Open WaveMatch and choose Continue as Guest first." }, { status: 401 });
  return NextResponse.json({ key: guestPhoneKey(id) }, { headers: { "Cache-Control": "no-store" } });
}
