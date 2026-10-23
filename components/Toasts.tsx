"use client";

import { AlertIcon } from "./Icons";

export type Toast = { id: string; text: string; tone: "info" | "error" };

// Banners drop in from the top, clear of the MiniPlayer and tab bar.
export default function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-50 flex flex-col items-center gap-2 px-4 pt-[max(.75rem,env(safe-area-inset-top))]"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="wm-glass flex w-full max-w-md items-start gap-2.5 rounded-2xl px-4 py-3 text-[15px] text-white"
          style={{ animation: "wm-toast .45s cubic-bezier(.32,.72,0,1)" }}
        >
          {t.tone === "error" && <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-apple" />}
          <span>{t.text}</span>
        </div>
      ))}
      <style>{`@keyframes wm-toast{from{opacity:0;transform:translateY(-16px) scale(.97)}to{opacity:1;transform:none}}@media (prefers-reduced-motion: reduce){[aria-live] > div{animation:none!important}}`}</style>
    </div>
  );
}
