import { DEVELOPER, INSTAGRAM, INSTAGRAM_HANDLE, INSTAGRAM_ICON, LINKEDIN, LINKEDIN_ICON } from "./credit";

// The page Safari shows when the shortcut's download link is opened (the QR code, the Home Screen
// app handing off to Safari, "Download not starting?"). Signing the shortcut takes a few seconds,
// and a bare download link shows a black page meanwhile, so this page comes first: WaveMatch at
// the top, a moving wave while it gets ready, then what to tap. It starts the download itself
// (`getUrl`); the page stays put while Safari asks to download.

export type DownloadState = "loading" | "expired" | "failed";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function downloadPage({ state, name, getUrl }: { state: DownloadState; name: string; getUrl: string }): string {
  const credit = [
    `<span>Developed by <b>${esc(DEVELOPER)}</b></span>`,
    `<a href="${esc(INSTAGRAM)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(DEVELOPER)} on Instagram"><svg viewBox="0 0 24 24" aria-hidden="true">${INSTAGRAM_ICON}</svg>@${esc(INSTAGRAM_HANDLE)}</a>`,
    LINKEDIN
      ? `<a href="${esc(LINKEDIN)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(DEVELOPER)} on LinkedIn"><svg viewBox="0 0 24 24" aria-hidden="true">${LINKEDIN_ICON}</svg>LinkedIn</a>`
      : "",
  ].join("");

  const body =
    state === "expired"
      ? `<h2>This link expired</h2>
         <p>Download links last 15 minutes. Open WaveMatch, tap <b>iPhone Sync</b>, and get a new one.</p>
         <a class="btn" href="/">Open WaveMatch</a>`
      : state === "failed"
        ? `<h2>Couldn't prepare your shortcut</h2>
           <p>Something went wrong on our side. Try again in a minute.</p>
           <a class="btn" href="${esc(getUrl)}">Try again</a>`
        : `<div id="loading">
             <h2>Getting your shortcut ready…</h2>
             <p><b>${esc(name)}</b>, made for your account. This takes a few seconds.</p>
           </div>
           <div id="ready" hidden>
             <h2>Add it to Shortcuts</h2>
             <ol>
               <li>Tap <b>Download</b> when Safari asks.</li>
               <li>Tap the <b>↓</b> in the address bar (or open <b>Files → Downloads</b>), then <b>${esc(name)}</b>.</li>
               <li>Tap <b>Add Shortcut</b>, then run it.</li>
             </ol>
             <a class="btn ghost" href="${esc(getUrl)}">Download again</a>
           </div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#000000">
<meta name="robots" content="noindex">
<title>WaveMatch Sync</title>
<link rel="icon" href="/icon-192.png">
<link rel="apple-touch-icon" href="/icon-192.png">
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #000; color: #fff; }
  body {
    min-height: 100dvh; display: flex; flex-direction: column; align-items: center; justify-content: space-between;
    padding: max(28px, env(safe-area-inset-top)) 20px max(20px, env(safe-area-inset-bottom));
    font: 17px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased; text-align: center;
    background:
      radial-gradient(60% 40% at 20% 0%, rgba(30,215,96,.18), transparent 70%),
      radial-gradient(60% 40% at 80% 0%, rgba(250,45,72,.22), transparent 70%),
      #000;
  }
  header { display: flex; flex-direction: column; align-items: center; gap: 12px; }
  header img { width: 72px; height: 72px; border-radius: 18px; box-shadow: 0 0 0 1px rgba(255,255,255,.08), 0 20px 50px -14px rgba(250,45,72,.6); }
  header h1 { margin: 0; font-size: 30px; font-weight: 700; letter-spacing: -.02em; line-height: 1; }
  header span { font-size: 15px; color: rgba(235,235,245,.6); }
  main { width: 100%; max-width: 360px; display: flex; flex-direction: column; align-items: center; }
  .wave { width: 168px; height: 44px; overflow: hidden; margin-bottom: 26px; }
  .wave path { animation: flow 1.4s linear infinite; }
  @keyframes flow { to { transform: translateX(-48px); } }
  @media (prefers-reduced-motion: reduce) { .wave path { animation: none; } }
  h2 { margin: 0 0 8px; font-size: 22px; font-weight: 700; letter-spacing: -.01em; }
  p { margin: 0; color: rgba(235,235,245,.6); font-size: 15px; }
  p b { color: #fff; font-weight: 600; }
  ol { margin: 14px 0 0; padding: 0; list-style: none; counter-reset: s; text-align: left; }
  ol li { counter-increment: s; position: relative; padding: 10px 0 10px 40px; font-size: 15px; color: rgba(235,235,245,.75); border-top: 1px solid rgba(255,255,255,.08); }
  ol li:first-child { border-top: 0; }
  ol li::before { content: counter(s); position: absolute; left: 0; top: 9px; width: 26px; height: 26px; border-radius: 50%; background: rgba(255,255,255,.1); color: #fff; font-weight: 700; font-size: 14px; line-height: 26px; text-align: center; }
  ol b { color: #fff; }
  .btn { display: inline-flex; align-items: center; justify-content: center; margin-top: 22px; height: 48px; padding: 0 26px; border-radius: 999px; background: #fff; color: #000; font-weight: 600; text-decoration: none; }
  .btn.ghost { background: rgba(255,255,255,.1); color: #fff; }
  footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 10px; font-size: 12px; color: rgba(255,255,255,.45); }
  footer b { color: rgba(255,255,255,.75); font-weight: 600; }
  footer a { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 999px; color: rgba(255,255,255,.6); text-decoration: none; }
  footer a:active { background: rgba(255,255,255,.1); }
  footer svg { width: 16px; height: 16px; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
  <header>
    <img src="/icon-192.png" alt="">
    <h1>WaveMatch</h1>
    <span>WaveMatch Sync for iPhone</span>
  </header>
  <main>
    <svg class="wave" viewBox="0 0 168 44" aria-hidden="true">
      <defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="168" y2="0"><stop offset="0" stop-color="#1ed760"/><stop offset="1" stop-color="#fa2d48"/></linearGradient></defs>
      <path d="M-4 22 q12 -16 24 0 t24 0 t24 0 t24 0 t24 0 t24 0 t24 0 t24 0 t24 0 t24 0 t24 0" fill="none" stroke="url(#g)" stroke-width="4" stroke-linecap="round"/>
    </svg>
    ${body}
  </main>
  <footer>${credit}</footer>
${
  state === "loading"
    ? `<script>
  // Let the page show first, then ask for the file: Safari stays on this page and asks to download.
  setTimeout(function () { location.href = ${JSON.stringify(getUrl)}; }, 500);
  // Signing takes a few seconds; by then Safari is asking. Show what to tap.
  setTimeout(function () {
    document.getElementById("loading").hidden = true;
    document.getElementById("ready").hidden = false;
  }, 6500);
</script>`
    : ""
}
</body>
</html>`;
}
