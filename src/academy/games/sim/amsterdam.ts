import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * Amsterdam on the horizon: rows of narrow canal houses with step, bell, neck and spout gables, a church tower
 * in the style of the Westerkerk, a windmill (like De Gooyer) and trees along the quay. Everything is built
 * from a few instanced templates so it is cheap to draw.
 *
 * The city is a backdrop: it keeps its compass bearing and distance like the sky does (the boat never sails
 * out of the bay), so it always shows behind the sails when you look north-west to north-east.
 */

type Gable = 'step' | 'bell' | 'neck' | 'spout' | 'cornice'

/** Canal house front outline in metres: x from −w/2 to w/2, y from 0 (quay) up to the gable top. */
function outline(kind: Gable, w: number, h: number): T.Shape {
  const s = new T.Shape()
  const half = w / 2
  s.moveTo(-half, 0)
  s.lineTo(half, 0)
  s.lineTo(half, h)
  switch (kind) {
    case 'step': {
      // Staircase up to a narrow top, mirrored on the left.
      const steps = 4, top = h * 0.3, dx = (half * 0.78) / steps, dy = top / steps
      const right: [number, number][] = []
      for (let i = 0; i < steps; i++) {
        right.push([half - i * dx, h + (i + 1) * dy], [half - (i + 1) * dx, h + (i + 1) * dy])
      }
      for (const [x, y] of right) s.lineTo(x, y)
      for (const [x, y] of [...right].reverse()) s.lineTo(-x, y)
      // Close back down to the left eave: the last mirrored point is (−half, h+dy).
      s.lineTo(-half, h + dy)
      break
    }    case 'bell': {
      const top = h * 0.3
      s.quadraticCurveTo(half * 0.95, h + top * 0.45, half * 0.45, h + top * 0.7)
      s.lineTo(half * 0.4, h + top)
      s.quadraticCurveTo(0, h + top * 1.12, -half * 0.4, h + top)
      s.lineTo(-half * 0.45, h + top * 0.7)
      s.quadraticCurveTo(-half * 0.95, h + top * 0.45, -half, h)
      break
    }
    case 'neck': {
      const top = h * 0.32
      s.quadraticCurveTo(half * 0.55, h + top * 0.1, half * 0.45, h + top * 0.55)
      s.lineTo(half * 0.45, h + top)
      s.lineTo(0, h + top * 1.12)
      s.lineTo(-half * 0.45, h + top)
      s.lineTo(-half * 0.45, h + top * 0.55)
      s.quadraticCurveTo(-half * 0.55, h + top * 0.1, -half, h)
      break
    }
    case 'spout': {
      const top = h * 0.3
      s.lineTo(half * 0.3, h + top * 0.85)
      s.lineTo(half * 0.3, h + top)
      s.lineTo(-half * 0.3, h + top)
      s.lineTo(-half * 0.3, h + top * 0.85)
      break
    }
    case 'cornice': {
      s.lineTo(half * 1.06, h)
      s.lineTo(half * 1.06, h + 0.5)
      s.lineTo(-half * 1.06, h + 0.5)
      s.lineTo(-half * 1.06, h)
      break
    }
  }
  s.lineTo(-half, h)
  s.lineTo(-half, 0)
  return s
}

/** Brick facade with white-framed windows, a door at street level and a hoist beam under the gable. */
function facadeTexture(rows: number, cols: number) {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 128, 256)
  // Brick courses (texture is tinted per house via instance colours).
  g.fillStyle = 'rgba(0,0,0,0.06)'
  for (let y = 0; y < 256; y += 4) g.fillRect(0, y, 128, 1)
  const top = 18, bottom = 214
  const rowH = (bottom - top) / rows
  for (let r = 0; r < rows; r++)
    for (let k = 0; k < cols; k++) {
      const cw = 128 / cols
      const x = k * cw + cw * 0.2, y = top + r * rowH + rowH * 0.15
      const ww = cw * 0.6, wh = rowH * 0.7
      g.fillStyle = '#f4f1ea'
      g.fillRect(x - 3, y - 3, ww + 6, wh + 6)
      g.fillStyle = '#1d2a35'
      g.fillRect(x, y, ww, wh)
      g.fillStyle = 'rgba(160,200,230,0.35)'
      g.fillRect(x, y, ww, wh * 0.45)
      g.fillStyle = '#f4f1ea'
      g.fillRect(x + ww / 2 - 1.5, y, 3, wh)
      g.fillRect(x, y + wh / 2 - 1.5, ww, 3)
    }
  // Ground floor: door and a shop window, then the stone plinth.
  g.fillStyle = '#f4f1ea'
  g.fillRect(14, 214, 100, 3)
  g.fillStyle = '#16303f'
  g.fillRect(20, 222, 28, 30)
  g.fillStyle = '#20313d'
  g.fillRect(60, 222, 50, 26)
  g.fillStyle = '#5c5a55'
  g.fillRect(0, 250, 128, 6)
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

/** Maps the house outline to the facade texture: u across the width, v up to the eaves. */
function setFacadeUV(geo: T.BufferGeometry, w: number, h: number) {
  const pos = geo.attributes.position as T.BufferAttribute
  const uv = geo.attributes.uv as T.BufferAttribute
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, Math.min(1.25, pos.getY(i) / h))
  uv.needsUpdate = true
}

const BRICK = [0x7a3b2e, 0x8b4a35, 0x5e2f27, 0x9a5b44, 0x3d2b27, 0x2a2c31, 0xd9cfbd, 0x6b4a3a, 0xa86d4f, 0x4a3a33]
const ROOF = new T.MeshStandardMaterial({ color: 0x3b3a3d, roughness: 0.9 })

/** Seeded random so the skyline looks the same on every visit. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

export function amsterdam(scene: T.Scene) {
  const city = new T.Group()
  scene.add(city)
  const rand = rng(1275)
  const templates: { kind: Gable; w: number; h: number; rows: number }[] = [
    { kind: 'step', w: 6, h: 14, rows: 4 },
    { kind: 'bell', w: 5.5, h: 15, rows: 5 },
    { kind: 'neck', w: 6.5, h: 16, rows: 5 },
    { kind: 'spout', w: 5, h: 12, rows: 4 },
    { kind: 'cornice', w: 8, h: 15, rows: 4 },
    { kind: 'step', w: 7, h: 18, rows: 5 },
    { kind: 'bell', w: 6.5, h: 13, rows: 4 },
  ]
  // Lay out houses along gently curving quays at three depths (canal rings behind each other).
  const placements: { t: number; x: number; z: number; ry: number; color: number; scale: number }[] = []
  const radius = 235
  for (const [ring, depth] of [[0, 0], [1, 34], [2, 70]] as const) {
    let a = -1.35 + rand() * 0.02
    while (a < 0.75) {
      const t = Math.floor(rand() * templates.length)
      const tpl = templates[t]!
      const scale = 0.9 + rand() * 0.25 + ring * 0.05
      const r = radius + depth + Math.sin(a * 3 + ring) * 6
      // Bearing a from north (−z), clockwise.
      const x = Math.sin(a) * r, z = -Math.cos(a) * r
      placements.push({ t, x, z, ry: -a, color: BRICK[Math.floor(rand() * BRICK.length)]!, scale })
      a += ((tpl.w * scale) / r) * (1.02 + (rand() < 0.08 ? 1.6 : 0))
    }
  }
  templates.forEach((tpl, ti) => {
    const shape = outline(tpl.kind, tpl.w, tpl.h)
    const geo = new T.ExtrudeGeometry(shape, { depth: 11, bevelEnabled: false, steps: 1 })
    setFacadeUV(geo, tpl.w, tpl.h)
    // Body runs back along −z; after the instance rotation the front cap (z = 0) faces the boat at the origin.
    geo.translate(0, 0, -11)
    const front = new T.MeshStandardMaterial({ map: facadeTexture(tpl.rows, tpl.w > 7 ? 4 : 3), roughness: 0.85 })
    const side = new T.MeshStandardMaterial({ color: 0x6a5a50, roughness: 0.9 })
    const list = placements.filter((p) => p.t === ti)
    if (!list.length) return
    const mesh = new T.InstancedMesh(geo, [front, side], list.length)
    const m = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), color = new T.Color()
    list.forEach((p, i) => {
      q.setFromEuler(new T.Euler(0, p.ry, 0))
      sc.set(p.scale, p.scale * (0.92 + ((i * 37) % 11) / 40), p.scale)
      m.compose(new T.Vector3(p.x, 0.9, p.z), q, sc)
      mesh.setMatrixAt(i, m)
      mesh.setColorAt(i, color.setHex(p.color))
    })
    mesh.receiveShadow = false
    city.add(mesh)
  })
  // Pitched roofs behind the gables, as one merged mesh.
  const roofs: T.BufferGeometry[] = []
  for (const p of placements) {
    const tpl = templates[p.t]!
    const roof = new T.CylinderGeometry(0.01, tpl.w * 0.52, tpl.h * 0.3, 4, 1)
    roof.rotateY(Math.PI / 4)
    roof.scale(1, 1, 2.3)
    roof.translate(0, 0.9 + tpl.h + tpl.h * 0.15, -5.5)
    roof.applyMatrix4(new T.Matrix4().makeScale(p.scale, p.scale, p.scale))
    roof.applyMatrix4(new T.Matrix4().makeRotationY(p.ry))
    roof.translate(p.x, 0, p.z)
    roofs.push(roof)
  }
  city.add(new T.Mesh(mergeGeometries(roofs), ROOF))

  // Quay wall and the street in front of the first row.
  const quay = new T.Mesh(
    new T.CylinderGeometry(radius - 4, radius - 4, 1.4, 160, 1, true, -1.42, 2.25),
    new T.MeshStandardMaterial({ color: 0x4a3c36, roughness: 0.95, side: T.DoubleSide }),
  )
  // Mirror z so the arc runs over the same bearings as the houses (θ = bearing from north).
  quay.scale.z = -1
  quay.position.y = 0.2
  city.add(quay)

  // Elms along the quay.
  const trees: T.BufferGeometry[] = []
  const treeRand = rng(42)
  for (let a = -1.38; a < 0.78; a += 0.035 + treeRand() * 0.03) {
    const r = radius - 7
    const top = new T.IcosahedronGeometry(3 + treeRand() * 1.4, 1)
    top.scale(1, 1.15, 1)
    top.translate(Math.sin(a) * r, 7 + treeRand() * 2, -Math.cos(a) * r)
    trees.push(top)
  }
  city.add(new T.Mesh(mergeGeometries(trees), new T.MeshStandardMaterial({ color: 0x3f6b3a, roughness: 1, flatShading: true })))

  // Church tower in the style of the Westerkerk: brick shaft, stone stages, a blue-and-gold crown.
  const tower = new T.Group()
  const brick = new T.MeshStandardMaterial({ color: 0x8a4632, roughness: 0.9 })
  const stone = new T.MeshStandardMaterial({ color: 0xd8d2c2, roughness: 0.8 })
  const blue = new T.MeshStandardMaterial({ color: 0x1f4e8c, roughness: 0.5, metalness: 0.2 })
  const gold = new T.MeshStandardMaterial({ color: 0xd8a83a, roughness: 0.35, metalness: 0.6 })
  const stack: [T.BufferGeometry, T.Material, number][] = [
    [new T.BoxGeometry(12, 30, 12), brick, 15],
    [new T.BoxGeometry(12.6, 1.2, 12.6), stone, 30.6],
    [new T.CylinderGeometry(5, 5.6, 14, 8), stone, 38],
    [new T.CylinderGeometry(4, 4.4, 10, 8), stone, 50],
    [new T.CylinderGeometry(2.6, 3.2, 8, 8), blue, 59],
    [new T.SphereGeometry(2.2, 12, 8), gold, 64.5],
    [new T.ConeGeometry(1.4, 9, 8), blue, 70.5],
    [new T.CylinderGeometry(0.15, 0.15, 6, 6), gold, 77],
  ]
  for (const [g, mat, y] of stack) {
    const m = new T.Mesh(g, mat)
    m.position.y = y
    tower.add(m)
  }
  const nave = new T.Mesh(new T.BoxGeometry(22, 18, 40), brick)
  nave.position.set(0, 9, -26)
  tower.add(nave)
  const naveRoof = new T.Mesh(new T.CylinderGeometry(0.01, 15.5, 10, 4, 1), ROOF)
  naveRoof.rotation.y = Math.PI / 4
  naveRoof.scale.set(1, 1, 1.8)
  naveRoof.position.set(0, 23, -26)
  tower.add(naveRoof)
  const ta = -0.5
  tower.position.set(Math.sin(ta) * (radius + 48), 0, -Math.cos(ta) * (radius + 48))
  tower.rotation.y = -ta
  city.add(tower)

  // A second, slimmer spire further east (Zuiderkerk-like) to break the roofline.
  const spire = new T.Group()
  for (const [g, mat, y] of [
    [new T.BoxGeometry(8, 26, 8), brick, 13],
    [new T.CylinderGeometry(3.4, 4, 10, 8), stone, 31],
    [new T.CylinderGeometry(2.4, 2.8, 7, 8), stone, 39.5],
    [new T.ConeGeometry(2.2, 12, 8), new T.MeshStandardMaterial({ color: 0x4b6b5a, roughness: 0.6 }), 49],
    [new T.SphereGeometry(0.8, 10, 8), gold, 55.6],
  ] as [T.BufferGeometry, T.Material, number][]) {
    const m = new T.Mesh(g, mat)
    m.position.y = y
    spire.add(m)
  }
  const sa = 0.28
  spire.position.set(Math.sin(sa) * (radius + 60), 0, -Math.cos(sa) * (radius + 60))
  city.add(spire)

  // Windmill on its brick base at the west end of the bay.
  const mill = new T.Group()
  const millBody = new T.Mesh(new T.CylinderGeometry(3.2, 5.2, 16, 8), new T.MeshStandardMaterial({ color: 0x5a4a3c, roughness: 0.9 }))
  millBody.position.y = 12
  const millBase = new T.Mesh(new T.CylinderGeometry(6.5, 7, 4, 8), brick)
  millBase.position.y = 2
  const cap = new T.Mesh(new T.SphereGeometry(3.6, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), ROOF)
  cap.scale.set(1, 0.8, 1.3)
  cap.position.y = 20
  mill.add(millBody, millBase, cap)
  const sails = new T.Group()
  const sailMat = new T.MeshStandardMaterial({ color: 0xece6d8, roughness: 0.9, side: T.DoubleSide })
  for (let i = 0; i < 4; i++) {
    const arm = new T.Group()
    const stock = new T.Mesh(new T.BoxGeometry(0.4, 12, 0.3), new T.MeshStandardMaterial({ color: 0x3a2c22 }))
    stock.position.y = 6
    const lattice = new T.Mesh(new T.PlaneGeometry(2.2, 9.5), sailMat)
    lattice.position.set(1.25, 7, 0)
    arm.add(stock, lattice)
    arm.rotation.z = (i * Math.PI) / 2
    sails.add(arm)
  }
  sails.position.set(0, 20, 4.2)
  mill.add(sails)
  const ma = -1.25
  mill.position.set(Math.sin(ma) * (radius + 8), 0, -Math.cos(ma) * (radius + 8))
  mill.rotation.y = -ma
  city.add(mill)

  // Boats moored along the quay.
  const hullMat = new T.MeshStandardMaterial({ color: 0x1c3446, roughness: 0.6 })
  const boatGeos: T.BufferGeometry[] = []
  const boatRand = rng(7)
  for (let a = -1.2; a < 0.7; a += 0.06 + boatRand() * 0.08) {
    const len = 8 + boatRand() * 10
    const g = new T.BoxGeometry(2.6, 1.3, len)
    g.translate(0, 0.4, 0)
    g.rotateY(-a + Math.PI / 2)
    const r = radius - 9
    g.translate(Math.sin(a) * r, 0, -Math.cos(a) * r)
    boatGeos.push(g)
  }
  city.add(new T.Mesh(mergeGeometries(boatGeos), hullMat))

  return (t: number) => {
    sails.rotation.z = t * 0.35
  }
}
