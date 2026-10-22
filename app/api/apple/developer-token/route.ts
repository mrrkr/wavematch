import { NextResponse } from "next/server";
import { getDeveloperToken } from "@/lib/appleToken";

export const dynamic = "force-dynamic";

export async function GET() {
  // Not configured → the client falls back to the free Apple Music embed player.
  if (!process.env.APPLE_TEAM_ID || !process.env.APPLE_KEY_ID || !process.env.APPLE_MUSIC_PRIVATE_KEY) {
    return NextResponse.json({ configured: false }, { status: 501 });
  }
  try {
    const { token, exp } = getDeveloperToken();
    return NextResponse.json({ token, exp });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: "Apple Music isn't configured on the server yet (APPLE_TEAM_ID / APPLE_KEY_ID / APPLE_MUSIC_PRIVATE_KEY)." },
      { status: 500 },
    );
  }
}
