/**
 * CHIKICHA — combination detection, strength and comparison.
 *
 * Strength is RANK-ONLY: suits exist for card identity and display, but they
 * carry no gameplay rank. A 6 never beats another 6 regardless of suit — equal
 * ranks are equal and cannot beat each other.
 *
 * Ruleset:
 *   - Singles, Pairs, Three of a Kind
 *   - Straights (exactly 5 ranks; A-2-3-4-5 is the weakest, 10-J-Q-K-A the
 *     strongest; K-A-2-3-4 is invalid; flushes are not recognized)
 *   - Full House (triple + pair)
 *   - Four of a Kind Special (any four of the same rank, including the 2s)
 *   - Straight Doubles (3+ consecutive pairs)
 *
 * Response rules (the round logic):
 *   - A play is answered by the SAME kind, strictly higher rank (the Baklay
 *     bridge: straight → higher straight), otherwise the player passes.
 *   - A lone 2 and a Four-of-a-kind Special (2s included) are INSTANT WINS:
 *     they win the round on the spot; nobody answers them.
 *
 * Run (straight / straight doubles) interpretation:
 *   - Runs live in the linear order 3<4<...<K<A, OR in the special ace-low
 *     wrap that starts at A and climbs 2→3→4→5... (so A-2-3-4-5 is valid but
 *     K-A-2-3-4 is not, and 10-J-Q-K-A remains the highest straight).
 *   - A wrapped run's strength is the rank it ends on (A-2-3-4-5 ends on 5,
 *     making it the weakest straight; AA-22-33 is a 3-high straight double).
 */

import { Card, Combo, ComboKind, Rank, SUIT_ORDER } from './types'
import { RANK_LABELS } from './types'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const RANK_NAMES: Record<Rank, string> = {
  3: '3s', 4: '4s', 5: '5s', 6: '6s', 7: '7s', 8: '8s', 9: '9s', 10: '10s',
  11: 'Jacks', 12: 'Queens', 13: 'Kings', 14: 'Aces', 15: '2s',
}

/**
 * Strict strength comparison between two cards. RANK-ONLY — suits carry no
 * gameplay rank, so equal ranks are equal (neither card beats the other).
 */
export function cardBeats(a: Card, b: Card): boolean {
  return a.rank > b.rank
}

export function highestCard(cards: Card[]): Card {
  return cards.reduce((acc, c) => (cardBeats(c, acc) ? c : acc), cards[0])
}

/**
 * Sort descending (strongest first) for display and AI. The suit tie-break is
 * display-only — suits have no gameplay strength.
 */
export function sortCardsDesc(cards: Card[]): Card[] {
  return [...cards].sort((a, b) =>
    a.rank !== b.rank ? b.rank - a.rank : SUIT_ORDER[b.suit] - SUIT_ORDER[a.suit],
  )
}

/**
 * The rank sequence of a run. Returns the sequence for the given starting
 * rank and length in "run order" (3..A linear, with the special A→2→3 wrap).
 * A run may only wrap if it starts at A.
 */
function runSequence(start: Rank, length: number): Rank[] | null {
  const linear: Rank[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
  const idx = linear.indexOf(start)
  if (idx >= 0 && idx + length <= linear.length) {
    return linear.slice(idx, idx + length)
  }
  // The linear order cannot fit the run. Only A may start a wrapped run: A → 2 → 3 → ...
  if (start !== 14) return null
  const seq: Rank[] = [14, 15]
  let next: Rank = 3
  while (seq.length < length) {
    seq.push(next)
    next = (next + 1) as Rank
    if (next > 15) return null
  }
  return seq
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

function groupByRank(cards: Card[]): Map<Rank, Card[]> {
  const groups = new Map<Rank, Card[]>()
  for (const c of cards) {
    const g = groups.get(c.rank)
    if (g) g.push(c)
    else groups.set(c.rank, [c])
  }
  return groups
}

function makeStraight(cards: Card[], seq: Rank[], wrapped: boolean): Combo {
  const high = wrapped ? seq[seq.length - 1] : seq[seq.length - 1]
  const hc = highestCard(cards.filter((c) => c.rank === high))
  return {
    kind: 'straight',
    cards,
    primaryRank: high,
    highCard: hc,
    label: `Straight (${seq.map((r) => RANK_LABELS[r]).join('-')})`,
  }
}

function detectStraight(cards: Card[]): Combo | null {
  if (cards.length !== 5) return null
  const ranks = [...new Set(cards.map((c) => c.rank))]
  if (ranks.length !== 5) return null
  // Try every valid linear start, then the ace-low wrap.
  for (const start of [3, 4, 5, 6, 7, 8, 9, 10, 11] as Rank[]) {
    const seq = runSequence(start, 5)
    if (seq && seq.every((r) => ranks.includes(r))) return makeStraight(cards, seq, false)
  }
  const wrap = runSequence(14, 5)! // [A, 2, 3, 4, 5]
  if (wrap.every((r) => ranks.includes(r))) return makeStraight(cards, wrap, true)
  return null
}

function detectStraightDoubles(cards: Card[]): Combo | null {
  const n = cards.length
  if (n < 6 || n % 2 !== 0) return null
  const pairCount = n / 2
  const groups = groupByRank(cards)
  for (const [, g] of groups) if (g.length !== 2) return null
  const ranks = [...groups.keys()]
  if (ranks.length !== pairCount) return null

  // Try linear runs, then the ace-started wrapped run (A → 2 → 3 → ...).
  for (let start = 3; start <= 13; start++) {
    const seq = runSequence(start as Rank, pairCount)
    if (seq && seq.every((r) => ranks.includes(r))) {
      return makeStraightDoubles(cards, seq, groups, pairCount)
    }
  }
  const wrapSeq = runSequence(14, pairCount)
  if (wrapSeq && wrapSeq.every((r) => ranks.includes(r))) {
    return makeStraightDoubles(cards, wrapSeq, groups, pairCount)
  }
  return null
}

function makeStraightDoubles(
  cards: Card[],
  seq: Rank[],
  groups: Map<Rank, Card[]>,
  pairCount: number,
): Combo {
  const top = seq[seq.length - 1]
  const hc = highestCard(groups.get(top)!)
  return {
    kind: 'straightdoubles',
    cards,
    primaryRank: top,
    highCard: hc,
    pairCount,
    label: `Straight Doubles (${seq.map((r) => RANK_LABELS[r]).join('-')})`,
  }
}

function detectFullHouse(cards: Card[]): Combo | null {
  if (cards.length !== 5) return null
  const groups = groupByRank(cards)
  const triple = [...groups.entries()].find(([, g]) => g.length === 3)
  const pair = [...groups.entries()].find(([, g]) => g.length === 2)
  if (!triple || !pair) return null
  const hc = highestCard(triple[1])
  return {
    kind: 'fullhouse',
    cards,
    primaryRank: triple[0],
    highCard: hc,
    pairRank: pair[0],
    label: `Full House (${RANK_LABELS[triple[0]]}-${RANK_LABELS[triple[0]]}-${RANK_LABELS[triple[0]]} ${RANK_LABELS[pair[0]]}-${RANK_LABELS[pair[0]]})`,
  }
}

/** Detect the combination formed by the given cards, or null if invalid. */
export function detectCombination(cards: Card[]): Combo | null {
  const n = cards.length
  if (n === 0) return null
  // Duplicate card protection.
  const ids = new Set(cards.map((c) => c.id))
  if (ids.size !== n) return null

  if (n === 1) {
    return {
      kind: 'single', cards, primaryRank: cards[0].rank,
      highCard: cards[0], label: 'Single',
    }
  }
  if (n === 2) {
    const [a, b] = cards
    if (a.rank !== b.rank) return null
    return {
      kind: 'pair', cards, primaryRank: a.rank,
      highCard: highestCard(cards), label: `Pair of ${RANK_NAMES[a.rank]}`,
    }
  }
  if (n === 3) {
    if (!(cards[0].rank === cards[1].rank && cards[1].rank === cards[2].rank)) return null
    return {
      kind: 'triple', cards, primaryRank: cards[0].rank,
      highCard: highestCard(cards), label: `Three of a Kind (${RANK_NAMES[cards[0].rank]})`,
    }
  }
  if (n === 4) {
    const groups = groupByRank(cards)
    if (groups.size === 1) {
      const rank = cards[0].rank
      // Four of a Kind — Special. The 2s are included: four 2s is simply the
      // strongest Special there is, not a separate "stopper" classification.
      return {
        kind: 'four_special', cards, primaryRank: rank,
        highCard: highestCard(cards),
        label: `Four of a Kind — Special (Four ${RANK_NAMES[rank]})`,
      }
    }
    return null
  }
  if (n === 5) {
    return detectFullHouse(cards) ?? detectStraight(cards)
  }
  // 6+ cards: only straight doubles are defined.
  return detectStraightDoubles(cards)
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

/**
 * An INSTANT WIN: a lone 2 or a Four-of-a-kind Special (2s included).
 * Playing either wins the round on the spot — nobody answers them.
 */
export function isInstantWin(combo: Combo): boolean {
  return combo.kind === 'four_special' ||
    (combo.kind === 'single' && combo.primaryRank === 15)
}

/**
 * Can `candidate` beat `active` under ordinary comparison (same kind, same
 * size, strictly higher rank)? Rank-only — no suit tie-breaks, so equal
 * ranks can never beat each other. Instant wins are handled separately.
 */
export function beatsOrdinary(candidate: Combo, active: Combo): boolean {
  if (candidate.kind !== active.kind) return false
  if (candidate.cards.length !== active.cards.length) return false
  if (candidate.primaryRank !== active.primaryRank) {
    return candidate.primaryRank > active.primaryRank
  }
  // Equal primary rank: only a full house could theoretically differ (via the
  // pair rank) — impossible in a single deck, but keep it for safety.
  return candidate.kind === 'fullhouse' &&
    (candidate.pairRank ?? 0) > (active.pairRank ?? 0)
}

/**
 * Full "can this play beat the active play" decision.
 *
 * Ordinary plays must match the active kind and size with a strictly higher
 * rank. Instant wins (lone 2, Specials, Four 2s) beat anything and win the
 * round immediately.
 *
 * Returns { ok, reason } — reason explains rejections in player language.
 */
export function canBeatCombo(
  candidate: Combo,
  active: Combo | null,
): { ok: boolean; reason?: string } {
  if (!active) return { ok: true } // Leading a new round: any valid combination.

  // Instant wins (lone 2, Special) take the round on the spot.
  if (isInstantWin(candidate)) return { ok: true }

  // Instant wins never stay active in real play (the round ends
  // immediately), but keep a sane answer if one ever does.
  if (active.kind === 'four_special') {
    return {
      ok: false,
      reason: 'That play already won the round — nothing answers an instant win.',
    }
  }

  return beatsOrdinary(candidate, active)
    ? { ok: true }
    : {
        ok: false,
        reason:
          candidate.kind !== active.kind || candidate.cards.length !== active.cards.length
            ? `Must match the type of the active play (${active.label}) — bridge it with a higher ${comboKindLabel(active.kind).toLowerCase()} or pass.`
            : candidate.primaryRank === active.primaryRank
              ? `Equal ranks are equal — no suit can break the tie, so ${active.label} stands.`
              : `Not strong enough to beat ${active.label}.`,
      }
}

export function comboKindLabel(kind: ComboKind): string {
  switch (kind) {
    case 'single': return 'Single'
    case 'pair': return 'Pair'
    case 'triple': return 'Three of a Kind'
    case 'straight': return 'Straight'
    case 'fullhouse': return 'Full House'
    case 'four_special': return 'Four of a Kind — Special'
    case 'straightdoubles': return 'Straight Doubles'
    default: return 'Invalid Combination'
  }
}
