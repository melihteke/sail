import * as T from 'three'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { painted } from './amsterdam'
import { rad, type SimState } from './sailing'
import { edgeFade, tile } from './scenery'

/**
 * Things floating in the world that the boat sails past at its real speed: IALA-A lateral and cardinal buoys, a
 * special mark and a couple of yachts at anchor further out (a 320 m tile), mooring and pot floats and bits of
 * driftwood close by (a 90 m tile). Each tile repeats round the boat, so there is always something in view; objects
 * shrink and sink over the last metres before the tile edge, where they are recycled to the other side.
 */

const RED = 0xc4221c, GREEN = 0x16843a, YELLOW = 0xf0c21a, BLACK = 0x1a1c1f, WHITE = 0xecebe6, ORANGE = 0xff6418
const STEEL = 0x9aa1a7, WOOD = 0x6b5640, NAVY = 0x1f3550

/** One flat-coloured part, positioned; uv is dropped so every part merges. */
function part(geo: T.BufferGeometry, color: number, y = 0, x = 0, z = 0) {
  geo.deleteAttribute('uv')
  geo.translate(x, y, z)
  return painted(geo, color)
}

function merged(parts: T.BufferGeometry[]) {
  const g = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  return g
}

type Topmark = 'can' | 'cone' | 'north' | 'south' | 'cross'

/** Pillar buoy: float, tapering body in one or two colours, light and topmark. */
function buoy(lower: number, upper: number, top: number, mark: Topmark) {
  const parts = [
    part(new T.CylinderGeometry(0.72, 0.82, 1, 16), lower, 0.1),
    part(new T.CylinderGeometry(0.86, 0.86, 0.14, 16), 0x2a2a2a, 0.12),
    part(new T.CylinderGeometry(0.2, 0.42, 0.95, 10), lower, 1.07),
    part(new T.CylinderGeometry(0.12, 0.2, 0.9, 10), upper, 1.99),
    part(new T.CylinderGeometry(0.44, 0.44, 0.06, 12), STEEL, 2.47),
    part(new T.CylinderGeometry(0.09, 0.09, 0.22, 8), 0xfff3c4, 2.61),
  ]
  const y = 2.98
  if (mark === 'can') parts.push(part(new T.CylinderGeometry(0.24, 0.24, 0.46, 12), top, y))
  else if (mark === 'cone') parts.push(part(new T.ConeGeometry(0.3, 0.5, 12), top, y))
  else if (mark === 'cross') {
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      const bar = new T.BoxGeometry(0.62, 0.11, 0.11)
      bar.rotateZ(a)
      parts.push(part(bar, top, y))
    }
  } else {
    // Cardinal topmarks: two black cones, both up for north, both down for south.
    for (const dy of [0, 0.5]) {
      const cone = new T.ConeGeometry(0.26, 0.4, 12)
      if (mark === 'south') cone.rotateZ(Math.PI)
      parts.push(part(cone, top, y - 0.12 + dy))
    }
  }
  parts.push(part(new T.CylinderGeometry(0.025, 0.025, 0.5, 4), STEEL, 2.7))
  return merged(parts)
}

/** Mooring buoy: a round float with a pick-up ring. */
function mooring(color: number) {
  const ring = new T.TorusGeometry(0.13, 0.025, 6, 12)
  ring.rotateX(Math.PI / 2)
  return merged([part(new T.SphereGeometry(0.42, 16, 10), color, 0.12), part(ring, STEEL, 0.56)])
}

/** Fishing-pot marker: small float with a stick and a flag. */
function potFlag() {
  const flag = new T.PlaneGeometry(0.34, 0.24)
  flag.rotateY(Math.PI / 2)
  return merged([
    part(new T.CylinderGeometry(0.18, 0.18, 0.32, 10), ORANGE, 0.05),
    part(new T.CylinderGeometry(0.018, 0.018, 1.4, 4), BLACK, 0.85),
    part(flag, BLACK, 1.42, 0, 0.17),
  ])
}

function driftwood(plank: boolean) {
  const geo = plank ? new T.BoxGeometry(0.2, 0.05, 1) : new T.CylinderGeometry(0.07, 0.09, 1.3, 7)
  if (!plank) geo.rotateX(Math.PI / 2)
  return merged([part(geo, plank ? 0x8a7660 : WOOD, 0.01)])
}

/** A small yacht at anchor with its sails furled (bow towards −z). */
function anchored(hull: number) {
  const pts = [
    [0, 1, -4.4], [1.25, 1, -1.6], [-1.25, 1, -1.6], [1.3, 1, 1.6], [-1.3, 1, 1.6], [1.05, 1, 4], [-1.05, 1, 4],
    [0, -0.25, -3.8], [0.85, -0.3, -1.2], [-0.85, -0.3, -1.2], [0.8, -0.3, 2.4], [-0.8, -0.3, 2.4], [0.55, 0, 4], [-0.55, 0, 4],
  ].map(([x, y, z]) => new T.Vector3(x, y, z))
  const keel = new T.BoxGeometry(0.16, 1.2, 1.3)
  const mast = new T.CylinderGeometry(0.06, 0.08, 11, 6)
  const cover = new T.CylinderGeometry(0.2, 0.14, 3.2, 8)
  cover.rotateX(Math.PI / 2)
  return merged([
    part(new ConvexGeometry(pts), hull, 0.05),
    part(keel, BLACK, -0.85, 0, 0.3),
    part(new T.BoxGeometry(1.7, 0.55, 2.6), WHITE, 1.3, 0, 0.2),
    part(mast, STEEL, 6.5, 0, -0.6),
    part(cover, NAVY, 2.05, 0, 1.1),
  ])
}

interface Item {
  mesh: T.Mesh
  x: number
  z: number
  size: number
  /** Radius kept clear of Caria's hull. */
  r: number
  /** How much it tilts with the waves (0–1); anchored yachts swing to the wind. */
  tilt: number
  swing: boolean
  normal: T.Vector3
  yaw: number
}

const FAR = 320, NEAR = 90

export function marks(scene: T.Scene) {
  const group = new T.Group()
  scene.add(group)
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, side: T.DoubleSide })
  const geos = {
    port: buoy(RED, RED, RED, 'can'),
    starboard: buoy(GREEN, GREEN, GREEN, 'cone'),
    north: buoy(YELLOW, BLACK, BLACK, 'north'),
    south: buoy(BLACK, YELLOW, BLACK, 'south'),
    special: buoy(YELLOW, YELLOW, YELLOW, 'cross'),
    orange: mooring(ORANGE),
    white: mooring(WHITE),
    pot: potFlag(),
    log: driftwood(false),
    plank: driftwood(true),
    yachtWhite: anchored(WHITE),
    yachtBlue: anchored(NAVY),
  }
  type Kind = keyof typeof geos
  const items: Item[] = []
  const add = (kind: Kind, x: number, z: number, size: number, r: number, tilt: number) => {
    const mesh = new T.Mesh(geos[kind], mat)
    mesh.matrixAutoUpdate = true
    group.add(mesh)
    items.push({ mesh, x, z, size, r, tilt, swing: kind.startsWith('yacht'), normal: new T.Vector3(0, 1, 0), yaw: (x * 7 + z * 3) % 6.28 })
  }
  // A buoyed fairway ahead of the start, more marks scattered round it, and two yachts at anchor.
  const far: [Kind, number, number][] = [
    ['port', -26, -72], ['starboard', 30, -68], ['port', -38, 92], ['starboard', 24, 98],
    ['port', 104, 124], ['starboard', -92, -138], ['north', 122, -24], ['south', -128, 38], ['special', 62, 146],
  ]
  for (const [kind, x, z] of far) add(kind, x, z, FAR, 1, 0.8)
  add('yachtWhite', -64, 26, FAR, 4.6, 0.45)
  add('yachtBlue', 78, 54, FAR, 4.6, 0.45)
  add('yachtWhite', 142, -128, FAR, 4.6, 0.45)
  const near: [Kind, number, number][] = [
    ['orange', 13, -26], ['orange', -31, 11], ['white', 36, 31], ['orange', -16, -41], ['white', 6, 39],
    ['pot', 26, -9], ['pot', -39, -30], ['log', -21, 25], ['log', 41, -36], ['log', -6, -17], ['plank', 18, 13], ['plank', -41, 41],
  ]
  for (const [kind, x, z] of near) add(kind, x, z, NEAR, 0.6, 1)

  const up = new T.Vector3(0, 1, 0), n = new T.Vector3(), qTilt = new T.Quaternion(), qYaw = new T.Quaternion()
  let ready = false

  /** `heightAt` takes positions relative to the boat (scene coordinates). */
  function update(s: SimState, dt: number, heightAt: (x: number, z: number) => number, windFrom: number) {
    const hx = Math.sin(s.heading * rad), hz = -Math.cos(s.heading * rad)
    const k = ready ? 1 - Math.exp(-dt * 5) : 1
    for (const it of items) {
      let x = tile(it.x - s.x, it.size), z = tile(it.z - s.z, it.size)
      const fade = T.MathUtils.smoothstep(edgeFade(x, z, it.size / 2, it.size > 100 ? 30 : 10), 0, 1)
      it.mesh.visible = fade > 0.01
      if (!it.mesh.visible) continue
      // Keep clear of Caria: slide anything in the way out along her side.
      const fwd = x * hx + z * hz, side = x * -hz + z * hx
      const along = T.MathUtils.clamp(fwd, -4.8, 4.8)
      const gap = Math.hypot(fwd - along, side), clear = it.r + 1.7
      if (gap < clear) {
        const sx = gap > 1e-3 ? (side / gap) * clear : clear, fx = gap > 1e-3 ? ((fwd - along) / gap) * clear : 0
        const f = along + fx
        x = f * hx - sx * hz
        z = f * hz + sx * hx
      }
      const y = heightAt(x, z)
      n.set(heightAt(x - 0.7, z) - heightAt(x + 0.7, z), 1.4, heightAt(x, z - 0.7) - heightAt(x, z + 0.7)).normalize()
      n.lerp(up, 1 - it.tilt)
      it.normal.lerp(n, k).normalize()
      // Yachts at anchor slowly swing bow to the wind.
      if (it.swing) it.yaw += (T.MathUtils.euclideanModulo(-windFrom * rad - it.yaw + Math.PI, Math.PI * 2) - Math.PI) * (ready ? 1 - Math.exp(-dt * 0.12) : 1)
      qTilt.setFromUnitVectors(up, it.normal)
      qYaw.setFromAxisAngle(up, it.yaw)
      it.mesh.quaternion.multiplyQuaternions(qTilt, qYaw)
      it.mesh.position.set(x, y - (1 - fade) * 1.2, z)
      it.mesh.scale.setScalar(0.3 + 0.7 * fade)
    }
    ready = true
  }
  return { update, group }
}
