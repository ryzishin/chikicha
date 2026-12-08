/**
 * CHIKICHA — core game types.
 *
 * Pure TypeScript, no UI dependencies. Shared between the client, the
 * local-game store and the authoritative multiplayer server.
 */

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

/**
 * Suit — identity only (deck uniqueness, display, hand sorting). Suits carry
 * NO gameplay rank: strength is compared by rank alone.
 */
export type Suit = 'D' | 'C' | 'H' | 'S'

/** Display-order constant for hand arrangement only — not a strength ranking. */
export const SUIT_ORDER: Record<Suit, number> = { D: 0, C: 1, H: 2, S: 3 }

/**
 * Rank values: 3..10 numeric, J=11, Q=12, K=13, A=14, 2=15.
 * 2 is the highest individual card.
 */
export type Rank = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15

export const RANK_LABELS: Record<Rank, string> = {
  3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2',
}

export interface Card {
  /** Unique id, e.g. "15S" = 2 of Spades. Prevents duplicate-card exploits. */
  id: string
  rank: Rank
  suit: Suit
}

export const SUIT_SYMBOLS: Record<Suit, string> = { D: '♦', C: '♣', H: '♥', S: '♠' }
export const SUIT_NAMES: Record<Suit, string> = {
  D: 'Diamonds', C: 'Clubs', H: 'Hearts', S: 'Spades',
}

// ---------------------------------------------------------------------------
// Combinations
// ---------------------------------------------------------------------------

export type ComboKind =
  | 'single'
  | 'pair'
  | 'triple'
  | 'straight'
  | 'fullhouse'
  | 'four_special'    // Four of a Kind — Special (ANY rank, including the 2s)
  | 'straightdoubles'
  | 'invalid'

export interface Combo {
  kind: ComboKind
  cards: Card[]
  /**
   * Primary strength key (rank-based). Comparison semantics depend on kind.
   * - single/pair/triple/four_special/straightdoubles: main rank
   * - straight: high-card rank (5 for the A-2-3-4-5 run)
   * - fullhouse: triple rank
   */
  primaryRank: number
  /** Highest individual card of the combination (informational). */
  highCard: Card | null
  /** For fullhouse: the pair rank (secondary comparison). */
  pairRank?: number
  /** For straight doubles: number of pairs. */
  pairCount?: number
  /** Human readable label, e.g. "Pair of 7s", "Four of a Kind — Special". */
  label: string
}

// ---------------------------------------------------------------------------
// Moves and game state
// ---------------------------------------------------------------------------

export type Move =
  | { type: 'play'; cards: Card[]; playerId: string }
  | { type: 'pass'; playerId: string }

export interface PlayerState {
  id: string
  name: string
  avatar: string
  hand: Card[]
  /** null while playing; 1..4 once finished. */
  placement: number | null
  isAI: boolean
  aiDifficulty?: AiDifficulty
  connected: boolean
}

export type AiDifficulty = 'easy' | 'normal' | 'hard'

export type AiPersonality = 'balanced' | 'conservative' | 'aggressive' | 'tactical'

export type GamePhase =
  | 'dealing'
  | 'awaiting_move'
  | 'round_won'
  | 'game_over'

export interface GameEvent {
  id: number
  text: string
  kind: 'play' | 'pass' | 'instant' | 'special' | 'finish' | 'round' | 'info'
  playerName?: string
  /** The cards played in this move — the public table pile renders them. */
  cards?: Card[]
  /**
   * Bookkeeping flag on `play` events: this play outdid the active
   * combination (the Baklay bridge). Never surfaced as praise in the table —
   * it only feeds the statistics counter and a subtle log tint.
   */
  isBrilliant?: boolean
}

export interface GameState {
  players: PlayerState[]
  /** Current active (winning) combination on the table. */
  activeCombo: Combo | null
  /** Player id who owns the active combo. */
  activeOwnerId: string | null
  /** Player id whose turn it is. */
  turnPlayerId: string
  /** Player ids who passed since the last successful play (temporary passes). */
  passedSinceLastPlay: Set<string>
  lastSuccessfulPlayerId: string | null
  roundNumber: number
  phase: GamePhase
  placements: Array<{ playerId: string; name: string; placement: number; remainingCards: number }>
  /** True only for the very first round of the first game of a session. */
  openingThreeDiamonds: boolean
  /** Player id that must open with the 3♦ (holder, first game only). */
  openingPlayerId: string | null
  events: GameEvent[]
  /** Monotonic version, incremented on every accepted move. */
  version: number
  nextEventId: number
  /** Winner of the previous game (starts the next game). null for game 1. */
  previousWinnerId: string | null
  gameNumber: number
}

export interface MoveValidation {
  ok: boolean
  /** Classified combination for a play move. */
  combo?: Combo
  /**
   * True when the play outdid the active combination (the Baklay bridge):
   * same kind, strictly higher rank. False for leads and instant wins.
   * It is an ordinary link in the chain of beating combinations — the UI
   * shows it as a normal play; only statistics keep count of it.
   */
  isBrilliant?: boolean
  reason?: string
}

// ---------------------------------------------------------------------------
// Multiplayer protocol types (client ⇄ server)
// ---------------------------------------------------------------------------

export interface PublicPlayerView {
  id: string
  name: string
  avatar: string
  cardCount: number
  placement: number | null
  isAI: boolean
  connected: boolean
}

/** What a client is allowed to see about a game. */
export interface GameProjection {
  version: number
  phase: GamePhase
  players: PublicPlayerView[]
  myHand: Card[]
  myPlayerId: string
  turnPlayerId: string
  activeCombo: Combo | null
  activeOwnerId: string | null
  activeOwnerName: string | null
  passedSinceLastPlay: string[]
  lastSuccessfulPlayerId: string | null
  roundNumber: number
  placements: GameState['placements']
  events: GameEvent[]
  openingThreeDiamonds: boolean
  gameNumber: number
}

export interface RoomSettings {
  playerCount: 2 | 3 | 4
  aiFill: boolean
  turnTimerSeconds: 0 | 15 | 30 | 60
  autoPassOnTimeout: boolean
}

export interface LobbyPlayer {
  id: string
  name: string
  avatar: string
  ready: boolean
  connected: boolean
  isAI: boolean
}

export interface RoomView {
  code: string
  hostId: string
  settings: RoomSettings
  players: LobbyPlayer[]
  inGame: boolean
  gameProjection: GameProjection | null
}
