import { describe, expect, it } from 'vitest'
import { advice, initial, maneuver, pointOfSail, telltales, update, wrap } from './sailing'

describe('sail simulator model', () => {
  for (const wind of [74, 286]) {
    for (const gybe of [false, true]) {
      it(`${gybe ? 'gybes' : 'tacks'} through the wind from ${wind}°`, () => {
        const s = { ...initial(), wind }
        maneuver(s, gybe)
        let crossed = false
        for (let i = 0; i < 700; i++) {
          update(s, 1 / 60)
          const angle = Math.abs(wrap(wind - s.heading))
          if (gybe ? angle > 179 : angle < 1) crossed = true
        }
        expect(crossed).toBe(true)
        expect(Math.abs(wrap(wind - s.heading) + wrap(wind))).toBeLessThan(0.01)
        expect(Math.sign(s.boom)).toBe(Math.sign(wrap(wind)))
      })
    }
  }

  const speed = (overrides: Partial<ReturnType<typeof initial>>) => {
    const s = { ...initial(), ...overrides }
    for (let i = 0; i < 3600; i++) update(s, 1 / 60)
    return s.speed
  }

  it('stops with lowered sails, no wind or head to wind; a backed jib or a slack main costs speed', () => {
    for (const option of [{ main: 0, jib: 0 }, { knots: 0 }, { wind: 0 }]) expect(speed(option)).toBeLessThan(0.01)
    expect(speed({})).toBeGreaterThan(speed({ starboard: 80 }) + 1)
    expect(speed({})).toBeGreaterThan(speed({ sheet: 0 }) + 1)
  })

  it('apparent wind comes from further ahead than the true wind when moving', () => {
    const s = { ...initial(), wind: 90 }
    for (let i = 0; i < 1200; i++) update(s, 1 / 60)
    expect(s.speed).toBeGreaterThan(2)
    expect(Math.abs(s.apparent)).toBeLessThan(90)
    expect(s.apparentKnots).toBeGreaterThan(s.knots)
  })

  it('names points of sail and gives advice', () => {
    expect(pointOfSail(20)).toBe('noGo')
    expect(pointOfSail(45)).toBe('closeHauled')
    expect(pointOfSail(95)).toBe('beamReach')
    expect(pointOfSail(175)).toBe('run')
    expect(advice({ ...initial(), wind: 0 }).tip).toBe('noGo')
    expect(advice({ ...initial(), main: 0, jib: 0 }).tip).toBe('raise')
  })

  it('lifts the windward telltales on an eased jib and the leeward ones on an over-trimmed jib', () => {
    const settle = (overrides: Partial<ReturnType<typeof initial>>) => {
      const s = { ...initial(), ...overrides }
      for (let i = 0; i < 1200; i++) update(s, 1 / 60)
      return telltales(s, false)
    }
    const good = settle({})
    expect(Math.max(good.windward, good.leeward)).toBeLessThan(0.2)
    expect(settle({ port: 0 }).windward).toBeGreaterThan(0.5)
    expect(settle({ wind: 150, port: 100 }).leeward).toBeGreaterThan(0.5)
    expect(settle({ starboard: 80 })).toEqual({ windward: 1, leeward: 1 })
  })
})
