/**
 * CHIKICHA — engine verification suite.
 *
 * Run with: bun run tests/simulate.ts
 *
 * 1. Targeted rule tests (combinations, rank-only comparison, the Baklay
 *    bridge, instant wins, passing/re-entry, finishing).
 * 2. Full-game simulations (AI vs AI) asserting the hard invariants:
 *    card conservation, no illegal moves accepted, correct placements,
 *    session starter = previous winner.
 */

import { detectCombination, canBeatCombo, isInstantWin } from '../src/lib/game/combinations'
import {
  applyMove, beginPlay, createGame, createNextGame, validateMove, legalMoves, projectState,
} from '../src/lib/game/engine'
import { aiMoveForState, chooseAiMove } from '../src/lib/game/ai'
import { buildDeck, dealDeck, mulberry32 } from '../src/lib/game/deck'
import { Card, GameState, Move, PlayerState, Rank, Suit } from '../src/lib/game/types'

let passed = 0
const failures: string[] = []

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`)
    console.error(`FAIL: ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

const C = (rank: Rank, suit: Suit): Card => ({ id: `${rank}${suit}`, rank, suit })

// ---------------------------------------------------------------------------
// 1. Deck tests
// ---------------------------------------------------------------------------
{
  const deck = buildDeck()
  const ids = new Set(deck.map((c) => c.id))
  check('deck has 52 unique cards', deck.length === 52 && ids.size === 52)

  const keeps3C = { 2: false, 3: false, 4: true } as Record<number, boolean>
  const drops3H = { 2: true, 3: false, 4: false } as Record<number, boolean>
  for (const players of [2, 3, 4] as const) {
    for (let seed = 0; seed < 20; seed++) {
      const hands = dealDeck(players, mulberry32(seed))
      const total = hands.reduce((s, h) => s + h.length, 0)
      const all = hands.flat()
      const unique = new Set(all.map((c) => c.id))
      const expected = players === 2 ? 25 : players === 3 ? 17 : 13
      const removed = players === 2 ? 2 : players === 3 ? 1 : 0
      check(
        `deal(${players}) equal hands, no dupes, no leftovers (seed ${seed})`,
        hands.every((h) => h.length === expected) && total === deck.length - removed && unique.size === all.length,
      )
    }
    const dealt = dealDeck(players, mulberry32(7)).flat()
    check(
      `deal(${players}) 3♣ removal rule`,
      keeps3C[players] ? dealt.some((c) => c.id === '3C') : dealt.every((c) => c.id !== '3C'),
    )
    check(
      `deal(${players}) 3♥ removal (2-player only)`,
      drops3H[players] ? dealt.every((c) => c.id !== '3H') : dealt.some((c) => c.id === '3H'),
    )
  }
}

// ---------------------------------------------------------------------------
// 2. Combination detection
// ---------------------------------------------------------------------------
{
  check('single ok', detectCombination([C(7, 'S')])?.kind === 'single')
  check('pair ok', detectCombination([C(5, 'S'), C(5, 'H')])?.kind === 'pair')
  check('pair invalid (mixed ranks)', detectCombination([C(5, 'S'), C(6, 'H')]) === null)
  check('triple ok', detectCombination([C(7, 'S'), C(7, 'H'), C(7, 'D')])?.kind === 'triple')
  check('pair of 2s is ordinary pair (not a Special)', detectCombination([C(15, 'S'), C(15, 'H')])?.kind === 'pair')
  check('three 2s are ordinary triple', detectCombination([C(15, 'S'), C(15, 'H'), C(15, 'D')])?.kind === 'triple')
  check('four 2s is a Four-of-a-kind Special (2s included)', detectCombination([C(15, 'S'), C(15, 'H'), C(15, 'D'), C(15, 'C')])?.kind === 'four_special')
  check('four 7s is Special', detectCombination([C(7, 'S'), C(7, 'H'), C(7, 'D'), C(7, 'C')])?.kind === 'four_special')

  // Straights.
  const st = (ranks: [Rank, Suit][]) => detectCombination(ranks.map(([r, s]) => C(r, s)))
  check('straight 3-4-5-6-7', st([[3, 'S'], [4, 'H'], [5, 'D'], [6, 'C'], [7, 'S']])?.kind === 'straight')
  check('straight 10-J-Q-K-A (highest)', st([[10, 'S'], [11, 'H'], [12, 'D'], [13, 'C'], [14, 'S']])?.primaryRank === 14)
  check('straight A-2-3-4-5 (weakest, 5-high)', st([[14, 'S'], [15, 'H'], [3, 'D'], [4, 'C'], [5, 'S']])?.primaryRank === 5)
  check('K-A-2-3-4 invalid', st([[13, 'S'], [14, 'H'], [15, 'D'], [3, 'C'], [4, 'S']]) === null)
  check('J-Q-K-A-2 invalid (10-J-Q-K-A is the highest straight)', st([[11, 'S'], [12, 'H'], [13, 'D'], [14, 'C'], [15, 'S']]) === null)
  check('straight must be 5 cards', st([[3, 'S'], [4, 'H'], [5, 'D'], [6, 'C']]) === null)
  check('gap invalid 3-4-5-7-8', st([[3, 'S'], [4, 'H'], [5, 'D'], [7, 'C'], [8, 'S']]) === null)
  check('duplicate ranks invalid as straight', st([[3, 'S'], [3, 'H'], [5, 'D'], [6, 'C'], [7, 'S']]) === null)

  // Full house.
  check('full house ok', detectCombination([C(8, 'S'), C(8, 'H'), C(8, 'D'), C(13, 'C'), C(13, 'S')])?.kind === 'fullhouse')
  check('full house compare: 8s beat 4s (triple first)', (() => {
    const a = detectCombination([C(8, 'S'), C(8, 'H'), C(8, 'D'), C(13, 'C'), C(13, 'S')])!
    const b = detectCombination([C(4, 'S'), C(4, 'H'), C(4, 'D'), C(14, 'C'), C(14, 'S')])!
    return canBeatCombo(a, b).ok && !canBeatCombo(b, a).ok
  })())
  check('full house: same triple → higher pair wins', (() => {
    const a = detectCombination([C(8, 'S'), C(8, 'H'), C(8, 'D'), C(13, 'C'), C(13, 'S')])!
    const b = detectCombination([C(8, 'C'), C(8, 'S'), C(8, 'H'), C(12, 'C'), C(12, 'S')])!
    return canBeatCombo(a, b).ok && !canBeatCombo(b, a).ok
  })())

  // Straight doubles.
  const sd3 = detectCombination([C(3, 'S'), C(3, 'H'), C(4, 'S'), C(4, 'H'), C(5, 'S'), C(5, 'H')])!
  check('straight doubles 3-3-4-4-5-5', sd3.kind === 'straightdoubles' && sd3.pairCount === 3)
  const sd4 = detectCombination([C(6, 'S'), C(6, 'H'), C(7, 'S'), C(7, 'H'), C(8, 'S'), C(8, 'H'), C(9, 'S'), C(9, 'H')])!
  check('straight doubles 6-7-8-9 (4 pairs)', sd4.kind === 'straightdoubles' && sd4.pairCount === 4)
  check('straight doubles must be same size to beat', !canBeatCombo(sd3, sd4).ok)
  check('straight doubles 4 pairs beat 3 pairs? — NO, size must match', !canBeatCombo(sd4, sd3).ok)
  const sdGap = detectCombination([C(3, 'S'), C(3, 'H'), C(4, 'S'), C(4, 'H'), C(6, 'S'), C(6, 'H')])
  check('straight doubles gap invalid', sdGap === null)
  const sdHigh = detectCombination([C(4, 'S'), C(4, 'H'), C(5, 'S'), C(5, 'H'), C(6, 'S'), C(6, 'H')])!
  check('straight doubles higher run wins', canBeatCombo(sdHigh, sd3).ok && !canBeatCombo(sd3, sdHigh).ok)
  const sdWrap = detectCombination([C(14, 'S'), C(14, 'H'), C(15, 'S'), C(15, 'H'), C(3, 'S'), C(3, 'H')])
  check('ace-low wrapped straight doubles AA-22-33 (3-high)', sdWrap?.kind === 'straightdoubles' && sdWrap.primaryRank === 3)
  check('wrapped straight doubles weaker than 33-44-55', (() => {
    const lin = detectCombination([C(3, 'S'), C(3, 'D'), C(4, 'S'), C(4, 'D'), C(5, 'S'), C(5, 'D')])!
    return !canBeatCombo(sdWrap!, lin).ok
  })())
  check('KK-AA wrap (K-K-A-A-2-2) invalid — only A-started wraps', detectCombination([C(13, 'S'), C(13, 'H'), C(14, 'S'), C(14, 'H'), C(15, 'S'), C(15, 'H')]) === null)
}

// ---------------------------------------------------------------------------
// 3. Comparison (rank-only — suits carry no strength)
// ---------------------------------------------------------------------------
{
  const pairA = detectCombination([C(5, 'S'), C(5, 'C')])!
  const pairB = detectCombination([C(5, 'H'), C(5, 'D')])!
  check('equal-rank pairs cannot beat each other (no suit tie-break)', !canBeatCombo(pairA, pairB).ok && !canBeatCombo(pairB, pairA).ok)
  const s6 = detectCombination([C(6, 'S'), C(6, 'H')])!
  check('higher pair rank wins', canBeatCombo(s6, pairA).ok)

  const stA = detectCombination([C(10, 'S'), C(11, 'H'), C(12, 'D'), C(13, 'C'), C(14, 'S')])!
  const stB = detectCombination([C(10, 'H'), C(11, 'S'), C(12, 'C'), C(13, 'D'), C(14, 'H')])!
  check('identical straights cannot beat each other regardless of suits', !canBeatCombo(stA, stB).ok && !canBeatCombo(stB, stA).ok)

  const singleS = detectCombination([C(7, 'S')])!
  const singleH = detectCombination([C(7, 'H')])!
  const singleLow = detectCombination([C(6, 'S')])!
  check('a 6 is never higher than another 6 — equal singles tie', !canBeatCombo(singleS, singleH).ok && !canBeatCombo(singleH, singleS).ok)
  check('single rank first (7 beats 6 whatever the suits)', canBeatCombo(singleS, singleLow).ok && canBeatCombo(singleH, singleLow).ok)

  // Cross-category rejection.
  const straight = detectCombination([C(3, 'S'), C(4, 'H'), C(5, 'D'), C(6, 'C'), C(7, 'S')])!
  check('straight cannot beat a pair through normal play', !canBeatCombo(straight, s6).ok)
  check('pair cannot beat a straight through normal play', !canBeatCombo(s6, straight).ok)
}

// ---------------------------------------------------------------------------
// 4. Baklay — the bridge (no single-card interruptions)
// ---------------------------------------------------------------------------
{
  // Build a scripted responding state: p0 led a pair of 6s, p1 to move.
  const state = makeScriptedState(3)
  const p0 = state.players[0]
  const p1 = state.players[1]
  p0.hand = [C(6, 'S'), C(6, 'H'), C(3, 'C')]
  p1.hand = [C(13, 'S'), C(9, 'C'), C(15, 'H')]
  state.turnPlayerId = p0.id
  let r = applyMove(state, { type: 'play', cards: [C(6, 'S'), C(6, 'H')], playerId: p0.id })
  check('lead a pair', r.ok, r.reason)

  // A single card CANNOT interrupt a combination — even a high one.
  let v = validateMove(r.state, { type: 'play', cards: [C(13, 'S')], playerId: p1.id })
  check('single-card interruption of a pair is invalid', !v.ok, v.reason)

  // Bridging: same kind, strictly higher rank.
  v = validateMove(r.state, { type: 'play', cards: [C(13, 'S'), C(13, 'H')], playerId: p1.id })
  check('bridge a pair of 6s with a pair of Kings', !v.ok, 'p1 does not hold two Kings — sanity')
  const s2 = makeScriptedState(3)
  s2.players[0].hand = [C(6, 'S'), C(6, 'H'), C(3, 'C')]
  s2.players[1].hand = [C(13, 'S'), C(13, 'H'), C(9, 'C')]
  s2.turnPlayerId = s2.players[0].id
  const r2 = applyMove(s2, { type: 'play', cards: [C(6, 'S'), C(6, 'H')], playerId: s2.players[0].id })
  v = validateMove(r2.state, { type: 'play', cards: [C(13, 'S'), C(13, 'H')], playerId: s2.players[1].id })
  check('bridge accepted and flagged as Brilliant', v.ok && v.isBrilliant === true, v.reason)

  // Equal-rank bridge is invalid (6s cannot beat 6s).
  const s3 = makeScriptedState(3)
  s3.players[0].hand = [C(6, 'S'), C(6, 'H'), C(3, 'C')]
  s3.players[1].hand = [C(6, 'C'), C(6, 'D'), C(9, 'C')]
  s3.turnPlayerId = s3.players[0].id
  const r3s = applyMove(s3, { type: 'play', cards: [C(6, 'S'), C(6, 'H')], playerId: s3.players[0].id })
  v = validateMove(r3s.state, { type: 'play', cards: [C(6, 'C'), C(6, 'D')], playerId: s3.players[1].id })
  check('a 6 can never bridge another 6', !v.ok, v.reason)

  // A straight must be bridged by a higher straight — a single or a full house is invalid.
  const s4 = makeScriptedState(3)
  s4.players[0].hand = [C(3, 'S'), C(4, 'H'), C(5, 'D'), C(6, 'C'), C(7, 'S')]
  s4.players[1].hand = [C(14, 'S'), C(8, 'S'), C(8, 'H'), C(8, 'D'), C(9, 'C'), C(9, 'D'), C(15, 'H')]
  s4.turnPlayerId = s4.players[0].id
  const r4 = applyMove(s4, { type: 'play', cards: [C(3, 'S'), C(4, 'H'), C(5, 'D'), C(6, 'C'), C(7, 'S')], playerId: s4.players[0].id })
  check('lead a straight', r4.ok, r4.reason)
  v = validateMove(r4.state, { type: 'play', cards: [C(14, 'S')], playerId: r4.state.players[1].id })
  check('a straight cannot be answered by a lone ace', !v.ok, v.reason)
  v = validateMove(r4.state, { type: 'play', cards: [C(8, 'S'), C(8, 'H'), C(8, 'D'), C(9, 'C'), C(9, 'D')], playerId: r4.state.players[1].id })
  check('a straight cannot be answered by a full house', !v.ok, v.reason)
  v = validateMove(r4.state, { type: 'play', cards: [C(8, 'S'), C(8, 'H'), C(8, 'D'), C(9, 'C'), C(9, 'D'), C(15, 'H')], playerId: r4.state.players[1].id })
  check('straight doubles cannot bridge a straight (size/kind mismatch)', !v.ok, v.reason)

  // Instant wins are never flagged as bridges.
  const v2 = validateMove(r4.state, { type: 'play', cards: [C(15, 'H')], playerId: r4.state.players[1].id })
  check('a lone 2 answers anything (instant win, not a bridge)', v2.ok && v2.isBrilliant === false, v2.reason)
}

// ---------------------------------------------------------------------------
// 5. Instant wins — lone 2 and Four-of-a-kind Specials (2s included)
// ---------------------------------------------------------------------------
{
  const activePair = detectCombination([C(5, 'S'), C(5, 'H')])!
  const four2s = detectCombination([C(15, 'S'), C(15, 'H'), C(15, 'D'), C(15, 'C')])!
  const four7s = detectCombination([C(7, 'S'), C(7, 'H'), C(7, 'D'), C(7, 'C')])!
  const straight = detectCombination([C(3, 'S'), C(4, 'H'), C(5, 'D'), C(6, 'C'), C(7, 'S')])!
  const lone2 = detectCombination([C(15, 'S')])!
  const pair2s = detectCombination([C(15, 'S'), C(15, 'H')])!

  check('lone 2 is an instant win, pair of 2s is not', isInstantWin(lone2) && !isInstantWin(pair2s))
  check('lone 2 beats an ordinary pair (instant)', canBeatCombo(lone2, activePair).ok)
  check('lone 2 beats a straight (instant)', canBeatCombo(lone2, straight).ok)
  check('four 2s beat any ordinary play (instant, 2s included in Specials)', canBeatCombo(four2s, activePair).ok && canBeatCombo(four2s, straight).ok)
  check('a Special beats any ordinary play (instant)', canBeatCombo(four7s, straight).ok)
  check('pair of 2s is an ordinary pair (not an instant win)', pair2s.kind === 'pair')

  // Engine-level: a lone 2 ends the round immediately and the winner leads.
  const state = makeScriptedState(3)
  const [a, b, c] = state.players
  a.hand = [C(5, 'S'), C(5, 'H')]
  b.hand = [C(15, 'H'), C(9, 'C')]
  c.hand = [C(8, 'D'), C(12, 'H')]
  state.turnPlayerId = a.id
  let s = state
  let r = applyMove(s, { type: 'play', cards: [C(5, 'S'), C(5, 'H')], playerId: a.id })
  check('A leads a pair', r.ok, r.reason)
  s = r.state
  r = applyMove(s, { type: 'play', cards: [C(15, 'H')], playerId: b.id })
  check('B wins the round instantly with the lone 2', r.ok && r.roundWinnerId === b.id, r.reason)
  s = r.state
  check('instant win clears the table', s.activeCombo === null && s.activeOwnerId === null)
  check('instant win advances the round', s.roundNumber === 2)
  check('instant winner leads the next round', s.turnPlayerId === b.id)
  check('instant win event logged', s.events.some((e) => e.kind === 'instant' && e.text.startsWith('P2')))

  // The winner may lead another 2 (strategic, not forced) — instant win again.
  r = applyMove(s, { type: 'play', cards: [C(9, 'C')], playerId: b.id })
  check('winner leads a normal combination instead', r.ok, r.reason)
  s = r.state
  check('ordinary lead stays active awaiting bridges', s.activeCombo?.kind === 'single')

  // A lone 2 led on an empty table is also an instant win.
  const s2 = makeScriptedState(2)
  s2.players[0].hand = [C(15, 'D'), C(4, 'C')]
  s2.players[1].hand = [C(7, 'H'), C(9, 'S')]
  s2.turnPlayerId = s2.players[0].id
  const rl = applyMove(s2, { type: 'play', cards: [C(15, 'D')], playerId: s2.players[0].id })
  check('leading a lone 2 wins the round instantly', rl.ok && rl.roundWinnerId === s2.players[0].id && rl.state.turnPlayerId === s2.players[0].id, rl.reason)

  // A Special also ends the round on the spot.
  const s3 = makeScriptedState(3)
  s3.players[0].hand = [C(9, 'S'), C(9, 'H')]
  s3.players[1].hand = [C(14, 'S'), C(14, 'H'), C(14, 'D'), C(14, 'C'), C(3, 'C')]
  s3.players[2].hand = [C(8, 'D'), C(12, 'H')]
  s3.turnPlayerId = s3.players[0].id
  const rp = applyMove(s3, { type: 'play', cards: [C(9, 'S'), C(9, 'H')], playerId: s3.players[0].id })
  check('A leads a pair of 9s', rp.ok, rp.reason)
  const rs = applyMove(rp.state, { type: 'play', cards: [C(14, 'S'), C(14, 'H'), C(14, 'D'), C(14, 'C')], playerId: rp.state.players[1].id })
  check('Special instantly wins the round', rs.ok && rs.roundWinnerId === s3.players[1].id, rs.reason)
  check('Special winner leads the next round', rs.state.turnPlayerId === s3.players[1].id && rs.state.activeCombo === null)
}

// ---------------------------------------------------------------------------
// 6. Passing, re-entry, round end (scripted §11 scenario)
// ---------------------------------------------------------------------------
{
  const state = makeScriptedState(3)
  const [a, b, c] = state.players
  a.hand = [C(5, 'S'), C(5, 'H'), C(9, 'C'), C(9, 'D'), C(15, 'S')]
  b.hand = [C(13, 'S'), C(13, 'H'), C(6, 'C')]
  c.hand = [C(8, 'D'), C(8, 'C'), C(12, 'H'), C(15, 'H')]

  state.turnPlayerId = a.id
  let s = state
  let r = applyMove(s, { type: 'play', cards: [C(5, 'S'), C(5, 'H')], playerId: a.id })
  check('A leads pair of 5s', r.ok, r.reason)
  s = r.state

  r = applyMove(s, { type: 'pass', playerId: b.id })
  check('B passes', r.ok, r.reason)
  s = r.state
  check('pass recorded', s.passedSinceLastPlay.has(b.id))

  r = applyMove(s, { type: 'play', cards: [C(8, 'D'), C(8, 'C')], playerId: c.id })
  check('C plays pair of 8s (B had passed but round is alive)', r.ok, r.reason)
  s = r.state
  check('successful play resets consecutive-pass count', s.passedSinceLastPlay.size === 0)

  r = applyMove(s, { type: 'pass', playerId: a.id })
  check('A passes', r.ok, r.reason)
  s = r.state
  // B already passed earlier — but the round did not end, so B may re-enter.
  r = applyMove(s, { type: 'play', cards: [C(13, 'S'), C(13, 'H')], playerId: b.id })
  check('B re-enters after passing (temporary pass rule)', r.ok, r.reason)
  s = r.state

  // Now everyone else passes → round ends, B wins it.
  r = applyMove(s, { type: 'pass', playerId: c.id })
  s = r.state
  r = applyMove(s, { type: 'pass', playerId: a.id })
  s = r.state
  check('round ends after all others passed', s.activeCombo === null && s.roundNumber === 2)
  check('round winner leads the new round', s.turnPlayerId === b.id)
}

// ---------------------------------------------------------------------------
// 7. Finishing, placements, session starter
// ---------------------------------------------------------------------------
{
  const state = makeScriptedState(3)
  const [a, b, c] = state.players
  a.hand = [C(3, 'S')]
  b.hand = [C(4, 'D'), C(4, 'H')]
  c.hand = [C(5, 'C'), C(9, 'S'), C(15, 'D')]
  state.turnPlayerId = a.id

  let s = state
  // A empties their hand and finishes 1st; their play stays active until others pass.
  let r = applyMove(s, { type: 'play', cards: [C(3, 'S')], playerId: a.id })
  s = r.state
  check('first finisher is 1st place', s.placements[0]?.placement === 1 && s.players[0].placement === 1)
  check('turn advances to next unfinished player', s.turnPlayerId === b.id)

  // b cannot beat the single 3♦ with a pair and 4♦ < 3♠ is no brilliant → pass.
  r = applyMove(s, { type: 'pass', playerId: b.id })
  check('responding player may pass', r.ok, r.reason)
  s = r.state

  r = applyMove(s, { type: 'play', cards: [C(9, 'S')], playerId: c.id })
  check('c beats the single with a higher single', r.ok, r.reason)
  s = r.state

  r = applyMove(s, { type: 'pass', playerId: b.id })
  s = r.state
  check('round ends once every other active player passed', s.activeCombo === null)
  check('round winner leads', s.turnPlayerId === c.id)

  // c leads 5♣; b still cannot answer (4♦ < 5♣) → pass → c wins → leads 2♦ and finishes.
  r = applyMove(s, { type: 'play', cards: [C(5, 'C')], playerId: c.id })
  s = r.state
  r = applyMove(s, { type: 'pass', playerId: b.id })
  s = r.state
  check('c wins second round and leads again', s.turnPlayerId === c.id && s.activeCombo === null)
  r = applyMove(s, { type: 'play', cards: [C(15, 'D')], playerId: c.id })
  s = r.state
  check('c finishes 2nd by leading their last card', s.placements[1]?.playerId === c.id && s.placements[1]?.placement === 2)
  check('game over when one player remains', s.phase === 'game_over')
  check('last player gets final placement', s.placements[2]?.playerId === b.id && s.placements[2]?.placement === 3 && s.placements[2].remainingCards === 2)

  // Next game: first place opens, no 3♦ requirement.
  const next = createNextGame(s)
  check('next game starts with previous winner', next.turnPlayerId === a.id && next.gameNumber === 2)
  check('3♦ rule only applies to first game', next.openingThreeDiamonds === false)
}

// ---------------------------------------------------------------------------
// 8. Privacy projection
// ---------------------------------------------------------------------------
{
  const state = makeScriptedState(3)
  const proj = projectState(state, state.players[0].id)
  check('projection exposes own hand only',
    JSON.stringify([...proj.myHand].sort((x, y) => x.id.localeCompare(y.id))) ===
    JSON.stringify([...state.players[0].hand].sort((x, y) => x.id.localeCompare(y.id))))
  check('projection hides other hands (counts only)', proj.players.every((p) => !('hand' in p)))
  const proj2 = projectState(state, state.players[1].id)
  check('each viewer gets their own hand',
    proj2.myPlayerId === state.players[1].id &&
    proj2.myHand.some((c) => !proj.myHand.some((d) => d.id === c.id)))
}

// ---------------------------------------------------------------------------
// 9. Full-game AI simulations (2, 3, 4 players × difficulties)
// ---------------------------------------------------------------------------
{
  const difficulties: Array<'easy' | 'normal' | 'hard'> = ['easy', 'normal', 'hard']
  for (const playerCount of [2, 3, 4] as const) {
    for (const diff of difficulties) {
      let totalMoves = 0
      let games = 0
      for (let seed = 0; seed < 25; seed++) {
        const rng = mulberry32(seed * 7919 + playerCount * 31 + diff.length)
        let state = beginPlay(createGame({
          players: Array.from({ length: playerCount }, (_, i) => ({
            id: `p${i}`, name: `AI ${i + 1}`, avatar: '🂠', isAI: true, aiDifficulty: diff,
          })),
          random: rng,
        }))

        // Assert the opening rule of game 1.
        const opener = state.turnPlayerId
        check(`game(${playerCount},${diff},seed${seed}) opener holds 3♦`,
          state.players.find((p) => p.id === opener)!.hand.some((c) => c.id === '3D'))

        let moves = 0
        let playedCardCount = 0
        const initialTotal = state.players.reduce((s, p) => s + p.hand.length, 0)
        let guard = 0
        while (state.phase !== 'game_over') {
          if (++guard > 4000) {
            check(`game(${playerCount},${diff},seed${seed}) terminates`, false)
            break
          }
          const move = aiMoveForState(state, state.turnPlayerId)
          if (!move) {
            check(`game(${playerCount},${diff},seed${seed}) AI produces a move`, false, `no move at turn of ${state.turnPlayerId}`)
            break
          }
          // Validator gate (same as the server would run).
          const v = validateMove(state, move)
          if (!v.ok) {
            check(`game(${playerCount},${diff},seed${seed}) AI move is legal`, false, v.reason)
            break
          }
          if (move.type === 'play') playedCardCount += move.cards.length
          const r = applyMove(state, move)
          if (!r.ok) {
            check(`game(${playerCount},${diff},seed${seed}) applyMove ok`, false, r.reason)
            break
          }
          state = r.state
          moves++

          // Card conservation: hands + played = initial, every card once.
          const inHands = state.players.reduce((s, p) => s + p.hand.length, 0)
          if (inHands + playedCardCount !== initialTotal) {
            check(`game(${playerCount},${diff},seed${seed}) card conservation`, false, `hands=${inHands} played=${playedCardCount} initial=${initialTotal}`)
            break
          }
        }
        if (state.phase === 'game_over') {
          games++
          totalMoves += moves
          check(`game(${playerCount},${diff},seed${seed}) placements 1..N complete`,
            state.placements.length === playerCount &&
            state.placements.map((p) => p.placement).every((v, i) => v === i + 1))
          check(`game(${playerCount},${diff},seed${seed}) finished players have empty hands`,
            state.players.filter((p) => p.placement !== playerCount).every((p) => p.hand.length === 0))
          check(`game(${playerCount},${diff},seed${seed}) loser keeps cards`,
            state.placements[playerCount - 1].remainingCards > 0)
        }
      }
      if (failures.length === 0) {
        console.log(`OK  ${playerCount}P ${diff}: ${games}/25 games completed, avg ${Math.round(totalMoves / Math.max(games, 1))} moves`)
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 10. Session continuity (rematch starter)
// ---------------------------------------------------------------------------
{
  const rng = mulberry32(424242)
  let state = beginPlay(createGame({
    players: [1, 2, 3].map((i) => ({ id: `p${i}`, name: `P${i}`, avatar: 'x', isAI: true, aiDifficulty: 'hard' })),
    random: rng,
  }))
  let guard = 0
  while (state.phase !== 'game_over' && guard++ < 4000) {
    const move = aiMoveForState(state, state.turnPlayerId)!
    state = applyMove(state, move).state
  }
  const firstPlace = state.placements.find((p) => p.placement === 1)!.playerId
  const next = createNextGame(state)
  check('rematch: 1st place of previous game opens', next.turnPlayerId === firstPlace)
  check('rematch: gameNumber incremented', next.gameNumber === 2)

  // Two rematches deep — starter chain continues.
  let guard2 = 0
  Object.assign(next, beginPlay(next))
  while (next.phase !== 'game_over' && guard2++ < 4000) {
    const move = aiMoveForState(next, next.turnPlayerId)!
    const r = applyMove(next, move)
    Object.assign(next, { ...r.state })
  }
  const first2 = next.placements.find((p) => p.placement === 1)!.playerId
  const third = createNextGame(next)
  check('game 3 opens with game 2 winner', third.turnPlayerId === first2)
}

// ---------------------------------------------------------------------------
// 10.5 AI weapon pacing: after winning a round the AI must not lead another
//      ace/2 while its hand is still large and opponents are not close.
// ---------------------------------------------------------------------------
{
  for (let seed = 0; seed < 60; seed++) {
    let state = beginPlay(createGame({
      players: [1, 2, 3].map((i) => ({ id: `p${i}`, name: `P${i}`, avatar: 'x', isAI: true, aiDifficulty: 'hard' })),
      random: mulberry32(seed * 131 + 7),
    }))
    let guard = 0
    let violations = 0
    while (state.phase !== 'game_over' && guard++ < 4000) {
      const mover = state.players.find((p) => p.id === state.turnPlayerId)!
      const before = mover.hand.length
      const move = aiMoveForState(state, mover.id)
      if (!move) break
      // Weapon pacing: leading a single ace/2 early (hand >= 7, opponents not
      // close to finishing) is exactly the bug the user reported.
      const opponentsClose = state.players
        .filter((p) => p.placement === null && p.id !== mover.id)
        .some((p) => p.hand.length <= 3)
      if (
        move.type === 'play' && state.activeCombo === null && before >= 7 && !opponentsClose &&
        move.cards.length === 1 && move.cards[0].rank >= 14 && mover.aiDifficulty === 'hard'
      ) {
        violations++
      }
      const r = applyMove(state, move)
      if (!r.ok) break
      state = r.state
    }
    check(`AI weapon pacing (hard, seed ${seed})`, violations === 0, `${violations} early weapon leads`)
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeScriptedState(playerCount: 2 | 3 | 4): GameState {
  const state = beginPlay(createGame({
    players: Array.from({ length: playerCount }, (_, i) => ({
      id: `p${i}`, name: `P${i + 1}`, avatar: 'x', isAI: false,
    })),
    random: mulberry32(99),
  }))
  // Clear the first-game opening rule for scripted scenarios.
  state.openingThreeDiamonds = false
  state.openingPlayerId = null
  return state
}

// Silence unused import warnings that are actually used indirectly.
void chooseAiMove
void legalMoves

console.log(`\n${passed} checks passed, ${failures.length} failed`)
if (failures.length > 0) {
  console.error('\nFailures:')
  failures.forEach((f) => console.error(` - ${f}`))
  process.exit(1)
}
