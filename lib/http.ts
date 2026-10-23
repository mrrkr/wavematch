import { NextRequest, NextResponse } from "next/server";

/**
 * Requests that change something must come from WaveMatch's own pages. Browsers always send
 * Origin on POST, so a missing or foreign Origin is refused (blocks cross-site requests).
 */
export function foreignOrigin(req: NextRequest): NextResponse | null {
  const origin = req.headers.get("origin");
  if (origin && origin === req.nextUrl.origin) return null;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (origin && host && new URL(origin).host === host) return null;
  return NextResponse.json({ error: "forbidden" }, { status: 403 });
}
