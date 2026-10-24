import { after } from "next/server";

// WaveMatch's lasting records in Supabase (schema: supabase/migrations/0001_init.sql): who uses
// it, every song sent to Apple Music, and their iPhones. The fast, short-lived state stays in
// Redis (lib/store.ts). Only this server writes, with SUPABASE_SERVICE_ROLE_KEY; without that
// key nothing is recorded and everything else works as before. Writes run after the response
// is sent, so they never slow the website or the shortcut down.

const URL_ = (process.env.SUPABASE_URL?.trim() || "https://shseqaabjqgkrmmaoieg.supabase.co").replace(/\/+$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.SUPABASE_SECRET_KEY?.trim() || "";

export const dbConfigured = () => !!KEY;

async function upsert(table: string, rows: object, onConflict: string, ignore = false) {
  const headers: Record<string, string> = {
    apikey: KEY,
    "Content-Type": "application/json",
    Prefer: `resolution=${ignore ? "ignore" : "merge"}-duplicates,return=minimal`,
  };
  // New-style secret keys (sb_secret_…) go in apikey only; legacy ones are JWTs.
  if (!KEY.startsWith("sb_")) headers.Authorization = `Bearer ${KEY}`;
  const res = await fetch(`${URL_}/rest/v1/${table}?on_conflict=${onConflict}`, {
    method: "POST",
    headers,
    body: JSON.stringify(rows),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) console.error(`supabase ${table} ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

async function patch(path: string, values: object) {
  const headers: Record<string, string> = { apikey: KEY, "Content-Type": "application/json", Prefer: "return=minimal" };
  if (!KEY.startsWith("sb_")) headers.Authorization = `Bearer ${KEY}`;
  const res = await fetch(`${URL_}/rest/v1/${path}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(values),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) console.error(`supabase ${path.split("?")[0]} ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

async function insert(table: string, row: object) {
  const headers: Record<string, string> = { apikey: KEY, "Content-Type": "application/json", Prefer: "return=minimal" };
  if (!KEY.startsWith("sb_")) headers.Authorization = `Bearer ${KEY}`;
  const res = await fetch(`${URL_}/rest/v1/${table}`, {
    method: "POST",
    headers,
    body: JSON.stringify(row),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) console.error(`supabase ${table} ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

const later = (job: () => Promise<void>) => {
  if (!KEY) return;
  const run = () => job().catch((e) => console.error("supabase write failed", e));
  try {
    after(run);
  } catch {
    void run(); // outside a request
  }
};

export type Account = { id: string; guest: boolean };
export type Played = {
  title: string;
  artist: string;
  album?: string | null;
  artwork?: string | null;
  durationMs?: number | null;
  spotifyId?: string | null;
  /** search, spotify (Spotify's own pick), similar or queue. */
  source: string;
};

const account = (a: Account) => ({ id: a.id, kind: a.guest ? "guest" : "spotify", seen_at: new Date().toISOString() });

/** A song WaveMatch sent to Apple Music. */
export function recordPlay(a: Account, p: Played) {
  later(async () => {
    await upsert("accounts", account(a), "id");
    await insert("plays", {
      account_id: a.id,
      title: p.title.slice(0, 300),
      artist: p.artist.slice(0, 300),
      album: p.album?.slice(0, 300) || null,
      artwork: p.artwork?.slice(0, 500) || null,
      duration_ms: p.durationMs || null,
      spotify_id: p.spotifyId?.startsWith("dz") || p.spotifyId?.startsWith("am") ? null : p.spotifyId || null,
      source: p.source,
    });
  });
}

/** An iPhone running the shortcut checked in (call once in a while, not on every check-in). */
export function recordDevice(a: Account, name: string) {
  later(async () => {
    await upsert("accounts", account(a), "id");
    await upsert("devices", { account_id: a.id, name: name.slice(0, 60), last_seen_at: new Date().toISOString() }, "account_id,name");
  });
}

/** An account's 4-character code. Codes are unique, so whoever had it before (it expired) loses it. */
export function recordCode(a: Account, code: string) {
  later(async () => {
    await patch(`accounts?code=eq.${encodeURIComponent(code)}&id=neq.${encodeURIComponent(a.id)}`, { code: null });
    await upsert("accounts", { ...account(a), code }, "id");
  });
}
