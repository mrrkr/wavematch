// Tiny Redis client for Upstash's REST API (Vercel → Storage → Upstash Redis fills in these
// env vars). Used to pass messages between the website and the iPhone shortcut.
// Without the env vars every call is a no-op, and iPhone sync just follows Spotify.

function config() {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)?.trim();
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN)?.trim();
  return url && token ? { url: url.replace(/\/+$/, ""), token } : null;
}

export const storeConfigured = () => !!config();

async function command(args: (string | number)[]): Promise<any> {
  const c = config();
  if (!c) return null;
  const res = await fetch(c.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Store request failed (${res.status})`);
  return (await res.json()).result;
}

export async function getJSON<T>(key: string): Promise<T | null> {
  const v = await command(["GET", key]);
  try {
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

/** Reads several values in one request. */
export async function getManyJSON(keys: string[]): Promise<unknown[]> {
  const vs: (string | null)[] = (await command(["MGET", ...keys])) ?? [];
  return keys.map((_, i) => {
    try {
      return vs[i] ? JSON.parse(vs[i]!) : null;
    } catch {
      return null;
    }
  });
}

export async function setJSON(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  await command(["SET", key, JSON.stringify(value), "EX", ttlSeconds]);
}

/** Reads a value and deletes it, so it's handled once. */
export async function takeJSON<T>(key: string): Promise<T | null> {
  const v = await command(["GETDEL", key]);
  try {
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

/** Sets a value only if the key is free. True if it was set. */
export async function claimJSON(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
  return (await command(["SET", key, JSON.stringify(value), "EX", ttlSeconds, "NX"])) === "OK";
}

/** Counts something per window (e.g. attempts per IP). Returns the count so far. */
export async function countUp(key: string, windowSeconds: number): Promise<number> {
  const n = Number(await command(["INCR", key])) || 0;
  if (n === 1) await command(["EXPIRE", key, windowSeconds]);
  return n;
}
