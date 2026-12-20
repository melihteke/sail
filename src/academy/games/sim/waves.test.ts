import { describe, expect, it } from 'vitest'
import { displace, heightAt, waveField } from './waves'

describe('wave field', () => {
  it('is flat without wind and grows with the wind', () => {
    expect(heightAt(waveField(90, 0), 12, -7, 3)).toBe(0)
    const rms = (knots: number) => {
      const w = waveField(90, knots)
      let sum = 0
      for (let i = 0; i < 400; i++) sum += heightAt(w, (i % 20) * 3.1, Math.floor(i / 20) * 2.7, 5) ** 2
      return Math.sqrt(sum / 400)
    }
    expect(rms(8)).toBeLessThan(rms(16))
    expect(rms(16)).toBeLessThan(rms(30))
  })

  it('finds the height of the displaced surface at a world point (same waves as the shader)', () => {
    const w = waveField(250, 24)
    for (const [x, z, t] of [[0, 0, 0], [13.2, -40.5, 7.3], [-220, 85, 61]] as const) {
      const [px, py, pz] = displace(w, x, z, t)
      expect(heightAt(w, px, pz, t)).toBeCloseTo(py, 3)
    }
  })

  it('keeps crests from folding over, even in a gale', () => {
    for (const knots of [16, 32]) {
      const total = waveField(0, knots).reduce((sum, wave) => sum + wave.k * wave.chop, 0)
      expect(total).toBeLessThan(1)
    }
  })

  it('sends the waves downwind', () => {
    const [main] = waveField(270, 16)
    expect(main!.dx).toBeCloseTo(1)
  })
})
