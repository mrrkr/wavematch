import { NextRequest, NextResponse } from "next/server";
import { PHONE_KEY_COOKIE, SESSION_COOKIE } from "@/lib/session";
import { foreignOrigin } from "@/lib/http";
import { GUEST_COOKIE } from "@/lib/guest";

export async function POST(req: NextRequest) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  res.cookies.delete(PHONE_KEY_COOKIE);
  res.cookies.delete(GUEST_COOKIE);
  return res;
}
