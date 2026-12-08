/**
 * CHIKICHA — shared timing helpers.
 *
 * Pure functions, safe to import from the client, the local store and the
 * multiplayer/LAN hosts (no UI or store dependencies). The AI delay helpers
 * deliberately read like a person deciding: a generous base pause plus a
 * random human-like jitter on every move.
 */

export type Speed = 'slow' | 'normal' | 'fast' | 'instant'

function speedFactor(speed: Speed): number {
  if (speed === 'instant') return 0
  if (speed === 'slow') return 1.8
  if (speed === 'fast') return 0.55
  return 1
}

/** Duration of the card dealing animation before a game starts. */
export function dealingDuration(speed: Speed, playerCount: number): number {
  const base = playerCount >= 4 ? 2400 : playerCount === 3 ? 2100 : 1800
  return Math.round(base * speedFactor(speed))
}

/**
 * Delay used between AI moves. Slow and human: a real player looks at the
 * table, thinks, then acts — so the base pause is generous and every move
 * gets a random ±45% jitter so bots never feel metronome-regular.
 */
export function aiDelayFor(speed: Speed): number {
  const base = 1600
  // Even at "instant" AI moves keep a small human-feeling pause.
  const ms = Math.round(base * speedFactor(speed))
  const jitter = 0.75 + Math.random() * 0.7 // 0.75× .. 1.45×
  return Math.max(Math.round(ms * jitter), 400)
}

/** Extra pause after a round is won before the winner leads again. */
export function roundWonPause(speed: Speed): number {
  const base = Math.max(Math.round(1000 * (speedFactor(speed) || 0.4)), 350)
  return Math.round(base * (0.85 + Math.random() * 0.4))
}
