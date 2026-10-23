import { NextRequest, NextResponse } from "next/server";
import { foreignOrigin } from "@/lib/http";
import { setJSON, storeConfigured } from "@/lib/store";
import { controlKey, type Control } from "@/lib/phoneSong";
import { currentUser } from "@/lib/who";

export const dynamic = "force-dynamic";

// Play/Pause on the website: the iPhone shortcut applies it to Apple Music on its next check-in.
export async function POST(req: NextRequest) {
  const bad = foreignOrigin(req);
  if (bad) return bad;
  if (!storeConfigured()) return NextResponse.json({ error: "iPhone sync storage isn't set up." }, { status: 501 });
  const who = await currentUser();
  const user = who?.id;
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const action = (await req.json().catch(() => null))?.action;
  if (action !== "pause" && action !== "play") return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  const ctl: Control = { action, at: Date.now() };
  await setJSON(controlKey(user), ctl, 120);
  return NextResponse.json({ ok: true });
}
