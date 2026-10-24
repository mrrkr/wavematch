import crypto from "crypto";
import { claimJSON, getJSON, setJSON } from "./store";
import { guestUser } from "./guest";
import { recordGuestCode } from "./db";

// Each guest gets a 4-digit code. Typing it on another computer or phone joins the same guest
// session, so it controls the same iPhone. It's only a short way to share the session: guesses
// are limited per IP (see /api/guest/join), and it can only pick songs on that iPhone.
const TTL = 90 * 24 * 60 * 60;
const codeKey = (code: string) => `wm:code:${code}`;
const ownCodeKey = (user: string) => `wm:gcode:${user}`;
export const CODE = /^\d{4}$/;

/** This guest's code, made the first time it's asked for. Null if storage isn't set up. */
export async function guestCode(id: string): Promise<string | null> {
  const user = guestUser(id);
  const mine = await getJSON<string>(ownCodeKey(user));
  if (mine && (await getJSON<string>(codeKey(mine))) === id) return mine;
  for (let i = 0; i < 20; i++) {
    const code = String(crypto.randomInt(1000, 10000));
    if (await claimJSON(codeKey(code), id, TTL)) {
      await setJSON(ownCodeKey(user), code, TTL);
      recordGuestCode(user, code);
      return code;
    }
  }
  return null;
}

/** The guest id a code belongs to, or null. */
export async function guestForCode(code: string): Promise<string | null> {
  return CODE.test(code) ? getJSON<string>(codeKey(code)) : null;
}
