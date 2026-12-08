/**
 * CHIKICHA — AI opponents.
 *
 * The AI only ever sees: its own hand, the public active play, card counts,
 * and the public event log. It never reads other players' private hands.
 * Every candidate the AI considers is checked with the same authoritative
 * `validateMove` used for humans — the AI cannot submit illegal moves.
 *
 * The AI understands the round logic: ordinary responses must outdo the
 * active play (same kind, higher rank — the Baklay bridge), and a lone 2 or
 * a Four-of-a-kind Special instantly wins the round — after which the AI
 * leads the next round with whatever it chooses (weapon pacing keeps it
 * from burning 2s back-to-back early).
 */

import { Card, Combo, GameState, Move, PlayerState } from './types'
import { cardBeats, detectCombination, isInstantWin, sortCardsDesc } from './combinations'
import { legalMoves, unfinishedPlayers, validateMove } from './engine'

export type Difficulty = 'easy' | 'normal' | 'hard'

/** Deterministic per-player pseudo-randomness so personalities stay stable. */
function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------------------
// Hand evaluation helpers (own hand only)
// ---------------------------------------------------------------------------

/** Greedy decomposition of a hand into combination "moves"; fewer is better. */
function decomposeMoves(hand: Card[]): number {
  let moves = 0

  // Work on rank groups so every card is consumed exactly once.
  const groups = new Map<number, Card[]>()
  for (const c of hand) {
    const g = groups.get(c.rank)
    if (g) g.push(c)
    else groups.set(c.rank, [c])
  }

  const takeRank = (rank: number, n: number): Card[] | null => {
    const g = groups.get(rank)
    if (!g || g.length < n) return null
    const taken = g.slice(0, n)
    const rest = g.slice(n)
    if (rest.length === 0) groups.delete(rank)
    else groups.set(rank, rest)
    return taken
  }

  // Fours → count as one move each.
  for (const rank of [...groups.keys()]) {
    if ((groups.get(rank)?.length ?? 0) === 4) {
      takeRank(rank, 4)
      moves++
    }
  }

  // Straights (5-runs), including ace-low wrap.
  const hasRun = (ranks: number[]) => ranks.every((r) => (groups.get(r)?.length ?? 0) >= 1)
  const takeRun = (ranks: number[]) => {
    for (const r of ranks) takeRank(r, 1)
    moves++
  }
  for (let start = 3; start <= 10; start++) {
    const seq = [start, start + 1, start + 2, start + 3, start + 4]
    if (hasRun(seq)) takeRun(seq)
  }
  if (hasRun([14, 15, 3, 4, 5])) takeRun([14, 15, 3, 4, 5])

  // Straight doubles (prefer runs of pairs over separate pairs).
  for (let start = 3; start <= 13; start++) {
    for (let len = 6; start + len - 1 <= 14; len += 2) {
      const seq: number[] = []
      for (let r = start; r <= start + len - 1; r++) seq.push(r)
      if (seq.every((r) => (groups.get(r)?.length ?? 0) >= 2)) {
        for (const r of seq) takeRank(r, 2)
        moves++
        break
      }
    }
  }
  if ([14, 15, 3, 4, 5].every((r) => (groups.get(r)?.length ?? 0) >= 2)) {
    for (const r of [14, 15, 3, 4, 5]) takeRank(r, 2)
    moves++
  }

  // Full houses.
  let triple = [...groups.entries()].find(([, g]) => g.length >= 3)
  let pair = [...groups.entries()].find(([, g]) => g.length >= 2 && (!triple || g.length >= 2))
  while (triple && pair) {
    takeRank(triple[0], 3)
    takeRank(pair[0], 2)
    moves++
    triple = [...groups.entries()].find(([, g]) => g.length >= 3)
    pair = [...groups.entries()].find(([, g]) => g.length >= 2)
  }

  // Remaining pairs and singles (pair+orphan split; no double counting).
  for (const [, g] of [...groups.entries()]) {
    moves += Math.ceil(g.length / 2)
  }

  return moves
}

function minOpponentHand(state: GameState, aiId: string): number {
  const others = unfinishedPlayers(state).filter((p) => p.id !== aiId)
  if (others.length === 0) return 0
  return Math.min(...others.map((p) => p.hand.length))
}

function isStopperLike(combo: Combo): boolean {
  return combo.kind === 'four_special'
}

// ---------------------------------------------------------------------------
// Move selection
// ---------------------------------------------------------------------------

export function chooseAiMove(state: GameState, ai: PlayerState): Move {
  const difficulty: Difficulty = ai.aiDifficulty ?? 'normal'
  const rng = mulberry32(hashString(ai.id) ^ state.version)

  const moves = legalMoves(state, ai.id)
  if (moves.length === 0) {
    // Should not happen — a leader always has cards — but stay safe.
    return { type: 'pass', playerId: ai.id }
  }
  const plays = moves.filter((m): m is Extract<Move, { type: 'play' }> => m.type === 'play')
  const passMove = moves.find((m) => m.type === 'pass')
  const leading = !state.activeCombo

  // Classify each play.
  const classified = plays.map((m) => {
    const combo = detectCombination(m.cards)!
    return {
      move: m,
      combo,
      emptiesHand: m.cards.length === ai.hand.length,
      // A lone 2 or a Special wins the round on the spot.
      instantWin: isInstantWin(combo),
    }
  })

  // -----------------------------------------------------------------------
  // Opening 3♦ rule (first game): exactly one legal move.
  // -----------------------------------------------------------------------
  if (state.openingThreeDiamonds && leading) {
    return plays[0]
  }

  // -----------------------------------------------------------------------
  // Leading a fresh round
  // -----------------------------------------------------------------------
  if (leading) {
    return chooseLead(state, ai, classified, difficulty, rng)
  }

  // -----------------------------------------------------------------------
  // Responding to an active play
  // -----------------------------------------------------------------------
  return chooseResponse(state, ai, classified, passMove, difficulty, rng)
}

interface Candidate {
  move: Extract<Move, { type: 'play' }>
  combo: Combo
  emptiesHand: boolean
  /** Lone 2 / Special — wins the round immediately. */
  instantWin: boolean
}

/** Is this card one of the "control" weapons (aces and 2s)? */
function isWeaponRank(rank: number): boolean {
  return rank >= 14 // A and 2
}

function chooseLead(
  state: GameState,
  ai: PlayerState,
  candidates: Candidate[],
  difficulty: Difficulty,
  rng: () => number,
): Move {
  if (candidates.length === 0) {
    return { type: 'pass', playerId: ai.id } // unreachable: leader always has cards
  }

  if (difficulty === 'easy') {
    return candidates[Math.floor(rng() * candidates.length)].move
  }

  // Score leads: prefer dumping many cards with little combo damage, keep
  // Specials until they matter, finish fast when close.
  //
  // Weapon pacing: after winning a round (or whenever the hand is still
  // large), the AI leads LOW cards and saves aces/2s/Specials for control.
  // This fixes the "played a 2, won, immediately led the next 2" pattern.
  const handSize = ai.hand.length
  const opponentsClose = minOpponentHand(state, ai.id) <= 3
  // easy already returned above; normal and hard pace their weapons.
  const saveWeapons =
    handSize > 4 &&
    !opponentsClose &&
    !candidates.some((c) => c.emptiesHand)

  let best: Candidate | null = null
  let bestScore = -Infinity
  for (const c of candidates) {
    let score = 0
    const restMoves = decomposeMoves(ai.hand.filter((h) => !c.move.cards.some((p) => p.id === h.id)))
    const nowMoves = decomposeMoves(ai.hand)
    score -= restMoves * 3
    score += c.move.cards.length * 2

    const handAfter = ai.hand.length - c.move.cards.length
    if (handAfter === 0) score += 1000
    // Keep the ultimate weapons for when opponents are close to going out.
    if (isStopperLike(c.combo)) {
      const urgency = minOpponentHand(state, ai.id)
      score += urgency <= 4 ? 200 : -500 // cheap early, valuable late
    }
    // Break weak singles out early via long combos that consume them.
    if (difficulty === 'hard') {
      score += (nowMoves - restMoves - 1) * -2 // prefer moves that reduce structure
    }
    // Weapon pacing on the lead: never burn aces/2s or big pairs while the
    // hand is large — lead the low stuff and keep control cards.
    if (saveWeapons) {
      const weaponsInPlay = c.move.cards.filter((card) => isWeaponRank(card.rank)).length
      if (weaponsInPlay > 0) score -= 90 * weaponsInPlay
      if (c.combo.kind === 'single') score -= c.combo.primaryRank * 0.8 // prefer the lowest lead
      if (c.combo.kind === 'pair' || c.combo.kind === 'triple') score -= c.combo.primaryRank * 0.3
    }
    // Last few cards: leading strong guarantees winning rounds — lean into it.
    if (handSize <= 4 && c.combo.kind === 'single') score += c.combo.primaryRank * 1.2
    if (difficulty === 'normal') score += rng() * 4 // slight variety
    if (score > bestScore) {
      bestScore = score
      best = c
    }
  }
  return best!.move
}

function chooseResponse(
  state: GameState,
  ai: PlayerState,
  candidates: Candidate[],
  passMove: Move | undefined,
  difficulty: Difficulty,
  rng: () => number,
): Move {
  if (candidates.length === 0) {
    if (passMove) return passMove
    return { type: 'pass', playerId: ai.id }
  }

  if (difficulty === 'easy') {
    // Easy AI plays a lot and wastes power.
    if (rng() < 0.15 && passMove) return passMove
    return candidates[Math.floor(rng() * candidates.length)].move
  }

  const active = state.activeCombo!
  const opponentClose = minOpponentHand(state, ai.id) <= 3
  const ownHand = ai.hand.length

  let best: Candidate | null = null
  let bestScore = -Infinity
  for (const c of candidates) {
    let score = 0
    const rest = ai.hand.filter((h) => !c.move.cards.some((p) => p.id === h.id))
    const restMoves = decomposeMoves(rest)

    if (c.emptiesHand) score += 10000 // finish immediately if possible
    score -= c.combo.cards.length === 1 ? 0 : restMoves * 2
    score += c.move.cards.length * 1.5

    // Instant wins end the round and hand over the lead — strong control.
    if (c.instantWin && ownHand - c.move.cards.length <= 5) score += 10

    // Weapon discipline.
    if (isStopperLike(c.combo)) {
      const isOnlyOption = candidates.length === 1
      if (!isOnlyOption && !opponentClose) score -= 400
      if (opponentClose) score += 60
      if (difficulty === 'hard') score -= 30 // still prefer ordinary beats when available
    }

    // Waste guard: don't beat a tiny pair with a full house unless close.
    if (c.combo.cards.length >= 5 && active.cards.length <= 2 && !opponentClose) score -= 30

    // Instant-win pacing: a lone 2 should be saved for taking control late
    // (it wins the round outright), not burned on an ordinary small play —
    // unless it finishes the hand or opponents are about to go out.
    if (!c.emptiesHand && !opponentClose && c.combo.kind === 'single' && isWeaponRank(c.combo.primaryRank)) {
      const hasAlternative = candidates.some((o) => o !== c && !(o.combo.kind === 'single' && isWeaponRank(o.combo.primaryRank)))
      score += hasAlternative ? -140 : 0
    }

    if (difficulty === 'normal') score += rng() * 6
    if (score > bestScore) {
      bestScore = score
      best = c
    }
  }

  // Consider passing: if our best beat is clearly wasteful and opponents are
  // not about to finish, keep the cards (strategic passing).
  if (best && passMove) {
    const wasteful =
      bestScore < 0 ||
      (isStopperLike(best.combo) && !opponentClose && candidates.length > 1)
    if (wasteful && !opponentClose && rng() > 0.25) return passMove
  }

  return best!.move
}

/** Convenience wrapper used by the server and the local store. */
export function aiMoveForState(state: GameState, playerId: string): Move | null {
  const ai = state.players.find((p) => p.id === playerId)
  if (!ai || !ai.isAI || state.turnPlayerId !== playerId) return null
  if (state.phase !== 'awaiting_move') return null
  const move = chooseAiMove(state, ai)
  // Final safety: the authoritative validator has the last word.
  if (!validateMove(state, move).ok) return { type: 'pass', playerId }
  return move
}

// Re-export for convenience.
export { sortCardsDesc, cardBeats }
