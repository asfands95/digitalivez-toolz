'use client'

/**
 * Moon Phase Explorer studio.
 *
 * Layout follows the Digitalivez studio standard (Letterhead-derived):
 * module-first within the 1108px content width, blue header with gold
 * accent, left rail on desktop / bottom rail on mobile, fixed cinematic
 * Moon preview, internally scrolling control window that starts CLOSED
 * on mobile (App view), Full Preview, and content/SEO below the module.
 *
 * Everything is computed locally: astronomy-engine (MIT) is lazy-loaded,
 * the Moon is rendered with raw WebGL2 from NASA CGI Moon Kit textures,
 * and the optional location never leaves the browser.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarDays,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Crosshair,
  Copy,
  Download,
  Eclipse,
  Expand,
  Gauge,
  Link2,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Moon,
  Minus,
  MoonStar,
  Orbit,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Share2,
  Sparkles,
  Sunrise,
  Sunset,
  Telescope,
  X,
} from 'lucide-react'
import { useMobileAppShell } from '@/components/mobile-app-shell'
import { MoonCanvas, type MoonCanvasHandle } from '@/components/moon/moon-canvas'
import { MoonOrbit, type MoonOrbitHandle } from '@/components/moon/moon-orbit'
import {
  FULL_MOON_NAMES,
  LOCATION_PRESETS,
  MEAN_DISTANCE_KM,
  QUARTER_NAMES,
  bodyAltitude,
  eclipseEvents,
  eclipseNear,
  isWaxing,
  loadAstronomy,
  moonSnapshot,
  namedFullMoons,
  nextApsides,
  phaseName,
  planetPositions,
  quarterEvents,
  riseSetInfo,
  type AstronomyModule,
  type EclipseEvent,
  type MoonLocation,
  type MoonSnapshot,
  type QuarterEvent,
  type RiseSetInfo,
} from '@/lib/moon'

type Tab = 'explore' | 'calendar' | 'details' | 'events' | 'photo' | 'export'

const TABS: { id: Tab; label: string; icon: typeof Moon }[] = [
  { id: 'explore', label: 'Explore', icon: Telescope },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'details', label: 'Details', icon: Gauge },
  { id: 'events', label: 'Events', icon: Eclipse },
  { id: 'photo', label: 'Photo', icon: Camera },
  { id: 'export', label: 'Export', icon: Share2 },
]

const SYNODIC_DAYS = 29.530588853

type ViewMode = 'moon' | 'orbit' | 'telescope'

/** Telescope magnification <-> canvas zoom (25x shows the whole disc). */
const zoomForMag = (mag: number) => Math.pow(mag / 25, 0.69)
const magForZoom = (zoom: number) => Math.max(25, Math.round((25 * Math.pow(zoom, 1.45)) / 5) * 5)

/**
 * Named lunar features for the telescope view, in disc coordinates
 * (+x toward Mare Crisium, +y north) — the same frame the canvas uses.
 */
const LUNAR_FEATURES: { name: string; x: number; y: number }[] = [
  { name: 'Mare Crisium', x: 0.78, y: 0.25 },
  { name: 'Mare Serenitatis', x: 0.35, y: 0.45 },
  { name: 'Mare Tranquillitatis', x: 0.45, y: 0.05 },
  { name: 'Mare Fecunditatis', x: 0.68, y: -0.18 },
  { name: 'Mare Imbrium', x: -0.35, y: 0.45 },
  { name: 'Mare Nubium', x: -0.25, y: -0.35 },
  { name: 'Copernicus', x: -0.18, y: 0.12 },
  { name: 'Kepler', x: -0.45, y: -0.05 },
  { name: 'Aristarchus', x: -0.55, y: 0.25 },
  { name: 'Plato', x: -0.25, y: 0.72 },
  { name: 'Tycho', x: -0.15, y: -0.65 },
  { name: 'Clavius', x: -0.35, y: -0.72 },
]
const STORAGE_KEY = 'digitalivez-moon-phase-explorer'

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function toDateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function toTimeInputValue(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function formatDateTime(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

function formatTime(date: Date | null): string {
  if (!date) return '—'
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date)
}

function formatNumber(value: number, digits = 0): string {
  return new Intl.NumberFormat(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

function compassPoint(azimuthDeg: number): string {
  const points = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
  return points[Math.round(((azimuthDeg % 360) + 360) % 360 / 22.5) % 16]
}

function relativeDays(from: Date, to: Date): string {
  const diff = (to.getTime() - from.getTime()) / 86400000
  if (Math.abs(diff) < 1) {
    const hours = Math.round(diff * 24)
    return hours === 0 ? 'now' : hours > 0 ? `in ${hours} h` : `${-hours} h ago`
  }
  const days = Math.round(diff)
  return days > 0 ? `in ${days} day${days === 1 ? '' : 's'}` : `${-days} day${days === -1 ? '' : 's'} ago`
}

/** Mini phase disc for calendar cells — pure SVG, geometrically honest. */
function MiniMoon({ phaseDeg, size = 30 }: { phaseDeg: number; size?: number }) {
  const r = 14
  const k = Math.cos((phaseDeg * Math.PI) / 180) // +1 new, -1 full
  const waxing = isWaxing(phaseDeg)
  const rx = Math.max(0.01, Math.abs(k) * r)
  // Lit region path: outer semicircle on the lit side + terminator ellipse.
  const sweepOuter = waxing ? 1 : 0
  const sweepTerm = (k > 0) === waxing ? 0 : 1
  const d = [
    `M 0 ${-r}`,
    `A ${r} ${r} 0 0 ${sweepOuter} 0 ${r}`,
    `A ${rx.toFixed(2)} ${r} 0 0 ${sweepTerm} 0 ${-r}`,
    'Z',
  ].join(' ')
  return (
    <svg width={size} height={size} viewBox="-16 -16 32 32" aria-hidden="true" className="moon-mini">
      <circle r={r} className="moon-mini-dark" />
      <path d={d} className="moon-mini-lit" />
      <circle r={r} className="moon-mini-rim" />
    </svg>
  )
}

interface SavedState {
  location?: MoonLocation | null
  hemisphere?: 'north' | 'south'
  skyOrientation?: boolean
  viewMode?: ViewMode
  showPlanets?: boolean
}

export function MoonPhaseExplorer() {
  const [astronomy, setAstronomy] = useState<AstronomyModule | null>(null)
  const [loadError, setLoadError] = useState('')
  const [now, setNow] = useState<Date | null>(null)
  const [selected, setSelected] = useState<Date | null>(null)
  const [live, setLive] = useState(false)
  const [playing, setPlaying] = useState(false)
  // Days per second, remembered per view: Moon view defaults to a gentle
  // 0.25 so the terminator creeps; orbital view defaults to 1 so the
  // Moon visibly travels its orbit (a full revolution in ~27 seconds).
  const [playSpeeds, setPlaySpeeds] = useState<Record<ViewMode, number>>({
    moon: 0.25,
    orbit: 1,
    telescope: 0.25,
  })
  const [tab, setTab] = useState<Tab>('explore')
  const [appOpen, setAppOpen] = useState(false)
  const [panelOpen, setPanelOpen] = useState(true)
  const [panelExpanded, setPanelExpanded] = useState(false)
  const [fullPreviewOpen, setFullPreviewOpen] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>('moon')
  // Optional Mercury–Saturn reference orbs in orbital view (off default).
  const [showPlanets, setShowPlanets] = useState(false)
  // Telescope view: magnification, pan (disc-radius units), feature
  // labels and refractor-style inverted orientation.
  const [scopeZoom, setScopeZoom] = useState(1)
  const [scopePan, setScopePan] = useState({ x: 0, y: 0 })
  const [scopeLabels, setScopeLabels] = useState(true)
  const [scopeInverted, setScopeInverted] = useState(false)
  const scopePointers = useRef(new Map<number, { x: number; y: number }>())
  const scopePinch = useRef(0)
  const playSpeed = playSpeeds[viewMode]
  const setPlaySpeed = (speed: number) =>
    setPlaySpeeds(previous => ({ ...previous, [viewMode]: speed }))
  const [location, setLocation] = useState<MoonLocation | null>(null)
  const [locationStatus, setLocationStatus] = useState('')
  const [latInput, setLatInput] = useState('')
  const [lonInput, setLonInput] = useState('')
  const [hemisphere, setHemisphere] = useState<'north' | 'south'>('north')
  const [skyOrientation, setSkyOrientation] = useState(false)
  const [calendarMonth, setCalendarMonth] = useState<Date | null>(null)
  const [copied, setCopied] = useState('')
  const [notice, setNotice] = useState('')
  const [exportSize, setExportSize] = useState(1600)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [timeZone, setTimeZone] = useState('your timezone')
  const moonCanvasRef = useRef<MoonCanvasHandle>(null)
  const moonOrbitRef = useRef<MoonOrbitHandle>(null)
  const playFrameRef = useRef(0)

  const tabIndex = TABS.findIndex(item => item.id === tab)

  // ---- Boot: lazy ephemeris, URL ?date=, saved prefs, mobile App view.
  useEffect(() => {
    let cancelled = false
    loadAstronomy()
      .then(module => {
        if (!cancelled) setAstronomy(module)
      })
      .catch(() => {
        if (!cancelled) setLoadError('The astronomy engine could not be loaded. Check your connection and reload.')
      })

    const params = new URLSearchParams(window.location.search)
    const dateParam = params.get('date')
    let initial = new Date()
    let fromLink = false
    if (dateParam) {
      const parsed = new Date(dateParam)
      if (!Number.isNaN(parsed.getTime())) {
        initial = parsed
        fromLink = true
      }
    }
    setNow(new Date())
    setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
    setSelected(initial)
    setLive(!fromLink)
    setCalendarMonth(new Date(initial.getFullYear(), initial.getMonth(), 1))

    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as SavedState
      if (saved.location && Number.isFinite(saved.location.latitude)) {
        setLocation(saved.location)
        setLatInput(String(saved.location.latitude))
        setLonInput(String(saved.location.longitude))
      }
      if (saved.hemisphere === 'south') setHemisphere('south')
      if (saved.skyOrientation) setSkyOrientation(true)
      if (saved.viewMode === 'orbit' || saved.viewMode === 'telescope') setViewMode(saved.viewMode)
      if (saved.showPlanets) setShowPlanets(true)
    } catch {
      /* a damaged draft must never block the tool */
    }

    if (window.matchMedia('(max-width: 900px)').matches) {
      setAppOpen(true)
      setPanelOpen(false)
    }
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReducedMotion(motionQuery.matches)
    const onMotion = (event: MediaQueryListEvent) => setReducedMotion(event.matches)
    motionQuery.addEventListener('change', onMotion)
    return () => {
      cancelled = true
      motionQuery.removeEventListener('change', onMotion)
    }
  }, [])

  useMobileAppShell(appOpen, tab, '.moon-controls')

  // ---- Persist preferences (location stays on this device only).
  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ location, hemisphere, skyOrientation, viewMode, showPlanets } satisfies SavedState),
      )
    } catch {
      /* storage unavailable */
    }
  }, [location, hemisphere, skyOrientation, viewMode, showPlanets])

  // ---- Live clock: tick every 20s while "Now" is active.
  useEffect(() => {
    if (!live) return
    const tick = () => {
      const current = new Date()
      setNow(current)
      setSelected(current)
    }
    tick()
    const timer = window.setInterval(tick, 20000)
    return () => window.clearInterval(timer)
  }, [live])

  // ---- Playback through time.
  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    const step = (time: number) => {
      const elapsed = Math.min((time - last) / 1000, 0.1)
      last = time
      setSelected(previous => {
        if (!previous) return previous
        return new Date(previous.getTime() + elapsed * playSpeed * 86400000)
      })
      playFrameRef.current = requestAnimationFrame(step)
    }
    playFrameRef.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(playFrameRef.current)
  }, [playing, playSpeed])

  const snapshot: MoonSnapshot | null = useMemo(() => {
    if (!astronomy || !selected) return null
    try {
      return moonSnapshot(astronomy, selected)
    } catch {
      return null
    }
  }, [astronomy, selected])

  const planets = useMemo(() => {
    if (!astronomy || !selected || !showPlanets) return []
    try { return planetPositions(astronomy, selected) } catch { return [] }
  }, [astronomy, selected, showPlanets])

  const riseSet: RiseSetInfo | null = useMemo(() => {
    if (!astronomy || !selected || !location) return null
    try {
      return riseSetInfo(astronomy, selected, location)
    } catch {
      return null
    }
  }, [astronomy, selected, location])

  const quarters: QuarterEvent[] = useMemo(() => {
    if (!astronomy || !selected) return []
    const from = new Date(selected.getTime() - 20 * 86400000)
    return quarterEvents(astronomy, from, 12)
  }, [astronomy, selected])

  const eclipses: EclipseEvent[] = useMemo(() => {
    if (!astronomy || !selected) return []
    return eclipseEvents(astronomy, selected, 4).slice(0, 6)
  }, [astronomy, selected])

  const nearEclipse = useMemo(() => {
    if (!astronomy || !selected) return null
    try { return eclipseNear(astronomy, selected) } catch { return null }
  }, [astronomy, selected])

  const namedMoons = useMemo(() => {
    if (!astronomy || !selected) return null
    try { return namedFullMoons(astronomy, selected) } catch { return null }
  }, [astronomy, selected])

  const eclipseVisibility = useMemo(() => {
    if (!astronomy || !nearEclipse) return null
    if (!location) return 'Visibility depends on your location — set it in Details to check whether it is up in your sky.'
    const { event } = nearEclipse
    try {
      const alt = bodyAltitude(astronomy, event.kind === 'lunar' ? 'moon' : 'sun', event.peak, location)
      if (event.kind === 'lunar') {
        return alt > 0
          ? `From ${location.label}, the Moon is about ${alt.toFixed(0)}° above the horizon at peak — visible there if skies are clear.`
          : `From ${location.label}, the Moon is below the horizon at peak — not visible there.`
      }
      return alt > 0
        ? `From ${location.label}, the Sun is up at the global peak, but a solar eclipse is only visible along a narrow path — check local circumstances before expecting to see it. Never look directly at the Sun without certified eclipse glasses.`
        : `From ${location.label}, the Sun is below the horizon at the global peak — not visible there.`
    } catch { return null }
  }, [astronomy, nearEclipse, location])

  const apsides = useMemo(() => {
    if (!astronomy || !selected) return null
    return nextApsides(astronomy, selected)
  }, [astronomy, selected])

  const calendarDays = useMemo(() => {
    if (!astronomy || !calendarMonth) return []
    const year = calendarMonth.getFullYear()
    const month = calendarMonth.getMonth()
    const first = new Date(year, month, 1)
    const startOffset = (first.getDay() + 6) % 7 // Monday-first
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const cells: { date: Date; phaseDeg: number; illumination: number; inMonth: boolean }[] = []
    for (let i = 0; i < startOffset + daysInMonth; i++) {
      const date = new Date(year, month, 1 - startOffset + i, 12)
      const snap = moonSnapshot(astronomy, date)
      cells.push({
        date,
        phaseDeg: snap.phaseDeg,
        illumination: snap.illumination,
        inMonth: i >= startOffset,
      })
    }
    return cells
  }, [astronomy, calendarMonth])

  const viewRotation = useMemo(() => {
    let rotation = hemisphere === 'south' ? 180 : 0
    if (skyOrientation && riseSet) rotation += riseSet.parallacticAngleDeg
    return rotation
  }, [hemisphere, skyOrientation, riseSet])

  const scopeMag = magForZoom(scopeZoom)
  const scopeRotation = viewRotation + (scopeInverted ? 180 : 0)
  const clampScopePan = useCallback(
    (pan: { x: number; y: number }, zoom: number) => {
      const limit = Math.max(0, Math.min(0.95, zoom - 0.55))
      const length = Math.hypot(pan.x, pan.y)
      if (length <= limit || length === 0) return pan
      return { x: (pan.x / length) * limit, y: (pan.y / length) * limit }
    },
    [],
  )
  const setScopeZoomClamped = useCallback(
    (zoom: number) => {
      const next = Math.max(1, Math.min(4.6, zoom))
      setScopeZoom(next)
      setScopePan(pan => clampScopePan(pan, next))
    },
    [clampScopePan],
  )
  const resetScope = useCallback(() => {
    setScopeZoom(1)
    setScopePan({ x: 0, y: 0 })
  }, [])

  const selectDate = useCallback((date: Date) => {
    setLive(false)
    setPlaying(false)
    setSelected(date)
  }, [])

  const goNow = useCallback(() => {
    setPlaying(false)
    setLive(true)
    const current = new Date()
    setNow(current)
    setSelected(current)
    setCalendarMonth(new Date(current.getFullYear(), current.getMonth(), 1))
  }, [])

  const shiftDays = useCallback(
    (days: number) => {
      if (!selected) return
      selectDate(new Date(selected.getTime() + days * 86400000))
    },
    [selected, selectDate],
  )

  const selectTab = useCallback(
    (next: Tab) => {
      if (panelOpen && tab === next) {
        setPanelOpen(false)
        setPanelExpanded(false)
      } else {
        setTab(next)
        setPanelOpen(true)
      }
    },
    [panelOpen, tab],
  )

  const shareUrl = useMemo(() => {
    if (!selected) return ''
    const url = new URL(window.location.href)
    url.searchParams.set('date', selected.toISOString())
    return url.toString()
  }, [selected])

  const copyText = useCallback(async (key: string, text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setNotice(message)
      window.setTimeout(() => setCopied(''), 2200)
    } catch {
      setNotice('Copy was blocked by the browser. You can copy the text manually.')
    }
  }, [])

  const summaryText = useMemo(() => {
    if (!snapshot || !selected) return ''
    const lines = [
      `Moon phase — ${formatDateTime(selected)}`,
      `${phaseName(snapshot.phaseDeg)} · ${(snapshot.illumination * 100).toFixed(1)}% illuminated · ${snapshot.ageDays.toFixed(1)} days old`,
      `Distance ${formatNumber(snapshot.distanceKm)} km · Lunation ${snapshot.lunationNumber}`,
      `Next ${QUARTER_NAMES[snapshot.nextQuarter.quarter]}: ${formatDateTime(snapshot.nextQuarter.date)}`,
    ]
    if (location && riseSet) {
      lines.push(
        `${location.label}: moonrise ${formatTime(riseSet.moonrise)}, moonset ${formatTime(riseSet.moonset)}`,
      )
    }
    lines.push(shareUrl)
    return lines.join('\n')
  }, [snapshot, selected, location, riseSet, shareUrl])

  const downloadPng = useCallback(async () => {
    const blob =
      viewMode === 'orbit'
        ? await moonOrbitRef.current?.exportPng(exportSize)
        : await moonCanvasRef.current?.exportPng(exportSize)
    if (!blob || !selected) {
      setNotice('The image could not be created in this browser.')
      return
    }
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `moon-phase-${toDateInputValue(selected)}.png`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 2000)
    setNotice(`Moon image downloaded (${exportSize} × ${exportSize} PNG).`)
  }, [exportSize, selected, viewMode])

  const share = useCallback(async () => {
    if (!snapshot || !selected) return
    const shareData = {
      title: `Moon phase — ${phaseName(snapshot.phaseDeg)}`,
      text: summaryText,
      url: shareUrl,
    }
    try {
      const blob =
        viewMode === 'orbit'
          ? await moonOrbitRef.current?.exportPng(1200)
          : await moonCanvasRef.current?.exportPng(1200)
      if (blob && navigator.canShare) {
        const file = new File([blob], `moon-phase-${toDateInputValue(selected)}.png`, { type: 'image/png' })
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ ...shareData, files: [file] })
          return
        }
      }
      if (navigator.share) {
        await navigator.share(shareData)
        return
      }
      await copyText('share', shareUrl, 'Share link copied — it opens this exact Moon.')
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        await copyText('share', shareUrl, 'Share link copied — it opens this exact Moon.')
      }
    }
  }, [snapshot, selected, summaryText, shareUrl, copyText, viewMode])

  const useMyLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationStatus('Geolocation is not available in this browser. Pick a city or enter coordinates.')
      return
    }
    setLocationStatus('Asking your browser for permission…')
    navigator.geolocation.getCurrentPosition(
      position => {
        const next: MoonLocation = {
          latitude: Math.round(position.coords.latitude * 10000) / 10000,
          longitude: Math.round(position.coords.longitude * 10000) / 10000,
          label: 'Your location',
        }
        setLocation(next)
        setLatInput(String(next.latitude))
        setLonInput(String(next.longitude))
        setLocationStatus('Location set. It stays in this browser and is never uploaded.')
      },
      () => {
        setLocationStatus(
          'Location was not shared. That is fine — pick a preset city or enter latitude and longitude manually.',
        )
      },
      { timeout: 10000, maximumAge: 600000 },
    )
  }, [])

  const applyManualLocation = useCallback(() => {
    const latitude = Number(latInput)
    const longitude = Number(lonInput)
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      setLocationStatus('Latitude must be a number between −90 and 90.')
      return
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      setLocationStatus('Longitude must be a number between −180 and 180.')
      return
    }
    setLocation({ latitude, longitude, label: `${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°` })
    setLocationStatus('Location set from your coordinates.')
  }, [latInput, lonInput])

  // Escape closes Full Preview.
  useEffect(() => {
    if (!fullPreviewOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullPreviewOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [fullPreviewOpen])

  const name = snapshot ? phaseName(snapshot.phaseDeg) : 'Moon'
  const fullMoonName =
    snapshot && namedMoons && Math.abs(((snapshot.phaseDeg - 180 + 540) % 360) - 180) < 15
      ? (selected && namedMoons.next.date.getTime() - selected.getTime() < 15 * 86400000
          ? namedMoons.next.name
          : namedMoons.latest.name)
      : null
  // Orbit view: Earth travels around the Sun, so the system visits every
  // corner. When it is bottom-left, the stage caption moves bottom-right
  // so text never sits on the Earth/Moon assets (any phase, any date).
  const earthScreenAngle = snapshot ? ((snapshot.sunEclipticLon + 180) * Math.PI) / 180 : 0
  const captionRight =
    viewMode === 'orbit' && Math.cos(earthScreenAngle) < -0.25 && -Math.sin(earthScreenAngle) > 0.25
  const cycleProgress = snapshot ? snapshot.ageDays / snapshot.lunationDays : 0
  const timelineOffset = snapshot ? snapshot.ageDays : 0

  const moonLabel = snapshot
    ? `The Moon as it appears on ${selected ? formatDateTime(selected) : ''}: ${name}, ${(
        snapshot.illumination * 100
      ).toFixed(0)} percent illuminated, ${isWaxing(snapshot.phaseDeg) ? 'waxing' : 'waning'}.`
    : 'The Moon, loading.'

  const orbitLabel = snapshot
    ? `Orbital view, looking down on the ecliptic plane: the Moon is ${name.toLowerCase()} as seen from Earth, ` +
      `${(snapshot.illumination * 100).toFixed(0)} percent illuminated, ${formatNumber(snapshot.distanceKm)} kilometres away. ` +
      'The Moon revolves around Earth in 27.3 days and spins once per revolution, keeping the same face toward Earth, ' +
      'while Earth and Moon together revolve around the Sun in one year. Diagram not to scale.'
    : 'Orbital view, loading.'

  const renderMoon = (className: string, withRef = true) =>
    snapshot && viewMode === 'orbit' ? (
      <MoonOrbit ref={withRef ? moonOrbitRef : undefined} className={className} snapshot={snapshot} label={orbitLabel} planets={planets} showPlanets={showPlanets} onTogglePlanets={() => setShowPlanets(v => !v)} />
    ) : snapshot ? (
      <MoonCanvas
        ref={withRef ? moonCanvasRef : undefined}
        className={className}
        sunDirection={snapshot.sunDirection}
        librationLon={snapshot.librationLon}
        librationLat={snapshot.librationLat}
        illumination={snapshot.illumination}
        viewRotationDeg={viewMode === 'telescope' ? scopeRotation : viewRotation}
        animate={!reducedMotion && !playing}
        zoom={viewMode === 'telescope' ? scopeZoom : 1}
        panX={viewMode === 'telescope' ? scopePan.x : 0}
        panY={viewMode === 'telescope' ? scopePan.y : 0}
        eyepiece={viewMode === 'telescope'}
        label={moonLabel}
      />
    ) : (
      <div className={`${className} moon-loading`} role="img" aria-label={moonLabel}>
        <MoonStar size={42} aria-hidden="true" />
        <span>{loadError || 'Loading the Moon…'}</span>
      </div>
    )

  const stat = (label: string, value: string, hint?: string) => (
    <div className="moon-stat" key={label}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint ? <small>{hint}</small> : null}
    </div>
  )

  const viewToggle = (
    <div className="moon-view-toggle" role="group" aria-label="Stage view">
      <button
        type="button"
        className={viewMode === 'moon' ? 'is-active' : ''}
        aria-pressed={viewMode === 'moon'}
        onClick={() => setViewMode('moon')}
      >
        <Moon size={14} /> Moon
      </button>
      <button
        type="button"
        className={viewMode === 'orbit' ? 'is-active' : ''}
        aria-pressed={viewMode === 'orbit'}
        onClick={() => setViewMode('orbit')}
      >
        <Orbit size={14} /> Orbit
      </button>
      <button
        type="button"
        className={viewMode === 'telescope' ? 'is-active' : ''}
        aria-pressed={viewMode === 'telescope'}
        onClick={() => setViewMode('telescope')}
      >
        <Telescope size={14} /> Telescope
      </button>
    </div>
  )

  const playPauseButton = (className: string, withLabel = false) => (
    <button
      type="button"
      className={className}
      aria-label={playing ? 'Pause time playback' : 'Play through time'}
      aria-pressed={playing}
      onClick={() => {
        setLive(false)
        setPlaying(value => !value)
      }}
    >
      {playing ? <Pause size={15} /> : <Play size={15} />}
      {withLabel ? (playing ? ' Pause' : ' Play') : null}
    </button>
  )

  // Telescope eyepiece overlay: circular field, reticle, feature labels,
  // drag to pan, pinch / buttons to magnify. Rendered over the canvas in
  // both the stage and Full Preview; state is shared.
  const telescopeOverlay = viewMode === 'telescope' && snapshot ? (
    <>
      <div
        className="moon-scope"
        role="application"
        tabIndex={0}
        aria-label={`Telescope view at about ${scopeMag} times magnification. Drag to pan across the Moon, pinch or use plus and minus to change magnification, arrow keys pan, zero resets.`}
        onPointerDown={event => {
          ;(event.target as HTMLElement).setPointerCapture(event.pointerId)
          scopePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
          if (scopePointers.current.size === 2) {
            const [a, b] = [...scopePointers.current.values()]
            scopePinch.current = Math.hypot(a.x - b.x, a.y - b.y)
          }
        }}
        onPointerMove={event => {
          const previous = scopePointers.current.get(event.pointerId)
          if (!previous) return
          const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
          scopePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
          if (scopePointers.current.size === 2) {
            const [a, b] = [...scopePointers.current.values()]
            const distance = Math.hypot(a.x - b.x, a.y - b.y)
            if (scopePinch.current > 0 && distance > 0) {
              setScopeZoomClamped(scopeZoom * (distance / scopePinch.current))
            }
            scopePinch.current = distance
            return
          }
          const dx = event.clientX - previous.x
          const dy = event.clientY - previous.y
          if (!dx && !dy) return
          const radiusPx = 0.43 * scopeZoom * Math.min(rect.width, rect.height)
          // Screen delta -> disc frame (undo the disc rotation).
          const theta = (scopeRotation * Math.PI) / 180
          const px = dx / radiusPx
          const py = -dy / radiusPx
          const rx = px * Math.cos(theta) - py * Math.sin(theta)
          const ry = px * Math.sin(theta) + py * Math.cos(theta)
          setScopePan(pan => clampScopePan({ x: pan.x + rx, y: pan.y + ry }, scopeZoom))
        }}
        onPointerUp={event => {
          scopePointers.current.delete(event.pointerId)
          scopePinch.current = 0
        }}
        onPointerCancel={event => {
          scopePointers.current.delete(event.pointerId)
          scopePinch.current = 0
        }}
        onKeyDown={event => {
          const step = 0.12 / scopeZoom
          if (event.key === 'ArrowRight') setScopePan(pan => clampScopePan({ ...pan, x: pan.x + step }, scopeZoom))
          else if (event.key === 'ArrowLeft') setScopePan(pan => clampScopePan({ ...pan, x: pan.x - step }, scopeZoom))
          else if (event.key === 'ArrowUp') setScopePan(pan => clampScopePan({ ...pan, y: pan.y + step }, scopeZoom))
          else if (event.key === 'ArrowDown') setScopePan(pan => clampScopePan({ ...pan, y: pan.y - step }, scopeZoom))
          else if (event.key === '+' || event.key === '=') setScopeZoomClamped(scopeZoom * 1.25)
          else if (event.key === '-') setScopeZoomClamped(scopeZoom / 1.25)
          else if (event.key === '0') resetScope()
          else return
          event.preventDefault()
        }}
      >
        {scopeLabels
          ? LUNAR_FEATURES.map(feature => {
              const bx = feature.x + scopePan.x
              const by = feature.y + scopePan.y
              const theta = (scopeRotation * Math.PI) / 180
              const px = bx * Math.cos(theta) + by * Math.sin(theta)
              const py = -bx * Math.sin(theta) + by * Math.cos(theta)
              if (Math.hypot(px, py) * 0.43 * scopeZoom > 0.44) return null
              // Only label sunlit ground — the dark side has nothing to see.
              const nz = Math.sqrt(Math.max(0, 1 - feature.x ** 2 - feature.y ** 2))
              const [sx, sy, sz] = snapshot.sunDirection
              if (feature.x * sx + feature.y * sy + nz * sz <= 0.02) return null
              return (
                <span
                  key={feature.name}
                  className="moon-feature-label"
                  style={{
                    left: `calc(50% + ${(px * 43 * scopeZoom).toFixed(2)}cqmin)`,
                    top: `calc(50% - ${(py * 43 * scopeZoom).toFixed(2)}cqmin)`,
                  }}
                >
                  {feature.name}
                </span>
              )
            })
          : null}
      </div>
      <div className="moon-scope-controls">
        <span className="moon-scope-mag" aria-live="polite">
          {scopeMag}×
        </span>
        <button type="button" aria-label="Increase magnification" onClick={() => setScopeZoomClamped(scopeZoom * 1.25)}>
          <Plus size={16} />
        </button>
        <button type="button" aria-label="Decrease magnification" onClick={() => setScopeZoomClamped(scopeZoom / 1.25)}>
          <Minus size={16} />
        </button>
        <button type="button" aria-label="Reset telescope view" onClick={resetScope}>
          <Crosshair size={16} />
        </button>
      </div>
    </>
  ) : null

  const explorePanel = (
    <div className="moon-panel">
      <p className="moon-panel-text">
        Scrub through the lunar cycle, jump to any date — past or future — or press play and watch
        the terminator sweep across the real lunar surface.
      </p>

      <div className="moon-group-title">Lunar cycle</div>
      <label className="moon-field">
        <span>
          Day of lunation: <strong>{snapshot ? snapshot.ageDays.toFixed(1) : '—'}</strong> of{' '}
          {snapshot ? snapshot.lunationDays.toFixed(1) : SYNODIC_DAYS.toFixed(1)}
        </span>
        <input
          type="range"
          min={0}
          max={SYNODIC_DAYS}
          step={0.02}
          value={Math.min(timelineOffset, SYNODIC_DAYS)}
          aria-label="Scrub through the lunar cycle"
          onChange={event => {
            if (!selected || !snapshot) return
            const target = Number(event.target.value)
            const deltaDays = target - snapshot.ageDays
            selectDate(new Date(selected.getTime() + deltaDays * 86400000))
          }}
        />
      </label>
      <div className="moon-cycle-marks" aria-hidden="true">
        <span>New</span>
        <span>First quarter</span>
        <span>Full</span>
        <span>Third quarter</span>
        <span>New</span>
      </div>
      <div className="moon-button-row">
        <button type="button" className="moon-secondary-btn" onClick={() => shiftDays(-1)}>
          <ChevronLeft size={15} /> 1 day
        </button>
        <button
          type="button"
          className="moon-primary-btn"
          aria-pressed={playing}
          onClick={() => {
            setLive(false)
            setPlaying(value => !value)
          }}
        >
          {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" className="moon-secondary-btn" onClick={() => shiftDays(1)}>
          1 day <ChevronRight size={15} />
        </button>
      </div>
      <label className="moon-field">
        <span>Playback speed ({viewMode === 'orbit' ? 'orbital' : viewMode === 'telescope' ? 'telescope' : 'Moon'} view)</span>
        <select
          value={playSpeed}
          aria-label="Playback speed in days per second"
          onChange={event => setPlaySpeed(Number(event.target.value))}
        >
          <option value={0.25}>0.25 days / second</option>
          <option value={0.5}>0.5 days / second</option>
          <option value={1}>1 day / second</option>
          <option value={2}>2 days / second</option>
          <option value={5}>5 days / second</option>
        </select>
      </label>

      <div className="moon-group-title">Date &amp; time explorer</div>
      <div className="moon-date-grid">
        <label className="moon-field">
          <span>Date</span>
          <input
            type="date"
            value={selected ? toDateInputValue(selected) : ''}
            onChange={event => {
              if (!selected || !event.target.value) return
              const [y, m, d] = event.target.value.split('-').map(Number)
              const next = new Date(selected)
              next.setFullYear(y, m - 1, d)
              selectDate(next)
              setCalendarMonth(new Date(y, m - 1, 1))
            }}
          />
        </label>
        <label className="moon-field">
          <span>Time</span>
          <input
            type="time"
            value={selected ? toTimeInputValue(selected) : ''}
            onChange={event => {
              if (!selected || !event.target.value) return
              const [h, min] = event.target.value.split(':').map(Number)
              const next = new Date(selected)
              next.setHours(h, min, 0, 0)
              selectDate(next)
            }}
          />
        </label>
      </div>
      <div className="moon-button-row">
        <button type="button" className="moon-secondary-btn" onClick={() => shiftDays(-SYNODIC_DAYS)}>
          −1 lunation
        </button>
        <button type="button" className="moon-secondary-btn" onClick={goNow}>
          <RotateCcw size={15} /> Reset
        </button>
        <button type="button" className="moon-secondary-btn" onClick={() => shiftDays(SYNODIC_DAYS)}>
          +1 lunation
        </button>
      </div>
      <p className="moon-panel-hint">
        Times are shown in {timeZone}. Add{' '}
        <code>?date=</code> to the address to link to any moment — the Export tab builds it for you.
      </p>

      <div className="moon-group-title">View</div>
      <div className="moon-options moon-options-3" role="group" aria-label="Stage view">
        <button
          type="button"
          className={viewMode === 'moon' ? 'is-active' : ''}
          aria-pressed={viewMode === 'moon'}
          onClick={() => setViewMode('moon')}
        >
          Moon view
        </button>
        <button
          type="button"
          className={viewMode === 'orbit' ? 'is-active' : ''}
          aria-pressed={viewMode === 'orbit'}
          onClick={() => setViewMode('orbit')}
        >
          Orbital view
        </button>
        <button
          type="button"
          className={viewMode === 'telescope' ? 'is-active' : ''}
          aria-pressed={viewMode === 'telescope'}
          onClick={() => setViewMode('telescope')}
        >
          Telescope view
        </button>
      </div>
      {viewMode === 'telescope' ? (
        <>
          <div className="moon-group-title">Telescope</div>
          <div className="moon-options moon-options-4" role="group" aria-label="Magnification">
            {[25, 50, 100, 200].map(mag => (
              <button
                key={mag}
                type="button"
                className={scopeMag === mag ? 'is-active' : ''}
                aria-pressed={scopeMag === mag}
                onClick={() => setScopeZoomClamped(zoomForMag(mag))}
              >
                {mag}×
              </button>
            ))}
          </div>
          <p className="moon-panel-hint">
            About {scopeMag}× magnification, roughly a {(50 / scopeMag).toFixed(2)}° field of view.
            The Moon spans about{' '}
            {snapshot
              ? ((2 * Math.atan(1737.4 / snapshot.distanceKm) * 180) / Math.PI * 60).toFixed(1)
              : '31'}
            ′ of sky at its current distance. Drag the eyepiece to pan, pinch to zoom.
          </p>
          <label className="moon-check">
            <input
              type="checkbox"
              checked={scopeLabels}
              onChange={event => setScopeLabels(event.target.checked)}
            />
            <span>Label maria and famous craters (sunlit side)</span>
          </label>
          <label className="moon-check">
            <input
              type="checkbox"
              checked={scopeInverted}
              onChange={event => setScopeInverted(event.target.checked)}
            />
            <span>Inverted eyepiece view (refractor / Newtonian orientation)</span>
          </label>
          <div className="moon-button-row">
            <button type="button" className="moon-secondary-btn" onClick={resetScope}>
              <Crosshair size={15} /> Centre the Moon
            </button>
          </div>
        </>
      ) : null}
      <p className="moon-panel-hint">
        Orbital view looks down on the Sun–Earth–Moon system: watch the Moon revolve around Earth
        (27.3 days, spinning once per orbit so the same face points at Earth) while Earth and Moon
        together travel around the Sun (365.25 days). Press play — geometry is real, sizes are not
        to scale.
      </p>
      {viewMode === 'orbit' ? (
        <div className="moon-switch-row">
          <span>🪐 Planets Mercury–Saturn <small>(true positions, distances compressed)</small></span>
          <button type="button" role="switch" aria-checked={showPlanets} aria-label="Show planets Mercury to Saturn"
            className={`moon-switch${showPlanets ? ' is-on' : ''}`} onClick={() => setShowPlanets(v => !v)}>
            <i aria-hidden="true" />
          </button>
        </div>
      ) : null}
      <div className="moon-options" role="group" aria-label="Hemisphere view">
        <button
          type="button"
          className={hemisphere === 'north' ? 'is-active' : ''}
          aria-pressed={hemisphere === 'north'}
          onClick={() => setHemisphere('north')}
        >
          Northern hemisphere
        </button>
        <button
          type="button"
          className={hemisphere === 'south' ? 'is-active' : ''}
          aria-pressed={hemisphere === 'south'}
          onClick={() => setHemisphere('south')}
        >
          Southern hemisphere
        </button>
      </div>
      <label className="moon-check">
        <input
          type="checkbox"
          checked={skyOrientation}
          disabled={!location}
          onChange={event => setSkyOrientation(event.target.checked)}
        />
        <span>
          True sky orientation (parallactic angle)
          {!location ? ' — set a location in Details first' : ''}
        </span>
      </label>
      <p className="moon-panel-hint">
        Southern-hemisphere observers see the Moon “upside down”: the lit limb flips sides. True sky
        orientation also rotates the disc to match how it hangs in your sky right now.
      </p>
    </div>
  )

  const calendarPanel = (
    <div className="moon-panel">
      <div className="moon-calendar-head">
        <button
          type="button"
          className="moon-icon-btn"
          aria-label="Previous month"
          onClick={() =>
            calendarMonth &&
            setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1))
          }
        >
          <ChevronLeft size={16} />
        </button>
        <strong>
          {calendarMonth
            ? new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(calendarMonth)
            : ''}
        </strong>
        <button
          type="button"
          className="moon-icon-btn"
          aria-label="Next month"
          onClick={() =>
            calendarMonth &&
            setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1))
          }
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="moon-calendar-weekdays" aria-hidden="true">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="moon-calendar-grid">
        {calendarDays.map(cell => {
          const isSelected =
            selected &&
            cell.date.getFullYear() === selected.getFullYear() &&
            cell.date.getMonth() === selected.getMonth() &&
            cell.date.getDate() === selected.getDate()
          const isToday =
            now &&
            cell.date.getFullYear() === now.getFullYear() &&
            cell.date.getMonth() === now.getMonth() &&
            cell.date.getDate() === now.getDate()
          return (
            <button
              type="button"
              key={cell.date.toISOString()}
              className={`moon-calendar-cell${cell.inMonth ? '' : ' is-outside'}${isSelected ? ' is-selected' : ''}${isToday ? ' is-today' : ''}`}
              aria-pressed={Boolean(isSelected)}
              aria-label={`${formatDate(cell.date)}: ${phaseName(cell.phaseDeg)}, ${Math.round(cell.illumination * 100)}% illuminated`}
              onClick={() => {
                const next = new Date(cell.date)
                if (selected) next.setHours(selected.getHours(), selected.getMinutes(), 0, 0)
                selectDate(next)
              }}
            >
              <MiniMoon phaseDeg={cell.phaseDeg} size={30} />
              <span>{cell.date.getDate()}</span>
              <small>{Math.round(cell.illumination * 100)}%</small>
            </button>
          )
        })}
      </div>
      <p className="moon-panel-hint">
        Each disc is drawn for midday local time. Tap a day to explore it. Quarter phases, supermoons
        and eclipses for this period are listed in Events.
      </p>
      <button type="button" className="moon-secondary-btn" onClick={goNow}>
        <Clock size={15} /> Back to today
      </button>
    </div>
  )

  const detailsPanel = (
    <div className="moon-panel">
      {snapshot && selected ? (
        <>
          <div className="moon-stat-grid">
            {stat('Illumination', `${(snapshot.illumination * 100).toFixed(1)}%`, isWaxing(snapshot.phaseDeg) ? 'Waxing — growing' : 'Waning — shrinking')}
            {stat('Moon age', `${snapshot.ageDays.toFixed(1)} days`, `Lunation ${snapshot.lunationNumber}`)}
            {stat('Distance', `${formatNumber(snapshot.distanceKm)} km`, `${(snapshot.distanceKm / MEAN_DISTANCE_KM).toFixed(3)}× the mean`)}
            {stat('Angular size', `${snapshot.angularDiameterDeg.toFixed(3)}°`, `${(snapshot.angularDiameterDeg * 60).toFixed(1)} arcminutes`)}
            {stat('Phase angle', `${snapshot.phaseAngleDeg.toFixed(1)}°`, 'Sun–Moon–Earth')}
            {stat('Magnitude', snapshot.magnitude.toFixed(1), 'Approximate brightness')}
            {stat('Right ascension', `${snapshot.raHours.toFixed(2)} h`, `Declination ${snapshot.decDeg.toFixed(1)}°`)}
            {stat('Ecliptic longitude', `${snapshot.eclipticLon.toFixed(1)}°`, `Latitude ${snapshot.eclipticLat.toFixed(1)}°`)}
            {stat('Libration', `${snapshot.librationLon.toFixed(1)}° / ${snapshot.librationLat.toFixed(1)}°`, 'Longitude / latitude wobble')}
            {stat('Bright limb', `${snapshot.brightLimbAngle.toFixed(0)}°`, 'Position angle, east of north')}
          </div>

          <div className="moon-group-title">Quarter phases</div>
          <ul className="moon-event-list">
            <li>
              <MiniMoon phaseDeg={snapshot.previousQuarter.quarter * 90} size={26} />
              <span>
                <strong>{QUARTER_NAMES[snapshot.previousQuarter.quarter]}</strong>
                <small>
                  {formatDateTime(snapshot.previousQuarter.date)} ·{' '}
                  {relativeDays(selected, snapshot.previousQuarter.date)}
                </small>
              </span>
            </li>
            <li>
              <MiniMoon phaseDeg={snapshot.nextQuarter.quarter * 90} size={26} />
              <span>
                <strong>Next: {QUARTER_NAMES[snapshot.nextQuarter.quarter]}</strong>
                <small>
                  {formatDateTime(snapshot.nextQuarter.date)} ·{' '}
                  {relativeDays(selected, snapshot.nextQuarter.date)}
                </small>
              </span>
            </li>
            {apsides ? (
              <>
                <li>
                  <Moon size={20} aria-hidden="true" />
                  <span>
                    <strong>Next perigee (closest)</strong>
                    <small>
                      {formatDateTime(apsides.perigee.date)} · {formatNumber(apsides.perigee.distanceKm)} km
                    </small>
                  </span>
                </li>
                <li>
                  <Moon size={16} aria-hidden="true" />
                  <span>
                    <strong>Next apogee (farthest)</strong>
                    <small>
                      {formatDateTime(apsides.apogee.date)} · {formatNumber(apsides.apogee.distanceKm)} km
                    </small>
                  </span>
                </li>
              </>
            ) : null}
          </ul>
        </>
      ) : (
        <p className="moon-panel-text">Loading ephemeris…</p>
      )}

      <div className="moon-group-title">Your sky — moonrise &amp; moonset</div>
      <p className="moon-panel-text">
        Optional. Moonrise, moonset and sky position need a location; it is stored only in this
        browser and never uploaded.
      </p>
      <div className="moon-button-row">
        <button type="button" className="moon-primary-btn" onClick={useMyLocation}>
          <LocateFixed size={15} /> Use my location
        </button>
        {location ? (
          <button
            type="button"
            className="moon-secondary-btn"
            onClick={() => {
              setLocation(null)
              setSkyOrientation(false)
              setLocationStatus('Location cleared.')
            }}
          >
            Clear
          </button>
        ) : null}
      </div>
      <label className="moon-field">
        <span>Or pick a city</span>
        <select
          value={location?.label ?? ''}
          aria-label="Preset city"
          onChange={event => {
            const preset = LOCATION_PRESETS.find(item => item.label === event.target.value)
            if (preset) {
              setLocation(preset)
              setLatInput(String(preset.latitude))
              setLonInput(String(preset.longitude))
              setLocationStatus(`Showing the sky over ${preset.label}.`)
            }
          }}
        >
          <option value="">Choose a city…</option>
          {LOCATION_PRESETS.map(preset => (
            <option key={preset.label} value={preset.label}>
              {preset.label}
            </option>
          ))}
        </select>
      </label>
      <div className="moon-date-grid">
        <label className="moon-field">
          <span>Latitude (−90 to 90)</span>
          <input
            inputMode="decimal"
            value={latInput}
            placeholder="24.86"
            onChange={event => setLatInput(event.target.value)}
          />
        </label>
        <label className="moon-field">
          <span>Longitude (−180 to 180)</span>
          <input
            inputMode="decimal"
            value={lonInput}
            placeholder="67.00"
            onChange={event => setLonInput(event.target.value)}
          />
        </label>
      </div>
      <button type="button" className="moon-secondary-btn" onClick={applyManualLocation}>
        <MapPin size={15} /> Use these coordinates
      </button>
      {locationStatus ? (
        <p className="moon-notice" role="status">
          {locationStatus}
        </p>
      ) : null}

      {location && riseSet && selected ? (
        <>
          <div className="moon-stat-grid">
            {stat('Moonrise', formatTime(riseSet.moonrise), riseSet.moonrise ? formatDate(riseSet.moonrise) : 'No moonrise this day')}
            {stat('Moonset', formatTime(riseSet.moonset), riseSet.moonset ? formatDate(riseSet.moonset) : 'No moonset this day')}
            {stat(
              'Highest point',
              riseSet.culmination ? formatTime(riseSet.culmination.date) : '—',
              riseSet.culmination
                ? `${riseSet.culmination.altitudeDeg.toFixed(0)}° up, facing ${compassPoint(riseSet.culmination.azimuthDeg)}`
                : undefined,
            )}
            {stat(
              'Right now in your sky',
              riseSet.altitudeDeg > 0 ? `${riseSet.altitudeDeg.toFixed(0)}° up` : 'Below horizon',
              `Azimuth ${riseSet.azimuthDeg.toFixed(0)}° (${compassPoint(riseSet.azimuthDeg)})`,
            )}
          </div>
          <p className="moon-panel-hint">
            <Sunrise size={13} aria-hidden="true" /> Moonrise and <Sunset size={13} aria-hidden="true" />{' '}
            moonset for {location.label} on {formatDate(selected)}, local time. Some days have no
            moonrise or moonset — the Moon rises about 50 minutes later each day.
          </p>
        </>
      ) : null}
    </div>
  )

  const eventsPanel = (
    <div className="moon-panel">
      {namedMoons ? (
        <p className="moon-panel-text">
          🌕 Next named full moon: <strong>{namedMoons.next.name}</strong>
          {namedMoons.next.isSupermoon ? ' · Supermoon' : namedMoons.next.isMicromoon ? ' · Micromoon' : ''} —{' '}
          {formatDateTime(namedMoons.next.date)} · {formatNumber(namedMoons.next.distanceKm)} km at peak.{' '}
          <em>{namedMoons.next.meaning}</em>
        </p>
      ) : null}
      <div className="moon-group-title">Upcoming quarters &amp; full moons</div>
      <ul className="moon-event-list">
        {quarters
          .filter(event => selected && event.date.getTime() >= selected.getTime() - 86400000)
          .slice(0, 8)
          .map(event => (
            <li key={event.date.toISOString()}>
              <MiniMoon phaseDeg={event.quarter * 90} size={28} />
              <span>
                <strong>
                  {QUARTER_NAMES[event.quarter]}
                  {event.quarter === 2 ? ` · ${FULL_MOON_NAMES[event.date.getMonth()]}` : ''}
                  {event.isSupermoon ? ' · Supermoon' : ''}
                  {event.isMicromoon ? ' · Micromoon' : ''}
                </strong>
                <small>
                  {formatDateTime(event.date)}
                  {selected ? ` · ${relativeDays(selected, event.date)}` : ''} ·{' '}
                  {formatNumber(event.distanceKm)} km
                </small>
              </span>
              <button
                type="button"
                className="moon-jump-btn"
                onClick={() => selectDate(event.date)}
                aria-label={`View the ${QUARTER_NAMES[event.quarter]} of ${formatDate(event.date)}`}
              >
                View
              </button>
            </li>
          ))}
      </ul>

      <div className="moon-group-title">Eclipses — highlighted</div>
      <ul className="moon-event-list">
        {eclipses.map((event, index) => (
          <li key={`${event.kind}-${event.peak.toISOString()}`} className={index === 0 ? 'moon-event-eclipse-next' : undefined}>
            <Eclipse size={22} aria-hidden="true" />
            <span>
              <strong>
                {event.eclipseKind[0].toUpperCase() + event.eclipseKind.slice(1)}{' '}
                {event.kind === 'lunar' ? 'lunar' : 'solar'} eclipse
                {index === 0 ? ' · Next eclipse' : ''}
              </strong>
              <small>
                Peak {formatDateTime(event.peak)}
                {selected ? ` · ${relativeDays(selected, event.peak)}` : ''}
                {event.obscuration !== null
                  ? ` · ${Math.round(event.obscuration * 100)}% obscured`
                  : ''}
                {event.kind === 'solar' && event.latitude !== null && event.longitude !== null
                  ? ` · peaks near ${Math.abs(event.latitude).toFixed(0)}°${event.latitude >= 0 ? 'N' : 'S'}, ${Math.abs(event.longitude).toFixed(0)}°${event.longitude >= 0 ? 'E' : 'W'}`
                  : ''}
              </small>
            </span>
            <button
              type="button"
              className="moon-jump-btn"
              onClick={() => selectDate(event.peak)}
              aria-label={`View the Moon at the ${event.eclipseKind} ${event.kind} eclipse of ${formatDate(event.peak)}`}
            >
              View
            </button>
          </li>
        ))}
      </ul>
      <p className="moon-panel-hint">
        A <strong>supermoon</strong> is a full moon near perigee (within 90% of the perigee–apogee
        range) — up to about 14% wider and 30% brighter than a micromoon at apogee. Eclipse times
        are global peaks; whether you can see one depends on the Moon (or Sun) being up in your sky
        — set your location in Details to check.
      </p>
    </div>
  )

  const photoPanel = (
    <div className="moon-panel">
      <p className="moon-panel-text">
        Photographing the Moon is easier than it looks — it is a sunlit landscape, not a faint star.
        These settings are tuned to the phase you are viewing
        {snapshot ? ` (${Math.round(snapshot.illumination * 100)}% illuminated)` : ''}.
      </p>
      {snapshot && selected ? (
        <>
          <div className="moon-stat-grid">
            {stat(
              'Suggested exposure',
              snapshot.illumination > 0.85
                ? 'f/11 · 1/250s · ISO 100'
                : snapshot.illumination > 0.45
                  ? 'f/8 · 1/125s · ISO 100'
                  : snapshot.illumination > 0.12
                    ? 'f/5.6 · 1/60s · ISO 200'
                    : 'f/4 · 1/30s · ISO 400',
              'Starting point — bracket ±1 stop',
            )}
            {stat('Best detail', snapshot.illumination > 0.9 ? 'Low — flat light' : 'Along the terminator', snapshot.illumination > 0.9 ? 'Full moon light hides relief; try quarter phases' : 'Crater shadows are longest there')}
            {stat('Moon size in frame', `${snapshot.angularDiameterDeg.toFixed(2)}°`, '≈ 200mm fills ~1/6 of a full-frame height; 600mm ≈ half')}
            {stat(
              'Earthshine',
              snapshot.illumination < 0.35 ? 'Visible — try 1–2s' : 'Washed out',
              snapshot.illumination < 0.35 ? 'The dark side glows faintly near new moon' : 'Best within 3 days of new moon',
            )}
          </div>
          <div className="moon-group-title">Field checklist</div>
          <ul className="moon-checklist">
            <li>Use a tripod and a 2-second timer or remote release; turn stabilisation off on a tripod.</li>
            <li>Focus manually with live-view magnification on the terminator — autofocus hunts on the bright disc.</li>
            <li>Shoot RAW, spot-meter the lit surface, and underexpose slightly: blown highlights never come back.</li>
            <li>Phone: tap the Moon, drag exposure down until surface detail appears, and use the longest optical zoom.</li>
            <li>For a landscape Moon, shoot at moonrise or moonset
              {location && riseSet?.moonrise ? ` — ${formatTime(riseSet.moonrise)} for ${location.label} on this date` : ' (set your location in Details for exact times)'}
              , when it hangs large over the horizon and takes on warm colour.</li>
            <li>Quarter phases beat full moon for surface detail — the terminator shadows model every crater.</li>
          </ul>
        </>
      ) : null}
    </div>
  )

  const exportPanel = (
    <div className="moon-panel">
      <div className="moon-group-title">Moon image</div>
      <label className="moon-field">
        <span>PNG size</span>
        <select
          value={exportSize}
          aria-label="Export image size"
          onChange={event => setExportSize(Number(event.target.value))}
        >
          <option value={800}>800 × 800 — quick share</option>
          <option value={1200}>1200 × 1200 — social post</option>
          <option value={1600}>1600 × 1600 — crisp</option>
          <option value={2400}>2400 × 2400 — print / wallpaper</option>
        </select>
      </label>
      <div className="moon-button-row">
        <button type="button" className="moon-primary-btn" onClick={() => void downloadPng()}>
          <Download size={15} /> Download PNG
        </button>
        <button type="button" className="moon-secondary-btn" onClick={() => void share()}>
          <Share2 size={15} /> Share
        </button>
      </div>
      <p className="moon-panel-hint">
        The image is rendered fresh at full quality from the NASA texture — exactly the phase,
        libration and orientation on screen. No watermark.
      </p>

      <div className="moon-group-title">Link to this Moon</div>
      <div className="moon-copy-row">
        <input readOnly value={shareUrl} aria-label="Shareable link to this Moon" onFocus={e => e.target.select()} />
        <button
          type="button"
          className="moon-secondary-btn"
          onClick={() => void copyText('link', shareUrl, 'Link copied — it opens this exact Moon.')}
        >
          {copied === 'link' ? <Check size={15} /> : <Link2 size={15} />} Copy
        </button>
      </div>

      <div className="moon-group-title">Summary</div>
      <textarea className="moon-summary" readOnly rows={6} value={summaryText} aria-label="Moon phase summary" />
      <button
        type="button"
        className="moon-secondary-btn"
        onClick={() => void copyText('summary', summaryText, 'Summary copied.')}
      >
        {copied === 'summary' ? <Check size={15} /> : <Copy size={15} />} Copy summary
      </button>
      {notice ? (
        <p className="moon-notice" role="status">
          {notice}
        </p>
      ) : null}
    </div>
  )

  const panels: Record<Tab, React.ReactNode> = {
    explore: explorePanel,
    calendar: calendarPanel,
    details: detailsPanel,
    events: eventsPanel,
    photo: photoPanel,
    export: exportPanel,
  }

  return (
    <section
      className={`moon-studio studio-mobile-app${appOpen ? ' is-mobile-app' : ''}${panelOpen ? '' : ' is-panel-closed'}${panelOpen && panelExpanded ? ' is-panel-expanded' : ''}`}
      aria-label="Moon Phase Explorer studio"
    >
      <div className="moon-studio-header">
        <div className="moon-studio-title">
          <h2>Moon Phase Explorer</h2>
          <p>Real ephemeris · NASA surface · free · no sign-up</p>
        </div>
        <div className="moon-header-actions">
          <button
            type="button"
            className="doc-app-toggle"
            onClick={() => setAppOpen(value => !value)}
            aria-pressed={appOpen}
          >
            {appOpen ? <Minimize2 size={14} /> : <Maximize2 size={14} />} {appOpen ? 'Close app' : 'App view'}
          </button>
          <button
            type="button"
            className="moon-full-preview-btn"
            onClick={() => setFullPreviewOpen(true)}
            aria-label="Open full-screen Moon preview"
            title="Full preview"
          >
            <Expand size={16} />
          </button>
          <button type="button" className="moon-header-reset" onClick={goNow}>
            <RotateCcw size={15} /> <span>Reset</span>
          </button>
          <button type="button" className="moon-header-share" onClick={() => void share()}>
            <Share2 size={15} /> <span>Share</span>
          </button>
        </div>
      </div>

      <div className="moon-workspace">
        <nav className="moon-rail" aria-label="Moon Phase Explorer sections">
          {TABS.map(item => {
            const Icon = item.icon
            return (
              <button
                type="button"
                key={item.id}
                className={panelOpen && tab === item.id ? 'is-active' : ''}
                aria-pressed={panelOpen && tab === item.id}
                aria-expanded={panelOpen && tab === item.id}
                onClick={() => selectTab(item.id)}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="moon-preview-panel">
          <div className="moon-stage">
            {renderMoon('moon-canvas')}
            {telescopeOverlay}
            {viewToggle}
            <div className={`moon-stage-caption${captionRight ? ' is-right' : ''}`} aria-live="polite">
              <span className="moon-stage-eyebrow">
                {viewMode === 'telescope'
                  ? 'THROUGH THE TELESCOPE'
                  : live
                    ? 'THE MOON RIGHT NOW'
                    : playing
                      ? 'PLAYING THROUGH TIME'
                      : 'THE MOON ON'}
              </span>
              <strong>
                {name}
                {fullMoonName ? ` · ${fullMoonName}` : ''}
              </strong>
              <span>
                {selected ? formatDateTime(selected) : ''}
                {snapshot
                  ? ` · ${(snapshot.illumination * 100).toFixed(1)}% lit · ${snapshot.ageDays.toFixed(1)} days old`
                  : ''}
              </span>
            </div>
            {snapshot && viewMode === 'moon' ? (
              <div className="moon-stage-chips" aria-hidden="true">
                <span>
                  <Compass size={12} /> {formatNumber(snapshot.distanceKm)} km
                </span>
                <span>
                  <Sparkles size={12} /> Next {QUARTER_NAMES[snapshot.nextQuarter.quarter]}{' '}
                  {selected ? relativeDays(selected, snapshot.nextQuarter.date) : ''}
                </span>
                {location && riseSet ? (
                  <span>
                    <Sunrise size={12} /> {formatTime(riseSet.moonrise)} · <Sunset size={12} />{' '}
                    {formatTime(riseSet.moonset)}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          {nearEclipse ? (
            <div className={`moon-eclipse-banner${nearEclipse.active ? ' is-active' : ''}`} role="alert">
              <Eclipse size={26} aria-hidden="true" />
              <div className="moon-eclipse-main">
                <strong>
                  {nearEclipse.active ? 'Eclipse happening now: ' : 'Eclipse today: '}
                  {nearEclipse.event.eclipseKind[0].toUpperCase() + nearEclipse.event.eclipseKind.slice(1)}{' '}
                  {nearEclipse.event.kind} eclipse
                  <span className="moon-compact-only">
                    {' '}· peak {selected ? formatTime(nearEclipse.event.peak) : ''}
                  </span>
                </strong>
                <span className="moon-eclipse-detail">
                  Peak {selected ? formatDateTime(nearEclipse.event.peak) : ''}
                  {nearEclipse.event.eclipseKind === 'penumbral'
                    ? ' · subtle penumbral shading (no dark umbral bite)'
                    : nearEclipse.event.obscuration !== null
                      ? ` · ${Math.round(nearEclipse.event.obscuration * 100)}% obscured at peak`
                      : ''}
                  {eclipseVisibility ? ` — ${eclipseVisibility}` : ''}
                </span>
              </div>
              <button type="button" className="moon-jump-btn" onClick={() => selectDate(nearEclipse.event.peak)}>
                View peak
              </button>
            </div>
          ) : null}
          {namedMoons && selected ? (
            <div className="moon-named-card" aria-live="polite">
              <div className="moon-named-main">
                <span className="moon-named-eyebrow">
                  {Math.abs(namedMoons.latest.date.getTime() - selected.getTime()) < 86400000
                    ? '🌕 FULL MOON NOW'
                    : Math.abs(namedMoons.next.date.getTime() - selected.getTime()) < 86400000
                      ? '🌕 FULL MOON TONIGHT'
                      : '🌕 NAMED FULL MOONS · LIVE FROM THE EPHEMERIS'}
                </span>
                <strong className="moon-compact-only moon-named-compact">
                  {Math.abs(namedMoons.next.date.getTime() - selected.getTime()) < 86400000
                    ? `🌕 Full Moon tonight · ${namedMoons.next.name}`
                    : Math.abs(namedMoons.latest.date.getTime() - selected.getTime()) < 86400000
                      ? `🌕 Full Moon now · ${namedMoons.latest.name}`
                      : `🌕 Next: ${namedMoons.next.name}${namedMoons.next.isSupermoon ? ' · Supermoon' : namedMoons.next.isMicromoon ? ' · Micromoon' : ''} · ${formatDate(namedMoons.next.date)}`}
                </strong>
                <strong className="moon-named-detail">
                  Latest: {namedMoons.latest.name}
                  {namedMoons.latest.isSupermoon ? ' · Supermoon' : namedMoons.latest.isMicromoon ? ' · Micromoon' : ''}
                  {' — '}{formatDate(namedMoons.latest.date)} ({relativeDays(selected, namedMoons.latest.date)})
                </strong>
                <span className="moon-named-detail">
                  Next: {namedMoons.next.name}
                  {namedMoons.next.isSupermoon ? ' · Supermoon' : namedMoons.next.isMicromoon ? ' · Micromoon' : ''}
                  {' — '}{formatDate(namedMoons.next.date)} ({relativeDays(selected, namedMoons.next.date)})
                </span>
                <span className="moon-named-meaning">{namedMoons.next.meaning}</span>
              </div>
              <button type="button" className="moon-jump-btn" onClick={() => selectDate(namedMoons.next.date)}>
                View {namedMoons.next.name}
              </button>
            </div>
          ) : null}
          <div className="moon-timeline">
            <button
              type="button"
              className="moon-icon-btn"
              aria-label={playing ? 'Pause time playback' : 'Play through the lunar cycle'}
              aria-pressed={playing}
              onClick={() => {
                setLive(false)
                setPlaying(value => !value)
              }}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <input
              type="range"
              min={0}
              max={SYNODIC_DAYS}
              step={0.02}
              value={Math.min(timelineOffset, SYNODIC_DAYS)}
              aria-label="Timeline: scrub through the lunar cycle"
              onChange={event => {
                if (!selected || !snapshot) return
                const deltaDays = Number(event.target.value) - snapshot.ageDays
                selectDate(new Date(selected.getTime() + deltaDays * 86400000))
              }}
            />
            <span className="moon-timeline-label">
              Day {snapshot ? snapshot.ageDays.toFixed(1) : '—'}
            </span>
          </div>
          <div
            className="moon-cycle-progress"
            role="progressbar"
            aria-label="Progress through the current lunation"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(cycleProgress * 100)}
          >
            <i style={{ width: `${Math.min(100, cycleProgress * 100)}%` }} />
          </div>
          <p className="moon-preview-hint">
            {viewMode === 'telescope'
              ? 'Drag the eyepiece to pan across the surface · pinch or + / − to magnify'
              : appOpen && !panelOpen
                ? 'Tap Explore below to travel through time, or Calendar for the month at a glance.'
                : 'Scrub the timeline or press play — every frame is computed from real astronomy.'}
          </p>
        </div>

        <div className="moon-controls">
          <div className="studio-panel-head">
            <span>{TABS[tabIndex].label}</span>
            <div>
              <button
                type="button"
                className="studio-panel-btn"
                aria-expanded={panelExpanded}
                onClick={() => setPanelExpanded(value => !value)}
              >
                {panelExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}{' '}
                {panelExpanded ? 'Collapse' : 'Expand'}
              </button>
              <button
                type="button"
                className="studio-panel-btn"
                aria-label="Close panel"
                onClick={() => {
                  setPanelOpen(false)
                  setPanelExpanded(false)
                }}
              >
                <X size={15} />
              </button>
            </div>
          </div>
          {panels[tab]}
        </div>
      </div>

      <div className="studio-app-step-nav">
        <button
          type="button"
          disabled={tabIndex <= 0}
          onClick={() => selectTab(TABS[tabIndex - 1].id)}
        >
          <ChevronLeft size={15} /> Back
        </button>
        <span>
          {TABS[tabIndex].label} · {tabIndex + 1}/{TABS.length}
        </span>
        <button
          type="button"
          disabled={tabIndex >= TABS.length - 1}
          onClick={() => selectTab(TABS[tabIndex + 1].id)}
        >
          Next <ChevronRight size={15} />
        </button>
      </div>

      {fullPreviewOpen ? (
        <div className="moon-full-preview" role="dialog" aria-modal="true" aria-label="Full-screen Moon preview">
          <div className="moon-full-toolbar">
            <span>
              {name} · {selected ? formatDateTime(selected) : ''}
              {snapshot ? ` · ${(snapshot.illumination * 100).toFixed(1)}% illuminated` : ''}
            </span>
            <div>
              {viewToggle}
              {playPauseButton('studio-secondary moon-full-play', true)}
              <button type="button" className="studio-secondary" onClick={goNow} aria-label="Reset to the current Moon">
                <RotateCcw size={15} /> Reset
              </button>
              <button type="button" className="studio-secondary" onClick={() => void downloadPng()}>
                <Download size={15} /> PNG
              </button>
              <button
                type="button"
                className="studio-icon-button"
                aria-label="Close full preview"
                autoFocus
                onClick={() => setFullPreviewOpen(false)}
              >
                <X />
              </button>
            </div>
          </div>
          <div className="moon-full-art">
            {renderMoon('moon-canvas moon-canvas-full', false)}
            {telescopeOverlay}
          </div>
          <p>Press Escape to return to the explorer</p>
        </div>
      ) : null}
    </section>
  )
}
