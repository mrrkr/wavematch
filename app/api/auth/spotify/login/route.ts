import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { PHONE_SCOPES, SCOPES, env, redirectUri } from "@/lib/spotify";
import { PURPOSE_COOKIE, STATE_COOKIE, VERIFIER_COOKIE, cookieOptions } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const forPhone = req.nextUrl.searchParams.get("for") === "phone";
  if (forPhone && !process.env.SPOTIFY_CLIENT_SECRET?.trim()) {
    return NextResponse.redirect(new URL("/?error=phone_secret", req.nextUrl.origin));
  }
  const state = crypto.randomBytes(16).toString("hex");
  const verifier = crypto.randomBytes(64).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const params = new URLSearchParams({
    response_type: "code",
    client_id: env("SPOTIFY_CLIENT_ID"),
    scope: forPhone ? PHONE_SCOPES : SCOPES,
    redirect_uri: redirectUri(req.nextUrl.origin),
    state,
    show_dialog: "true",
  });
  // The phone grant uses the classic (client secret) flow; see lib/spotify.ts.
  if (!forPhone) {
    params.set("code_challenge_method", "S256");
    params.set("code_challenge", challenge);
  }
  const res = NextResponse.redirect(`https://accounts.spotify.com/authorize?${params}`);
  res.cookies.set(STATE_COOKIE, state, { ...cookieOptions, maxAge: 600 });
  res.cookies.set(VERIFIER_COOKIE, verifier, { ...cookieOptions, maxAge: 600 });
  // ?for=phone: a separate grant for the iPhone shortcut, so it never fights the browser over refresh tokens.
  if (forPhone) res.cookies.set(PURPOSE_COOKIE, "phone", { ...cookieOptions, maxAge: 600 });
  else res.cookies.delete(PURPOSE_COOKIE);
  return res;
}
