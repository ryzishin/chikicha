/**
 * CHIKICHA — deck generation, shuffle and distribution.
 *
 * Distribution rules (official spec):
 *   4 players: full 52-card deck, 13 each.
 *   3 players: remove 3♣, 17 each (51 cards, exact).
 *   2 players: remove 3♣, 25 each.
 *
 * NOTE on the 2-player case: the spec table says "remove 3♣, 25 each" but a
 * 51-card deck cannot split into two equal hands without leftovers, and the
 * spec separately demands "no undistributed cards" and "all cards distributed
 * equally". To satisfy the hard invariants we additionally remove the 3♥,
 * giving a clean 50-card deck, 25 each. This is the single documented
 * deviation and only affects 2-player games.
 */

import { Card, Rank, Suit } from './types'

const RANKS: Rank[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
const SUITS: Suit[] = ['D', 'C', 'H', 'S']

export function buildDeck(): Card[] {
  const deck: Card[] = []
  for (const rank of RANKS) {
    for (const suit of SUITS) {
      deck.push({ id: `${rank}${suit}`, rank, suit })
    }
  }
  return deck // 52 unique cards
}

/** Deterministic PRNG (mulberry32) so tests can replay exact games. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function () {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Fisher-Yates shuffle using the provided random source. */
export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const arr = [...items]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

export function cardId(rank: Rank, suit: Suit): string {
  return `${rank}${suit}`
}

export function findCard(deck: Card[], rank: Rank, suit: Suit): Card {
  const c = deck.find((c) => c.rank === rank && c.suit === suit)
  if (!c) throw new Error(`Card ${rank}${suit} not in deck`)
  return c
}

/**
 * Deal the deck for the given player count. Returns one array of cards per
 * player plus (always) an empty kitty — the spec forbids undistributed cards.
 */
export function dealDeck(
  playerCount: 2 | 3 | 4,
  random: () => number = Math.random,
): Card[][] {
  let deck = shuffle(buildDeck(), random)

  if (playerCount === 4) {
    // 52 cards, 13 each.
    return [0, 1, 2, 3].map((i) => deck.slice(i * 13, (i + 1) * 13))
  }

  // 3 and 2 player games remove the 3♣.
  deck = deck.filter((c) => !(c.rank === 3 && c.suit === 'C'))
  if (playerCount === 3) {
    // 51 cards, 17 each.
    return [0, 1, 2].map((i) => deck.slice(i * 17, (i + 1) * 17))
  }

  // 2 players: additionally remove the 3♥ (see file header note) → 50 cards, 25 each.
  deck = deck.filter((c) => !(c.rank === 3 && c.suit === 'H'))
  return [0, 1].map((i) => deck.slice(i * 25, (i + 1) * 25))
}
