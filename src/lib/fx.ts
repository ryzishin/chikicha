/**
 * CHIKICHA — sound effects (WebAudio, zero assets) and haptics.
 */

import { AnimSpeed } from '@/lib/store/profile'

let ctx: AudioContext | null = null

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    ctx = new AC()
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function beep(freq: number, durationMs: number, type: OscillatorType = 'sine', gain = 0.06, when = 0) {
  const ac = audio()
  if (!ac) return
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = type
  osc.frequency.value = freq
  g.gain.setValueAtTime(gain, ac.currentTime + when)
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + when + durationMs / 1000)
  osc.connect(g)
  g.connect(ac.destination)
  osc.start(ac.currentTime + when)
  osc.stop(ac.currentTime + when + durationMs / 1000 + 0.02)
}

export type FxSound = 'play' | 'pass' | 'special' | 'win' | 'finish' | 'turn' | 'deal'

export function playSound(kind: FxSound, enabled: boolean) {
  if (!enabled) return
  switch (kind) {
    case 'play': beep(440, 90, 'triangle'); beep(660, 70, 'triangle', 0.04, 0.05); break
    case 'pass': beep(220, 120, 'sine', 0.05); break
    case 'special': beep(660, 140, 'square', 0.06); beep(880, 160, 'square', 0.06, 0.12); beep(1100, 220, 'square', 0.05, 0.26); break
    case 'finish': beep(523, 120, 'triangle'); beep(659, 120, 'triangle', 0.05, 0.1); break
    case 'win': [523, 659, 784, 1046].forEach((f, i) => beep(f, 180, 'triangle', 0.06, i * 0.14)); break
    case 'turn': beep(880, 60, 'sine', 0.04); break
    case 'deal': beep(300, 40, 'triangle', 0.03); break
  }
}

export function vibrate(pattern: number | number[], enabled: boolean) {
  if (!enabled) return
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate(pattern)
  }
}

export function animMs(speed: AnimSpeed, base: number): number {
  if (speed === 'instant') return 0
  const factor = speed === 'slow' ? 1.8 : speed === 'fast' ? 0.55 : 1
  return Math.round(base * factor)
}

/** Delay used between AI moves, scaled by the animation speed setting. */
export function aiDelay(speed: AnimSpeed): number {
  return animMs(speed, 850)
}
