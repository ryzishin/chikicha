'use client'

/**
 * CHIKICHA — offline multiplayer (WLAN hotspot) screens.
 *
 * Every player has the Chikicha PWA installed. The host turns on a phone
 * hotspot, everyone joins that Wi-Fi, and the lobby runs entirely over the
 * LAN via WebRTC — the invite/reply exchange happens by QR or copy-paste.
 */

import { useEffect, useState } from 'react'
import { useLanGame, LanLobby as LanLobbyData } from '@/lib/store/lanGame'
import { useProfile } from '@/lib/store/profile'
import { playSound } from '@/lib/fx'
import { cn } from '@/lib/utils'
import { QrImage } from './lan/QrImage'
import { QrScanner } from './lan/QrScanner'

function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => false)
  }
  return Promise.resolve(false)
}

function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-2xl bg-black/30 border border-white/10 p-4', className)}>
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Entry: host or join
// ---------------------------------------------------------------------------

export function LanEntry({ onBack }: { onBack: () => void }) {
  const role = useLanGame((s) => s.role)
  const answerCode = useLanGame((s) => s.answerCode)
  const status = useLanGame((s) => s.status)
  const error = useLanGame((s) => s.error)
  const connecting = useLanGame((s) => s.connecting)
  const hostLobby = useLanGame((s) => s.hostLobby)
  const joinWithInvite = useLanGame((s) => s.joinWithInvite)
  const leave = useLanGame((s) => s.leave)
  const dismissError = useLanGame((s) => s.dismissError)
  const nickname = useProfile((s) => s.nickname)

  const [mode, setMode] = useState<'pick' | 'host-setup' | 'join'>('pick')
  const [playerCount, setPlayerCount] = useState<2 | 3 | 4>(4)
  const [aiFill, setAiFill] = useState(true)
  const [invite, setInvite] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)
  const [scan, setScan] = useState<'invite' | null>(null)

  // A guest that has produced their reply waits on this screen until the
  // host's lobby arrives.
  if (role === 'guest' && (status === 'joining' || (answerCode && !useLanGame.getState().lobby))) {
    return <GuestAnswerPanel onBack={() => { leave(); onBack() }} />
  }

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

  const err = localError ?? error

  const doHost = () => {
    hostLobby({ playerCount, aiFill })
    playSound('deal', useProfile.getState().settings.sound)
  }

  const doJoin = async (code?: string) => {
    const value = (code ?? invite).trim()
    if (!value) {
      setLocalError('Paste the host invite or scan their QR code.')
      return
    }
    setLocalError(null)
    dismissError()
    const r = await joinWithInvite(value)
    if (!r.ok) setLocalError(r.reason ?? 'Could not use that invite.')
  }

  return (
    <div className="space-y-4 pb-6">
      <Panel className="space-y-1.5">
        <div className="text-sm font-semibold text-emerald-50">No internet needed</div>
        <ol className="text-[11px] text-emerald-200/75 leading-relaxed list-decimal pl-4 space-y-0.5">
          <li>Install Chikicha on every phone (menu → <b>Install app</b>, done once while online).</li>
          <li>The host turns on their <b>WLAN hotspot</b>; everyone joins that Wi-Fi.</li>
          <li>The host creates the lobby and invites each player with a QR scan.</li>
        </ol>
      </Panel>

      {err && (
        <div className="rounded-xl bg-red-950/70 border border-red-500/40 text-red-200 text-sm px-3 py-2 flex justify-between gap-2">
          <span>{err}</span>
          <button type="button" onClick={() => { setLocalError(null); dismissError() }} aria-label="Dismiss">×</button>
        </div>
      )}

      {mode === 'pick' && (
        <>
          <button
            type="button"
            onClick={() => setMode('host-setup')}
            className="w-full rounded-2xl px-5 py-4 text-left bg-amber-500 border border-amber-300 text-emerald-950 active:scale-[0.98] transition-transform"
          >
            <div className="font-bold">Host a lobby</div>
            <div className="text-xs text-emerald-950/70">You run the table on your device (hotspot)</div>
          </button>
          <button
            type="button"
            onClick={() => setMode('join')}
            className="w-full rounded-2xl px-5 py-4 text-left bg-black/30 border border-white/10 text-emerald-50 active:scale-[0.98] transition-transform"
          >
            <div className="font-bold">Join a lobby</div>
            <div className="text-xs text-emerald-200/60">Scan or paste the host&apos;s invite</div>
          </button>
          <p className="text-[11px] text-emerald-200/55 leading-relaxed px-1">
            Dropped mid-game? Ask the host for a fresh re-invite — your seat is held
            under your nickname, and strangers get told the game already started.
          </p>
          <button type="button" onClick={onBack} className="w-full h-11 rounded-xl bg-black/30 border border-white/10 text-emerald-100 font-semibold text-sm">
            Back
          </button>
        </>
      )}

      {mode === 'host-setup' && (
        <div className="space-y-3">
          <Panel className="space-y-3">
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
          </Panel>
          <div className="flex gap-2">
            <button type="button" onClick={() => setMode('pick')} className="flex-1 h-11 rounded-xl bg-black/30 border border-white/10 text-emerald-100 font-semibold text-sm">Back</button>
            <button type="button" onClick={doHost} className="flex-1 h-11 rounded-xl bg-amber-500 text-emerald-950 font-bold text-sm">
              Open lobby
            </button>
          </div>
        </div>
      )}

      {mode === 'join' && (
        <div className="space-y-3">
          <Panel>
            <label htmlFor="lan-invite" className="text-xs text-emerald-200/70 block mb-1.5">Host invite code</label>
            <textarea
              id="lan-invite"
              value={invite}
              onChange={(e) => setInvite(e.target.value)}
              placeholder="Paste the CHK… invite code here"
              rows={4}
              className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-[11px] text-emerald-50 font-mono break-all outline-none focus:border-amber-400/60 resize-none"
            />
            <button
              type="button"
              onClick={() => setScan('invite')}
              className="mt-2 w-full h-10 rounded-xl bg-black/40 border border-white/15 text-emerald-100 text-sm font-semibold"
            >
              Scan the host&apos;s QR instead
            </button>
          </Panel>
          <div className="flex gap-2">
            <button type="button" onClick={() => setMode('pick')} className="flex-1 h-11 rounded-xl bg-black/30 border border-white/10 text-emerald-100 font-semibold text-sm">Back</button>
            <button type="button" disabled={connecting} onClick={() => doJoin()} className="flex-1 h-11 rounded-xl bg-amber-500 text-emerald-950 font-bold text-sm disabled:opacity-50">
              {connecting ? 'Connecting…' : 'Join lobby'}
            </button>
          </div>
        </div>
      )}

      {scan === 'invite' && (
        <QrScanner
          label="Scan host invite"
          onClose={() => setScan(null)}
          onResult={(text) => {
            setScan(null)
            void doJoin(text)
          }}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Guest: show the reply code back to the host
// ---------------------------------------------------------------------------

function GuestAnswerPanel({ onBack }: { onBack: () => void }) {
  const answerCode = useLanGame((s) => s.answerCode)
  const [copied, setCopied] = useState(false)
  const [showText, setShowText] = useState(false)

  return (
    <div className="space-y-4 pb-6">
      <Panel className="text-center space-y-3">
        <div className="text-sm font-semibold text-emerald-50">Show this to your host</div>
        <p className="text-[11px] text-emerald-200/70 leading-relaxed">
          The host taps <b>Scan player reply</b> and points their camera at this code.
        </p>
        {answerCode && <QrImage text={answerCode} size={260} className="mx-auto rounded-lg" />}
        <button
          type="button"
          onClick={async () => {
            if (!answerCode) return
            const ok = await copyText(answerCode)
            setCopied(ok)
            setTimeout(() => setCopied(false), 1500)
          }}
          className="w-full h-10 rounded-xl bg-black/40 border border-white/15 text-emerald-100 text-sm font-semibold"
        >
          {copied ? 'Copied ✓' : 'Copy reply code (same-device testing)'}
        </button>
        <button
          type="button"
          onClick={() => setShowText((v) => !v)}
          className="text-[11px] text-emerald-200/60 underline underline-offset-4"
        >
          {showText ? 'Hide code text' : 'Show code text'}
        </button>
        {showText && answerCode && (
          <textarea
            readOnly
            value={answerCode}
            rows={4}
            className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-[10px] text-emerald-50 font-mono break-all resize-none"
          />
        )}
      </Panel>
      <Panel className="flex items-center justify-center gap-2">
        <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
        <span className="text-xs text-emerald-200/80">Waiting for the host to accept you…</span>
      </Panel>
      <button type="button" onClick={onBack} className="w-full h-11 rounded-xl bg-black/30 border border-white/10 text-emerald-100 font-semibold text-sm">
        Cancel
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Lobby (host and guest)
// ---------------------------------------------------------------------------

export function LanLobby({ myId, onLeave }: { myId: string | null; onLeave: () => void }) {
  const lobby = useLanGame((s) => s.lobby)
  const role = useLanGame((s) => s.role)
  const inviteCode = useLanGame((s) => s.inviteCode)
  const createInvite = useLanGame((s) => s.createInvite)
  const acceptAnswer = useLanGame((s) => s.acceptAnswer)
  const updateSettings = useLanGame((s) => s.updateSettings)
  const startGame = useLanGame((s) => s.startGame)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!lobby) return null
  const isHost = role === 'host'
  const humans = lobby.players.filter((p) => !p.isAI).length
  const canStart = isHost && (lobby.settings.aiFill || lobby.players.length >= lobby.settings.playerCount)

  const openInvite = async () => {
    setBusy(true)
    const r = await createInvite()
    setBusy(false)
    if (r.ok) setInviteOpen(true)
    else setStartError(r.reason ?? 'Could not create an invite.')
  }

  const doStart = () => {
    const r = startGame()
    if (!r.ok) setStartError(r.reason ?? 'Cannot start.')
    else {
      setStartError(null)
      playSound('deal', useProfile.getState().settings.sound)
    }
  }

  return (
    <div className="w-full max-w-md mx-auto px-4 py-5 space-y-4">
      <Panel className="text-center">
        <div className="text-xs text-emerald-200/70">OFFLINE LOBBY — WLAN HOTSPOT</div>
        <div className="text-amber-400 font-bold mt-1">{humans}/{lobby.settings.playerCount} players connected</div>
        <div className="text-[10px] text-emerald-200/50 mt-0.5">no internet used · direct device-to-device play</div>
      </Panel>

      <Panel>
        <h3 className="text-emerald-100 font-semibold text-sm mb-2">Players</h3>
        <ul className="space-y-1.5">
          {lobby.players.map((p) => (
            <li key={p.id} className="flex items-center justify-between rounded-lg bg-black/30 px-3 py-2">
              <span className="flex items-center gap-2 text-sm text-emerald-50">
                <span aria-hidden>{p.avatar}</span>
                {p.name}
                {p.isHost && <span className="text-[10px] text-amber-400 font-bold">HOST</span>}
                {p.id === myId && <span className="text-[10px] text-emerald-300 font-bold">YOU</span>}
              </span>
              <span className={cn('text-[11px] font-semibold', p.connected ? 'text-emerald-400' : 'text-red-400')}>
                {p.connected ? 'CONNECTED' : 'OFFLINE'}
              </span>
            </li>
          ))}
          {Array.from({ length: Math.max(0, lobby.settings.playerCount - lobby.players.length) }).map((_, i) => (
            <li key={`empty-${i}`} className="rounded-lg bg-black/20 border border-dashed border-white/10 px-3 py-2 text-sm text-emerald-200/40 text-center">
              open seat…
            </li>
          ))}
        </ul>
      </Panel>

      {isHost && (
        <Panel className="space-y-2">
          <h3 className="text-emerald-100 font-semibold text-sm">Table settings</h3>
          <div className="grid grid-cols-3 gap-1.5">
            {([2, 3, 4] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => updateSettings({ playerCount: c })}
                className={cn(
                  'h-10 rounded-lg text-xs font-bold border',
                  lobby.settings.playerCount === c ? 'border-amber-400 bg-amber-500/15 text-amber-300' : 'border-white/10 bg-black/40 text-emerald-200/70',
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
              checked={lobby.settings.aiFill}
              onChange={(e) => updateSettings({ aiFill: e.target.checked })}
              className="accent-amber-500 w-5 h-5"
            />
          </label>
        </Panel>
      )}

      {startError && (
        <div className="rounded-xl bg-red-950/70 border border-red-500/40 text-red-200 text-sm px-3 py-2">{startError}</div>
      )}

      <div className="flex gap-2">
        <button type="button" onClick={onLeave} className="flex-1 h-12 rounded-xl bg-black/30 border border-white/10 text-emerald-100 font-semibold text-sm">
          Leave
        </button>
        {isHost && (
          <button
            type="button"
            onClick={openInvite}
            disabled={busy}
            className="flex-1 h-12 rounded-xl bg-black/40 border border-amber-500/50 text-amber-300 font-bold text-sm disabled:opacity-40"
          >
            {busy ? 'Preparing…' : 'Invite a player'}
          </button>
        )}
        {isHost && (
          <button
            type="button"
            onClick={doStart}
            disabled={!canStart}
            className="flex-1 h-12 rounded-xl bg-amber-500 text-emerald-950 font-bold text-sm disabled:opacity-40 shadow-lg active:bg-amber-400"
          >
            {canStart ? 'Start game' : 'Waiting…'}
          </button>
        )}
      </div>

      {isHost && inviteOpen && inviteCode && (
        <HostInviteModal onClose={() => setInviteOpen(false)} />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Host invite modal: show invite QR + collect the player's reply.
// Also used mid-game for reconnecting a dropped player.
// ---------------------------------------------------------------------------

export function HostInviteModal({
  onClose,
  awaitingReconnectIds = [],
}: {
  onClose: () => void
  /** Seat ids the host is waiting to see back online (mid-game rejoin). */
  awaitingReconnectIds?: string[]
}) {
  const inviteCode = useLanGame((s) => s.inviteCode)
  const lobby = useLanGame((s) => s.lobby)
  const acceptAnswer = useLanGame((s) => s.acceptAnswer)
  const createInvite = useLanGame((s) => s.createInvite)
  const [paste, setPaste] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [scan, setScan] = useState(false)
  const [copied, setCopied] = useState(false)

  const reconnecting = awaitingReconnectIds.length > 0

  // Success = a previously-offline seat came back (rejoin) or the lobby grew
  // (fresh player).
  const playersNow = lobby?.players.length ?? 1
  const connectedNow = lobby?.players.filter((p) => !p.isAI && p.connected).length ?? 0
  const [initialPlayers] = useState(playersNow)
  const [initialConnected] = useState(connectedNow)
  const reconnected =
    (awaitingReconnectIds.length > 0 &&
      (lobby?.players.some((p) => awaitingReconnectIds.includes(p.id) && p.connected) ?? false)) ||
    (awaitingReconnectIds.length === 0 && (playersNow > initialPlayers || connectedNow > initialConnected))

  const accept = async (code: string) => {
    setError(null)
    const r = await acceptAnswer(code)
    if (!r.ok) setError(r.reason ?? 'Could not accept that reply.')
  }

  const regenerate = async () => {
    setError(null)
    const r = await createInvite()
    if (!r.ok) setError(r.reason ?? 'Could not create a new invite.')
  }

  return (
    <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-sm rounded-2xl bg-[#0a2f23] border border-amber-500/40 p-4 shadow-2xl space-y-3 my-auto">
        <div className="flex items-center justify-between">
          <h3 className="text-amber-400 font-bold text-sm tracking-wide">INVITE A PLAYER</h3>
          <button type="button" onClick={onClose} className="text-emerald-200/80 text-sm px-2 py-1">Done</button>
        </div>

        {reconnected ? (
          <div className="space-y-2 text-center py-2">
            <div className="text-emerald-300 font-bold">Player connected ✓</div>
            <p className="text-[11px] text-emerald-200/70">
              {reconnecting ? 'They are back in the game.' : 'They are in the lobby now.'}
            </p>
            <button type="button" onClick={onClose} className="w-full h-10 rounded-xl bg-amber-500 text-emerald-950 font-bold text-sm">
              Back to the table
            </button>
          </div>
        ) : (
          <>
            <div className="text-center space-y-2">
              <div className="text-xs text-emerald-200/80 font-semibold">
                {reconnecting ? '1 · Dropped player scans this re-invite' : '1 · Player scans this invite'}
              </div>
              {inviteCode && <QrImage text={inviteCode} size={230} className="mx-auto rounded-lg" />}
              <button
                type="button"
                onClick={async () => {
                  if (!inviteCode) return
                  const ok = await copyText(inviteCode)
                  setCopied(ok)
                  setTimeout(() => setCopied(false), 1500)
                }}
                className="w-full h-9 rounded-lg bg-black/40 border border-white/15 text-emerald-100 text-xs font-semibold"
              >
                {copied ? 'Copied ✓' : 'Copy invite code (same-device testing)'}
              </button>
            </div>

            <div className="space-y-2 border-t border-white/10 pt-3">
              <div className="text-xs text-emerald-200/80 font-semibold text-center">
                2 · Get the player's reply
              </div>
              <button
                type="button"
                onClick={() => setScan(true)}
                className="w-full h-11 rounded-xl bg-amber-500 text-emerald-950 font-bold text-sm"
              >
                Scan player reply
              </button>
              <textarea
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                placeholder="…or paste the reply code here"
                rows={3}
                className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-[11px] text-emerald-50 font-mono break-all outline-none focus:border-amber-400/60 resize-none"
              />
              <button
                type="button"
                disabled={paste.trim().length === 0}
                onClick={() => accept(paste)}
                className="w-full h-10 rounded-xl bg-black/40 border border-white/15 text-emerald-100 text-sm font-semibold disabled:opacity-40"
              >
                Accept pasted reply
              </button>
              <button type="button" onClick={regenerate} className="text-[11px] text-emerald-200/60 underline underline-offset-4">
                Start a fresh invite
              </button>
            </div>

            {error && (
              <div className="rounded-xl bg-red-950/70 border border-red-500/40 text-red-200 text-xs px-3 py-2">{error}</div>
            )}
          </>
        )}
      </div>

      {scan && inviteCode !== undefined && (
        <QrScanner
          label="Scan player reply"
          onClose={() => setScan(false)}
          onResult={(text) => {
            setScan(false)
            void accept(text)
          }}
        />
      )}
    </div>
  )
}
