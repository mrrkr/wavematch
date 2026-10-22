# WaveMatch

Browse with Spotify, listen on Apple Music. WaveMatch reads your Spotify library (playlists, recently played, liked songs), finds each track in the Apple Music catalog (ISRC first, then title + artist), and plays it through MusicKit. Next, Previous and auto-advance always follow the Spotify list.

**Both subscriptions are required.** Users must have Spotify Premium *and* an active Apple Music subscription, or the app stops at the connect screen with an explanation.

## Stack

- Next.js 15 (App Router, route handlers as the backend) + React 19 + Tailwind CSS 3
- GSAP for transitions (the artwork "bridge" from the Spotify list into the Apple Music player)
- Spotify Web API (OAuth authorization code flow) and Web Playback SDK (Premium check only)
- Apple MusicKit JS v3 + Apple Music API

## Project structure

```
app/
  page.tsx                         Connect screen → player
  callback/route.ts                Spotify OAuth redirect (…/callback)
  api/auth/spotify/login/route.ts  Starts Spotify OAuth with PKCE (CSRF state cookie)
  api/auth/logout/route.ts         Clears the session
  api/spotify/status/route.ts      Who is signed in (+ plan, when Spotify provides it)
  api/spotify/token/route.ts       Short-lived access token for the Premium check
  api/spotify/[...path]/route.ts   Read-only allowlisted proxy to the Spotify Web API
  api/apple/developer-token/route.ts  Signs the Apple Music developer token (ES256)
components/
  Onboarding.tsx   Two-step connect + Premium / subscription gate
  Dashboard.tsx    Queue state, MusicKit events, auto-advance, bridge animation
  Library.tsx      Left: Spotify playlists / recent / liked
  PlayerPanel.tsx  Right: Apple Music now playing, controls, volume, Up next
lib/
  session.ts       AES-256-GCM encrypted httpOnly cookie holding Spotify tokens
  spotify.ts       Token exchange, silent refresh, authenticated fetch
  appleToken.ts    Developer token signing
  client/match.ts  Spotify → Apple Music matching (ISRC, then scored search)
  client/musickit.ts  MusicKit loader + subscription check
  client/premium.ts   Spotify Premium check via the Web Playback SDK
```

## How tokens are handled

- Spotify login uses the Authorization Code flow with PKCE, so no client secret is needed or stored.
- Spotify access + refresh tokens are stored only in an httpOnly, SameSite=Lax cookie (AES-256-GCM encrypted when `SESSION_SECRET` is set). Browser JavaScript can't read the refresh token.
- Every Spotify call goes through `/api/spotify/*`, which refreshes the access token when it has under a minute left (or after a 401) and re-saves the cookie, so expiry is invisible to the user.
- The Apple Music developer token is signed on the server from your `.p8` key; the key never leaves the server. MusicKit stores the user's Music User Token itself.

## Setup

### 1. Spotify

In the [Spotify dashboard](https://developer.spotify.com/dashboard) for the WaveMatch app:

- Redirect URIs: `https://wavematch-bay.vercel.app/callback` and, for local dev, `http://127.0.0.1:3000/callback` (Spotify rejects `localhost`).
- APIs: Web API and Web Playback SDK (already enabled).
- **Development Mode limits (Feb 2026 rules):** the app owner's account must have Premium, and only users you add under *User Management* (max 5) can sign in. To open WaveMatch to the public you must apply for Extended Quota Mode.

### 2. Apple Music

Requires a paid [Apple Developer Program](https://developer.apple.com/programs/) membership.

1. *Certificates, Identifiers & Profiles → Identifiers → +* → **Media IDs**, create one (e.g. `media.app.wavematch`) with MusicKit enabled.
2. *Keys → +*, enable **Media Services (MusicKit, ShazamKit…)**, pick the Media ID, download `AuthKey_XXXXXXXXXX.p8` (downloadable once).
3. Note your **Key ID** (from the key) and **Team ID** (top-right of the developer portal / Membership page).

### 3. Environment variables

Copy `.env.example` to `.env.local` and fill it in. In Vercel, add the same variables under *Project → Settings → Environment Variables*.

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_APP_URL` | `https://wavematch-bay.vercel.app` (local: `http://127.0.0.1:3000`) |
| `SPOTIFY_CLIENT_ID` | From the Spotify dashboard |
| `SPOTIFY_REDIRECT_URI` | `https://wavematch-bay.vercel.app/callback` (local: `http://127.0.0.1:3000/callback`) |
| `SESSION_SECRET` | Optional, recommended. `openssl rand -base64 48`; encrypts the session cookie |
| `APPLE_TEAM_ID` | Apple Team ID |
| `APPLE_KEY_ID` | MusicKit key ID |
| `APPLE_MUSIC_PRIVATE_KEY` | `base64 -i AuthKey_XXXX.p8 \| tr -d '\n'` (or the PEM with `\n` escapes) |

### 4. Run

```bash
npm install
npm run dev        # http://127.0.0.1:3000
```

Deploy: push to GitHub, import into Vercel (framework auto-detected), add the env vars, deploy.

## Known limits

- Spotify only lets Development Mode apps read the items of playlists the user **owns or collaborates on**. Followed and Spotify-made playlists show a clear message instead.
- Apple doesn't expose a "has subscription" flag to MusicKit on the web. WaveMatch checks the Apple Music library endpoint (which requires a subscription) and also stops playback with a message if Apple refuses full-length playback.
- Matching uses the user's Apple Music storefront (country). Tracks missing from that catalog are flagged and skipped automatically.
- Keyboard: Space = play/pause, Shift+→ / Shift+← = next / previous.
