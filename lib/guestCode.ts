import crypto from "crypto";
import { claimJSON, getJSON, setJSON, takeJSON } from "./store";
import { guestUser } from "./guest";
import { recordCode } from "./db";

// Every account gets a 4-character code of letters and digits, e.g. "K7QM": guests and Spotify
// sign-ins alike. It's shown on the website, in the shortcut's name and when the shortcut starts.
// A guest's code also joins that guest session from another computer or phone, so it controls the
// same iPhone (guesses are limited per IP, see /api/guest/join). A Spotify account's code doesn't
// sign anyone in: that takes Spotify's own sign-in.
const TTL = 90 * 24 * 60 * 60; // renewed whenever the code is looked up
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
const SPOTIFY = "sp:";

/** The code of account `user`; `owner` is what the code points back to. */
async function codeFor(user: string, owner: string, guest: boolean): Promise<string | null> {
  const mine = await getJSON<string>(ownCodeKey(user));
  // Codes from before letters were added (all digits) are replaced with a new one.
  if (mine && /[A-Z]/.test(mine) && (await getJSON<string>(codeKey(mine))) === owner) {
    await Promise.all([setJSON(codeKey(mine), owner, TTL), setJSON(ownCodeKey(user), mine, TTL)]).catch(() => {});
    return mine;
  }
  for (let i = 0; i < 20; i++) {
    const code = newCode();
    if (!(await claimJSON(codeKey(code), owner, TTL))) continue; // taken: try another
    if (mine || !(await claimJSON(ownCodeKey(user), code, TTL))) {
      // Replacing an old code, or another request (pages ask in parallel) gave this account
      // one first: keep that one and let ours go.
      if (!mine) {
        await takeJSON(codeKey(code)).catch(() => null);
        return getJSON<string>(ownCodeKey(user));
      }
      await setJSON(ownCodeKey(user), code, TTL);
    }
    recordCode({ id: user, guest }, code);
    return code;
  }
  return null;
}

/** A guest's code (by the guest's own id), made the first time it's asked for. Null if storage isn't set up. */
export const guestCode = (id: string) => codeFor(guestUser(id), id, true);

/** A Spotify account's code (by its WaveMatch user id). */
export const spotifyCode = (user: string) => codeFor(user, SPOTIFY + user, false);

/** Whoever is using the website: their code. */
export const codeOf = (who: { id: string; guest: boolean }, guestRawId: string | null) =>
  who.guest ? (guestRawId ? guestCode(guestRawId) : Promise.resolve(null)) : spotifyCode(who.id);

/** Who a code belongs to: a guest (their id, to join) or a Spotify account. */
export async function ownerOfCode(code: string): Promise<{ guest: string } | { spotify: string } | null> {
  const c = cleanCode(code);
  const owner = CODE.test(c) ? await getJSON<string>(codeKey(c)) : null;
  if (!owner) return null;
  return owner.startsWith(SPOTIFY) ? { spotify: owner.slice(SPOTIFY.length) } : { guest: owner };
}
