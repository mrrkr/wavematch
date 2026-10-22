import { NextRequest } from "next/server";
import { shortcutResponse } from "@/lib/shortcutFile";

export const dynamic = "force-dynamic";

// /s/<phone key>/WaveMatch-Sync.shortcut: a URL that ends in .shortcut, so Safari treats it as one.
export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  return shortcutResponse(req, decodeURIComponent((await params).key));
}
