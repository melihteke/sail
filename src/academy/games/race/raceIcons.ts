import L from 'leaflet'

const icon = (html: string, w: number, h: number, ax = w / 2, ay = h / 2) =>
  L.divIcon({ className: 'sg-divicon', iconSize: [w, h], iconAnchor: [ax, ay], html })

/** Inflatable orange race mark with a label. */
export function raceMarkIcon(label: string, color = '#f97316', next = false): L.DivIcon {
  return icon(
    `<div style="position:relative;width:34px;height:40px">
      ${next ? '<span style="position:absolute;left:1px;top:7px;width:32px;height:32px;border-radius:50%;border:2px dashed #fde047;animation:rc-spin 6s linear infinite"></span>' : ''}
      <svg viewBox="0 0 34 40" width="34" height="40" style="position:absolute;inset:0;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.45))">
        <ellipse cx="17" cy="32" rx="8" ry="2.6" fill="rgba(0,0,0,.25)"/>
        <path d="M10 31 L13 15 Q17 11 21 15 L24 31 Q17 34 10 31Z" fill="${color}" stroke="#7c2d12" stroke-width="0.8"/>
        <path d="M12.2 22 Q17 24 21.8 22" fill="none" stroke="#fff" stroke-width="1.6"/>
      </svg>
      <span style="position:absolute;left:23px;top:0;font:700 11px system-ui;color:#0b3a5c;background:#fff;border-radius:4px;padding:0 3px;box-shadow:0 1px 2px rgba(0,0,0,.3)">${label}</span>
    </div>`,
    34,
    40,
    17,
    31,
  )
}

/**
 * Committee / finish boat: a motor vessel in profile (white hull, navy boot top, wheelhouse and
 * flybridge) flying the line flag with its label: orange "RC" at the start, blue "F" at the finish.
 */
export function committeeIcon(label: string, flag: string): L.DivIcon {
  return icon(
    `<svg viewBox="0 0 64 46" width="64" height="46" style="overflow:visible;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.4))">
      <ellipse cx="31" cy="39.5" rx="27" ry="3" fill="rgba(11,58,92,.28)"/>
      <path d="M8 39 Q20 41.5 31 39.4 Q43 37.6 55 39.6" fill="none" stroke="#fff" stroke-width="1" opacity=".8"/>
      <path d="M3 27.5 H55.5 Q60 27.5 59 29.5 L52.5 38.5 H10 Q5.5 37.8 3 27.5Z" fill="#f8fafc" stroke="#1e293b" stroke-width="0.9"/>
      <path d="M5.4 34 H56.2 L52.5 38.5 H10 Q7 38 5.4 34Z" fill="#0b3a5c"/>
      <path d="M3.6 30 H57.8" stroke="${flag}" stroke-width="1.6"/>
      <path d="M12 27.5 L14 19.5 H37 L44 27.5Z" fill="#f1f5f9" stroke="#1e293b" stroke-width="0.8"/>
      <path d="M16 21.5 H36 L40.2 25.6 H15.2Z" fill="#1e3a5f"/>
      <path d="M24 21.5 V25.6 M31 21.5 V25.6" stroke="#f1f5f9" stroke-width="0.8"/>
      <path d="M17 19.5 L18.5 15 H31 L33.5 19.5Z" fill="#e2e8f0" stroke="#1e293b" stroke-width="0.7"/>
      <path d="M45 27.5 H52" stroke="#64748b" stroke-width="1.2"/>
      <line x1="25" y1="15" x2="25" y2="1" stroke="#1e293b" stroke-width="1.2"/>
      <line x1="21.5" y1="6" x2="28.5" y2="6" stroke="#1e293b" stroke-width="0.8"/>
      <path d="M25.6 1.5 H39 Q37.6 5.5 39 9.6 H25.6Z" fill="${flag}" stroke="#1e293b" stroke-width="0.6"/>
      <text x="32" y="8" text-anchor="middle" font-family="system-ui,sans-serif" font-size="6" font-weight="800" fill="#fff">${label}</text>
    </svg>`,
    64,
    46,
    31,
    37,
  )
}

export interface BoatLook {
  heading: number
  /** True wind angle, + = wind over starboard. */
  twa: number
  /** Spinnaker: up (1) / down (0), seconds of hoist/drop work left and the order being worked on. */
  spin: number
  spinT: number
  spinWant: number
  speedKn: number
}

const BS = 88
const BC = BS / 2
const MAST_Y = 37
const pf = (v: number) => v.toFixed(1)

type Pt = { x: number; y: number }
/** A sail seen from above: a crescent from luff `a` to clew `b`, bulging to leeward (`dir`). */
function crescent(a: Pt, b: Pt, dir: number, outer: number, inner: number): string {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  let nx = -dy / len
  let ny = dx / len
  if (Math.sign(nx) !== dir && nx !== 0) {
    nx = -nx
    ny = -ny
  }
  const mx = (a.x + b.x) / 2
  const my = (a.y + b.y) / 2
  return `M${pf(a.x)} ${pf(a.y)} Q${pf(mx + nx * outer)} ${pf(my + ny * outer)} ${pf(b.x)} ${pf(b.y)} Q${pf(mx + nx * inner)} ${pf(my + ny * inner)} ${pf(a.x)} ${pf(a.y)} Z`
}

/**
 * The player's yacht seen from above: navy hull, light deck with coachroof and cockpit, mast and
 * shrouds, mainsail and jib trimmed to leeward for the wind angle, a striped spinnaker when it flies
 * (smaller while it is being hoisted or dropped) and a wake that grows with speed.
 */
export function raceBoatIcon(b: BoatLook): L.DivIcon {
  const a = Math.abs(b.twa)
  // Sails go to leeward: wind over starboard (twa > 0) puts them to port (left, -x).
  const dir = b.twa > 0 ? -1 : 1
  const luffing = a < 30
  const boom = Math.min(82, Math.max(10, (a - 28) * 0.62))
  const br = (boom * Math.PI) / 180
  const mast = { x: BC, y: MAST_Y }
  const clew = { x: BC + dir * Math.sin(br) * 21, y: MAST_Y + Math.cos(br) * 21 }
  const main = crescent(mast, clew, dir, 4.5 + Math.min(3, a / 40), 1.2)
  const jr = Math.min(70, Math.max(8, (a - 28) * 0.55)) * (Math.PI / 180)
  const tack = { x: BC, y: 25.5 }
  const jibClew = { x: BC + dir * Math.sin(jr) * 14, y: 25.5 + Math.cos(jr) * 14 }
  const jib = crescent(tack, jibClew, dir, 3.4, 0.8)
  const flying = b.spin === 1 && b.spinT === 0
  const working = b.spinT > 0
  const showSpin = flying || working
  const showJib = !flying
  // The spinnaker swings out to leeward as the boat comes up from a dead run.
  const swing = dir * Math.min(70, (180 - a) * 0.85)
  const spiScale = flying ? 1 : 0.55
  const wake = Math.min(26, b.speedKn * 3.6)
  const sail = 'fill="#ffffff" stroke="#0b3a5c" stroke-width="0.7" stroke-linejoin="round"'
  return L.divIcon({
    className: 'sg-divicon',
    iconSize: [BS, BS],
    iconAnchor: [BC, BC],
    html: `<div style="width:${BS}px;height:${BS}px;transform:rotate(${b.heading.toFixed(0)}deg)">
      <svg viewBox="0 0 ${BS} ${BS}" width="${BS}" height="${BS}" style="overflow:visible">
        <defs>
          <linearGradient id="rc-spi" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stop-color="#dc2626"/><stop offset=".33" stop-color="#dc2626"/>
            <stop offset=".33" stop-color="#fff"/><stop offset=".66" stop-color="#fff"/>
            <stop offset=".66" stop-color="#1d4ed8"/><stop offset="1" stop-color="#1d4ed8"/>
          </linearGradient>
        </defs>
        ${
          wake > 2
            ? `<g fill="none" stroke="#fff" stroke-linecap="round" opacity=".75">
                <path d="M${BC - 6} 62 Q${pf(BC - 8 - wake * 0.2)} ${pf(64 + wake * 0.5)} ${pf(BC - 7 - wake * 0.45)} ${pf(63 + wake)}" stroke-width="1.4"/>
                <path d="M${BC + 6} 62 Q${pf(BC + 8 + wake * 0.2)} ${pf(64 + wake * 0.5)} ${pf(BC + 7 + wake * 0.45)} ${pf(63 + wake)}" stroke-width="1.4"/>
                <path d="M${BC} 64 V${pf(64 + wake * 0.8)}" stroke-width="2.6" stroke-dasharray="2 3" opacity=".7"/>
              </g>`
            : ''
        }
        <g style="filter:drop-shadow(0 1.2px 1.4px rgba(0,0,0,.45))">
          <path d="M${BC} 22 C${BC + 6} 27 ${BC + 9.5} 37 ${BC + 9.5} 46 C${BC + 9.5} 53 ${BC + 8.6} 58.5 ${BC + 7.4} 63 L${BC - 7.4} 63 C${BC - 8.6} 58.5 ${BC - 9.5} 53 ${BC - 9.5} 46 C${BC - 9.5} 37 ${BC - 6} 27 ${BC} 22 Z" fill="#0b3a5c" stroke="#fff" stroke-width="1"/>
          <path d="M${BC} 24.6 C${BC + 4.8} 29 ${BC + 7.7} 38 ${BC + 7.7} 46 C${BC + 7.7} 52.5 ${BC + 7} 57.5 ${BC + 6} 61.4 L${BC - 6} 61.4 C${BC - 7} 57.5 ${BC - 7.7} 52.5 ${BC - 7.7} 46 C${BC - 7.7} 38 ${BC - 4.8} 29 ${BC} 24.6 Z" fill="#e8dcc0"/>
          <rect x="${BC - 4.6}" y="31" width="9.2" height="16" rx="3.4" fill="#f8fafc" stroke="#94a3b8" stroke-width="0.6"/>
          <rect x="${BC - 4.8}" y="49" width="9.6" height="11" rx="1.6" fill="#94a3b8" stroke="#64748b" stroke-width="0.6"/>
          <path d="M${BC - 7.3} 41 L${BC} ${MAST_Y} L${BC + 7.3} 41" fill="none" stroke="#334155" stroke-width="0.5"/>
          <line x1="${BC}" y1="23.5" x2="${BC}" y2="${MAST_Y}" stroke="#334155" stroke-width="0.6"/>
        </g>
        ${
          luffing
            ? `<path d="M${BC} 25.5 q1.6 3 0 6 t0 5.5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
               <path d="M${BC} ${MAST_Y} q1.8 5 0 10 t0 10" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`
            : `${showJib ? `<path d="${jib}" ${sail}/>` : ''}
               <line x1="${BC}" y1="${MAST_Y}" x2="${pf(clew.x)}" y2="${pf(clew.y)}" stroke="#334155" stroke-width="1.3" stroke-linecap="round"/>
               <path d="${main}" ${sail}/>`
        }
        ${
          showSpin && !luffing
            ? `<g transform="translate(${BC} 23) rotate(${pf(swing)}) scale(${spiScale})" opacity="${flying ? 1 : 0.85}">
                <line x1="0" y1="2" x2="${pf(-dir * 9)}" y2="-1" stroke="#334155" stroke-width="1" />
                <path d="M-12 0 C-15 -9 -9 -17 0 -18 C9 -17 15 -9 12 0 Q0 -5 -12 0 Z" fill="url(#rc-spi)" stroke="#7f1d1d" stroke-width="0.7" stroke-linejoin="round"/>
                <path d="M-6 -2.4 Q-5 -10 0 -17.5 M6 -2.4 Q5 -10 0 -17.5" fill="none" stroke="rgba(15,23,42,.25)" stroke-width="0.5"/>
              </g>`
            : ''
        }
        <circle cx="${BC}" cy="${MAST_Y}" r="1.7" fill="#0b3a5c" stroke="#fff" stroke-width="0.7"/>
      </svg></div>`,
  })
}

/** Small pin buoy at the other end of a line. */
export function pinBuoyIcon(color: string): L.DivIcon {
  return icon(
    `<svg viewBox="0 0 20 24" width="20" height="24" style="filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.45))">
      <ellipse cx="10" cy="19" rx="6" ry="2.2" fill="rgba(0,0,0,.25)"/>
      <circle cx="10" cy="13" r="6" fill="${color}" stroke="#334155" stroke-width="0.8"/>
      <line x1="10" y1="7" x2="10" y2="1" stroke="#334155" stroke-width="1.2"/>
      <path d="M10 1 L16 3.5 L10 6Z" fill="${color}"/>
    </svg>`,
    20,
    24,
    10,
    18,
  )
}
