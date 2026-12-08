'use client'

/**
 * CHIKICHA — online lobby: create/join rooms and the waiting room itself.
 */

import { useState } from 'react'
import { useOnlineGame } from '@/lib/store/onlineGame'
import { useProfile } from '@/lib/store/profile'
import { AvatarView } from './AvatarView'
import { RoomSettings, RoomView } from '@/lib/game/types'
import { playSound } from '@/lib/fx'
import { cn } from '@/lib/utils'

export function OnlineEntry({ onBack }: { onBack: () => void }) {
  const createRoom = useOnlineGame((s) => s.createRoom)
  const joinRoom = useOnlineGame((s) => s.joinRoom)
  const error = useOnlineGame((s) => s.error)
  const dismissError = useOnlineGame((s) => s.dismissError)
  const nickname = useProfile((s) => s.nickname)

  const [mode, setMode] = useState<'pick' | 'create' | 'join'>('pick')
  const [code, setCode] = useState('')
  const [playerCount, setPlayerCount] = useState<2 | 3 | 4>(4)
  const [aiFill, setAiFill] = useState(true)
  const [turnTimer, setTurnTimer] = useState<0 | 15 | 30 | 60>(0)
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const doCreate = async () => {
    setBusy(true)
    setLocalError(null)
    const settings: RoomSettings = { playerCount, aiFill, turnTimerSeconds: turnTimer, autoPassOnTimeout: true }
    const r = await createRoom(settings)
    setBusy(false)
    if (!r.ok) setLocalError(r.reason ?? 'Could not create the room.')
  }

  const doJoin = async () => {
    if (code.trim().length < 4) {
      setLocalError('Enter the 4-character room code.')
      return
    }
    setBusy(true)
    setLocalError(null)
    const r = await joinRoom(code)
    setBusy(false)
    if (!r.ok) setLocalError(r.reason ?? 'Could not join.')
  }

  const joiningHint = (
    <p className="text-[11px] text-emerald-200/55 leading-relaxed">
      Left a game by accident? Enter its code — if it is your seat you go straight back in.
      A game already underway only accepts players it knows.
    </p>
  )

  if (!nickname) {
    return (
      <div className="space-y-4 pb-6">
        <p className="text-sm text-amber-200">
          Set a nickname first — open <b>Settings</b> from the menu, pick a name and avatar, then come back.
        </p>
        <button type="button" onClick={onBack} className="w-full h-11 rounded-xl bg-black/30 border border-white/10 text-emerald-100 font-semibold text-sm">
          Back
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-4 pb-6">
      {(localError || error) && (
        <div className="rounded-xl bg-red-950/70 border border-red-500/40 text-red-200 text-sm px-3 py-2 flex justify-between gap-2">
          <span>{localError ?? error}</span>
          <button type="button" onClick={() => { setLocalError(null); dismissError() }} aria-label="Dismiss">×</button>
        </div>
      )}

      {mode === 'pick' && (
        <>
          <button
            type="button"
            onClick={() => setMode('create')}
            className="w-full rounded-2xl px-5 py-4 text-left bg-amber-500 border border-amber-300 text-emerald-950 active:scale-[0.98] transition-transform"
          >
            <div className="font-bold">Create a room</div>
            <div className="text-xs text-emerald-950/70">You become the host and get a room code</div>
          </button>
          <button
            type="button"
            onClick={() => setMode('join')}
            className="w-full rounded-2xl px-5 py-4 text-left bg-black/30 border border-white/10 text-emerald-50 active:scale-[0.98] transition-transform"
          >
            <div className="font-bold">Join a room</div>
            <div className="text-xs text-emerald-200/60">Enter the code from your host</div>
          </button>
          <button type="button" onClick={onBack} className="w-full h-11 rounded-xl bg-black/30 border border-white/10 text-emerald-100 font-semibold text-sm">
            Back
          </button>
        </>
      )}

      {mode === 'create' && (
        <div className="space-y-3">
          <div className="rounded-xl bg-black/30 border border-white/10 p-4 space-y-3">
            <div>
              <span className="text-xs text-emerald-200/70 block mb-1.5">Table size</span>
              <div className="grid grid-cols-3 gap-2">
                {([2, 3, 4] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setPlayerCount(c)}
                    className={cn(
                      'h-11 rounded-lg font-bold border',
                      playerCount === c ? 'border-amber-400 bg-amber-500/15 text-amber-300' : 'border-white/10 bg-black/40 text-emerald-200/70',
                    )}
                  >
                    {c}P
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center justify-between py-1 cursor-pointer" role="switch" aria-checked={aiFill}>
              <span className="text-sm text-emerald-100">Fill empty seats with bots</span>
              <input type="checkbox" checked={aiFill} onChange={(e) => setAiFill(e.target.checked)} className="accent-amber-500 w-5 h-5" />
            </label>
            <div>
              <span className="text-xs text-emerald-200/70 block mb-1.5">Turn timer</span>
              <div className="grid grid-cols-4 gap-1.5">
                {([0, 15, 30, 60] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTurnTimer(t)}
                    className={cn(
                      'h-10 rounded-lg text-xs font-semibold border',
                      turnTimer === t ? 'border-amber-400 bg-amber-500/15 text-amber-300' : 'border-white/10 bg-black/40 text-emerald-200/70',
                    )}
                  >
                    {t === 0 ? 'Off' : `${t}s`}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-emerald-200/50 mt-1">When on, a stalled player is auto-passed after the timer.</p>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setMode('pick')} className="flex-1 h-11 rounded-xl bg-black/30 border border-white/10 text-emerald-100 font-semibold text-sm">Back</button>
            <button type="button" disabled={busy} onClick={doCreate} className="flex-1 h-11 rounded-xl bg-amber-500 text-emerald-950 font-bold text-sm disabled:opacity-50">
              {busy ? 'Creating…' : 'Create room'}
            </button>
          </div>
        </div>
      )}

      {mode === 'join' && (
        <div className="space-y-3">
          <div className="rounded-xl bg-black/30 border border-white/10 p-4">
            <label htmlFor="room-code" className="text-xs text-emerald-200/70 block mb-1.5">Room code</label>
            <input
              id="room-code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))}
              placeholder="e.g. K7QP"
              inputMode="text"
              autoCapitalize="characters"
              className="w-full h-14 rounded-xl bg-black/40 border border-white/15 px-4 text-emerald-50 text-2xl font-bold tracking-[0.4em] text-center placeholder:text-emerald-200/20 placeholder:tracking-normal outline-none focus:border-amber-400/60"
            />
            {joiningHint}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setMode('pick')} className="flex-1 h-11 rounded-xl bg-black/30 border border-white/10 text-emerald-100 font-semibold text-sm">Back</button>
            <button type="button" disabled={busy} onClick={doJoin} className="flex-1 h-11 rounded-xl bg-amber-500 text-emerald-950 font-bold text-sm disabled:opacity-50">
              {busy ? 'Joining…' : 'Join room'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------

export function LobbyScreen({ room, mySessionId, onLeave }: { room: RoomView; mySessionId: string | null; onLeave: () => void }) {
  const isHost = room.hostId === mySessionId
  const toggleReady = useOnlineGame((s) => s.toggleReady)
  const startGame = useOnlineGame((s) => s.startGame)
  const updateSettings = useOnlineGame((s) => s.updateSettings)
  const me = room.players.find((p) => p.id === mySessionId)
  const [startError, setStartError] = useState<string | null>(null)

  const humans = room.players.filter((p) => !p.isAI)
  const readyToStart =
    room.settings.aiFill || humans.length === room.settings.playerCount

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(room.code)
    } catch {
      // clipboard unavailable — the code is visible on screen anyway
    }
  }

  const doStart = async () => {
    const r = await startGame()
    if (!r.ok) setStartError(r.reason ?? 'Cannot start.')
    else {
      setStartError(null)
      playSound('deal', useProfile.getState().settings.sound)
    }
  }

  return (
    <div className="w-full max-w-md mx-auto px-4 py-5 space-y-4">
      <div className="rounded-2xl bg-black/30 border border-white/10 p-4 text-center">
        <div className="text-xs text-emerald-200/70">ROOM CODE — share it with your friends</div>
        <button
          type="button"
          onClick={copyCode}
          className="text-4xl font-black tracking-[0.35em] text-amber-400 my-2 px-4 py-1 rounded-lg hover:bg-white/5"
          aria-label={`Room code ${room.code}. Tap to copy.`}
        >
          {room.code}
        </button>
        <div className="text-[11px] text-emerald-200/50">tap the code to copy</div>
      </div>

      <div className="rounded-2xl bg-black/30 border border-white/10 p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-emerald-100 font-semibold text-sm">Players ({room.players.filter((p) => !p.isAI).length}/{room.settings.playerCount})</h3>
          {room.settings.aiFill && <span className="text-[10px] text-emerald-300/80 bg-emerald-900/60 px-2 py-0.5 rounded-full">AI FILL ON</span>}
        </div>
        <ul className="space-y-1.5">
          {room.players.map((p) => (
            <li key={p.id} className="flex items-center justify-between rounded-lg bg-black/30 px-3 py-2">
              <span className="flex items-center gap-2 text-sm text-emerald-50">
                <AvatarView token={p.avatar} name={p.name} size="sm" />
                {p.name}
                {p.id === room.hostId && <span className="text-[10px] text-amber-400 font-bold">HOST</span>}
              </span>
              <span className={cn('text-[11px] font-semibold', p.connected || p.isAI ? 'text-emerald-400' : 'text-red-400')}>
                {p.isAI ? 'BOT' : p.connected ? (p.ready ? 'READY' : '…') : 'OFFLINE'}
              </span>
            </li>
          ))}
          {Array.from({ length: Math.max(0, room.settings.playerCount - room.players.length) }).map((_, i) => (
            <li key={`empty-${i}`} className="rounded-lg bg-black/20 border border-dashed border-white/10 px-3 py-2 text-sm text-emerald-200/40 text-center">
              waiting for a player…
            </li>
          ))}
        </ul>
      </div>

      {isHost && (
        <div className="rounded-2xl bg-black/30 border border-white/10 p-4 space-y-2">
          <h3 className="text-emerald-100 font-semibold text-sm">Room settings</h3>
          <div className="grid grid-cols-3 gap-1.5">
            {([2, 3, 4] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => updateSettings({ ...room.settings, playerCount: c })}
                className={cn(
                  'h-10 rounded-lg text-xs font-bold border',
                  room.settings.playerCount === c ? 'border-amber-400 bg-amber-500/15 text-amber-300' : 'border-white/10 bg-black/40 text-emerald-200/70',
                )}
              >
                {c}P
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between py-1 cursor-pointer">
            <span className="text-sm text-emerald-100">Fill empty seats with bots</span>
            <input
              type="checkbox"
              checked={room.settings.aiFill}
              onChange={(e) => updateSettings({ ...room.settings, aiFill: e.target.checked })}
              className="accent-amber-500 w-5 h-5"
            />
          </label>
        </div>
      )}

      {startError && (
        <div className="rounded-xl bg-red-950/70 border border-red-500/40 text-red-200 text-sm px-3 py-2">{startError}</div>
      )}

      <div className="flex gap-2">
        <button type="button" onClick={onLeave} className="flex-1 h-12 rounded-xl bg-black/30 border border-white/10 text-emerald-100 font-semibold text-sm">
          Leave room
        </button>
        {isHost ? (
          <button
            type="button"
            onClick={doStart}
            disabled={!readyToStart}
            className="flex-1 h-12 rounded-xl bg-amber-500 text-emerald-950 font-bold text-sm disabled:opacity-40 shadow-lg active:bg-amber-400"
          >
            {readyToStart ? 'Start game' : `Waiting (${humans.length}/${room.settings.playerCount})`}
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleReady}
            className={cn(
              'flex-1 h-12 rounded-xl font-bold text-sm border',
              me?.ready ? 'bg-emerald-600 border-emerald-400 text-white' : 'bg-black/30 border-white/15 text-emerald-100',
            )}
          >
            {me?.ready ? 'Ready ✓' : 'Ready up'}
          </button>
        )}
      </div>
    </div>
  )
}
