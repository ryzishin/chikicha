/**
 * CHIKICHA — local game store (vs AI).
 *
 * The browser runs the same authoritative engine the multiplayer server uses.
 * AI decisions flow through the engine's validator.
 */

import { create } from 'zustand'
import {
  AiDifficulty, Card, GameState, GameEvent,
} from '@/lib/game/types'
import { applyMove, beginPlay, createGame, createNextGame } from '@/lib/game/engine'
import { aiMoveForState } from '@/lib/game/ai'
import { aiDelayFor, dealingDuration, roundWonPause } from '@/lib/game/timing'
import { pickAiNames } from '@/lib/game/names'
import { pickAiAvatars } from '@/components/game/AvatarView'
import { useProfile } from '@/lib/store/profile'
import { playSound, vibrate } from '@/lib/fx'

export type LocalMode = 'ai'

interface LocalGameStore {
  mode: LocalMode | null
  state: GameState | null
  difficulty: AiDifficulty
  /** Per-game counters for the local profile owner (stats). */
  roundsWon: number
  brilliantsUsed: number
  specialsUsed: number
  /** Increments when a new game starts (used to reset table UI state). */
  tableEpoch: number

  startAiGame: (difficulty: AiDifficulty, playerCount: 2 | 3 | 4) => void
  playCards: (cards: Card[]) => { ok: boolean; reason?: string; isBrilliant?: boolean }
  pass: () => { ok: boolean; reason?: string }
  nextGame: () => void
  quit: () => void
}

let aiTimer: ReturnType<typeof setTimeout> | null = null
let dealTimer: ReturnType<typeof setTimeout> | null = null

function clearAiTimer() {
  if (aiTimer) {
    clearTimeout(aiTimer)
    aiTimer = null
  }
  if (dealTimer) {
    clearTimeout(dealTimer)
    dealTimer = null
  }
}

function scheduleAi(get: () => LocalGameStore, set: (fn: (s: LocalGameStore) => Partial<LocalGameStore>) => void) {
  clearAiTimer()
  const { state } = get()
  if (!state || state.phase !== 'awaiting_move') return
  const current = state.players.find((p) => p.id === state.turnPlayerId)
  if (!current || !current.isAI) return

  const speed = useProfile.getState().settings.animationSpeed
  // After winning a round, give the table a beat before the winner leads —
  // the AI dumping its next 2 a blink later read like a bug.
  const delay =
    state.activeCombo === null && state.lastSuccessfulPlayerId === current.id
      ? roundWonPause(speed)
      : aiDelayFor(speed)

  aiTimer = setTimeout(() => {
    const s = get().state
    if (!s || s.phase !== 'awaiting_move') return
    if (s.players.find((p) => p.id === s.turnPlayerId)?.id !== current.id) return
    const move = aiMoveForState(s, current.id)
    if (!move) return
    const r = applyMove(s, move)
    if (!r.ok) return
    set(() => ({ state: r.state }))
    chain(get, set)
  }, delay)
}

function chain(get: () => LocalGameStore, set: (fn: (s: LocalGameStore) => Partial<LocalGameStore>) => void) {
  const s = get().state
  if (!s) return
  if (s.phase === 'game_over') {
    recordResult(get, set)
    return
  }
  if (s.phase === 'dealing') {
    // The dealing animation is running; play opens when the flip timer fires.
    return
  }
  const current = s.players.find((p) => p.id === s.turnPlayerId)
  if (current?.isAI) scheduleAi(get, set)
}

function armDealingFlip(get: () => LocalGameStore, set: (fn: (s: LocalGameStore) => Partial<LocalGameStore>) => void) {
  const { state } = get()
  if (!state || state.phase !== 'dealing') return
  const speed = useProfile.getState().settings.animationSpeed
  const ms = dealingDuration(speed, state.players.length)
  dealTimer = setTimeout(() => {
    const s = get().state
    if (!s || s.phase !== 'dealing') return
    set(() => ({ state: beginPlay(s) }))
    chain(get, set)
  }, ms)
}

function recordResult(get: () => LocalGameStore, set: (fn: (s: LocalGameStore) => Partial<LocalGameStore>) => void) {
  const { state, mode, roundsWon, brilliantsUsed, specialsUsed } = get()
  if (!state || !mode) return
  if (mode !== 'ai') return
  const me = state.players.find((p) => p.id === 'me')
  if (!me || me.placement === null) return
  useProfile.getState().recordGame({
    placement: me.placement,
    playerCount: state.players.length,
    roundsWon, brilliant: brilliantsUsed, special: specialsUsed,
    mode: 'ai',
  })
}

export const useLocalGame = create<LocalGameStore>((set, get) => ({
  mode: null,
  state: null,
  difficulty: 'normal',
  roundsWon: 0,
  brilliantsUsed: 0,
  specialsUsed: 0,
  tableEpoch: 0,

  startAiGame: (difficulty, playerCount) => {
    clearAiTimer()
    const profile = useProfile.getState()
    // Fresh names and avatar chips every game — never the same table twice.
    const names = pickAiNames(playerCount - 1)
    const avatars = pickAiAvatars(playerCount - 1)
    const state = createGame({
      players: [
        { id: 'me', name: profile.nickname || 'You', avatar: profile.avatar, isAI: false },
        ...names.map((name, i) => ({
          id: `ai${i + 1}`, name, avatar: avatars[i] ?? 'star', isAI: true, aiDifficulty: difficulty,
        })),
      ],
    })
    set({
      mode: 'ai', state, difficulty, roundsWon: 0, brilliantsUsed: 0,
      specialsUsed: 0, tableEpoch: get().tableEpoch + 1,
    })
    playSound('deal', profile.settings.sound)
    armDealingFlip(get, set)
  },

  playCards: (cards) => {
    const { state, mode } = get()
    if (!state) return { ok: false, reason: 'No game running.' }
    const meId = state.turnPlayerId
    const r = applyMove(state, { type: 'play', cards, playerId: meId })
    if (!r.ok) return { ok: false, reason: r.reason }

    // Stats for the profile owner in AI mode.
    if (mode === 'ai' && meId === 'me') {
      const patch: Partial<LocalGameStore> = { state: r.state }
      // Brilliants count outdid plays (same-kind higher responses).
      if (r.isBrilliant) patch.brilliantsUsed = get().brilliantsUsed + 1
      // Instant wins clear the table, so the play kind is reported directly.
      if (r.playedKind === 'four_special') patch.specialsUsed = get().specialsUsed + 1
      // Round win for the human: instant wins and pass-end round victories.
      if (r.roundWinnerId === 'me') patch.roundsWon = get().roundsWon + 1
      set(patch)
    } else {
      set({ state: r.state })
    }
    const settings = useProfile.getState().settings
    playSound('play', settings.sound)
    vibrate(15, settings.haptics)
    chain(get, set)
    return { ok: true, isBrilliant: r.isBrilliant }
  },

  pass: () => {
    const { state } = get()
    if (!state) return { ok: false, reason: 'No game running.' }
    const meId = state.turnPlayerId
    const r = applyMove(state, { type: 'pass', playerId: meId })
    if (!r.ok) return { ok: false, reason: r.reason }
    set({ state: r.state })
    const settings = useProfile.getState().settings
    playSound('pass', settings.sound)
    vibrate(8, settings.haptics)
    chain(get, set)
    return { ok: true }
  },

  nextGame: () => {
    const { state } = get()
    if (!state) return
    clearAiTimer()
    const next = createNextGame(state)
    set({
      state: next, roundsWon: 0, brilliantsUsed: 0, specialsUsed: 0,
      tableEpoch: get().tableEpoch + 1,
    })
    playSound('deal', useProfile.getState().settings.sound)
    armDealingFlip(get, set)
  },

  quit: () => {
    clearAiTimer()
    set({ mode: null, state: null })
  },
}))

/** Latest events newer than `seenId`, for toasts and sounds. */
export function newEvents(state: GameState, seenId: number): GameEvent[] {
  return state.events.filter((e) => e.id > seenId)
}

// Dev debugging handle (harmless in production builds).
if (typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__chikichaLocal = { useLocalGame }
}
