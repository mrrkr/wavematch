import { NextRequest, NextResponse } from "next/server";
import { PHONE_KEY_COOKIE, SESSION_COOKIE } from "@/lib/session";
import { foreignOrigin } from "@/lib/http";

export async function POST(req: NextRequest) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  res.cookies.delete(PHONE_KEY_COOKIE);
  return res;
}
