/**
 * CHIKICHA — player profile, settings and statistics.
 * Persisted in localStorage (small, non-sensitive preferences only).
 */

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DeckStyleId } from '@/lib/game/deckStyles'
import { TableThemeId } from '@/lib/game/tableThemes'

export type SortMode = 'rank_desc' | 'rank_asc' | 'suit'
export type AnimSpeed = 'slow' | 'normal' | 'fast' | 'instant'

export interface Settings {
  sound: boolean
  animationSpeed: AnimSpeed
  reducedMotion: boolean
  haptics: boolean
  sortMode: SortMode
  autoSort: boolean
  /** Card face/back design — 'random' deals a fresh look every game. */
  deckStyle: DeckStyleId
  /** Casino felt theme (emerald by default). */
  tableTheme: TableThemeId
}

export interface PlayerStats {
  gamesPlayed: number
  firstPlaces: number
  secondPlaces: number
  thirdPlaces: number
  lastPlaces: number
  totalRoundsWon: number
  /** Times you outdid an active play — praised as a "Brilliant" (chess-style). */
  brilliantsUsed: number
  /** Four-of-a-kind Specials played (2s included). */
  specialsUsed: number
  aiGames: number
  localGames: number
  onlineGames: number
}

interface ProfileStore {
  nickname: string
  avatar: string
  settings: Settings
  stats: PlayerStats
  setName: (name: string) => void
  setAvatar: (avatar: string) => void
  updateSettings: (patch: Partial<Settings>) => void
  recordGame: (payload: {
    placement: number
    playerCount: number
    roundsWon: number
    brilliant: number
    special: number
    mode: 'ai' | 'local' | 'online'
  }) => void
  resetStats: () => void
}

const defaultStats: PlayerStats = {
  gamesPlayed: 0, firstPlaces: 0, secondPlaces: 0, thirdPlaces: 0, lastPlaces: 0,
  totalRoundsWon: 0, brilliantsUsed: 0, specialsUsed: 0,
  aiGames: 0, localGames: 0, onlineGames: 0,
}

/** Default avatar token (designed chip, not an emoji). */
export const DEFAULT_AVATAR = 'spade'

export const useProfile = create<ProfileStore>()(
  persist(
    (set) => ({
      nickname: '',
      avatar: DEFAULT_AVATAR,
      settings: {
        sound: true,
        animationSpeed: 'normal',
        reducedMotion: false,
        haptics: true,
        sortMode: 'rank_desc',
        autoSort: true,
        deckStyle: 'classic',
        tableTheme: 'emerald',
      },
      stats: { ...defaultStats },
      setName: (nickname) => set({ nickname }),
      setAvatar: (avatar) => set({ avatar }),
      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      recordGame: ({ placement, playerCount, roundsWon, brilliant, special, mode }) =>
        set((s) => {
          const st = { ...s.stats }
          st.gamesPlayed += 1
          if (placement === 1) st.firstPlaces += 1
          else if (placement === 2) st.secondPlaces += 1
          else if (placement === 3 && playerCount >= 3) st.thirdPlaces += 1
          else if (placement === playerCount) st.lastPlaces += 1
          st.totalRoundsWon += roundsWon
          st.brilliantsUsed += brilliant
          st.specialsUsed += special
          if (mode === 'ai') st.aiGames += 1
          else if (mode === 'local') st.localGames += 1
          else st.onlineGames += 1
          return { stats: st }
        }),
      resetStats: () => set({ stats: { ...defaultStats } }),
    }),
    {
      name: 'chikicha-profile-v1',
      // Legacy profiles may hold an emoji avatar or miss the new settings —
      // sanitize once on rehydration.
      onRehydrateStorage: () => (state) => {
        if (!state) return
        if (typeof state.avatar !== 'string' || /\p{Extended_Pictographic}/u.test(state.avatar)) {
          useProfile.setState({ avatar: DEFAULT_AVATAR })
        }
      },
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<ProfileStore>
        return {
          ...current,
          ...p,
          settings: { ...current.settings, ...(p.settings ?? {}) },
          stats: { ...current.stats, ...(p.stats ?? {}) },
        }
      },
    },
  ),
)

export function winRate(stats: PlayerStats): number {
  if (stats.gamesPlayed === 0) return 0
  return Math.round((stats.firstPlaces / stats.gamesPlayed) * 100)
}

export function averagePlacement(stats: PlayerStats): number {
  const total = stats.firstPlaces + stats.secondPlaces + stats.thirdPlaces + stats.lastPlaces
  if (total === 0) return 0
  const sum =
    stats.firstPlaces * 1 + stats.secondPlaces * 2 + stats.thirdPlaces * 3 + stats.lastPlaces * 4
  return Math.round((sum / total) * 10) / 10
}
