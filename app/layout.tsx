import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "WaveMatch",
  description: "Browse with Spotify. Listen on Apple Music.",
  appleWebApp: { capable: true, title: "WaveMatch", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
  // Behave like an app: no pinch or auto zoom.
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">
        <div className="aurora" aria-hidden>
          <span />
          <span />
          <span />
        </div>
        {children}
      </body>
    </html>
  );
}
