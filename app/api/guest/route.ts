import { NextRequest, NextResponse } from "next/server";
import { foreignOrigin } from "@/lib/http";
import { cookieOptions } from "@/lib/session";
import { GUEST_COOKIE, newGuestId, validGuestId } from "@/lib/guest";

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
