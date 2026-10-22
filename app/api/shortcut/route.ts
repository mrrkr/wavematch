import { NextRequest } from "next/server";
import { shortcutResponse } from "@/lib/shortcutFile";

export const dynamic = "force-dynamic";

export function GET(req: NextRequest) {
  return shortcutResponse(req, req.nextUrl.searchParams.get("k") || "");
}
