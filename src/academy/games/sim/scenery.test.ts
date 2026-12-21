import { describe, expect, it } from 'vitest'
import { adapt, adaptive } from './quality'
import { recentre, seaLabel, seaScale, tile } from './scenery'
import { heightAt, waveField } from './waves'

describe('sea state', () => {
  it('scales the waves smoothly from almost flat to a full sea', () => {
    expect(seaScale(0)).toBeLessThan(0.1)
    expect(seaScale(25)).toBeLessThan(0.5)
    expect(seaScale(60)).toBeCloseTo(1, 1)
    expect(seaScale(100)).toBeGreaterThan(1.5)
    const w = (sea: number) => Math.abs(heightAt(waveField(90, 16, seaScale(sea)), 4, -3, 2))
    expect(w(10)).toBeLessThan(w(90))
    expect(seaLabel(0)).toBe('calm')
    expect(seaLabel(25)).toBe('slight')
    expect(seaLabel(100)).toBe('rough')
  })

  it('keeps crests from folding over in the roughest sea', () => {
    const total = waveField(0, 32, seaScale(100)).reduce((sum, wave) => sum + wave.k * wave.chop, 0)
    expect(total).toBeLessThan(1)
  })
})

describe('scenery round the boat', () => {
  it('wraps positions into the tile round the boat', () => {
    expect(tile(10, 90)).toBe(10)
    expect(tile(50, 90)).toBe(-40)
    expect(tile(-46, 90)).toBe(44)
  })

  it('leaves the city alone inside the area and pulls it after the boat outside', () => {
    const area = { west: -150, east: 150, north: -105, south: 190 }
    const home = { x: 0, z: 0 }
    recentre(home, 100, -80, area, 0.5)
    expect(home).toEqual({ x: 0, z: 0 })
    for (let i = 0; i < 60; i++) recentre(home, 400, -300, area, 0.5)
    expect(400 - home.x).toBeCloseTo(150)
    expect(-300 - home.z).toBeCloseTo(-105)
  })
})

describe('adaptive resolution', () => {
  const run = (a: ReturnType<typeof adaptive>, dt: number, seconds: number) => {
    let changed = 0
    for (let t = 0; t < seconds; t += dt) if (adapt(a, dt)) changed++
    return changed
  }

  it('keeps full resolution at a steady frame rate and ignores single stalls', () => {
    const a = adaptive(2, 1)
    run(a, 1 / 60, 10)
    adapt(a, 0.2)
    run(a, 1 / 60, 3)
    expect(a.ratio).toBe(2)
  })

  it('drops only on sustained slow frames, recovers, and settles instead of flickering', () => {
    const a = adaptive(2, 1)
    run(a, 1 / 25, 6)
    expect(a.ratio).toBeLessThan(2)
    const low = a.ratio
    run(a, 1 / 60, 8)
    expect(a.ratio).toBeGreaterThan(low)
    // Too slow again right after stepping up: it goes back down and stays there.
    run(a, 1 / 25, 6)
    const settled = a.ratio
    run(a, 1 / 60, 30)
    expect(a.ratio).toBe(settled)
  })
})
