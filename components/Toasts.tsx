"use client";

import { AlertIcon } from "./Icons";

export type Toast = { id: string; text: string; tone: "info" | "error" };

export default function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex flex-col items-center gap-2 px-4" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex max-w-md items-start gap-2.5 rounded-2xl border border-white/15 bg-[#14151c]/90 px-4 py-3 text-sm text-white/90 shadow-glass backdrop-blur-xl ${
            t.tone === "error" ? "border-apple/40" : ""
          }`}
          style={{ animation: "wm-toast .45s cubic-bezier(.16,1,.3,1)" }}
        >
          {t.tone === "error" && <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-apple" />}
          <span>{t.text}</span>
        </div>
      ))}
      <style>{`@keyframes wm-toast{from{opacity:0;transform:translateY(12px) scale(.97)}to{opacity:1;transform:none}}`}</style>
    </div>
  );
}
