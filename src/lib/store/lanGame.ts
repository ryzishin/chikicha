/**
 * CHIKICHA — offline multiplayer over a WLAN hotspot (WebRTC data channels).
 *
 * One player hosts a lobby on their device. Every other player has the PWA
 * installed and connected to the same Wi-Fi hotspot — no internet required.
 *
 * Architecture:
 *   - The HOST device is authoritative: it runs the same pure engine the
 *     online server uses (createGame / applyMove / projectState / AI bots).
 *   - Guests connect directly to the host over WebRTC data channels.
 *     Signaling (the one-time exchange of offer/answer codes) happens by QR
 *     code or copy-paste, so no signaling server is needed either.
 *   - Guests only ever receive their own projection (engine `projectState`),
 *     never another player's hidden hand.
 */

import { create } from 'zustand'
import { Card, GameProjection, Move } from '@/lib/game/types'
import {
  applyMove, beginPlay, createGame, createNextGame, legalMoves, projectState,
} from '@/lib/game/engine'
import { aiMoveForState } from '@/lib/game/ai'
import { aiDelayFor, dealingDuration, roundWonPause } from '@/lib/game/timing'
import { pickAiNames } from '@/lib/game/names'
import { decodeSignal, encodeSignal, newSignalTag, SignalPayload } from '@/lib/game/lanSignaling'
import { pickAiAvatars } from '@/components/game/AvatarView'
import { useProfile, AnimSpeed } from '@/lib/store/profile'

export type LanRole = 'host' | 'guest'
export type LanStatus = 'idle' | 'hosting' | 'joining' | 'lobby' | 'game' | 'closed'

export interface LanPlayer {
  id: string
  name: string
  avatar: string
  isAI: boolean
  connected: boolean
  isHost: boolean
}

export interface LanLobby {
  hostId: string
  players: LanPlayer[]
  settings: { playerCount: 2 | 3 | 4; aiFill: boolean }
}

type Wire =
  | { kind: 'hello'; name: string; avatar: string }
  | { kind: 'lobby'; youId: string; lobby: LanLobby }
  | { kind: 'game'; projection: GameProjection }
  | { kind: 'error'; message: string }
  | { kind: 'move'; type: 'play' | 'pass'; cards?: string[] }
  | { kind: 'closed'; reason: string }

interface LanPeer {
  id: string
  pc: RTCPeerConnection
  dc: RTCDataChannel
}

interface LanStore {
  role: LanRole | null
  status: LanStatus
  lobby: LanLobby | null
  projection: GameProjection | null
  myLanId: string | null
  error: string | null
  /** Host: the invite code waiting to be handed to a player. */
  inviteCode: string | null
  /** Guest: the reply code to give back to the host. */
  answerCode: string | null
  connecting: boolean

  hostLobby: (settings: { playerCount: 2 | 3 | 4; aiFill: boolean }) => void
  createInvite: () => Promise<{ ok: boolean; reason?: string }>
  acceptAnswer: (code: string) => Promise<{ ok: boolean; reason?: string }>
  updateSettings: (patch: Partial<LanLobby['settings']>) => void
  startGame: () => { ok: boolean; reason?: string }
  playCards: (cards: Card[]) => void
  pass: () => void
  rematch: () => void

  joinWithInvite: (code: string) => Promise<{ ok: boolean; reason?: string }>
  leave: () => void
  dismissError: () => void
}

export const useLanGame = create<LanStore>((set, get) => ({
  role: null,
  status: 'idle',
  lobby: null,
  projection: null,
  myLanId: null,
  error: null,
  inviteCode: null,
  answerCode: null,
  connecting: false,

  // -------------------------------------------------------------------------
  // Host
  // -------------------------------------------------------------------------

  hostLobby: ({ playerCount, aiFill }) => {
    teardownAll()
    hostCtx = { peers: new Map(), guestSeq: 0, state: null, timers: [], pending: new Map() }
    const me = profilePlayer('host')
    set({
      role: 'host',
      status: 'hosting',
      myLanId: 'host',
      lobby: { hostId: 'host', players: [{ ...me, isHost: true }], settings: { playerCount, aiFill } },
      projection: null, error: null, inviteCode: null, answerCode: null, connecting: false,
    })
  },

  createInvite: async () => {
    const ctx = hostCtx
    if (!ctx || get().role !== 'host') return { ok: false, reason: 'Not hosting.' }
    if (get().inviteCode) return { ok: false, reason: 'An invite is already open.' }
    const lobby = get().lobby
    const inGame = ctx.state !== null && ctx.state.phase !== 'game_over'
    // Mid-game the offline seat keeps its place, so only CONNECTED humans
    // count toward the table size — that is exactly how a dropped player
    // gets a re-invite.
    const humans = lobby?.players.filter((p) => !p.isAI && (!inGame || p.connected)).length ?? 1
    const max = lobby?.settings.playerCount ?? 4
    if (lobby && humans >= max) {
      return { ok: false, reason: inGame ? 'Everyone is connected — nothing to re-invite.' : `The table is full (${max} players).` }
    }

    const tag = newSignalTag()
    const pc = new RTCPeerConnection({ iceServers: [] }) // LAN only — no STUN/TURN
    const dc = pc.createDataChannel('chikicha', { ordered: true })
    ctx.pending.set(tag, { pc, dc })
    wireHostChannel(dc)

    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    await waitIce(pc)

    const payload: SignalPayload = { v: 1, t: 'o', tag, sdp: pc.localDescription?.sdp ?? '' }
    const code = await encodeSignal(payload)
    set({ inviteCode: code })
    return { ok: true }
  },

  acceptAnswer: async (code) => {
    const ctx = hostCtx
    if (!ctx || get().role !== 'host') return { ok: false, reason: 'Not hosting.' }
    let payload: SignalPayload
    try {
      payload = await decodeSignal(code)
    } catch {
      return { ok: false, reason: 'That reply code could not be read. Scan or paste it again.' }
    }
    if (payload.t !== 'a') return { ok: false, reason: 'That is an invite code, not a player reply.' }
    const pending = ctx.pending.get(payload.tag)
    if (!pending) return { ok: false, reason: 'This reply does not match an open invite. Create a new invite.' }

    try {
      await pending.pc.setRemoteDescription({ type: 'answer', sdp: payload.sdp })
    } catch {
      ctx.pending.delete(payload.tag)
      set({ inviteCode: null })
      return { ok: false, reason: 'The reply was rejected — create a fresh invite and try again.' }
    }
    set({ inviteCode: null })
    return { ok: true }
  },

  updateSettings: (patch) => {
    const lobby = get().lobby
    if (!lobby || get().role !== 'host') return
    const next: LanLobby = { ...lobby, settings: { ...lobby.settings, ...patch } }
    set({ lobby: next })
    broadcastLobby(next)
  },

  startGame: () => {
    const lobby = get().lobby
    const ctx = hostCtx
    if (!lobby || !ctx || get().role !== 'host') return { ok: false, reason: 'Not hosting.' }
    const { playerCount, aiFill } = lobby.settings
    if (!aiFill && lobby.players.length < playerCount) {
      return { ok: false, reason: `Waiting for ${playerCount - lobby.players.length} more player(s), or enable bot fill.` }
    }

    // Seating: host, guests in join order, then bots (random names each game).
    const seats: Array<{ id: string; name: string; avatar: string; isAI: boolean; aiDifficulty: 'normal' }> = []
    for (const p of lobby.players) {
      if (p.isAI) continue
      seats.push({ id: p.id, name: p.name, avatar: p.avatar, isAI: false, aiDifficulty: 'normal' })
    }
    const botNames = pickAiNames(playerCount - lobby.players.length)
    const botAvatars = pickAiAvatars(Math.max(0, playerCount - lobby.players.length))
    let bot = 0
    while (seats.length < playerCount) {
      seats.push({
        id: `bot${bot + 1}`, name: botNames[bot] ?? `Bot ${bot + 1}`,
        avatar: botAvatars[bot] ?? 'star',
        isAI: true, aiDifficulty: 'normal',
      })
      bot++
    }

    const state = createGame({ players: seats })
    ctx.state = state
    set({ projection: projectState(state, 'host'), status: 'game' })
    broadcastLobby(lobby)
    broadcastGameToGuests(state)
    armDealingFlip()
    return { ok: true }
  },

  playCards: (cards) => {
    if (get().role === 'guest') {
      sendGuestMove({ type: 'play', cards: cards.map((c) => c.id) })
      return
    }
    applyHostMove({ type: 'play', cards, playerId: 'host' })
  },

  pass: () => {
    if (get().role === 'guest') {
      sendGuestMove({ type: 'pass' })
      return
    }
    applyHostMove({ type: 'pass', playerId: 'host' })
  },

  rematch: () => {
    const ctx = hostCtx
    if (!ctx?.state || get().role !== 'host') return
    if (ctx.state.phase !== 'game_over') return
    const next = createNextGame(ctx.state)
    ctx.state = next
    set({ projection: projectState(next, 'host'), status: 'game' })
    broadcastGameToGuests(next)
    armDealingFlip()
  },

  // -------------------------------------------------------------------------
  // Guest
  // -------------------------------------------------------------------------

  joinWithInvite: async (code) => {
    teardownAll()
    set({ connecting: true, error: null })
    let payload: SignalPayload
    try {
      payload = await decodeSignal(code)
    } catch {
      set({ connecting: false })
      return { ok: false, reason: 'That invite code could not be read. Scan or paste it again.' }
    }
    if (payload.t !== 'o') {
      set({ connecting: false })
      return { ok: false, reason: 'That is a player reply, not a lobby invite.' }
    }

    guestCtx = { dc: null, youId: null }
    const pc = new RTCPeerConnection({ iceServers: [] })
    guestPc = pc
    pc.ondatachannel = (ev) => {
      const dc = ev.channel
      if (guestCtx) guestCtx.dc = dc
      wireGuestChannel(dc)
    }
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: payload.sdp })
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      await waitIce(pc)
    } catch {
      teardownAll()
      set({ connecting: false })
      return { ok: false, reason: 'Could not start the connection — ask the host for a fresh invite.' }
    }

    const reply: SignalPayload = { v: 1, t: 'a', tag: payload.tag, sdp: pc.localDescription?.sdp ?? '' }
    const answerCode = await encodeSignal(reply)
    set({
      answerCode, role: 'guest', status: 'joining', myLanId: null,
      lobby: null, projection: null, connecting: false,
    })
    return { ok: true }
  },

  leave: () => {
    const ctx = hostCtx
    if (get().role === 'host' && ctx) {
      for (const peer of ctx.peers.values()) {
        safeSend(peer.dc, { kind: 'closed', reason: 'The host closed the lobby.' })
      }
    }
    teardownAll()
    set({
      role: null, status: 'idle', lobby: null, projection: null, myLanId: null,
      error: null, inviteCode: null, answerCode: null, connecting: false,
    })
  },

  dismissError: () => set({ error: null }),
}))

// ---------------------------------------------------------------------------
// Shared helpers (module-scoped: one LAN session per tab)
// ---------------------------------------------------------------------------

interface HostCtx {
  peers: Map<string, LanPeer>
  guestSeq: number
  state: GameStateOrNull
  timers: ReturnType<typeof setTimeout>[]
  pending: Map<string, { pc: RTCPeerConnection; dc: RTCDataChannel }>
}

type GameStateOrNull = ReturnType<typeof createGame> | null

let hostCtx: HostCtx | null = null
let guestCtx: { dc: RTCDataChannel | null; youId: string | null } | null = null
let guestPc: RTCPeerConnection | null = null

function profilePlayer(id: string): LanPlayer {
  const p = useProfile.getState()
  return {
    id,
    name: p.nickname || (id === 'host' ? 'Host' : 'Player'),
    avatar: p.avatar,
    isAI: false, connected: true, isHost: false,
  }
}

function animSpeed(): AnimSpeed {
  return useProfile.getState().settings.animationSpeed
}

function clearTimers(ctx: HostCtx) {
  for (const t of ctx.timers) clearTimeout(t)
  ctx.timers = []
}

function later(ctx: HostCtx, fn: () => void, ms: number) {
  ctx.timers.push(setTimeout(fn, ms))
}

function safeSend(dc: RTCDataChannel | null | undefined, msg: Wire) {
  try {
    if (dc && dc.readyState === 'open') dc.send(JSON.stringify(msg))
  } catch {
    // channel closing mid-send is harmless; the disconnect path handles it
  }
}

function waitIce(pc: RTCPeerConnection, timeoutMs = 3500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', on)
      clearTimeout(timer)
      resolve()
    }
    const on = () => {
      if (pc.iceGatheringState === 'complete') done()
    }
    const timer = setTimeout(done, timeoutMs)
    pc.addEventListener('icegatheringstatechange', on)
  })
}

// ---------------------------------------------------------------------------
// Host channel
// ---------------------------------------------------------------------------

function wireHostChannel(dc: RTCDataChannel) {
  dc.onmessage = (ev) => {
    let msg: Wire
    try {
      msg = JSON.parse(String(ev.data)) as Wire
    } catch {
      return
    }
    const ctx = hostCtx
    if (!ctx) return
    if (msg.kind === 'hello') {
      const pendingPeer = [...ctx.pending.entries()].find(([, p]) => p.dc === dc)
      if (!pendingPeer) return
      const [tag, pending] = pendingPeer
      ctx.pending.delete(tag)

      const lobby = useLanGame.getState().lobby
      if (!lobby) return
      const name = String(msg.name ?? 'Player').trim().slice(0, 20) || 'Player'
      const avatar = String(msg.avatar ?? 'spade').slice(0, 32) || 'spade'
      const gameRunning = ctx.state !== null && ctx.state.phase !== 'dealing' && ctx.state.phase !== 'game_over'

      // Same-player detection: a returning player with an OFFLINE seat under
      // the same nickname re-attaches to that exact seat — lobby or mid-game.
      const returning = lobby.players.find(
        (p) => !p.isAI && !p.connected && p.name.toLowerCase() === name.toLowerCase(),
      )

      if (gameRunning && !returning) {
        safeSend(dc, {
          kind: 'error',
          message: 'This game already started — only players from this lobby can rejoin.',
        })
        return
      }

      let guestId: string
      if (returning) {
        guestId = returning.id
        ctx.peers.set(guestId, { id: guestId, pc: pending.pc, dc })
        const players = lobby.players.map((p) => (p.id === guestId ? { ...p, connected: true, avatar } : p))
        const next: LanLobby = { ...lobby, players }
        useLanGame.setState({ lobby: next })
        safeSend(dc, { kind: 'lobby', youId: guestId, lobby: next })
        if (ctx.state) {
          safeSend(dc, { kind: 'game', projection: projectState(ctx.state, guestId) })
        }
        broadcastLobby(next)
        if (gameRunning) armNextMove()
        return
      }

      // New player (lobby only): take the next open seat.
      ctx.guestSeq += 1
      guestId = `g${ctx.guestSeq}`
      ctx.peers.set(guestId, { id: guestId, pc: pending.pc, dc })
      if (lobby.players.some((p) => p.id === guestId)) return
      const players: LanPlayer[] = [
        ...lobby.players,
        { id: guestId, name, avatar, isAI: false, connected: true, isHost: false },
      ]
      const next: LanLobby = { ...lobby, players }
      useLanGame.setState({ lobby: next })
      broadcastLobby(next)
      return
    }
    if (msg.kind === 'move') {
      const state = ctx.state
      if (!state) return
      const guestId = [...ctx.peers.entries()].find(([, p]) => p.dc === dc)?.[0]
      if (!guestId) return
      if (state.turnPlayerId !== guestId || state.phase !== 'awaiting_move') {
        safeSend(dc, { kind: 'error', message: 'It is not your turn.' })
        return
      }
      let move: Move
      if (msg.type === 'pass') {
        move = { type: 'pass', playerId: guestId }
      } else {
        const hand = state.players.find((p) => p.id === guestId)!.hand
        const ids = new Set(msg.cards ?? [])
        const chosen = hand.filter((c) => ids.has(c.id))
        if (chosen.length !== ids.size) {
          safeSend(dc, { kind: 'error', message: 'You cannot play cards you do not hold.' })
          return
        }
        move = { type: 'play', cards: chosen, playerId: guestId }
      }
      applyHostMove(move)
      return
    }
  }
  dc.onclose = () => {
    const ctx = hostCtx
    if (!ctx) return
    const entry = [...ctx.peers.entries()].find(([, p]) => p.dc === dc)
    if (!entry) return
    const [guestId] = entry
    ctx.peers.delete(guestId)
    const lobby = useLanGame.getState().lobby
    if (!lobby) return
    if (!ctx.state || ctx.state.phase === 'game_over') {
      const players = lobby.players.filter((p) => p.id !== guestId)
      const next = { ...lobby, players }
      useLanGame.setState({ lobby: next })
      broadcastLobby(next)
    } else {
      const players = lobby.players.map((p) => (p.id === guestId ? { ...p, connected: false } : p))
      const next = { ...lobby, players }
      useLanGame.setState({ lobby: next })
      broadcastLobby(next)
      armNextMove()
    }
  }
}

function broadcastLobby(lobby: LanLobby) {
  const ctx = hostCtx
  if (!ctx) return
  for (const [guestId, peer] of ctx.peers) {
    safeSend(peer.dc, { kind: 'lobby', youId: guestId, lobby })
  }
}

function broadcastGameToGuests(state: NonNullable<GameStateOrNull>) {
  const ctx = hostCtx
  if (!ctx) return
  for (const peer of ctx.peers.values()) {
    safeSend(peer.dc, { kind: 'game', projection: projectState(state, peer.id) })
  }
  useLanGame.setState({ projection: projectState(state, 'host') })
}

function applyHostMove(move: Move) {
  const ctx = hostCtx
  if (!ctx?.state) return
  const r = applyMove(ctx.state, move)
  if (!r.ok) {
    const peer = ctx.peers.get(move.playerId)
    safeSend(peer?.dc, { kind: 'error', message: r.reason ?? 'Illegal move.' })
    return
  }
  ctx.state = r.state
  broadcastGameToGuests(ctx.state)
  if (ctx.state.phase !== 'game_over') armNextMove()
}

/** Schedule the next actor on the host: AI bot, offline seat auto-play, or pause. */
function armNextMove() {
  const ctx = hostCtx
  if (!ctx?.state || ctx.state.phase !== 'awaiting_move') return
  const state = ctx.state
  const turnId = state.turnPlayerId
  const seat = useLanGame.getState().lobby?.players.find((p) => p.id === turnId)

  if (!seat || seat.isAI) {
    later(ctx, runAiTurn, aiDelayFor(animSpeed()))
    return
  }
  if (!seat.connected) {
    // Offline guest: auto-play after a grace pause (pass if legal, else smallest).
    later(ctx, () => {
      const s = hostCtx?.state
      if (!s || s.phase !== 'awaiting_move' || s.turnPlayerId !== turnId) return
      let move: Move = { type: 'pass', playerId: turnId }
      if (!applyMove(s, move).ok) {
        const legal = legalMoves(s, turnId).filter((m) => m.type === 'play') as Array<Extract<Move, { type: 'play' }>>
        if (legal.length === 0) return
        legal.sort((a, b) => a.cards.length - b.cards.length)
        move = legal[0]
      }
      applyHostMove(move)
    }, 3000)
    return
  }
  if (state.activeCombo === null && state.lastSuccessfulPlayerId === turnId) {
    // Winner about to lead: give everyone a beat to read "won the round".
    later(ctx, runAiTurn, roundWonPause(animSpeed()))
  }
}

function runAiTurn() {
  const ctx = hostCtx
  if (!ctx?.state || ctx.state.phase !== 'awaiting_move') return
  const turnId = ctx.state.turnPlayerId
  const seat = useLanGame.getState().lobby?.players.find((p) => p.id === turnId)
  if (seat && !seat.isAI && seat.connected) return
  const move = aiMoveForState(ctx.state, turnId)
  if (move) applyHostMove(move)
}

function armDealingFlip() {
  const ctx = hostCtx
  if (!ctx?.state || ctx.state.phase !== 'dealing') return
  const ms = dealingDuration(animSpeed(), ctx.state.players.length)
  later(ctx, () => {
    const s = hostCtx?.state
    if (!s || s.phase !== 'dealing') return
    hostCtx!.state = beginPlay(s)
    broadcastGameToGuests(hostCtx!.state)
    armNextMove()
  }, ms)
}

// ---------------------------------------------------------------------------
// Guest channel
// ---------------------------------------------------------------------------

function wireGuestChannel(dc: RTCDataChannel) {
  dc.onopen = () => {
    const me = profilePlayer('guest')
    safeSend(dc, { kind: 'hello', name: me.name, avatar: me.avatar })
  }
  dc.onmessage = (ev) => {
    let msg: Wire
    try {
      msg = JSON.parse(String(ev.data)) as Wire
    } catch {
      return
    }
    if (msg.kind === 'lobby') {
      if (guestCtx) guestCtx.youId = msg.youId
      useLanGame.setState({
        lobby: msg.lobby,
        myLanId: msg.youId,
        status: useLanGame.getState().projection ? 'game' : 'lobby',
        answerCode: null,
      })
      return
    }
    if (msg.kind === 'game') {
      useLanGame.setState({ projection: msg.projection, status: 'game' })
      return
    }
    if (msg.kind === 'error') {
      useLanGame.setState({ error: msg.message })
      return
    }
    if (msg.kind === 'closed') {
      teardownAll()
      useLanGame.setState({
        role: null, status: 'closed', lobby: null, projection: null, myLanId: null,
        answerCode: null, inviteCode: null, error: msg.reason,
      })
    }
  }
  dc.onclose = () => {
    if (useLanGame.getState().role === 'guest') {
      teardownAll()
      useLanGame.setState({
        role: null, status: 'closed', lobby: null, projection: null, myLanId: null,
        answerCode: null, inviteCode: null,
        error: 'The host disconnected. Check the Wi-Fi hotspot and rejoin.',
      })
    }
  }
}

function sendGuestMove(move: { type: 'play' | 'pass'; cards?: string[] }) {
  const dc = guestCtx?.dc
  safeSend(dc, { kind: 'move', type: move.type, cards: move.cards })
}

function teardownAll() {
  if (hostCtx) {
    clearTimers(hostCtx)
    for (const p of hostCtx.peers.values()) {
      try { p.dc.close() } catch { /* ignore */ }
      try { p.pc.close() } catch { /* ignore */ }
    }
    for (const p of hostCtx.pending.values()) {
      try { p.pc.close() } catch { /* ignore */ }
    }
    hostCtx = null
  }
  if (guestPc) {
    try { guestPc.close() } catch { /* ignore */ }
    guestPc = null
  }
  guestCtx = null
}

// Dev debugging handle (harmless in production builds).
if (typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__chikichaLan = { useLanGame }
}
