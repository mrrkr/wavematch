"use client";

import { useEffect, useState } from "react";

// The main color of a song's cover, for the light rays behind the app. Picks the most vivid
// common color (not just the average, which tends to come out brown) and brightens it so it
// glows on black. Spotify's and Apple's image servers allow this (CORS); if one doesn't, the
// rays keep WaveMatch red.
export const FALLBACK_COLOR = "#fa2d48";
const cache = new Map<string, string>();

function pick(data: Uint8ClampedArray): string {
  // Bucket pixels by hue; weight each by how colorful it is.
  const buckets = new Map<number, { r: number; g: number; b: number; w: number }>();
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const sat = max ? (max - min) / max : 0;
    if (max < 40) continue; // near black says nothing about the cover
    const w = 0.15 + sat * sat * (max / 255);
    let h = 0;
    if (max !== min) {
      const d = max - min;
      h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    }
    const key = sat < 0.15 ? -1 : Math.round(((h + 6) % 6) * 2); // 12 hue buckets, plus grays
    const o = buckets.get(key) ?? { r: 0, g: 0, b: 0, w: 0 };
    o.r += r * w; o.g += g * w; o.b += b * w; o.w += w;
    buckets.set(key, o);
  }
  let top: { r: number; g: number; b: number; w: number } | null = null;
  for (const v of buckets.values()) if (!top || v.w > top.w) top = v;
  if (!top || !top.w) return FALLBACK_COLOR;
  let [r, g, b] = [top.r / top.w, top.g / top.w, top.b / top.w];
  // Light enough to read as light, without washing out to white.
  const max = Math.max(r, g, b, 1);
  const lift = Math.min(3, 235 / max);
  [r, g, b] = [r * lift, g * lift, b * lift].map((x) => Math.round(Math.min(255, x)));
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

export function useCoverColor(url: string | null | undefined): string {
  const [color, setColor] = useState(() => (url && cache.get(url)) || FALLBACK_COLOR);
  useEffect(() => {
    if (!url) return setColor(FALLBACK_COLOR);
    const known = cache.get(url);
    if (known) return setColor(known);
    let live = true;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 32;
        const ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, 32, 32);
        const hex = pick(ctx.getImageData(0, 0, 32, 32).data);
        cache.set(url, hex);
        if (live) setColor(hex);
      } catch {
        if (live) setColor(FALLBACK_COLOR);
      }
    };
    img.onerror = () => live && setColor(FALLBACK_COLOR);
    img.src = url;
    return () => {
      live = false;
    };
  }, [url]);
  return color;
}
