/**
 * Wind-driven Gerstner (trochoidal) wave field shared by the water shader and the boat motion on the CPU.
 *
 * Wavelengths are fixed (a fetch-limited sea like the IJ) so changing the wind never makes crests jump; the wind
 * speed only scales the amplitudes and the wind direction steers the components.
 */

export const WAVE_COUNT = 8
const G = 9.81
/** Wavelengths in metres, longest (dominant swell) first. */
const LENGTHS = [23, 15.5, 10.8, 7.6, 5.3, 3.7, 2.6, 1.8]
/** Direction of each component relative to the wind, radians. Short waves spread more. */
const SPREAD = [0, 0.32, -0.41, 0.62, -0.7, 0.24, -1.05, 1.18]
/** Wave steepness (k·a) of each component at the reference wind of 16 knots. */
const STEEPNESS = [0.046, 0.052, 0.056, 0.06, 0.064, 0.068, 0.071, 0.075]
/** Fixed phase offsets so the crests of all components never line up. */
const PHASE = [0, 2.1, 4.4, 1.3, 5.2, 3.6, 0.7, 2.9]
/** Total horizontal choppiness: Σ k·(horizontal amplitude) stays below 1 so crests never loop over. */
const CHOP = 0.78

export interface Wave {
  /** Unit direction the wave travels in (world x, z). */
  dx: number
  dz: number
  /** Wavenumber 2π/L, angular frequency √(g·k), vertical amplitude, horizontal amplitude, phase. */
  k: number
  omega: number
  amp: number
  chop: number
  phase: number
}

/**
 * Wave components for a wind blowing FROM `windFrom` degrees (compass) at `knots`. Amplitudes grow faster than
 * linearly with wind, and the long waves gain most, like a real developing sea. `scale` (the sea-state slider)
 * multiplies the heights, and with them the steepness.
 */
export function waveField(windFrom: number, knots: number, scale = 1): Wave[] {
  const to = ((windFrom + 180) * Math.PI) / 180
  const force = Math.max(0, knots) / 16
  let total = 0
  const waves = LENGTHS.map((length, i) => {
    const k = (2 * Math.PI) / length
    const growth = Math.pow(force, 1.35 + 0.35 * (1 - i / (WAVE_COUNT - 1)))
    const amp = (STEEPNESS[i]! / k) * growth * Math.max(0, scale)
    total += k * amp
    const a = to + SPREAD[i]!
    // Compass bearing a → world direction (north = −z, east = +x).
    return { dx: Math.sin(a), dz: -Math.cos(a), k, omega: Math.sqrt(G * k), amp, chop: 0, phase: PHASE[i]! }
  })
  const chop = total > 0 ? Math.min(1, CHOP / total) : 0
  for (const w of waves) w.chop = w.amp * chop
  return waves
}

/** Displaced surface point of the undisturbed water point (x, z) at time t: [x', y, z']. */
export function displace(waves: Wave[], x: number, z: number, t: number): [number, number, number] {
  let px = x, py = 0, pz = z
  for (const w of waves) {
    const f = w.k * (w.dx * x + w.dz * z) - w.omega * t + w.phase
    const c = Math.cos(f)
    px += w.dx * w.chop * c
    pz += w.dz * w.chop * c
    py += w.amp * Math.sin(f)
  }
  return [px, py, pz]
}

/**
 * Water height at the world point (x, z). Gerstner waves move water sideways, so we first find the undisturbed
 * point that ends up at (x, z) with a few fixed-point steps, then read its height.
 */
export function heightAt(waves: Wave[], x: number, z: number, t: number): number {
  let sx = x, sz = z
  for (let i = 0; i < 4; i++) {
    const [px, , pz] = displace(waves, sx, sz, t)
    sx += x - px
    sz += z - pz
  }
  return displace(waves, sx, sz, t)[1]
}

/** Packs the waves for the shader: vec4(dir.x, dir.z, k, amp) and vec4(omega, chop, phase, 0). */
export function packWaves(waves: Wave[], a: Float32Array, b: Float32Array) {
  waves.forEach((w, i) => {
    a.set([w.dx, w.dz, w.k, w.amp], i * 4)
    b.set([w.omega, w.chop, w.phase, 0], i * 4)
  })
}
