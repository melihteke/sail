/** Pure helpers for the sea state and for keeping the scenery around a boat that sails through a fixed world. */
import { clamp } from './sailing'

/** Default sea state, %: a gentle chop as on the sheltered IJ. */
export const SEA_DEFAULT = 25

export type SeaLabel = 'calm' | 'slight' | 'moderate' | 'rough'

/** Wave amplitude multiplier for the sea-state slider (0–100 %); about 1 (a full open-water sea) near 60 %. */
export function seaScale(sea: number) {
  const n = clamp(sea, 0, 100) / 100
  return 0.06 + 1.74 * n ** 1.3
}

export function seaLabel(sea: number): SeaLabel {
  return sea < 13 ? 'calm' : sea < 40 ? 'slight' : sea < 70 ? 'moderate' : 'rough'
}

/** Where the boat may sail relative to the city's centre before the far scenery starts to follow it, metres. */
export interface Area {
  west: number
  east: number
  /** Northern limit (negative z, towards the city) */
  north: number
  /** Southern limit (positive z, away from the city) */
  south: number
}

/**
 * Keeps the boat inside the sailing area of a far landmark: while the boat is inside, `home` (the landmark's
 * world position) stays put so it parallaxes, grows and shrinks; once the boat is outside, `home` is pulled
 * after it by the fraction `k` of the excess per call, so it never gets crossed or lost.
 */
export function recentre(home: { x: number; z: number }, x: number, z: number, area: Area, k: number) {
  const rx = x - home.x, rz = z - home.z
  if (rx > area.east) home.x += (rx - area.east) * k
  else if (rx < area.west) home.x += (rx - area.west) * k
  if (rz > area.south) home.z += (rz - area.south) * k
  else if (rz < area.north) home.z += (rz - area.north) * k
}

/** Wraps a coordinate into the tile of `size` round the boat: [−size/2, size/2). */
export function tile(v: number, size: number) {
  return v - size * Math.floor(v / size + 0.5)
}

/** 1 inside the tile, falling to 0 over the last `band` metres before its edge (where objects are recycled). */
export function edgeFade(dx: number, dz: number, half: number, band: number) {
  return clamp((half - Math.max(Math.abs(dx), Math.abs(dz))) / band, 0, 1)
}
