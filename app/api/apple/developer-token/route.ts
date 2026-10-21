import { NextResponse } from "next/server";
import { getDeveloperToken } from "@/lib/appleToken";

export const dynamic = "force-dynamic";

export async function GET() {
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
