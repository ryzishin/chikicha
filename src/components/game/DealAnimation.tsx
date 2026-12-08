'use client'

/**
 * CHIKICHA — card dealing animation overlay.
 *
 * Shows while the engine state is in the `dealing` phase: card backs fly
 * wave by wave from a central deck to every seat (pure CSS, staggered
 * delays), then the store flips the phase to `awaiting_move` and this
 * overlay unmounts.
 */

import { useLayoutEffect, useRef, useState } from 'react'
import { useDeckStyle } from './CardView'

interface Target {
  x: number // px delta from center
  y: number
}

const SEAT_ANCHORS: Record<number, Array<{ x: number; y: number }>> = {
  // rel-position → anchor in % of the table area (rel 0 = me, bottom)
  0: [{ x: 50, y: 92 }],
  1: [{ x: 50, y: 92 }, { x: 50, y: 10 }],
  2: [{ x: 50, y: 92 }, { x: 16, y: 16 }, { x: 84, y: 16 }],
  3: [{ x: 50, y: 92 }, { x: 9, y: 50 }, { x: 50, y: 10 }, { x: 91, y: 50 }],
}

const CARD_BG_FALLBACK =
  'repeating-linear-gradient(45deg, #047857 0px, #047857 4px, #065f46 4px, #065f46 8px)'

// Component-scoped keyframes: keeps the dealing animation fully self-contained.
const DEAL_STYLES = `
@keyframes chikicha-deal-fly {
  0% { transform: translate(0, 0) rotate(0deg) scale(1); opacity: 0; }
  10% { opacity: 1; }
  100% { transform: translate(var(--deal-tx), var(--deal-ty)) rotate(var(--deal-rot)) scale(0.8); opacity: 0.95; }
}
.chikicha-deal-card {
  animation: chikicha-deal-fly var(--deal-dur, 300ms) cubic-bezier(0.2, 0.7, 0.3, 1) forwards;
  will-change: transform, opacity;
}
@keyframes chikicha-deal-pulse {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 1; }
}
.chikicha-deal-label { animation: chikicha-deal-pulse 1.1s ease-in-out infinite; }
`

export function DealAnimation({
  playerCount,
  myIndex,
  handSize,
  durationMs,
  reducedMotion,
}: {
  playerCount: number
  myIndex: number
  handSize: number
  durationMs: number
  reducedMotion: boolean
}) {
  const areaRef = useRef<HTMLDivElement>(null)
  const [targets, setTargets] = useState<Target[]>([])
  const deck = useDeckStyle()
  const CARD_BG = deck?.back?.bg ?? CARD_BG_FALLBACK
  const CARD_BORDER = deck?.back?.border ?? 'rgba(6,78,59,0.6)'

  const waves = Math.max(3, Math.min(handSize, 25))
  const interval = durationMs / (waves + 1)
  const flight = Math.max(Math.round(interval * 2.4), 260)

  // Measure the table area to compute px flight vectors.
  useLayoutEffect(() => {
    const el = areaRef.current
    if (!el) return
    const compute = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      const anchors = SEAT_ANCHORS[Math.max(0, Math.min(3, playerCount - 1))] ?? SEAT_ANCHORS[2]
      setTargets(anchors.map((a) => ({
        x: (a.x / 100) * w - w / 2,
        y: (a.y / 100) * h - h / 2,
      })))
    }
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(el)
    return () => ro.disconnect()
  }, [playerCount])

  const animate = !reducedMotion && durationMs > 0 && targets.length > 0

  return (
    <div ref={areaRef} className="absolute inset-0 z-30 pointer-events-none" aria-hidden>
      <style dangerouslySetInnerHTML={{ __html: DEAL_STYLES }} />
      {/* central deck */}
      <div className="absolute left-1/2 top-[45%] -translate-x-1/2 -translate-y-1/2">
        <div className="relative">
          <div className="absolute -top-1.5 -left-1.5 w-11 h-16 rounded-md shadow-lg" style={{ background: CARD_BG }} />
          <div className="absolute -top-1 -left-1 w-11 h-16 rounded-md shadow-lg" style={{ background: CARD_BG }} />
          <div className="relative w-11 h-16 rounded-md shadow-xl" style={{ background: CARD_BG, border: `1px solid ${CARD_BORDER}` }} />
        </div>
        <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 whitespace-nowrap">
          <span className="chikicha-deal-label text-xs font-bold text-amber-300">Dealing…</span>
        </div>
      </div>

      {/* flying + landed cards (staggered purely by CSS delays) */}
      {animate && targets.map((t, seat) => (
        <div key={`seat-${seat}`} className="absolute left-1/2 top-[45%]">
          {Array.from({ length: waves }).map((_, wv) => {
            const rot = ((wv * 37 + seat * 53) % 21) - 10
            return (
              <div
                key={`${seat}-${wv}`}
                className="chikicha-deal-card absolute w-11 h-16 rounded-md shadow-lg"
                style={{
                  background: CARD_BG,
                  border: `1px solid ${CARD_BORDER}`,
                  animationDelay: `${Math.round(wv * interval + seat * 45)}ms`,
                  ['--deal-tx' as string]: `${t.x + (wv % 3) * 3 - 3}px`,
                  ['--deal-ty' as string]: `${t.y + Math.floor(wv / 2) * 2}px`,
                  ['--deal-rot' as string]: `${rot}deg`,
                  ['--deal-dur' as string]: `${flight}ms`,
                }}
              />
            )
          })}
        </div>
      ))}
    </div>
  )
}
