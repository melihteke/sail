import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { MessageKey } from '../../i18n/en'
import { useI18n, type Lang, type Translate } from '../../i18n'
import { amsterdam } from './amsterdam'
import { colors, yacht, type FlagCode } from './boat'
import { gulls } from './gulls'
import { marks } from './marks'
import { ocean } from './ocean'
import { adapt, adaptive } from './quality'
import { recentre, seaLabel, type Area } from './scenery'
import { spray } from './spray'
import { advice, initial, maneuver, pointOfSail, rad, update, wrap, type SimState } from './sailing'
import './sim.css'

const FLAG: Record<Lang, FlagCode> = { en: 'gb', nl: 'nl', tr: 'tr' }

type SliderKey = 'wind' | 'knots' | 'sea' | 'main' | 'jib' | 'sheet' | 'port' | 'starboard'
const SLIDERS: { key: SliderKey; label: MessageKey; max: number; unit: string; group: 'wind' | 'rig' }[] = [
  { key: 'wind', label: 'sim.windFrom', max: 359, unit: '°', group: 'wind' },
  { key: 'knots', label: 'sim.windSpeed', max: 32, unit: ' kn', group: 'wind' },
  { key: 'sea', label: 'sim.seaState', max: 100, unit: '%', group: 'wind' },
  { key: 'main', label: 'sim.mainHalyard', max: 100, unit: '%', group: 'rig' },
  { key: 'jib', label: 'sim.jibHalyard', max: 100, unit: '%', group: 'rig' },
  { key: 'sheet', label: 'sim.mainsheet', max: 100, unit: '%', group: 'rig' },
  { key: 'port', label: 'sim.jibPort', max: 100, unit: '%', group: 'rig' },
  { key: 'starboard', label: 'sim.jibStbd', max: 100, unit: '%', group: 'rig' },
]
const ACCENT: Record<SliderKey, string> = { wind: '#68f6df', knots: '#68f6df', sea: '#8fd0ff', ...colors }

/** Where Caria may roam relative to the city centre before Amsterdam starts drifting after her, metres. */
const CITY_AREA: Area = { west: -150, east: 150, north: -105, south: 190 }

type Quality = 'auto' | 'high'
const QUALITY_KEY = 'sail-sim-quality'
const savedQuality = (): Quality => {
  try {
    return localStorage.getItem(QUALITY_KEY) === 'high' ? 'high' : 'auto'
  } catch {
    return 'auto'
  }
}

const FORCE_COLORS = { true: '#68f6df', apparent: '#ff9a3c', boat: '#ffffff', drive: '#4ade80', side: '#f87171' }

/** Solid arrow (shaft + head) that can be re-aimed every frame. */
function makeArrow(color: string, radius: number) {
  const mat = new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, depthTest: false })
  const shaft = new T.Mesh(new T.CylinderGeometry(radius, radius, 1, 10), mat)
  const head = new T.Mesh(new T.ConeGeometry(radius * 2.6, radius * 6, 14), mat)
  const g = new T.Group()
  g.add(shaft, head)
  g.renderOrder = 10
  shaft.renderOrder = head.renderOrder = 10
  const up = new T.Vector3(0, 1, 0)
  return {
    group: g,
    set(origin: T.Vector3, dir: T.Vector3, length: number) {
      g.visible = length > 0.15
      if (!g.visible) return
      const headLen = Math.min(radius * 6, length * 0.45)
      g.position.copy(origin)
      g.quaternion.setFromUnitVectors(up, dir.clone().normalize())
      shaft.scale.set(1, Math.max(0.001, length - headLen), 1)
      shaft.position.y = (length - headLen) / 2
      head.scale.setScalar(headLen / (radius * 6))
      head.position.y = length - headLen / 2
    },
  }
}

/** Compass bearing → horizontal world direction (north = −z, east = +x). */
const bearing = (deg: number) => new T.Vector3(Math.sin(deg * rad), 0, -Math.cos(deg * rad))

interface Engine {
  state: SimState
  setFlag: (code: FlagCode) => void
  setForces: (on: boolean) => void
  reset: () => void
  setHelm: (dir: number) => void
  setView: (view: CameraView) => void
  setQuality: (q: Quality) => void
  dispose: () => void
}

type CameraView = 'chase' | 'helm' | 'aerial'
const VIEWS: CameraView[] = ['chase', 'helm', 'aerial']

export function SimModule() {
  const { t, lang } = useI18n()
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<Engine | null>(null)
  const tRef = useRef<Translate>(t)
  tRef.current = t
  const out = {
    speed: useRef<HTMLElement>(null),
    course: useRef<HTMLElement>(null),
    awa: useRef<HTMLElement>(null),
    pos: useRef<HTMLElement>(null),
    hint: useRef<HTMLOutputElement>(null),
    arrow: useRef<SVGPathElement>(null),
    dot: useRef<SVGCircleElement>(null),
  }
  const [vals, setVals] = useState(() => pick(initial()))
  const [forces, setForces] = useState(false)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState<CameraView>('chase')
  const [quality, setQuality] = useState<Quality>(savedQuality)

  useEffect(() => {
    const el = root.current, cv = canvas.current
    if (!el || !cv) return
    let renderer: T.WebGLRenderer
    try {
      renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' })
    } catch {
      setFailed(true)
      return
    }
    // Full device resolution (up to 2×; a little supersampling on 1× desktop screens). In Auto, slow machines drop
    // the resolution only after a few seconds of slow frames and step back up when there is headroom again.
    const low = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700
    const dpr = devicePixelRatio || 1
    const autoMax = low ? Math.min(dpr, 1.75) : Math.min(2, Math.max(dpr, 1.25))
    const highRatio = low ? Math.min(dpr, 2) : Math.min(2, Math.max(dpr, 1.5))
    let mode: Quality = savedQuality()
    let auto = adaptive(autoMax, low ? 0.85 : 1)
    let ratio = mode === 'high' ? highRatio : auto.ratio
    renderer.setPixelRatio(ratio)
    renderer.toneMapping = T.ACESFilmicToneMapping
    renderer.toneMappingExposure = 0.95
    renderer.outputColorSpace = T.SRGBColorSpace
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = T.PCFShadowMap
    const scene = new T.Scene()
    const camera = new T.PerspectiveCamera(42, 1, 0.08, 1500)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    controls.enableDamping = true
    controls.minDistance = 5
    controls.maxDistance = 65
    controls.maxPolarAngle = Math.PI * 0.49
    controls.target.set(0, 5.45, 0)
    // Start looking roughly north-west from the starboard quarter: sails in front of Amsterdam.
    camera.position.set(17, 8.2, 22)
    controls.saveState()

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.clearViewOffset()
      if (w <= 600 && h > w) {
        camera.fov = 65
        camera.setViewOffset(w, h, 0, 125, w, h)
      } else camera.fov = h < 720 ? 50 : 42
      camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    resize()

    const sea = ocean(scene, renderer, { segments: low ? 220 : 320, shadowSize: low ? 1024 : mode === 'high' ? 4096 : 2048 })
    const boat = yacht(scene)
    const city = amsterdam(scene)
    const floating = marks(scene)
    const cityHome = { x: 0, z: 0 }
    const splash = spray(scene, low ? 500 : 1000)
    const birds = gulls(scene)
    const s = initial()
    // Crisp sail numbers, hull name and facades at grazing angles.
    const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy())
    scene.traverse((o) => {
      const m = (o as T.Mesh).material
      ;(Array.isArray(m) ? m : m ? [m] : []).forEach((x) => {
        const map = (x as T.MeshStandardMaterial).map
        if (map) map.anisotropy = aniso
      })
    })

    const arrows = {
      true: makeArrow(FORCE_COLORS.true, 0.13),
      apparent: makeArrow(FORCE_COLORS.apparent, 0.13),
      boat: makeArrow(FORCE_COLORS.boat, 0.1),
      drive: makeArrow(FORCE_COLORS.drive, 0.14),
      side: makeArrow(FORCE_COLORS.side, 0.14),
    }
    const forceGroup = new T.Group()
    Object.values(arrows).forEach((a) => forceGroup.add(a.group))
    forceGroup.visible = false
    scene.add(forceGroup)

    let helm = 0
    let view: CameraView = 'chase'
    let helmSide = 1
    const helmEye = new T.Vector3(), lookAt = new T.Vector3(), boatUp = new T.Vector3()
    let last = performance.now(), time = 0
    renderer.setAnimationLoop((now) => {
      const raw = (now - last) / 1000
      const dt = Math.max(0, Math.min(0.1, raw))
      last = now
      time += dt
      const heading = s.heading
      update(s, dt, helm)
      sea.update(s, time, dt)
      const swell = sea.seaScale()
      boat.update(s, time, dt, sea.heightAt, swell)
      // Amsterdam stays put in the world while Caria sails her area, then drifts after her.
      recentre(cityHome, s.x, s.z, CITY_AREA, 1 - Math.exp(-dt / 5))
      city.group.position.set(cityHome.x - s.x, 0, cityHome.z - s.z)
      sea.setCity(s.x - cityHome.x, s.z - cityHome.z)
      floating.update(s, dt, sea.heightAt, s.wind)
      if (view === 'helm') {
        // Standing behind the wheel on the windward side, moving with the boat (horizon tilts half as much).
        helmSide += ((s.apparent >= 0 ? 1 : -1) - helmSide) * Math.min(1, dt * 1.5)
        boat.group.updateMatrixWorld()
        helmEye.set(helmSide * 0.85, 2.75, 4.45).applyMatrix4(boat.group.matrixWorld)
        lookAt.set(helmSide * 0.2, 2.3, -14).applyMatrix4(boat.group.matrixWorld)
        boatUp.set(0, 1, 0).applyQuaternion(boat.group.quaternion)
        camera.position.copy(helmEye)
        camera.up.set(0, 1, 0).lerp(boatUp, 0.5)
        camera.lookAt(lookAt)
      } else {
        // Keep the camera in the same place relative to the boat while it turns.
        camera.position.sub(controls.target).applyAxisAngle(new T.Vector3(0, 1, 0), (heading - s.heading) * rad).add(controls.target)
        controls.update()
      }
      splash.update(s, dt, boat.group, sea.heightAt, renderer.domElement.height / (2 * Math.tan((camera.fov * rad) / 2)), swell)
      city.update(time)
      birds(time)
      if (forceGroup.visible) aimForces(s, boat.group.position.y)
      instruments(s)
      renderer.render(scene, camera)
      if (mode === 'auto' && adapt(auto, raw)) setRatio(auto.ratio)
    })

    function setRatio(r: number) {
      if (r === ratio) return
      ratio = r
      renderer.setPixelRatio(ratio)
      resize()
    }

    function aimForces(st: SimState, y: number) {
      const fwd = bearing(st.heading)
      const stbd = bearing(st.heading + 90)
      const flowTrue = bearing(st.wind).negate()
      const flowApp = bearing(st.heading + st.apparent).negate()
      const lenTrue = st.knots * 0.42, lenApp = st.apparentKnots * 0.42
      // Wind arrows blow in from upwind and stop just short of the sails.
      arrows.true.set(new T.Vector3(0, 8 + y, 0).addScaledVector(flowTrue, -(lenTrue + 3.5)), flowTrue, lenTrue)
      arrows.apparent.set(new T.Vector3(0, 10.5 + y, 0).addScaledVector(flowApp, -(lenApp + 3.5)), flowApp, lenApp)
      arrows.boat.set(new T.Vector3(0, 1.6 + y, 0).addScaledVector(fwd, 5.4), fwd, st.speed * 0.9)
      // Sail force acts at the centre of effort, roughly a third of the way up the mast.
      const ce = new T.Vector3(0, 5.5 + y, 0).addScaledVector(fwd, 1.1)
      arrows.drive.set(ce, fwd, st.drive * 8)
      const across = Math.sin(wrap(st.wind - st.heading) * rad) * st.knots
      const leeward = stbd.clone().multiplyScalar(across >= 0 ? -1 : 1)
      arrows.side.set(ce, leeward, Math.min(1, Math.abs(across * st.drive) / 18) * 7)
    }

    function instruments(st: SimState) {
      const tr = tRef.current
      const angle = wrap(st.wind - st.heading)
      out.arrow.current?.setAttribute('transform', `rotate(${angle})`)
      out.dot.current?.setAttribute('transform', `rotate(${st.apparent})`)
      if (out.speed.current) out.speed.current.textContent = st.speed.toFixed(1) + ' kn'
      if (out.course.current) out.course.current.textContent = String(Math.round(st.heading) % 360).padStart(3, '0') + '°'
      if (out.awa.current)
        out.awa.current.textContent = `${Math.round(Math.abs(st.apparent))}° ${st.apparent >= 0 ? tr('sim.side.s') : tr('sim.side.p')} · ${st.apparentKnots.toFixed(0)} kn`
      if (out.pos.current) out.pos.current.textContent = tr(`sim.pos.${pointOfSail(Math.abs(angle))}` as MessageKey)
      if (out.hint.current) {
        const a = advice(st)
        const tip = tr(`sim.hint.${a.tip}` as MessageKey, { heel: Math.round(Math.abs(st.heel) / rad) })
        out.hint.current.textContent = a.tack ? `${tr(`sim.tack.${a.tack}` as MessageKey)} · ${tip}` : tip
      }
    }

    // Keyboard steering while the simulator has focus (clicking it focuses it).
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      helm = e.type === 'keydown' ? (e.key === 'ArrowLeft' ? -1 : 1) : 0
    }
    const focus = () => el.focus({ preventScroll: true })
    const stopHelm = () => (helm = 0)
    el.addEventListener('keydown', onKey)
    el.addEventListener('keyup', onKey)
    el.addEventListener('blur', stopHelm, true)
    cv.addEventListener('pointerdown', focus)

    engine.current = {
      state: s,
      setFlag: (code) => boat.setFlag(code),
      setForces: (on) => {
        forceGroup.visible = on
      },
      reset: () => {
        Object.assign(s, initial())
        if (view !== 'helm') controls.reset()
      },
      setView: (v) => {
        view = v
        controls.enabled = v !== 'helm'
        camera.up.set(0, 1, 0)
        if (v === 'chase') controls.reset()
        else if (v === 'aerial') {
          // High over the starboard quarter, looking down on the boat and its wake.
          controls.target.set(0, 2.5, 0)
          camera.position.copy(bearing(s.heading + 145).multiplyScalar(26)).setY(50)
          controls.update()
        }
      },
      setHelm: (dir) => {
        helm = dir
      },
      setQuality: (q) => {
        if (q === mode) return
        mode = q
        if (q === 'high') setRatio(highRatio)
        else {
          auto = adaptive(autoMax, low ? 0.85 : 1)
          setRatio(auto.ratio)
        }
        sea.setShadowSize(q === 'high' && !low ? 4096 : low ? 1024 : 2048)
      },
      dispose: () => {
        renderer.setAnimationLoop(null)
        ro.disconnect()
        el.removeEventListener('keydown', onKey)
        el.removeEventListener('keyup', onKey)
        el.removeEventListener('blur', stopHelm, true)
        cv.removeEventListener('pointerdown', focus)
        controls.dispose()
        sea.dispose()
        scene.traverse((o) => {
          const m = o as T.Mesh
          m.geometry?.dispose()
          const mats = (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as T.Material[]
          mats.forEach((x) => {
            ;(x as T.MeshStandardMaterial).map?.dispose()
            x.dispose()
          })
        })
        renderer.dispose()
      },
    }
    return () => {
      engine.current?.dispose()
      engine.current = null
    }
    // The engine is built once; language and toggles are pushed in by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    engine.current?.setFlag(FLAG[lang])
  }, [lang, failed])
  useEffect(() => {
    engine.current?.setForces(forces)
  }, [forces])
  useEffect(() => {
    engine.current?.setView(view)
  }, [view, failed])
  useEffect(() => {
    engine.current?.setQuality(quality)
    try {
      localStorage.setItem(QUALITY_KEY, quality)
    } catch {
      // Private mode: the choice just lasts for this visit.
    }
  }, [quality, failed])

  const setValue = (key: SliderKey, v: number) => {
    const s = engine.current?.state
    if (s) {
      s[key] = v
      if (key === 'wind') s.turn = 0
    }
    setVals((old) => ({ ...old, [key]: v }))
  }

  const helmButton = (dir: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      engine.current?.setHelm(dir)
    },
    onLostPointerCapture: () => engine.current?.setHelm(0),
  })

  const slider = (cfg: (typeof SLIDERS)[number]) => (
    <label key={cfg.key} className="control" style={{ ['--accent' as string]: ACCENT[cfg.key] }}>
      <span>{t(cfg.label)}</span>
      <b>
        {cfg.key === 'sea' && <>{t(`sim.sea.${seaLabel(vals.sea)}`)} </>}
        {vals[cfg.key]}
        {cfg.unit}
      </b>
      <input
        type="range"
        min={0}
        max={cfg.max}
        value={vals[cfg.key]}
        aria-label={t(cfg.label)}
        onChange={(e) => setValue(cfg.key, e.currentTarget.valueAsNumber)}
        onPointerUp={(e) => e.currentTarget.blur()}
      />
    </label>
  )

  return (
    <div className="mx-auto max-w-6xl py-6 sm:px-4">
      <Link to="/" className="text-sm text-sea-500 hover:underline">
        ← {t('hub.title')}
      </Link>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-navy-900 dark:text-white">{t('sim.title')}</h1>
      <p className="mt-2 max-w-3xl text-slate-600 dark:text-slate-300">{t('sim.intro')}</p>

      <div ref={root} className="sail-sim mt-5" tabIndex={0} aria-label={t('sim.title')}>
        {failed ? (
          <p className="sim-error">{t('sim.webgl')}</p>
        ) : (
          <>
            <canvas ref={canvas} className="view" aria-label={t('sim.scene')} />
            <header>
              <div className="panel stats">
                <label>
                  <span>{t('sim.speed')}</span>
                  <strong ref={out.speed} />
                </label>
                <label>
                  <span>{t('sim.heading')}</span>
                  <strong ref={out.course} />
                </label>
                <label>
                  <span>{t('sim.apparent')}</span>
                  <strong ref={out.awa} />
                </label>
                <label className="pos">
                  <span>{t('sim.pos')}</span>
                  <strong ref={out.pos} />
                </label>
              </div>
              <button
                type="button"
                className={`toggle quality${quality === 'high' ? ' on' : ''}`}
                aria-pressed={quality === 'high'}
                title={t('sim.qualityHint')}
                aria-label={`${t('sim.quality')}: ${t(`sim.quality.${quality}`)}`}
                onClick={() => setQuality((q) => (q === 'high' ? 'auto' : 'high'))}
              >
                ◩<span> {t(`sim.quality.${quality}`)}</span>
              </button>
              <button
                type="button"
                className="cam"
                title={t('sim.camera')}
                aria-label={`${t('sim.camera')}: ${t(`sim.cam.${view}`)}`}
                onClick={() => setView((v) => VIEWS[(VIEWS.indexOf(v) + 1) % VIEWS.length]!)}
              >
                🎥<span> {t(`sim.cam.${view}`)}</span>
              </button>
              <button type="button" className={`toggle${forces ? ' on' : ''}`} aria-pressed={forces} aria-label={t('sim.forces')} onClick={() => setForces((f) => !f)}>
                ➹<span> {t('sim.forces')}</span>
              </button>
              <button
                type="button"
                className="reset"
                title={t('sim.reset')}
                aria-label={t('sim.reset')}
                onClick={() => {
                  engine.current?.reset()
                  setVals(pick(initial()))
                }}
              >
                ↺
              </button>
            </header>
            <section className="panel weather">
              <div className="summary">{t('sim.trueWind')}</div>
              <svg viewBox="-65 -65 130 130" width="132" role="img" aria-label={t('sim.windRel')}>
                <circle r="52" fill="none" stroke="#ffffff77" strokeDasharray="1 5.807" strokeWidth="5" />
                <path d="M0 0 -31 -42 A52 52 0 0 1 31 -42Z" fill="#ff966035" />
                <path d="M0 -24Q14 -4 8 18H-8Q-14 -4 0 -24" fill="white" />
                <path ref={out.arrow} d="M-3 -62H3V-42H9L0 -29 -9 -42H-3Z" fill="#68f6df" />
                <circle ref={out.dot} cy="-51" r="4" fill="#ffb353" />
              </svg>
              {SLIDERS.filter((x) => x.group === 'wind').map(slider)}
            </section>
            <section className="panel rig">
              <div className="summary">{t('sim.sailControls')}</div>
              {SLIDERS.filter((x) => x.group === 'rig').map(slider)}
              <div className="legend">
                <span>{t('sim.ease')}</span>
                <span>{t('sim.pull')}</span>
              </div>
            </section>
            {forces && (
              <ul className="panel forces" aria-label={t('sim.forces')}>
                {(['true', 'apparent', 'boat', 'drive', 'side'] as const).map((k) => (
                  <li key={k}>
                    <i style={{ background: FORCE_COLORS[k] }} />
                    {t(`sim.legend.${k}` as MessageKey)}
                  </li>
                ))}
              </ul>
            )}
            <footer>
              <output ref={out.hint} />
              <div className="panel helm">
                <button type="button" className="steer" aria-label={t('sim.portHelm')} {...helmButton(-1)}>
                  ◀
                </button>
                <button type="button" onClick={() => engine.current && maneuver(engine.current.state, false)}>
                  {t('sim.tack')}
                </button>
                <button type="button" onClick={() => engine.current && maneuver(engine.current.state, true)}>
                  {t('sim.gybe')}
                </button>
                <button type="button" className="steer" aria-label={t('sim.stbdHelm')} {...helmButton(1)}>
                  ▶
                </button>
              </div>
              <small>{t('sim.keys')}</small>
            </footer>
          </>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{t('sim.scene')}</p>

      <Theory />
    </div>
  )
}

function pick(s: SimState): Record<SliderKey, number> {
  return { wind: s.wind, knots: s.knots, sea: s.sea, main: s.main, jib: s.jib, sheet: s.sheet, port: s.port, starboard: s.starboard }
}

function Theory() {
  const { t } = useI18n()
  return (
    <section className="mt-10">
      <h2 className="text-2xl font-bold tracking-tight text-navy-900 dark:text-white">{t('sim.theory.title')}</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {([1, 2, 3, 4, 5, 6] as const).map((n) => (
          <article key={n} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-navy-900/60">
            <h3 className="font-semibold text-navy-900 dark:text-white">{t(`sim.th${n}.t` as MessageKey)}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{t(`sim.th${n}.d` as MessageKey)}</p>
          </article>
        ))}
      </div>
      <div className="mt-6 rounded-xl border border-sky-200 bg-sky-50 p-5 dark:border-sky-400/20 dark:bg-sky-950/30">
        <h3 className="font-semibold text-navy-900 dark:text-white">🧪 {t('sim.try.title')}</h3>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-700 dark:text-slate-200">
          {([1, 2, 3, 4, 5] as const).map((n) => (
            <li key={n}>{t(`sim.try${n}` as MessageKey)}</li>
          ))}
        </ul>
      </div>
    </section>
  )
}
