import L from 'leaflet'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Circle, ImageOverlay, MapContainer, Marker, Polygon, Polyline, Rectangle, SVGOverlay, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import type { Translate } from '../../i18n'
import { playHorn } from '../../lib/horn'
import { FlowField } from '../../map/FlowField'
import { formatRaceTime } from './raceApi'
import { RaceCompass } from './RaceCompass'
import { committeeIcon, pinBuoyIcon, raceBoatIcon, raceMarkIcon } from './raceIcons'
import {
  fromLatLon,
  initialState,
  norm180,
  norm360,
  POLAR,
  polarSpeedKn,
  SPEEDUP,
  SPIN_DOWN,
  SPIN_UP,
  spinFactor,
  step,
  toLatLon,
  windAt,
  type CourseData,
  type HelmEvent,
  type RaceState,
  type XY,
} from './sim'

/** Closest angle to the wind in the polar table: the no-go zone on the compass. */
const MIN_TWA = POLAR.twa[0]!
/** Below this true wind angle the spinnaker overpowers the boat (see SPIN in sim.ts). */
const SPIN_TOO_HIGH = 100

/** Best VMG angles for the wind strength (and the spinnaker downwind). */
export function bestAngles(tws: number, spin: boolean): { up: number; down: number } {
  let up = 45
  let upV = 0
  let down = 150
  let downV = 0
  // Not right on the edge of the no-go zone: a small header would stop the boat.
  for (let a = MIN_TWA + 4; a <= 70; a++) {
    const v = polarSpeedKn(a, tws) * Math.cos((a * Math.PI) / 180)
    if (v > upV) [up, upV] = [a, v]
  }
  for (let a = 110; a <= 180; a++) {
    const v = -polarSpeedKn(a, tws) * (spin ? spinFactor(a) : 1) * Math.cos((a * Math.PI) / 180)
    if (v > downV) [down, downV] = [a, v]
  }
  return { up, down }
}

const bearing = (from: XY, to: XY) => norm360((Math.atan2(to[0] - from[0], to[1] - from[1]) * 180) / Math.PI)

interface Props {
  course: CourseData
  t: Translate
  onEnd: (final: RaceState, events: HelmEvent[]) => void
}

/** Where the boat is heading next: the start line, a mark, or the middle of a gate / finish line. */
const legTarget = (c: CourseData, leg: number): XY | null => {
  if (leg === 0) return [(c.start.committee[0] + c.start.pin[0]) / 2, (c.start.committee[1] + c.start.pin[1]) / 2]
  const L = c.legs[leg - 1]
  if (!L) return null
  return L.kind === 'mark' ? L.at : [(L.a[0] + L.b[0]) / 2, (L.a[1] + L.b[1]) / 2]
}

const CARDINALS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
export const cardinal = (deg: number) => CARDINALS[Math.round(norm360(deg) / 22.5) % 16]!

function FitCourse({ course }: { course: CourseData }) {
  const map = useMap()
  useEffect(() => {
    const pts = [...course.objects.map((o) => o.at), [course.boat.x, course.boat.y] as XY].map(([x, y]) => toLatLon(course, x, y))
    // Keep the course clear of the clock and wind boxes drawn over the top of the map.
    map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [24, 130], paddingBottomRight: [24, 24] })
  }, [map, course])
  return null
}

function ClickToSteer({ course, onPoint }: { course: CourseData; onPoint: (p: XY) => void }) {
  useMapEvents({
    click(e) {
      onPoint(fromLatLon(course, e.latlng.lat, e.latlng.lng))
    },
  })
  return null
}

/** Puffs as soft dark patches on the water (darker = more wind); the streaks come from FlowField. */
function WindField({ course, t, show }: { course: CourseData; t: number; show: boolean }) {
  const [bx0, by0, bx1, by1] = course.bounds
  const pts = useMemo(() => {
    const ms = course.objects.map((o) => o.at)
    const xs = ms.map((p) => p[0])
    const ys = ms.map((p) => p[1])
    const pad = course.legM * 0.45
    const x0 = Math.max(bx0, Math.min(...xs) - pad)
    const x1 = Math.min(bx1, Math.max(...xs) + pad)
    const y0 = Math.max(by0, Math.min(...ys) - pad)
    const y1 = Math.min(by1, Math.max(...ys) + pad)
    const g = Math.max(x1 - x0, y1 - y0) / 14
    const out: XY[] = []
    for (let y = y0 + g / 2; y < y1; y += g) for (let x = x0 + g / 2; x < x1; x += g) out.push([x, y])
    return { out, g }
  }, [course, bx0, bx1, by0, by1])
  if (!show) return null
  const sw = toLatLon(course, bx0, by0)
  const ne = toLatLon(course, bx1, by1)
  const base = course.wind.speed
  return (
    <SVGOverlay bounds={[sw, ne]} attributes={{ viewBox: `${bx0} ${-by1} ${bx1 - bx0} ${by1 - by0}`, preserveAspectRatio: 'none' }}>
      <defs>
        <radialGradient id="rc-puff">
          <stop offset="0" stopColor="#0b3a5c" stopOpacity="0.5" />
          <stop offset="1" stopColor="#0b3a5c" stopOpacity="0" />
        </radialGradient>
      </defs>
      {pts.out.map(([x, y]) => {
        const w = windAt(course.wind, t, x, y)
        // Darker patches for more wind than the course mean; light water (no patch) is a lull.
        const k = Math.max(0, Math.min(1, (w.tws / base - 0.98) / 0.25))
        return k > 0 ? <circle key={`p${x}-${y}`} cx={x} cy={-y} r={pts.g * 1.05} fill="url(#rc-puff)" opacity={k * 0.75} /> : null
      })}
    </SVGOverlay>
  )
}

/** Sea courses: tint the land of the race grid so the crash line is visible on the map. */
function LandMask({ course }: { course: CourseData }) {
  const url = useMemo(() => {
    const m = course.mask!
    const bin = atob(m.bits)
    const canvas = document.createElement('canvas')
    canvas.width = m.nx
    canvas.height = m.ny
    const ctx = canvas.getContext('2d')!
    const img = ctx.createImageData(m.nx, m.ny)
    const water = (ix: number, iy: number) => {
      if (ix < 0 || iy < 0 || ix >= m.nx || iy >= m.ny) return true
      const i = iy * m.nx + ix
      return (bin.charCodeAt(i >> 3) & (1 << (i & 7))) !== 0
    }
    for (let iy = 0; iy < m.ny; iy++)
      for (let ix = 0; ix < m.nx; ix++) {
        if (water(ix, iy)) continue
        const shore = water(ix + 1, iy) || water(ix - 1, iy) || water(ix, iy + 1) || water(ix, iy - 1)
        img.data.set(shore ? [180, 83, 9, 150] : [241, 226, 180, 40], ((m.ny - 1 - iy) * m.nx + ix) * 4)
      }
    ctx.putImageData(img, 0, 0)
    return canvas.toDataURL()
  }, [course])
  const m = course.mask!
  return <ImageOverlay url={url} bounds={[toLatLon(course, m.x0, m.y0), toLatLon(course, m.x0 + m.nx * m.cell, m.y0 + m.ny * m.cell)]} />
}

export function RaceGame({ course, t, onEnd }: Props) {
  const stateRef = useRef<RaceState>(initialState(course))
  const prevRef = useRef<RaceState>(stateRef.current)
  const eventsRef = useRef<HelmEvent[]>([])
  const targetRef = useRef(course.boat.heading)
  const lastTargetRef = useRef(course.boat.heading)
  const spinRef = useRef(0)
  const lastSpinRef = useRef(0)
  const boatRef = useRef<L.Marker | null>(null)
  const [hud, setHud] = useState<RaceState>(stateRef.current)
  const [track, setTrack] = useState<[number, number][]>([])
  const [showWind, setShowWind] = useState(true)
  const [showLaylines, setShowLaylines] = useState(true)
  const [over, setOver] = useState(false)
  const onEndRef = useRef(onEnd)
  onEndRef.current = onEnd

  const setTarget = useCallback((h: number) => {
    // 0–359 only: 360 is the spinnaker code in the helm log.
    targetRef.current = Math.round(norm360(h)) % 360
  }, [])

  const helm = useMemo(
    () => ({
      turn: (d: number) => setTarget(targetRef.current + d),
      tack: () => {
        const s = stateRef.current
        setTarget(s.windDir + norm180(s.windDir - s.heading))
      },
      closeHauled: () => {
        const s = stateRef.current
        const { up } = bestAngles(s.tws, false)
        setTarget(norm180(s.windDir - s.heading) >= 0 ? s.windDir - up : s.windDir + up)
      },
      run: () => {
        const s = stateRef.current
        const { down } = bestAngles(s.tws, s.spin === 1 || s.spinWant === 1)
        setTarget(norm180(s.windDir - s.heading) >= 0 ? s.windDir - down : s.windDir + down)
      },
      toward: (p: XY) => {
        const s = stateRef.current
        setTarget(bearing([s.x, s.y], p))
      },
      spinnaker: () => {
        spinRef.current = spinRef.current ? 0 : 1
        setHud((h) => ({ ...h, spinWant: spinRef.current }))
      },
    }),
    [setTarget],
  )

  // Game loop: fixed one-second simulation steps, interpolated for smooth drawing.
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    let acc = 0
    let hornAtGun = false
    const horn = (pattern: string, opts: Parameters<typeof playHorn>[1]) => {
      try {
        playHorn(pattern, opts)
      } catch {
        // audio not available
      }
    }
    horn('-', { long: 1.2 })
    const frame = (now: number) => {
      acc += Math.min(0.25, (now - last) / 1000) * SPEEDUP
      last = now
      let s = stateRef.current
      while (acc >= 1 && s.status === 'racing') {
        if (targetRef.current !== lastTargetRef.current) {
          eventsRef.current.push([s.t, targetRef.current])
          lastTargetRef.current = targetRef.current
        }
        if (spinRef.current !== lastSpinRef.current) {
          eventsRef.current.push([s.t, spinRef.current ? SPIN_UP : SPIN_DOWN])
          lastSpinRef.current = spinRef.current
        }
        prevRef.current = s
        s = step(course, s, targetRef.current, spinRef.current)
        stateRef.current = s
        acc -= 1
        if (s.t === 0 && !hornAtGun) {
          hornAtGun = true
          horn(s.ocs ? '..' : '.', { short: 0.6 })
        }
        if (s.t > 0) setTrack((tr) => [...tr, toLatLon(course, s.x, s.y)])
        setHud(s)
      }
      const p = prevRef.current
      const f = s.status === 'racing' ? Math.min(1, acc) : 1
      boatRef.current?.setLatLng(toLatLon(course, p.x + (s.x - p.x) * f, p.y + (s.y - p.y) * f))
      if (s.status !== 'racing') {
        if (s.status === 'finished') horn('.', { short: 0.9 })
        setOver(true)
        onEndRef.current(s, eventsRef.current)
        return
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [course])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (over || (e.target instanceof HTMLElement && e.target.closest('input, textarea, select'))) return
      const big = e.shiftKey ? 10 : 3
      if (e.key === 'ArrowLeft') helm.turn(-big)
      else if (e.key === 'ArrowRight') helm.turn(big)
      else if (e.key === 'ArrowUp') helm.closeHauled()
      else if (e.key === 'ArrowDown') helm.run()
      else if (e.key === ' ' || e.key.toLowerCase() === 't') helm.tack()
      else if (e.key.toLowerCase() === 's') helm.spinnaker()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [helm, over])

  const ll = (p: XY) => toLatLon(course, p[0], p[1])
  const next = legTarget(course, hud.leg)
  const nextLeg = hud.leg > 0 ? course.legs[hud.leg - 1] : undefined
  const pos: XY = [hud.x, hud.y]
  // Upwind when the next target lies within ~60° of the wind direction, downwind within ~60° of its back.
  const legDir = (() => {
    const p = hud.leg === 0 ? legTarget(course, 1) : next
    if (!p) return 0
    const off = Math.abs(norm180(bearing(pos, p) - hud.windDir))
    return off < 60 ? 1 : off > 120 ? -1 : 0
  })()
  const upwindLeg = legDir === 1
  const downwindLeg = legDir === -1 && hud.leg > 0
  const spinUp = hud.spin === 1 || hud.spinWant === 1
  const angles = bestAngles(hud.tws, spinUp)
  const shift = norm180(hud.windDir - course.wind.dir)
  const lift = hud.side > 0 ? shift : -shift
  const kn = (hud.speed * 3600) / 1852
  const boatIco = useMemo(
    () => raceBoatIcon({ heading: hud.heading, twa: hud.twa, spin: hud.spin, spinT: hud.spinT, spinWant: hud.spinWant, speedKn: kn }),
    // Speed only changes the wake: redraw it in steps of 0.5 kn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hud.heading, hud.twa, hud.spin, hud.spinT, hud.spinWant, Math.round(kn * 2)],
  )
  // The game loop moves the boat marker itself; React only sets its first position.
  const boatStart = useMemo(() => toLatLon(course, course.boat.x, course.boat.y), [course])

  const markBrg = next ? bearing(pos, next) : null
  const markDist = next ? Math.hypot(next[0] - hud.x, next[1] - hud.y) : 0
  const vmgKn = markBrg === null ? 0 : kn * Math.cos(((hud.heading - markBrg) * Math.PI) / 180)
  const lineDist = (() => {
    const [cx, cy] = course.start.committee
    const [px, py] = course.start.pin
    const dx = px - cx
    const dy = py - cy
    const len2 = dx * dx + dy * dy
    const u = Math.max(0, Math.min(1, ((hud.x - cx) * dx + (hud.y - cy) * dy) / len2))
    return Math.hypot(cx + dx * u - hud.x, cy + dy * u - hud.y)
  })()

  const laylines = useMemo(() => {
    if (!showLaylines || !next || (!upwindLeg && !downwindLeg)) return []
    const ends: XY[] = nextLeg && nextLeg.kind !== 'mark' ? [nextLeg.a, nextLeg.b] : hud.leg === 0 ? [legTarget(course, 1)!] : [next]
    const len = course.legM * 0.9
    const lines: [number, number][][] = []
    for (const e of ends)
      for (const sgn of [-1, 1]) {
        // Upwind laylines run back downwind from the mark; downwind ones run back up towards the wind.
        const back = upwindLeg ? hud.windDir + 180 + sgn * angles.up : hud.windDir + sgn * (180 - angles.down)
        const a = (back * Math.PI) / 180
        lines.push([ll(e), ll([e[0] + Math.sin(a) * len, e[1] + Math.cos(a) * len])])
      }
    return lines
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showLaylines, upwindLeg, downwindLeg, hud.leg, Math.round(hud.windDir), angles.up, angles.down])

  const clock = hud.t < 0 ? `−${formatRaceTime(-hud.t).replace(/\.0$/, '')}` : formatRaceTime(hud.t).replace(/\.0$/, '')
  const legName = (leg: number) => {
    if (leg === 0) return t('rc.leg.start')
    const L = course.legs[leg - 1]
    if (!L) return t('rc.leg.done')
    if (L.kind === 'mark') return t('rc.leg.mark', { label: L.label, side: t(L.side > 0 ? 'rc.port' : 'rc.starboard') })
    return L.kind === 'gate' ? t('rc.leg.gate', { label: L.label }) : t('rc.leg.finish')
  }
  const isNext = (label: string) => !!nextLeg && (nextLeg.kind === 'mark' ? nextLeg.label === label : nextLeg.kind === 'gate' && nextLeg.label.split('/').includes(label))

  // Spinnaker state and advice.
  const spinState: 'down' | 'hoisting' | 'up' | 'dropping' = hud.spinT > 0 ? (hud.spin ? 'dropping' : 'hoisting') : hud.spin ? 'up' : 'down'
  const spinAdvice: { tone: 'warn' | 'tip'; key: 'rc.spin.tooHigh' | 'rc.spin.dropNow' | 'rc.spin.hoistTip' } | null = (() => {
    if (hud.spin === 1 && hud.spinT === 0 && Math.abs(hud.twa) < SPIN_TOO_HIGH) return { tone: 'warn', key: 'rc.spin.tooHigh' }
    if (hud.spin === 1 && hud.spinWant === 1 && nextLeg && nextLeg.kind !== 'mark' && downwindLeg && markDist < 160) return { tone: 'warn', key: 'rc.spin.dropNow' }
    if (hud.spin === 0 && hud.spinWant === 0 && hud.t > 0 && downwindLeg && markDist > 200 && Math.abs(hud.twa) > 120) return { tone: 'tip', key: 'rc.spin.hoistTip' }
    return null
  })()

  const base = 'rounded-lg border px-3 py-2 text-sm font-semibold shadow-sm active:scale-95'
  const btn = `${base} border-slate-300 bg-white hover:bg-slate-50 dark:border-white/20 dark:bg-white/10 dark:hover:bg-white/15`
  const spinBtn =
    spinState === 'down'
      ? btn
      : `${base} border-rose-600 bg-rose-600 text-white hover:bg-rose-700 ${spinState === 'up' ? '' : 'animate-pulse'}`

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">
        <MapContainer center={ll([0, 0])} zoom={15} className="h-[62vh] min-h-[380px] w-full" scrollWheelZoom>

          <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={18} />
          <FitCourse course={course} />
          <ClickToSteer course={course} onPoint={helm.toward} />
          <WindField course={course} t={hud.t} show={showWind} />
          <Rectangle bounds={[ll([course.bounds[0], course.bounds[1]]), ll([course.bounds[2], course.bounds[3]])]} pathOptions={{ color: '#dc2626', weight: 1, dashArray: '6 6', fill: false }} />
          {course.water.map((poly, i) => (
            <Polygon key={`w${i}`} positions={poly.map((r) => r.map(ll))} pathOptions={{ color: '#b45309', weight: 1, dashArray: '3 4', opacity: 0.55, fill: false }} />
          ))}
          {course.land.map((r, i) => (
            <Polygon key={`l${i}`} positions={r.map(ll)} pathOptions={{ color: '#b45309', weight: 1, fillColor: '#f1e2b4', fillOpacity: 0.6 }} />
          ))}
          <Polyline positions={[ll(course.start.committee), ll(course.start.pin)]} pathOptions={{ color: '#f97316', weight: 2.5, dashArray: '8 6' }} />
          {course.legs.map((L, i) =>
            L.kind === 'mark' ? null : (
              <Polyline
                key={`line${i}`}
                positions={[ll(L.a), ll(L.b)]}
                pathOptions={L.kind === 'finish' ? { color: '#2563eb', weight: 2.5, dashArray: '2 5' } : { color: '#f97316', weight: 1, dashArray: '2 6', opacity: 0.7 }}
              />
            ),
          )}
          {laylines.map((l, i) => (
            <Polyline key={i} positions={l} pathOptions={{ color: upwindLeg ? '#7c3aed' : '#16a34a', weight: 1.5, dashArray: '6 6', opacity: 0.75 }} />
          ))}
          {course.mask && <LandMask course={course} />}
          {course.objects.map((o, i) => (
            <Marker
              key={`o${i}`}
              position={ll(o.at)}
              interactive={false}
              icon={
                o.kind === 'committee' || o.kind === 'finishBoat'
                  ? committeeIcon(o.label, o.color)
                  : o.kind === 'mark'
                    ? raceMarkIcon(o.label, o.color, isNext(o.label))
                    : pinBuoyIcon(o.color)
              }
            />
          ))}
          {next && hud.leg !== 0 && <Circle center={ll(next)} radius={22} pathOptions={{ color: '#facc15', weight: 2, fill: false, dashArray: '4 4' }} />}
          {next && hud.status === 'racing' && (
            <Polyline positions={[ll(pos), ll(next)]} pathOptions={{ color: '#ca8a04', weight: 1.2, dashArray: '2 6', opacity: 0.8 }} />
          )}
          {track.length > 1 && <Polyline positions={track} pathOptions={{ color: '#0b3a5c', weight: 2, opacity: 0.6 }} />}
          <Marker position={boatStart} icon={boatIco} ref={boatRef} interactive={false} zIndexOffset={1000} />
        </MapContainer>

        <div className="pointer-events-none absolute left-2 top-2 z-[1000] max-w-[58%] space-y-1.5 sm:max-w-xs">
          <div className="rounded-lg bg-white/90 px-3 py-2 shadow dark:bg-navy-950/85">
            <p className={`font-mono text-2xl font-bold tabular-nums ${hud.t < 0 ? 'text-amber-600' : 'text-navy-900 dark:text-white'}`}>{clock}</p>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {t('rc.next')}: <strong>{legName(hud.leg)}</strong>
              {next && hud.leg > 0 && (
                <span className="font-mono">
                  {' '}
                  · {Math.round(markDist)} m · {String(Math.round(markBrg ?? 0) % 360).padStart(3, '0')}°
                </span>
              )}
            </p>
            {hud.t < 0 && (
              <p className="font-mono text-xs text-amber-700 dark:text-amber-400">
                {t('rc.toLine', { m: Math.round(lineDist), s: hud.speed > 0.3 ? Math.round(lineDist / hud.speed) : '–' })}
              </p>
            )}
            <p className="font-mono text-xs sm:hidden">
              {kn.toFixed(1)} kn · {Math.round(Math.abs(hud.twa))}° · VMG {vmgKn.toFixed(1)}
            </p>
            <p className="font-mono text-xs text-slate-500 sm:hidden">
              {t('rc.wind')} {hud.tws.toFixed(1)} kn · {cardinal(hud.windDir)}
            </p>
          </div>
          {hud.t < 0 && (
            <div className={`rounded-lg bg-amber-100/95 px-3 py-1.5 text-xs font-medium text-amber-900 shadow ${hud.speed < 0.5 ? '' : 'hidden sm:block'}`}>
              {hud.speed < 0.5 ? t('rc.seq.go') : hud.t < -50 ? t('rc.seq.oneMinute') : t('rc.seq.wait')}
            </div>
          )}
          {hud.ocs && (
            <div className="flex items-center gap-2 rounded-lg bg-white/95 px-3 py-1.5 text-xs font-semibold text-rose-700 shadow">
              <svg viewBox="0 0 30 20" className="h-4 w-6 shrink-0" aria-hidden>
                <rect width="30" height="20" fill="#fff" stroke="#1e3a8a" />
                <path d="M13 0h4v20h-4zM0 8h30v4H0z" fill="#1e3a8a" />
              </svg>
              {t('rc.ocs')}
            </div>
          )}
        </div>
        {spinAdvice && (
          <div
            role="status"
            className={`pointer-events-none absolute bottom-7 left-1/2 z-[1000] w-max max-w-[90%] -translate-x-1/2 rounded-lg px-3 py-1.5 text-center text-xs font-semibold shadow ${spinAdvice.tone === 'warn' ? 'bg-rose-600 text-white' : 'bg-sky-100/95 text-sky-900'}`}
          >
            {t(spinAdvice.key)}
          </div>
        )}

        {showWind && <FlowField env={{ windFromDeg: Math.round(hud.windDir), windSpeedKn: course.wind.speed, currentSetDeg: 0, currentSpeedKn: 0 }} />}
        <div className="pointer-events-none absolute right-2 top-2 z-[1000] flex flex-col items-center gap-1.5 sm:w-44">
          <RaceCompass
            heading={hud.heading}
            windDir={hud.windDir}
            minTwa={MIN_TWA}
            upTwa={angles.up}
            downTwa={angles.down}
            markBearing={hud.leg > 0 ? markBrg : null}
            label={t('rc.compass', { hdg: Math.round(hud.heading) % 360, dir: Math.round(hud.windDir) % 360 })}
            noGoLabel={t('rp.noGoShort')}
          />
          <div className="hidden w-full rounded-lg bg-white/90 px-3 py-2 text-xs shadow sm:block dark:bg-navy-950/85">
            <p className="font-mono text-base font-bold">{hud.tws.toFixed(1)} kn</p>
            <p className="text-slate-500">{t('rc.windFrom', { dir: `${cardinal(hud.windDir)} ${Math.round(hud.windDir) % 360}` })}</p>
            {hud.t >= 0 && upwindLeg && hud.leg !== 0 && Math.abs(lift) >= 1 && (
              <p className={`mt-1 font-semibold ${lift > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {lift > 0 ? t('rc.lift', { d: Math.round(Math.abs(lift)) }) : t('rc.header', { d: Math.round(Math.abs(lift)) })}
              </p>
            )}
            <dl className="mt-1 grid grid-cols-2 gap-x-2 font-mono">
              <dt className="font-sans text-slate-500">{t('rc.speed')}</dt>
              <dd className="text-right">{kn.toFixed(1)} kn</dd>
              <dt className="font-sans text-slate-500">{t('rc.heading')}</dt>
              <dd className="text-right">{String(Math.round(hud.heading) % 360).padStart(3, '0')}°</dd>
              <dt className="font-sans text-slate-500">TWA</dt>
              <dd className={`text-right ${Math.abs(hud.twa) < MIN_TWA ? 'font-bold text-rose-600' : ''}`}>
                {Math.round(Math.abs(hud.twa))}° {hud.twa >= 0 ? 'S' : 'P'}
              </dd>
              <dt className="font-sans text-slate-500">{t('rc.target')}</dt>
              <dd className="text-right text-emerald-700 dark:text-emerald-400">
                {angles.up}° / {angles.down}°
              </dd>
              <dt className="font-sans text-slate-500">VMG</dt>
              <dd className="text-right">{vmgKn.toFixed(1)} kn</dd>
              <dt className="font-sans text-slate-500">{t('rc.tacksGybes')}</dt>
              <dd className="text-right">
                {hud.tacks} / {hud.gybes}
              </dd>
            </dl>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2" role="group" aria-label={t('rc.helm')}>
        <button type="button" className={btn} onClick={() => helm.turn(-10)} aria-label={t('rc.port10')}>
          ⟲ 10°
        </button>
        <button type="button" className={btn} onClick={() => helm.turn(-3)} aria-label={t('rc.port3')}>
          ⟲ 3°
        </button>
        <button type="button" className={`${base} min-w-24 border-navy-900 bg-navy-900 text-white hover:bg-navy-700 dark:border-sea-500 dark:bg-sea-500`} onClick={helm.tack}>
          {Math.abs(hud.twa) < 90 ? t('rc.tack') : t('rc.gybe')}
        </button>
        <button type="button" className={btn} onClick={() => helm.turn(3)} aria-label={t('rc.stbd3')}>
          3° ⟳
        </button>
        <button type="button" className={btn} onClick={() => helm.turn(10)} aria-label={t('rc.stbd10')}>
          10° ⟳
        </button>
        <span className="mx-1 hidden h-6 w-px bg-slate-300 sm:block" />
        <button type="button" className={btn} onClick={helm.closeHauled}>
          ↑ {t('rc.closeHauled')}
        </button>
        <button type="button" className={btn} onClick={helm.run}>
          ↓ {t('rc.run')}
        </button>
        <button type="button" className={`${spinBtn} inline-flex items-center gap-1.5`} onClick={helm.spinnaker} aria-pressed={hud.spinWant === 1}>
          <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden>
            <path d="M3 17 C1 9 6 2 10 2 C14 2 19 9 17 17 Q10 14 3 17Z" fill="#dc2626" stroke="#fff" strokeWidth="1" />
            <path d="M8 2.5 Q6.5 10 7.5 15.5 M12 2.5 Q13.5 10 12.5 15.5" stroke="#fff" strokeWidth="1.6" fill="none" />
          </svg>
          {t(`rc.spin.${spinState}`)}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-slate-600 dark:text-slate-300">
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" checked={showWind} onChange={(e) => setShowWind(e.target.checked)} /> {t('rc.showWind')}
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" checked={showLaylines} onChange={(e) => setShowLaylines(e.target.checked)} /> {t('rc.showLaylines')}
        </label>
        <span className="hidden md:inline">{t('rc.keys')}</span>
      </div>
    </div>
  )
}
