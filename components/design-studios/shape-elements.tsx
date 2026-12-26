'use client'

/**
 * Shared shape elements for the greeting-card studio (Christmas / Ramzan /
 * Eid / New Year) and the Letterhead Maker.
 *
 * One definition drives every surface so a shape looks the same in the
 * editor preview, Full Preview and every export: the card studio draws it
 * on canvas (PNG/JPG/PDF/GIF/live all render through that canvas), the
 * letterhead embeds it in the page SVG (SVG/PNG/PDF/Full Preview) and maps
 * it to a Word preset geometry for DOCX.
 *
 * Geometry lives in a -50..50 box; callers scale that box to the element's
 * width/height, so stretching a circle gives an oval, a square gives a
 * rectangle, and so on.
 */

export type ShapeKind =
  | 'circle' | 'rectangle' | 'rounded' | 'line' | 'triangle' | 'diamond'
  | 'pentagon' | 'hexagon' | 'star' | 'heart' | 'arrow'

export const SHAPE_DEFS: { kind: ShapeKind; label: string }[] = [
  { kind: 'circle', label: 'Circle' },
  { kind: 'rectangle', label: 'Rectangle' },
  { kind: 'rounded', label: 'Rounded rectangle' },
  { kind: 'line', label: 'Line' },
  { kind: 'triangle', label: 'Triangle' },
  { kind: 'diamond', label: 'Diamond' },
  { kind: 'pentagon', label: 'Pentagon' },
  { kind: 'hexagon', label: 'Hexagon' },
  { kind: 'star', label: 'Star' },
  { kind: 'heart', label: 'Heart' },
  { kind: 'arrow', label: 'Arrow' },
]

export const SHAPE_KINDS = SHAPE_DEFS.map(def => def.kind)

export function isShapeKind(value: unknown): value is ShapeKind {
  return typeof value === 'string' && (SHAPE_KINDS as string[]).includes(value)
}

/** A fill/outline colour is a hex colour, or 'none' for transparent. */
export function safeShapeColor(value: unknown, fallback: string): string {
  if (value === 'none') return 'none'
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value : fallback
}

export const SHAPE_COLORS = [
  '#d8b66e', '#b65b4b', '#8f2435', '#153d35', '#0b5b4b', '#0c3044',
  '#27345b', '#4c2b63', '#2563eb', '#e07a3f', '#f2c7b9', '#dce9e4',
  '#ffffff', '#9aa39c', '#17202b', '#111111',
]

function polygonPoints(count: number, radius: number, startAngle = -Math.PI / 2): [number, number][] {
  return Array.from({ length: count }, (_, i) => {
    const angle = startAngle + i * 2 * Math.PI / count
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as [number, number]
  })
}

function starPoints(): [number, number][] {
  return Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + i * Math.PI / 5
    const radius = i % 2 === 0 ? 48 : 20
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as [number, number]
  })
}

const pointsToPath = (points: [number, number][]) =>
  points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ') + ' Z'

/** Path data in the -50..50 box for the polygon/curved shapes. */
export function shapePathD(kind: ShapeKind): string {
  switch (kind) {
    case 'triangle': return 'M0,-46 L46,40 L-46,40 Z'
    case 'diamond': return 'M0,-48 L38,0 L0,48 L-38,0 Z'
    case 'pentagon': return pointsToPath(polygonPoints(5, 47))
    case 'hexagon': return pointsToPath(polygonPoints(6, 47, 0))
    case 'star': return pointsToPath(starPoints())
    case 'heart':
      return 'M0,42 C-38,14 -48,-4 -48,-20 C-48,-36 -36,-46 -22,-46 C-11,-46 -3,-39 0,-30 C3,-39 11,-46 22,-46 C36,-46 48,-36 48,-20 C48,-4 38,14 0,42 Z'
    case 'arrow': return 'M-48,-14 L14,-14 L14,-34 L48,0 L14,34 L14,14 L-48,14 Z'
    case 'line': return 'M-48,0 L48,0'
    default: return ''
  }
}

/**
 * Draw a shape centred on the current canvas origin.
 * `strokeWidth` is in canvas pixels at the element's final size.
 */
export function drawShapeCanvas(
  ctx: CanvasRenderingContext2D,
  kind: ShapeKind,
  w: number,
  h: number,
  fill: string,
  stroke: string,
  strokeWidth: number,
) {
  const hasFill = kind !== 'line' && fill !== 'none'
  const hasStroke = stroke !== 'none' && strokeWidth > 0
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  if (kind === 'circle') {
    ctx.beginPath()
    ctx.ellipse(0, 0, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2)
    if (hasFill) { ctx.fillStyle = fill; ctx.fill() }
    if (hasStroke) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeWidth; ctx.stroke() }
  } else if (kind === 'rectangle' || kind === 'rounded') {
    const r = kind === 'rounded' ? Math.min(w, h) * 0.18 : 0
    ctx.beginPath()
    if (r > 0 && typeof ctx.roundRect === 'function') ctx.roundRect(-w / 2, -h / 2, w, h, r)
    else ctx.rect(-w / 2, -h / 2, w, h)
    if (hasFill) { ctx.fillStyle = fill; ctx.fill() }
    if (hasStroke) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeWidth; ctx.stroke() }
  } else if (kind === 'line') {
    // A line's colour is its outline colour; fall back to the fill colour
    // so a line is never invisible.
    ctx.beginPath()
    ctx.moveTo(-w / 2, 0)
    ctx.lineTo(w / 2, 0)
    ctx.strokeStyle = stroke !== 'none' ? stroke : (fill !== 'none' ? fill : '#111111')
    ctx.lineWidth = Math.max(strokeWidth, Math.min(h, w) * 0.04, 1)
    ctx.stroke()
  } else {
    const path = new Path2D(shapePathD(kind))
    ctx.scale(w / 100, h / 100)
    if (hasFill) { ctx.fillStyle = fill; ctx.fill(path) }
    if (hasStroke) {
      ctx.strokeStyle = stroke
      // Undo the average box scale so the outline keeps its pixel weight.
      ctx.lineWidth = strokeWidth / Math.max(0.01, (w / 100 + h / 100) / 2)
      ctx.stroke(path)
    }
  }
  ctx.restore()
}

/**
 * SVG element for a shape in the -50..50 box. `strokeWidth` is in box
 * units (100 = the full element width), matching the editor preview.
 */
export function shapeSvgElement(kind: ShapeKind, fill: string, stroke: string, strokeWidth: number): string {
  const fillAttr = kind === 'line' || fill === 'none' ? 'none' : fill
  const strokeColor = kind === 'line' && stroke === 'none' ? (fill !== 'none' ? fill : '#111111') : stroke
  const strokeAttr = strokeColor === 'none' || strokeWidth <= 0
    ? 'stroke="none"'
    : `stroke="${strokeColor}" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round"`
  if (kind === 'circle') return `<ellipse cx="0" cy="0" rx="50" ry="50" fill="${fillAttr}" ${strokeAttr}/>`
  if (kind === 'rectangle') return `<rect x="-50" y="-50" width="100" height="100" fill="${fillAttr}" ${strokeAttr}/>`
  if (kind === 'rounded') return `<rect x="-50" y="-50" width="100" height="100" rx="18" fill="${fillAttr}" ${strokeAttr}/>`
  if (kind === 'line') {
    const width = Math.max(strokeWidth, 3)
    return `<path d="${shapePathD(kind)}" fill="none" stroke="${strokeColor}" stroke-width="${width}" stroke-linecap="round"/>`
  }
  return `<path d="${shapePathD(kind)}" fill="${fillAttr}" ${strokeAttr}/>`
}

/** Word (DrawingML) preset geometry name for DOCX export. */
export function shapeWordPreset(kind: ShapeKind): string {
  switch (kind) {
    case 'circle': return 'ellipse'
    case 'rectangle': return 'rect'
    case 'rounded': return 'roundRect'
    case 'line': return 'line'
    case 'triangle': return 'triangle'
    case 'diamond': return 'diamond'
    case 'pentagon': return 'homePlate'
    case 'hexagon': return 'hexagon'
    case 'star': return 'star5'
    case 'heart': return 'heart'
    case 'arrow': return 'rightArrow'
  }
}

/** Visual shape preview used by the picker chips and on-page handles. */
export function ShapeGlyph({ kind, fill, stroke, strokeWidth = 4, opacity = 1, className, style, stretch = false }: {
  kind: ShapeKind
  fill: string
  stroke: string
  strokeWidth?: number
  opacity?: number
  className?: string
  style?: React.CSSProperties
  /** Fill the element box exactly (matching a stretched canvas export). */
  stretch?: boolean
}) {
  const fillAttr = kind === 'line' || fill === 'none' ? 'none' : fill
  const strokeColor = kind === 'line' && stroke === 'none' ? (fill !== 'none' ? fill : '#111111') : stroke
  const common = {
    fill: fillAttr,
    stroke: strokeColor === 'none' || strokeWidth <= 0 ? 'none' : strokeColor,
    strokeWidth: kind === 'line' ? Math.max(strokeWidth, 3) : strokeWidth,
    strokeLinejoin: 'round' as const,
    strokeLinecap: 'round' as const,
  }
  return (
    <svg viewBox="-56 -56 112 112" preserveAspectRatio={stretch ? 'none' : undefined} className={className} style={{ opacity, display: 'block', pointerEvents: 'none', ...style }} aria-hidden="true">
      {kind === 'circle' && <ellipse cx="0" cy="0" rx="50" ry="50" {...common} />}
      {kind === 'rectangle' && <rect x="-50" y="-50" width="100" height="100" {...common} />}
      {kind === 'rounded' && <rect x="-50" y="-50" width="100" height="100" rx="18" {...common} />}
      {kind !== 'circle' && kind !== 'rectangle' && kind !== 'rounded' && <path d={shapePathD(kind)} {...common} />}
    </svg>
  )
}

/** Fill / outline colour chips with a transparent option and custom picker. */
export function ShapeColorChips({ label, value, onChange, colors = SHAPE_COLORS }: {
  label: string
  value: string
  onChange: (color: string) => void
  colors?: string[]
}) {
  return (
    <div>
      <p style={{ margin: '0 0 6px', fontSize: 10, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: '#718078' }}>{label}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <button
          type="button"
          title={`${label}: transparent`}
          aria-label={`${label}: transparent`}
          aria-pressed={value === 'none'}
          onClick={() => onChange('none')}
          style={{
            width: 26, height: 26, borderRadius: 999, cursor: 'pointer', background: '#fff',
            border: value === 'none' ? '2px solid #2563eb' : '1px solid #d6dcd3',
            position: 'relative', overflow: 'hidden', padding: 0,
          }}
        >
          <span style={{ position: 'absolute', left: -4, right: -4, top: '50%', height: 2, background: '#c0392b', transform: 'rotate(-45deg)' }} />
        </button>
        {colors.map(color => (
          <button
            key={color}
            type="button"
            title={`${label}: ${color}`}
            aria-label={`${label}: ${color}`}
            aria-pressed={value === color}
            onClick={() => onChange(color)}
            style={{
              width: 26, height: 26, borderRadius: 999, cursor: 'pointer', background: color, padding: 0,
              border: value === color ? '2px solid #2563eb' : '1px solid rgba(0,0,0,.18)',
              boxShadow: value === color ? '0 0 0 2px #fff inset' : undefined,
            }}
          />
        ))}
        <label
          title={`${label}: custom colour`}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: 26, padding: '2px 8px 2px 3px',
            borderRadius: 999, border: '1px solid #d6dcd3', background: '#fff', cursor: 'pointer',
            fontSize: 10, fontWeight: 600, color: '#68766d',
          }}
        >
          <input
            type="color"
            aria-label={`${label}: custom colour`}
            value={value === 'none' ? '#d8b66e' : value}
            onChange={event => onChange(event.target.value)}
            style={{ width: 22, height: 22, padding: 0, border: 'none', background: 'none', cursor: 'pointer' }}
          />
          Custom
        </label>
      </div>
    </div>
  )
}
