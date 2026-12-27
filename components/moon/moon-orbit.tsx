'use client'

/**
 * Orbital view — a top-down (ecliptic-plane) diagram of the Sun–Earth–Moon
 * system, driven by the same real ephemeris as the Moon disc.
 *
 * Geometry is honest, sizes are not: the Sun sits at the centre and the
 * Earth–Moon system travels around it on Earth's real orbit (Earth's
 * heliocentric longitude is the Sun's geocentric longitude + 180°),
 * while the Moon circles Earth at its true geocentric ecliptic
 * longitude. The Moon's lit half always faces the Sun, and a surface
 * marker stays on the Earth-facing side to show tidal locking — the
 * Moon spins once per revolution, so the same face points at Earth.
 * Bodies are drawn far larger than life and distances compressed (the
 * Moon's orbit is hugely exaggerated so the phase geometry stays
 * readable, and it can never reach the Sun), which the on-screen
 * "Not to scale" label states plainly. Earth's surface spin is slowed
 * to the Moon's orbital pace so it stays smooth and readable at
 * playback speed; the legend says so.
 */

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { MEAN_DISTANCE_KM, phaseName, type MoonSnapshot, type PlanetPosition } from '@/lib/moon'

export interface MoonOrbitHandle {
  exportPng: (size: number) => Promise<Blob | null>
}

interface MoonOrbitProps {
  snapshot: MoonSnapshot
  className?: string
  label: string
  planets?: PlanetPosition[]
  showPlanets?: boolean
  onTogglePlanets?: () => void
}

/** Compressed orbit radii (scene units) + orb styling per planet.
 *  Longitudes are true; distances/sizes are not to scale. */
const PLANET_STYLE: Record<string, { rx: number; ry: number; r: number; fill: string; ring?: boolean }> = {
  Mercury: { rx: 84, ry: 66, r: 5, fill: '#c9b8a3' },
  Venus: { rx: 142, ry: 112, r: 7.5, fill: '#f2d492' },
  Mars: { rx: 298, ry: 236, r: 6, fill: '#e07a4a' },
  Jupiter: { rx: 322, ry: 256, r: 10, fill: '#d8b48f' },
  Saturn: { rx: 350, ry: 280, r: 8.5, fill: '#e6cf9e', ring: true },
}

const W = 760
const H = 680
const CX = 380
const CY = 340
const DEG = Math.PI / 180

/** Offset for an ecliptic longitude at a given radius (y-up maths). */
function polar(lonDeg: number, radius: number): [number, number] {
  const a = lonDeg * DEG
  return [radius * Math.cos(a), -radius * Math.sin(a)]
}

/** Earth's orbit around the Sun (ellipse, compressed for the frame). */
const EARTH_ORBIT_RX = 242
const EARTH_ORBIT_RY = 190

/** Deterministic starfield so re-renders never twinkle/shuffle. */
const STARS = Array.from({ length: 220 }, (_, i) => {
  const seed = Math.sin(i * 127.1 + 311.7) * 43758.5453
  const seed2 = Math.sin(i * 269.5 + 183.3) * 28001.8384
  return {
    x: (seed - Math.floor(seed)) * W,
    y: (seed2 - Math.floor(seed2)) * H,
    r: 0.6 + ((i * 37) % 10) / 9,
    o: 0.25 + ((i * 53) % 10) / 14,
  }
})

const QUARTER_MARKS = [
  { phase: 0, label: 'New' },
  { phase: 90, label: 'First quarter' },
  { phase: 180, label: 'Full' },
  { phase: 270, label: 'Third quarter' },
]


/** Real NASA surface imagery, decoded once and shared (data URIs so the
 *  PNG export, which serialises this SVG, carries the textures too). */
interface OrbitTextures { moon: string; earth: string; sun: string }
let texturePromise: Promise<OrbitTextures> | null = null
function loadOrbitTextures(): Promise<OrbitTextures> {
  if (!texturePromise) {
    const one = async (path: string) => {
      const response = await fetch(path)
      if (!response.ok) throw new Error(path)
      return `data:image/jpeg;base64,${(await response.text()).replace(/\s+/g, '')}`
    }
    texturePromise = Promise.all([
      one('/moon/moon-color-1k.jpg.b64.txt'),
      one('/moon/earth-color-1k.jpg.b64.txt'),
      one('/moon/sun-disc-512.jpg.b64.txt'),
    ]).then(([moon, earth, sun]) => ({ moon, earth, sun }))
    texturePromise.catch(() => { texturePromise = null })
  }
  return texturePromise
}

export const MoonOrbit = forwardRef<MoonOrbitHandle, MoonOrbitProps>(function MoonOrbit(
  { snapshot, className, label, planets, showPlanets, onTogglePlanets },
  ref,
) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [textures, setTextures] = useState<OrbitTextures | null>(null)
  useEffect(() => {
    let cancelled = false
    loadOrbitTextures().then(t => { if (!cancelled) setTextures(t) }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  useImperativeHandle(ref, () => ({
    exportPng: async (size: number) => {
      const svg = svgRef.current
      if (!svg) return null
      try {
        const clone = svg.cloneNode(true) as SVGSVGElement
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
        clone.setAttribute('width', String(size))
        clone.setAttribute('height', String(Math.round((size * H) / W)))
        const markup = new XMLSerializer().serializeToString(clone)
        const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }))
        const image = new Image()
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve()
          image.onerror = () => reject(new Error('svg load failed'))
          image.src = url
        })
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = Math.round((size * H) / W)
        const ctx = canvas.getContext('2d')
        if (!ctx) return null
        ctx.fillStyle = '#010208'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
        URL.revokeObjectURL(url)
        return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
      } catch {
        return null
      }
    },
  }))

  const scene = useMemo(() => {
    const moonLon = snapshot.moonEclipticLon
    const sunLon = snapshot.sunEclipticLon
    // Heliocentric: Sun at the centre, Earth travels around it. Earth's
    // heliocentric ecliptic longitude is opposite the Sun's geocentric
    // longitude, so the system visibly revolves once per year.
    const earthLon = sunLon + 180
    const earthA = earthLon * DEG
    const earthX = CX + EARTH_ORBIT_RX * Math.cos(earthA)
    const earthY = CY - EARTH_ORBIT_RY * Math.sin(earthA)
    // Moon's orbit radius breathes with the real distance (±~6%).
    // Exaggerated for readability, but far inside Earth's orbit, so the
    // Moon can never overlap the Sun at New Moon.
    const orbitR = 76 * (snapshot.distanceKm / MEAN_DISTANCE_KM)
    const [moonOffX, moonOffY] = polar(moonLon, orbitR)
    const moonX = earthX + moonOffX
    const moonY = earthY + moonOffY
    const sunX = CX
    const sunY = CY
    // Earth → Sun direction (screen), for lighting and rays.
    const toSun: [number, number] = [sunX - earthX, sunY - earthY]
    const toSunLen = Math.hypot(toSun[0], toSun[1]) || 1
    const sunDir: [number, number] = [toSun[0] / toSunLen, toSun[1] / toSunLen]
    const sunAngleDeg = Math.atan2(sunDir[1], sunDir[0]) / DEG
    const toEarth: [number, number] = [earthX - moonX, earthY - moonY]
    const toEarthLen = Math.hypot(toEarth[0], toEarth[1]) || 1
    const earthDir: [number, number] = [toEarth[0] / toEarthLen, toEarth[1] / toEarthLen]
    const earthAngleDeg = Math.atan2(earthDir[1], earthDir[0]) / DEG
    // Tangents (counterclockwise seen from ecliptic north, y-up maths).
    const moonTangent: [number, number] = [-Math.sin(moonLon * DEG), -Math.cos(moonLon * DEG)]
    const earthTangentRaw: [number, number] = [
      -EARTH_ORBIT_RX * Math.sin(earthA),
      -EARTH_ORBIT_RY * Math.cos(earthA),
    ]
    const earthTangentLen = Math.hypot(earthTangentRaw[0], earthTangentRaw[1]) || 1
    const earthTangent: [number, number] = [
      earthTangentRaw[0] / earthTangentLen,
      earthTangentRaw[1] / earthTangentLen,
    ]
    return {
      moonLon,
      sunLon,
      earthLon,
      earthX,
      earthY,
      orbitR,
      moonX,
      moonY,
      sunX,
      sunY,
      sunDir,
      sunAngleDeg,
      earthDir,
      earthAngleDeg,
      moonTangent,
      earthTangent,
    }
  }, [snapshot])

  const { moonX, moonY, earthX, earthY, sunX, sunY, orbitR, sunDir, sunAngleDeg, earthDir, earthAngleDeg } = scene
  const moonR = 36
  const earthR = 27
  const sunR = 44
  // Surface rotation, driven by the same instant as everything else.
  // Earth's real spin (once per day) becomes a frantic full turn every
  // second at orbital playback speed, so its texture is eased to the
  // Moon's orbital pace — one turn per 27.3 days, smooth and in step
  // with the Moon — and the legend labels the slowing. The Sun's
  // equator turns in ~25.4 days; the Moon's face (below) turns once
  // per revolution.
  const days = snapshot.date.getTime() / 86400000
  const earthSpin = (((days / 27.321661) * 360) % 360 + 360) % 360
  const sunSpin = ((days / 25.4) * 360 % 360 + 360) % 360
  // Texture strip offset for a spinning globe: the equirectangular map is
  // drawn 4 radii wide (visible hemisphere = half the map) and wrapped.
  const stripOffset = (spinDeg: number, r: number) => -((spinDeg / 360) * 4 * r)
  // Sunlight rays: parallel lines from the Sun past Earth/Moon.
  const perp: [number, number] = [-sunDir[1], sunDir[0]]
  const rays = [-84, -42, 0, 42, 84].map(offset => {
    // Sunlight travels Sun → Earth, i.e. opposite the Earth→Sun vector.
    const startX = sunX + perp[0] * offset - sunDir[0] * (sunR + 8)
    const startY = sunY + perp[1] * offset - sunDir[1] * (sunR + 8)
    return {
      x1: startX,
      y1: startY,
      x2: startX - sunDir[0] * 330,
      y2: startY - sunDir[1] * 330,
      key: offset,
    }
  })
  // Fading trail behind the Moon along its orbit (previous ~55°).
  const trail = Array.from({ length: 12 }, (_, i) => {
    const lon = scene.moonLon - (i + 1) * 4.5
    const [offX, offY] = polar(lon, orbitR)
    return { x: earthX + offX, y: earthY + offY, r: 3 - i * 0.2, o: 0.34 - i * 0.026, key: i }
  })
  // Fading trail behind Earth along its orbit around the Sun, so the
  // yearly revolution reads at a glance during playback.
  const earthTrail = Array.from({ length: 14 }, (_, i) => {
    const a = (scene.earthLon - (i + 1) * 2.6) * DEG
    return {
      x: CX + EARTH_ORBIT_RX * Math.cos(a),
      y: CY - EARTH_ORBIT_RY * Math.sin(a),
      r: 3.2 - i * 0.18,
      o: 0.4 - i * 0.026,
      key: i,
    }
  })

  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
  // Legend sits in the corner farthest from the Earth-Moon system, so it
  // never covers the Moon/Earth at any phase or date (owner screenshot:
  // fixed bottom-right legend hid the system in that corner). Offsets in
  // CSS keep it clear of the view toggle (top-left), Planets toggle
  // (top-right) and stage caption (bottom-left).
  const legendCorner = ([
    ['tl', 70, 60], ['tr', W - 70, 60], ['bl', 70, H - 60], ['br', W - 70, H - 60],
  ] as const).reduce((best, corner) =>
    Math.hypot(corner[1] - earthX, corner[2] - earthY) >
    Math.hypot(best[1] - earthX, best[2] - earthY) ? corner : best)[0]

  const arrowHead = (x: number, y: number, dir: [number, number], size = 9) => {
    const angle = Math.atan2(dir[1], dir[0])
    const left = angle + Math.PI * 0.82
    const right = angle - Math.PI * 0.82
    return `M ${x} ${y} L ${x + size * Math.cos(left)} ${y + size * Math.sin(left)} L ${x + size * Math.cos(right)} ${y + size * Math.sin(right)} Z`
  }

  return (
    <div className={`moon-orbit ${className ?? ''}`} role="img" aria-label={label}>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <radialGradient id="orbit-sun" cx="42%" cy="42%" r="65%">
            <stop offset="0%" stopColor="#fff6d8" />
            <stop offset="45%" stopColor="#ffd977" />
            <stop offset="100%" stopColor="#f59e0b" />
          </radialGradient>
          <radialGradient id="orbit-earth" cx="38%" cy="36%" r="72%">
            <stop offset="0%" stopColor="#9fd0ff" />
            <stop offset="55%" stopColor="#2f7fd0" />
            <stop offset="100%" stopColor="#123a6e" />
          </radialGradient>
          <radialGradient id="orbit-moon-lit" cx="40%" cy="38%" r="75%">
            <stop offset="0%" stopColor="#f4efe2" />
            <stop offset="70%" stopColor="#d9d2bd" />
            <stop offset="100%" stopColor="#a89e83" />
          </radialGradient>
          <clipPath id="orbit-moon-clip">
            <circle cx={moonX} cy={moonY} r={moonR} />
          </clipPath>
          <clipPath id="orbit-earth-clip">
            <circle cx={earthX} cy={earthY} r={earthR} />
          </clipPath>
          <clipPath id="orbit-sun-clip">
            <circle cx={sunX} cy={sunY} r={sunR} />
          </clipPath>
          {/* Spherical limb shading shared by Earth and Moon. */}
          <radialGradient id="orbit-limb" cx="50%" cy="50%" r="50%">
            <stop offset="62%" stopColor="#000000" stopOpacity="0" />
            <stop offset="88%" stopColor="#000000" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.55" />
          </radialGradient>
          {/* Night side: transparent toward the Sun (+x after rotation),
              deep shadow on the far half, soft terminator between. */}
          <linearGradient id="orbit-night" x1="100%" y1="0%" x2="0%" y2="0%">
            <stop offset="42%" stopColor="#01030a" stopOpacity="0" />
            <stop offset="54%" stopColor="#01030a" stopOpacity="0.55" />
            <stop offset="72%" stopColor="#01030a" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#01030a" stopOpacity="0.96" />
          </linearGradient>
          <radialGradient id="orbit-sun-glow" cx="50%" cy="50%" r="50%">
            <stop offset="55%" stopColor="#ffb347" stopOpacity="0.5" />
            <stop offset="78%" stopColor="#f59e0b" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="orbit-earth-glow" cx="50%" cy="50%" r="50%">
            <stop offset="70%" stopColor="#5ea8e8" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#5ea8e8" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width={W} height={H} fill="#010208" />
        <g transform={`translate(${CX} ${CY}) scale(0.9) translate(${-CX} ${-CY})`}>
        {STARS.map((star, i) => (
          <circle key={i} cx={star.x} cy={star.y} r={star.r} fill="#dbe6f4" opacity={star.o} />
        ))}

        {/* Sunlight, travelling from the Sun across the system. */}
        {rays.map(ray => (
          <line
            key={ray.key}
            x1={ray.x1}
            y1={ray.y1}
            x2={ray.x2}
            y2={ray.y2}
            stroke="#f5c86b"
            strokeWidth={ray.key === 0 ? 1.6 : 1}
            strokeDasharray="3 9"
            opacity={ray.key === 0 ? 0.5 : 0.28}
          />
        ))}

        {/* Earth's orbit around the Sun — the whole Earth–Moon system
            travels this ellipse once a year. */}
        <ellipse
          cx={CX}
          cy={CY}
          rx={EARTH_ORBIT_RX}
          ry={EARTH_ORBIT_RY}
          fill="none"
          stroke="#7fa8d8"
          strokeWidth="1.2"
          strokeDasharray="2 7"
          opacity="0.45"
        />
        {earthTrail.map(dot => (
          <circle key={dot.key} cx={dot.x} cy={dot.y} r={Math.max(dot.r, 0.6)} fill="#9fd0ff" opacity={Math.max(dot.o, 0.03)} />
        ))}
        <path
          d={arrowHead(
            earthX + scene.earthTangent[0] * (earthR + 16),
            earthY + scene.earthTangent[1] * (earthR + 16),
            scene.earthTangent,
          )}
          fill="#7fa8d8"
          opacity="0.9"
        />

        {/* Optional planets: true heliocentric longitudes, compressed
            orbit radii so Mercury–Saturn share the frame. Drawn before
            Earth/Moon so the focus bodies always stay on top. */}
        {showPlanets && planets?.map(planet => {
          const style = PLANET_STYLE[planet.name]
          if (!style) return null
          const a = planet.eclipticLon * DEG
          const x = CX + style.rx * Math.cos(a)
          const y = CY - style.ry * Math.sin(a)
          const labelX = Math.min(724, Math.max(36, CX + (style.rx + 15) * Math.cos(a)))
          const labelY = Math.min(H - 18, Math.max(18, CY - (style.ry + 16) * Math.sin(a)))
          return (
            <g key={planet.name}>
              <ellipse cx={CX} cy={CY} rx={style.rx} ry={style.ry} fill="none" stroke="#5b6f8c" strokeWidth="0.9" strokeDasharray="1.5 6" opacity="0.4" />
              <circle cx={x} cy={y} r={style.r + 5} fill={style.fill} opacity="0.16" />
              <circle cx={x} cy={y} r={style.r} fill={style.fill} stroke="rgba(255,255,255,.65)" strokeWidth="0.8" />
              <circle cx={x - style.r * 0.35} cy={y - style.r * 0.35} r={style.r * 0.32} fill="#ffffff" opacity="0.75" />
              {style.ring && (
                <ellipse cx={x} cy={y} rx={style.r * 1.9} ry={style.r * 0.55} fill="none" stroke="#e6cf9e" strokeWidth="1.6" opacity="0.85" transform={`rotate(-18 ${x} ${y})`} />
              )}
              <text x={labelX} y={labelY} textAnchor="middle" dominantBaseline="middle" className="moon-orbit-planet-label">
                {planet.name}
              </text>
            </g>
          )
        })}

        {/* Moon's orbit around Earth + quarter positions for this Sun angle. */}
        <circle cx={earthX} cy={earthY} r={orbitR} fill="none" stroke="#c4a46c" strokeWidth="1.3" strokeDasharray="4 6" opacity="0.55" />
        {QUARTER_MARKS.map(mark => {
          const [offX, offY] = polar(scene.sunLon + mark.phase, orbitR)
          const [loffX, loffY] = polar(scene.sunLon + mark.phase, orbitR + 20)
          const x = earthX + offX
          const y = earthY + offY
          const lx = clamp(earthX + loffX, 58, W - 58)
          const ly = clamp(earthY + loffY, 18, H - 18)
          return (
            <g key={mark.phase}>
              <circle cx={x} cy={y} r="3" fill="#0a101d" stroke="#c4a46c" strokeWidth="1.2" opacity="0.9" />
              <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" className="moon-orbit-mark">
                {mark.label}
              </text>
            </g>
          )
        })}
        {trail.map(dot => (
          <circle key={dot.key} cx={dot.x} cy={dot.y} r={Math.max(dot.r, 0.6)} fill="#e9e2d2" opacity={Math.max(dot.o, 0.03)} />
        ))}
        <path
          d={arrowHead(moonX + scene.moonTangent[0] * (moonR + 11), moonY + scene.moonTangent[1] * (moonR + 11), scene.moonTangent)}
          fill="#e9cf9a"
        />

        {/* Earth–Moon line: the same lunar face always points along it. */}
        <line x1={earthX} y1={earthY} x2={moonX} y2={moonY} stroke="#8fa8c8" strokeWidth="1" strokeDasharray="2 5" opacity="0.55" />

        {/* Sun — real SDO/HMI disc imagery, rotating on its axis
            (~25.4 days at the equator); small, direction true. */}
        <circle cx={sunX} cy={sunY} r={sunR + 26} fill="url(#orbit-sun-glow)" />
        <g clipPath="url(#orbit-sun-clip)">
          <circle cx={sunX} cy={sunY} r={sunR} fill="url(#orbit-sun)" />
          {textures && (
            <g transform={`rotate(${sunSpin} ${sunX} ${sunY})`}>
              <image
                href={textures.sun}
                x={sunX - sunR * 1.04}
                y={sunY - sunR * 1.04}
                width={sunR * 2.08}
                height={sunR * 2.08}
                preserveAspectRatio="xMidYMid slice"
              />
            </g>
          )}
          <circle cx={sunX} cy={sunY} r={sunR} fill="url(#orbit-limb)" opacity="0.55" />
        </g>
        <text
          x={sunX}
          y={sunY + sunR + 20}
          textAnchor="middle"
          dominantBaseline="middle"
          className="moon-orbit-label"
        >
          Sun
        </text>

        {/* Earth — NASA Blue Marble texture, spin eased to the Moon's
            orbital pace, night half away from the Sun, atmosphere glow. */}
        <circle cx={earthX} cy={earthY} r={earthR + 10} fill="url(#orbit-earth-glow)" />
        <g clipPath="url(#orbit-earth-clip)">
          <circle cx={earthX} cy={earthY} r={earthR} fill="url(#orbit-earth)" />
          {textures &&
            [0, 1].map(copy => (
              <image
                key={copy}
                href={textures.earth}
                x={earthX - earthR * 2 + stripOffset(earthSpin, earthR) + copy * earthR * 4}
                y={earthY - earthR}
                width={earthR * 4}
                height={earthR * 2}
                preserveAspectRatio="none"
              />
            ))}
          <g transform={`rotate(${sunAngleDeg} ${earthX} ${earthY})`}>
            <rect x={earthX - earthR} y={earthY - earthR} width={earthR * 2} height={earthR * 2} fill="url(#orbit-night)" />
          </g>
          <circle cx={earthX} cy={earthY} r={earthR} fill="url(#orbit-limb)" />
        </g>
        <circle cx={earthX} cy={earthY} r={earthR} fill="none" stroke="#9fd0ff" strokeWidth="1" opacity="0.65" />
        <path
          d={`M ${earthX - earthR - 8} ${earthY + 6} A ${earthR + 9} ${earthR + 9} 0 0 1 ${earthX + 4} ${earthY - earthR - 9}`}
          fill="none"
          stroke="#9fd0ff"
          strokeWidth="1.6"
          opacity="0.85"
        />
        <path d={arrowHead(earthX + 6, earthY - earthR - 9, [0.85, 0.35], 8)} fill="#9fd0ff" />
        <text
          x={clamp(earthX + earthDir[0] * (earthR + 17), 40, W - 40)}
          y={clamp(earthY + earthDir[1] * (earthR + 17), 18, H - 18)}
          textAnchor="middle"
          dominantBaseline="middle"
          className="moon-orbit-label"
        >
          Earth
        </text>

        {/* Moon — the focus: NASA LROC texture, face turning once per
            revolution (tidal locking), lit half facing the Sun. */}
        <g clipPath="url(#orbit-moon-clip)">
          <circle cx={moonX} cy={moonY} r={moonR} fill="#141a28" />
          {textures ? (
            <g transform={`rotate(${earthAngleDeg} ${moonX} ${moonY})`}>
              <image
                href={textures.moon}
                x={moonX - moonR * 2}
                y={moonY - moonR}
                width={moonR * 4}
                height={moonR * 2}
                preserveAspectRatio="none"
              />
            </g>
          ) : (
            <g transform={`rotate(${sunAngleDeg} ${moonX} ${moonY})`}>
              <path
                d={`M ${moonX} ${moonY - moonR} A ${moonR} ${moonR} 0 0 1 ${moonX} ${moonY + moonR} Z`}
                fill="url(#orbit-moon-lit)"
              />
            </g>
          )}
          <g transform={`rotate(${sunAngleDeg} ${moonX} ${moonY})`}>
            <rect x={moonX - moonR} y={moonY - moonR} width={moonR * 2} height={moonR * 2} fill="url(#orbit-night)" />
          </g>
          <circle cx={moonX} cy={moonY} r={moonR} fill="url(#orbit-limb)" />
          <circle
            cx={moonX + earthDir[0] * moonR * 0.62}
            cy={moonY + earthDir[1] * moonR * 0.62}
            r="4"
            fill="#c4a46c"
            stroke="#0a101d"
            strokeWidth="1.2"
          />
        </g>
        <circle cx={moonX} cy={moonY} r={moonR} fill="none" stroke="#e9e2d2" strokeWidth="1.1" opacity="0.7" />
        {/* Spin axis arrow: one rotation per revolution. */}
        <line
          x1={moonX - earthDir[0] * (moonR + 4)}
          y1={moonY - earthDir[1] * (moonR + 4)}
          x2={moonX + earthDir[0] * (moonR + 11)}
          y2={moonY + earthDir[1] * (moonR + 11)}
          stroke="#c4a46c"
          strokeWidth="1.4"
          strokeDasharray="3 4"
          opacity="0.85"
        />
        <text
          x={clamp(moonX - earthDir[0] * (moonR + 16), 40, W - 40)}
          y={clamp(moonY - earthDir[1] * (moonR + 16), 18, H - 18)}
          textAnchor="middle"
          dominantBaseline="middle"
          className="moon-orbit-label moon-orbit-label-moon"
        >
          Moon
        </text>
        </g>
      </svg>

      {onTogglePlanets && (
        <button
          type="button"
          role="switch"
          aria-checked={!!showPlanets}
          aria-label="Show planets Mercury to Saturn"
          className={`moon-planets-toggle${showPlanets ? ' is-active' : ''}`}
          onClick={onTogglePlanets}
        >
          <span>🪐 Planets</span>
          <span className={`moon-switch moon-switch-sm${showPlanets ? ' is-on' : ''}`} aria-hidden="true"><i /></span>
        </button>
      )}
      <div className={`moon-orbit-legend legend-${legendCorner}`} aria-hidden="true">
        <span>
          <strong>{phaseName(snapshot.phaseDeg)}</strong> from Earth ·{' '}
          {(snapshot.illumination * 100).toFixed(0)}% lit
        </span>
        <span>Earth + Moon revolve around the Sun in 365.25 days</span>
        <span>Moon orbits Earth in 27.3 days · spins once per orbit (same face to Earth)</span>
        <span>Earth spin slowed to the Moon's pace (real: once a day)</span>
        <span className="moon-orbit-scale">Top-down · not to scale{showPlanets ? ' · planet longitudes true' : ''}</span>
      </div>
    </div>
  )
})
