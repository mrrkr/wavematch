import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { foreignOrigin } from "@/lib/http";
import { readGuestPhoneKey, readPhoneKey } from "@/lib/phone";
import { guestCode, spotifyCode } from "@/lib/guestCode";
import { currentUser } from "@/lib/who";
import { setJSON, storeConfigured } from "@/lib/store";
import { downloadKey } from "@/lib/shortcutFile";

export const dynamic = "force-dynamic";

// Trades the phone key for a short-lived, random download link, so the key itself never
// appears in a URL (URLs end up in logs and browser history).
export async function POST(req: NextRequest) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  if (!storeConfigured()) return NextResponse.json({ error: "iPhone sync storage isn't set up." }, { status: 501 });
  const key = (await req.json().catch(() => null))?.key;
  const guest = typeof key === "string" ? readGuestPhoneKey(key) : null;
  if (typeof key !== "string" || (!readPhoneKey(key) && !guest)) {
    return NextResponse.json({ error: "Set up iPhone sync again to get a new shortcut." }, { status: 400 });
  }
  const id = crypto.randomBytes(24).toString("base64url");
  await setJSON(downloadKey(id), key, 15 * 60);
  // Named after the account's code ("WaveMatch-K7QM"), so it's clear in Shortcuts which one it is.
  const who = guest ? null : await currentUser();
  const code = guest
    ? await guestCode(guest).catch(() => null)
    : who && !who.guest
      ? await spotifyCode(who.id).catch(() => null)
      : null;
  const name = code ? `WaveMatch-${code}` : guest ? "WaveMatch-Guest" : "WaveMatch-Spotify";
  return NextResponse.json({ url: `/s/${id}/${name}.shortcut`, name, code }, { headers: { "Cache-Control": "no-store" } });
}
