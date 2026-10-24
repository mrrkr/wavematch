import { NextRequest, NextResponse } from "next/server";
import { foreignOrigin } from "@/lib/http";
import { cookieOptions } from "@/lib/session";
import { GUEST_COOKIE, guestId, newGuestId, validGuestId } from "@/lib/guest";
import { guestCode } from "@/lib/guestCode";

export const dynamic = "force-dynamic";

// "Continue as Guest": WaveMatch without a Spotify sign-in. Keeps the same guest id if this
// browser was a guest before, so its iPhone shortcut still works.
export async function POST(req: NextRequest) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  const id = req.cookies.get(GUEST_COOKIE)?.value;
  const res = NextResponse.json({ ok: true });
  res.cookies.set(GUEST_COOKIE, validGuestId(id) ? id : newGuestId(), cookieOptions);
  return res;
}

// This guest's 4-character code, to join from another device.
export async function GET() {
  const id = await guestId();
  if (!id) return NextResponse.json({ error: "Not a guest." }, { status: 401 });
  const code = await guestCode(id).catch(() => null);
  return NextResponse.json({ code }, { headers: { "Cache-Control": "no-store" } });
}
