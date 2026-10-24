"use client";

import { useMemo } from "react";
import QRCode from "qrcode";

// A QR code for installing the shortcut from a computer: the iPhone's camera opens the link in
// Safari, which downloads the shortcut. Black and white, with WaveMatch's wave in the middle,
// gently moving. (The highest error correction lets the middle be covered and still scan.)

const LOGO = 0.26; // share of the width covered by the logo

export default function ShortcutQR({ url, size = 232 }: { url: string; size?: number }) {
  const qr = useMemo(() => {
    const q = QRCode.create(url, { errorCorrectionLevel: "H" });
    const n = q.modules.size;
    const lo = Math.floor((n * (1 - LOGO)) / 2);
    const hi = n - lo;
    let d = "";
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        if (!q.modules.get(y, x)) continue;
        if (x >= lo && x < hi && y >= lo && y < hi) continue; // under the logo
        d += `M${x} ${y}h1v1h-1z`;
      }
    return { n, d, lo, hi };
  }, [url]);

  const { n, lo, hi } = qr;
  const pad = 2; // quiet zone, in modules
  const box = hi - lo;
  // A "~" about one and a half waves wide, like the app icon. Four waves are drawn and slid left
  // by one wavelength, over and over, so it seems to flow.
  const len = box * 0.38;
  const wave = (mid: number, amp: number) => {
    let p = `M0 ${mid}`;
    for (let i = 0; i < 8; i++) {
      const x = (i * len) / 2;
      // A quadratic curve's middle reaches half way to its control point.
      p += ` Q${x + len / 4} ${i % 2 ? mid + amp * 2 : mid - amp * 2} ${x + len / 2} ${mid}`;
    }
    return p;
  };

  return (
    <svg
      viewBox={`${-pad} ${-pad} ${n + pad * 2} ${n + pad * 2}`}
      width={size}
      height={size}
      role="img"
      aria-label="QR code to install WaveMatch Sync on your iPhone"
      className="rounded-2xl bg-white"
    >
      <style>{`
        @keyframes wm-qr-wave { from { transform: translateX(0); } to { transform: translateX(-${len}px); } }
        .wm-qr-wave { animation: wm-qr-wave 1.6s linear infinite; }
        @media (prefers-reduced-motion: reduce) { .wm-qr-wave { animation: none; } }
      `}</style>
      <path d={qr.d} fill="#000" />
      <g transform={`translate(${lo} ${lo})`}>
        <rect x={0.4} y={0.4} width={box - 0.8} height={box - 0.8} rx={box * 0.22} fill="#000" />
        <clipPath id="wm-qr-clip">
          <rect x={box * 0.19} y={0} width={box * 0.62} height={box} />
        </clipPath>
        <g clipPath="url(#wm-qr-clip)">
          <g transform={`translate(${box * 0.19} 0)`}>
            <path
              className="wm-qr-wave"
              d={wave(box / 2, box * 0.11)}
              fill="none"
              stroke="#fff"
              strokeWidth={box * 0.085}
              strokeLinecap="round"
            />
          </g>
        </g>
      </g>
    </svg>
  );
}
