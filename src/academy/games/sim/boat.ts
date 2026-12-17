import * as T from 'three'
import { rad, type SimState } from './sailing'

export type FlagCode = 'tr' | 'nl' | 'gb'

const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const paint = (color: number) => new T.MeshStandardMaterial({ color, roughness: 0.43, side: T.DoubleSide })
const white = paint(0xf7f5ed), navy = paint(0x102e49), steel = paint(0x9eaeb5), teak = paint(0xc68c57)
export const colors: Record<'main' | 'jib' | 'sheet' | 'port' | 'starboard', string> = {
  main: '#ffbd54', jib: '#68ead3', sheet: '#65beff', port: '#ff7279', starboard: '#72ed92',
}

/** Sail number on the mainsail, like a real national sail number. */
const SAIL_NUMBER: Record<FlagCode, string> = { tr: 'TUR 27', nl: 'NED 27', gb: 'GBR 27' }

/** Draws a national flag on a 3:2 canvas (Turkey, the Netherlands, the United Kingdom). */
export function drawFlag(g: CanvasRenderingContext2D, code: FlagCode, w: number, h: number) {
  g.save()
  if (code === 'nl') {
    g.fillStyle = '#ae1c28'
    g.fillRect(0, 0, w, h / 3)
    g.fillStyle = '#ffffff'
    g.fillRect(0, h / 3, w, h / 3)
    g.fillStyle = '#21468b'
    g.fillRect(0, (2 * h) / 3, w, h / 3)
  } else if (code === 'tr') {
    // Turkish flag law: G = hoist; crescent centre 1/2 G from the hoist, radius 1/4 G; inner circle 1/16 G further
    // with radius 0.2 G; star circle (radius 1/8 G) begins 1/3 G beyond the inner circle's centre.
    const G = h, cy = h / 2, x0 = G / 2, xi = x0 + G / 16, r = G / 8, sx = xi + G / 3 + r
    g.fillStyle = '#e30a17'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#ffffff'
    g.beginPath()
    g.arc(x0, cy, G / 4, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#e30a17'
    g.beginPath()
    g.arc(xi, cy, G * 0.2, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#ffffff'
    g.beginPath()
    for (let i = 0; i < 10; i++) {
      const a = Math.PI + (i * Math.PI) / 5
      const rr = i % 2 ? r * 0.382 : r
      g.lineTo(sx + rr * Math.cos(a), cy + rr * Math.sin(a))
    }
    g.closePath()
    g.fill()
  } else {
    // Union Flag: white saltire, counterchanged red saltire, then the St George cross.
    const t = h / 15
    g.fillStyle = '#012169'
    g.fillRect(0, 0, w, h)
    g.strokeStyle = '#ffffff'
    g.lineWidth = t * 3
    g.beginPath()
    g.moveTo(0, 0)
    g.lineTo(w, h)
    g.moveTo(w, 0)
    g.lineTo(0, h)
    g.stroke()
    g.strokeStyle = '#c8102e'
    g.lineWidth = t
    for (const [cx, cy] of [[0, 0], [w, 0], [w, h], [0, h]]) {
      const len = Math.hypot(cx - w / 2, cy - h / 2)
      const dx = (cx - w / 2) / len, dy = (cy - h / 2) / len
      // Same rotational offset on every arm gives the counterchange.
      const ox = dy * t, oy = -dx * t
      g.beginPath()
      g.moveTo(w / 2 + ox, h / 2 + oy)
      g.lineTo(cx + ox, cy + oy)
      g.stroke()
    }
    g.fillStyle = '#ffffff'
    g.fillRect(w / 2 - t * 2.5, 0, t * 5, h)
    g.fillRect(0, h / 2 - t * 2.5, w, t * 5)
    g.fillStyle = '#c8102e'
    g.fillRect(w / 2 - t * 1.5, 0, t * 3, h)
    g.fillRect(0, h / 2 - t * 1.5, w, t * 3)
  }
  g.restore()
}
/** Sail cloth texture: panels, a blue/teal foot band, and on the main the national sail number. */
function cloth(main: boolean) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 1024
  const g = c.getContext('2d')!
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  const draw = (code: FlagCode) => {
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = '#fff9ea'
    g.fillRect(0, 0, 512, 1024)
    g.fillStyle = '#163c58'
    g.fillRect(0, 895, 512, 45)
    g.fillRect(0, 949, 512, 9)
    g.fillStyle = '#15adba'
    g.fillRect(0, 868, 512, 18)
    g.strokeStyle = '#a7a497'
    g.lineWidth = 1
    for (let y = 0; y <= 1024; y += 96) {
      g.beginPath()
      g.moveTo(0, y)
      g.lineTo(512, y + 40)
      g.stroke()
    }
    g.lineWidth = 9
    g.strokeRect(0, 0, 512, 1024)
    if (main) {
      g.fillStyle = '#193952'
      g.font = 'bold 74px Arial'
      g.translate(512, 0)
      g.scale(-1, 1)
      g.fillText(SAIL_NUMBER[code], 70, 462)
    }
    map.needsUpdate = true
  }
  return { material: new T.MeshStandardMaterial({ map, side: T.DoubleSide, roughness: 0.88 }), draw }
}

/** Builds the yacht; returns a per-frame pose/rig update and a function to change the national flag. */
export function yacht(scene: T.Scene) {
  const boat = new T.Group()
  scene.add(boat)
  function mesh(geometry: T.BufferGeometry, material: T.Material) {
    const m = new T.Mesh(geometry, material)
    m.castShadow = m.receiveShadow = true
    boat.add(m)
    return m
  }
  function box(x: number, y: number, z: number, w: number, h: number, l: number, mat: T.Material) {
    const m = mesh(new T.BoxGeometry(w, h, l), mat)
    m.position.set(x, y, z)
    return m
  }
  function rod(a: T.Vector3, b: T.Vector3, r: number, mat: T.Material) {
    const m = mesh(new T.CylinderGeometry(r, r, 1, 10), mat)
    function place(start: T.Vector3, end: T.Vector3) {
      m.position.lerpVectors(start, end, 0.5)
      m.scale.y = Math.max(1e-4, start.distanceTo(end))
      m.quaternion.setFromUnitVectors(V(0, 1, 0), end.clone().sub(start).normalize())
    }
    place(a, b)
    return place
  }
  type Shape = (u: number, v: number) => T.Vector3
  function surface(cols: number, rows: number, mat: T.Material, shape?: Shape) {
    const geo = new T.PlaneGeometry(1, 1, cols, rows)
    const m = mesh(geo, mat)
    function bend(fn: Shape) {
      const p = geo.attributes.position as T.BufferAttribute
      for (let j = 0; j <= rows; j++)
        for (let i = 0; i <= cols; i++) {
          const v = fn(i / cols, 1 - j / rows)
          p.setXYZ(j * (cols + 1) + i, v.x, v.y, v.z)
        }
      p.needsUpdate = true
      geo.computeVertexNormals()
      geo.computeBoundingSphere()
    }
    if (shape) bend(shape)
    return { m, bend }
  }
  const width = (u: number) => 1.72 * Math.sin(u * 2.35) ** 0.83
  const edge = (u: number, side: number) => V(side * width(u), 1.04 + 0.21 * (1 - u) ** 3, 10 * u - 5.3)
  const hull = (u: number, v: number, side: number) => {
    const p = edge(u, side)
    p.x *= 1 - 0.1 * v - 0.89 * v ** 4
    p.y -= v * (1.79 - 0.47 * (2 * u - 1) ** 4)
    p.z += v * (0.57 - 1.1 * u)
    return p
  }
  surface(60, 2, white, (u, v) => edge(u, 2 * v - 1))
  surface(12, 24, white, (u, v) => hull(1, v, 2 * u - 1))
  for (const side of [-1, 1]) {
    surface(60, 24, white, (u, v) => hull(u, v, side))
    for (const [start, end, mat] of [[0.08, 0.109, teak], [0.135, 0.42, navy], [0.56, 0.59, navy]] as const) {
      surface(60, 3, mat, (u, v) => {
        const p = hull(u, start + v * (end - start), side)
        p.x += side * 0.009
        return p
      })
    }
    let prev: T.Vector3 | undefined
    for (let i = 0; i <= 10; i++) {
      const base = edge(i / 10, side), top = base.clone().add(V(0, 0.54, 0))
      rod(base, top, 0.017, steel)
      if (prev) rod(prev, top, 0.009, steel)
      prev = top
    }
    rod(V(0, 12, -1.1), edge(0.51, side), 0.012, steel)
    rod(V(0, 7, -1.1), V(side * 1.18, 7.1, -1.1), 0.038, steel)
    rod(V(side * 1.18, 7.1, -1.1), edge(0.45, side), 0.012, steel)
    box(side * 0.97, 1.32, 0.21, 0.055, 0.24, 2.65, navy)
    box(side * 1.03, 1.2, 2.9, 0.39, 0.35, 2.68, white)
    box(side * 1.03, 1.39, 2.9, 0.37, 0.04, 2.6, teak)
    rod(V(side * 1.18, 1.36, 1.98), V(side * 1.18, 1.61, 1.98), 0.108, steel)
  }
  box(0, 1.28, 0.2, 1.92, 0.48, 3.08, white)
  box(0, 1.54, 0.2, 2, 0.09, 3.17, white)
  box(0, 1.58, 0.4, 1.2, 0.05, 1.2, navy)
  box(0, 1.36, 1.76, 1, 0.43, 0.08, teak)
  for (let i = -7; i <= 7; i++) box(i * 0.107, 1.06, 3.16, 0.101, 0.04, 2.78, teak)
  box(0, 1.34, 3.61, 0.21, 0.56, 0.23, white)
  const wheel = mesh(new T.TorusGeometry(0.49, 0.028, 8, 48), steel)
  wheel.position.set(0, 1.69, 3.73)
  for (let i = 0; i < 8; i++) rod(wheel.position, V(0.49 * Math.sin((i * Math.PI) / 4), 1.69 + 0.49 * Math.cos((i * Math.PI) / 4), 3.73), 0.012, steel)
  const mast = V(0, 13, -1.1), gooseneck = V(0, 2.28, -1.1), bow = V(0, 1.32, -5.17)
  rod(V(0, 1, -1.1), mast, 0.085, steel)
  rod(bow, V(0, 11.96, -1.1), 0.016, steel)
  rod(mast, V(0, 1.1, 4.64), 0.012, steel)
  const boom = rod(gooseneck, V(0, 2.28, 3), 0.075, white)
  const rope = (key: keyof typeof colors) => new T.MeshBasicMaterial({ color: colors[key] })
  const moving = (key: keyof typeof colors) => rod(bow, mast, 0.026, rope(key))
  const mainSheet = moving('sheet')
  function jibSheet(key: 'port' | 'starboard', side: number) {
    const winch = V(side * 1.18, 1.61, 1.98)
    const fairlead = V(side * 1.42, 1.18, 0.86)
    rod(fairlead, winch, 0.026, rope(key))
    const sections = Array.from({ length: 8 }, () => moving(key))
    return (front: T.Vector3, tension: number) => {
      let start = front
      sections.forEach((place, i) => {
        const u = (i + 1) / sections.length
        const end = front.clone().lerp(fairlead, u)
        const slack = Math.sin(u * Math.PI) * Math.max(0, 1 - tension / 30)
        end.y = Math.max(1.12, end.y - 0.28 * slack)
        end.x += side * 0.46 * slack
        place(start, end)
        start = end
      })
    }
  }
  const port = jibSheet('port', -1), starboard = jibSheet('starboard', 1)
  const fabrics: ((code: FlagCode) => void)[] = []
  function sail(main: boolean) {
    const key = main ? 'main' : 'jib'
    const fabric = cloth(main)
    fabrics.push(fabric.draw)
    const { m, bend } = surface(20, 32, fabric.material)
    const tack = main ? gooseneck : bow
    const head = V(0, main ? 12.88 : 11.96, -1.1)
    const halyard = moving(key)
    const x = main ? 0.1 : -0.1
    rod(V(x, head.y, -1.1), V(x, 1.65, -1.1), 0.019, rope(key))
    rod(V(x, 1.65, -1.1), V(x * 7, 1.65, 1.8), 0.019, rope(key))
    return (s: SimState, t: number) => {
      const hoist = s[key] / 100
      const angle = (main ? s.boom : s.clew) * rad
      const tip = tack.clone().lerp(head, hoist)
      halyard(head, tip)
      const foot = V(Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(main ? 4.26 : 3.91)
      foot.y = main ? 0.06 : 0.47 * hoist
      const clew = tack.clone().add(foot)
      m.visible = hoist > 0
      const load = main ? s.mainLoad : s.jibLoad
      const side = s.apparent > 0 ? -1 : 1
      if (m.visible)
        bend((u, v) => {
          const p = tack.clone().lerp(tip, v).addScaledVector(foot, u * (1 - v))
          const draft = Math.sin(u * Math.PI) * (1 - v) * Math.min(1, hoist * 5)
          const flutter = Math.sin(t * 14 - v * 19 - u * 5) * (1 - load) * 0.13 * u * (1 - v)
          const curve = side * (draft * (0.09 + 0.39 * load) + flutter) * Math.min(1, s.knots / 6)
          p.x += Math.cos(angle) * curve
          p.z -= Math.sin(angle) * curve
          return p
        })
      return clew
    }
  }
  const main = sail(true), jib = sail(false)
  const vane = rod(mast, bow, 0.049, rope('main'))

  // Ensign on a short staff at the stern, streaming with the apparent wind.
  const staffBase = V(0.42, 1.25, 4.55), staffTop = V(0.6, 2.75, 4.95)
  rod(staffBase, staffTop, 0.022, teak)
  const flagCanvas = document.createElement('canvas')
  flagCanvas.width = 300
  flagCanvas.height = 200
  const flagMap = new T.CanvasTexture(flagCanvas)
  flagMap.colorSpace = T.SRGBColorSpace
  flagMap.anisotropy = 4
  const flagCols = 14, flagRows = 6, flagW = 1.05, flagH = 0.7
  const flagGeo = new T.PlaneGeometry(1, 1, flagCols, flagRows)
  const flag = new T.Mesh(flagGeo, new T.MeshStandardMaterial({ map: flagMap, side: T.DoubleSide, roughness: 0.8 }))
  flag.castShadow = true
  boat.add(flag)
  function waveFlag(s: SimState, t: number) {
    // Flies downwind of the apparent wind; the vane on the masthead uses the same direction.
    const dir = V(-Math.sin(s.apparent * rad), 0, Math.cos(s.apparent * rad))
    const across = V(-dir.z, 0, dir.x)
    const strength = Math.min(1, s.apparentKnots / 8)
    const p = flagGeo.attributes.position as T.BufferAttribute
    for (let j = 0; j <= flagRows; j++)
      for (let i = 0; i <= flagCols; i++) {
        const u = i / flagCols, v = 1 - j / flagRows
        const droop = (1 - strength) * u * 0.55
        const ripple = Math.sin(t * (6 + 6 * strength) - u * 7 + v * 1.5) * 0.09 * u
        const q = staffTop.clone().addScaledVector(dir, u * flagW * (1 - 0.35 * (1 - strength)))
        q.y -= v * flagH + droop
        q.addScaledVector(across, ripple)
        p.setXYZ(j * (flagCols + 1) + i, q.x, q.y, q.z)
      }
    p.needsUpdate = true
    flagGeo.computeVertexNormals()
    flagGeo.computeBoundingSphere()
  }

  function setFlag(code: FlagCode) {
    const g = flagCanvas.getContext('2d')!
    drawFlag(g, code, flagCanvas.width, flagCanvas.height)
    flagMap.needsUpdate = true
    fabrics.forEach((draw) => draw(code))
  }
  setFlag('gb')

  const update = (s: SimState, t: number, height: number) => {
    boat.position.y = height
    boat.rotation.set(0.018 * Math.sin(t * 1.53), -s.heading * rad, s.heel + 0.024 * Math.sin(t * 1.9), 'YXZ')
    const end = main(s, t), front = jib(s, t)
    boom(gooseneck, end)
    mainSheet(gooseneck.clone().lerp(end, 0.82), V(0, 1.2, 2.47))
    port(front, s.port)
    starboard(front, s.starboard)
    vane(mast, V(-Math.sin(s.apparent * rad), 13 + 0.04 * Math.sin(t * 10), -1.1 + Math.cos(s.apparent * rad)))
    waveFlag(s, t)
  }
  return { update, setFlag, group: boat }
}
