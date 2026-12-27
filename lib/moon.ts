/**
 * Moon Phase Explorer — astronomy computations.
 *
 * All ephemeris work is done by the open-source `astronomy-engine` library
 * (MIT License, by Donald Cross — https://github.com/cosinekitty/astronomy),
 * loaded lazily with a dynamic import so it never weighs down any other
 * page of the site. Nothing here runs on a server: every value is computed
 * in the visitor's browser.
 *
 * Conventions used across the tool:
 * - Phase angle `phaseDeg` is the geocentric ecliptic-longitude difference
 *   Moon − Sun: 0° new, 90° first quarter, 180° full, 270° third quarter.
 * - Illumination is the true illuminated fraction of the disc (phase_angle
 *   based), not a cosine approximation of the phase angle.
 * - Distances are centre-to-centre kilometres.
 */

export type AstronomyModule = typeof import('astronomy-engine')

let astronomyPromise: Promise<AstronomyModule> | null = null

/** Lazily load astronomy-engine (code-split chunk, cached after first use). */
export function loadAstronomy(): Promise<AstronomyModule> {
  if (!astronomyPromise) {
    astronomyPromise = import('astronomy-engine').catch(error => {
      astronomyPromise = null
      throw error
    })
  }
  return astronomyPromise
}

export interface MoonLocation {
  latitude: number
  longitude: number
  /** Human label, e.g. a preset city name or "Your location". */
  label: string
}

export interface MoonSnapshot {
  date: Date
  /** Ecliptic longitude difference Moon − Sun, 0–360°. */
  phaseDeg: number
  /** Illuminated fraction of the disc, 0–1. */
  illumination: number
  /** Phase angle Sun–Moon–Earth, degrees (0 = full). */
  phaseAngleDeg: number
  /** Days since the most recent new moon. */
  ageDays: number
  /** Length of the current lunation (new moon to new moon), days. */
  lunationDays: number
  /** Brown Lunation Number of the current lunation. */
  lunationNumber: number
  /** Geocentric distance, km. */
  distanceKm: number
  /** Apparent angular diameter, degrees. */
  angularDiameterDeg: number
  /** Libration in longitude/latitude, degrees (sub-Earth point). */
  librationLon: number
  librationLat: number
  /** Geocentric ecliptic longitude/latitude of the Moon, degrees. */
  eclipticLon: number
  /** Ecliptic longitudes (J2000) of Moon and Sun, for the orbital view. */
  moonEclipticLon: number
  sunEclipticLon: number
  eclipticLat: number
  /** Right ascension (hours) and declination (degrees), of date. */
  raHours: number
  decDeg: number
  /** Visual magnitude (approximate). */
  magnitude: number
  /**
   * Unit vector toward the Sun in the Moon-centred view frame used by the
   * renderer: +Z toward the viewer (Earth), +X to the viewer's right
   * (toward Mare Crisium), +Y up (lunar north). Libration is applied, so
   * the terminator and the visible face agree with each other.
   */
  sunDirection: [number, number, number]
  /** Position angle of the bright limb, degrees east of north (0–360). */
  brightLimbAngle: number
  /** Position angle of the Moon's north pole axis, degrees east of north. */
  axisAngle: number
  /** Next quarter phase after `date`. */
  nextQuarter: { quarter: number; date: Date }
  /** Most recent quarter phase at or before `date`. */
  previousQuarter: { quarter: number; date: Date }
}

export interface PlanetPosition {
  name: string
  /** Heliocentric ecliptic longitude (J2000), degrees. */
  eclipticLon: number
  /** Heliocentric distance, AU. */
  distanceAu: number
}

/** Mercury–Saturn heliocentric positions for the orbital view. */
export function planetPositions(A: AstronomyModule, date: Date): PlanetPosition[] {
  const bodies = [
    ['Mercury', A.Body.Mercury], ['Venus', A.Body.Venus], ['Mars', A.Body.Mars],
    ['Jupiter', A.Body.Jupiter], ['Saturn', A.Body.Saturn],
  ] as const
  return bodies.map(([name, body]) => {
    const vec = A.HelioVector(body, date)
    return { name, eclipticLon: normalizeDeg(A.Ecliptic(vec).elon), distanceAu: Math.hypot(vec.x, vec.y, vec.z) }
  })
}

export interface QuarterEvent {
  quarter: number // 0 new, 1 first, 2 full, 3 third
  date: Date
  distanceKm: number
  /** Full moons only: within 90% of the perigee–apogee range. */
  isSupermoon: boolean
  /** Full moons only: within 10% of the perigee–apogee range (near apogee). */
  isMicromoon: boolean
}

export interface EclipseEvent {
  kind: 'lunar' | 'solar'
  /** penumbral | partial | annular | total */
  eclipseKind: string
  peak: Date
  /** Fraction of the disc obscured at peak, 0–1 (lunar: of the Moon). */
  obscuration: number | null
  /** Solar only: where the eclipse peaks on Earth. */
  latitude: number | null
  longitude: number | null
  /** Lunar only: semi-durations in minutes. */
  sdPenumbralMin: number | null
  sdPartialMin: number | null
  sdTotalMin: number | null
}

export interface RiseSetInfo {
  moonrise: Date | null
  moonset: Date | null
  /** Highest point of the Moon (upper culmination) near the date. */
  culmination: { date: Date; altitudeDeg: number; azimuthDeg: number } | null
  /** Altitude/azimuth of the Moon at the selected instant. */
  altitudeDeg: number
  azimuthDeg: number
  /** Parallactic angle at the selected instant, degrees. */
  parallacticAngleDeg: number
}

const DEG = Math.PI / 180
const AU_KM = 149597870.7
/** Mean Earth–Moon distance, km. */
export const MEAN_DISTANCE_KM = 384400
/** Closest possible perigee / farthest apogee, km (for supermoon scaling). */
const PERIGEE_MIN_KM = 356400
const APOGEE_MAX_KM = 406700

export const PHASE_NAMES = [
  'New Moon',
  'Waxing Crescent',
  'First Quarter',
  'Waxing Gibbous',
  'Full Moon',
  'Waning Gibbous',
  'Third Quarter',
  'Waning Crescent',
] as const

export const QUARTER_NAMES = ['New Moon', 'First Quarter', 'Full Moon', 'Third Quarter'] as const

/** Traditional full-moon names by month (Northern Hemisphere, popular usage). */
export const FULL_MOON_NAMES = [
  'Wolf Moon',
  'Snow Moon',
  'Worm Moon',
  'Pink Moon',
  'Flower Moon',
  'Strawberry Moon',
  'Buck Moon',
  'Sturgeon Moon',
  'Corn Moon',
  'Hunter’s Moon',
  'Beaver Moon',
  'Cold Moon',
] as const

/** Eight-phase name from the phase angle, centred on each named phase. */
export function phaseName(phaseDeg: number): string {
  const index = Math.floor((((phaseDeg % 360) + 360) % 360 + 22.5) / 45) % 8
  return PHASE_NAMES[index]
}

export function isWaxing(phaseDeg: number): boolean {
  return ((phaseDeg % 360) + 360) % 360 < 180
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360
}

/**
 * Brown Lunation Number: lunation 1 began with the new moon of
 * 17 January 1923. Counted exactly by stepping quarter phases from a
 * known anchor is slow for distant dates, so use the mean synodic month
 * from the anchor and round — the accumulated drift over ±200 years is
 * far below half a lunation, so the integer is exact in our range.
 */
export function lunationNumber(newMoonDate: Date): number {
  const anchor = Date.UTC(1923, 0, 17, 2, 41) // BLN 1 new moon
  const synodicMs = 29.530588853 * 86400000
  return Math.round((newMoonDate.getTime() - anchor) / synodicMs) + 1
}

/** Supermoon test: full moon within 90% of the perigee–apogee range. */
export function isSupermoonDistance(distanceKm: number): boolean {
  return distanceKm <= APOGEE_MAX_KM - 0.9 * (APOGEE_MAX_KM - PERIGEE_MIN_KM)
}

export function isMicromoonDistance(distanceKm: number): boolean {
  return distanceKm >= PERIGEE_MIN_KM + 0.9 * (APOGEE_MAX_KM - PERIGEE_MIN_KM)
}

/** What each traditional name refers to (Northern Hemisphere usage). */
export const FULL_MOON_MEANINGS: Record<string, string> = {
  'Wolf Moon': 'Named for wolves heard howling on cold January nights.',
  'Snow Moon': 'Named for the heavy February snowfalls of the northern winter.',
  'Worm Moon': 'Named for earthworms appearing as March soil begins to thaw.',
  'Pink Moon': 'Named for pink wild ground phlox, an early spring flower — the Moon itself is not pink.',
  'Flower Moon': 'Named for the abundant flowers of May.',
  'Strawberry Moon': 'Named for the short strawberry harvest season in June.',
  'Buck Moon': 'Named for new antlers growing on young deer in July.',
  'Sturgeon Moon': 'Named for sturgeon fish once plentiful in August waters.',
  'Corn Moon': 'Named for the corn harvest gathered around September.',
  'Hunter’s Moon': 'The full moon after the Harvest Moon, once used for hunting by moonlight.',
  'Beaver Moon': 'Named for beavers building their winter lodges in November.',
  'Cold Moon': 'Named for the long, cold nights around the December solstice.',
  'Blue Moon': 'The second full moon in one calendar month — it looks the same colour as any full moon.',
}

export interface NamedFullMoon {
  date: Date
  /** Display name: traditional month name, or Blue Moon for a second full moon in a month. */
  name: string
  traditionalName: string
  isBlueMoon: boolean
  isSupermoon: boolean
  isMicromoon: boolean
  distanceKm: number
  meaning: string
}

/**
 * Latest and next named full moons around `around`, computed from the
 * ephemeris (no news feed): traditional month names, Blue Moon when a
 * month gets a second full moon, supermoon/micromoon from true distance.
 * Month is the visitor's local calendar month of the full-moon instant.
 */
export function namedFullMoons(A: AstronomyModule, around: Date): { latest: NamedFullMoon; next: NamedFullMoon } {
  const fulls: Date[] = []
  let mq = A.SearchMoonQuarter(new Date(around.getTime() - 75 * 86400000))
  for (let i = 0; i < 14 && fulls.length < 6; i++) {
    if (mq.quarter === 2) fulls.push(mq.time.date)
    mq = A.NextMoonQuarter(mq)
  }
  const describe = (index: number): NamedFullMoon => {
    const date = fulls[index]
    const traditionalName = FULL_MOON_NAMES[date.getMonth()]
    const prev = fulls[index - 1]
    const isBlueMoon = !!prev && prev.getMonth() === date.getMonth() && prev.getFullYear() === date.getFullYear()
    const distanceKm = A.Libration(date).dist_km
    const name = isBlueMoon ? 'Blue Moon' : traditionalName
    return {
      date, name, traditionalName, isBlueMoon, distanceKm,
      isSupermoon: isSupermoonDistance(distanceKm),
      isMicromoon: isMicromoonDistance(distanceKm),
      meaning: FULL_MOON_MEANINGS[name],
    }
  }
  let nextIndex = fulls.findIndex(d => d.getTime() > around.getTime())
  if (nextIndex < 1) nextIndex = 1
  return { latest: describe(nextIndex - 1), next: describe(nextIndex) }
}

type Vec3 = [number, number, number]

function rotateX(v: Vec3, deg: number): Vec3 {
  const c = Math.cos(deg * DEG)
  const s = Math.sin(deg * DEG)
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c]
}

function rotateY(v: Vec3, deg: number): Vec3 {
  const c = Math.cos(deg * DEG)
  const s = Math.sin(deg * DEG)
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]
}

/**
 * Full snapshot of the Moon at an instant.
 *
 * The Sun direction for rendering is derived from real geometry, not from
 * the phase angle alone: take the geocentric ecliptic coordinates of the
 * Moon and Sun, express the Sun direction in a Moon-centred frame whose
 * +Z points at Earth and whose +Y is ecliptic north, then rotate by the
 * libration angles so the lit limb sits correctly on the visible face.
 * This keeps the terminator tilt (bright-limb position angle) honest —
 * a crescent near the solstices leans the way the real one does.
 */
export function moonSnapshot(A: AstronomyModule, date: Date): MoonSnapshot {
  const phaseDeg = A.MoonPhase(date)
  const illum = A.Illumination(A.Body.Moon, date)
  const lib = A.Libration(date)
  const observer = new A.Observer(0, 0, 0)
  const equator = A.Equator(A.Body.Moon, date, observer, true, true)

  // Previous / next new moon for age + lunation length.
  const prevNew = A.SearchMoonPhase(0, date, -40)
  const nextNew = A.SearchMoonPhase(0, date, 40)
  const ageDays = prevNew ? (date.getTime() - prevNew.date.getTime()) / 86400000 : 0
  const lunationDays =
    prevNew && nextNew ? (nextNew.date.getTime() - prevNew.date.getTime()) / 86400000 : 29.530588853

  // Quarter phases around the date.
  const nextQ = A.SearchMoonQuarter(date)
  let prevQ = { quarter: (nextQ.quarter + 3) % 4, date }
  {
    // Walk back: search from 10 days before the next quarter.
    const probe = new Date(nextQ.time.date.getTime() - 10 * 86400000)
    let mq = A.SearchMoonQuarter(probe)
    while (mq.time.date.getTime() <= date.getTime()) {
      prevQ = { quarter: mq.quarter, date: mq.time.date }
      mq = A.NextMoonQuarter(mq)
    }
  }

  // Sun direction in the view frame.
  const sunEcl = A.Ecliptic(A.GeoVector(A.Body.Sun, date, true))
  // Moon ecliptic coordinates in the same (J2000) frame as the Sun's, so
  // the geometry below is self-consistent; Libration's mlon/mlat are
  // ecliptic-of-date and differ by precession (~0.36° in 2026).
  const moonEcl = A.Ecliptic(A.GeoVector(A.Body.Moon, date, true))
  const moonLon = moonEcl.elon * DEG
  const moonLat = moonEcl.elat * DEG
  const sunLon = sunEcl.elon * DEG
  const sunLat = sunEcl.elat * DEG
  // Moon position unit vector (ecliptic frame) and Sun position unit vector.
  const moonVec: Vec3 = [
    Math.cos(moonLat) * Math.cos(moonLon),
    Math.cos(moonLat) * Math.sin(moonLon),
    Math.sin(moonLat),
  ]
  const sunVec: Vec3 = [
    Math.cos(sunLat) * Math.cos(sunLon),
    Math.cos(sunLat) * Math.sin(sunLon),
    Math.sin(sunLat),
  ]
  // Direction from Moon to Sun (Sun is ~400× farther; direction ≈ sunVec,
  // but subtract the Moon offset for correctness at crescent phases).
  const moonDistAu = lib.dist_km / AU_KM
  const toSun: Vec3 = [
    sunVec[0] * illum.helio_dist - moonVec[0] * moonDistAu,
    sunVec[1] * illum.helio_dist - moonVec[1] * moonDistAu,
    sunVec[2] * illum.helio_dist - moonVec[2] * moonDistAu,
  ]
  // View frame basis in ecliptic coordinates:
  //   Z = toward Earth = -moonVec
  //   Y = ecliptic north projected perpendicular to Z
  //   X = Y × Z  (points toward increasing selenographic longitude,
  //               i.e. the Mare Crisium side, viewer's right)
  const zAxis: Vec3 = [-moonVec[0], -moonVec[1], -moonVec[2]]
  const north: Vec3 = [0, 0, 1]
  const nz = north[0] * zAxis[0] + north[1] * zAxis[1] + north[2] * zAxis[2]
  let yAxis: Vec3 = [north[0] - nz * zAxis[0], north[1] - nz * zAxis[1], north[2] - nz * zAxis[2]]
  const yLen = Math.hypot(yAxis[0], yAxis[1], yAxis[2]) || 1
  yAxis = [yAxis[0] / yLen, yAxis[1] / yLen, yAxis[2] / yLen]
  const xAxis: Vec3 = [
    yAxis[1] * zAxis[2] - yAxis[2] * zAxis[1],
    yAxis[2] * zAxis[0] - yAxis[0] * zAxis[2],
    yAxis[0] * zAxis[1] - yAxis[1] * zAxis[0],
  ]
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  let sunDir: Vec3 = [dot(toSun, xAxis), dot(toSun, yAxis), dot(toSun, zAxis)]
  const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1
  sunDir = [sunDir[0] / sLen, sunDir[1] / sLen, sunDir[2] / sLen]
  // Apply libration: the visible face is rotated by elon/elat relative to
  // the mean face, so rotate the Sun direction the opposite way in the
  // Moon-fixed frame the texture is painted in. Signs verified against
  // the rendered disc (see QA notes in the PR): positive elon shows more
  // of the Crisium (eastern) limb, which is a texture rotation of -elon
  // about Y in view space; the shader receives the inverse for lighting.
  sunDir = rotateY(rotateX(sunDir, lib.elat), -lib.elon)

  // Bright-limb position angle: direction of the Sun projected on the sky,
  // measured east of north. In view space x is east(?) — for a northern
  // observer looking up, east is to the LEFT on the sky, but the disc as
  // drawn here (Crisium right) is the familiar map view; position angle
  // convention: PA = atan2(east component, north component) where the
  // east component is -x in this drawing. Report the astronomical value.
  const brightLimbAngle = normalizeDeg(Math.atan2(-sunDir[0], sunDir[1]) / DEG)
  // Axis position angle: tilt of lunar north pole from celestial north.
  // Approx from libration + ecliptic latitude geometry is overkill; the
  // dominant term is the parallactic-style tilt of the ecliptic, which we
  // get from the Moon's ecliptic longitude and the obliquity.
  const obliquity = 23.4393 * DEG
  const axisAngle = normalizeDeg(
    Math.atan2(Math.sin(obliquity) * Math.cos(moonLon), Math.cos(obliquity)) / DEG,
  )

  return {
    date,
    phaseDeg,
    illumination: illum.phase_fraction,
    phaseAngleDeg: illum.phase_angle,
    ageDays,
    lunationDays,
    lunationNumber: prevNew ? lunationNumber(prevNew.date) : 0,
    distanceKm: lib.dist_km,
    angularDiameterDeg: lib.diam_deg,
    librationLon: lib.elon,
    librationLat: lib.elat,
    eclipticLon: lib.mlon,
    moonEclipticLon: normalizeDeg(moonEcl.elon),
    sunEclipticLon: normalizeDeg(sunEcl.elon),
    eclipticLat: lib.mlat,
    raHours: equator.ra,
    decDeg: equator.dec,
    magnitude: illum.mag,
    sunDirection: sunDir,
    brightLimbAngle,
    axisAngle,
    nextQuarter: { quarter: nextQ.quarter, date: nextQ.time.date },
    previousQuarter: prevQ,
  }
}

/** Quarter phases from `from` for `count` events (supermoon flags included). */
export function quarterEvents(A: AstronomyModule, from: Date, count: number): QuarterEvent[] {
  const events: QuarterEvent[] = []
  let mq = A.SearchMoonQuarter(from)
  for (let i = 0; i < count; i++) {
    const date = mq.time.date
    const distanceKm = A.Libration(date).dist_km
    events.push({
      quarter: mq.quarter,
      date,
      distanceKm,
      isSupermoon: mq.quarter === 2 && isSupermoonDistance(distanceKm),
      isMicromoon: mq.quarter === 2 && isMicromoonDistance(distanceKm),
    })
    mq = A.NextMoonQuarter(mq)
  }
  return events
}

/** Upcoming lunar + solar eclipses merged and sorted, from `from`. */
export function eclipseEvents(A: AstronomyModule, from: Date, each: number): EclipseEvent[] {
  const events: EclipseEvent[] = []
  let lunar = A.SearchLunarEclipse(from)
  for (let i = 0; i < each; i++) {
    events.push({
      kind: 'lunar',
      eclipseKind: String(lunar.kind),
      peak: lunar.peak.date,
      obscuration: lunar.obscuration,
      latitude: null,
      longitude: null,
      sdPenumbralMin: lunar.sd_penum,
      sdPartialMin: lunar.sd_partial,
      sdTotalMin: lunar.sd_total,
    })
    lunar = A.NextLunarEclipse(lunar.peak)
  }
  let solar = A.SearchGlobalSolarEclipse(from)
  for (let i = 0; i < each; i++) {
    events.push({
      kind: 'solar',
      eclipseKind: String(solar.kind),
      peak: solar.peak.date,
      obscuration: solar.obscuration ?? null,
      latitude: solar.latitude ?? null,
      longitude: solar.longitude ?? null,
      sdPenumbralMin: null,
      sdPartialMin: null,
      sdTotalMin: null,
    })
    solar = A.NextGlobalSolarEclipse(solar.peak)
  }
  return events.sort((a, b) => a.peak.getTime() - b.peak.getTime())
}

/**
 * Eclipse nearest to `date` if its peak falls within ±2 days, so the UI
 * can highlight it prominently on the day it occurs. `active` means the
 * selected instant is inside the event window around peak (lunar:
 * penumbral semi-duration; solar: a conservative ±3 hours around the
 * global peak — local circumstances vary by location).
 */
export function eclipseNear(
  A: AstronomyModule,
  date: Date,
): { event: EclipseEvent; active: boolean; hoursFromPeak: number } | null {
  const from = new Date(date.getTime() - 2 * 86400000)
  const candidates = eclipseEvents(A, from, 1)
  let best: EclipseEvent | null = null
  for (const event of candidates) {
    if (!best || Math.abs(event.peak.getTime() - date.getTime()) < Math.abs(best.peak.getTime() - date.getTime())) best = event
  }
  if (!best) return null
  const hoursFromPeak = (date.getTime() - best.peak.getTime()) / 3600000
  if (Math.abs(hoursFromPeak) > 48) return null
  const windowHours = best.kind === 'lunar' ? Math.max((best.sdPenumbralMin ?? 120) / 60, 1) : 3
  return { event: best, active: Math.abs(hoursFromPeak) <= windowHours, hoursFromPeak }
}

/** Altitude of Moon or Sun at an instant for a location (visibility check). */
export function bodyAltitude(A: AstronomyModule, body: 'moon' | 'sun', date: Date, location: MoonLocation): number {
  const observer = new A.Observer(location.latitude, location.longitude, 0)
  const target = body === 'moon' ? A.Body.Moon : A.Body.Sun
  const equator = A.Equator(target, date, observer, true, true)
  return A.Horizon(date, observer, equator.ra, equator.dec, 'normal').altitude
}

/**
 * Moonrise / moonset / culmination for the local day containing `date`
 * at a location, plus the Moon's position at the selected instant.
 * Rise/set are searched from local midnight; a day can legitimately have
 * no moonrise or no moonset (the Moon rises ~50 min later each day).
 */
export function riseSetInfo(A: AstronomyModule, date: Date, location: MoonLocation): RiseSetInfo {
  const observer = new A.Observer(location.latitude, location.longitude, 0)
  const localMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const rise = A.SearchRiseSet(A.Body.Moon, observer, +1, localMidnight, 1.05)
  const set = A.SearchRiseSet(A.Body.Moon, observer, -1, localMidnight, 1.05)
  const culminationEvent = A.SearchHourAngle(A.Body.Moon, observer, 0, localMidnight, +1)
  const culminationDate = culminationEvent.time.date
  const culminationHorizon =
    culminationDate.getTime() - localMidnight.getTime() < 36 * 3600000
      ? A.Horizon(culminationDate, observer, culminationEvent.hor.ra, culminationEvent.hor.dec, 'normal')
      : null

  const equator = A.Equator(A.Body.Moon, date, observer, true, true)
  const horizon = A.Horizon(date, observer, equator.ra, equator.dec, 'normal')

  // Parallactic angle: rotation of the Moon's disc as seen from here.
  const gast = A.SiderealTime(date) // hours
  const hourAngleDeg = normalizeDeg((gast + location.longitude / 15 - equator.ra) * 15 + 180) - 180
  const latRad = location.latitude * DEG
  const decRad = equator.dec * DEG
  const haRad = hourAngleDeg * DEG
  const parallactic =
    Math.atan2(
      Math.sin(haRad),
      Math.tan(latRad) * Math.cos(decRad) - Math.sin(decRad) * Math.cos(haRad),
    ) / DEG

  return {
    moonrise: rise ? rise.date : null,
    moonset: set ? set.date : null,
    culmination: culminationHorizon
      ? {
          date: culminationDate,
          altitudeDeg: culminationHorizon.altitude,
          azimuthDeg: culminationHorizon.azimuth,
        }
      : null,
    altitudeDeg: horizon.altitude,
    azimuthDeg: horizon.azimuth,
    parallacticAngleDeg: parallactic,
  }
}

/** Is the Moon above the horizon at `date` for this location? */
export function moonAltitude(A: AstronomyModule, date: Date, location: MoonLocation): number {
  const observer = new A.Observer(location.latitude, location.longitude, 0)
  const equator = A.Equator(A.Body.Moon, date, observer, true, true)
  return A.Horizon(date, observer, equator.ra, equator.dec, 'normal').altitude
}

/**
 * Next perigee / apogee from `from`, found by sampling distance and
 * refining the extremum. Used for the distance gauge and event list.
 */
export function nextApsides(
  A: AstronomyModule,
  from: Date,
): { perigee: { date: Date; distanceKm: number }; apogee: { date: Date; distanceKm: number } } {
  const dist = (t: number) => A.Libration(new Date(t)).dist_km
  const find = (wantMin: boolean) => {
    const stepMs = 6 * 3600000
    let t = from.getTime()
    let prev = dist(t)
    let prevSlope = 0
    for (let i = 0; i < 160; i++) {
      const next = dist(t + stepMs)
      const slope = next - prev
      if (prevSlope !== 0 && ((wantMin && prevSlope < 0 && slope > 0) || (!wantMin && prevSlope > 0 && slope < 0))) {
        // Golden-section refine around t.
        let lo = t - stepMs
        let hi = t + stepMs
        for (let j = 0; j < 40; j++) {
          const m1 = lo + (hi - lo) * 0.382
          const m2 = lo + (hi - lo) * 0.618
          if (wantMin ? dist(m1) < dist(m2) : dist(m1) > dist(m2)) hi = m2
          else lo = m1
        }
        const mid = (lo + hi) / 2
        return { date: new Date(mid), distanceKm: dist(mid) }
      }
      prevSlope = slope
      prev = next
      t += stepMs
    }
    return { date: new Date(t), distanceKm: dist(t) }
  }
  return { perigee: find(true), apogee: find(false) }
}

/** Preset locations (manual entry + browser geolocation are also offered). */
export const LOCATION_PRESETS: MoonLocation[] = [
  { label: 'Karachi, Pakistan', latitude: 24.8608, longitude: 67.0011 },
  { label: 'Lahore, Pakistan', latitude: 31.5497, longitude: 74.3436 },
  { label: 'Islamabad, Pakistan', latitude: 33.7294, longitude: 73.0931 },
  { label: 'Delhi, India', latitude: 28.6139, longitude: 77.209 },
  { label: 'Dubai, UAE', latitude: 25.2048, longitude: 55.2708 },
  { label: 'Riyadh, Saudi Arabia', latitude: 24.7136, longitude: 46.6753 },
  { label: 'London, UK', latitude: 51.5074, longitude: -0.1278 },
  { label: 'New York, USA', latitude: 40.7128, longitude: -74.006 },
  { label: 'Los Angeles, USA', latitude: 34.0522, longitude: -118.2437 },
  { label: 'Sydney, Australia', latitude: -33.8688, longitude: 151.2093 },
  { label: 'Tokyo, Japan', latitude: 35.6762, longitude: 139.6503 },
  { label: 'Cairo, Egypt', latitude: 30.0444, longitude: 31.2357 },
]
