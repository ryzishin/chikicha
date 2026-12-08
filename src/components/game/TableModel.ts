'use client'

/**
 * CHIKICHA — normalized table model shared by local and online games.
 */

import { Card, Combo, GameEvent, GameState } from '@/lib/game/types'

export interface SeatView {
  id: string
  name: string
  avatar: string
  cardCount: number
  placement: number | null
  isAI: boolean
  connected: boolean
  passed: boolean
  isTurn: boolean
  isMe: boolean
}

export interface TableModel {
  seats: SeatView[]
  myId: string
  myHand: Card[]
  turnPlayerId: string
  activeCombo: Combo | null
  activeOwnerId: string | null
  activeOwnerName: string
  phase: GameState['phase']
  events: GameEvent[]
  roundNumber: number
  gameNumber: number
  placements: GameState['placements']
  openingThreeDiamonds: boolean
  /** It is my turn and I can still act. */
  canAct: boolean
}

export function positionFor(indexRelativeToMe: number, playerCount: number): 'bottom' | 'left' | 'top' | 'right' | 'top-left' | 'top-right' {
  if (playerCount === 2) {
    return indexRelativeToMe === 0 ? 'bottom' : 'top'
  }
  if (playerCount === 3) {
    if (indexRelativeToMe === 0) return 'bottom'
    return indexRelativeToMe === 1 ? 'top-left' : 'top-right'
  }
  switch (indexRelativeToMe) {
    case 0: return 'bottom'
    case 1: return 'left'
    case 2: return 'top'
    default: return 'right'
  }
}

export function ordinalLabel(n: number): string {
  return ['1st', '2nd', '3rd', '4th'][n - 1] ?? `${n}th`
}
