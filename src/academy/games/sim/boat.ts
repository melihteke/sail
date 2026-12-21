import * as T from 'three'
import { rad, telltales, type SimState } from './sailing'

export type FlagCode = 'tr' | 'nl' | 'gb'

const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const paint = (color: number, roughness = 0.43) => new T.MeshStandardMaterial({ color, roughness, side: T.DoubleSide })
const gloss = (color: number) =>
  new T.MeshPhysicalMaterial({ color, roughness: 0.24, clearcoat: 0.8, clearcoatRoughness: 0.1, side: T.DoubleSide })
const gelcoat = gloss(0xf6f4ee), navy = gloss(0x0f2b45), antifouling = paint(0x7a2922, 0.85), deck = paint(0xe6e3d8, 0.72)
const teak = paint(0xb88452, 0.78)
const steel = new T.MeshStandardMaterial({ color: 0xdfe6ea, metalness: 0.95, roughness: 0.26 })
const spar = new T.MeshStandardMaterial({ color: 0xc4cbd0, metalness: 0.7, roughness: 0.38 })
const glass = new T.MeshStandardMaterial({ color: 0x0b141b, metalness: 0.4, roughness: 0.06 })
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
/**
 * Sail cloth texture: cross-cut panels, leech tape, batten pockets, corner patches and on the main the sail number.
 * The canvas holds two halves, one per face of the sail, so the number reads correctly from both sides (starboard
 * higher, port lower, as on real sails) with the other side's number showing faintly through the cloth.
 */
function cloth(main: boolean) {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 1024
  const g = c.getContext('2d')!
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  const number = (text: string, y: number, mirrored: boolean, alpha: number) => {
    g.save()
    g.globalAlpha = alpha
    g.fillStyle = '#193952'
    g.font = 'bold 74px Arial'
    if (mirrored) {
      g.translate(512, 0)
      g.scale(-1, 1)
    }
    g.fillText(text, 70, y)
    g.restore()
  }
  const draw = (code: FlagCode) => {
    for (const half of [0, 1]) {
      g.setTransform(1, 0, 0, 1, half * 512, 0)
      base()
      if (main) {
        number(SAIL_NUMBER[code], 430, half === 0, half === 0 ? 1 : 0.16)
        number(SAIL_NUMBER[code], 560, half === 0, half === 0 ? 0.16 : 1)
      }
    }
    map.needsUpdate = true
  }
  const base = () => {
    g.fillStyle = '#fbf6e8'
    g.fillRect(0, 0, 512, 1024)
    // Panels: slightly different shades of Dacron with double-stitched seams.
    for (let y = -40, k = 0; y <= 1024; y += 92, k++) {
      g.fillStyle = k % 2 ? 'rgba(120,110,90,0.035)' : 'rgba(255,255,255,0.05)'
      g.beginPath()
      g.moveTo(0, y)
      g.lineTo(512, y + 46)
      g.lineTo(512, y + 138)
      g.lineTo(0, y + 92)
      g.fill()
      g.strokeStyle = 'rgba(120,112,95,0.55)'
      g.lineWidth = 1.2
      for (const d of [0, 4]) {
        g.beginPath()
        g.moveTo(0, y + d)
        g.lineTo(512, y + 46 + d)
        g.stroke()
      }
    }
    g.fillStyle = '#163c58'
    g.fillRect(0, 895, 512, 45)
    g.fillRect(0, 949, 512, 9)
    g.fillStyle = '#15adba'
    g.fillRect(0, 868, 512, 18)
    // Reinforcement patches at tack, clew and head.
    g.fillStyle = 'rgba(205,195,170,0.22)'
    for (const [x, y, r] of [[0, 1024, 95], [512, 1024, 85], [256, 0, 150]] as const) {
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
      g.fill()
    }
    // Leech and luff tapes.
    g.fillStyle = 'rgba(150,140,120,0.6)'
    g.fillRect(500, 0, 12, 1024)
    g.fillRect(0, 0, 8, 1024)
    if (main) {
      g.fillStyle = 'rgba(120,112,95,0.5)'
      for (const y of [180, 360, 540, 720]) g.fillRect(380, y, 132, 11)
    }
  }
  const material = new T.MeshStandardMaterial({ map, side: T.DoubleSide, roughness: 0.82 })
  translucent(material, 0.42, true)
  return { material, draw }
}

/**
 * Lets sunlight through thin cloth: the shaded side of a sail glows when the sun is behind it. With twoSided the
 * map's right half shows on front faces and its left half on back faces.
 */
function translucent(material: T.MeshStandardMaterial, amount: number, twoSided = false) {
  material.customProgramCacheKey = () => `cloth-${amount}-${twoSided}`
  material.onBeforeCompile = (shader) => {
    if (twoSided)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        'diffuseColor *= texture2D( map, vec2( vMapUv.x * 0.5 + ( gl_FrontFacing ? 0.5 : 0.0 ), vMapUv.y ) );',
      )
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color
          * max(0., -dot(normal, directionalLights[0].direction)) * ${amount.toFixed(2)};
      #endif`,
    )
  }
}

/** Canvas texture for painted lettering (transparent background). */
function lettering(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  draw(g)
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return new T.MeshStandardMaterial({
    map, transparent: true, depthWrite: false, roughness: 0.3, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2,
  })
}

const NAME = 'CARIA'
const HOME_PORT = 'AMSTERDAM'

/** Builds the yacht; returns a per-frame pose/rig update and a function to change the national flag. */
export function yacht(scene: T.Scene) {
  const boat = new T.Group()
  scene.add(boat)
  const spaced = (g: CanvasRenderingContext2D, text: string, cx: number, y: number, gap: number, stroke?: string) => {
    const widths = [...text].map((ch) => g.measureText(ch).width)
    let x = cx - (widths.reduce((a, b) => a + b, 0) + gap * (text.length - 1)) / 2
    ;[...text].forEach((ch, i) => {
      if (stroke) g.strokeText(ch, x, y)
      g.fillText(ch, x, y)
      x += widths[i]! + gap
    })
  }
  const nameSide = lettering(1024, 200, (g) => {
    g.font = 'italic bold 150px Georgia, "Times New Roman", serif'
    g.textBaseline = 'middle'
    g.fillStyle = '#f4ecd6'
    g.strokeStyle = '#c69a3e'
    g.lineWidth = 4
    spaced(g, NAME, 512, 104, 22, '#c69a3e')
  })
  const nameTransom = lettering(1024, 340, (g) => {
    g.textBaseline = 'middle'
    g.fillStyle = '#0f2b45'
    g.font = 'italic bold 172px Georgia, "Times New Roman", serif'
    spaced(g, NAME, 512, 140, 26)
    g.font = 'bold 58px Georgia, "Times New Roman", serif'
    spaced(g, HOME_PORT, 512, 272, 16)
    g.fillRect(250, 222, 524, 4)
  })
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
  // Hull: glossy gelcoat topsides, red antifouling below the boot stripe.
  const WL = 0.585, WL_TRANSOM = 0.78
  surface(60, 2, deck, (u, v) => edge(u, 2 * v - 1))
  surface(12, 16, gelcoat, (u, v) => hull(1, v * WL_TRANSOM, 2 * u - 1))
  surface(12, 6, antifouling, (u, v) => hull(1, WL_TRANSOM + v * (1 - WL_TRANSOM), 2 * u - 1))
  for (const side of [-1, 1]) {
    surface(60, 16, gelcoat, (u, v) => hull(u, v * WL, side))
    surface(60, 10, antifouling, (u, v) => hull(u, WL + v * (1 - WL), side))
    for (const [start, end, mat] of [[0.08, 0.109, teak], [0.135, 0.42, navy], [0.555, 0.59, navy]] as const) {
      surface(60, 3, mat, (u, v) => {
        const p = hull(u, start + v * (end - start), side)
        p.x += side * 0.009
        return p
      })
    }
    // The name on the dark topside band, on the aft quarter, reading the right way round on both sides.
    const name = surface(24, 4, nameSide, (u, v) => {
      const along = side > 0 ? 0.86 - u * 0.26 : 0.6 + u * 0.26
      const p = hull(along, 0.15 + (1 - v) * 0.25, side)
      p.x += side * 0.016
      return p
    })
    name.m.castShadow = false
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
    box(side * 1.03, 1.2, 2.9, 0.39, 0.35, 2.68, deck)
    box(side * 1.03, 1.39, 2.9, 0.37, 0.04, 2.6, teak)
    rod(V(side * 1.18, 1.36, 1.98), V(side * 1.18, 1.61, 1.98), 0.108, steel)
  }
  // Transom: name with the home port underneath.
  const transomName = surface(16, 6, nameTransom, (u, v) => {
    const p = hull(1, 0.1 + (1 - v) * 0.46, 2 * (0.1 + u * 0.8) - 1)
    p.z += 0.016
    return p
  })
  transomName.m.castShadow = false
  box(0, 1.28, 0.2, 1.92, 0.48, 3.08, gelcoat)
  box(0, 1.54, 0.2, 2, 0.09, 3.17, gelcoat)
  // Coachroof windows.
  for (const side of [-1, 1]) box(side * 0.965, 1.3, 0.35, 0.02, 0.16, 1.9, glass)
  box(0, 1.58, 0.4, 1.2, 0.05, 1.2, navy)
  box(0, 1.36, 1.76, 1, 0.43, 0.08, teak)
  for (let i = -7; i <= 7; i++) box(i * 0.107, 1.06, 3.16, 0.101, 0.04, 2.78, teak)
  box(0, 1.34, 3.61, 0.21, 0.56, 0.23, gelcoat)
  const wheel = mesh(new T.TorusGeometry(0.49, 0.028, 8, 48), steel)
  wheel.position.set(0, 1.69, 3.73)
  for (let i = 0; i < 8; i++) rod(wheel.position, V(0.49 * Math.sin((i * Math.PI) / 4), 1.69 + 0.49 * Math.cos((i * Math.PI) / 4), 3.73), 0.012, steel)
  const mast = V(0, 13, -1.1), gooseneck = V(0, 2.28, -1.1), bow = V(0, 1.32, -5.17)
  rod(V(0, 1, -1.1), mast, 0.085, spar)
  rod(bow, V(0, 11.96, -1.1), 0.016, steel)
  rod(mast, V(0, 1.1, 4.64), 0.012, steel)
  const boom = rod(gooseneck, V(0, 2.28, 3), 0.075, spar)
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
    const state = { shape: ((u, v) => tack.clone().lerp(head, v).add(V(0, 0, u))) as Shape, normal: V(1, 0, 0), side: 1, on: false }
    const update = (s: SimState, t: number) => {
      const hoist = s[key] / 100
      const angle = (main ? s.boom : s.clew) * rad
      const tip = tack.clone().lerp(head, hoist)
      halyard(head, tip)
      const foot = V(Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(main ? 4.26 : 3.91)
      foot.y = main ? 0.06 : 0.47 * hoist
      const clew = tack.clone().add(foot)
      m.visible = state.on = hoist > 0
      const load = main ? s.mainLoad : s.jibLoad
      const side = s.apparent > 0 ? -1 : 1
      state.side = side
      state.normal.set(Math.cos(angle), 0, -Math.sin(angle))
      state.shape = (u, v) => {
        const p = tack.clone().lerp(tip, v).addScaledVector(foot, u * (1 - v))
        const draft = Math.sin(u * Math.PI) * (1 - v) * Math.min(1, hoist * 5)
        const flutter = Math.sin(t * 14 - v * 19 - u * 5) * (1 - load) * 0.13 * u * (1 - v)
        const curve = side * (draft * (0.09 + 0.39 * load) + flutter) * Math.min(1, s.knots / 6)
        p.x += Math.cos(angle) * curve
        p.z -= Math.sin(angle) * curve
        return p
      }
      if (m.visible) bend(state.shape)
      return clew
    }
    return { update, state }
  }
  const main = sail(true), jib = sail(false)
  const vane = rod(mast, bow, 0.049, rope('main'))

  // Telltales: red/green wool on both sides of the jib luff, three on the main leech. They stream aft when the
  // sail is trimmed right and lift or flutter when it luffs or stalls.
  const tellSpecs: { main: boolean; u: number; v: number; face: number }[] = []
  for (const v of [0.22, 0.45, 0.68]) for (const face of [-1, 1]) tellSpecs.push({ main: false, u: 0.1, v, face })
  for (const v of [0.18, 0.42, 0.66]) tellSpecs.push({ main: true, u: 0.97, v, face: 0 })
  const tellGeo = new T.BufferGeometry()
  const tellPos = new T.BufferAttribute(new Float32Array(tellSpecs.length * 6 * 3), 3)
  const tellCol = new Float32Array(tellSpecs.length * 6 * 3)
  const tellIdx: number[] = []
  tellSpecs.forEach((sp, i) => {
    const c = new T.Color(sp.face < 0 ? 0xff2a2a : sp.face > 0 ? 0x1fd35a : 0xff2a2a)
    for (let k = 0; k < 6; k++) tellCol.set([c.r, c.g, c.b], (i * 6 + k) * 3)
    const b = i * 6
    tellIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2, b + 2, b + 3, b + 4, b + 3, b + 5, b + 4)
  })
  tellGeo.setAttribute('position', tellPos)
  tellGeo.setAttribute('color', new T.BufferAttribute(tellCol, 3))
  tellGeo.setIndex(tellIdx)
  const tells = new T.Mesh(tellGeo, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }))
  tells.frustumCulled = false
  boat.add(tells)
  const stall = new Float32Array(tellSpecs.length)
  function telltaleUpdate(s: SimState, t: number, dt: number) {
    const tj = telltales(s, false), tm = telltales(s, true)
    const blow = Math.min(1, s.apparentKnots / 6)
    const ease = 1 - Math.exp(-dt * 4)
    tellSpecs.forEach((sp, i) => {
      const sl = sp.main ? main.state : jib.state
      const base = i * 6
      if (!sl.on) {
        for (let k = 0; k < 6; k++) tellPos.setXYZ(base + k, 0, -10, 0)
        return
      }
      // Leeward face = the side the sail bellies out to.
      const lee = sp.face === sl.side
      const target = sp.main ? tm.leeward * 1 + tm.windward * 0.4 : lee ? tj.leeward : tj.windward
      const a = stall[i]! + (target - stall[i]!) * ease
      stall[i] = a
      const p0 = sl.shape(sp.u, sp.v)
      const ahead = sl.shape(Math.max(0, sp.u - 0.08), sp.v)
      const chord = p0.clone().sub(ahead).normalize()
      const n = sl.normal.clone().multiplyScalar(sp.face || sl.side)
      p0.addScaledVector(n, 0.03)
      // Streaming: along the chord with a fast shiver. Stalled: lifts and twirls. No wind: hangs down.
      const twirl = Math.sin(t * 7 + i * 1.7) * 1.4 * a
      const dir = chord.clone().multiplyScalar(Math.cos(a * 1.9) * blow)
      dir.y += Math.sin(a * 1.9) * blow * 0.9 - (1 - blow) * 0.9 - 0.06
      dir.addScaledVector(n, Math.sin(twirl) * 0.7 * a + 0.05)
      dir.normalize()
      const widthDir = new T.Vector3().crossVectors(dir, n).normalize().multiplyScalar(0.022)
      const len = 0.24
      const wobble = n.clone().multiplyScalar(Math.sin(t * (26 + 10 * a) + i) * (0.03 + 0.08 * a) * blow)
      const p1 = p0.clone().addScaledVector(dir, len)
      const p2 = p1.clone().addScaledVector(dir, len).add(wobble)
      ;[p0, p1, p2].forEach((p, k) => {
        tellPos.setXYZ(base + k * 2, p.x + widthDir.x, p.y + widthDir.y, p.z + widthDir.z)
        tellPos.setXYZ(base + k * 2 + 1, p.x - widthDir.x, p.y - widthDir.y, p.z - widthDir.z)
      })
    })
    tellPos.needsUpdate = true
  }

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
  const flagMat = new T.MeshStandardMaterial({ map: flagMap, side: T.DoubleSide, roughness: 0.8 })
  translucent(flagMat, 0.35)
  const flag = new T.Mesh(flagGeo, flagMat)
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

  // Riding the waves: heave, pitch and roll follow the water under bow, stern and both sides through damped
  // springs, so the boat lags and overshoots a little like a real hull instead of gluing itself to the surface.
  const ride = {
    heave: { x: 0, v: 0, w: 4.2, z: 0.55 },
    pitch: { x: 0, v: 0, w: 3.4, z: 0.5 },
    roll: { x: 0, v: 0, w: 2.8, z: 0.35 },
  }
  let settled = false
  function follow(s: SimState, dt: number, heightAt: (x: number, z: number) => number, sea: number) {
    const h = s.heading * rad
    const fx = Math.sin(h), fz = -Math.cos(h)
    const at = (ahead: number, right: number) => heightAt(fx * ahead - fz * right, fz * ahead + fx * right)
    const b = at(3.8, 0), st = at(-3.6, 0), pt = at(0.3, -1.35), sb = at(0.3, 1.35), mid = at(0.2, 0)
    // In a calm sea the hull answers the chop a little less and settles faster (more damping).
    const m = Math.min(1, sea), resp = 0.75 + 0.25 * m, damp = 0.3 * (1 - m)
    const target = {
      heave: ((b + st + pt + sb) * 0.175 + mid * 0.3) * resp,
      pitch: Math.atan2(b - st, 7.4) * resp + s.speed * 0.0035,
      roll: Math.atan2(sb - pt, 2.7) * 0.8 * resp,
    }
    for (const k of ['heave', 'pitch', 'roll'] as const) {
      const d = ride[k]
      if (!settled) {
        d.x = target[k]
        d.v = 0
        continue
      }
      d.v += (d.w * d.w * (target[k] - d.x) - 2 * (d.z + damp) * d.w * d.v) * dt
      d.x += d.v * dt
    }
    settled = true
  }

  /** `sea` is the sea-state wave scale (about 1 for a full sea). */
  const update = (s: SimState, t: number, dt: number, heightAt: (x: number, z: number) => number, sea = 1) => {
    follow(s, dt, heightAt, sea)
    boat.position.y = ride.heave.x - 0.03
    boat.rotation.set(ride.pitch.x, -s.heading * rad, s.heel + ride.roll.x, 'YXZ')
    const end = main.update(s, t), front = jib.update(s, t)
    boom(gooseneck, end)
    mainSheet(gooseneck.clone().lerp(end, 0.82), V(0, 1.2, 2.47))
    port(front, s.port)
    starboard(front, s.starboard)
    vane(mast, V(-Math.sin(s.apparent * rad), 13 + 0.04 * Math.sin(t * 10), -1.1 + Math.cos(s.apparent * rad)))
    waveFlag(s, t)
    telltaleUpdate(s, t, dt)
  }
  return { update, setFlag, group: boat }
}
