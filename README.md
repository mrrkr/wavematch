# WaveMatch

Spotify picks the music, Apple Music on your iPhone plays it.

Spotify plays on one of your devices (a computer is best, and it can be muted) and its own algorithm decides what comes next. The **WaveMatch Sync** iOS shortcut watches your Spotify and plays the same song in the Apple Music app on your iPhone. The website is the remote: search, your library, Next / Previous, shuffle, repeat, devices, volume, and **Similar Songs**, which has Spotify line up songs like the current one.

Every open copy of the site (computer and iPhone) reads Spotify's state every few seconds, so a change made anywhere shows up everywhere without a refresh.

## Stack

- Next.js 15 (App Router, route handlers as the backend) + React 19 + Tailwind CSS 3
- Spotify Web API (playback control through Spotify Connect)
- iTunes Search API (finds the Apple Music version of a song, no Apple sign-in)
- Upstash Redis for the iPhone link (presence, songs picked on the site, play/pause)
- The iOS shortcut is written in [Cherri](https://github.com/electrikmilk/cherri) and signed at download

## Project structure

```
app/
  page.tsx                          Sign in with Spotify → the app
  callback/route.ts                 Spotify OAuth redirect
  api/auth/spotify/login            Starts Spotify OAuth (PKCE; ?for=phone gets the shortcut its own grant)
  api/auth/logout                   Clears the session
  api/spotify/[...path]             Read-only allowlisted proxy to the Spotify Web API
  api/spotify/play                  Play songs or a playlist on the listener's Spotify
  api/spotify/player/[action]       next / previous / pause / play / seek / volume / shuffle / repeat / transfer
  api/spotify/radio                 Similar Songs: lets Spotify's autoplay fill Up Next from the current song
  api/phone                         Polled by the shortcut: what to play in Apple Music, plus pause/play
  api/phone/{status,send,control}   iPhone presence, send a song (no Spotify device), play/pause
  api/phone/{key,download}          Shortcut setup: encrypted key → 15-minute download link
  s/[id]/[file]                     The signed .shortcut file for a download link
components/
  Dashboard.tsx   Spotify state sync, controls, phone + desktop layouts
  Player.tsx      MiniPlayer, Now Playing, desktop bar, Up Next, device picker, liquid waveform
  Home.tsx, Library.tsx, Onboarding.tsx, PhoneSync.tsx
lib/
  spotify.ts, session.ts       OAuth, encrypted httpOnly session cookie, token refresh
  spotifyPlayer.ts             Spotify Connect playback with device wake-up
  phone.ts, phoneSong.ts       Shortcut key and song payloads
  http.ts                      Same-origin check for every state-changing POST
shortcut/WaveMatch.cherri      Shortcut source (python3 scripts/build-shortcut.py → lib/shortcutTemplate.ts)
```

## Security

- Only Spotify is signed in to. Apple Music needs no login: the shortcut uses the Music app that is already signed in on the iPhone.
- Spotify tokens live only in an httpOnly, SameSite=Lax cookie (AES-256-GCM encrypted with `SESSION_SECRET`).
- The shortcut gets its own Spotify grant with read-only playback scopes, stored encrypted inside the shortcut. That key never appears in a URL: the site trades it for a random 15-minute download link.
- Every POST that changes something checks the request comes from the site itself (no cross-site requests).
- Security headers on every page: CSP, `frame-ancestors 'none'`, HSTS, `nosniff`, `no-referrer`, Permissions-Policy.

## Setup

### Spotify

In the [Spotify dashboard](https://developer.spotify.com/dashboard):

- Redirect URIs: `https://wavematch-bay.vercel.app/callback` and, for local dev, `http://127.0.0.1:3000/callback`.
- Development Mode: the app owner needs Premium, and only users added under *User Management* can sign in. Playback control needs Premium.

### Environment variables

Copy `.env.example` to `.env.local` and fill it in. In Vercel, add the same variables under *Project → Settings → Environment Variables*.

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_APP_URL` | `https://wavematch-bay.vercel.app` (local: `http://127.0.0.1:3000`) |
| `SPOTIFY_CLIENT_ID` | From the Spotify dashboard |
| `SPOTIFY_CLIENT_SECRET` | From the Spotify dashboard (the iPhone shortcut's sign-in) |
| `SPOTIFY_REDIRECT_URI` | `https://wavematch-bay.vercel.app/callback` |
| `SESSION_SECRET` | `openssl rand -base64 48` |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Upstash Redis (Vercel's Upstash integration sets these) |

### Run

```bash
npm install
npm run dev        # http://127.0.0.1:3000
```

## Using it

1. Open Spotify on your computer (mute it if you like). An iPhone can only play one music app at a time, so Spotify must play somewhere else.
2. On the iPhone, open the site, tap **iPhone Sync**, install the shortcut and run it.
3. Pick songs anywhere. A song from Search or Recently Played starts Spotify's algorithm from that song; Next is Spotify's next.

Keyboard on the computer: Space = play/pause, Shift+→ / Shift+← = next / previous.

## Known limits

- Spotify only lets Development Mode apps read playlists the user owns or collaborates on.
- If Spotify's autoplay is off, Similar Songs queues more songs by the same artist instead.
- iOS stops long-running shortcuts eventually; an Automation (When Spotify is opened → Run WaveMatch Sync) restarts it.
