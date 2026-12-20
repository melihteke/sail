import * as T from 'three'

/** A few gulls wheeling round the boat on the wind, flapping now and then and gliding in between. */
export function gulls(scene: T.Scene, count = 4) {
  const body = new T.SphereGeometry(0.11, 8, 6).scale(1, 0.9, 3.2)
  const wing = new T.BufferGeometry()
  // One wing: a swept triangle pair with dark tips (vertex colours).
  wing.setAttribute('position', new T.Float32BufferAttribute([0, 0, -0.12, 0.62, 0.02, 0.02, 0, 0, 0.14, 0.62, 0.02, 0.02, 0.95, 0, 0.16, 0.62, 0.02, 0.02], 3))
  wing.setAttribute('color', new T.Float32BufferAttribute([0.85, 0.87, 0.9, 0.8, 0.82, 0.85, 0.85, 0.87, 0.9, 0.8, 0.82, 0.85, 0.12, 0.12, 0.14, 0.8, 0.82, 0.85], 3))
  wing.computeVertexNormals()
  const white = new T.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.8 })
  const wingMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: T.DoubleSide })
  const birds = Array.from({ length: count }, (_, i) => {
    const g = new T.Group()
    g.add(new T.Mesh(body, white))
    const wings = [1, -1].map((side) => {
      const w = new T.Mesh(wing, wingMat)
      w.scale.x = side
      g.add(w)
      return w
    })
    g.scale.setScalar(1.25)
    scene.add(g)
    return { g, wings, radius: 16 + i * 7, height: 11 + i * 3.5, speed: 0.16 + i * 0.03, phase: i * 1.9 }
  })
  return (t: number) => {
    for (const b of birds) {
      const a = t * b.speed + b.phase
      b.g.position.set(Math.cos(a) * b.radius + 6, b.height + Math.sin(a * 2.3) * 1.5, Math.sin(a) * b.radius * 0.7 - 8)
      b.g.rotation.set(0, -a + Math.PI, Math.sin(a) * 0.25)
      // Bursts of flapping between long glides.
      const flapping = Math.sin(t * 0.5 + b.phase) > 0.3
      const beat = flapping ? Math.sin(t * 9 + b.phase) * 0.55 : 0.12 + 0.04 * Math.sin(t * 2 + b.phase)
      b.wings.forEach((w, k) => (w.rotation.z = (k ? -1 : 1) * beat))
    }
  }
}
