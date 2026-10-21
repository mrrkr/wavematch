import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { SCOPES, env, redirectUri } from "@/lib/spotify";
import { STATE_COOKIE, cookieOptions } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const state = crypto.randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: env("SPOTIFY_CLIENT_ID"),
    scope: SCOPES,
    redirect_uri: redirectUri(req.nextUrl.origin),
    state,
    show_dialog: "true",
  });
  const res = NextResponse.redirect(`https://accounts.spotify.com/authorize?${params}`);
  res.cookies.set(STATE_COOKIE, state, { ...cookieOptions, maxAge: 600 });
  return res;
}
