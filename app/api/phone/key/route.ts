import { NextRequest, NextResponse } from "next/server";
import { PHONE_KEY_COOKIE } from "@/lib/session";

export const dynamic = "force-dynamic";

// Hands the freshly created phone key to the page once, so it can copy it for the shortcut.
export async function GET(req: NextRequest) {
  const key = req.cookies.get(PHONE_KEY_COOKIE)?.value;
  const res = NextResponse.json(key ? { key } : { key: null }, { headers: { "Cache-Control": "no-store" } });
  if (key) res.cookies.delete(PHONE_KEY_COOKIE);
  return res;
}
