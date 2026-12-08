/**
 * CHIKICHA — authoritative game engine.
 *
 * A pure, UI-independent state machine. Every move goes through
 * `validateMove` / `applyMove`; invalid moves never mutate state.
 * The multiplayer server runs this exact engine as the authority.
 *
 * Round logic:
 *   - The active play is answered by the SAME kind with a strictly higher
 *     rank (the Baklay bridge), otherwise the player passes. Single-card
 *     interruptions of combinations are NOT valid.
 *   - A lone 2 and a Four-of-a-kind Special (the 2s included) are instant
 *     wins: the round ends immediately and the winner leads the next round
 *     with any combination they choose (even another 2 — strategic, not
 *     forced).
 *
 * Event flavor: outdoing a play is just a normal play — it is logged as
 * "X played Y" with an `isBrilliant` bookkeeping flag for the statistics.
 * No praise text is surfaced in the table.
 */

import {
  Card, Combo, ComboKind, GameEvent, GameState, Move, MoveValidation, PlayerState,
} from './types'
import { dealDeck } from './deck'
import {
  canBeatCombo, cardBeats, detectCombination, isInstantWin,
} from './combinations'

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

export interface EnginePlayerSeed {
  id: string
  name: string
  avatar: string
  isAI: boolean
  aiDifficulty?: 'easy' | 'normal' | 'hard'
}

export interface CreateGameOptions {
  players: EnginePlayerSeed[]
  gameNumber?: number
  previousWinnerId?: string | null
  random?: () => number
}

export function createGame(opts: CreateGameOptions): GameState {
  const playerCount = opts.players.length as 2 | 3 | 4
  if (playerCount < 2 || playerCount > 4) throw new Error('Chikicha needs 2–4 players')
  const gameNumber = opts.gameNumber ?? 1

  const hands = dealDeck(playerCount, opts.random)
  const players: PlayerState[] = opts.players.map((p, i) => ({
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    hand: hands[i],
    placement: null,
    isAI: p.isAI,
    aiDifficulty: p.aiDifficulty,
    connected: true,
  }))

  // First game: the holder of 3♦ opens with it. Later games: previous winner opens.
  let starterId: string
  let openingThreeDiamonds = false
  if (gameNumber === 1) {
    const holder = players.find((p) => p.hand.some((c) => c.id === '3D'))
    if (!holder) throw new Error('No player holds the 3♦ — deck deal is broken')
    starterId = holder.id
    openingThreeDiamonds = true
  } else {
    const winner = opts.previousWinnerId
      ? players.find((p) => p.id === opts.previousWinnerId)
      : undefined
    starterId = (winner ?? players[0]).id
  }

  return {
    players,
    activeCombo: null,
    activeOwnerId: null,
    turnPlayerId: starterId,
    passedSinceLastPlay: new Set(),
    lastSuccessfulPlayerId: null,
    roundNumber: 1,
    // The game starts in the dealing phase: UIs play the card-dealing
    // animation and then call beginPlay() to open the first move.
    phase: 'dealing',
    placements: [],
    openingThreeDiamonds,
    openingPlayerId: openingThreeDiamonds ? starterId : null,
    events: [],
    version: 1,
    nextEventId: 1,
    previousWinnerId: opts.previousWinnerId ?? null,
    gameNumber,
  }
}

/**
 * Flip a freshly dealt game from the dealing animation into play.
 * Pure: returns a shallow copy with the phase advanced.
 */
export function beginPlay(state: GameState): GameState {
  if (state.phase !== 'dealing') return state
  return { ...state, phase: 'awaiting_move' }
}

/** Start the next game of a session: previous first place opens, no 3♦ rule. */
export function createNextGame(prev: GameState): GameState {
  const first = prev.placements.find((p) => p.placement === 1)
  return createGame({
    players: prev.players.map((p) => ({
      id: p.id, name: p.name, avatar: p.avatar, isAI: p.isAI, aiDifficulty: p.aiDifficulty,
    })),
    gameNumber: prev.gameNumber + 1,
    previousWinnerId: first?.playerId ?? null,
  })
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function pushEvent(state: GameState, event: Omit<GameEvent, 'id'>): void {
  state.events.push({ ...event, id: state.nextEventId++ })
  if (state.events.length > 200) state.events.splice(0, state.events.length - 200)
}

export function unfinishedPlayers(state: GameState): PlayerState[] {
  return state.players.filter((p) => p.placement === null)
}

function nextUnfinishedAfter(state: GameState, fromId: string): PlayerState | null {
  const n = state.players.length
  const start = state.players.findIndex((p) => p.id === fromId)
  for (let step = 1; step <= n; step++) {
    const p = state.players[(start + step) % n]
    if (p.placement === null) return p
  }
  return null
}

function playerById(state: GameState, id: string): PlayerState | undefined {
  return state.players.find((p) => p.id === id)
}

// ---------------------------------------------------------------------------
// Validation — the single authoritative gatekeeper
// ---------------------------------------------------------------------------

export function validateMove(state: GameState, move: Move): MoveValidation {
  if (state.phase !== 'awaiting_move') return { ok: false, reason: 'The game is not active.' }
  const player = playerById(state, move.playerId)
  if (!player) return { ok: false, reason: 'Unknown player.' }
  if (state.turnPlayerId !== player.id) return { ok: false, reason: 'It is not your turn.' }
  if (player.placement !== null) return { ok: false, reason: 'You already finished this game.' }

  if (move.type === 'pass') {
    // The round leader must play — a leader always has at least a single card.
    if (!state.activeCombo) return { ok: false, reason: 'You won the round and must lead.' }
    return { ok: true }
  }

  // --- play move ---
  const { cards } = move
  if (!cards || cards.length === 0) return { ok: false, reason: 'Select at least one card.' }

  // Opening rule: first game, first play must be exactly the 3♦.
  if (state.openingThreeDiamonds && state.activeCombo === null) {
    if (cards.length !== 1 || cards[0].id !== '3D') {
      return { ok: false, reason: 'The first play of the first game must be the 3♦.' }
    }
  }

  // Card ownership + no duplicates.
  const handIds = new Set(player.hand.map((c) => c.id))
  const seen = new Set<string>()
  for (const c of cards) {
    if (!handIds.has(c.id)) return { ok: false, reason: 'You cannot play cards you do not hold.' }
    if (seen.has(c.id)) return { ok: false, reason: 'Duplicate card selected.' }
    seen.add(c.id)
  }

  const combo = detectCombination(cards)
  if (!combo) return { ok: false, reason: 'That is not a valid Chikicha combination.' }

  // Response rules against the active play.
  if (state.activeCombo) {
    const result = canBeatCombo(combo, state.activeCombo)
    if (!result.ok) return { ok: false, reason: result.reason }
    // Any accepted response that is not an instant win outdid the active
    // play (the Baklay bridge: same kind, strictly higher rank).
    return { ok: true, combo, isBrilliant: !isInstantWin(combo) }
  }

  return { ok: true, combo, isBrilliant: false }
}

function cardLabel(card: Card): string {
  const labels: Record<number, string> = {
    3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
    11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2',
  }
  const suits: Record<string, string> = { D: '♦', C: '♣', H: '♥', S: '♠' }
  return `${labels[card.rank]}${suits[card.suit]}`
}

// ---------------------------------------------------------------------------
// State transitions
// ---------------------------------------------------------------------------

/** Attempt a move. Returns the new state (immutably) and why a move failed. */
export function applyMove(
  state: GameState,
  move: Move,
): {
  ok: boolean
  state: GameState
  reason?: string
  isBrilliant?: boolean
  /** Player id that won a round through this move (instant win or passes). */
  roundWinnerId?: string
  /** Kind of the accepted play (for stats). */
  playedKind?: ComboKind
} {
  const validation = validateMove(state, move)
  if (!validation.ok) return { ok: false, state, reason: validation.reason }

  const next: GameState = structuredClone(state)
  next.version += 1
  // Set doesn't survive structuredClone as a Set — restore it.
  next.passedSinceLastPlay = new Set(state.passedSinceLastPlay)

  const player = playerById(next, move.playerId)!

  if (move.type === 'pass') {
    next.passedSinceLastPlay.add(player.id)
    pushEvent(next, { text: `${player.name} passed`, kind: 'pass', playerName: player.name })

    // Round ends when every other unfinished player has passed since the last
    // successful play. Passing is temporary — passers stay eligible and the
    // count resets on any successful play.
    const others = unfinishedPlayers(next).filter((p) => p.id !== next.activeOwnerId)
    if (others.length > 0 && others.every((p) => next.passedSinceLastPlay.has(p.id))) {
      const winner = playerById(next, next.lastSuccessfulPlayerId ?? '')
      if (winner) {
        pushEvent(next, { text: `${winner.name} won the round`, kind: 'round', playerName: winner.name })
      }
      next.roundNumber += 1
      next.activeCombo = null
      next.activeOwnerId = null
      next.passedSinceLastPlay = new Set()
      // The round winner leads; if they finished mid-round, play continues
      // from the next unfinished player.
      const leader = winner && winner.placement === null
        ? winner
        : nextUnfinishedAfter(next, next.lastSuccessfulPlayerId ?? player.id)
      next.turnPlayerId = leader ? leader.id : next.turnPlayerId
      return { ok: true, state: next, roundWinnerId: winner?.id }
    } else {
      const nxt = nextUnfinishedAfter(next, player.id)
      if (nxt) next.turnPlayerId = nxt.id
    }
    return { ok: true, state: next }
  }

  // --- successful play ---
  const combo = validation.combo!
  const playedIds = new Set(move.cards.map((c) => c.id))
  player.hand = player.hand.filter((c) => !playedIds.has(c.id))

  // An instant win (lone 2, Special, Four 2s) takes the round on the spot —
  // nothing becomes active because nobody answers it.
  const instantWin = isInstantWin(combo)

  if (instantWin) {
    next.lastSuccessfulPlayerId = player.id
    next.passedSinceLastPlay = new Set()
  } else {
    next.activeCombo = combo
    next.activeOwnerId = player.id
    next.lastSuccessfulPlayerId = player.id
    next.passedSinceLastPlay = new Set()
  }

  // Events. Cards ride along so clients can render the public thrown pile.
  if (combo.kind === 'four_special') {
    pushEvent(next, {
      text: `FOUR OF A KIND — ${combo.label.replace('Four of a Kind — Special ', '').toUpperCase()}! (${player.name})`,
      kind: 'special', playerName: player.name, cards: combo.cards,
    })
  } else if (instantWin) {
    pushEvent(next, { text: `${player.name} won the round with the 2`, kind: 'instant', playerName: player.name, cards: combo.cards })
  } else {
    const what = combo.kind === 'single' ? cardLabel(move.cards[0]) : shortComboText(combo)
    pushEvent(next, {
      text: `${player.name} played ${what}`, kind: 'play', playerName: player.name, cards: combo.cards,
      isBrilliant: validation.isBrilliant,
    })
  }

  if (next.openingThreeDiamonds) next.openingThreeDiamonds = false

  // Did the player finish?
  if (player.hand.length === 0) {
    const placement = next.placements.length + 1
    player.placement = placement
    next.placements.push({
      playerId: player.id, name: player.name, placement, remainingCards: 0,
    })
    pushEvent(next, {
      text: `${player.name} finished ${ordinal(placement)}!`,
      kind: 'finish', playerName: player.name,
    })

    const remaining = unfinishedPlayers(next)
    if (remaining.length === 1) {
      const last = remaining[0]
      last.placement = next.players.length
      next.placements.push({
        playerId: last.id, name: last.name, placement: last.placement, remainingCards: last.hand.length,
      })
      pushEvent(next, {
        text: `${last.name} is out of the game with ${last.hand.length} card${last.hand.length === 1 ? '' : 's'} left.`,
        kind: 'finish', playerName: last.name,
      })
      next.phase = 'game_over'
      return { ok: true, state: next, isBrilliant: validation.isBrilliant, playedKind: combo.kind }
    }
    // Advance to the next unfinished player after the finisher.
    const nxt = nextUnfinishedAfter(next, player.id)
    if (nxt) next.turnPlayerId = nxt.id
    return { ok: true, state: next, isBrilliant: validation.isBrilliant, roundWinnerId: instantWin ? player.id : undefined, playedKind: combo.kind }
  }

  if (instantWin) {
    // Round over. The instant winner leads the next round with any
    // combination they want — another 2 is legal but never required.
    if (combo.kind !== 'single') {
      pushEvent(next, { text: `${player.name} won the round`, kind: 'round', playerName: player.name })
    }
    next.roundNumber += 1
    next.activeCombo = null
    next.activeOwnerId = null
    next.passedSinceLastPlay = new Set()
    next.turnPlayerId = player.id
    return { ok: true, state: next, isBrilliant: validation.isBrilliant, roundWinnerId: player.id, playedKind: combo.kind }
  }

  const nxt = nextUnfinishedAfter(next, player.id)
  if (nxt) next.turnPlayerId = nxt.id
  return { ok: true, state: next, isBrilliant: validation.isBrilliant, playedKind: combo.kind }
}

/** Short description of a combination for event text ("Pair of 9s"). */
function shortComboText(combo: Combo): string {
  return combo.label
}

function ordinal(n: number): string {
  return ['1st', '2nd', '3rd', '4th'][n - 1] ?? `${n}th`
}

// ---------------------------------------------------------------------------
// Legal move enumeration (used by the AI; every candidate re-validated)
// ---------------------------------------------------------------------------

interface RankGroup { rank: number; cards: Card[] }

function rankGroups(hand: Card[]): RankGroup[] {
  const map = new Map<number, Card[]>()
  for (const c of hand) {
    const g = map.get(c.rank)
    if (g) g.push(c)
    else map.set(c.rank, [c])
  }
  return [...map.entries()].map(([rank, cards]) => ({ rank, cards }))
}

/** All combinations the AI could theoretically form from its own hand. */
export function candidatePlays(hand: Card[]): Card[][] {
  const out: Card[][] = []
  const groups = rankGroups(hand).sort((a, b) => a.rank - b.rank)
  const best = (cards: Card[], n: number) => {
    // Strongest n cards of a rank group (for tie-breaks inside combos).
    return [...cards].sort((a, b) => (cardBeats(b, a) ? 1 : -1)).slice(0, n)
  }

  // Singles (each card individually).
  for (const c of hand) out.push([c])
  // Pairs / triples / fours.
  for (const g of groups) {
    if (g.cards.length >= 2) out.push(best(g.cards, 2))
    if (g.cards.length >= 3) out.push(best(g.cards, 3))
    if (g.cards.length === 4) out.push(best(g.cards, 4))
  }

  // Straights: linear runs and the ace-low wrap, exactly 5 cards.
  const byRank = new Map(groups.map((g) => [g.rank, g.cards]))
  const has = (r: number) => byRank.get(r)
  const runRanks = (seq: number[]) => {
    if (!seq.every((r) => has(r))) return null
    const cards: Card[] = []
    for (const r of seq) {
      const pool = has(r)!
      // Use the strongest card of the top rank, cheapest elsewhere.
      cards.push(best(pool, 1)[0])
    }
    return cards
  }
  for (let start = 3; start <= 10; start++) {
    const seq = [start, start + 1, start + 2, start + 3, start + 4]
    const cards = runRanks(seq)
    if (cards) out.push(cards)
  }
  const wrapSeq = [14, 15, 3, 4, 5]
  const wrapCards = runRanks(wrapSeq)
  if (wrapCards) out.push(wrapCards)

  // Straight doubles: consecutive ranks with at least 2 cards each.
  for (let start = 3; start <= 13; start++) {
    for (let len = 3; start + len - 1 <= 14; len++) {
      const seq: number[] = []
      for (let r = start; r <= start + len - 1; r++) seq.push(r)
      if (!seq.every((r) => (byRank.get(r)?.length ?? 0) >= 2)) continue
      const cards: Card[] = []
      for (const r of seq) cards.push(best(byRank.get(r)!, 2).slice(0, 2)[0], best(byRank.get(r)!, 2).slice(1, 2)[0])
      out.push(cards)
    }
  }
  // Ace-low wrapped straight doubles: A,A,2,2,3,3,(... up to 13 ranks).
  for (let end = 3; end <= 13; end++) {
    const seq = [14, 15]
    for (let r = 3; r <= end; r++) seq.push(r)
    if (!seq.every((r) => (byRank.get(r)?.length ?? 0) >= 2)) continue
    const cards: Card[] = []
    for (const r of seq) {
      const b = best(byRank.get(r)!, 2)
      cards.push(b[0], b[1])
    }
    out.push(cards)
  }

  // Full houses: every triple rank × every pair rank.
  for (const t of groups) {
    if (t.cards.length < 3) continue
    for (const p of groups) {
      if (p.rank === t.rank || p.cards.length < 2) continue
      out.push([...best(t.cards, 3), ...best(p.cards, 2)])
    }
  }

  return out
}

/** Every legal move for the given player right now (validator-approved). */
export function legalMoves(state: GameState, playerId: string): Move[] {
  const player = playerById(state, playerId)
  if (!player || player.placement !== null || state.turnPlayerId !== playerId) return []

  const moves: Move[] = []
  if (state.activeCombo) moves.push({ type: 'pass', playerId })

  for (const cards of candidatePlays(player.hand)) {
    const move: Move = { type: 'play', cards, playerId }
    if (validateMove(state, move).ok) moves.push(move)
  }
  return moves
}

// ---------------------------------------------------------------------------
// Privacy projection for multiplayer clients
// ---------------------------------------------------------------------------

export function projectState(state: GameState, viewerId: string) {
  const viewer = playerById(state, viewerId)
  return {
    version: state.version,
    phase: state.phase,
    players: state.players.map((p) => ({
      id: p.id, name: p.name, avatar: p.avatar, cardCount: p.hand.length,
      placement: p.placement, isAI: p.isAI, connected: p.connected,
    })),
    myHand: viewer ? [...viewer.hand] : [],
    myPlayerId: viewerId,
    turnPlayerId: state.turnPlayerId,
    activeCombo: state.activeCombo,
    activeOwnerId: state.activeOwnerId,
    activeOwnerName: state.activeOwnerId ? playerById(state, state.activeOwnerId)?.name ?? null : null,
    passedSinceLastPlay: [...state.passedSinceLastPlay],
    lastSuccessfulPlayerId: state.lastSuccessfulPlayerId,
    roundNumber: state.roundNumber,
    placements: state.placements,
    events: state.events.slice(-60),
    openingThreeDiamonds: state.openingThreeDiamonds,
    gameNumber: state.gameNumber,
  }
}
