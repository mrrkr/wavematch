import crypto from "crypto";
import { appUrl } from "./spotify";

// Apple Music developer token: an ES256 JWT signed with your MusicKit private key (.p8).
// Generated on the server so the private key never reaches the browser.

let cached: { token: string; exp: number } | null = null;

function privateKey(): string {
  const raw = process.env.APPLE_MUSIC_PRIVATE_KEY;
  if (!raw) throw new Error("Missing environment variable APPLE_MUSIC_PRIVATE_KEY");
  if (raw.includes("BEGIN PRIVATE KEY")) return raw.replace(/\\n/g, "\n");
  return Buffer.from(raw, "base64").toString("utf8");
}

const b64url = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");

export function getDeveloperToken(): { token: string; exp: number } {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - now > 60 * 60 * 24) return cached;

  const teamId = process.env.APPLE_TEAM_ID;
  const keyId = process.env.APPLE_KEY_ID;
  if (!teamId || !keyId) throw new Error("Missing APPLE_TEAM_ID or APPLE_KEY_ID");

  const exp = now + 60 * 60 * 24 * 30; // 30 days (Apple allows up to 6 months)
  const origins = [appUrl()];
  if (process.env.NODE_ENV !== "production") origins.push("http://127.0.0.1:3000", "http://localhost:3000");

  const input = `${b64url({ alg: "ES256", kid: keyId })}.${b64url({ iss: teamId, iat: now, exp, origin: origins })}`;
  const signature = crypto.sign("sha256", Buffer.from(input), { key: privateKey(), dsaEncoding: "ieee-p1363" });
  cached = { token: `${input}.${signature.toString("base64url")}`, exp };
  return cached;
}
