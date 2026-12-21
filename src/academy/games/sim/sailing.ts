/** Simple sailing model: true wind + boat speed → apparent wind → sail angle, load, drive, speed and heel. */
export const rad = Math.PI / 180
export const wrap = (a: number) => (((a + 540) % 360) + 360) % 360 - 180
export const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x))

export interface SimState {
  /** Compass heading of the bow, degrees */
  heading: number
  /** Direction the true wind comes FROM, degrees */
  wind: number
  /** True wind speed, knots */
  knots: number
  /** Sea state (wave height and boat motion), 0–100 % */
  sea: number
  /** Boat speed, knots */
  speed: number
  /** Heel angle, radians */
  heel: number
  /** Remaining helm turn for tack/gybe, degrees */
  turn: number
  /** Halyards: how far the sails are hoisted, 0–100 */
  main: number
  jib: number
  /** Mainsheet and jib sheets: 0 = fully eased, 100 = fully trimmed */
  sheet: number
  port: number
  starboard: number
  /** Boom and jib clew angle off the centreline, degrees (sign = side) */
  boom: number
  clew: number
  /** Apparent wind angle relative to the bow, degrees */
  apparent: number
  /** Apparent wind speed, knots */
  apparentKnots: number
  /** 0–1: how well each sail is drawing */
  mainLoad: number
  jibLoad: number
  /** Total drive 0–1 */
  drive: number
  /** Position on the water, metres (x east, z south) */
  x: number
  z: number
}

export function initial(): SimState {
  return {
    heading: 0, wind: 74, knots: 16, sea: 25, speed: 5, heel: 0, turn: 0,
    main: 100, jib: 100, sheet: 65, port: 62, starboard: 0,
    boom: -32, clew: -30, apparent: 0, apparentKnots: 0, mainLoad: 0, jibLoad: 0, drive: 0, x: 0, z: 0,
  }
}

/** Starts a tack (bow through the wind) or a gybe (stern through the wind) onto the mirrored angle. */
export function maneuver(s: SimState, gybe: boolean) {
  const angle = wrap(s.wind - s.heading)
  const side = Math.sign(angle) || 1
  const exit = clamp(Math.abs(angle), 48, 155)
  s.turn = angle + side * (gybe ? exit - 360 : exit)
}

export function update(s: SimState, dt: number, helm = 0) {
  if (helm) s.turn = 0
  const step = dt * 23
  const delta = helm ? helm * step : clamp(s.turn, -step, step)
  if (!helm) s.turn -= delta
  s.heading = (s.heading + delta + 360) % 360
  const trueAngle = wrap(s.wind - s.heading)
  const across = Math.sin(trueAngle * rad) * s.knots
  const ahead = Math.cos(trueAngle * rad) * s.knots + s.speed
  s.apparent = Math.atan2(across, ahead) / rad
  s.apparentKnots = Math.hypot(across, ahead)
  const angle = Math.abs(s.apparent)
  const side = across >= 0 ? -1 : 1
  const working = side < 0 ? s.port : s.starboard
  const lazy = side < 0 ? s.starboard : s.port
  const trim = (sheet: number, max: number) => 4 + ((100 - sheet) * max) / 100
  const mainLimit = trim(s.sheet, 82)
  const jibLimit = trim(working, 72)
  const backed = lazy > 20
  const ease = 1 - Math.exp(-dt * 3)
  s.boom += (side * Math.min(angle, mainLimit) - s.boom) * ease
  const jibTarget = backed ? -side * (lazy - 20) * 0.34 : side * Math.min(angle, jibLimit)
  s.clew += (jibTarget - s.clew) * ease
  const optimum = clamp((angle - 22) * 0.64, 5, 84)
  const power = (limit: number) =>
    clamp((angle - limit - 4) / 14, 0, 1) * Math.exp(-(((limit - optimum) / 40) ** 2)) * clamp((Math.abs(trueAngle) - 30) / 15, 0, 1)
  s.mainLoad = power(mainLimit)
  s.jibLoad = backed ? 0 : power(jibLimit)
  const drive = (0.62 * s.mainLoad * s.main) / 100 + (0.38 * s.jibLoad * s.jib) / 100
  s.drive = drive
  const target = Math.min(8.4, s.knots * 0.48 * (0.72 + 0.28 * Math.sin(angle * rad)) * drive)
  s.speed += (target - s.speed) * (1 - Math.exp(-dt / 4))
  s.heel += (clamp(across * drive, -23, 23) * rad - s.heel) * ease
  s.x += Math.sin(s.heading * rad) * s.speed * 0.51444 * dt
  s.z -= Math.cos(s.heading * rad) * s.speed * 0.51444 * dt
}

export type PointOfSail = 'noGo' | 'closeHauled' | 'closeReach' | 'beamReach' | 'broadReach' | 'run'

/** Point of sail from the true wind angle off the bow (absolute degrees). */
export function pointOfSail(trueAngleAbs: number): PointOfSail {
  if (trueAngleAbs < 40) return 'noGo'
  if (trueAngleAbs < 60) return 'closeHauled'
  if (trueAngleAbs < 80) return 'closeReach'
  if (trueAngleAbs < 110) return 'beamReach'
  if (trueAngleAbs < 160) return 'broadReach'
  return 'run'
}

export type Tip =
  | 'noWind' | 'raise' | 'noGo' | 'backedStbd' | 'backedPort' | 'trimMain' | 'easeMain' | 'trimJib' | 'easeJib' | 'good'

/** What to tell the sailor right now. */
export function advice(s: SimState): { tack: 'starboard' | 'port' | null; tip: Tip } {
  const angle = wrap(s.wind - s.heading)
  const port = s.apparent >= 0
  const tack = port ? 'starboard' : 'port'
  if (!s.knots) return { tack: null, tip: 'noWind' }
  if (!s.main && !s.jib) return { tack: null, tip: 'raise' }
  if (Math.abs(angle) < 35) return { tack: null, tip: 'noGo' }
  if (s.jib && (port ? s.starboard : s.port) > 20) return { tack, tip: port ? 'backedStbd' : 'backedPort' }
  if (s.main && s.mainLoad < 0.55) return { tack, tip: Math.abs(s.boom) > Math.abs(s.apparent) * 0.56 ? 'trimMain' : 'easeMain' }
  if (s.jib && s.jibLoad < 0.55) return { tack, tip: Math.abs(s.clew) > Math.abs(s.apparent) * 0.56 ? 'trimJib' : 'easeJib' }
  return { tack, tip: 'good' }
}

/**
 * How the telltales on a sail behave, 0 = streaming aft, 1 = lifting or stalled. An eased (luffing) sail lifts the
 * windward telltales; an over-trimmed (stalled) sail lifts the leeward ones; a backed jib makes both flap.
 */
export function telltales(s: SimState, main: boolean): { windward: number; leeward: number } {
  if (!(main ? s.main : s.jib) || s.apparentKnots < 1) return { windward: 0, leeward: 0 }
  if (!main && (s.apparent >= 0 ? s.starboard : s.port) > 20) return { windward: 1, leeward: 1 }
  const bad = clamp((0.6 - (main ? s.mainLoad : s.jibLoad)) / 0.45, 0, 1)
  const eased = Math.abs(main ? s.boom : s.clew) > Math.abs(s.apparent) * 0.56
  return eased ? { windward: bad, leeward: 0 } : { windward: 0, leeward: bad }
}
