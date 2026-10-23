import { NextResponse } from "next/server";
import { sessionUser } from "@/lib/spotify";
import { guestId } from "@/lib/guest";

export const dynamic = "force-dynamic";

// Who is signed in. Spotify is only asked the first time; after that the user comes from the session.
export async function GET() {
  if (await guestId()) return NextResponse.json({ connected: false, guest: true });
  const r = await sessionUser();
  if (r.user) return NextResponse.json({ connected: true, user: r.user });
  const res = r.res;
  if (!res) return NextResponse.json({ connected: false });
  const body = await res.text();
  let message = body;
  try {
    message = JSON.parse(body)?.error?.message || body;
  } catch {}
  return NextResponse.json({
    connected: false,
    signedIn: true,
    status: res.status,
    error: message.slice(0, 300),
    retryAfter: res.status === 429 ? Number(res.headers.get("retry-after")) || 30 : undefined,
  });
}
