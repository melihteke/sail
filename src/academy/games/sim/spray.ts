import * as T from 'three'
import { rad, type SimState } from './sailing'

/** Half-beam of the hull at the waterline at local z (bow −5.3, stern +4.7), matching the hull shape in boat.ts. */
export function waterlineHalf(z: number) {
  const u = T.MathUtils.clamp((z + 5.3) / 10, 0, 1)
  return 1.72 * Math.max(0, Math.sin(u * 2.35)) ** 0.83 * 0.84
}

interface Probe {
  local: T.Vector3
  /** −1 port, 1 starboard, 0 on the stem. */
  side: number
  last: number
}

/**
 * Spray thrown up by the hull: a steady sheet off the bow that grows with speed, bursts when the bow slams into a
 * crest or a wave slaps the topsides, carried aft and to leeward by the apparent wind and pulled down by gravity.
 */
export function spray(scene: T.Scene, max: number) {
  const pos = new Float32Array(max * 3), vel = new Float32Array(max * 3)
  const life = new Float32Array(max), total = new Float32Array(max), size = new Float32Array(max), seed = new Float32Array(max)
  const geo = new T.BufferGeometry()
  const posAttr = new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage)
  const lifeAttr = new T.BufferAttribute(new Float32Array(max), 1).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('position', posAttr)
  geo.setAttribute('fade', lifeAttr)
  geo.setAttribute('size', new T.BufferAttribute(size, 1).setUsage(T.DynamicDrawUsage))
  geo.setAttribute('seed', new T.BufferAttribute(seed, 1))
  const uniforms = { scale: { value: 600 } }
  const points = new T.Points(
    geo,
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform float scale;
        attribute float fade, size, seed;
        varying float vFade, vSeed;
        void main(){
          vec4 mv=modelViewMatrix*vec4(position,1.);
          // Droplets spread out and thin as they age.
          gl_PointSize=min(90.,size*(1.+(1.-fade)*1.6)*scale/-mv.z);
          vFade=fade; vSeed=seed;
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vFade, vSeed;
        void main(){
          vec2 c=gl_PointCoord-.5;
          float r=length(c)*2.;
          if(r>1.) discard;
          float speck=fract(sin(dot(floor(gl_PointCoord*5.)+vSeed,vec2(12.9898,78.233)))*43758.5453);
          float a=(1.-smoothstep(.25,1.,r))*(.55+.45*speck)*smoothstep(0.,.35,vFade)*.75;
          gl_FragColor=vec4(vec3(.96,.98,1.)*1.05,a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  points.frustumCulled = false
  points.renderOrder = 5
  scene.add(points)

  let next = 0
  const emit = (p: T.Vector3, v: T.Vector3, s: number, t: number) => {
    const i = next
    next = (next + 1) % max
    pos.set([p.x, p.y, p.z], i * 3)
    vel.set([v.x, v.y, v.z], i * 3)
    life[i] = total[i] = t
    size[i] = s
    seed[i] = Math.random() * 50
  }

  const probes: Probe[] = [{ local: new T.Vector3(0, 0.2, -4.9), side: 0, last: NaN }]
  for (const side of [-1, 1])
    for (const z of [-3.6, -1.8, 0.2, 2.2]) probes.push({ local: new T.Vector3(side * waterlineHalf(z), 0.15, z), side, last: NaN })

  const w = new T.Vector3(), dir = new T.Vector3(), out = new T.Vector3(), air = new T.Vector3()
  const rnd = (a: number, b: number) => a + Math.random() * (b - a)
  let carry = 0

  function update(s: SimState, dt: number, boat: T.Object3D, heightAt: (x: number, z: number) => number, pxScale: number, sea = 1) {
    if (dt <= 0) return
    uniforms.scale.value = pxScale
    boat.updateMatrixWorld()
    const q = boat.quaternion
    const fast = T.MathUtils.clamp((s.speed - 1.5) / 5, 0, 1.4)
    // Apparent wind in the boat's frame of reference, blowing towards the lee.
    const awTo = (s.heading + s.apparent + 180) * rad
    air.set(Math.sin(awTo), 0, -Math.cos(awTo)).multiplyScalar(s.apparentKnots * 0.514)

    // Steady bow sheet: more on the leeward (lower) side when heeled.
    carry += dt * 90 * fast ** 1.5 * (0.3 + 0.7 * Math.min(1.3, sea))
    while (carry >= 1) {
      carry -= 1
      const side = Math.random() < 0.5 - T.MathUtils.clamp(s.heel, -0.4, 0.4) ? -1 : 1
      const z = rnd(-4.7, -2.6)
      w.set(side * (waterlineHalf(z) + 0.08), rnd(0.1, 0.35), z).applyMatrix4(boat.matrixWorld)
      dir.set(side * rnd(0.9, 2.4), rnd(1, 2.6), rnd(-0.8, 0.3)).multiplyScalar(0.6 + fast * 0.6).applyQuaternion(q)
      emit(w, dir, rnd(0.12, 0.3), rnd(0.5, 1.1))
    }

    // Bursts where the water rises fast against the hull: the bow plunging in, or a crest slapping the side.
    for (const pr of probes) {
      w.copy(pr.local).applyMatrix4(boat.matrixWorld)
      const imm = heightAt(w.x, w.z) - w.y
      const rate = Number.isNaN(pr.last) ? 0 : (imm - pr.last) / dt
      pr.last = imm
      const threshold = pr.side === 0 ? 0.25 : 0.35
      if (rate < threshold || imm < -0.45) continue
      const count = Math.min(40, Math.round((rate - threshold) * (pr.side === 0 ? 30 : 16) * (0.5 + fast) + Math.random()))
      out.set(pr.side, 0, pr.side === 0 ? -1 : 0).applyQuaternion(q)
      for (let k = 0; k < count; k++) {
        const side = pr.side || (Math.random() < 0.5 ? -1 : 1)
        const p = w.clone().add(new T.Vector3(side * rnd(0, 0.3), rnd(0, 0.15), rnd(-0.5, 0.5)).applyQuaternion(q))
        dir.copy(out).multiplyScalar(rnd(0.4, 1.6)).add(new T.Vector3(side * rnd(0.3, 1.2), 0, 0).applyQuaternion(q))
        dir.y = rnd(1.2, 3.2) * Math.min(1.6, 0.6 + rate * 0.4)
        emit(p, dir, k % 4 === 0 ? rnd(0.5, 0.9) : rnd(0.15, 0.35), rnd(0.7, 1.5))
      }
    }

    const fade = lifeAttr.array as Float32Array
    for (let i = 0; i < max; i++) {
      let left = life[i]!
      if (left <= 0) {
        fade[i] = 0
        continue
      }
      left -= dt
      const j = i * 3
      // Gravity plus drag towards the apparent wind (small droplets drift aft and to leeward).
      const drag = Math.min(1, dt * 1.6)
      let vx = vel[j]!, vy = vel[j + 1]!, vz = vel[j + 2]!
      vy -= 9.81 * dt
      vx += (air.x - vx) * drag
      vz += (air.z - vz) * drag
      const x = pos[j]! + vx * dt, y = pos[j + 1]! + vy * dt, z = pos[j + 2]! + vz * dt
      vel.set([vx, vy, vz], j)
      pos.set([x, y, z], j)
      if (vy < 0 && y < 1.2 && y < heightAt(x, z)) left = 0
      life[i] = left
      fade[i] = Math.max(0, left / total[i]!)
    }
    posAttr.needsUpdate = lifeAttr.needsUpdate = true
    ;(geo.attributes.size as T.BufferAttribute).needsUpdate = true
  }
  return { update }
}
