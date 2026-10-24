import { NextRequest, NextResponse } from "next/server";
import { downloadKey, shortcutResponse } from "@/lib/shortcutFile";
import { downloadPage, type DownloadState } from "@/lib/downloadPage";
import { getJSON } from "@/lib/store";

export const dynamic = "force-dynamic";

// /s/<download id>/WaveMatch-K7QM.shortcut: a URL that ends in .shortcut, so Safari treats it as
// one. The id is a 15-minute link from /api/phone/download; the phone key never goes in a URL.
// Opened in Safari (the QR code, the Home Screen app's hand-off), it first shows a loading page,
// which then asks for the file itself (?get=1). Fetched by the website, it's the file straight away.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await params;
  const name = decodeURIComponent(file);
  const q = req.nextUrl.searchParams;
  const browser = !q.has("get") && (req.headers.get("accept") || "").includes("text/html");
  const page = (state: DownloadState, status = 200) =>
    new NextResponse(downloadPage({ state, name: name.replace(/\.shortcut$/, ""), getUrl: `${req.nextUrl.pathname}?get=1` }), {
      status,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
    });

  const key = /^[A-Za-z0-9_-]{32}$/.test(id) ? await getJSON<string>(downloadKey(id)).catch(() => null) : null;
  const opened = (req.headers.get("accept") || "").includes("text/html");
  if (!key) {
    if (opened) return page("expired", 410);
    return NextResponse.json(
      { error: "This download link expired. Open WaveMatch, tap the iPhone card, and download the shortcut again." },
      { status: 410 },
    );
  }
  if (browser) return page(q.has("failed") ? "failed" : "loading");
  // The file's name becomes the shortcut's name in the Shortcuts app, e.g. "WaveMatch-K7QM".
  const res = await shortcutResponse(req, key, name);
  // Safari asked for the file from the loading page and it failed: back to that page, saying so.
  if (!res.ok && opened) return new NextResponse(null, { status: 303, headers: { Location: `${req.nextUrl.pathname}?failed=1` } });
  return res;
}
