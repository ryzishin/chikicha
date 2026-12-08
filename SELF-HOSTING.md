# Chikicha — Self-Hosting Guide

Everything you need to run the game on your own machine or server. For
one-click free hosting (Vercel + Render), see the **Host it online for free**
section in the [README](README.md) instead.

---

## 1. What's in the repo

```
├── src/                  # Next.js app + the whole game (UI, engine, AI, stores)
├── mini-services/chikicha-server/   # Socket.IO room server for Online mode
├── prisma/               # Prisma schema (app shell only; the game needs no DB)
├── public/               # PWA manifest, icon, service worker
├── package.json          # deps + scripts
├── bun.lock              # lockfile (npm/pnpm also work)
└── next.config.ts, tsconfig.json, tailwind/postcss/eslint configs
```

Game modes:

| Mode | How it works | Needs internet |
|---|---|---|
| Play vs AI | Runs entirely in your browser | Only for the first load |
| Offline Multiplayer | 2–4 devices over one Wi-Fi hotspot, QR invites, host-authoritative (WebRTC) | No |
| Online Room | 4-character codes through the Socket.IO server below | Yes |

## 2. Requirements

- **Node.js 20+** and npm — or **Bun 1.1+** if you prefer (the lockfile is Bun's).
- Port **3000** for the web app, port **3003** for the room server (both configurable).

## 3. Install and run (web app)

```bash
git clone https://github.com/ryzishin/chikicha.git
cd chikicha
npm install                 # or: bun install
npm run dev                 # dev server → http://localhost:3000
```

Production:

```bash
npm run build
npm run start               # serves the standalone build on :3000
```

If you use Bun instead: `bun install`, `bun run build`, `bun run start`.

## 4. Run the room server (Online mode)

The web app talks to the Socket.IO room server over a separate port.

```bash
cd mini-services/chikicha-server
bun index.ts                # listens on :3003
```

(No Bun? Any TS runner works, e.g. `npx tsx index.ts`.)

The server respects the `PORT` environment variable (free hosts like Render
inject it automatically); with nothing set it uses 3003. Visiting the server
URL in a plain browser shows a small "room server is running" page — real
game traffic is Socket.IO on the same address.

### Point the web app at your server

Set an env var before building/starting the web app:

```bash
NEXT_PUBLIC_GAME_SERVER_URL=http://YOUR_IP:3003 npm run build
NEXT_PUBLIC_GAME_SERVER_URL=http://YOUR_IP:3003 npm run start
```

- **Same box:** `http://localhost:3003`
- **Friends on your LAN:** `http://192.168.x.x:3003` (the server already allows all origins)
- **Behind a reverse proxy:** proxy `/socket` (or any path) to :3003 and set the
  var to `https://yourdomain.com` — note the server speaks Socket.IO with
  `path: '/'`, so simplest is a subdomain or direct port rather than a path prefix.

If the variable is unset, the app falls back to the original managed-gateway
path (`/?XTransformPort=3003`) used by the hosted preview.

## 5. Online rooms & reconnecting

- Anyone creates a room and shares the 4-character code.
- **Reconnect:** if a player drops or closes the tab, their seat is kept.
  They rejoin by entering the same code — same device (saved session) goes
  straight back in; a new device with the same nickname claims their old seat.
  A game in progress rejects anyone who is not seated ("This game already
  started").
- If the host vanishes mid-game the room is held for 90 seconds for them.

## 6. Offline Multiplayer over a hotspot (no internet)

1. Open the app on every device once while online and use **Install app**
   (menu) — the PWA caches everything for offline use.
2. One phone turns on its **Wi-Fi hotspot**; everyone joins that network.
3. Host: *Offline Multiplayer → Host a lobby*. Players: *Join a lobby* and
   scan the host's QR (or paste the code).
4. A dropped player is re-invited with a fresh QR from the host's **Re-invite**
   button; their seat is matched by nickname. Strangers are told the game
   already started.

Note: some phones block LAN WebRTC between "random" devices — if a scan
connects but stalls, try Chrome/Android or keep screens unlocked during the
QR exchange.

## 7. PWA / HTTPS

The install prompt and service worker need a **secure context**: `localhost`
works as-is; for phones on your LAN use HTTPS (e.g. Caddy:

```
yourdomain.com {
  reverse_proxy localhost:3000
}
```

) or access the app through an existing HTTPS domain. Without HTTPS the game
still runs in the browser tab — you just lose the "Install app" button.

## 8. Handy commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload on :3000 |
| `npm run build` | Production build (standalone output) |
| `npm run start` | Serve the production build |
| `bun index.ts` (in mini-services/chikicha-server) | Room server on :3003 |
| `bun run tests/simulate.ts` | Engine verification suite |

## 9. Troubleshooting

- **"Server did not respond" when creating a room** — the room server isn't
  running, or `NEXT_PUBLIC_GAME_SERVER_URL` points somewhere wrong.
- **Cards/deck changes don't appear** — hard-refresh; settings persist per device.
- **Bot names repeat a lot** — they're drawn from a 18-name pool each game; it's random, not a bug.
- **Install button missing** — serve over HTTPS (or localhost) and make sure
  `/manifest.json` and `/sw.js` load correctly.

Developed by **RYZISHIN**.
