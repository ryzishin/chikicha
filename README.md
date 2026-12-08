# CHIKICHA

A complete, mobile-first multiplayer shedding card game PWA — poker combinations,
card climbing, strategic passing, the **Baklay** bridge, instant wins with the
**lone 2** and **Four-of-a-kind Specials (2s included)**. 2–4 players.
Developed by **RYZISHIN**.

Built with Next.js 16 (App Router) + TypeScript + Tailwind CSS 4, an
authoritative Socket.IO room server for internet play, a **serverless offline
multiplayer mode over WebRTC** (WLAN hotspot, no internet), and a pure-TypeScript
game engine shared by the client, the AI, the server and the LAN host.

---

## Modes

| Mode | What it is | Works offline |
|---|---|---|
| **Play vs AI** | 1–3 bot opponents (Easy / Normal / Hard) | Yes, after first load |
| **Offline Multiplayer** | 2–4 devices over one WLAN hotspot, QR invite, host-authoritative, bot fill | Yes — zero internet |
| **Online Room** | Create/join with a 4-character code over the internet | Needs network to the room server |
| **How to Play** | Full in-game rulebook | Yes |

Statistics, nickname/avatar and settings persist in `localStorage`.

## The rules in one paragraph

Ranks 3 4 5 6 7 8 9 10 J Q K A **2** (2 highest); suits are cosmetic and never
break ties — a 6 is never stronger than another 6. Valid plays: single, pair,
triple, straight (exactly 5, A-2-3-4-5 weakest, 10-J-Q-K-A strongest), full
house, straight doubles (3+ consecutive pairs), and the Four-of-a-kind
**Special** (any rank, 2s included). A play is answered only by a stronger play
of the same kind and size (the **Baklay** bridge), otherwise you pass — or play
an instant win: a **lone 2** or a **Four-of-a-kind Special** takes the round on
the spot and the winner leads next with anything they choose (even another 2 —
strategic, never forced). Passing is temporary — you re-enter as soon as someone
beats the play. First to empty their hand wins. Game 1 opens with the holder of
the 3♦ (who must play it); every later game opens with the previous winner.

## Game feel

- **Dealing animation** before every game — cards fly wave by wave from the
  deck to every seat (skipped with Reduced motion / Instant speed).
- **A living table pile** — the play to beat sits fanned in the center and
  new throws fly in from the thrower's seat with a toss-and-settle motion.
  When the round ends the winning play lingers dimmed until the next lead,
  and the REVIEW button opens a round-by-round inspector listing every
  thrown card and every pass.
- **Human-like AI pacing** — bots pause ~1.2–2.3 s per move with a subtle
  pulsing-dots indicator on their seat, so you can always track what is
  happening. Opponents get a fresh random name and avatar chip every game.
- **Drag-and-drop card reordering, always on** — hold and drag any card to
  rearrange your hand, no toggle needed: every card stays fully visible (the
  row compresses and wraps to two rows for big hands) and the others glide
  out of the dragged card's way.
- **Four card designs** (Classic, Ivory, Noir Gold, Midnight) or *Random* —
  a new look can be dealt every game — and **four felt themes** (Emerald Felt,
  Casino Noir, Maroon Lounge, Sapphire Suite), all chosen in Settings.
  Avatars are designed chips (suits + icons), never emojis.
- **Reconnecting built in** — online, a dropped player re-enters by typing the
  room code (same device or same nickname); a live game rejects strangers with
  a clear notice. Over a hotspot, the host re-invites a dropped player with a
  fresh QR and their seat is matched by nickname.
- **All confirmations use styled modals** (no browser dialogs), and every event
  (plays, Specials, round wins, finishes) surfaces as a toast pinned above the
  table — play info stays in the status strip below the felt, never on top of
  the cards. Outdoing a play is logged as a normal play; the statistics still
  count how often you did it.
- AI bots pace their weapons: they lead low after winning a round and save
  aces/2s/Specials for control instead of burning them back-to-back.

## Host it online for free

The project deploys as two pieces: the **web app** (any Next.js host) and the
**room server** (any host that keeps a WebSocket process running). A combo
that works entirely on free tiers: **Vercel** for the app, **Render** for the
room server.

1. **Room server → Render** (free Web Service)
   - New Web Service → connect this repo → Root directory:
     `mini-services/chikicha-server`
   - Runtime **Bun**, Build `bun install`, Start `bun index.ts`
     (Node runtime works too: Build `npm install`, Start `npx tsx index.ts`).
   - Visiting the service URL in a browser should show a green
     “room server is running” page.
2. **Web app → Vercel** (Hobby plan)
   - Import the repo — Next.js is auto-detected.
   - Add the environment variable
     `NEXT_PUBLIC_GAME_SERVER_URL = https://<your-room-service>.onrender.com`
     and redeploy (the value is baked in at build time).
3. Open the Vercel URL → *Online Room* → create a room and share the code.
   *Play vs AI* and *Offline Multiplayer* (hotspot) work no matter where the
   app is hosted.

Notes: free Render instances sleep after ~15 idle minutes, so the first
Online-Room connect after a quiet spell can take up to a minute while the
server wakes. Netlify works instead of Vercel with the same variable.
Running on your own machine, a LAN or behind a reverse proxy is covered in
[SELF-HOSTING.md](SELF-HOSTING.md).

## Development

```bash
# install
bun install

# web app (dev server, port 3000)
bun run dev

# authoritative room server (port 3003)
cd mini-services/chikicha-server && bun run dev

# engine verification suite (1117 checks incl. 225 full AI-vs-AI games)
bun run tests/simulate.ts

# lint
bun run lint
```

## Playing with friends

**Offline multiplayer (no internet at all):**
1. Everyone installs the PWA once while online (menu → *Install Chikicha*).
2. The host turns on their phone's WLAN hotspot; the others join that Wi-Fi.
3. Host: *Offline Multiplayer → Host a lobby → Invite a player*. Each player
   scans the invite QR (or pastes the code), then shows their reply QR back.
4. The host taps *Scan player reply* and points at the player's screen.
   Once connected, all game traffic flows device-to-device over WebRTC data
   channels — the host runs the same authoritative engine the online server
   uses, including bot fill. No internet, no server, no room code needed.

**Online rooms:** start the web app and the room server, open the preview URL,
pick a nickname in Settings, then *Online Room → Create a room*. Share the
4-character code; friends join from any browser with internet. Optional turn
timer auto-passes stalled players.

**PWA:** install from the browser menu ("Add to Home Screen"). The hand-rolled
service worker (`public/sw.js`) caches the app shell and assets network-first
with cache fallback, so the whole game — AI and offline multiplayer included —
keeps working with zero connectivity after the first load.

## Rules interpretations (documented decisions)

- **2-player deal:** the spec removes only 3♣, but 51 cards cannot split into
  two equal hands and the spec forbids leftovers, so Chikicha also removes the
  3♥ → 50 cards, 25 each. 3-player removes 3♣ (17 each); 4-player uses the full
  deck (13 each).
- **Runs:** straights and straight doubles use the linear order 3→A, plus the
  special ace-low wrap that must *start* at A (A-2-3-4-5 is valid, K-A-2-3-4 and
  J-Q-K-A-2 are not; 10-J-Q-K-A stays the strongest straight). Wrapped runs
  rank as the lowest of their kind.
- **Equal ranks are equal** — suits carry no rank anywhere, so equal-rank plays
  can never beat each other (no suit tie-breaks by design).
- **The round leader cannot pass** (they must lead; they can always lead at
  least a single).

## Architecture

```
src/lib/game/           pure game engine (no UI)
  types.ts              card/combo/state/protocol types
  deck.ts               52-card deck, seeded shuffle, distribution
  combinations.ts       detection + comparison + instant-win rules
  engine.ts             state machine, authoritative validator, placements
  ai.ts                 Easy/Normal/Hard bots (own hand + public info only)
  timing.ts             shared dealing/AI/round-pause durations
  lanSignaling.ts       SDP ⇄ compact invite/reply codes (deflate + base64url)
src/lib/store/          Zustand stores: profile/stats, local game, online, LAN
src/components/game/    menu, table, hand, lobbies, cards, dealing animation,
                        LAN screens (QR render + camera scanner), modals
mini-services/chikicha-server/   authoritative Socket.IO room server
public/sw.js            offline service worker (network-first + cache fallback)
tests/simulate.ts       engine verification suite
```

Every move — human or AI — passes through `validateMove`; invalid moves never
mutate state. Both the online server and the LAN host broadcast *projections*
that contain a player's own hand and opponents' counts only, never hidden cards.

## Known limitations

- Offline multiplayer signaling is manual by design (QR / copy-paste): without
  internet there is no server to exchange WebRTC offers automatically. On some
  phone hotspots, "AP/client isolation" blocks device-to-device traffic —
  disable it if invites never connect.
- The QR code is dense (it carries a compressed WebRTC session description);
  if scanning fails, use the copy/paste boxes instead.
- Online games keep a disconnected player's seat (marked OFFLINE); a vanished
  host closes the room after a 90-second grace period. LAN games auto-play
  passes for a disconnected guest after 3 seconds.
- The interactive step-by-step tutorial from the spec is not built; the
  rulebook covers the same ground.
