'use client'

/**
 * Shared shape elements for the business-document studios (Receipt,
 * Quotation, Invoice), the QR Code Generator frame strip and the Stamp
 * Generator artwork — the same pack the greeting cards and Letterhead
 * Maker already have (components/design-studios/shape-elements.tsx).
 *
 * One model everywhere: kind, centre x/y as % of the artwork region,
 * rotation, independent width/height scale, fill colour, outline colour
 * and width, and opacity. The base box is a square whose side is
 * `baseRatio` of the region width (18% on documents and stamps, 9% in
 * the QR strip so shapes stay clear of the code), so the editor preview,
 * Full Preview, print and every export draw the identical geometry.
 *
 * Shapes are placed directly on the live preview with the same
 * selection handles as the watermark: tap to select, drag to move
 * (dotted guides snap to centre/middle), corner/edge handles resize,
 * the round handle rotates, and copy/delete handles appear while
 * selected. Handles never appear in downloads or print.
 */

import { useEffect } from 'react'
import { ChevronDown, ChevronUp, Copy, Trash2, X } from 'lucide-react'
import {
  SHAPE_DEFS, ShapeColorChips, ShapeGlyph, drawShapeCanvas, isShapeKind,
  safeShapeColor, shapePathD, shapeSvgElement, type ShapeKind,
} from './design-studios/shape-elements'
import { WatermarkPositioner } from './watermark-positioner'

export type DocShape = {
  id: string
  kind: ShapeKind
  /** Centre, % of the region width/height. */
  x: number
  y: number
  rotation: number
  scaleX: number
  scaleY: number
  /** Hex colour or 'none' (transparent). */
  fill: string
  stroke: string
  /** Outline width in shape-box units (100 = the full base box). */
  strokeWidth: number
  opacity: number
}

export const MAX_DOC_SHAPES = 24

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
}

const makeId = () => globalThis.crypto?.randomUUID?.() ?? `shape-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

/** Validate shapes coming from saved drafts, projects or imports. */
export function sanitizeDocShapes(value: unknown): DocShape[] {
  if (!Array.isArray(value)) return []
  const shapes: DocShape[] = []
  for (const item of value.slice(0, MAX_DOC_SHAPES)) {
    if (!item || typeof item !== 'object' || !isShapeKind((item as DocShape).kind)) continue
    const shape = item as Partial<DocShape>
    shapes.push({
      id: typeof shape.id === 'string' && shape.id ? shape.id.slice(0, 64) : makeId(),
      kind: shape.kind as ShapeKind,
      x: clamp(shape.x, 0, 100, 50),
      y: clamp(shape.y, 0, 100, 50),
      rotation: clamp(shape.rotation, -360, 360, 0),
      scaleX: clamp(shape.scaleX, 0.1, 4, 1),
      scaleY: clamp(shape.scaleY, 0.1, 4, 1),
      fill: safeShapeColor(shape.fill, '#d8b66e'),
      stroke: safeShapeColor(shape.stroke, 'none'),
      strokeWidth: clamp(shape.strokeWidth, 0, 24, 4),
      opacity: clamp(shape.opacity, 0, 1, 1),
    })
  }
  return shapes
}

/** A new shape dropped near the middle, ready to drag (letterhead defaults). */
export function createDocShape(kind: ShapeKind, accent: string, existingCount = 0): DocShape {
  const wide = kind === 'line' || kind === 'arrow' || kind === 'rectangle' || kind === 'rounded'
  const stagger = (existingCount % 3 - 1) * 6
  return {
    id: makeId(), kind,
    x: 50 + stagger, y: 50 + stagger, rotation: 0,
    scaleX: wide ? 1.7 : 1,
    scaleY: kind === 'line' ? 0.35 : wide ? 0.55 : 1,
    fill: accent,
    stroke: kind === 'line' ? accent : 'none',
    strokeWidth: kind === 'line' ? 5 : 4,
    opacity: 1,
  }
}

type RegionOptions = { offsetX?: number; offsetY?: number; baseRatio?: number; clip?: boolean }

/** Draw every shape onto a canvas region (PNG/JPG exports; no handles). */
export function drawDocShapesCanvas(
  ctx: CanvasRenderingContext2D, width: number, height: number,
  shapes: DocShape[], options: RegionOptions = {},
) {
  const offsetX = options.offsetX || 0
  const offsetY = options.offsetY || 0
  const base = width * (options.baseRatio ?? 0.18)
  for (const shape of sanitizeDocShapes(shapes)) {
    ctx.save()
    if (options.clip) { ctx.beginPath(); ctx.rect(offsetX, offsetY, width, height); ctx.clip() }
    ctx.globalAlpha = shape.opacity
    ctx.translate(offsetX + shape.x / 100 * width, offsetY + shape.y / 100 * height)
    ctx.rotate(shape.rotation * Math.PI / 180)
    const w = base * shape.scaleX
    const h = base * shape.scaleY
    drawShapeCanvas(ctx, shape.kind, w, h, shape.fill, shape.stroke, shape.strokeWidth / 100 * base)
    ctx.restore()
  }
}

/** SVG markup for every shape in a width×height region (SVG exports). */
export function docShapesSvgMarkup(
  width: number, height: number, shapes: DocShape[], options: RegionOptions = {},
) {
  const offsetX = options.offsetX || 0
  const offsetY = options.offsetY || 0
  const base = width * (options.baseRatio ?? 0.18)
  return sanitizeDocShapes(shapes).map(shape => {
    const cx = offsetX + shape.x / 100 * width
    const cy = offsetY + shape.y / 100 * height
    const sx = base * shape.scaleX / 100
    const sy = base * shape.scaleY / 100
    return `<g opacity="${shape.opacity}" transform="translate(${cx} ${cy}) rotate(${shape.rotation}) scale(${sx} ${sy})">${shapeSvgElement(shape.kind, shape.fill, shape.stroke, shape.strokeWidth)}</g>`
  }).join('')
}


/** JSX twin of shapeSvgElement, for artwork that is itself an SVG (stamp). */
function shapeSvgNode(kind: ShapeKind, fill: string, stroke: string, strokeWidth: number) {
  const fillAttr = kind === 'line' || fill === 'none' ? 'none' : fill
  const strokeColor = kind === 'line' && stroke === 'none' ? (fill !== 'none' ? fill : '#111111') : stroke
  const common = {
    fill: fillAttr,
    stroke: strokeColor === 'none' || strokeWidth <= 0 ? 'none' : strokeColor,
    strokeWidth: kind === 'line' ? Math.max(strokeWidth, 3) : strokeWidth,
    strokeLinejoin: 'round' as const,
    strokeLinecap: 'round' as const,
  }
  if (kind === 'circle') return <ellipse cx="0" cy="0" rx="50" ry="50" {...common} />
  if (kind === 'rectangle') return <rect x="-50" y="-50" width="100" height="100" {...common} />
  if (kind === 'rounded') return <rect x="-50" y="-50" width="100" height="100" rx="18" {...common} />
  return <path d={shapePathD(kind)} {...common} />
}

/**
 * Shapes as SVG groups inside an existing SVG artwork, so the editor
 * preview, Full Preview and SVG/PNG/PDF exports are the same drawing.
 */
export function DocShapesSvgGroup({ shapes, width, height, offsetX = 0, offsetY = 0, baseRatio = 0.18 }: {
  shapes: DocShape[]
  width: number
  height: number
  offsetX?: number
  offsetY?: number
  baseRatio?: number
}) {
  const base = width * baseRatio
  return <>{sanitizeDocShapes(shapes).map(shape => (
    <g
      key={shape.id} opacity={shape.opacity}
      transform={`translate(${offsetX + shape.x / 100 * width} ${offsetY + shape.y / 100 * height}) rotate(${shape.rotation}) scale(${base * shape.scaleX / 100} ${base * shape.scaleY / 100})`}
    >{shapeSvgNode(shape.kind, shape.fill, shape.stroke, shape.strokeWidth)}</g>
  ))}</>
}

/**
 * The shapes on the artwork. Render as direct children of the artwork
 * container (paper / QR strip / stamp wrap): positions are % of that
 * container, and the container must be a size container so `baseCqw`
 * matches the export base ratio. With `ghost`, the artwork itself
 * already paints the shapes (stamp SVG) and this layer is only the
 * selection hit-area, so nothing is doubled.
 */
export function DocShapeLayer({ shapes, onChange, interactive = true, selectedId, onSelect, baseCqw = 18, ghost = false }: {
  shapes: DocShape[]
  onChange: (shapes: DocShape[]) => void
  interactive?: boolean
  selectedId?: string | null
  onSelect?: (id: string | null) => void
  baseCqw?: number
  ghost?: boolean
}) {
  useEffect(() => {
    if (!interactive || !selectedId || !onSelect) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (!target?.closest?.('.doc-shape-positioner, [data-shape-controls]')) onSelect(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [interactive, selectedId, onSelect])

  if (!shapes.length) return null
  const glyph = (shape: DocShape) => (
    <ShapeGlyph
      kind={shape.kind} fill={shape.fill} stroke={shape.stroke}
      strokeWidth={shape.strokeWidth} opacity={shape.opacity}
      style={{ width: `${baseCqw}cqw`, height: `${baseCqw}cqw`, visibility: ghost ? 'hidden' : undefined }}
    />
  )
  if (!interactive) {
    return <>{shapes.map(shape => (
      <div
        key={shape.id} aria-hidden="true"
        style={{
          position: 'absolute', zIndex: 5, left: `${shape.x}%`, top: `${shape.y}%`,
          transform: `translate(-50%, -50%) rotate(${shape.rotation}deg) scale(${shape.scaleX}, ${shape.scaleY})`,
          pointerEvents: 'none',
        }}
      >{glyph(shape)}</div>
    ))}</>
  }
  const update = (id: string, patch: Partial<DocShape>) =>
    onChange(shapes.map(shape => shape.id === id ? { ...shape, ...patch } : shape))
  const duplicate = (shape: DocShape) => {
    if (shapes.length >= MAX_DOC_SHAPES) return
    const copy = { ...shape, id: makeId(), x: Math.min(94, shape.x + 4), y: Math.min(94, shape.y + 4) }
    onChange([...shapes, copy])
    onSelect?.(copy.id)
  }
  const remove = (id: string) => {
    onChange(shapes.filter(shape => shape.id !== id))
    if (selectedId === id) onSelect?.(null)
  }
  return <>{shapes.map(shape => (
    <WatermarkPositioner
      key={shape.id}
      x={shape.x} y={shape.y} rotation={shape.rotation}
      scale={{ x: shape.scaleX, y: shape.scaleY }}
      onMove={(x, y) => update(shape.id, { x, y })}
      onRotate={rotation => update(shape.id, { rotation })}
      onScale={next => update(shape.id, { scaleX: next.x, scaleY: next.y })}
      onCopy={() => duplicate(shape)}
      onDelete={() => remove(shape.id)}
      label={`${shape.kind} shape`}
      className="wm-positioner doc-shape-positioner"
      selected={selectedId === shape.id}
      onSelect={() => onSelect?.(shape.id)}
    >{glyph(shape)}</WatermarkPositioner>
  ))}</>
}

const pickerButton: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
  gap: 3, minHeight: 58, padding: '7px 2px', borderRadius: 12,
  border: '1px solid #e1e3da', background: '#fff', cursor: 'pointer',
}
const smallButton: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: 34, padding: '5px 10px',
  borderRadius: 8, border: '1px solid #dfe1d9', background: '#fff',
  fontSize: 11, fontWeight: 650, color: '#43534a', cursor: 'pointer',
}

/**
 * Shape picker + selected-shape editor (fill, outline, thickness,
 * opacity, width, height, rotation, layer order, copy, centre, delete).
 * `onChange` is the committing change (history/autosave); dragging on
 * the preview goes through DocShapeLayer's own onChange.
 */
export function DocShapeControls({ shapes, onChange, selectedId, onSelect, accent, help }: {
  shapes: DocShape[]
  onChange: (shapes: DocShape[]) => void
  selectedId: string | null
  onSelect: (id: string | null) => void
  accent: string
  help: string
}) {
  const selected = shapes.find(shape => shape.id === selectedId) ?? null
  const selectedIndex = selected ? shapes.indexOf(selected) : -1
  const update = (id: string, patch: Partial<DocShape>) =>
    onChange(shapes.map(shape => shape.id === id ? { ...shape, ...patch } : shape))
  const add = (kind: ShapeKind) => {
    if (shapes.length >= MAX_DOC_SHAPES) return
    const shape = createDocShape(kind, accent, shapes.length)
    onChange([...shapes, shape])
    onSelect(shape.id)
  }
  const duplicate = (shape: DocShape) => {
    if (shapes.length >= MAX_DOC_SHAPES) return
    const copy = { ...shape, id: makeId(), x: Math.min(94, shape.x + 4), y: Math.min(94, shape.y + 4) }
    onChange([...shapes, copy])
    onSelect(copy.id)
  }
  const remove = (id: string) => {
    onChange(shapes.filter(shape => shape.id !== id))
    if (selectedId === id) onSelect(null)
  }
  const moveLayer = (direction: 1 | -1) => {
    if (!selected) return
    const target = selectedIndex + direction
    if (target < 0 || target >= shapes.length) return
    const next = [...shapes]
    next[selectedIndex] = shapes[target]
    next[target] = selected
    onChange(next)
  }
  return (
    <div data-shape-controls="true" style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 13, fontWeight: 750, color: '#243b59' }}>Shapes</span>
        <small style={{ fontSize: 10, color: '#88928b' }}>Tap to add{shapes.length ? ` · ${shapes.length} placed` : ''}</small>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
        {SHAPE_DEFS.map(def => (
          <button
            key={def.kind} type="button" style={pickerButton}
            title={'Add ' + def.label + ' shape'} aria-label={'Add ' + def.label + ' shape'}
            disabled={shapes.length >= MAX_DOC_SHAPES}
            onClick={() => add(def.kind)}
          >
            <ShapeGlyph kind={def.kind} fill={accent} stroke={def.kind === 'line' ? accent : 'none'} strokeWidth={def.kind === 'line' ? 7 : 4} style={{ width: 28, height: 28 }} />
            <span style={{ fontSize: 8.5, fontWeight: 600, lineHeight: 1.15, color: '#68766d', textAlign: 'center' }}>{def.label.replace(' rectangle', '')}</span>
          </button>
        ))}
      </div>
      <p style={{ margin: 0, fontSize: 11, lineHeight: 1.55, color: '#73818c' }}>{help}</p>
      {shapes.length >= MAX_DOC_SHAPES && (
        <p style={{ margin: 0, fontSize: 11, color: '#a13b2e' }}>Shape limit reached ({MAX_DOC_SHAPES}). Delete one to add another.</p>
      )}
      {shapes.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {shapes.map((shape, index) => (
            <div key={shape.id} style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: 7, borderRadius: 11,
              border: selectedId === shape.id ? '1px solid #b49a66' : '1px solid #e3e4dc',
              background: selectedId === shape.id ? '#f0ebdf' : '#fff',
            }}>
              <button
                type="button" onClick={() => onSelect(shape.id)}
                aria-pressed={selectedId === shape.id}
                style={{ display: 'flex', flex: 1, alignItems: 'center', gap: 8, minWidth: 0, background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', padding: 0 }}
              >
                <ShapeGlyph kind={shape.kind} fill={shape.fill} stroke={shape.stroke} strokeWidth={Math.max(shape.strokeWidth, shape.kind === 'line' ? 7 : 0)} opacity={shape.opacity} style={{ width: 22, height: 22, flexShrink: 0 }} />
                <span style={{ fontSize: 11, fontWeight: 600, color: '#4c5a51', textTransform: 'capitalize' }}>{shape.kind} shape {index + 1}</span>
              </button>
              <button type="button" title="Copy shape" aria-label={'Copy ' + shape.kind + ' shape'} onClick={() => duplicate(shape)} style={{ padding: 7, borderRadius: 8, border: 'none', background: 'none', color: '#829087', cursor: 'pointer' }}><Copy size={13} /></button>
              <button type="button" title="Delete shape" aria-label={'Delete ' + shape.kind + ' shape'} onClick={() => remove(shape.id)} style={{ padding: 7, borderRadius: 8, border: 'none', background: 'none', color: '#a66f68', cursor: 'pointer' }}><Trash2 size={13} /></button>
            </div>
          ))}
          <button
            type="button" style={{ ...smallButton, justifyContent: 'center', color: '#a13b2e' }}
            onClick={() => { onChange([]); onSelect(null) }}
          ><Trash2 size={13} /> Delete all shapes</button>
        </div>
      )}
      {selected && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 12, borderRadius: 12, border: '1px solid #dfe1d9', background: '#fff' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#34483e', textTransform: 'capitalize' }}>Edit {selected.kind} shape</p>
            <button type="button" aria-label="Deselect shape" onClick={() => onSelect(null)} style={{ padding: 6, borderRadius: 8, border: 'none', background: 'none', color: '#88928b', cursor: 'pointer' }}><X size={14} /></button>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {SHAPE_DEFS.map(def => (
              <button
                key={def.kind} type="button" title={def.label}
                aria-label={'Change to ' + def.label + ' shape'} aria-pressed={selected.kind === def.kind}
                onClick={() => update(selected.id, { kind: def.kind })}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', width: 38, height: 38,
                  borderRadius: 9, cursor: 'pointer',
                  background: selected.kind === def.kind ? '#eff6ff' : '#fff',
                  border: selected.kind === def.kind ? '1px solid #2563eb' : '1px solid #e1e3da',
                }}
              >
                <ShapeGlyph kind={def.kind} fill={selected.fill} stroke={selected.stroke !== 'none' ? selected.stroke : def.kind === 'line' ? selected.fill : 'none'} strokeWidth={Math.max(selected.strokeWidth, def.kind === 'line' ? 7 : 0)} style={{ width: 23, height: 23 }} />
              </button>
            ))}
          </div>
          {selected.kind !== 'line' && (
            <ShapeColorChips label="Fill colour" value={selected.fill} onChange={fill => update(selected.id, { fill })} />
          )}
          <ShapeColorChips
            label={selected.kind === 'line' ? 'Line colour' : 'Outline colour'}
            value={selected.stroke}
            onChange={stroke => update(selected.id, { stroke, strokeWidth: stroke === 'none' ? selected.strokeWidth : Math.max(selected.strokeWidth, 3) })}
          />
          <label className="studio-field"><span>{selected.kind === 'line' ? 'Line thickness' : 'Outline width'} · {selected.strokeWidth}</span>
            <input type="range" min="0" max="24" step="1" value={selected.strokeWidth} onChange={event => {
              const strokeWidth = Number(event.target.value)
              update(selected.id, { strokeWidth, stroke: strokeWidth > 0 && selected.stroke === 'none' ? (selected.fill === 'none' ? '#d8b66e' : selected.fill) : selected.stroke })
            }} /></label>
          <label className="studio-field"><span>Opacity · {Math.round(selected.opacity * 100)}%</span>
            <input type="range" min="5" max="100" value={Math.round(selected.opacity * 100)} onChange={event => update(selected.id, { opacity: Number(event.target.value) / 100 })} /></label>
          <label className="studio-field"><span>Width · {Math.round(selected.scaleX * 100)}%</span>
            <input type="range" min="15" max="350" value={Math.round(selected.scaleX * 100)} onChange={event => update(selected.id, { scaleX: Number(event.target.value) / 100 })} /></label>
          <label className="studio-field"><span>Height · {Math.round(selected.scaleY * 100)}%</span>
            <input type="range" min="10" max="350" value={Math.round(selected.scaleY * 100)} onChange={event => update(selected.id, { scaleY: Number(event.target.value) / 100 })} /></label>
          <label className="studio-field"><span>Rotation · {Math.round(selected.rotation)}°</span>
            <input type="range" min="-180" max="180" value={Math.round(selected.rotation)} onChange={event => update(selected.id, { rotation: Number(event.target.value) })} /></label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button type="button" style={smallButton} onClick={() => duplicate(selected)}><Copy size={13} /> Copy</button>
            <button type="button" style={smallButton} onClick={() => update(selected.id, { x: 50 })}>Centre ↔</button>
            <button type="button" style={smallButton} onClick={() => update(selected.id, { y: 50 })}>Middle ↕</button>
            <button type="button" style={smallButton} disabled={selectedIndex >= shapes.length - 1} onClick={() => moveLayer(1)}><ChevronUp size={13} /> Bring forward</button>
            <button type="button" style={smallButton} disabled={selectedIndex <= 0} onClick={() => moveLayer(-1)}><ChevronDown size={13} /> Send backward</button>
            <button type="button" style={{ ...smallButton, color: '#a13b2e' }} onClick={() => remove(selected.id)}><Trash2 size={13} /> Delete</button>
          </div>
        </div>
      )}
    </div>
  )
}
