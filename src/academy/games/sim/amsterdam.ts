import * as T from 'three'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * Amsterdam seen from the IJ: rows of narrow canal houses (step, bell, neck, spout, cornice and raised-cornice
 * gables, some leaning forward as they do), warehouses, the Westerkerk and a second spire, a Centraal-like station
 * with its train shed, the white EYE film museum and the A'DAM tower on the north bank, harbour cranes, a windmill,
 * elms along the quay, moored boats and a ferry crossing. Houses are instanced; static details are merged.
 *
 * The city is built round its own centre (the boat's starting point) and sits in the world: the simulator moves the
 * returned group as the boat sails, so it parallaxes, grows and shrinks, and only drifts after the boat once it
 * leaves the sailing area (see recentre in scenery.ts).
 */

type Gable = 'step' | 'bell' | 'neck' | 'spout' | 'cornice' | 'raised' | 'point'
interface Template {
  kind: Gable
  w: number
  h: number
  rows: number
  warehouse?: boolean
}

/** Height of the gable above the eaves, as a fraction of the eaves height. */
const gableTop = (kind: Gable) => (kind === 'cornice' ? 0.05 : kind === 'raised' ? 0.12 : kind === 'point' ? 0.36 : 0.3)

/** House front outline in metres: x from −w/2 to w/2, y from 0 (street) up to the gable top. */
function outline(kind: Gable, w: number, h: number): T.Shape {
  const s = new T.Shape()
  const half = w / 2
  const top = h * gableTop(kind)
  s.moveTo(-half, 0)
  s.lineTo(half, 0)
  s.lineTo(half, h)
  switch (kind) {
    case 'step': {
      const steps = 4, dx = (half * 0.74) / steps, dy = top / steps
      const right: [number, number][] = []
      for (let i = 0; i < steps; i++) right.push([half - i * dx, h + (i + 1) * dy], [half - (i + 1) * dx, h + (i + 1) * dy])
      for (const [x, y] of right) s.lineTo(x, y)
      for (const [x, y] of [...right].reverse()) s.lineTo(-x, y)
      s.lineTo(-half, h + dy)
      break
    }
    case 'bell':
      s.quadraticCurveTo(half * 0.95, h + top * 0.45, half * 0.45, h + top * 0.7)
      s.lineTo(half * 0.4, h + top)
      s.quadraticCurveTo(0, h + top * 1.14, -half * 0.4, h + top)
      s.lineTo(-half * 0.45, h + top * 0.7)
      s.quadraticCurveTo(-half * 0.95, h + top * 0.45, -half, h)
      break
    case 'neck':
      s.quadraticCurveTo(half * 0.55, h + top * 0.1, half * 0.42, h + top * 0.55)
      s.lineTo(half * 0.42, h + top)
      s.lineTo(half * 0.2, h + top)
      s.lineTo(0, h + top * 1.12)
      s.lineTo(-half * 0.2, h + top)
      s.lineTo(-half * 0.42, h + top)
      s.lineTo(-half * 0.42, h + top * 0.55)
      s.quadraticCurveTo(-half * 0.55, h + top * 0.1, -half, h)
      break
    case 'spout':
      s.lineTo(half * 0.3, h + top * 0.85)
      s.lineTo(half * 0.3, h + top)
      s.lineTo(-half * 0.3, h + top)
      s.lineTo(-half * 0.3, h + top * 0.85)
      break
    case 'point':
      s.lineTo(half * 1.04, h)
      s.lineTo(0, h + top)
      s.lineTo(-half * 1.04, h)
      break
    case 'cornice':
      s.lineTo(half * 1.06, h)
      s.lineTo(half * 1.06, h + top)
      s.lineTo(-half * 1.06, h + top)
      s.lineTo(-half * 1.06, h)
      break
    case 'raised':
      s.lineTo(half * 1.05, h)
      s.lineTo(half * 1.05, h + top * 0.35)
      s.lineTo(half * 0.4, h + top * 0.35)
      s.quadraticCurveTo(half * 0.35, h + top, 0, h + top * 1.1)
      s.quadraticCurveTo(-half * 0.35, h + top, -half * 0.4, h + top * 0.35)
      s.lineTo(-half * 1.05, h + top * 0.35)
      s.lineTo(-half * 1.05, h)
      break
  }
  s.lineTo(-half, h)
  s.lineTo(-half, 0)
  return s
}

const TEX_W = 128, TEX_H = 256

/**
 * Facade texture with a tint mask in alpha: brick (alpha 1) takes each house's own colour, while the white window
 * frames, cornices and gable trims, the dark glass and doors (alpha 0) keep their painted colour.
 */
function facadeTexture(tpl: Template, seed: number) {
  const W = tpl.w * 1.12, H = tpl.h * 1.42
  const make = () => {
    const c = document.createElement('canvas')
    c.width = TEX_W
    c.height = TEX_H
    return c.getContext('2d')!
  }
  const g = make(), m = make()
  const X = (x: number) => (x / W + 0.5) * TEX_W, Y = (y: number) => TEX_H - (y / H) * TEX_H
  const rand = rng(seed)
  const rect = (color: string, tint: boolean, x: number, y: number, w: number, h: number) => {
    g.fillStyle = color
    g.fillRect(X(x), Y(y + h), (w / W) * TEX_W, (h / H) * TEX_H)
    m.fillStyle = tint ? '#fff' : '#000'
    m.fillRect(X(x), Y(y + h), (w / W) * TEX_W, (h / H) * TEX_H)
  }
  // Brick with faint courses and slightly uneven bricks.
  g.fillStyle = '#d2cdc8'
  g.fillRect(0, 0, TEX_W, TEX_H)
  m.fillStyle = '#fff'
  m.fillRect(0, 0, TEX_W, TEX_H)
  for (let y = 0; y < TEX_H; y += 2) {
    g.fillStyle = `rgba(0,0,0,${0.04 + rand() * 0.05})`
    g.fillRect(0, y, TEX_W, 1)
    for (let x = (y / 2) % 2 ? 0 : 3; x < TEX_W; x += 6) {
      g.fillStyle = `rgba(${rand() < 0.5 ? '0,0,0' : '255,255,255'},${rand() * 0.07})`
      g.fillRect(x, y, 5, 2)
    }
  }
  const half = tpl.w / 2
  const ground = Math.min(4.2, tpl.h * 0.24)
  // Ground floor: stone plinth, door with stoop, big window or warehouse doors.
  rect('#6b6661', false, -half, 0, tpl.w, 0.9)
  rect('#efece4', false, -half, ground - 0.3, tpl.w, 0.3)
  const door = rand() < 0.5 ? '#1d3128' : '#17191d'
  rect('#efece4', false, -half + 0.5, 0.9, 1.5, 2.9)
  rect(door, false, -half + 0.65, 0.9, 1.2, 2.6)
  rect('#efece4', false, -half + 2.4, 1.3, tpl.w - 3, ground - 1.8)
  rect('#22303a', false, -half + 2.55, 1.45, tpl.w - 3.3, ground - 2.1)
  // Upper floors: tall sash windows in white frames.
  const cols = tpl.w > 7.5 ? 4 : 3
  const floorH = (tpl.h - ground) / tpl.rows
  for (let r = 0; r < tpl.rows; r++) {
    const y0 = ground + r * floorH
    if (tpl.warehouse) {
      // Warehouse: central hatch doors with shutters, small windows either side.
      rect('#efece4', false, -0.8, y0 + floorH * 0.12, 1.6, floorH * 0.72)
      rect(r % 2 ? '#2c3d2f' : '#3b2b22', false, -0.68, y0 + floorH * 0.16, 1.36, floorH * 0.64)
      for (const x of [-half + 0.8, half - 1.8]) {
        rect('#efece4', false, x, y0 + floorH * 0.3, 1, floorH * 0.45)
        rect('#1f2a32', false, x + 0.1, y0 + floorH * 0.34, 0.8, floorH * 0.37)
      }
      continue
    }
    const cw = tpl.w / cols
    for (let k = 0; k < cols; k++) {
      const ww = cw * 0.56, wh = floorH * (0.66 - r * 0.03)
      const x = -half + k * cw + (cw - ww) / 2, y = y0 + floorH * 0.18
      rect('#f1eee6', false, x - 0.13, y - 0.13, ww + 0.26, wh + 0.26)
      const shade = 22 + Math.floor(rand() * 26)
      rect(`rgb(${shade},${shade + 10},${shade + 18})`, false, x, y, ww, wh)
      // Sky reflected in the upper panes.
      rect(`rgba(170,195,215,${0.18 + rand() * 0.25})`, false, x, y + wh * 0.55, ww, wh * 0.45)
      rect('#f1eee6', false, x + ww / 2 - 0.05, y, 0.1, wh)
      rect('#f1eee6', false, x, y + wh * 0.52, ww, 0.1)
    }
  }
  // Cornice / string course at the eaves.
  const corniceH = tpl.kind === 'cornice' || tpl.kind === 'raised' ? 0.75 : 0.28
  rect('#f2efe8', false, -half * 1.06, tpl.h - 0.05, tpl.w * 1.06, corniceH)
  // Gable: white trim along its edge, an attic window and the hoist beam.
  const pts = outline(tpl.kind, tpl.w, tpl.h).getPoints(8)
  g.strokeStyle = '#f2efe8'
  m.strokeStyle = '#000'
  for (const ctx of [g, m]) {
    ctx.lineWidth = 3
    ctx.beginPath()
    pts.slice(2, -2).forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))))
    ctx.stroke()
  }
  const top = tpl.h * gableTop(tpl.kind)
  if (top > 1.5) {
    rect('#f1eee6', false, -0.55, tpl.h + top * 0.22, 1.1, top * 0.38)
    rect('#1f2a32', false, -0.42, tpl.h + top * 0.25, 0.84, top * 0.32)
    rect('#3a2a20', false, -0.12, tpl.h + top * 0.7, 0.24, top * 0.18)
  }
  // Combine colour and mask into one RGBA texture (rows flipped: texture row 0 is the bottom).
  const ci = g.getImageData(0, 0, TEX_W, TEX_H).data, mi = m.getImageData(0, 0, TEX_W, TEX_H).data
  const data = new Uint8Array(TEX_W * TEX_H * 4)
  for (let y = 0; y < TEX_H; y++)
    for (let x = 0; x < TEX_W; x++) {
      const s = ((TEX_H - 1 - y) * TEX_W + x) * 4, d = (y * TEX_W + x) * 4
      data[d] = ci[s]!
      data[d + 1] = ci[s + 1]!
      data[d + 2] = ci[s + 2]!
      data[d + 3] = mi[s]!
    }
  const map = new T.DataTexture(data, TEX_W, TEX_H)
  map.colorSpace = T.SRGBColorSpace
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

/** Instance colour tints only where the facade map's alpha says brick. */
function tintedByMask(material: T.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#if defined( USE_COLOR )
        diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb, diffuseColor.a );
      #endif
      diffuseColor.a = 1.0;`,
    )
  }
  return material
}

/** UVs over the whole front: u across, v up to the gable top (matches facadeTexture). */
function setFacadeUV(geo: T.BufferGeometry, tpl: Template) {
  const pos = geo.attributes.position as T.BufferAttribute
  const uv = geo.attributes.uv as T.BufferAttribute
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / (tpl.w * 1.12) + 0.5, pos.getY(i) / (tpl.h * 1.42))
  uv.needsUpdate = true
}

/** Dark red-brown brick, near-black and dark green paint, a few cream stucco fronts. */
const BRICK = [0x5a2a20, 0x6e3426, 0x4a2a22, 0x7d3f2c, 0x3a2622, 0x2e2d30, 0x3b4641, 0xd6cdbb, 0xb8b0a4, 0x8a5a44, 0x5b3d33, 0x64302a]
const ROOFS = [0x2a292b, 0x353234, 0x4e2a22, 0x5f3426, 0x30363a]

/** Seeded random so the skyline looks the same on every visit. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** Gives a geometry a flat vertex colour so different parts can be merged into one mesh. */
export function painted(geo: T.BufferGeometry, color: number) {
  const g = geo.index ? geo.toNonIndexed() : geo
  if (g !== geo) geo.dispose()
  const c = new T.Color(color)
  const arr = new Float32Array(g.attributes.position!.count * 3)
  for (let i = 0; i < arr.length; i += 3) arr.set([c.r, c.g, c.b], i)
  g.setAttribute('color', new T.BufferAttribute(arr, 3))
  return g
}

/** Places a local geometry at a compass bearing and distance, facing the boat at the origin. */
function atBearing(geo: T.BufferGeometry, a: number, r: number) {
  geo.rotateY(-a)
  geo.translate(Math.sin(a) * r, 0, -Math.cos(a) * r)
  return geo
}

function placeGroup(o: T.Object3D, a: number, r: number) {
  o.position.set(Math.sin(a) * r, 0, -Math.cos(a) * r)
  o.rotation.y = -a
}

/** Canvas texture helper for landmark facades. */
function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  if (repeat) {
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.repeat.set(...repeat)
  }
  return map
}

const QUAY = 0.9
const RADIUS = 235
/** Bearings kept free in the front row for the station. */
const STATION: [number, number] = [0.06, 0.42]

export function amsterdam(scene: T.Scene) {
  const city = new T.Group()
  scene.add(city)
  const rand = rng(1275)
  const templates: Template[] = [
    { kind: 'step', w: 6, h: 14, rows: 4 },
    { kind: 'bell', w: 5.5, h: 15, rows: 5 },
    { kind: 'neck', w: 6.5, h: 16.5, rows: 5 },
    { kind: 'spout', w: 5, h: 12.5, rows: 4 },
    { kind: 'cornice', w: 8, h: 15, rows: 4 },
    { kind: 'raised', w: 7.5, h: 16, rows: 5 },
    { kind: 'point', w: 5.2, h: 13, rows: 4 },
    { kind: 'step', w: 7, h: 18, rows: 5 },
    { kind: 'spout', w: 8.5, h: 19, rows: 6, warehouse: true },
    { kind: 'cornice', w: 10, h: 17.5, rows: 5 },
  ]
  // Houses along gently curving quays at three depths (canal rings behind each other), with canals between blocks.
  const placements: { t: number; x: number; z: number; ry: number; lean: number; tilt: number; color: number; sx: number; sy: number }[] = []
  for (const [ring, depth] of [[0, 0], [1, 30], [2, 62]] as const) {
    let a = -1.35 + rand() * 0.02, block = 0
    while (a < 0.75) {
      const t = Math.floor(rand() * templates.length)
      const tpl = templates[t]!
      const sx = 0.86 + rand() * 0.28, sy = (0.85 + rand() * 0.38) * (1 + ring * 0.06)
      const r = RADIUS + depth + Math.sin(a * 3 + ring) * 6
      const step = ((tpl.w * sx) / r) * 1.005
      if (ring === 0 && a > STATION[0] && a < STATION[1]) {
        a = STATION[1]
        continue
      }
      placements.push({
        t, x: Math.sin(a) * r, z: -Math.cos(a) * r, ry: -a,
        lean: rand() * 0.028, tilt: (rand() - 0.5) * 0.03,
        color: BRICK[Math.floor(rand() * BRICK.length)]!, sx, sy,
      })
      a += step
      if (++block > 7 + rand() * 8) {
        // A canal opening between blocks.
        a += 14 / r
        block = 0
      }
    }
  }
  const m4 = new T.Matrix4(), q = new T.Quaternion(), color = new T.Color(), eul = new T.Euler()
  const side = new T.MeshStandardMaterial({ color: 0xa89c94, roughness: 0.95 })
  const roofMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 })
  templates.forEach((tpl, ti) => {
    const list = placements.filter((p) => p.t === ti)
    if (!list.length) return
    const geo = new T.ExtrudeGeometry(outline(tpl.kind, tpl.w, tpl.h), { depth: 11, bevelEnabled: false, steps: 1, curveSegments: 6 })
    setFacadeUV(geo, tpl)
    // Body runs back along −z; after the instance rotation the front cap (z = 0) faces the boat at the origin.
    geo.translate(0, 0, -11)
    const front = tintedByMask(new T.MeshStandardMaterial({ map: facadeTexture(tpl, 31 + ti * 7), roughness: 0.86 }))
    const houses = new T.InstancedMesh(geo, [front, side], list.length)
    // Pitched roof running back from behind the gable, with a chimney.
    const top = tpl.h * Math.max(0.2, gableTop(tpl.kind)) * 0.92
    const tri = new T.Shape([new T.Vector2(-tpl.w / 2, tpl.h), new T.Vector2(tpl.w / 2, tpl.h), new T.Vector2(0, tpl.h + top)])
    const roof = new T.ExtrudeGeometry(tri, { depth: 10.4, bevelEnabled: false })
    roof.translate(0, 0, -10.8)
    const box = new T.BoxGeometry(0.6, 1.8, 0.6)
    const chimney = box.toNonIndexed()
    box.dispose()
    chimney.translate(tpl.w * 0.22, tpl.h + top * 0.6, -7.5)
    const roofGeo = mergeGeometries([roof, chimney])
    roof.dispose()
    chimney.dispose()
    const roofs = new T.InstancedMesh(roofGeo, roofMat, list.length)
    list.forEach((p, i) => {
      q.setFromEuler(eul.set(p.lean, p.ry, p.tilt, 'YXZ'))
      m4.compose(new T.Vector3(p.x, QUAY, p.z), q, new T.Vector3(p.sx, p.sy, 1))
      houses.setMatrixAt(i, m4)
      roofs.setMatrixAt(i, m4)
      houses.setColorAt(i, color.setHex(p.color))
      roofs.setColorAt(i, color.setHex(ROOFS[(i * 7 + ti) % ROOFS.length]!))
    })
    city.add(houses, roofs)
  })

  // Far row: plainer apartment blocks and offices, lighter in the haze.
  const far: T.BufferGeometry[] = []
  const farRand = rng(99)
  for (let a = -1.3; a < 0.72; a += 0.035 + farRand() * 0.03) {
    const w = 14 + farRand() * 20, h = 14 + farRand() * 16
    const b = new T.BoxGeometry(w, h, 14)
    b.translate(0, QUAY + h / 2, -7)
    far.push(painted(atBearing(b, a, RADIUS + 105 + farRand() * 40), [0x6d6763, 0x7b6f66, 0x8c8a86, 0x5e5550][Math.floor(farRand() * 4)]!))
  }

  // Quay: brick wall with a stone coping, the street, elms and boats moored along the wall.
  const wall = new T.CylinderGeometry(RADIUS - 10, RADIUS - 10, 1.6, 200, 1, true, -1.45, 2.3)
  wall.scale(1, 1, -1)
  wall.translate(0, QUAY - 0.8, 0)
  far.push(painted(wall, 0x40302b))
  const coping = new T.CylinderGeometry(RADIUS - 10.05, RADIUS - 10.05, 0.25, 200, 1, true, -1.45, 2.3)
  coping.scale(1, 1, -1)
  coping.translate(0, QUAY - 0.05, 0)
  far.push(painted(coping, 0xa29d94))
  const street = new T.RingGeometry(RADIUS - 10, RADIUS + 1, 200, 1, Math.PI / 2 - 0.85, 2.3)
  street.rotateX(-Math.PI / 2)
  street.translate(0, QUAY - 0.02, 0)
  far.push(painted(street, 0x55504c))

  const treeRand = rng(42)
  for (let a = -1.38; a < 0.78; a += 0.03 + treeRand() * 0.03) {
    if (a > STATION[0] - 0.02 && a < STATION[1] + 0.02) continue
    const r = RADIUS - 6 + treeRand() * 2
    const h = 6 + treeRand() * 3
    const trunk = new T.CylinderGeometry(0.22, 0.3, h * 0.6, 5)
    trunk.translate(0, QUAY + h * 0.3, 0)
    far.push(painted(atBearing(trunk, a, r), 0x3b302a))
    const green = [0x3c5f34, 0x48703c, 0x35552f, 0x52763f][Math.floor(treeRand() * 4)]!
    for (let k = 0; k < 3; k++) {
      const blob = new T.IcosahedronGeometry(2 + treeRand() * 1.3, 1)
      blob.scale(1, 0.85, 1)
      blob.translate((treeRand() - 0.5) * 3, QUAY + h + treeRand() * 1.6, (treeRand() - 0.5) * 2)
      far.push(painted(atBearing(blob, a, r), green))
    }
  }

  const boatRand = rng(7)
  for (let a = -1.2; a < 0.7; a += 0.045 + boatRand() * 0.07) {
    if (a > 0.5 && a < 0.7) continue
    const len = 7 + boatRand() * 11, beam = 2.2 + boatRand() * 1.2
    const kind = boatRand()
    const hullColor = kind < 0.4 ? 0x1c3446 : kind < 0.7 ? 0xe8e6df : 0x2c3b2a
    const hullGeo = new T.CylinderGeometry(beam / 2, beam / 2.6, len, 8, 1)
    hullGeo.rotateZ(Math.PI / 2)
    hullGeo.scale(1, 0.45, 1)
    hullGeo.translate(0, 0.25, 0)
    const parts = [painted(hullGeo, hullColor)]
    if (kind < 0.7) {
      const cabin = new T.BoxGeometry(len * 0.4, 1, beam * 0.7)
      cabin.translate(-len * 0.08, 0.95, 0)
      parts.push(painted(cabin, 0xdedbd2))
    }
    if (kind > 0.45 && kind < 0.75) {
      const mast = new T.CylinderGeometry(0.06, 0.08, len * 1.25, 4)
      mast.translate(-len * 0.05, len * 0.62, 0)
      parts.push(painted(mast, 0xc8ccd0))
    }
    const r = RADIUS - 12.5 - boatRand()
    for (const g of parts) far.push(atBearing(g, a, r))
  }
  const merged = new T.Mesh(mergeGeometries(far), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true }))
  far.forEach((g) => g.dispose())
  city.add(merged)

  city.add(westerkerk(), zuiderkerk(), station(), eye(), adamTower(), ...cranes())
  const mill = windmill()
  city.add(mill.group)
  const ferry = ferryBoat()
  city.add(ferry)

  const update = (t: number) => {
    mill.sails.rotation.z = t * 0.35
    // A double-ended ferry shuttling across the IJ in front of the city.
    const a = -0.35 + 0.55 * Math.sin(t * 0.016)
    placeGroup(ferry, a, 182)
    ferry.position.y = 0.05 * Math.sin(t * 1.3)
    ferry.rotation.z = 0.01 * Math.sin(t * 1.1)
  }
  return { group: city, update }
}

const brickMat = () => new T.MeshStandardMaterial({ color: 0x7a3a2a, roughness: 0.9 })
const stoneMat = () => new T.MeshStandardMaterial({ color: 0xd9d2c0, roughness: 0.8 })
const slateMat = () => new T.MeshStandardMaterial({ color: 0x33373c, roughness: 0.7 })
const goldMat = () => new T.MeshStandardMaterial({ color: 0xd9a933, roughness: 0.3, metalness: 0.85 })

function stack(parts: [T.BufferGeometry, T.Material, number, number?][]) {
  const g = new T.Group()
  for (const [geo, mat, y, z = 0] of parts) {
    const m = new T.Mesh(geo, mat)
    m.position.set(0, y, z)
    g.add(m)
  }
  return g
}

/** Pitched roof prism along z. */
function prism(w: number, h: number, len: number) {
  const geo = new T.ExtrudeGeometry(new T.Shape([new T.Vector2(-w / 2, 0), new T.Vector2(w / 2, 0), new T.Vector2(0, h)]), { depth: len, bevelEnabled: false })
  geo.translate(0, 0, -len / 2)
  return geo
}

/** Westerkerk: brick shaft with stone corners, stone and timber stages, the blue-and-gold imperial crown. */
function westerkerk() {
  const brick = brickMat(), stone = stoneMat(), slate = slateMat(), gold = goldMat()
  const blue = new T.MeshStandardMaterial({ color: 0x1d4a8a, roughness: 0.45, metalness: 0.3 })
  const clock = new T.MeshStandardMaterial({ color: 0x14325c, roughness: 0.5 })
  const tower = stack([
    [new T.BoxGeometry(10, 27, 10), brick, QUAY + 13.5],
    [new T.BoxGeometry(10.6, 0.8, 10.6), stone, QUAY + 10],
    [new T.BoxGeometry(10.6, 1, 10.6), stone, QUAY + 27.3],
    [new T.BoxGeometry(8.4, 10, 8.4), stone, QUAY + 32.8],
    [new T.CylinderGeometry(4.6, 4.6, 0.8, 8), stone, QUAY + 38.2],
    [new T.CylinderGeometry(3.6, 4, 9, 8), stone, QUAY + 42.9],
    [new T.CylinderGeometry(3.9, 3.9, 0.6, 8), stone, QUAY + 47.6],
    [new T.CylinderGeometry(2.7, 3.1, 7, 8), stone, QUAY + 51.3],
    [new T.CylinderGeometry(2, 2.4, 4, 8), slate, QUAY + 56.8],
    [new T.SphereGeometry(2.3, 16, 10), blue, QUAY + 60.5],
    [new T.TorusGeometry(2.3, 0.22, 6, 24).rotateX(Math.PI / 2), gold, QUAY + 60.5],
    [new T.ConeGeometry(1.2, 14, 8), slate, QUAY + 70],
    [new T.SphereGeometry(0.55, 10, 8), gold, QUAY + 77.4],
    [new T.CylinderGeometry(0.08, 0.08, 6, 5), gold, QUAY + 80.5],
  ])
  // Blue clock faces with gilded rims on all four sides.
  const disc = new T.CylinderGeometry(2.3, 2.3, 0.3, 20).rotateX(Math.PI / 2)
  const rim = new T.TorusGeometry(2.3, 0.18, 6, 24)
  for (let i = 0; i < 4; i++) {
    const f = new T.Group()
    const d = new T.Mesh(disc, clock), r = new T.Mesh(rim, gold)
    d.position.set(0, QUAY + 33, 4.25)
    r.position.set(0, QUAY + 33, 4.32)
    f.add(d, r)
    f.rotation.y = (i * Math.PI) / 2
    tower.add(f)
  }
  // Stone quoins up the brick shaft.
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const qn = new T.Mesh(new T.BoxGeometry(0.7, 26, 0.7), stone)
      qn.position.set(sx * 4.85, QUAY + 13.5, sz * 4.85)
      tower.add(qn)
    }
  // Nave with tall windows (dark slits) under a steep slate roof, plus a transept gable.
  const nave = new T.Mesh(new T.BoxGeometry(20, 17, 46), brick)
  nave.position.set(0, QUAY + 8.5, -29)
  const naveRoof = new T.Mesh(prism(21, 15, 47), slate)
  naveRoof.position.set(0, QUAY + 17, -29)
  const transept = new T.Mesh(new T.BoxGeometry(34, 17, 12), brick)
  transept.position.set(0, QUAY + 8.5, -26)
  const transeptRoof = new T.Mesh(prism(12.5, 12, 34), slate)
  transeptRoof.rotation.y = Math.PI / 2
  transeptRoof.position.set(0, QUAY + 17, -26)
  tower.add(nave, naveRoof, transept, transeptRoof)
  placeGroup(tower, -0.5, RADIUS + 46)
  return tower
}

/** A second, slimmer spire to the east (Zuiderkerk-like): stone lantern stages and a green copper needle. */
function zuiderkerk() {
  const brick = brickMat(), stone = stoneMat(), gold = goldMat()
  const copper = new T.MeshStandardMaterial({ color: 0x5f8a74, roughness: 0.6 })
  const spire = stack([
    [new T.BoxGeometry(8, 26, 8), brick, QUAY + 13],
    [new T.BoxGeometry(8.6, 0.8, 8.6), stone, QUAY + 26.4],
    [new T.CylinderGeometry(3.4, 3.9, 9, 8), stone, QUAY + 31.3],
    [new T.CylinderGeometry(2.5, 2.9, 7, 8), stone, QUAY + 39.3],
    [new T.CylinderGeometry(1.7, 2.1, 4, 8), copper, QUAY + 44.8],
    [new T.ConeGeometry(1.9, 13, 8), copper, QUAY + 53.3],
    [new T.SphereGeometry(0.6, 10, 8), gold, QUAY + 60.2],
  ])
  placeGroup(spire, 0.52, RADIUS + 64)
  return spire
}

/** A Centraal-like station: red brick with light stone bands, two towers and an arched train shed behind. */
function station() {
  const g = new T.Group()
  const L = (STATION[1] - STATION[0]) * RADIUS * 0.94
  const facade = canvasTexture(512, 128, (c) => {
    c.fillStyle = '#7b3a2b'
    c.fillRect(0, 0, 512, 128)
    c.fillStyle = '#d8cfbd'
    for (const y of [10, 56, 104]) c.fillRect(0, y, 512, 5)
    for (let x = 6; x < 512; x += 16)
      for (const y of [20, 66]) {
        c.fillStyle = '#d8cfbd'
        c.fillRect(x - 1, y - 1, 10, 29)
        c.fillStyle = '#1f2a33'
        c.fillRect(x, y + 3, 8, 24)
        c.beginPath()
        c.arc(x + 4, y + 3, 4, Math.PI, 0)
        c.fill()
      }
  }, [6, 1])
  const body = new T.Mesh(new T.BoxGeometry(L, 15, 14), new T.MeshStandardMaterial({ map: facade, roughness: 0.85 }))
  body.position.y = QUAY + 7.5
  const slate = slateMat(), stone = stoneMat(), gold = goldMat()
  const roof = new T.Mesh(prism(14.5, 7, L), slate)
  roof.rotation.y = Math.PI / 2
  roof.position.y = QUAY + 15
  const centreMap = facade.clone()
  centreMap.repeat.set(1.2, 1.6)
  const centre = new T.Mesh(new T.BoxGeometry(18, 22, 16), new T.MeshStandardMaterial({ map: centreMap, roughness: 0.85 }))
  centre.position.set(0, QUAY + 11, 1)
  const centreRoof = new T.Mesh(prism(18.5, 9, 16.5), slate)
  centreRoof.position.set(0, QUAY + 22, 1)
  const arch = new T.Mesh(new T.CircleGeometry(5.5, 24, 0, Math.PI), new T.MeshStandardMaterial({ color: 0x1d2a33, roughness: 0.3 }))
  arch.position.set(0, QUAY + 14, 9.05)
  g.add(body, roof, centre, centreRoof, arch)
  for (const sx of [-1, 1]) {
    const tower = stack([
      [new T.BoxGeometry(6, 30, 6), new T.MeshStandardMaterial({ map: centreMap, roughness: 0.85 }), QUAY + 15],
      [new T.BoxGeometry(6.6, 0.8, 6.6), stone, QUAY + 30.4],
      [new T.CylinderGeometry(2.2, 2.2, 0.3, 20).rotateX(Math.PI / 2), new T.MeshStandardMaterial({ color: 0xf0ece0 }), QUAY + 26, 3.05],
      [new T.ConeGeometry(4.3, 11, 4).rotateY(Math.PI / 4), slate, QUAY + 36.3],
      [new T.SphereGeometry(0.5, 8, 6), gold, QUAY + 42.2],
    ])
    tower.position.set(sx * 15, 0, 2)
    const pav = new T.Mesh(new T.BoxGeometry(9, 18, 15), new T.MeshStandardMaterial({ map: centreMap, roughness: 0.85 }))
    pav.position.set(sx * (L / 2 - 3), QUAY + 9, 0.5)
    const pavRoof = new T.Mesh(prism(9.5, 6, 15.5), slate)
    pavRoof.position.set(sx * (L / 2 - 3), QUAY + 18, 0.5)
    g.add(tower, pav, pavRoof)
  }
  const shed = new T.Mesh(
    new T.CylinderGeometry(15, 15, L * 1.15, 32, 1, true, -Math.PI / 2, Math.PI),
    new T.MeshStandardMaterial({ color: 0x7c8b8f, roughness: 0.35, metalness: 0.5, side: T.DoubleSide }),
  )
  shed.rotation.z = Math.PI / 2
  shed.position.set(0, QUAY + 4, -24)
  g.add(shed)
  placeGroup(g, (STATION[0] + STATION[1]) / 2, RADIUS + 4)
  return g
}

/** EYE film museum: a white, sharply faceted wedge on the north bank of the IJ. */
function eye() {
  const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
  const geo = new ConvexGeometry([
    v(-30, 0, -10), v(26, 0, -15), v(34, 0, 6), v(-22, 0, 12),
    v(-27, 8, -7), v(6, 23, -9), v(20, 16, 3), v(-16, 6, 9), v(30, 4, 5),
  ])
  const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color: 0xf2f3f0, roughness: 0.3, metalness: 0.1, flatShading: true }))
  m.position.y = QUAY - 0.5
  const g = new T.Group()
  g.add(m)
  placeGroup(g, 0.6, RADIUS - 28)
  return g
}

/** A'DAM tower: white frame with dark glass and the cantilevered top. */
function adamTower() {
  const map = canvasTexture(128, 512, (c) => {
    c.fillStyle = '#e9ebea'
    c.fillRect(0, 0, 128, 512)
    c.fillStyle = '#22303a'
    for (let y = 6; y < 512; y += 12) for (let x = 6; x < 128; x += 20) c.fillRect(x, y, 14, 8)
    c.fillStyle = 'rgba(160,190,210,0.4)'
    for (let x = 6; x < 128; x += 40) c.fillRect(x, 0, 14, 512)
  })
  const mat = new T.MeshStandardMaterial({ map, roughness: 0.35, metalness: 0.2 })
  const g = stack([
    [new T.BoxGeometry(20, 68, 20), mat, QUAY + 34],
    [new T.BoxGeometry(26, 9, 22), mat, QUAY + 72, 2],
    [new T.BoxGeometry(27, 0.8, 23), new T.MeshStandardMaterial({ color: 0x222222 }), QUAY + 76.8, 2],
  ])
  placeGroup(g, 0.69, RADIUS + 20)
  return g
}

/** Two tall harbour cranes at the west end (NDSM wharf). */
function cranes() {
  const steel = new T.MeshStandardMaterial({ color: 0x9a3b22, roughness: 0.7 })
  const out: T.Object3D[] = []
  for (const [a, h, turn] of [[-1.2, 34, 0.6], [-1.08, 28, -0.4]] as const) {
    const g = new T.Group()
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const leg = new T.Mesh(new T.BoxGeometry(0.6, h, 0.6), steel)
        leg.position.set(sx * 2.4, QUAY + h / 2, sz * 2.4)
        leg.rotation.set(sz * 0.03, 0, -sx * 0.03)
        g.add(leg)
      }
    for (let y = 6; y < h; y += 6) {
      const brace = new T.Mesh(new T.BoxGeometry(5.4, 0.35, 5.4), steel)
      brace.position.y = QUAY + y
      g.add(brace)
    }
    const head = new T.Group()
    head.position.y = QUAY + h
    head.rotation.y = turn
    const cab = new T.Mesh(new T.BoxGeometry(5, 4, 6), new T.MeshStandardMaterial({ color: 0xd9b23a, roughness: 0.6 }))
    cab.position.y = 2
    const jib = new T.Mesh(new T.BoxGeometry(1, 1, 32), steel)
    jib.position.set(0, 5, 14)
    jib.rotation.x = -0.32
    const counter = new T.Mesh(new T.BoxGeometry(2.5, 2.5, 4), new T.MeshStandardMaterial({ color: 0x3a3a3a }))
    counter.position.set(0, 3, -5)
    head.add(cab, jib, counter)
    g.add(head)
    placeGroup(g, a, RADIUS + 6)
    out.push(g)
  }
  return out
}

/** Smock windmill on its brick base, with lattice sails. */
function windmill() {
  const brick = brickMat()
  const mill = new T.Group()
  const body = new T.Mesh(new T.CylinderGeometry(3.2, 5.2, 16, 8), new T.MeshStandardMaterial({ color: 0x4a3c32, roughness: 0.9 }))
  body.position.y = QUAY + 13
  const base = new T.Mesh(new T.CylinderGeometry(6.5, 7, 5, 8), brick)
  base.position.y = QUAY + 2.5
  const stage = new T.Mesh(new T.CylinderGeometry(7.2, 7.2, 0.3, 16), new T.MeshStandardMaterial({ color: 0x3a2c22 }))
  stage.position.y = QUAY + 8
  const cap = new T.Mesh(new T.SphereGeometry(3.6, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), slateMat())
  cap.scale.set(1, 0.8, 1.3)
  cap.position.y = QUAY + 21
  mill.add(body, base, stage, cap)
  const lattice = canvasTexture(64, 256, (c) => {
    c.clearRect(0, 0, 64, 256)
    c.strokeStyle = '#e8e0cf'
    c.lineWidth = 3
    for (let y = 2; y < 256; y += 16) {
      c.beginPath()
      c.moveTo(0, y)
      c.lineTo(64, y)
      c.stroke()
    }
    for (const x of [2, 32, 62]) {
      c.beginPath()
      c.moveTo(x, 0)
      c.lineTo(x, 256)
      c.stroke()
    }
  })
  const sailMat = new T.MeshStandardMaterial({ map: lattice, alphaTest: 0.4, side: T.DoubleSide, roughness: 0.9 })
  const wood = new T.MeshStandardMaterial({ color: 0x3a2c22 })
  const sails = new T.Group()
  for (let i = 0; i < 4; i++) {
    const arm = new T.Group()
    const stock = new T.Mesh(new T.BoxGeometry(0.4, 12.5, 0.3), wood)
    stock.position.y = 6.25
    const frame = new T.Mesh(new T.PlaneGeometry(2.2, 9.5), sailMat)
    frame.position.set(1.25, 7.2, 0)
    arm.add(stock, frame)
    arm.rotation.z = (i * Math.PI) / 2
    sails.add(arm)
  }
  sails.position.set(0, QUAY + 21, 4.2)
  mill.add(sails)
  placeGroup(mill, -1.3, RADIUS + 6)
  return { group: mill, sails }
}

/** White-and-blue double-ended IJ ferry. */
function ferryBoat() {
  const g = new T.Group()
  const white = new T.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.5 })
  const blue = new T.MeshStandardMaterial({ color: 0x1d4f9c, roughness: 0.5 })
  const dark = new T.MeshStandardMaterial({ color: 0x1a232b, roughness: 0.2 })
  const parts: [T.BufferGeometry, T.Material, number, number][] = [
    [new T.BoxGeometry(30, 1.6, 10), blue, 0.4, 0],
    [new T.BoxGeometry(30.2, 0.5, 10.2), white, 1.4, 0],
    [new T.BoxGeometry(16, 2.4, 8), white, 2.8, 0],
    [new T.BoxGeometry(16.1, 0.8, 8.1), dark, 3, 0],
    [new T.BoxGeometry(3, 2, 3), white, 4.8, 0],
    [new T.BoxGeometry(3.1, 0.7, 3.1), dark, 5, 0],
  ]
  for (const [geo, mat, y, x] of parts) {
    const m = new T.Mesh(geo, mat)
    m.position.set(x, y, 0)
    g.add(m)
  }
  // Long axis along the arc (local x), so it sails across the view.
  return g
}
