import crypto from "crypto";
import { claimJSON, getJSON, setJSON } from "./store";
import { guestUser } from "./guest";
import { recordGuestCode } from "./db";

// Each guest gets a 4-character code of letters and digits, e.g. "K7QM". Typing it on another computer or phone joins the same guest
// session, so it controls the same iPhone. It's only a short way to share the session: guesses
// are limited per IP (see /api/guest/join), and it can only pick songs on that iPhone.
const TTL = 90 * 24 * 60 * 60;
const codeKey = (code: string) => `wm:code:${code}`;
const ownCodeKey = (user: string) => `wm:gcode:${user}`;
// No 0/O, 1/I/L: easy to read off a screen and type.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE = /^[0-9A-Z]{4}$/;
/** What someone typed, as a code: capitals, no spaces or dashes. */
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 4);
const newCode = () => {
  for (;;) {
    const c = Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join("");
    if (/[A-Z]/.test(c) && /\d/.test(c)) return c; // always both letters and digits
  }
};

/** This guest's code, made the first time it's asked for. Null if storage isn't set up. */
export async function guestCode(id: string): Promise<string | null> {
  const user = guestUser(id);
  const mine = await getJSON<string>(ownCodeKey(user));
  // Codes from before letters were added (all digits) are replaced with a new one.
  if (mine && /[A-Z]/.test(mine) && (await getJSON<string>(codeKey(mine))) === id) return mine;
  for (let i = 0; i < 20; i++) {
    const code = newCode();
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
  const c = cleanCode(code);
  return CODE.test(c) ? getJSON<string>(codeKey(c)) : null;
}
