'use client'

/**
 * CHIKICHA — player avatars, no emojis.
 *
 * Avatars are designed chips: a suit glyph or a Lucide icon on a colored
 * disc. The profile store persists a token string; unknown/legacy values
 * (e.g. old emoji avatars) gracefully fall back to the player's initials.
 */

import { Crown, Star, Flame, Zap, Moon, Leaf, Ghost, Rocket, Anchor, Eye } from 'lucide-react'
import { cn } from '@/lib/utils'

export type AvatarToken =
  | 'spade' | 'heart' | 'diamond' | 'club'
  | 'crown' | 'star' | 'flame' | 'bolt'
  | 'moon' | 'leaf' | 'ghost' | 'rocket' | 'anchor' | 'eye'

interface AvatarSpec {
  bg: string
  fg: string
  kind: 'suit' | 'icon'
  suit?: string
  Icon?: React.ComponentType<{ className?: string; strokeWidth?: number | string }>
}

const SPECS: Record<AvatarToken, AvatarSpec> = {
  spade:   { bg: 'linear-gradient(145deg,#334155,#0f172a)', fg: '#e2e8f0', kind: 'suit', suit: '♠' },
  heart:   { bg: 'linear-gradient(145deg,#f43f5e,#881337)', fg: '#ffe4e6', kind: 'suit', suit: '♥' },
  diamond: { bg: 'linear-gradient(145deg,#f59e0b,#92400e)', fg: '#fffbeb', kind: 'suit', suit: '♦' },
  club:    { bg: 'linear-gradient(145deg,#22c55e,#14532d)', fg: '#dcfce7', kind: 'suit', suit: '♣' },
  crown:   { bg: 'linear-gradient(145deg,#d4a53c,#7c5a10)', fg: '#fef9c3', kind: 'icon', Icon: Crown },
  star:    { bg: 'linear-gradient(145deg,#38bdf8,#0369a1)', fg: '#e0f2fe', kind: 'icon', Icon: Star },
  flame:   { bg: 'linear-gradient(145deg,#fb923c,#c2410c)', fg: '#fff7ed', kind: 'icon', Icon: Flame },
  bolt:    { bg: 'linear-gradient(145deg,#a78bfa,#5b21b6)', fg: '#f3e8ff', kind: 'icon', Icon: Zap },
  moon:    { bg: 'linear-gradient(145deg,#818cf8,#3730a3)', fg: '#eef2ff', kind: 'icon', Icon: Moon },
  leaf:    { bg: 'linear-gradient(145deg,#34d399,#065f46)', fg: '#ecfdf5', kind: 'icon', Icon: Leaf },
  ghost:   { bg: 'linear-gradient(145deg,#94a3b8,#1e293b)', fg: '#f1f5f9', kind: 'icon', Icon: Ghost },
  rocket:  { bg: 'linear-gradient(145deg,#f472b6,#9d174d)', fg: '#fce7f3', kind: 'icon', Icon: Rocket },
  anchor:  { bg: 'linear-gradient(145deg,#2dd4bf,#115e59)', fg: '#f0fdfa', kind: 'icon', Icon: Anchor },
  eye:     { bg: 'linear-gradient(145deg,#e879f9,#701a75)', fg: '#fdf4ff', kind: 'icon', Icon: Eye },
}

export const AVATAR_CHOICES: AvatarToken[] = [
  'spade', 'heart', 'diamond', 'club',
  'crown', 'star', 'flame', 'bolt',
  'moon', 'leaf', 'ghost', 'rocket', 'anchor', 'eye',
]

const AI_AVATAR_POOL: AvatarToken[] = ['crown', 'star', 'flame', 'bolt', 'moon', 'leaf', 'ghost', 'rocket', 'anchor', 'eye']

/** Pick distinct avatar tokens for bots. */
export function pickAiAvatars(count: number): AvatarToken[] {
  const pool = [...AI_AVATAR_POOL]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, Math.max(0, count))
}

export function isAvatarToken(v: unknown): v is AvatarToken {
  return typeof v === 'string' && v in SPECS
}

const SIZES = {
  xs: 'w-6 h-6 text-[11px] rounded-md',
  sm: 'w-8 h-8 text-sm rounded-lg',
  md: 'w-10 h-10 text-lg rounded-xl',
  lg: 'w-12 h-12 text-xl rounded-xl',
} as const

export function AvatarView({
  token,
  name,
  size = 'md',
  className,
}: {
  token: string
  /** Used for the initials fallback (legacy/unknown tokens). */
  name?: string
  size?: keyof typeof SIZES
  className?: string
}) {
  const spec = isAvatarToken(token) ? SPECS[token] : null
  const initials = (name ?? '?').trim().slice(0, 2).toUpperCase() || '?'
  return (
    <span
      className={cn('inline-flex items-center justify-center shrink-0 shadow-sm', SIZES[size], className)}
      style={{ background: spec?.bg ?? 'linear-gradient(145deg,#57534e,#292524)', color: spec?.fg ?? '#fafaf9' }}
      aria-hidden
    >
      {spec?.kind === 'suit' && <span className="leading-none">{spec.suit}</span>}
      {spec?.kind === 'icon' && spec.Icon && <spec.Icon className="w-[62%] h-[62%]" strokeWidth={2.2} />}
      {!spec && <span className="font-bold leading-none">{initials}</span>}
    </span>
  )
}
