/**
 * CHIKICHA — table themes.
 *
 * The felt stays default emerald, but players can pick other elegant,
 * casino-inspired looks. Tokens are plain CSS values used as inline styles
 * so every screen (menu, lobby, table) shares one source of truth.
 */

export type TableThemeId = 'emerald' | 'noir' | 'maroon' | 'sapphire'

export interface TableTheme {
  id: TableThemeId
  label: string
  /** Base page/felt color. */
  base: string
  /** Inner radial glow (center of the felt). */
  glow: string
  /** Outer vignette color. */
  deep: string
  /** Small preview swatch for the settings picker. */
  swatch: string
}

export const TABLE_THEMES: Record<TableThemeId, TableTheme> = {
  emerald: {
    id: 'emerald',
    label: 'Emerald Felt',
    base: '#0b3d2e',
    glow: 'rgba(16,110,74,0.55)',
    deep: 'rgba(3,40,28,1)',
    swatch: 'linear-gradient(145deg,#14b8a6,#0b3d2e)',
  },
  noir: {
    id: 'noir',
    label: 'Casino Noir',
    base: '#121214',
    glow: 'rgba(202,163,74,0.22)',
    deep: 'rgba(0,0,0,1)',
    swatch: 'linear-gradient(145deg,#3f3f46,#09090b)',
  },
  maroon: {
    id: 'maroon',
    label: 'Maroon Lounge',
    base: '#3f0d12',
    glow: 'rgba(190,40,55,0.45)',
    deep: 'rgba(20,4,6,1)',
    swatch: 'linear-gradient(145deg,#b91c1c,#3f0d12)',
  },
  sapphire: {
    id: 'sapphire',
    label: 'Sapphire Suite',
    base: '#0a1c3a',
    glow: 'rgba(48,92,200,0.42)',
    deep: 'rgba(2,8,24,1)',
    swatch: 'linear-gradient(145deg,#3b82f6,#0a1c3a)',
  },
}

export const TABLE_THEME_IDS: TableThemeId[] = ['emerald', 'noir', 'maroon', 'sapphire']

export function isTableThemeId(v: unknown): v is TableThemeId {
  return typeof v === 'string' && v in TABLE_THEMES
}

export function tableTheme(id: TableThemeId): TableTheme {
  return TABLE_THEMES[id] ?? TABLE_THEMES.emerald
}

/** Radial vignette layer shared by every screen. */
export function themeVignette(theme: TableTheme, opacity = 0.3): string {
  return `radial-gradient(ellipse at center, ${theme.glow} 0%, ${theme.base} 68%, ${theme.deep} 100%)`
}
