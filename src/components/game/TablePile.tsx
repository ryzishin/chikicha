'use client'

/**
 * CHIKICHA — the public pile in the center of the table.
 *
 * Classic tidy pile: the play to beat sits fanned in the middle and every new
 * throw FLIES in from the thrower's seat with a toss-and-settle motion. When a
 * round ends the winning play stays on the felt, dimmed, until the next lead.
 * No captions sit next to the cards — play info lives in the status strip
 * below. The full history lives behind the REVIEW chip in the corner: a
 * round-by-round inspector rendered as a screen-level modal.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Card, Combo, GameEvent } from '@/lib/game/types'
import { CardView } from './CardView'
import { cn } from '@/lib/utils'

/** Seat anchor in % of the pile area (x: 0=left … 100=right, y: 0=top … 100=bottom). */
export interface SeatAnchor { x: number; y: number }

type EventKind = GameEvent['kind']

interface ReviewPlayRow {
  type: 'play'
  kind: EventKind
  isBrilliant: boolean
  playerName: string
  cards: Card[]
}

interface ReviewPassRow {
  type: 'pass'
  playerName: string
}

type ReviewRow = ReviewPlayRow | ReviewPassRow

interface RoundGroup {
  round: number
  rows: ReviewRow[]
}

/**
 * Split the event stream into rounds. A round closes on any event that ends
 * it (`round` won by passes, `instant` lone 2, `special` Four of a Kind); the
 * cards of that closing play belong to the round they ended.
 */
function buildGroups(events: GameEvent[]): RoundGroup[] {
  const groups: RoundGroup[] = []
  let rows: ReviewRow[] = []
  let round = 1
  for (const e of events) {
    if (e.kind === 'pass') {
      rows.push({ type: 'pass', playerName: e.playerName ?? '—' })
      continue
    }
    if (e.cards && e.cards.length > 0) {
      rows.push({
        type: 'play', kind: e.kind, isBrilliant: e.isBrilliant === true,
        playerName: e.playerName ?? '—', cards: e.cards,
      })
    }
    if (e.kind === 'round' || e.kind === 'instant' || e.kind === 'special') {
      if (rows.length > 0) groups.push({ round: round++, rows })
      rows = []
    }
  }
  if (rows.length > 0) groups.push({ round, rows })
  return groups
}

const KIND_TAG: Record<string, string> = {
  play: 'played',
  instant: 'won the round with the 2',
  special: 'Four of a Kind — Special',
}

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Subtle per-card tilt (±4°) so a thrown fan looks hand-set, never messy. */
function tiltFor(cardId: string): number {
  return (hashString(cardId) % 9) - 4
}

// --- component-scoped animation styles ---------------------------------------

const PILE_STYLES = `
@keyframes chikicha-throw-fly {
  0% {
    transform: translate(-50%, -50%) translate(var(--fx), var(--fy))
               rotate(calc(var(--prot) + var(--frot))) scale(0.72);
    opacity: 0;
  }
  25% { opacity: 1; }
  72% {
    transform: translate(-50%, -50%) translate(0px, calc(var(--fy) * -0.06))
               rotate(var(--prot)) scale(1.04);
  }
  100% {
    transform: translate(-50%, -50%) translate(0px, 0px)
               rotate(var(--prot)) scale(1);
    opacity: 1;
  }
}
.chikicha-pile-card { animation: chikicha-throw-fly var(--fdur, 520ms) cubic-bezier(0.25, 0.7, 0.3, 1) both; }
@media (prefers-reduced-motion: reduce) {
  .chikicha-pile-card { animation: chikicha-pile-fade 220ms ease-out both; }
}
@keyframes chikicha-pile-fade {
  from { opacity: 0; } to { opacity: 1; }
}
`

// ---------------------------------------------------------------------------

export function TablePile({
  events,
  activeCombo,
  activeOwnerName,
  seatAnchors,
  leadText,
  reducedMotion,
  wide,
}: {
  events: GameEvent[]
  activeCombo: Combo | null
  activeOwnerName: string
  /** player name → seat anchor, for the fly-in origin of each throw. */
  seatAnchors: Record<string, SeatAnchor>
  /** Hint shown while nothing is on the table ("Your lead" etc.). */
  leadText: string
  reducedMotion: boolean
  /** Desktop layout — slightly larger pile cards. */
  wide?: boolean
}) {
  const [inspect, setInspect] = useState(false)

  const areaRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 })

  // Measure the pile area so fly-in vectors can be computed in px.
  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    const compute = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Close the review with Escape.
  useEffect(() => {
    if (!inspect) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setInspect(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inspect])

  const groups = useMemo(() => buildGroups(events), [events])
  const thrownCount = useMemo(
    () => events.reduce((n, e) => n + (e.cards?.length ?? 0), 0),
    [events],
  )

  // What the pile shows: the active play while it stands; after the round is
  // won, the winning play lingers dimmed until the next lead.
  const lastCardEvent = useMemo(() => {
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]
      if (e && e.cards && e.cards.length > 0) return e
    }
    return null
  }, [events])
  const displayCards: Card[] = activeCombo?.cards ?? lastCardEvent?.cards ?? []
  const isActive = displayCards.length > 0 && activeCombo !== null

  const ownerName = isActive
    ? activeOwnerName
    : (lastCardEvent?.playerName ?? activeOwnerName)

  // Fan geometry: overlap grows with the number of cards so even a 12-card
  // straight-doubles run fits the table width — and stays clear of the
  // player row above and the hand below.
  const n = displayCards.length
  const maxStep = wide ? 56 : 46
  const step = n > 1 ? Math.min(maxStep, Math.max(18, (size.w - 72) / (n - 1))) : 0

  const openReview = () => { if (thrownCount > 0) setInspect(true) }

  return (
    <div className="absolute inset-0" aria-label="Thrown cards on the table">
      <style dangerouslySetInnerHTML={{ __html: PILE_STYLES }} />

      {/* the pile itself — tap anywhere for the review */}
      <div
        ref={areaRef}
        role="button"
        tabIndex={thrownCount > 0 ? 0 : -1}
        onClick={openReview}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') openReview() }}
        className={cn(
          'absolute inset-x-1 top-1 bottom-1 rounded-2xl flex-1',
          thrownCount > 0 && 'cursor-pointer',
        )}
        aria-label={thrownCount > 0 ? `${thrownCount} cards thrown — tap to review` : undefined}
      >
        {displayCards.map((card, idx) => {
          const anchor = seatAnchors[ownerName] ?? { x: 50, y: 100 }
          const offX = (idx - (n - 1) / 2) * step
          const xPct = 50 + (size.w > 0 ? (offX / size.w) * 100 : 0)
          // Flight vector: from the thrower's seat to this card's slot.
          const fx = size.w > 0 ? ((anchor.x - xPct) / 100) * size.w : 0
          const fy = size.h > 0 ? ((anchor.y - 50) / 100) * size.h : 0
          const frot = (hashString(card.id) % 2 === 0 ? 1 : -1) * (30 + (hashString(`r${card.id}`) % 26))
          const prot = tiltFor(card.id)
          return (
            <div
              key={card.id}
              className={cn(
                'absolute',
                !reducedMotion && 'chikicha-pile-card',
              )}
              style={{
                left: `${xPct}%`,
                top: '50%',
                zIndex: 10 + idx,
                ['--fx' as string]: `${fx}px`,
                ['--fy' as string]: `${fy}px`,
                ['--frot' as string]: `${frot}deg`,
                ['--prot' as string]: `${prot}deg`,
                ['--fdur' as string]: `${460 + (hashString(`d${card.id}`) % 120)}ms`,
                animationPlayState: size.w > 0 ? 'running' : 'paused',
              }}
            >
              <CardView
                card={card}
                size={wide ? 'md' : 'sm'}
                dimmed={!isActive}
                className={cn(
                  'shadow-[0_2px_8px_rgba(0,0,0,0.45)]',
                  isActive && 'ring-2 ring-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.55)]',
                  !isActive && 'opacity-70',
                )}
              />
            </div>
          )
        })}

        {/* no caption next to the cards — play info lives in the status strip */}
        {displayCards.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="text-center">
              <div className="text-amber-400/90 font-semibold text-sm">{leadText}</div>
              <div className="text-[11px] text-emerald-200/60">no cards thrown yet</div>
            </div>
          </div>
        )}

        {/* review chip — tucked into the corner, clear of the fan */}
        {thrownCount > 0 && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); openReview() }}
            className="absolute right-2 bottom-2 z-[700] px-3 py-1.5 rounded-full bg-black/55 border border-white/15 text-[11px] font-semibold text-emerald-100 hover:bg-black/70 backdrop-blur-sm"
            aria-haspopup="dialog"
          >
            Review · {thrownCount} card{thrownCount === 1 ? '' : 's'}
          </button>
        )}
      </div>

      {/* review — screen-level modal via portal, grouped round by round */}
      {inspect && createPortal(
        <div
          className="fixed inset-0 z-[9999] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-3"
          onClick={() => setInspect(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Review thrown cards"
        >
          <div
            className="w-full max-w-md max-h-[75vh] overflow-y-auto rounded-2xl bg-[#0a2f23] border border-amber-500/40 p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-amber-400 font-bold text-sm tracking-wide">
                REVIEW · {thrownCount} CARD{thrownCount === 1 ? '' : 'S'} THROWN
              </h2>
              <button
                type="button"
                onClick={() => setInspect(false)}
                className="text-emerald-200/80 text-sm px-2 py-1"
              >
                Close
              </button>
            </div>
            {[...groups].reverse().map((g) => (
              <div key={g.round} className="mb-3">
                <div className="text-[10px] uppercase tracking-[0.18em] text-emerald-200/50 border-b border-white/10 pb-1 mb-2">
                  Round {g.round}
                </div>
                {g.rows.map((row, i) => {
                  if (row.type === 'pass') {
                    return (
                      <div key={`p${i}`} className="text-[11px] text-emerald-200/50 mb-2 pl-1">
                        {row.playerName} passed
                      </div>
                    )
                  }
                  return (
                    <div key={`c${i}`} className="mb-2.5">
                      <div className="text-[11px] text-emerald-200/70 mb-1">
                        <span className="font-semibold text-emerald-100">{row.playerName}</span>
                        {' — '}
                        <span
                          className={cn(
                            row.kind === 'special' && 'text-purple-300',
                            row.kind === 'instant' && 'text-amber-300',
                          )}
                        >
                          {KIND_TAG[row.kind] ?? 'played'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {row.cards.map((c) => (
                          <CardView key={c.id} card={c} size="sm" />
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}
            {groups.length === 0 && (
              <div className="text-xs text-emerald-200/50 text-center py-4">Nothing thrown yet.</div>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
