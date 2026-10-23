import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { foreignOrigin } from "@/lib/http";
import { readGuestPhoneKey, readPhoneKey } from "@/lib/phone";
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
  if (typeof key !== "string" || (!readPhoneKey(key) && !readGuestPhoneKey(key))) {
    return NextResponse.json({ error: "Set up iPhone sync again to get a new shortcut." }, { status: 400 });
  }
  const id = crypto.randomBytes(24).toString("base64url");
  await setJSON(downloadKey(id), key, 15 * 60);
  return NextResponse.json({ url: `/s/${id}/WaveMatch-Sync.shortcut` }, { headers: { "Cache-Control": "no-store" } });
}
