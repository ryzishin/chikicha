/**
 * CHIKICHA — authoritative multiplayer room server (socket.io mini-service).
 *
 * The server owns every GameState. Clients submit moves; the server validates
 * them with the exact same engine used offline and broadcasts per-player
 * projections that never contain other players' hidden hands.
 *
 * Port: 3003 by default (reached through the gateway as /?XTransformPort=3003).
 * Free hosts (Render, Railway...) inject their own port — set via the PORT env
 * variable, which takes precedence.
 * Run:  bun run dev  (inside mini-services/chikicha-server)
 */

import { createServer } from 'http'
import { Server, Socket } from 'socket.io'
import {
  Card, GameProjection, GameState, Move, RoomSettings, RoomView,
} from '../../src/lib/game/types'
import {
  applyMove, beginPlay, createGame, createNextGame, legalMoves, projectState,
} from '../../src/lib/game/engine'
import { aiMoveForState } from '../../src/lib/game/ai'
import { pickAiNames } from '../../src/lib/game/names'
import { aiDelayFor, dealingDuration, roundWonPause } from '../../src/lib/game/timing'

const PORT = Number(process.env.PORT) || 3003

interface Seat {
  sessionId: string
  socketId: string | null
  name: string
  avatar: string
  ready: boolean
  connected: boolean
  isAI: boolean
}

interface Room {
  code: string
  hostSessionId: string
  settings: RoomSettings
  seats: Map<string, Seat> // seatId === sessionId for humans, 'bot-n' for AI
  order: string[]          // seating order (seat ids)
  state: GameState | null
  turnTimer: ReturnType<typeof setTimeout> | null
  aiTimer: ReturnType<typeof setTimeout> | null
  dealTimer: ReturnType<typeof setTimeout> | null
  hostGraceTimer: ReturnType<typeof setTimeout> | null
  lastActivity: number
}

interface ClientToServerEvents {
  'room:create': (p: {
    name: string; avatar: string
    settings: RoomSettings
  }, ack?: (r: { ok: boolean; code?: string; reason?: string }) => void) => void
  'room:join': (p: { code: string; name: string; avatar: string }, ack?: (r: { ok: boolean; reason?: string; rejoined?: boolean }) => void) => void
  'room:leave': () => void
  'room:settings': (p: { settings: RoomSettings }) => void
  'room:ready': () => void
  'room:start': (ack?: (r: { ok: boolean; reason?: string }) => void) => void
  'game:move': (p: { type: 'play' | 'pass'; cards?: string[] }) => void
  'game:rematch': () => void
}

interface ServerToClientEvents {
  'session:bound': (p: { sessionId: string }) => void
  'room:state': (p: { room: RoomView | null }) => void
  'game:update': (p: { projection: GameProjection | null }) => void
  'game:error': (p: { message: string }) => void
  'room:closed': (p: { reason: string }) => void
}

const httpServer = createServer()
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  // DO NOT change the path, it is used by the gateway to forward requests
  path: '/',
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout: 60000,
  pingInterval: 25000,
})

// Friendly page for plain browser visits: engine.io owns every path ('/'),
// so without this a person opening the server URL in a browser would just
// get a bare 400 "Bad request". Prepended so it answers BEFORE engine.io,
// which skips its own error response when headers were already sent. Real
// Socket.IO requests always carry the EIO query parameter and pass through.
httpServer.prependListener('request', (req, res) => {
  if (res.headersSent || res.writableEnded) return
  const url = new URL(req.url || '/', 'http://internal')
  if (req.method === 'GET' && !url.searchParams.has('EIO')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>Chikicha room server</title></head>' +
      '<body style="font-family:system-ui;background:#0b3d2e;color:#e8f5ee;' +
      'display:grid;place-items:center;height:100vh;margin:0">' +
      '<p>Chikicha room server is running — the game connects here over Socket.IO.</p>' +
      '</body></html>',
    )
  }
})

const rooms = new Map<string, Room>()
const sessionRooms = new Map<string, string>() // sessionId → room code

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function newRoomCode(): string {
  while (true) {
    let code = ''
    for (let i = 0; i < 4; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]
    if (!rooms.has(code)) return code
  }
}

function clean(v: unknown, max = 20): string {
  return String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max)
}

/**
 * Rewrite a player's id inside a live GameState (seat takeover on rejoin —
 * the seat key is the session id, so a returning player with a fresh session
 * needs the state to point at the new id).
 */
function renamePlayerInState(state: GameState, from: string, to: string) {
  for (const p of state.players) if (p.id === from) p.id = to
  if (state.turnPlayerId === from) state.turnPlayerId = to
  if (state.activeOwnerId === from) state.activeOwnerId = to
  if (state.lastSuccessfulPlayerId === from) state.lastSuccessfulPlayerId = to
  if (state.previousWinnerId === from) state.previousWinnerId = to
  if (state.openingPlayerId === from) state.openingPlayerId = to
  const passed = new Set<string>()
  for (const id of state.passedSinceLastPlay) passed.add(id === from ? to : id)
  state.passedSinceLastPlay = passed
  for (const pl of state.placements) if (pl.playerId === from) pl.playerId = to
  state.version += 1
}

/** Find a disconnected human seat with exactly this nickname. */
function findOfflineSeatByName(room: Room, name: string): Seat | undefined {
  const target = name.toLowerCase()
  return room.order
    .map((id) => room.seats.get(id)!)
    .find((s) => s && !s.isAI && !s.connected && s.name.toLowerCase() === target)
}

function sanitizeSettings(input: Partial<RoomSettings> | undefined, fallback: RoomSettings): RoomSettings {
  const pc = input?.playerCount
  const tt = input?.turnTimerSeconds
  return {
    playerCount: pc === 2 || pc === 3 || pc === 4 ? pc : fallback.playerCount,
    aiFill: typeof input?.aiFill === 'boolean' ? input.aiFill : fallback.aiFill,
    turnTimerSeconds: tt === 15 || tt === 30 || tt === 60 || tt === 0 ? tt : fallback.turnTimerSeconds,
    autoPassOnTimeout: typeof input?.autoPassOnTimeout === 'boolean' ? input.autoPassOnTimeout : fallback.autoPassOnTimeout,
  }
}

function roomView(room: Room): RoomView {
  return {
    code: room.code,
    hostId: room.hostSessionId,
    settings: room.settings,
    players: room.order.map((id) => {
      const s = room.seats.get(id)!
      return { id: s.sessionId, name: s.name, avatar: s.avatar, ready: s.ready, connected: s.connected, isAI: s.isAI }
    }),
    inGame: room.state !== null,
    gameProjection: null,
  }
}

function broadcastRoom(room: Room) {
  const view = roomView(room)
  io.to(room.code).emit('room:state', { room: view })
}

function broadcastGame(room: Room) {
  if (!room.state) return
  for (const seatId of room.order) {
    const seat = room.seats.get(seatId)!
    if (!seat.socketId || seat.isAI) continue
    const projection = projectState(room.state, seatId)
    io.to(seat.socketId).emit('game:update', { projection })
  }
}

function clearTimers(room: Room) {
  if (room.turnTimer) clearTimeout(room.turnTimer)
  if (room.aiTimer) clearTimeout(room.aiTimer)
  if (room.dealTimer) clearTimeout(room.dealTimer)
  room.turnTimer = null
  room.aiTimer = null
  room.dealTimer = null
}

/** Schedule the AI move or the turn timer for the current turn. */
function scheduleNext(room: Room) {
  clearTimers(room)
  if (!room.state || room.state.phase !== 'awaiting_move') return
  const turnId = room.state.turnPlayerId
  const seat = room.seats.get(turnId)
  if (!seat) return

  // After a round win, give everyone a beat before the winner leads.
  const justWonRound =
    room.state.activeCombo === null && room.state.lastSuccessfulPlayerId === turnId

  if (seat.isAI) {
    const delay = justWonRound ? roundWonPause('normal') : aiDelayFor('normal')
    room.aiTimer = setTimeout(() => {
      if (!room.state || room.state.phase !== 'awaiting_move') return
      const move = aiMoveForState(room.state, turnId)
      if (!move) return
      doMove(room, turnId, move)
    }, delay)
    return
  }

  const seconds = room.settings.turnTimerSeconds
  if (seconds > 0 && room.settings.autoPassOnTimeout) {
    room.turnTimer = setTimeout(() => {
      if (!room.state || room.state.phase !== 'awaiting_move' || room.state.turnPlayerId !== turnId) return
      // Auto-pass; if passing is illegal (round leader), play the smallest legal move.
      let move: Move = { type: 'pass', playerId: turnId }
      if (applyMove(room.state, move).ok === false) {
        const legal = legalMoves(room.state, turnId).filter((m) => m.type === 'play') as Array<Extract<Move, { type: 'play' }>>
        if (legal.length === 0) return
        legal.sort((a, b) => a.cards.length - b.cards.length)
        move = legal[0]
      }
      doMove(room, turnId, move)
    }, seconds * 1000)
  }
}

function doMove(room: Room, seatId: string, move: Move) {
  if (!room.state) return
  const r = applyMove(room.state, move)
  if (!r.ok) {
    const seat = room.seats.get(seatId)
    if (seat?.socketId) io.to(seat.socketId).emit('game:error', { message: r.reason ?? 'Illegal move.' })
    return
  }
  room.state = r.state
  room.lastActivity = Date.now()
  broadcastGame(room)
  if (room.state.phase === 'game_over') {
    clearTimers(room)
  } else {
    scheduleNext(room)
  }
}

function closeRoom(room: Room, reason: string) {
  clearTimers(room)
  io.to(room.code).emit('room:closed', { reason })
  for (const sessionId of room.seats.keys()) {
    if (sessionRooms.get(sessionId) === room.code) sessionRooms.delete(sessionId)
  }
  rooms.delete(room.code)
}

function attachSeat(socket: Socket & { sessionId?: string }, room: Room, seatId: string) {
  const seat = room.seats.get(seatId)
  if (!seat) return
  seat.socketId = socket.id
  seat.connected = true
  sessionRooms.set(seatId, room.code)
  socket.join(room.code)
  socket.data.roomCode = room.code
  socket.data.seatId = seatId
  broadcastRoom(room)
  broadcastGame(room)
}

// ---------------------------------------------------------------------------
// Connection lifecycle
// ---------------------------------------------------------------------------

io.on('connection', (socket) => {
  const authSessionId = clean(socket.handshake.auth?.sessionId, 64)
  const sessionId = authSessionId || `s-${socket.id}`
  socket.data.sessionId = sessionId
  console.log(`[conn] ${socket.id} session=${sessionId} transport=${socket.conn.transport?.name}`)

  socket.emit('session:bound', { sessionId })

  // Reconnect: rejoin an active room automatically.
  const existingCode = sessionRooms.get(sessionId)
  if (existingCode) {
    const room = rooms.get(existingCode)
    if (room && room.seats.has(sessionId)) {
      attachSeat(socket, room, sessionId)
      if (room.hostSessionId === sessionId && room.hostGraceTimer) {
        clearTimeout(room.hostGraceTimer)
        room.hostGraceTimer = null
        broadcastRoom(room)
      } else {
        scheduleNext(room)
      }
    }
  }

  socket.on('room:create', (p, ack) => {
    console.log(`[room:create] from ${socket.id} name=${p?.name}`)
    const name = clean(p?.name) || 'Host'
    const avatar = clean(p?.avatar, 32) || 'spade'
    const defaults: RoomSettings = { playerCount: 4, aiFill: true, turnTimerSeconds: 0, autoPassOnTimeout: true }
    const settings = sanitizeSettings(p?.settings, defaults)

    const code = newRoomCode()
    const room: Room = {
      code,
      hostSessionId: sessionId,
      settings,
      seats: new Map(),
      order: [],
      state: null,
      turnTimer: null,
      aiTimer: null,
      dealTimer: null,
      hostGraceTimer: null,
      lastActivity: Date.now(),
    }
    rooms.set(code, room)
    room.seats.set(sessionId, {
      sessionId, socketId: socket.id, name, avatar, ready: true, connected: true, isAI: false,
    })
    room.order.push(sessionId)
    sessionRooms.set(sessionId, code)
    socket.join(code)
    socket.data.roomCode = code
    socket.data.seatId = sessionId
    ack?.({ ok: true, code })
    broadcastRoom(room)
  })

  socket.on('room:join', (p, ack) => {
    const code = clean(p?.code, 8).toUpperCase()
    const room = rooms.get(code)
    if (!room) {
      ack?.({ ok: false, reason: 'Room not found. Check the code.' })
      return
    }
    const name = clean(p?.name) || 'Player'

    if (room.state) {
      // Mid-game: a seat owner reattaches; a returning player may also claim
      // their (offline) seat by nickname. Strangers get the notice.
      if (room.seats.has(sessionId)) {
        attachSeat(socket, room, sessionId)
        ack?.({ ok: true, rejoined: true })
        return
      }
      const offline = findOfflineSeatByName(room, name)
      if (offline) {
        const oldId = offline.sessionId
        offline.sessionId = sessionId
        offline.connected = true
        offline.socketId = socket.id
        room.seats.delete(oldId)
        room.seats.set(sessionId, offline)
        room.order = room.order.map((id) => (id === oldId ? sessionId : id))
        if (room.hostSessionId === oldId) room.hostSessionId = sessionId
        sessionRooms.delete(oldId)
        sessionRooms.set(sessionId, code)
        if (room.state) renamePlayerInState(room.state, oldId, sessionId)
        attachSeat(socket, room, sessionId)
        if (room.hostSessionId === sessionId && room.hostGraceTimer) {
          clearTimeout(room.hostGraceTimer)
          room.hostGraceTimer = null
        }
        scheduleNext(room)
        ack?.({ ok: true, rejoined: true })
        return
      }
      ack?.({ ok: false, reason: 'This game already started — only seated players can rejoin.' })
      return
    }

    const humans = room.order.filter((id) => !room.seats.get(id)?.isAI)
    if (!room.seats.has(sessionId) && humans.length >= room.settings.playerCount) {
      // Full room: an offline regular can still reclaim their seat by nickname.
      const offline = findOfflineSeatByName(room, name)
      if (!offline) {
        ack?.({ ok: false, reason: `Room is full (${room.settings.playerCount} players).` })
        return
      }
      const oldId = offline.sessionId
      offline.sessionId = sessionId
      offline.connected = true
      offline.socketId = socket.id
      room.seats.delete(oldId)
      room.seats.set(sessionId, offline)
      room.order = room.order.map((id) => (id === oldId ? sessionId : id))
      if (room.hostSessionId === oldId) room.hostSessionId = sessionId
      sessionRooms.delete(oldId)
      sessionRooms.set(sessionId, code)
      socket.join(code)
      socket.data.roomCode = code
      socket.data.seatId = sessionId
      ack?.({ ok: true, rejoined: true })
      broadcastRoom(room)
      return
    }
    const dupe = room.order.some((id) => room.seats.get(id)?.name.toLowerCase() === name.toLowerCase() && id !== sessionId)
    if (dupe) {
      ack?.({ ok: false, reason: 'That nickname is already taken in this room.' })
      return
    }

    const existing = room.seats.get(sessionId)
    if (existing) {
      existing.name = name
      existing.avatar = clean(p?.avatar, 32) || existing.avatar
    } else {
      room.seats.set(sessionId, {
        sessionId, socketId: socket.id, name, avatar: clean(p?.avatar, 32) || 'spade', ready: true, connected: true, isAI: false,
      })
      room.order.push(sessionId)
    }
    sessionRooms.set(sessionId, code)
    socket.join(code)
    socket.data.roomCode = code
    socket.data.seatId = sessionId
    ack?.({ ok: true })
    broadcastRoom(room)
  })

  socket.on('room:settings', ({ settings }) => {
    const room = rooms.get(socket.data.roomCode)
    if (!room || room.hostSessionId !== sessionId || room.state) return
    room.settings = sanitizeSettings(settings, room.settings)
    // Drop seats beyond the new player count (humans are never removed mid-lobby
    // unless they overflow the room; simplest: only allow raising/valid counts).
    broadcastRoom(room)
  })

  socket.on('room:ready', () => {
    const room = rooms.get(socket.data.roomCode)
    if (!room || room.state) return
    const seat = room.seats.get(socket.data.seatId)
    if (!seat || seat.isAI) return
    seat.ready = !seat.ready
    broadcastRoom(room)
  })

  socket.on('room:start', (ack) => {
    const room = rooms.get(socket.data.roomCode)
    if (!room || room.hostSessionId !== sessionId || room.state) {
      ack?.({ ok: false, reason: 'Cannot start now.' })
      return
    }
    const humans = room.order.filter((id) => !room.seats.get(id)?.isAI)
    const notReady = humans.filter((id) => !room.seats.get(id)?.ready && id !== room.hostSessionId)
    if (notReady.length > 0) {
      ack?.({ ok: false, reason: 'Not every player is ready yet.' })
      return
    }
    if (humans.length < 2 && room.settings.playerCount > 1) {
      // Single human + AI fill is a legitimate way to start.
    }
    if (humans.length < 1) {
      ack?.({ ok: false, reason: 'You need at least one player.' })
      return
    }
    if (humans.length < room.settings.playerCount) {
      if (!room.settings.aiFill) {
        ack?.({ ok: false, reason: `Waiting for ${room.settings.playerCount - humans.length} more player(s). Enable AI fill or wait.` })
        return
      }
      // Fill empty seats with bots — a fresh random name for each.
      const botCount = room.settings.playerCount - room.order.length
      const botNames = pickAiNames(botCount)
      let bot = 0
      while (room.order.length < room.settings.playerCount) {
        const id = `bot-${bot + 1}`
        room.seats.set(id, {
          sessionId: id, socketId: null, name: botNames[bot] ?? `Bot ${bot + 1}`, avatar: 'star',
          ready: true, connected: false, isAI: true,
        })
        room.order.push(id)
        bot++
      }
    }

    const state = createGame({
      players: room.order.map((id) => {
        const s = room.seats.get(id)!
        return { id, name: s.name, avatar: s.avatar, isAI: s.isAI, aiDifficulty: 'normal' }
      }),
    })
    room.state = state
    ack?.({ ok: true })
    broadcastRoom(room)
    broadcastGame(room)
    // Dealing animation plays on every client; open play once it finishes.
    room.dealTimer = setTimeout(() => {
      if (!room.state || room.state.phase !== 'dealing') return
      room.state = beginPlay(room.state)
      broadcastGame(room)
      scheduleNext(room)
    }, dealingDuration('normal', state.players.length))
  })

  socket.on('game:move', ({ type, cards }) => {
    const room = rooms.get(socket.data.roomCode)
    if (!room || !room.state || room.state.phase !== 'awaiting_move') return
    const seatId = socket.data.seatId
    if (!seatId || room.state.turnPlayerId !== seatId) {
      socket.emit('game:error', { message: 'It is not your turn.' })
      return
    }
    const seat = room.seats.get(seatId)
    if (!seat || seat.isAI) return

    let move: Move
    if (type === 'pass') {
      move = { type: 'pass', playerId: seatId }
    } else {
      const hand = room.state.players.find((pl) => pl.id === seatId)!.hand
      const ids = new Set((cards ?? []).map((c) => String(c)))
      const chosen: Card[] = hand.filter((c) => ids.has(c.id))
      if (chosen.length !== ids.size) {
        socket.emit('game:error', { message: 'You cannot play cards you do not hold.' })
        return
      }
      move = { type: 'play', cards: chosen, playerId: seatId }
    }
    doMove(room, seatId, move)
  })

  socket.on('game:rematch', () => {
    const room = rooms.get(socket.data.roomCode)
    if (!room || !room.state || room.state.phase !== 'game_over') return
    if (room.hostSessionId !== sessionId) return
    const next = createNextGame(room.state)
    room.state = next
    broadcastRoom(room)
    broadcastGame(room)
    room.dealTimer = setTimeout(() => {
      if (!room.state || room.state.phase !== 'dealing') return
      room.state = beginPlay(room.state)
      broadcastGame(room)
      scheduleNext(room)
    }, dealingDuration('normal', next.players.length))
  })

  socket.on('room:leave', () => {
    const code = socket.data.roomCode
    if (!code) return
    const room = rooms.get(code)
    if (!room) return
    const seatId = socket.data.seatId
    const seat = room.seats.get(seatId)
    socket.leave(code)
    socket.data.roomCode = null
    socket.data.seatId = null
    sessionRooms.delete(seatId)

    if (!room.state) {
      // Lobby: remove the seat entirely.
      room.seats.delete(seatId)
      room.order = room.order.filter((id) => id !== seatId)
      if (room.hostSessionId === seatId) {
        const nextHost = room.order.find((id) => !room.seats.get(id)?.isAI)
        if (nextHost) {
          room.hostSessionId = nextHost
        } else {
          closeRoom(room, 'The host left and the room is empty.')
          return
        }
      }
      broadcastRoom(room)
      return
    }

    // Mid-game: the seat is preserved and marked offline.
    if (seat) {
      seat.connected = false
      seat.socketId = null
      broadcastRoom(room)
      broadcastGame(room)
    }
  })

  socket.on('disconnect', () => {
    const code = socket.data.roomCode
    if (!code) return
    const room = rooms.get(code)
    const seatId = socket.data.seatId
    if (!room) return
    const seat = room.seats.get(seatId)
    if (seat) {
      seat.connected = false
      seat.socketId = null
      broadcastRoom(room)
      if (room.state) broadcastGame(room)
    }

    if (room.hostSessionId === seatId && room.state) {
      // Host vanished mid-game: keep the room for 90s so they can reconnect.
      if (room.hostGraceTimer) clearTimeout(room.hostGraceTimer)
      room.hostGraceTimer = setTimeout(() => {
        const still = rooms.get(room.code)
        if (still && !still.seats.get(still.hostSessionId)?.connected) {
          closeRoom(still, 'The host left the match, so the room closed. Start a new room to play again.')
        }
      }, 90000)
    }
  })
})

// Periodic cleanup of abandoned rooms.
setInterval(() => {
  const now = Date.now()
  for (const room of [...rooms.values()]) {
    const anyConnected = [...room.seats.values()].some((s) => !s.isAI && s.connected)
    if (!anyConnected && now - room.lastActivity > 10 * 60 * 1000) {
      closeRoom(room, 'Room closed after inactivity.')
    }
  }
}, 60 * 1000)

httpServer.listen(PORT, () => {
  console.log(`Chikicha room server listening on :${PORT}`)
})
