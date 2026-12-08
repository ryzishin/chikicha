/**
 * CHIKICHA — online multiplayer client (socket.io).
 * Talks to the authoritative room server through the gateway.
 */

import { create } from 'zustand'
import { io, Socket } from 'socket.io-client'
import { Card, GameProjection, RoomSettings, RoomView } from '@/lib/game/types'
import { useProfile } from '@/lib/store/profile'

export type OnlineStatus = 'idle' | 'connecting' | 'lobby' | 'game' | 'closed'

interface OnlineStore {
  status: OnlineStatus
  connected: boolean
  sessionId: string | null
  room: RoomView | null
  projection: GameProjection | null
  error: string | null
  lastErrorAt: number

  ensureSocket: () => void
  createRoom: (settings: RoomSettings) => Promise<{ ok: boolean; code?: string; reason?: string }>
  joinRoom: (code: string) => Promise<{ ok: boolean; reason?: string }>
  leaveRoom: () => void
  updateSettings: (settings: RoomSettings) => void
  toggleReady: () => void
  startGame: () => Promise<{ ok: boolean; reason?: string }>
  playCards: (cards: Card[]) => void
  pass: () => void
  rematch: () => void
  dismissError: () => void
  reset: () => void
}

let socket: Socket | null = null

function getSessionId(): string | null {
  if (typeof window === 'undefined') return null
  return localStorage.getItem('chikicha-session-id')
}

/**
 * Room-server URL. Self-hosting? Point NEXT_PUBLIC_GAME_SERVER_URL at your
 * socket server (e.g. http://192.168.1.10:3003 or a same-domain /socket
 * proxy). Unset, it falls back to the managed gateway path.
 */
const SERVER_URL = process.env.NEXT_PUBLIC_GAME_SERVER_URL || '/?XTransformPort=3003'

export const useOnlineGame = create<OnlineStore>((set, get) => ({
  status: 'idle',
  connected: false,
  sessionId: null,
  room: null,
  projection: null,
  error: null,
  lastErrorAt: 0,

  ensureSocket: () => {
    if (socket) return
    set({ status: 'connecting' })
    socket = io(SERVER_URL, {
      path: '/',
      auth: { sessionId: getSessionId() },
      reconnection: true,
      reconnectionDelay: 800,
      transports: ['websocket', 'polling'],
    })

    socket.on('connect', () => set({ connected: true }))
    socket.on('disconnect', () => set({ connected: false }))
    socket.on('session:bound', ({ sessionId }) => {
      localStorage.setItem('chikicha-session-id', sessionId)
      set({ sessionId })
    })
    socket.on('room:state', ({ room }) => {
      set((s) => {
        if (room && s.status !== 'game') return { room, status: 'lobby', error: null }
        if (!room && s.status !== 'game') return { room: null, status: 'idle' }
        return { room }
      })
    })
    socket.on('game:update', ({ projection }) => {
      if (!projection) return
      set({ projection, status: projection.phase === 'game_over' ? 'game' : 'game' })
    })
    socket.on('game:error', ({ message }) => {
      set({ error: message, lastErrorAt: Date.now() })
    })
    socket.on('room:closed', ({ reason }) => {
      set({
        room: null, projection: null, status: 'closed', error: reason,
      })
    })
  },

  createRoom: async (settings) => {
    get().ensureSocket()
    const profile = useProfile.getState()
    if (!profile.nickname) {
      return { ok: false, reason: 'Pick a nickname first (Settings).' }
    }
    return new Promise((resolve) => {
      const s = socket!
      // The persistent 'room:state' listener (registered in ensureSocket)
      // handles the lobby transition; the ack only confirms the code.
      const handler = (r: { ok: boolean; code?: string; reason?: string }) => {
        if (r.ok) {
          set({ status: 'lobby', error: null })
          resolve({ ok: true, code: r.code })
        } else {
          resolve({ ok: false, reason: r.reason })
        }
      }
      s.emit('room:create', { name: profile.nickname, avatar: profile.avatar, settings }, handler)
      setTimeout(() => resolve({ ok: false, reason: 'Server did not respond.' }), 6000)
    })
  },

  joinRoom: async (code) => {
    get().ensureSocket()
    const profile = useProfile.getState()
    if (!profile.nickname) {
      return { ok: false, reason: 'Pick a nickname first (Settings).' }
    }
    return new Promise((resolve) => {
      socket!.emit(
        'room:join',
        { code: code.trim().toUpperCase(), name: profile.nickname, avatar: profile.avatar },
        (r: { ok: boolean; reason?: string }) => {
          if (r.ok) set({ status: 'lobby', error: null })
          resolve(r)
        },
      )
      setTimeout(() => resolve({ ok: false, reason: 'Server did not respond.' }), 6000)
    })
  },

  leaveRoom: () => {
    socket?.emit('room:leave')
    set({ room: null, projection: null, status: 'idle' })
  },

  updateSettings: (settings) => {
    socket?.emit('room:settings', { settings })
  },

  toggleReady: () => {
    socket?.emit('room:ready')
  },

  startGame: async () => {
    return new Promise((resolve) => {
      socket!.emit('room:start', (r: { ok: boolean; reason?: string }) => resolve(r))
      setTimeout(() => resolve({ ok: false, reason: 'Server did not respond.' }), 6000)
    })
  },

  playCards: (cards) => {
    socket?.emit('game:move', { type: 'play', cards: cards.map((c) => c.id) })
  },

  pass: () => {
    socket?.emit('game:move', { type: 'pass' })
  },

  rematch: () => {
    socket?.emit('game:rematch')
  },

  dismissError: () => set({ error: null }),

  reset: () => {
    set({ room: null, projection: null, status: 'idle', error: null })
  },
}))

// Dev debugging handle (harmless in production builds).
if (typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__chikicha = { useOnlineGame }
}
