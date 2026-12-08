/**
 * CHIKICHA — deck (card) designs.
 *
 * Four hand-tuned looks for the card faces and backs plus a "random" mode
 * that deals a different design every game. Pure style tokens — CardView
 * consumes them as inline styles so nothing depends on Tailwind color classes.
 */

export type DeckStyleId = 'classic' | 'ivory' | 'noir' | 'midnight' | 'random'

export interface DeckStyle {
  id: Exclude<DeckStyleId, 'random'>
  label: string
  face: {
    bg: string
    color: string
    redColor: string
    border: string
    /** Corner ring + highlight for the active-play glow on the table. */
    shadow: string
    serif?: boolean
  }
  back: {
    bg: string
    border: string
  }
}

export const DECK_STYLES: Record<Exclude<DeckStyleId, 'random'>, DeckStyle> = {
  classic: {
    id: 'classic',
    label: 'Classic',
    face: { bg: '#ffffff', color: '#171717', redColor: '#dc2626', border: 'rgba(0,0,0,0.14)', shadow: '0 2px 8px rgba(0,0,0,0.35)' },
    back: { bg: 'repeating-linear-gradient(45deg,#065f46 0px,#065f46 4px,#064e3b 4px,#064e3b 8px)', border: 'rgba(6,78,59,0.6)' },
  },
  ivory: {
    id: 'ivory',
    label: 'Ivory',
    face: { bg: '#faf4e4', color: '#292524', redColor: '#9f1239', border: 'rgba(87,60,26,0.3)', shadow: '0 2px 8px rgba(0,0,0,0.4)', serif: true },
    back: { bg: 'repeating-linear-gradient(-45deg,#7c2d12 0px,#7c2d12 4px,#431407 4px,#431407 8px)', border: 'rgba(124,45,18,0.75)' },
  },
  noir: {
    id: 'noir',
    label: 'Noir Gold',
    face: { bg: '#18181b', color: '#e7c66b', redColor: '#f59e0b', border: 'rgba(231,198,107,0.4)', shadow: '0 2px 10px rgba(0,0,0,0.6)' },
    back: { bg: 'repeating-linear-gradient(45deg,#18181b 0px,#18181b 4px,#27272a 4px,#27272a 8px)', border: 'rgba(231,198,107,0.55)' },
  },
  midnight: {
    id: 'midnight',
    label: 'Midnight',
    face: { bg: '#12233f', color: '#dbeafe', redColor: '#93c5fd', border: 'rgba(147,197,253,0.35)', shadow: '0 2px 10px rgba(0,0,0,0.55)' },
    back: { bg: 'repeating-linear-gradient(-45deg,#1e3a8a 0px,#1e3a8a 4px,#12233f 4px,#12233f 8px)', border: 'rgba(96,165,250,0.5)' },
  },
}

export const DECK_STYLE_IDS: Array<Exclude<DeckStyleId, 'random'>> = ['classic', 'ivory', 'noir', 'midnight']

export function isDeckStyleId(v: unknown): v is DeckStyleId {
  return typeof v === 'string' && (DECK_STYLE_IDS.includes(v as never) || v === 'random')
}

/** Resolve "random" into a concrete style (call once per game). */
export function resolveDeckStyle(id: DeckStyleId): Exclude<DeckStyleId, 'random'> {
  if (id !== 'random') return id
  return DECK_STYLE_IDS[Math.floor(Math.random() * DECK_STYLE_IDS.length)]
}
