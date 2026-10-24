import { NextRequest, NextResponse } from "next/server";
import { appUrl } from "./spotify";
import { SHORTCUT_TEMPLATE } from "./shortcutTemplate";
import { readGuestPhoneKey, readPhoneKey } from "./phone";

// iOS only imports signed shortcuts, and signing normally needs a Mac. RoutineHub's HubSign
// service (also used by the Cherri compiler) signs it for us. Each copy carries its owner's
// encrypted phone key, so it works with no setup after install.
// The signer sees only that ciphertext, which nothing but this server can decrypt.
const HUBSIGN = "https://hubsign.routinehub.services/sign";
const NAME = "WaveMatch Sync";

/** Store key for a short-lived download link id → phone key. */
export const downloadKey = (id: string) => `wm:dl:${id}`;

async function signed(origin: string, key: string): Promise<Buffer> {
  const res = await fetch(HUBSIGN, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "cherri/1.5.0" },
    body: JSON.stringify({
      shortcutName: NAME,
      shortcut: SHORTCUT_TEMPLATE.replaceAll("__WAVEMATCH_ORIGIN__", origin).replaceAll("__WAVEMATCH_KEY__", key),
    }),
    cache: "no-store",
  });
  const body = Buffer.from(await res.arrayBuffer());
  if (!res.ok || body.subarray(0, 4).toString() !== "AEA1") {
    throw new Error(`Signing failed (${res.status}): ${body.subarray(0, 200).toString()}`);
  }
  return body;
}

/** Responds with the signed shortcut for `key`. iOS opens it from Safari's downloads into Shortcuts. */
export async function shortcutResponse(req: NextRequest, key: string, name = "WaveMatch-Sync.shortcut") {
  if (!readPhoneKey(key) && !readGuestPhoneKey(key)) {
    return NextResponse.json({ error: "Open WaveMatch on your iPhone and tap the phone button to get your shortcut." }, { status: 400 });
  }
  try {
    const file = await signed(appUrl(req.nextUrl.origin), key);
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${/^[\w-]{1,40}\.shortcut$/.test(name) ? name : "WaveMatch-Sync.shortcut"}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: "Couldn't prepare the shortcut right now. Try again in a minute.", detail: String((e as Error)?.message || e) },
      { status: 502 },
    );
  }
}
