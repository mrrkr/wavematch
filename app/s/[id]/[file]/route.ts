import { NextRequest, NextResponse } from "next/server";
import { downloadKey, shortcutResponse } from "@/lib/shortcutFile";
import { getJSON } from "@/lib/store";

export const dynamic = "force-dynamic";

// /s/<download id>/WaveMatch-Sync.shortcut: a URL that ends in .shortcut, so Safari treats it as
// one. The id is a 15-minute link from /api/phone/download; the phone key never goes in a URL.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  const key = /^[A-Za-z0-9_-]{32}$/.test(id) ? await getJSON<string>(downloadKey(id)).catch(() => null) : null;
  if (!key) {
    return NextResponse.json(
      { error: "This download link expired. Open WaveMatch, tap the iPhone card, and download the shortcut again." },
      { status: 410 },
    );
  }
  return shortcutResponse(req, key);
}
