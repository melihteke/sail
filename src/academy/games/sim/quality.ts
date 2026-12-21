/**
 * Adaptive render resolution. Starts sharp, drops the pixel ratio only after a few seconds of mostly slow frames
 * and steps back up after a longer run of fast ones. If it falls again straight after stepping up, it stays at the
 * lower ratio so it does not flicker between the two.
 */
export interface Adaptive {
  ratio: number
  min: number
  ceiling: number
  elapsed: number
  frames: number
  slow: number
  fast: number
  bad: number
  good: number
  probing: boolean
  warmup: number
}

const WINDOW = 1.5
const STEP = 0.25

export function adaptive(max: number, min: number): Adaptive {
  return { ratio: max, min: Math.min(min, max), ceiling: max, elapsed: 0, frames: 0, slow: 0, fast: 0, bad: 0, good: 0, probing: false, warmup: 2 }
}

/** Feeds one frame time (seconds). Returns true when the pixel ratio changed. */
export function adapt(a: Adaptive, dt: number): boolean {
  if (a.warmup > 0) {
    a.warmup -= dt
    return false
  }
  // Ignore stalls from tab switches or shader compiles.
  if (dt <= 0 || dt > 0.25) return false
  a.elapsed += dt
  a.frames++
  if (dt > 1 / 40) a.slow++
  else if (dt < 1 / 52) a.fast++
  if (a.elapsed < WINDOW) return false
  const slow = a.slow / a.frames, fast = a.fast / a.frames
  a.elapsed = a.frames = a.slow = a.fast = 0
  if (slow > 0.6) (a.bad++, (a.good = 0))
  else if (fast > 0.9) (a.good++, (a.bad = 0))
  else a.bad = a.good = 0
  if (a.bad >= 2 && a.ratio > a.min) {
    if (a.probing) a.ceiling = Math.max(a.min, a.ratio - STEP)
    a.ratio = Math.max(a.min, a.ratio - STEP)
    a.bad = a.good = 0
    a.probing = false
    a.warmup = 1
    return true
  }
  if (a.good >= 4 && a.ratio < a.ceiling) {
    a.ratio = Math.min(a.ceiling, a.ratio + STEP)
    a.bad = a.good = 0
    a.probing = true
    a.warmup = 1
    return true
  }
  if (a.good >= 3) a.probing = false
  return false
}
