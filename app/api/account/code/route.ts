import { NextResponse } from "next/server";
import { codeOf } from "@/lib/guestCode";
import { guestId } from "@/lib/guest";
import { currentUser } from "@/lib/who";

export const dynamic = "force-dynamic";

// The signed-in account's 4-character code (guest or Spotify), shown on the website.
export async function GET() {
  const who = await currentUser();
  if (!who) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const code = await codeOf(who, await guestId()).catch(() => null);
  return NextResponse.json({ code, guest: who.guest }, { headers: { "Cache-Control": "no-store" } });
}
