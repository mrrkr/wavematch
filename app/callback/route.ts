import { NextRequest, NextResponse } from "next/server";
import { API, appUrl, exchangeCode, noteLimit, toSessionUser } from "@/lib/spotify";
import { PHONE_KEY_COOKIE, PURPOSE_COOKIE, SESSION_COOKIE, STATE_COOKIE, VERIFIER_COOKIE, cookieOptions, seal } from "@/lib/session";
import { phoneKey } from "@/lib/phone";
import { GUEST_COOKIE } from "@/lib/guest";

export const dynamic = "force-dynamic";

// Spotify redirects here (SPOTIFY_REDIRECT_URI = <app>/callback) after the user approves.
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const origin = req.nextUrl.origin;
  // Signed in from the prototype page: back there (not for the iPhone's own sign-in).
  const ret = req.cookies.get("wm_return")?.value === "proto" && req.cookies.get(PURPOSE_COOKIE)?.value !== "phone" ? "proto" : "";
  const back = (q: string) => {
    const res = NextResponse.redirect(`${appUrl(origin)}/${ret}${q}`);
    res.cookies.delete("wm_return");
    return res;
  };

  if (searchParams.get("error")) return back("?error=spotify_denied");

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const forPhone = req.cookies.get(PURPOSE_COOKIE)?.value === "phone";
  const verifier = req.cookies.get(VERIFIER_COOKIE)?.value;
  if (!code || !state || !verifier || state !== req.cookies.get(STATE_COOKIE)?.value) {
    return back("?error=state_mismatch");
  }

  try {
    const session = await exchangeCode(code, verifier, origin);
    const res = back(forPhone ? "?phone=ready" : "");
    if (forPhone) {
      // Picked up once by /api/phone/key, which hands it to the page to copy for the shortcut.
      res.cookies.set(PHONE_KEY_COOKIE, phoneKey(session.refreshToken), { ...cookieOptions, maxAge: 600 });
      res.cookies.delete(PURPOSE_COOKIE);
    } else {
      // Ask who this is once, now, and keep it in the session.
      const me = await fetch(`${API}/me`, { headers: { Authorization: `Bearer ${session.accessToken}` }, cache: "no-store" }).catch(() => null);
      if (me) noteLimit(me);
      const profile = me?.ok ? await me.json().catch(() => null) : null;
      if (profile?.id) session.user = toSessionUser(profile);
      res.cookies.set(SESSION_COOKIE, seal(session), cookieOptions);
      res.cookies.delete(GUEST_COOKIE); // signed in with Spotify: guest mode ends
    }
    res.cookies.delete(STATE_COOKIE);
    res.cookies.delete(VERIFIER_COOKIE);
    return res;
  } catch (e: any) {
    console.error(e);
    const msg = String(e?.message || "");
    if (msg.includes("SPOTIFY_CLIENT_SECRET")) return back("?error=phone_secret");
    if (msg.includes("Missing environment variable")) return back("?error=spotify_env");
    if (msg.includes("invalid_client")) return back("?error=spotify_client");
    if (msg.includes("invalid_grant")) return back("?error=state_mismatch");
    return back("?error=spotify_token");
  }
}
