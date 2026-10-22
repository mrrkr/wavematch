import type { AppleSong, Track } from "./client/types";

// Pure Spotify→Apple scoring, shared by the browser matcher and the iPhone sync endpoint.

export const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s*[\(\[].*?[\)\]]/g, "") // (feat. x), [Remastered]
    .replace(/\s+-\s+.*(remaster|version|edit|mix|live|mono|stereo).*$/i, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function similarity(a: string, b: string): number {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.includes(y) || y.includes(x)) return 0.85;
  const xs = new Set(x.split(" "));
  const ys = new Set(y.split(" "));
  const inter = [...xs].filter((w) => ys.has(w)).length;
  return inter / new Set([...xs, ...ys]).size;
}

export function score(t: Track, s: AppleSong): number {
  const name = similarity(t.name, s.name);
  const artist = Math.max(0, ...t.artists.map((a) => similarity(a, s.artist)), similarity(t.artists.join(" "), s.artist));
  const diff = Math.abs(t.durationMs - s.durationMs);
  const duration = !t.durationMs || !s.durationMs ? 0.5 : diff < 3000 ? 1 : diff < 10000 ? 0.6 : diff < 30000 ? 0.2 : 0;
  return name * 0.5 + artist * 0.35 + duration * 0.15;
}

export function best(t: Track, songs: AppleSong[], threshold: number): AppleSong | null {
  let top: AppleSong | null = null;
  let topScore = threshold;
  for (const s of songs) {
    const sc = score(t, s);
    if (sc >= topScore) {
      top = s;
      topScore = sc;
    }
  }
  return top;
}
