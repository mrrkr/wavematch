import type { MetadataRoute } from "next";

// "Add to Home Screen" turns WaveMatch into a full-screen app with its own icon.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "WaveMatch",
    short_name: "WaveMatch",
    description: "Spotify picks the song. Apple Music plays it.",
    start_url: "/",
    display: "standalone",
    background_color: "#05060a",
    theme_color: "#05060a",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
