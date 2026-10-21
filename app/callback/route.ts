import { NextRequest, NextResponse } from "next/server";
import { appUrl, exchangeCode } from "@/lib/spotify";
import { SESSION_COOKIE, STATE_COOKIE, cookieOptions, seal } from "@/lib/session";

export const dynamic = "force-dynamic";

// Spotify redirects here (SPOTIFY_REDIRECT_URI = <app>/callback) after the user approves.
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const origin = req.nextUrl.origin;
  const back = (q: string) => NextResponse.redirect(`${appUrl(origin)}/${q}`);

  if (searchParams.get("error")) return back("?error=spotify_denied");

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  if (!code || !state || state !== req.cookies.get(STATE_COOKIE)?.value) {
    return back("?error=state_mismatch");
  }

  try {
    const session = await exchangeCode(code, origin);
    const res = back("");
    res.cookies.set(SESSION_COOKIE, seal(session), cookieOptions);
    res.cookies.delete(STATE_COOKIE);
    return res;
  } catch (e: any) {
    console.error(e);
    const msg = String(e?.message || "");
    if (msg.includes("SESSION_SECRET")) return back("?error=session_secret");
    if (msg.includes("Missing environment variable")) return back("?error=spotify_env");
    if (msg.includes("invalid_client")) return back("?error=spotify_client");
    return back("?error=spotify_token");
  }
}
