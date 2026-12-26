'use client'

import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { Copy, RotateCw, Trash2 } from 'lucide-react'
import { SHAPE_DEFS, ShapeColorChips, shapePathD, type ShapeKind } from '@/components/design-studios/shape-elements'
import { MAX_SHAPES, createShapeAnnotation, type ShapeAnnotation } from '@/lib/shape-annotations'

/**
 * Shapes pack for the PDF + Image studios: the same 11 shapes as the card
 * makers and Letterhead (circle, rectangle, rounded, line, triangle,
 * diamond, pentagon, hexagon, star, heart, arrow) with fill / outline /
 * outline weight / opacity, placed directly on the live preview —
 * select, drag (dotted centre guides snap), 8-handle resize, rotate,
 * copy, delete. Exports bake the shapes in; handles never export.
 */

export type { ShapeAnnotation }

type ShapeChange = (shapes: ShapeAnnotation[], selectedId: string | null) => void

function ShapeArt({ shape, ghost }: { shape: ShapeAnnotation; ghost?: boolean }) {
  const fill = shape.kind === 'line' || shape.fill === 'none' ? 'none' : shape.fill
  const strokeColor = shape.kind === 'line' && shape.stroke === 'none'
    ? (shape.fill !== 'none' ? shape.fill : '#111111')
    : shape.stroke
  // Outline weight is px per 1000px of frame width; convert to the
  // -56..56 glyph box so preview weight matches the baked export.
  const strokeWidth = shape.weight * 11.2 / Math.max(4, shape.w)
  const common = {
    fill,
    stroke: strokeColor === 'none' || shape.weight <= 0 ? 'none' : strokeColor,
    strokeWidth: shape.kind === 'line' ? Math.max(strokeWidth, 2.5) : strokeWidth,
    strokeLinejoin: 'round' as const,
    strokeLinecap: 'round' as const,
    vectorEffect: 'non-scaling-stroke' as const,
  }
  return (
    <svg
      viewBox="-56 -56 112 112"
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{
        width: '100%', height: '100%', display: 'block', overflow: 'visible',
        opacity: shape.opacity / 100, visibility: ghost ? 'hidden' : undefined, pointerEvents: 'none',
      }}
    >
      {shape.kind === 'circle' && <ellipse cx="0" cy="0" rx="50" ry="50" {...common} />}
      {shape.kind === 'rectangle' && <rect x="-50" y="-50" width="100" height="100" {...common} />}
      {shape.kind === 'rounded' && <rect x="-50" y="-50" width="100" height="100" rx="18" {...common} />}
      {shape.kind !== 'circle' && shape.kind !== 'rectangle' && shape.kind !== 'rounded' && (
        <path d={shapePathD(shape.kind)} {...common} />
      )}
    </svg>
  )
}

// Visual handle styling lives in globals.css (.shape-pack-*-handle) so
// hover/active/focus and the expanded touch target can apply; inline
// styles here only carry positioning.
const handleStyle = (handle: string): CSSProperties => ({
  position: 'absolute', width: 14, height: 14, padding: 0,
  cursor: handle === 'n' || handle === 's' ? 'ns-resize'
    : handle === 'e' || handle === 'w' ? 'ew-resize'
    : handle === 'ne' || handle === 'sw' ? 'nesw-resize' : 'nwse-resize',
  touchAction: 'none', zIndex: 3,
  left: handle.includes('w') ? -8 : handle.includes('e') ? 'calc(100% - 6px)' : 'calc(50% - 7px)',
  top: handle.includes('n') ? -8 : handle.includes('s') ? 'calc(100% - 6px)' : 'calc(50% - 7px)',
})

const roundButtonStyle = (left: string): CSSProperties => ({
  position: 'absolute', top: -36, left, width: 28, height: 28, padding: 5,
  cursor: 'pointer', touchAction: 'none', zIndex: 4,
  display: 'grid', placeItems: 'center',
})

export function ShapePackOverlay({ shapes, selectedId, onChange, interactive = true, ghost = false }: {
  shapes: ShapeAnnotation[]
  selectedId?: string | null
  onChange?: ShapeChange
  interactive?: boolean
  /** Export already paints the shapes (result preview); show handles only. */
  ghost?: boolean
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<{
    id: string; mode: 'move' | 'resize' | 'rotate'; handle?: string
    startX: number; startY: number; initial: ShapeAnnotation; startAngle: number
  } | null>(null)

  useEffect(() => {
    if (!interactive || !selectedId || !onChange) return
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest?.('[data-shape-pack]')) onChange(shapes, null)
    }
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        onChange(shapes.filter(shape => shape.id !== selectedId), null)
      } else if (event.key === 'Escape') onChange(shapes, null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [interactive, selectedId, shapes, onChange])

  if (!shapes.length) return null

  const pendingPatch = useRef<{ id: string; next: Partial<ShapeAnnotation> } | null>(null)
  const patchFrame = useRef<number | null>(null)
  const flushPatch = () => {
    if (patchFrame.current !== null) { window.cancelAnimationFrame(patchFrame.current); patchFrame.current = null }
    const pending = pendingPatch.current
    pendingPatch.current = null
    if (pending) onChange?.(shapes.map(shape => shape.id === pending.id ? { ...shape, ...pending.next } : shape), pending.id)
  }
  // Pointermove can fire far faster than the display refresh; committing
  // every event re-renders the whole (large) studio workspace and the
  // shape trails the finger. Coalesce to one commit per frame, flushed
  // on pointerup so the final position is exact.
  const patch = (id: string, next: Partial<ShapeAnnotation>) => {
    pendingPatch.current = { id, next }
    if (patchFrame.current !== null) return
    patchFrame.current = window.requestAnimationFrame(() => { patchFrame.current = null; flushPatch() })
  }

  const begin = (event: ReactPointerEvent, shape: ShapeAnnotation, mode: 'move' | 'resize' | 'rotate', handle?: string) => {
    if (!interactive || !onChange || gesture.current) return
    event.preventDefault()
    event.stopPropagation()
    const frame = rootRef.current?.getBoundingClientRect()
    const centerX = frame ? frame.left + shape.x / 100 * frame.width : event.clientX
    const centerY = frame ? frame.top + shape.y / 100 * frame.height : event.clientY
    gesture.current = {
      id: shape.id, mode, handle, startX: event.clientX, startY: event.clientY,
      initial: shape, startAngle: Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI,
    }
    onChange(shapes, shape.id)
    const frameRect = rootRef.current?.getBoundingClientRect()
    const move = (pointer: PointerEvent) => {
      const active = gesture.current
      const rect = frameRect
      if (!active || pointer.pointerId !== event.pointerId || !rect || rect.width === 0 || rect.height === 0) return
      const dx = (pointer.clientX - active.startX) / rect.width * 100
      const dy = (pointer.clientY - active.startY) / rect.height * 100
      const start = active.initial
      if (active.mode === 'move') {
        let x = Math.max(-20, Math.min(120, start.x + dx))
        let y = Math.max(-20, Math.min(120, start.y + dy))
        if (Math.abs(x - 50) < 1.6) x = 50
        if (Math.abs(y - 50) < 1.6) y = 50
        patch(active.id, { x, y })
      } else if (active.mode === 'rotate') {
        const cx = rect.left + start.x / 100 * rect.width
        const cy = rect.top + start.y / 100 * rect.height
        const angle = Math.atan2(pointer.clientY - cy, pointer.clientX - cx) * 180 / Math.PI
        let rotation = start.rotation + angle - active.startAngle
        rotation = ((rotation + 540) % 360) - 180
        if (Math.abs(rotation) < 3) rotation = 0
        patch(active.id, { rotation: Math.round(rotation) })
      } else {
        const handleName = active.handle || 'se'
        let { x, y, w, h } = start
        if (handleName.includes('e')) { w = Math.max(4, Math.min(160, start.w + dx)); x = start.x + (w - start.w) / 2 }
        if (handleName.includes('w')) { w = Math.max(4, Math.min(160, start.w - dx)); x = start.x - (w - start.w) / 2 }
        if (handleName.includes('s')) { h = Math.max(3, Math.min(160, start.h + dy)); y = start.y + (h - start.h) / 2 }
        if (handleName.includes('n')) { h = Math.max(3, Math.min(160, start.h - dy)); y = start.y - (h - start.h) / 2 }
        patch(active.id, { x, y, w, h })
      }
    }
    const end = () => {
      flushPatch()
      gesture.current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  const copyShape = (shape: ShapeAnnotation) => {
    if (!onChange || shapes.length >= MAX_SHAPES) return
    const duplicate = {
      ...shape,
      id: `${shape.id}-copy-${Date.now().toString(36)}`,
      x: Math.min(96, shape.x + 4),
      y: Math.min(96, shape.y + 4),
    }
    onChange([...shapes, duplicate], duplicate.id)
  }

  return (
    <div
      ref={rootRef}
      data-shape-pack="overlay"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 6 }}
    >
      {shapes.map(shape => {
        const selected = interactive && selectedId === shape.id
        return (
          <div
            key={shape.id}
            role={interactive ? 'button' : undefined}
            aria-label={interactive ? `${SHAPE_DEFS.find(def => def.kind === shape.kind)?.label || 'Shape'} — drag to move` : undefined}
            tabIndex={interactive ? 0 : undefined}
            onPointerDown={event => begin(event, shape, 'move')}
            onClick={event => event.stopPropagation()}
            style={{
              position: 'absolute',
              left: `${shape.x - shape.w / 2}%`,
              top: `${shape.y - shape.h / 2}%`,
              width: `${shape.w}%`,
              height: `${shape.h}%`,
              transform: shape.rotation ? `rotate(${shape.rotation}deg)` : undefined,
              pointerEvents: interactive ? 'auto' : 'none',
              cursor: interactive ? 'move' : undefined,
              touchAction: interactive ? 'none' : undefined,
              outline: selected ? '1.5px dashed #2563eb' : undefined,
              outlineOffset: 2,
            }}
          >
            <ShapeArt shape={shape} ghost={ghost} />
            {selected && ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(handle => (
              <button
                key={handle}
                type="button"
                aria-label={`Resize shape ${handle}`}
                className="shape-pack-resize-handle" data-handle={handle}
                style={handleStyle(handle)}
                onPointerDown={event => begin(event, shape, 'resize', handle)}
                onClick={event => event.stopPropagation()}
              />
            ))}
            {selected && (
              <>
                <button
                  type="button" aria-label="Delete shape" title="Delete" className="shape-pack-action-handle"
                  style={roundButtonStyle('calc(50% - 43px)')}
                  onPointerDown={event => event.stopPropagation()}
                  onClick={event => { event.stopPropagation(); onChange?.(shapes.filter(item => item.id !== shape.id), null) }}
                ><Trash2 size={14} /></button>
                <button
                  type="button" aria-label="Drag to rotate shape" title="Drag to rotate" className="shape-pack-action-handle"
                  style={roundButtonStyle('calc(50% - 14px)')}
                  onPointerDown={event => begin(event, shape, 'rotate')}
                  onClick={event => event.stopPropagation()}
                ><RotateCw size={14} /></button>
                <button
                  type="button" aria-label="Copy shape" title="Copy" className="shape-pack-action-handle"
                  style={roundButtonStyle('calc(50% + 15px)')}
                  onPointerDown={event => event.stopPropagation()}
                  onClick={event => { event.stopPropagation(); copyShape(shape) }}
                ><Copy size={14} /></button>
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function ShapePackControls({ shapes, selectedId, onChange, frameAspect = 1, note }: {
  shapes: ShapeAnnotation[]
  selectedId: string | null
  onChange: ShapeChange
  frameAspect?: number
  note?: string
}) {
  const selected = shapes.find(shape => shape.id === selectedId) || null
  const add = (kind: ShapeKind) => {
    if (shapes.length >= MAX_SHAPES) return
    const shape = createShapeAnnotation(kind, frameAspect)
    onChange([...shapes, shape], shape.id)
  }
  const patch = (next: Partial<ShapeAnnotation>) => {
    if (!selected) return
    onChange(shapes.map(shape => shape.id === selected.id ? { ...shape, ...next } : shape), selected.id)
  }
  const reorder = (direction: 1 | -1) => {
    if (!selected) return
    const index = shapes.findIndex(shape => shape.id === selected.id)
    const target = index + direction
    if (target < 0 || target >= shapes.length) return
    const next = [...shapes]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    onChange(next, selected.id)
  }
  const scaleTo = (width: number) => {
    if (!selected) return
    const ratio = width / Math.max(1, selected.w)
    patch({ w: width, h: Math.max(3, Math.min(160, selected.h * ratio)) })
  }

  return (
    <div data-shape-pack="controls">
      <div className="img-field">
        <span>Shapes · tap to add</span>
        <div
          role="group" aria-label="Add a shape"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(52px, 1fr))', gap: 6 }}
        >
          {SHAPE_DEFS.map(def => (
            <button
              key={def.kind}
              type="button"
              className="img-chip"
              disabled={shapes.length >= MAX_SHAPES}
              aria-label={`Add ${def.label}`}
              title={`Add ${def.label}`}
              onClick={() => add(def.kind)}
              style={{ display: 'grid', justifyItems: 'center', gap: 2, padding: '7px 2px 5px' }}
            >
              <span style={{ width: 26, height: 26, display: 'block' }}>
                <ShapeArt shape={{ ...createShapeAnnotation(def.kind, 1), w: 28, h: 28, fill: '#d8b66e', stroke: '#17202b', weight: 7 }} />
              </span>
              <small>{def.label.replace(' rectangle', '')}</small>
            </button>
          ))}
        </div>
        <small>
          {shapes.length
            ? `${shapes.length} shape${shapes.length === 1 ? '' : 's'} added — drag on the preview to move, handles resize, top handle rotates, dotted guides snap to centre.`
            : 'Shapes drop into the centre of the preview, selected and ready to drag, resize, rotate, copy or delete.'}
        </small>
      </div>

      {shapes.length > 0 && (
        <div className="img-chip-row" role="group" aria-label="Select a shape" style={{ marginBottom: 10 }}>
          {shapes.map((shape, index) => (
            <button
              key={shape.id}
              type="button"
              className={`img-chip${shape.id === selectedId ? ' is-active' : ''}`}
              aria-pressed={shape.id === selectedId}
              onClick={() => onChange(shapes, shape.id)}
            >
              {index + 1} · {SHAPE_DEFS.find(def => def.kind === shape.kind)?.label || 'Shape'}
            </button>
          ))}
        </div>
      )}

      {selected && (
        <>
          <div style={{ display: 'grid', gap: 12, marginBottom: 12 }}>
            <ShapeColorChips label="Fill" value={selected.fill} onChange={fill => patch({ fill })} />
            <ShapeColorChips label="Outline" value={selected.stroke} onChange={stroke => patch({ stroke })} />
          </div>
          <label className="file-field">
            <span>Outline weight · {selected.weight}</span>
            <input type="range" min="0" max="24" step="1" value={selected.weight} aria-label="Shape outline weight"
              onChange={event => patch({ weight: Number(event.target.value) })} />
          </label>
          <label className="file-field">
            <span>Opacity · {selected.opacity}%</span>
            <input type="range" min="5" max="100" step="5" value={selected.opacity} aria-label="Shape opacity"
              onChange={event => patch({ opacity: Number(event.target.value) })} />
          </label>
          <label className="file-field">
            <span>Size · {Math.round(selected.w)}% wide</span>
            <input type="range" min="4" max="120" step="1" value={Math.round(selected.w)} aria-label="Shape size"
              onChange={event => scaleTo(Number(event.target.value))} />
          </label>
          <label className="file-field">
            <span>Rotation · {Math.round(selected.rotation)}°</span>
            <input type="range" min="-180" max="180" step="1" value={Math.round(selected.rotation)} aria-label="Shape rotation"
              onChange={event => patch({ rotation: Number(event.target.value) })} />
          </label>
          <div className="img-action-row">
            <button type="button" className="img-secondary" onClick={() => patch({ x: 50, y: 50 })}>Centre</button>
            <button type="button" className="img-secondary" onClick={() => patch({ rotation: 0 })}>Straighten</button>
            <button type="button" className="img-secondary" disabled={shapes.length >= MAX_SHAPES}
              onClick={() => {
                const duplicate = { ...selected, id: `${selected.id}-copy-${Date.now().toString(36)}`, x: Math.min(96, selected.x + 4), y: Math.min(96, selected.y + 4) }
                onChange([...shapes, duplicate], duplicate.id)
              }}>Copy</button>
            <button type="button" className="img-secondary"
              onClick={() => onChange(shapes.filter(shape => shape.id !== selected.id), null)}>Delete</button>
          </div>
          <div className="img-action-row">
            <button type="button" className="img-secondary" onClick={() => reorder(1)}>Bring forward</button>
            <button type="button" className="img-secondary" onClick={() => reorder(-1)}>Send backward</button>
          </div>
        </>
      )}

      {shapes.length > 0 && (
        <div className="img-action-row">
          <button
            type="button" className="img-secondary"
            onClick={() => { if (window.confirm('Remove all shapes?')) onChange([], null) }}
          >Clear all shapes</button>
        </div>
      )}
      <p className="img-note">
        {note || 'Shapes are baked into the downloaded file exactly as previewed — selection handles and centre guides never export. Delete key removes the selected shape.'}
      </p>
    </div>
  )
}
