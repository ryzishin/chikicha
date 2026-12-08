'use client'

/**
 * CHIKICHA — main game table.
 * Renders opponents around the table, the public pile in the center (current
 * play with throw animations, plus a round-by-round review of every thrown
 * card), the local hand at the bottom with combination detection, play/pass
 * controls, animated drag-to-reorder hand arrangement, the dealing animation,
 * notifications, the event log and the results screen.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Card, Combo, GameEvent, SUIT_ORDER } from '@/lib/game/types'
import { detectCombination, canBeatCombo, isInstantWin } from '@/lib/game/combinations'
import { dealingDuration } from '@/lib/game/timing'
import { tableTheme, themeVignette } from '@/lib/game/tableThemes'
import { DECK_STYLES, resolveDeckStyle } from '@/lib/game/deckStyles'
import { CardBack, CardView, DeckStyleProvider } from './CardView'
import { AvatarView } from './AvatarView'
import { ConfirmDialog } from './ConfirmDialog'
import { DealAnimation } from './DealAnimation'
import { TablePile, SeatAnchor } from './TablePile'
import { TableModel, SeatView, ordinalLabel } from './TableModel'
import { useProfile, SortMode } from '@/lib/store/profile'
import { playSound, vibrate, FxSound } from '@/lib/fx'
import { useIsMobile } from '@/hooks/use-mobile'
import { cn } from '@/lib/utils'

export interface GameTableProps {
  model: TableModel
  mode: 'ai' | 'online' | 'lan'
  connected?: boolean
  isHost?: boolean
  onPlay: (cards: Card[]) => { ok: boolean; reason?: string } | void
  onPass: () => { ok: boolean; reason?: string } | void
  onRematch?: () => void
  onLeave: () => void
  /** LAN host only: re-open an invite so a dropped player can reconnect. */
  onInvite?: () => void
}

// ---------------------------------------------------------------------------
// Hand sorting
// ---------------------------------------------------------------------------

function sortHand(cards: Card[], mode: SortMode): Card[] {
  const arr = [...cards]
  if (mode === 'rank_asc') {
    arr.sort((a, b) => a.rank - b.rank || SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit])
  } else if (mode === 'suit') {
    arr.sort((a, b) => SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit] || b.rank - a.rank)
  } else {
    arr.sort((a, b) => b.rank - a.rank || SUIT_ORDER[b.suit] - SUIT_ORDER[a.suit])
  }
  return arr
}

// ---------------------------------------------------------------------------
// Sounds
// ---------------------------------------------------------------------------

const EVENT_SOUND: Record<GameEvent['kind'], FxSound | null> = {
  play: 'play', pass: 'pass', instant: 'special',
  special: 'special', finish: 'finish', round: 'win', info: 'turn',
}

// ---------------------------------------------------------------------------
// Seat (opponent) chip — positioned around the table the classic way:
// left / top / right for four players, top corners for three.
// ---------------------------------------------------------------------------

type SeatPosition = 'top' | 'left' | 'right' | 'top-left' | 'top-right'

function SeatChip({ seat, position }: { seat: SeatView; position: SeatPosition }) {
  const posClasses: Record<SeatPosition, string> = {
    'top-left': 'absolute top-2 left-2',
    'top-right': 'absolute top-2 right-2',
    top: 'absolute top-2 left-1/2 -translate-x-1/2',
    left: 'absolute left-2 top-1/2 -translate-y-1/2',
    right: 'absolute right-2 top-1/2 -translate-y-1/2',
  }
  const vertical = position === 'left' || position === 'right'
  return (
    <div
      className={cn(
        posClasses[position],
        'z-20 flex flex-col items-center gap-1 rounded-xl bg-black/30 backdrop-blur-sm px-2 py-1.5 border',
        seat.isTurn ? 'border-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.35)]' : 'border-white/10',
        vertical && 'w-24',
      )}
      aria-label={`${seat.name}, ${seat.cardCount} cards`}
    >
      <div className={cn('flex items-center gap-1', vertical && 'flex-col')}>
        <AvatarView token={seat.avatar} name={seat.name} size="sm" />
        <span className="text-[11px] font-medium text-emerald-50 truncate max-w-16">{seat.name}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <div className="flex items-center -space-x-2.5">
          {Array.from({ length: Math.min(seat.cardCount, 3) }).map((_, i) => (
            <CardBack key={i} size="sm" className="!w-5 !h-7" />
          ))}
        </div>
        <span className="text-[10px] text-emerald-200/90 font-semibold whitespace-nowrap">{seat.cardCount}</span>
      </div>
      <div className="flex flex-wrap justify-center gap-1 min-h-4">
        {seat.isTurn && seat.isAI && (
          <span aria-label="thinking" className="inline-flex gap-[3px] items-center h-3">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="w-1 h-1 rounded-full bg-amber-300 animate-bounce"
                style={{ animationDelay: `${i * 140}ms`, animationDuration: '700ms' }}
              />
            ))}
          </span>
        )}
        {seat.isTurn && !seat.isAI && <span className="text-[10px] font-bold text-amber-300">TURN</span>}
        {seat.passed && <span className="text-[10px] font-bold text-neutral-400">PASSED</span>}
        {seat.placement !== null && (
          <span className="text-[10px] font-bold text-amber-300">{ordinalLabel(seat.placement)}</span>
        )}
        {!seat.connected && !seat.isAI && <span className="text-[10px] font-bold text-red-400">OFFLINE</span>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function GameTable({
  model, mode, connected, isHost, onPlay, onPass, onRematch, onLeave, onInvite,
}: GameTableProps) {
  const settings = useProfile((s) => s.settings)
  const isMobile = useIsMobile()
  const wide = !isMobile
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [showLog, setShowLog] = useState(false)
  const [toast, setToast] = useState<GameEvent | null>(null)
  const [errorText, setErrorText] = useState<string | null>(null)
  // --- hand arrangement (drag reorder, always available) ---
  // Drag-and-drop is the default state — no trigger to click. A short hold
  // (touch) or a sideways move (mouse) picks a card up; a plain tap still
  // selects it for playing.
  const [manualOrder, setManualOrder] = useState<string[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const dragState = useRef<{
    pointerId: number
    id: string
    startX: number
    active: boolean
    holdTimer: ReturnType<typeof setTimeout> | null
  } | null>(null)
  const suppressClick = useRef(false)
  const stripRef = useRef<HTMLDivElement>(null)
  const [stripW, setStripW] = useState(0)

  // Events before mount are history (e.g. reconnecting mid-game) — never replay them.
  const seenEventId = useRef<number>(
    model.events.length > 0 ? model.events[model.events.length - 1].id : 0,
  )
  const toastHideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const myHand = useMemo(() => sortHand(model.myHand, settings.sortMode), [model.myHand, settings.sortMode])
  const displayHand = useMemo(() => {
    if (!manualOrder) return myHand
    const byId = new Map(myHand.map((c) => [c.id, c]))
    const ordered = manualOrder.filter((id) => byId.has(id)).map((id) => byId.get(id)!)
    for (const c of myHand) {
      if (!ordered.some((o) => o.id === c.id)) ordered.push(c)
    }
    return ordered
  }, [myHand, manualOrder])
  const selectedCards = useMemo(
    () => displayHand.filter((c) => selectedIds.has(c.id)),
    [displayHand, selectedIds],
  )
  const selection = useMemo<Combo | null>(() =>
    selectedCards.length > 0 ? detectCombination(selectedCards) : null,
  [selectedCards])

  // Re-sorting from settings clears any manual arrangement (render-time
  // adjustment per React guidance).
  const [prevSortMode, setPrevSortMode] = useState(settings.sortMode)
  if (prevSortMode !== settings.sortMode) {
    setPrevSortMode(settings.sortMode)
    setManualOrder(null)
  }

  // Is the selection a legal play right now?
  const playCheck = useMemo(() => {
    if (!model.canAct) return { ok: false, reason: 'Not your turn.' }
    if (selectedCards.length === 0) return { ok: false, reason: 'Select cards to play.' }
    if (!selection) return { ok: false, reason: 'Not a valid Chikicha combination.' }
    if (model.openingThreeDiamonds && !model.activeCombo) {
      if (!(selectedCards.length === 1 && selectedCards[0].id === '3D')) {
        return { ok: false, reason: 'The first play of the first game must be the 3♦.' }
      }
      return { ok: true }
    }
    if (isInstantWin(selection)) {
      // Lone 2 or Four-of-a-kind Special — wins the round outright, any time.
      return { ok: true, instant: true }
    }
    if (!model.activeCombo) return { ok: true }
    const r = canBeatCombo(selection, model.activeCombo)
    return r.ok ? { ok: true } : { ok: false, reason: r.reason ?? 'Illegal play.' }
  }, [model.canAct, model.activeCombo, model.openingThreeDiamonds, selection, selectedCards])

  // Reset selection when the turn changes (render-time adjustment per React
  // guidance; the GameTable also remounts per game via `key`).
  const [prevTurn, setPrevTurn] = useState(model.turnPlayerId)
  if (prevTurn !== model.turnPlayerId) {
    setPrevTurn(model.turnPlayerId)
    setSelectedIds(new Set())
    setErrorText(null)
  }

  // Turn sound — external system only, no state changes here.
  useEffect(() => {
    if (model.canAct) playSound('turn', settings.sound)
  }, [model.turnPlayerId, model.canAct, settings.sound])

  // Toasts + sounds for new events (deferred so effects never setState sync).
  useEffect(() => {
    const fresh = model.events.filter((e) => e.id > seenEventId.current)
    if (fresh.length === 0) return
    const last = fresh[fresh.length - 1]
    seenEventId.current = last.id
    const show = setTimeout(() => {
      setToast(last)
      const sound = EVENT_SOUND[last.kind]
      if (sound) playSound(sound, settings.sound)
      vibrate(last.kind === 'special' || last.kind === 'instant' ? [30, 40, 30] : 10, settings.haptics)
      if (toastHideTimer.current) clearTimeout(toastHideTimer.current)
      toastHideTimer.current = setTimeout(() => setToast(null), 2600)
    }, 10)
    return () => clearTimeout(show)
  }, [model.events, settings.sound, settings.haptics])

  const dealing = model.phase === 'dealing'

  // --- hand geometry --------------------------------------------------------
  // Every card stays FULLY visible (no scrolling, no clipping): the rows
  // compress evenly and wrap for big hands. Cards glide into their new slots
  // via framer-motion layout moves.
  const ARRANGE_CARD = 44 // base card width (sm size)
  const ARRANGE_CARD_H = 64
  const ARRANGE_ROW_GAP = 10

  // Measure the hand strip (it only exists outside the dealing phase).
  useEffect(() => {
    if (dealing) return
    const el = stripRef.current
    if (!el) return
    const compute = () => setStripW(el.clientWidth)
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(el)
    return () => ro.disconnect()
  }, [dealing])

  const arrangeRows = useMemo(() => {
    const n = displayHand.length
    if (n <= 1) return 1
    const available = Math.max(stripW - 4, 120)
    let rows = 1
    let perRow = n
    while (perRow > 1 && (available - ARRANGE_CARD) / (perRow - 1) < 24 && rows < 4) {
      rows += 1
      perRow = Math.ceil(n / rows)
    }
    return rows
  }, [displayHand.length, stripW])

  const arrangePerRow = useMemo(
    () => (displayHand.length === 0 ? 1 : Math.ceil(displayHand.length / arrangeRows)),
    [displayHand.length, arrangeRows],
  )

  const arrangeSpacing = useMemo(() => {
    const available = Math.max(stripW - 4, 120)
    return arrangePerRow > 1
      ? Math.max((available - ARRANGE_CARD) / (arrangePerRow - 1), 18)
      : 0
  }, [stripW, arrangePerRow])

  const arrangeCardW = useMemo(() => {
    const available = Math.max(stripW - 4, 120)
    return Math.max(
      30,
      Math.min(ARRANGE_CARD, arrangePerRow > 1 ? available - (arrangePerRow - 1) * arrangeSpacing : available),
    )
  }, [stripW, arrangePerRow, arrangeSpacing])

  const arrangeScale = arrangeCardW / ARRANGE_CARD
  const arrangeRowHeight = ARRANGE_CARD_H * arrangeScale

  const toggleCard = (id: string) => {
    if (!model.canAct) return
    if (suppressClick.current) {
      suppressClick.current = false
      return
    }
    vibrate(5, settings.haptics)
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // --- drag-to-reorder -------------------------------------------------------

  const endDrag = () => {
    const st = dragState.current
    if (st?.holdTimer) clearTimeout(st.holdTimer)
    if (st?.active) {
      suppressClick.current = true
      setTimeout(() => { suppressClick.current = false }, 350)
      vibrate(8, settings.haptics)
    }
    dragState.current = null
    setDragId(null)
  }

  const onCardPointerDown = (e: React.PointerEvent<HTMLDivElement>, id: string) => {
    if (dragState.current) return
    dragState.current = { pointerId: e.pointerId, id, startX: e.clientX, active: false, holdTimer: null }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (e.pointerType !== 'mouse') {
      // Touch: activate after a short hold (the hand strip has touch-action:
      // none, so the browser will not scroll out from under us).
      dragState.current.holdTimer = setTimeout(() => {
        if (dragState.current && dragState.current.id === id) {
          dragState.current.active = true
          setDragId(id)
          vibrate(10, settings.haptics)
        }
      }, 180)
    }
  }

  const onCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragState.current
    if (!st || e.pointerId !== st.pointerId) return
    if (!st.active) {
      if (e.pointerType === 'mouse' && Math.abs(e.clientX - st.startX) > 6) {
        st.active = true
        setDragId(st.id)
        vibrate(6, settings.haptics)
      } else {
        return
      }
    }
    const strip = stripRef.current
    if (!strip) return
    const rect = strip.getBoundingClientRect()
    // Which row (when the hand wraps to two rows) and which slot?
    const rowH = arrangeRowHeight + ARRANGE_ROW_GAP
    const row = Math.max(0, Math.min(arrangeRows - 1, Math.floor((e.clientY - rect.top) / rowH)))
    const x = e.clientX - rect.left
    let col = arrangePerRow - 1
    for (let i = 0; i < arrangePerRow; i++) {
      if (x < i * arrangeSpacing + arrangeCardW / 2) {
        col = i
        break
      }
    }
    const ids = displayHand.map((c) => c.id)
    const curIdx = ids.indexOf(st.id)
    if (curIdx < 0) return
    const targetIdx = Math.min(row * arrangePerRow + col, ids.length - 1)
    if (targetIdx !== curIdx) {
      const nextIds = [...ids]
      const [moved] = nextIds.splice(curIdx, 1)
      nextIds.splice(curIdx < targetIdx ? targetIdx - 1 : targetIdx, 0, moved)
      setManualOrder(nextIds)
    }
  }

  const submitPlay = () => {
    if (!playCheck.ok) {
      setErrorText(playCheck.reason ?? 'Illegal play.')
      playSound('pass', settings.sound)
      return
    }
    setErrorText(null)
    const r = onPlay(selectedCards)
    if (r && !r.ok) setErrorText(r.reason ?? 'Illegal play.')
  }

  const submitPass = () => {
    setErrorText(null)
    const r = onPass()
    if (r && !r.ok) setErrorText(r.reason ?? 'Cannot pass.')
  }

  // ---- layout helpers ------------------------------------------------------
  const myIndex = model.seats.findIndex((s) => s.id === model.myId)
  const playerCount = model.seats.length
  const turnPlayer = model.seats.find((s) => s.isTurn)
  // Opponents keep their classic seats around the table: left / top / right
  // for four players, top corners for three, straight ahead for two.
  const opponents = model.seats
    .map((seat, idx) => ({
      seat,
      rel: (idx - myIndex + playerCount) % playerCount,
    }))
    .filter((o) => o.rel !== 0)
    .map((o) => ({ seat: o.seat, position:
      playerCount === 2 ? 'top'
      : playerCount === 3 ? (o.rel === 1 ? 'top-left' : 'top-right')
      : (o.rel === 1 ? 'left' : o.rel === 2 ? 'top' : 'right'),
    } as { seat: SeatView; position: SeatPosition }))

  // Where each player sits — the origin of the throw animation for their cards.
  const seatAnchors = useMemo(() => {
    const map: Record<string, SeatAnchor> = {}
    for (const o of opponents) {
      map[o.seat.name] =
        o.position === 'top' ? { x: 50, y: 2 }
        : o.position === 'left' ? { x: 2, y: 50 }
        : o.position === 'right' ? { x: 98, y: 50 }
        : o.position === 'top-left' ? { x: 10, y: 10 }
        : { x: 90, y: 10 }
    }
    const me = model.seats.find((s) => s.id === model.myId)
    if (me) map[me.name] = { x: 50, y: 100 }
    return map
  }, [opponents, model.seats, model.myId])

  // Card design: fixed pick from settings, or one random design per game
  // (the table remounts for every game, so a lazy state init is per-game).
  const [deck] = useState(() => resolveDeckStyle(settings.deckStyle))
  const theme = tableTheme(settings.tableTheme)

  // Status line: who did what, kept well away from the cards on the felt.
  const statusLine = useMemo(() => {
    if (dealing) return { text: 'Dealing cards…', tone: 'deal' as const }
    if (model.phase === 'game_over') return { text: 'Game over', tone: 'muted' as const }
    if (!model.canAct) {
      if (model.activeCombo && model.activeOwnerName) {
        return { text: `${model.activeOwnerName} played ${model.activeCombo.label}`, tone: 'info' as const }
      }
      return { text: `Waiting for ${turnPlayer?.name ?? '…'}…`, tone: 'muted' as const }
    }
    return null
  }, [dealing, model.phase, model.canAct, model.activeCombo, model.activeOwnerName, turnPlayer])

  return (
    <DeckStyleProvider style={DECK_STYLES[deck]}>
      <div
        className="fixed inset-0 flex flex-col overflow-hidden select-none"
        style={{ touchAction: 'manipulation', background: theme.base }}
      >
        {/* felt vignette */}
        <div className="pointer-events-none absolute inset-0 opacity-40" style={{ background: themeVignette(theme, 1) }} />

        {/* top bar */}
        <header className="relative z-20 flex items-center justify-between px-3 sm:px-5 pt-2 pb-1 w-full max-w-[980px] mx-auto">
          <div className="text-[11px] text-emerald-200/80 font-medium">
            Round {model.roundNumber}{model.gameNumber > 1 ? ` · Game ${model.gameNumber}` : ''}
          </div>
          <div className="text-amber-400 font-bold tracking-[0.3em] text-sm">CHIKICHA</div>
          <div className="flex items-center gap-1.5">
            {mode !== 'ai' && (
              <span
                className={cn('w-2 h-2 rounded-full', connected !== false ? 'bg-emerald-400' : 'bg-red-500')}
                aria-label={connected !== false ? 'Connected' : 'Disconnected'}
              />
            )}
            {mode === 'lan' && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/40 border border-white/10 text-emerald-200/80 font-semibold">
                {isHost ? 'HOTSPOT HOST' : 'HOTSPOT'}
              </span>
            )}
            {onInvite && mode === 'lan' && isHost && model.seats.some((s) => !s.isAI && !s.connected && s.id !== model.myId) && (
              <button
                type="button"
                onClick={onInvite}
                className="text-[11px] px-2 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-300 font-semibold"
              >
                Re-invite
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowLog(true)}
              className="text-[11px] px-2 py-1.5 rounded-lg bg-black/30 border border-white/10 text-emerald-100"
            >
              Log
            </button>
            <ConfirmDialog
              title="Leave this game?"
              description="Your seat will be given up and you return to the main menu."
              confirmLabel="Leave"
              danger
              onConfirm={onLeave}
              trigger={
                <button
                  type="button"
                  className="text-[11px] px-2 py-1.5 rounded-lg bg-black/30 border border-white/10 text-emerald-100"
                >
                  Quit
                </button>
              }
            />
          </div>
        </header>

        {/* table area — opponents sit around it, the pile plays in the center */}
        <main className="relative z-10 flex-1 min-h-0 w-full">
          {opponents.map(({ seat, position }) => (
            <SeatChip key={seat.id} seat={seat} position={position} />
          ))}

          {/* center: public pile — current play, animated throws, review */}
          {!dealing && (
            <TablePile
              events={model.events}
              activeCombo={model.activeCombo}
              activeOwnerName={model.activeOwnerName}
              seatAnchors={seatAnchors}
              leadText={model.turnPlayerId === model.myId ? 'Your lead' : `${turnPlayer?.name ?? '…'} leads`}
              reducedMotion={settings.reducedMotion}
              wide={wide}
            />
          )}

          {/* dealing animation */}
          {dealing && (
            <DealAnimation
              playerCount={playerCount}
              myIndex={Math.max(myIndex, 0)}
              handSize={model.myHand.length}
              durationMs={dealingDuration(settings.animationSpeed, playerCount)}
              reducedMotion={settings.reducedMotion}
            />
          )}

          {/* event toast — along the bottom edge of the felt, clear of the cards */}
          {toast && (
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
              <div
                className={cn(
                  'px-4 py-2 rounded-xl font-bold text-center text-sm shadow-xl border',
                  toast.kind === 'special' && 'bg-purple-950/90 border-purple-400 text-purple-200',
                  toast.kind === 'instant' && 'bg-amber-950/90 border-amber-400 text-amber-200',
                  toast.kind === 'finish' && 'bg-emerald-950/90 border-emerald-400 text-emerald-200',
                  toast.kind === 'round' && 'bg-emerald-950/90 border-amber-400 text-amber-200',
                  (toast.kind === 'play' || toast.kind === 'pass' || toast.kind === 'info') && 'bg-black/70 border-white/15 text-emerald-100',
                )}
              >
                {toast.text}
              </div>
            </div>
          )}

          {/* error toast */}
          {errorText && (
            <div className="absolute bottom-16 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
              <div className="px-3 py-1.5 rounded-lg bg-red-950/90 border border-red-500/60 text-red-200 text-xs font-medium max-w-72 text-center">
                {errorText}
              </div>
            </div>
          )}
        </main>

        {/* action bar */}
        <div className="relative z-20 px-3 sm:px-5 pt-1 w-full max-w-[980px] mx-auto">
          <div className="flex items-center justify-between gap-2 min-h-10">
            <div className="text-xs font-semibold min-w-0 truncate flex-1" aria-live="polite">
              {statusLine ? (
                <span
                  className={cn(
                    statusLine.tone === 'deal' && 'text-amber-300',
                    statusLine.tone === 'info' && 'text-emerald-100',
                    statusLine.tone === 'muted' && 'text-emerald-200/60',
                  )}
                >
                  {statusLine.text}
                </span>
              ) : selection ? (
                <span className={playCheck.ok ? 'text-amber-300' : 'text-red-300'}>
                  {playCheck.ok && 'instant' in playCheck && playCheck.instant
                    ? selection.kind === 'single'
                      ? 'The 2 wins the round instantly!'
                      : 'Instant win — this play takes the round!'
                    : playCheck.ok
                      ? selection.label
                      : playCheck.reason}
                </span>
              ) : (
                <span className="text-emerald-200/60">
                  {model.activeCombo ? 'Beat it — select cards' : 'Your lead — select cards'}
                </span>
              )}
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={submitPass}
                disabled={!model.canAct || !model.activeCombo}
                className={cn(
                  'px-5 h-11 rounded-xl font-bold text-sm border transition-colors',
                  !model.canAct || !model.activeCombo
                    ? 'bg-black/20 border-white/5 text-white/30'
                    : 'bg-black/40 border-white/20 text-emerald-100 active:bg-black/60',
                )}
              >
                Pass
              </button>
              <button
                type="button"
                onClick={submitPlay}
                disabled={!model.canAct || selectedCards.length === 0}
                className={cn(
                  'px-6 h-11 rounded-xl font-bold text-sm border transition-colors',
                  !model.canAct || selectedCards.length === 0
                    ? 'bg-black/20 border-white/5 text-white/30'
                    : playCheck.ok
                      ? 'bg-amber-500 border-amber-300 text-emerald-950 shadow-[0_0_14px_rgba(251,191,36,0.4)] active:bg-amber-400'
                      : 'bg-amber-500/50 border-amber-300/50 text-emerald-950/80',
                )}
              >
                Play{selectedCards.length > 0 ? ` (${selectedCards.length})` : ''}
              </button>
            </div>
          </div>
        </div>

        {/* hand — drag-and-drop arranging is the default, no trigger needed */}
        {!dealing && (
          <div className="relative z-20 text-center text-[10px] text-emerald-200/40 w-full pb-0.5">
            drag to arrange · tap to select
          </div>
        )}

        {/* hand strip — every card fully visible, wrapped rows, animated */}
        {!dealing && (
          <div
            ref={stripRef}
            className="relative z-20 shrink-0 overflow-hidden px-2 pt-1 pb-2 flex flex-col items-center justify-start gap-[10px] w-full max-w-[980px] mx-auto"
            style={{ touchAction: 'none' }}
            aria-label="Your hand — drag to rearrange, tap to select"
          >
            {displayHand.length === 0 && (
              <div className="text-emerald-200/50 text-xs py-3">No cards left — waiting for the game to end.</div>
            )}
            {Array.from({ length: arrangeRows }).map((_, row) => {
              const rowCards = displayHand.slice(row * arrangePerRow, (row + 1) * arrangePerRow)
              if (rowCards.length === 0) return null
              const rowWidth = (rowCards.length - 1) * arrangeSpacing + arrangeCardW
              const rowOffset = Math.max((stripW - rowWidth) / 2, 0)
              return (
                <div key={row} className="relative" style={{ width: rowWidth, height: arrangeRowHeight }}>
                  {rowCards.map((card, i) => {
                    const globalIdx = row * arrangePerRow + i
                    return (
                      <motion.div
                        key={card.id}
                        layout
                        transition={{ type: 'spring', stiffness: 520, damping: 34, mass: 0.7 }}
                        onPointerDown={(e) => onCardPointerDown(e, card.id)}
                        onPointerMove={onCardPointerMove}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                        className={cn(
                          'absolute top-0 cursor-grab',
                          dragId === card.id && 'z-30 cursor-grabbing',
                        )}
                        style={{
                          left: rowOffset + i * arrangeSpacing,
                          width: arrangeCardW,
                          height: arrangeRowHeight,
                          zIndex: dragId === card.id ? 30 : globalIdx,
                        }}
                      >
                        <div
                          className={cn(
                            'origin-top-left transition-transform duration-150',
                            dragId === card.id && 'scale-[1.16] -rotate-2',
                          )}
                          style={{
                            transform: dragId === card.id ? undefined : `scale(${arrangeScale})`,
                            width: ARRANGE_CARD,
                            height: ARRANGE_CARD_H,
                          }}
                        >
                          <CardView
                            card={card}
                            size="sm"
                            selected={selectedIds.has(card.id)}
                            dimmed={dragId !== null && dragId !== card.id}
                            onClick={() => toggleCard(card.id)}
                          />
                        </div>
                      </motion.div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        )}
        {/* event log drawer */}
        {showLog && (
          <div className="absolute inset-0 z-50 bg-black/60 backdrop-blur-sm" onClick={() => setShowLog(false)}>
            <div
              className="absolute bottom-0 left-0 right-0 max-h-[65%] rounded-t-2xl bg-[#0a2f23] border-t border-white/10 p-4 overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-amber-400 font-bold text-sm tracking-wide">EVENT LOG</h2>
                <button type="button" onClick={() => setShowLog(false)} className="text-emerald-200/80 text-sm px-2 py-1">
                  Close
                </button>
              </div>
              <ul className="space-y-1.5">
                {[...model.events].reverse().map((e) => (
                  <li key={e.id} className="text-xs text-emerald-100/85 flex gap-2">
                    <span
                      className={cn(
                        'shrink-0 font-bold w-16 text-[10px] pt-0.5 tracking-wide',
                        e.kind === 'special' && 'text-purple-300',
                        e.isBrilliant && 'text-amber-300',
                        e.kind === 'finish' && 'text-emerald-300',
                        e.kind === 'round' && 'text-amber-200',
                        (e.kind === 'play' || e.kind === 'pass' || e.kind === 'info') && 'text-emerald-200/60',
                      )}
                    >
                      {e.kind.toUpperCase()}
                    </span>
                    <span>{e.text}</span>
                  </li>
                ))}
                {model.events.length === 0 && <li className="text-xs text-emerald-200/50">No events yet.</li>}
              </ul>
            </div>
          </div>
        )}

        {/* results screen */}
        {model.phase === 'game_over' && (
          <div className="absolute inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[#0a2f23] border border-amber-500/40 p-5 shadow-2xl">
              <div className="text-center mb-4">
                <div className="text-amber-400 tracking-[0.3em] text-xs font-bold">GAME {model.gameNumber} COMPLETE</div>
                <h2 className="text-xl font-bold text-emerald-50 mt-1">
                  {model.placements[0]?.name} wins!
                </h2>
              </div>
              <ol className="space-y-2 mb-5">
                {model.placements.map((p) => (
                  <li
                    key={p.playerId}
                    className={cn(
                      'flex items-center justify-between rounded-xl px-3 py-2 border',
                      p.placement === 1
                        ? 'bg-amber-500/15 border-amber-400/60'
                        : 'bg-black/25 border-white/10',
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className={cn('font-bold text-sm w-10', p.placement === 1 ? 'text-amber-300' : 'text-emerald-200/80')}>
                        {ordinalLabel(p.placement)}
                      </span>
                      <span className="text-emerald-50 text-sm font-medium">{p.name}</span>
                    </span>
                    {p.remainingCards > 0 && (
                      <span className="text-[11px] text-emerald-200/60">{p.remainingCards} left</span>
                    )}
                  </li>
                ))}
              </ol>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onLeave}
                  className="flex-1 h-11 rounded-xl bg-black/40 border border-white/15 text-emerald-100 font-semibold text-sm active:bg-black/60"
                >
                  Main menu
                </button>
                {onRematch && (
                  <button
                    type="button"
                    onClick={onRematch}
                    disabled={mode === 'lan' && !isHost}
                    className="flex-1 h-11 rounded-xl bg-amber-500 text-emerald-950 font-bold text-sm shadow active:bg-amber-400 disabled:opacity-50"
                  >
                    {mode === 'lan' && !isHost ? 'Waiting for host…' : 'Rematch'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </DeckStyleProvider>
  )
}
