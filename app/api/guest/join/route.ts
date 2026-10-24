import { NextRequest, NextResponse } from "next/server";
import { foreignOrigin } from "@/lib/http";
import { cookieOptions } from "@/lib/session";
import { GUEST_COOKIE, validGuestId } from "@/lib/guest";
import { CODE, cleanCode, ownerOfCode } from "@/lib/guestCode";
import { countUp, storeConfigured } from "@/lib/store";

export const dynamic = "force-dynamic";

const TRIES = 8; // wrong or right, per IP per 15 minutes

// "Enter code": joins the guest session that owns this 4-character code (its iPhone, its songs).
export async function POST(req: NextRequest) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  if (!storeConfigured()) return NextResponse.json({ error: "Codes need storage, which isn't set up." }, { status: 501 });
  const code = cleanCode(String((await req.json().catch(() => null))?.code ?? ""));
  if (!CODE.test(code)) return NextResponse.json({ error: "Enter the 4-character code." }, { status: 400 });
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  if ((await countUp(`wm:try:${ip}`, 15 * 60)) > TRIES) {
    return NextResponse.json({ error: "Too many tries. Wait 15 minutes and try again." }, { status: 429 });
  }
  const owner = await ownerOfCode(code);
  if (owner && "spotify" in owner) {
    return NextResponse.json(
      { error: "That's a Spotify account's code. To connect this device to it, sign in with the same Spotify account here." },
      { status: 403 },
    );
  }
  const id = owner?.guest ?? null;
  if (!validGuestId(id)) return NextResponse.json({ error: "That code isn't in use. Check the code shown on your other device." }, { status: 404 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(GUEST_COOKIE, id, cookieOptions);
  return res;
}
