'use client'

import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { AlignCenter, AlignLeft, AlignRight, Bold, Copy, Italic, RotateCw, Trash2, Type, Underline } from 'lucide-react'
import { ShapeColorChips } from '@/components/design-studios/shape-elements'
import { MAX_TEXTS, TEXT_FONTS, createTextAnnotation, type TextAnnotation } from '@/lib/text-annotations'

export type { TextAnnotation }
type TextChange = (texts: TextAnnotation[], selectedId: string | null) => void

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
  cursor: 'pointer', touchAction: 'none', zIndex: 4, display: 'grid', placeItems: 'center',
})

export function textAnnotationStyle(item: TextAnnotation): CSSProperties {
  return {
    fontFamily: item.fontFamily,
    fontSize: `${item.size}cqw`,
    fontWeight: item.bold ? 800 : 400,
    fontStyle: item.italic ? 'italic' : 'normal',
    textDecoration: item.underline ? 'underline' : 'none',
    textAlign: item.align,
    color: item.color,
    opacity: item.opacity / 100,
    letterSpacing: `${item.letterSpacing}cqw`,
    lineHeight: item.lineHeight,
    background: item.background === 'none' ? undefined : item.background,
    borderRadius: item.background === 'none' ? undefined : '0.18em',
    padding: item.background === 'none' ? undefined : '0.12em 0.25em',
    WebkitTextStroke: item.outline !== 'none' && item.outlineWidth > 0 ? `${item.outlineWidth / 10}cqw ${item.outline}` : undefined,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    display: 'flex', alignItems: 'center',
    justifyContent: item.align === 'left' ? 'flex-start' : item.align === 'right' ? 'flex-end' : 'center',
    width: '100%', height: '100%',
  }
}

export function TextPackOverlay({ texts, selectedId, onChange, interactive = true, ghost = false }: {
  texts: TextAnnotation[]
  selectedId?: string | null
  onChange?: TextChange
  interactive?: boolean
  ghost?: boolean
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<{ id: string; mode: 'move' | 'resize' | 'rotate'; handle?: string; startX: number; startY: number; initial: TextAnnotation; startAngle: number } | null>(null)
  const pendingPatch = useRef<{ id: string; next: Partial<TextAnnotation> } | null>(null)
  const patchFrame = useRef<number | null>(null)

  useEffect(() => {
    if (!interactive || !selectedId || !onChange) return
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest?.('[data-text-pack]')) onChange(texts, null)
    }
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); onChange(texts.filter(item => item.id !== selectedId), null) }
      else if (event.key === 'Escape') onChange(texts, null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onPointerDown); window.removeEventListener('keydown', onKey) }
  }, [interactive, selectedId, texts, onChange])

  if (!texts.length) return null
  const flushPatch = () => {
    if (patchFrame.current !== null) { window.cancelAnimationFrame(patchFrame.current); patchFrame.current = null }
    const pending = pendingPatch.current
    pendingPatch.current = null
    if (pending) onChange?.(texts.map(item => item.id === pending.id ? { ...item, ...pending.next } : item), pending.id)
  }
  const patch = (id: string, next: Partial<TextAnnotation>) => {
    pendingPatch.current = { id, next }
    if (patchFrame.current !== null) return
    patchFrame.current = window.requestAnimationFrame(() => { patchFrame.current = null; flushPatch() })
  }
  const begin = (event: ReactPointerEvent, item: TextAnnotation, mode: 'move' | 'resize' | 'rotate', handle?: string) => {
    if (!interactive || !onChange || gesture.current) return
    event.preventDefault(); event.stopPropagation()
    const frame = rootRef.current?.getBoundingClientRect()
    const centerX = frame ? frame.left + item.x / 100 * frame.width : event.clientX
    const centerY = frame ? frame.top + item.y / 100 * frame.height : event.clientY
    gesture.current = { id: item.id, mode, handle, startX: event.clientX, startY: event.clientY, initial: item, startAngle: Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI }
    onChange(texts, item.id)
    const frameRect = frame
    const move = (pointer: PointerEvent) => {
      const active = gesture.current
      if (!active || pointer.pointerId !== event.pointerId || !frameRect || !frameRect.width || !frameRect.height) return
      const dx = (pointer.clientX - active.startX) / frameRect.width * 100
      const dy = (pointer.clientY - active.startY) / frameRect.height * 100
      const start = active.initial
      if (active.mode === 'move') {
        let x = Math.max(-20, Math.min(120, start.x + dx))
        let y = Math.max(-20, Math.min(120, start.y + dy))
        if (Math.abs(x - 50) < 1.6) x = 50
        if (Math.abs(y - 50) < 1.6) y = 50
        patch(active.id, { x, y })
      } else if (active.mode === 'rotate') {
        const cx = frameRect.left + start.x / 100 * frameRect.width
        const cy = frameRect.top + start.y / 100 * frameRect.height
        const angle = Math.atan2(pointer.clientY - cy, pointer.clientX - cx) * 180 / Math.PI
        let rotation = ((start.rotation + angle - active.startAngle + 540) % 360) - 180
        if (Math.abs(rotation) < 3) rotation = 0
        patch(active.id, { rotation: Math.round(rotation) })
      } else {
        const handleName = active.handle || 'se'
        let { x, y, w, h, size } = start
        if (handleName.includes('e')) { w = Math.max(8, Math.min(160, start.w + dx)); x = start.x + (w - start.w) / 2 }
        if (handleName.includes('w')) { w = Math.max(8, Math.min(160, start.w - dx)); x = start.x - (w - start.w) / 2 }
        if (handleName.includes('s')) { h = Math.max(4, Math.min(160, start.h + dy)); y = start.y + (h - start.h) / 2 }
        if (handleName.includes('n')) { h = Math.max(4, Math.min(160, start.h - dy)); y = start.y - (h - start.h) / 2 }
        // Corner drags scale the font with the box, like design tools.
        if (handleName.length === 2) size = Math.max(1, Math.min(40, start.size * (w / Math.max(1, start.w))))
        patch(active.id, { x, y, w, h, size })
      }
    }
    const end = () => { flushPatch(); gesture.current = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  const copyText = (item: TextAnnotation) => {
    if (!onChange || texts.length >= MAX_TEXTS) return
    const duplicate = { ...item, id: `${item.id}-copy-${Date.now().toString(36)}`, x: Math.min(96, item.x + 4), y: Math.min(96, item.y + 4) }
    onChange([...texts, duplicate], duplicate.id)
  }
  return (
    <div ref={rootRef} data-text-pack="overlay" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 7 }}>
      {texts.map(item => {
        const selected = interactive && selectedId === item.id
        return (
          <div key={item.id} role={interactive ? 'button' : undefined}
            aria-label={interactive ? `Text “${item.text.slice(0, 30)}” — drag to move` : undefined}
            tabIndex={interactive ? 0 : undefined}
            onPointerDown={event => begin(event, item, 'move')}
            onClick={event => event.stopPropagation()}
            style={{
              position: 'absolute', left: `${item.x - item.w / 2}%`, top: `${item.y - item.h / 2}%`,
              width: `${item.w}%`, height: `${item.h}%`,
              transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
              pointerEvents: interactive ? 'auto' : 'none',
              cursor: interactive ? 'move' : undefined, touchAction: interactive ? 'none' : undefined,
              outline: selected ? '1.5px dashed #2563eb' : undefined, outlineOffset: 2,
              visibility: ghost ? 'hidden' : undefined,
            }}>
            <div style={{ ...textAnnotationStyle(item), visibility: ghost ? 'hidden' : undefined }}>{item.text}</div>
            {selected && ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(handle => (
              <button key={handle} type="button" aria-label={`Resize text ${handle}`} className="shape-pack-resize-handle" data-handle={handle}
                style={{ ...handleStyle(handle), visibility: 'visible' }}
                onPointerDown={event => begin(event, item, 'resize', handle)} onClick={event => event.stopPropagation()} />
            ))}
            {selected && <>
              <button type="button" aria-label="Delete text" title="Delete" className="shape-pack-action-handle" style={{ ...roundButtonStyle('calc(50% - 43px)'), visibility: 'visible' }}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => { event.stopPropagation(); onChange?.(texts.filter(entry => entry.id !== item.id), null) }}><Trash2 size={14} /></button>
              <button type="button" aria-label="Drag to rotate text" title="Drag to rotate" className="shape-pack-action-handle" style={{ ...roundButtonStyle('calc(50% - 14px)'), visibility: 'visible' }}
                onPointerDown={event => begin(event, item, 'rotate')} onClick={event => event.stopPropagation()}><RotateCw size={14} /></button>
              <button type="button" aria-label="Copy text" title="Copy" className="shape-pack-action-handle" style={{ ...roundButtonStyle('calc(50% + 15px)'), visibility: 'visible' }}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => { event.stopPropagation(); copyText(item) }}><Copy size={14} /></button>
            </>}
          </div>
        )
      })}
    </div>
  )
}

export function TextPackControls({ texts, selectedId, onChange, note }: {
  texts: TextAnnotation[]
  selectedId: string | null
  onChange: TextChange
  note?: string
}) {
  const selected = texts.find(item => item.id === selectedId) || null
  const patch = (next: Partial<TextAnnotation>) => {
    if (!selected) return
    onChange(texts.map(item => item.id === selected.id ? { ...item, ...next } : item), selected.id)
  }
  const add = () => {
    if (texts.length >= MAX_TEXTS) return
    const item = createTextAnnotation()
    onChange([...texts, item], item.id)
  }
  const toggle = (active: boolean, label: string, icon: React.ReactNode, apply: () => void) => (
    <button type="button" className={`img-chip${active ? ' is-active' : ''}`} aria-pressed={active} aria-label={label} title={label} onClick={apply}>{icon}</button>
  )
  return (
    <div data-text-pack="controls">
      <div className="img-action-row">
        <button type="button" className="img-primary" disabled={texts.length >= MAX_TEXTS} onClick={add}><Type size={15} /> Add text</button>
        {texts.length > 0 && <button type="button" className="img-secondary" onClick={() => { if (window.confirm('Remove all text?')) onChange([], null) }}>Clear all</button>}
      </div>
      <p className="img-note">{texts.length ? `${texts.length} text${texts.length === 1 ? '' : 's'} added — drag on the preview to move, corner handles resize and scale the font, top handle rotates.` : 'Tap Add text — it drops into the centre of the preview, selected and ready to edit, drag, resize or rotate.'}</p>
      {texts.length > 0 && (
        <div className="img-chip-row" role="group" aria-label="Select a text" style={{ marginBottom: 10 }}>
          {texts.map((item, index) => (
            <button key={item.id} type="button" className={`img-chip${item.id === selectedId ? ' is-active' : ''}`} aria-pressed={item.id === selectedId} onClick={() => onChange(texts, item.id)}>
              {index + 1} · {item.text.trim().slice(0, 18) || 'Text'}
            </button>
          ))}
        </div>
      )}
      {selected && <>
        <label className="file-field"><span>Text</span>
          <textarea rows={2} value={selected.text} maxLength={300} aria-label="Text content" onChange={event => patch({ text: event.target.value })} />
        </label>
        <div className="img-field"><span>Font</span>
          <div className="img-chip-row" role="group" aria-label="Font family">
            {TEXT_FONTS.map(font => (
              <button key={font.label} type="button" className={`img-chip${selected.fontFamily === font.value ? ' is-active' : ''}`} aria-pressed={selected.fontFamily === font.value}
                style={{ fontFamily: font.value }} onClick={() => patch({ fontFamily: font.value })}>{font.label}</button>
            ))}
          </div>
        </div>
        <div style={{ display: 'grid', gap: 12, marginBottom: 12 }}>
          <ShapeColorChips label="Text colour" value={selected.color} onChange={color => patch({ color: color === 'none' ? '#17202b' : color })} />
          <ShapeColorChips label="Outline" value={selected.outline} onChange={outline => patch({ outline })} />
          <ShapeColorChips label="Background" value={selected.background} onChange={background => patch({ background })} />
        </div>
        <label className="file-field"><span>Font size · {selected.size.toFixed(1)}</span>
          <input type="range" min="1.5" max="30" step="0.5" value={selected.size} aria-label="Font size" onChange={event => patch({ size: Number(event.target.value) })} /></label>
        <div className="img-field"><span>Style</span>
          <div className="img-chip-row" role="group" aria-label="Text style">
            {toggle(selected.bold, 'Bold', <Bold size={15} />, () => patch({ bold: !selected.bold }))}
            {toggle(selected.italic, 'Italic', <Italic size={15} />, () => patch({ italic: !selected.italic }))}
            {toggle(selected.underline, 'Underline', <Underline size={15} />, () => patch({ underline: !selected.underline }))}
            {toggle(selected.align === 'left', 'Align left', <AlignLeft size={15} />, () => patch({ align: 'left' }))}
            {toggle(selected.align === 'center', 'Align centre', <AlignCenter size={15} />, () => patch({ align: 'center' }))}
            {toggle(selected.align === 'right', 'Align right', <AlignRight size={15} />, () => patch({ align: 'right' }))}
          </div>
        </div>
        <label className="file-field"><span>Opacity · {selected.opacity}%</span>
          <input type="range" min="5" max="100" step="5" value={selected.opacity} aria-label="Text opacity" onChange={event => patch({ opacity: Number(event.target.value) })} /></label>
        <label className="file-field"><span>Outline width · {selected.outlineWidth}</span>
          <input type="range" min="0" max="16" step="1" value={selected.outlineWidth} aria-label="Text outline width" onChange={event => patch({ outlineWidth: Number(event.target.value) })} /></label>
        <label className="file-field"><span>Letter spacing · {selected.letterSpacing.toFixed(1)}</span>
          <input type="range" min="-0.5" max="3" step="0.1" value={selected.letterSpacing} aria-label="Letter spacing" onChange={event => patch({ letterSpacing: Number(event.target.value) })} /></label>
        <label className="file-field"><span>Line height · {selected.lineHeight.toFixed(2)}</span>
          <input type="range" min="0.9" max="2" step="0.05" value={selected.lineHeight} aria-label="Line height" onChange={event => patch({ lineHeight: Number(event.target.value) })} /></label>
        <label className="file-field"><span>Rotation · {Math.round(selected.rotation)}°</span>
          <input type="range" min="-180" max="180" step="1" value={Math.round(selected.rotation)} aria-label="Text rotation" onChange={event => patch({ rotation: Number(event.target.value) })} /></label>
        <div className="img-action-row">
          <button type="button" className="img-secondary" onClick={() => patch({ x: 50, y: 50 })}>Centre</button>
          <button type="button" className="img-secondary" onClick={() => patch({ rotation: 0 })}>Straighten</button>
          <button type="button" className="img-secondary" disabled={texts.length >= MAX_TEXTS}
            onClick={() => { const duplicate = { ...selected, id: `${selected.id}-copy-${Date.now().toString(36)}`, x: Math.min(96, selected.x + 4), y: Math.min(96, selected.y + 4) }; onChange([...texts, duplicate], duplicate.id) }}>Copy</button>
          <button type="button" className="img-secondary" onClick={() => onChange(texts.filter(item => item.id !== selected.id), null)}>Delete</button>
        </div>
      </>}
      <p className="img-note">{note || 'Text is included in the preview, full preview and download exactly as placed — selection handles never export. Adding or editing text after processing updates the result automatically.'}</p>
    </div>
  )
}
