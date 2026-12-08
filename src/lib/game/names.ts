/**
 * CHIKICHA — random opponent naming.
 *
 * A pool of Filipino-flavored names; every game draws a fresh, distinct set
 * so the table feels alive instead of always facing the same bots.
 */

const AI_NAME_POOL = [
  'Amihan', 'Buhawi', 'Dagitab', 'Sinag', 'Tala', 'Bagwis',
  'Sigwa', 'Alab', 'Irog', 'Habagat', 'Bulan', 'Kapok',
  'Liwayway', 'Hiraya', 'Kalasag', 'Marahuyo', 'Luntian', 'Araw',
]

/** Shuffle a copy (Fisher–Yates) and take the first `count` names. */
export function pickAiNames(count: number): string[] {
  const pool = [...AI_NAME_POOL]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, Math.max(0, count))
}
