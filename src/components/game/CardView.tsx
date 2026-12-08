'use client'

/**
 * CHIKICHA — playing card renderer. Pure CSS + text, no images.
 *
 * Faces and backs come in four designs (Classic, Ivory, Noir Gold, Midnight)
 * chosen in Settings — or randomized per game. The active design flows to
 * every card through DeckStyleProvider; a card can also override it.
 */

import { createContext, useContext } from 'react'
import { Card, SUIT_SYMBOLS } from '@/lib/game/types'
import { DECK_STYLES, DeckStyle } from '@/lib/game/deckStyles'
import { cn } from '@/lib/utils'

export type CardSize = 'sm' | 'md' | 'lg' | 'xl'

const SIZE_STYLES: Record<CardSize, string> = {
  sm: 'w-11 h-16 text-[11px] rounded-md',
  md: 'w-14 h-20 text-xs rounded-lg',
  lg: 'w-[4.2rem] h-24 text-sm rounded-xl',
  xl: 'w-[4.7rem] h-28 text-base rounded-xl',
}

const DeckStyleContext = createContext<DeckStyle>(DECK_STYLES.classic)

export function DeckStyleProvider({
  style,
  children,
}: {
  style: DeckStyle
  children: React.ReactNode
}) {
  return <DeckStyleContext.Provider value={style}>{children}</DeckStyleContext.Provider>
}

export function useDeckStyle(): DeckStyle {
  return useContext(DeckStyleContext)
}

export function CardView({
  card,
  size = 'md',
  selected = false,
  dimmed = false,
  onClick,
  className,
  style,
  deckOverride,
}: {
  card: Card
  size?: CardSize
  selected?: boolean
  dimmed?: boolean
  onClick?: () => void
  className?: string
  style?: React.CSSProperties
  deckOverride?: DeckStyle
}) {
  const ctxDeck = useDeckStyle()
  const deck = deckOverride ?? ctxDeck
  const isRed = card.suit === 'D' || card.suit === 'H'
  const rank = card.rank === 11 ? 'J' : card.rank === 12 ? 'Q' : card.rank === 13 ? 'K' : card.rank === 14 ? 'A' : card.rank === 15 ? '2' : String(card.rank)
  const suit = SUIT_SYMBOLS[card.suit]

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${rank} of ${card.suit === 'D' ? 'Diamonds' : card.suit === 'C' ? 'Clubs' : card.suit === 'H' ? 'Hearts' : 'Spades'}`}
      className={cn(
        'relative flex flex-col justify-between select-none shadow-md transition-transform duration-150',
        SIZE_STYLES[size],
        onClick && 'cursor-pointer active:scale-95',
        selected && '-translate-y-3 ring-2 ring-amber-400 shadow-lg',
        dimmed && 'opacity-60',
        className,
      )}
      style={{
        background: deck.face.bg,
        color: isRed ? deck.face.redColor : deck.face.color,
        border: `1px solid ${deck.face.border}`,
        fontFamily: deck.face.serif ? 'Georgia, "Times New Roman", serif' : undefined,
        boxShadow: deck.face.shadow,
        ...style,
      }}
    >
      <span className="absolute top-0.5 left-1 leading-none font-bold tracking-tight">
        {rank}
        <span className="block text-[0.85em]">{suit}</span>
      </span>
      <span className="absolute inset-0 flex items-center justify-center text-[1.6em]">
        {suit}
      </span>
      <span className="absolute bottom-0.5 right-1 leading-none font-bold tracking-tight rotate-180">
        {rank}
        <span className="block text-[0.85em]">{suit}</span>
      </span>
    </button>
  )
}

export function CardBack({
  size = 'sm',
  className,
  deckOverride,
}: {
  size?: CardSize
  className?: string
  deckOverride?: DeckStyle
}) {
  const ctxDeck = useDeckStyle()
  const deck = deckOverride ?? ctxDeck
  return (
    <div
      className={cn('shadow', SIZE_STYLES[size], className)}
      style={{ background: deck.back.bg, border: `1px solid ${deck.back.border}` }}
      aria-label="Hidden cards"
    />
  )
}
