'use client'

/**
 * CHIKICHA — application shell. Routes between the menu, the online lobby,
 * the offline (hotspot) lobby and the game table; builds the normalized table
 * model for local, online and LAN games.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { MenuScreen, MenuView } from './MenuScreen'
import { GameTable } from './GameTable'
import { LobbyScreen, OnlineEntry } from './LobbyScreen'
import { LanEntry, LanLobby, HostInviteModal } from './LanScreens'
import { TableModel } from './TableModel'
import { useLocalGame } from '@/lib/store/localGame'
import { useOnlineGame } from '@/lib/store/onlineGame'
import { useLanGame } from '@/lib/store/lanGame'
import { useProfile } from '@/lib/store/profile'
import { usePwaRegister } from '@/components/game/PwaBits'
import { tableTheme, themeVignette } from '@/lib/game/tableThemes'
import { GameState } from '@/lib/game/types'

// ---------------------------------------------------------------------------
// Model builders
// ---------------------------------------------------------------------------

function modelFromLocal(state: GameState): TableModel {
  const meId = 'me'
  const me = state.players.find((p) => p.id === meId)
  return {
    seats: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      cardCount: p.hand.length,
      placement: p.placement,
      isAI: p.isAI,
      connected: true,
      passed: state.passedSinceLastPlay.has(p.id),
      isTurn: state.turnPlayerId === p.id && p.placement === null,
      isMe: p.id === meId,
    })),
    myId: meId,
    myHand: me ? [...me.hand] : [],
    turnPlayerId: state.turnPlayerId,
    activeCombo: state.activeCombo,
    activeOwnerId: state.activeOwnerId,
    activeOwnerName: state.activeOwnerId
      ? state.players.find((p) => p.id === state.activeOwnerId)?.name ?? ''
      : '',
    phase: state.phase,
    events: state.events,
    roundNumber: state.roundNumber,
    gameNumber: state.gameNumber,
    placements: state.placements,
    openingThreeDiamonds: state.openingThreeDiamonds,
    canAct: state.phase === 'awaiting_move' && state.turnPlayerId === meId && (me?.placement ?? null) === null,
  }
}

function modelFromProjection(proj: NonNullable<ReturnType<typeof useOnlineGame.getState>['projection']>): TableModel {
  return {
    seats: proj.players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      cardCount: p.cardCount,
      placement: p.placement,
      isAI: p.isAI,
      connected: p.connected,
      passed: proj.passedSinceLastPlay.includes(p.id),
      isTurn: proj.turnPlayerId === p.id && p.placement === null,
      isMe: p.id === proj.myPlayerId,
    })),
    myId: proj.myPlayerId,
    myHand: proj.myHand,
    turnPlayerId: proj.turnPlayerId,
    activeCombo: proj.activeCombo,
    activeOwnerId: proj.activeOwnerId,
    activeOwnerName: proj.activeOwnerName ?? '',
    phase: proj.phase,
    events: proj.events,
    roundNumber: proj.roundNumber,
    gameNumber: proj.gameNumber,
    placements: proj.placements,
    openingThreeDiamonds: proj.openingThreeDiamonds,
    canAct: proj.phase === 'awaiting_move' && proj.turnPlayerId === proj.myPlayerId,
  }
}

/** Shared themed backdrop so every screen picks up the chosen felt. */
function Backdrop({ children }: { children: React.ReactNode }) {
  const theme = tableTheme(useProfile((s) => s.settings.tableTheme))
  return (
    <div className="fixed inset-0 overflow-y-auto" style={{ background: theme.base }}>
      <div className="pointer-events-none fixed inset-0 opacity-40" style={{ background: themeVignette(theme, 1) }} />
      <div className="relative z-10">{children}</div>
    </div>
  )
}

function TopBar({ right }: { right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between px-4 pt-3">
      <div className="text-amber-400 font-bold tracking-[0.3em] text-sm">CHIKICHA</div>
      <div className="flex items-center gap-1.5">{right}</div>
    </div>
  )
}

// ---------------------------------------------------------------------------

export function ChikichaApp() {
  const [view, setView] = useState<MenuView>('main')
  usePwaRegister()

  const local = useLocalGame()
  const online = useOnlineGame()
  const lan = useLanGame()
  const recordGame = useProfile((s) => s.recordGame)

  // Record online results exactly once per game.
  const recordedOnlineGame = useRef<number>(-1)
  const recordedLanGame = useRef<number>(-1)

  const recordFromProjection = (
    proj: ReturnType<typeof useOnlineGame.getState>['projection'],
    key: 'online' | 'local',
    marker: React.MutableRefObject<number>,
  ) => {
    if (!proj) {
      marker.current = -1
      return
    }
    if (proj.phase === 'game_over' && marker.current !== proj.gameNumber) {
      marker.current = proj.gameNumber
      const me = proj.players.find((p) => p.id === proj.myPlayerId)
      if (me && me.placement !== null) {
        const myName = me.name
        const roundsWon = proj.events.filter((e) => (e.kind === 'round' || e.kind === 'instant') && e.text.startsWith(`${myName} won`)).length
        const brilliant = proj.events.filter((e) => e.isBrilliant === true && e.playerName === myName).length
        const special = proj.events.filter((e) => e.kind === 'special' && e.playerName === myName).length
        recordGame({
          placement: me.placement,
          playerCount: proj.players.length,
          roundsWon, brilliant, special,
          mode: key,
        })
      }
    }
  }

  useEffect(() => {
    recordFromProjection(online.projection, 'online', recordedOnlineGame)
  }, [online.projection, recordGame])

  useEffect(() => {
    recordFromProjection(lan.projection, 'local', recordedLanGame)
  }, [lan.projection, recordGame])

  // Auto-dismiss server rejections; the toast renders straight from the store.
  useEffect(() => {
    if (!online.error) return
    const t = setTimeout(() => online.dismissError(), 3200)
    return () => clearTimeout(t)
  }, [online.error, online.dismissError])

  // Auto-dismiss LAN errors.
  useEffect(() => {
    if (!lan.error) return
    const t = setTimeout(() => lan.dismissError(), 4200)
    return () => clearTimeout(t)
  }, [lan.error, lan.dismissError])

  // Ensure the socket exists as soon as the online entry screen is shown.
  useEffect(() => {
    if (view === 'online') online.ensureSocket()
  }, [view, online.ensureSocket])

  // Returning players reconnect automatically: when a session id is stored,
  // connect on mount and the server re-attaches the seat (room or live game).
  useEffect(() => {
    if (typeof window !== 'undefined' && localStorage.getItem('chikicha-session-id')) {
      online.ensureSocket()
    }
  }, [online.ensureSocket])

  // ----- Derived views ------------------------------------------------------
  const inLocalGame = local.mode !== null && local.state !== null
  const inOnlineGame = online.projection !== null
  const inLanGame = lan.projection !== null && lan.role !== null
  const inLanLobby = lan.role !== null && lan.lobby !== null && !inLanGame
  const inLanAnswer = lan.role === 'guest' && lan.answerCode !== null && !inLanLobby && !inLanGame
  const inOnlineLobby = online.room !== null && !inOnlineGame && online.status !== 'closed'

  const showMenu = !inLocalGame && !inOnlineGame && !inLanGame && !inLanLobby && !inLanAnswer && !inOnlineLobby && view !== 'online' && view !== 'lan'
  const showOnlineEntry = !inLocalGame && !inOnlineGame && !inLanGame && !inLanLobby && !inLanAnswer && !inOnlineLobby && view === 'online'
  const showLanEntry = !inLocalGame && !inOnlineGame && !inLanGame && !inLanLobby && !inLanAnswer && view === 'lan'

  const localModel = useMemo(
    () => (local.state && local.mode ? modelFromLocal(local.state) : null),
    [local.state, local.mode],
  )
  const onlineModel = useMemo(
    () => (online.projection ? modelFromProjection(online.projection) : null),
    [online.projection],
  )
  const lanModel = useMemo(
    () => (lan.projection ? modelFromProjection(lan.projection) : null),
    [lan.projection],
  )

  // LAN re-invite modal (mid-game reconnect of a dropped player).
  const [lanInviteOpen, setLanInviteOpen] = useState(false)
  const lanOfflineSeatIds = useMemo(
    () => (lan.lobby?.players ?? []).filter((p) => !p.isAI && !p.connected).map((p) => p.id),
    [lan.lobby],
  )

  // ----- Render -------------------------------------------------------------
  if (inLocalGame && localModel && local.mode && local.state) {
    return (
      <GameTable
        key={`local-${local.tableEpoch}`}
        model={localModel}
        mode="ai"
        onPlay={(cards) => local.playCards(cards)}
        onPass={() => local.pass()}
        onRematch={() => local.nextGame()}
        onLeave={() => {
          local.quit()
          setView('main')
        }}
      />
    )
  }

  if (inLanGame && lanModel) {
    return (
      <Backdrop>
        <GameTable
          key={`lan-${lanModel.gameNumber}`}
          model={lanModel}
          mode="lan"
          connected={lan.role === 'host' || lan.status === 'game'}
          isHost={lan.role === 'host'}
          onPlay={(cards) => lan.playCards(cards)}
          onPass={() => lan.pass()}
          onRematch={() => lan.rematch()}
          onInvite={() => { void lan.createInvite(); setLanInviteOpen(true) }}
          onLeave={() => {
            lan.leave()
            setView('main')
          }}
        />
        {lanInviteOpen && lan.role === 'host' && (
          <HostInviteModal
            awaitingReconnectIds={lanOfflineSeatIds}
            onClose={() => setLanInviteOpen(false)}
          />
        )}
        {lan.error && (
          <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-xl bg-red-950/95 border border-red-500/60 text-red-100 text-sm font-medium shadow-xl max-w-[85vw] text-center">
            {lan.error}
          </div>
        )}
      </Backdrop>
    )
  }

  if (inLanLobby && lan.lobby) {
    return (
      <Backdrop>
        <TopBar
          right={
            <>
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span className="text-[10px] text-emerald-200/60">offline · hotspot</span>
            </>
          }
        />
        <LanLobby
          myId={lan.myLanId}
          onLeave={() => {
            lan.leave()
            setView('main')
          }}
        />
      </Backdrop>
    )
  }

  if (inLanAnswer) {
    return (
      <Backdrop>
        <div className="w-full max-w-md mx-auto px-4 pt-5 pb-2">
          <div className="text-amber-400 font-bold tracking-[0.3em] text-sm text-center">CHIKICHA — JOINING</div>
        </div>
        <div className="w-full max-w-md mx-auto px-4">
          <LanEntry onBack={() => setView('main')} />
        </div>
      </Backdrop>
    )
  }

  if (inOnlineGame && onlineModel) {
    return (
      <Backdrop>
        <GameTable
          key={`online-${onlineModel.gameNumber}`}
          model={onlineModel}
          mode="online"
          connected={online.connected}
          isHost={online.room ? online.room.hostId === online.sessionId : false}
          onPlay={(cards) => online.playCards(cards)}
          onPass={() => online.pass()}
          onRematch={() => online.rematch()}
          onLeave={() => {
            online.leaveRoom()
            setView('main')
          }}
        />
        {online.error && (
          <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-xl bg-red-950/95 border border-red-500/60 text-red-100 text-sm font-medium shadow-xl max-w-[85vw] text-center">
            {online.error}
          </div>
        )}
      </Backdrop>
    )
  }

  if (inOnlineLobby && online.room) {
    return (
      <Backdrop>
        <TopBar
          right={
            <>
              <span className={`w-2 h-2 rounded-full ${online.connected ? 'bg-emerald-400' : 'bg-red-500'}`} />
              <span className="text-[10px] text-emerald-200/60">{online.connected ? 'connected' : 'reconnecting…'}</span>
            </>
          }
        />
        <LobbyScreen
          room={online.room}
          mySessionId={online.sessionId}
          onLeave={() => {
            online.leaveRoom()
            setView('main')
          }}
        />
      </Backdrop>
    )
  }

  if (showLanEntry) {
    return (
      <Backdrop>
        <div className="w-full max-w-md mx-auto px-4 pt-5 pb-2">
          <div className="text-amber-400 font-bold tracking-[0.3em] text-sm text-center">CHIKICHA — OFFLINE MULTIPLAYER</div>
        </div>
        <div className="w-full max-w-md mx-auto px-4">
          <LanEntry onBack={() => setView('main')} />
          {lan.error && (
            <div className="mt-3 rounded-xl bg-red-950/70 border border-red-500/40 text-red-200 text-sm px-3 py-2">
              {lan.error}
            </div>
          )}
          <p className="text-[11px] text-emerald-200/45 text-center pb-6 leading-relaxed mt-3">
            Works over a Wi-Fi hotspot with no internet. Install the PWA on every device first
            (menu → Install app), keep everyone on the same network, and trade invite codes by QR.
          </p>
        </div>
      </Backdrop>
    )
  }

  if (showOnlineEntry) {
    return (
      <Backdrop>
        <div className="w-full max-w-md mx-auto px-4 pt-5 pb-2">
          <div className="text-amber-400 font-bold tracking-[0.3em] text-sm text-center">CHIKICHA — ONLINE</div>
        </div>
        <div className="w-full max-w-md mx-auto px-4">
          <OnlineEntry onBack={() => setView('main')} />
          <p className="text-[11px] text-emerald-200/45 text-center pb-6 leading-relaxed">
            Rooms run on the game server. Everyone joins with the same 4-character code —
            works across phones, tablets and laptops with internet access.
          </p>
        </div>
      </Backdrop>
    )
  }

  if (showMenu) {
    return (
      <MenuScreen
        onNavigate={(v) => setView(v)}
        onStartAi={(difficulty, count) => local.startAiGame(difficulty, count)}
      />
    )
  }

  // Fallback (brief connecting states).
  const theme = tableTheme(useProfile.getState().settings.tableTheme)
  return (
    <div className="fixed inset-0 flex items-center justify-center" style={{ background: theme.base }}>
      <div className="text-amber-400 font-bold tracking-[0.3em] animate-pulse">CHIKICHA</div>
    </div>
  )
}
