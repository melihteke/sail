interface Props {
  heading: number
  windDir: number
  /** Closest angle to the wind: the no-go zone is windDir ± minTwa. */
  minTwa: number
  /** Best VMG angles (true wind angle) up and downwind, drawn as small target ticks. */
  upTwa: number
  downTwa: number
  /** Bearing to the next mark, if any. */
  markBearing: number | null
  label: string
  noGoLabel: string
}

const C = 70
const RIM = 61
const BAND = 53

const pt = (bearing: number, r: number): [number, number] => {
  const a = (bearing * Math.PI) / 180
  return [C + Math.sin(a) * r, C - Math.cos(a) * r]
}
const f = (v: number) => v.toFixed(1)

/** Annulus sector between radii r0 < r1 from bearing a0 clockwise to a1. */
function band(a0: number, a1: number, r0: number, r1: number): string {
  const [x0, y0] = pt(a0, r1)
  const [x1, y1] = pt(a1, r1)
  const [x2, y2] = pt(a1, r0)
  const [x3, y3] = pt(a0, r0)
  const large = a1 - a0 > 180 ? 1 : 0
  return `M${f(x0)} ${f(y0)} A${r1} ${r1} 0 ${large} 1 ${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)} A${r0} ${r0} 0 ${large} 0 ${f(x3)} ${f(y3)} Z`
}

/**
 * Race compass: the rose is north-up like the map. The wind arrow keeps the academy style (dot where
 * the wind comes from, arrowhead towards the boat). The no-go zone is a red band on the rim with a
 * faint wedge inside, so the arrow never hides it. The boat in the middle points along the heading,
 * green ticks mark the best upwind / downwind angles and the yellow diamond the next mark.
 */
export function RaceCompass({ heading, windDir, minTwa, upTwa, downTwa, markBearing, label, noGoLabel }: Props) {
  const twa = ((((windDir - heading) % 360) + 540) % 360) - 180
  const inNoGo = Math.abs(twa) < minTwa
  const [tx, ty] = pt(windDir, 44)
  const [hx, hy] = pt(windDir, 15)
  const [lx, ly] = pt(heading, BAND - 1)
  const [hx0, hy0] = pt(heading, 12)
  const wedgeA = pt(windDir - minTwa, BAND)
  const wedgeB = pt(windDir + minTwa, BAND)
  // Text along the no-go band, written left to right whichever way the wind blows.
  const bottom = Math.cos((windDir * Math.PI) / 180) < 0
  const arcR = (BAND + RIM) / 2
  const [ta0x, ta0y] = pt(windDir - minTwa + 4, arcR)
  const [ta1x, ta1y] = pt(windDir + minTwa - 4, arcR)
  const textArc = bottom
    ? `M${f(ta1x)} ${f(ta1y)} A${arcR} ${arcR} 0 0 0 ${f(ta0x)} ${f(ta0y)}`
    : `M${f(ta0x)} ${f(ta0y)} A${arcR} ${arcR} 0 0 1 ${f(ta1x)} ${f(ta1y)}`
  const targets = [windDir - upTwa, windDir + upTwa, windDir + 180 - (180 - downTwa), windDir + 180 + (180 - downTwa)]
  return (
    <svg viewBox="0 0 140 140" className="h-28 w-28 drop-shadow md:h-36 md:w-36" role="img" aria-label={label}>
      <defs>
        <marker id="rcc-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto">
          <path d="M0 0 L10 5 L0 10 Z" fill="#0b3a5c" />
        </marker>
        <path id="rcc-nogo-arc" d={textArc} />
      </defs>
      <circle cx={C} cy={C} r={RIM + 4} fill="rgba(255,255,255,0.95)" stroke="#94a3b8" />
      <circle cx={C} cy={C} r={BAND} fill="none" stroke="#e2e8f0" />
      {/* no-go: faint wedge plus a strong band on the rim */}
      <path d={`M${C} ${C} L${f(wedgeA[0])} ${f(wedgeA[1])} A${BAND} ${BAND} 0 0 1 ${f(wedgeB[0])} ${f(wedgeB[1])} Z`} fill={inNoGo ? 'rgba(220,38,38,0.16)' : 'rgba(220,38,38,0.07)'} />
      <path d={band(windDir - minTwa, windDir + minTwa, BAND, RIM)} fill={inNoGo ? '#dc2626' : 'rgba(220,38,38,0.72)'} />
      <text fontSize="6.4" fontWeight="700" fill="#fff" letterSpacing="0.4" dy="2.2">
        <textPath href="#rcc-nogo-arc" startOffset="50%" textAnchor="middle">
          {noGoLabel.toUpperCase()}
        </textPath>
      </text>
      {/* ticks every 10°, longer every 30° */}
      {Array.from({ length: 36 }, (_, i) => {
        const a = i * 10
        const [x0, y0] = pt(a, i % 3 === 0 ? BAND - 5 : BAND - 2.5)
        const [x1, y1] = pt(a, BAND)
        return <line key={a} x1={f(x0)} y1={f(y0)} x2={f(x1)} y2={f(y1)} stroke="#94a3b8" strokeWidth={i % 9 === 0 ? 1.4 : 0.7} />
      })}
      {['N', 'E', 'S', 'W'].map((l, i) => {
        const [x, y] = pt(i * 90, BAND - 11)
        return (
          <text key={l} x={f(x)} y={f(y + 3)} textAnchor="middle" fontSize="8.5" fontWeight="700" fill={l === 'N' ? '#b91c1c' : '#334155'}>
            {l}
          </text>
        )
      })}
      {/* best VMG angles */}
      {targets.map((a, i) => {
        const [x0, y0] = pt(a, RIM - 1)
        const [x1, y1] = pt(a, BAND + 1)
        return <line key={i} x1={f(x0)} y1={f(y0)} x2={f(x1)} y2={f(y1)} stroke="#16a34a" strokeWidth="2.2" strokeLinecap="round" />
      })}
      {/* next mark */}
      {markBearing !== null && (
        <g transform={`translate(${f(pt(markBearing, (BAND + RIM) / 2)[0])} ${f(pt(markBearing, (BAND + RIM) / 2)[1])}) rotate(${f(markBearing)})`}>
          <path d="M0 -4.6 L3.6 0 L0 4.6 L-3.6 0Z" fill="#facc15" stroke="#854d0e" strokeWidth="0.9" />
        </g>
      )}
      {/* heading: lubber line out to the rim and a pointer outside it */}
      <line x1={f(hx0)} y1={f(hy0)} x2={f(lx)} y2={f(ly)} stroke={inNoGo ? '#dc2626' : '#0b3a5c'} strokeWidth="0.9" strokeDasharray="2 2.5" opacity="0.55" />
      <g transform={`rotate(${f(heading)} ${C} ${C})`}>
        <path d={`M${C} ${C - RIM - 0.5} l-3.6 -5 h7.2 z`} fill={inNoGo ? '#dc2626' : '#0b3a5c'} stroke="#fff" strokeWidth="0.6" />
      </g>
      {/* wind arrow (same style as the route planner): from the wind's side towards the boat */}
      <circle cx={f(tx)} cy={f(ty)} r="3" fill="#0b3a5c" />
      <line x1={f(tx)} y1={f(ty)} x2={f(hx)} y2={f(hy)} stroke="#0b3a5c" strokeWidth="3.2" strokeLinecap="round" markerEnd="url(#rcc-arrow)" />
      {/* own boat */}
      <g transform={`rotate(${f(heading)} ${C} ${C})`}>
        <path
          d={`M${C} ${C - 10} C${C + 4} ${C - 6} ${C + 4.6} ${C + 1} ${C + 3.6} ${C + 8} L${C - 3.6} ${C + 8} C${C - 4.6} ${C + 1} ${C - 4} ${C - 6} ${C} ${C - 10} Z`}
          fill={inNoGo ? '#dc2626' : '#0b3a5c'}
          stroke="#fff"
          strokeWidth="1.1"
        />
      </g>
    </svg>
  )
}
