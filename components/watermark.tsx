'use client'

import { useRef, useState } from 'react'
import { ImagePlus, Trash2, Type, X } from 'lucide-react'
import { WatermarkPositioner } from './watermark-positioner'

/**
 * Shared text/image watermark used by the studio tools (2026-12-25).
 * One model everywhere: type (text | image), content, opacity %, centre
 * position x/y as % of the artwork, rotation degrees and uniform scale.
 * The overlay is dragged / resized / rotated directly on the live preview
 * and deleted from its handle, the Delete key, or the controls below.
 * Exports draw the same model onto canvas/SVG, so no handles or guides
 * ever appear in a downloaded file.
 */
export type WatermarkValue = {
  type: 'text' | 'image'
  text: string
  image: string
  opacity: number
  x: number
  y: number
  rotation: number
  scale: number
}

export const defaultWatermark = (patch: Partial<WatermarkValue> = {}): WatermarkValue => ({
  type: 'text', text: '', image: '', opacity: 18, x: 50, y: 50, rotation: -24, scale: 1, ...patch,
})

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
}

export function normalizeWatermark(raw: Partial<WatermarkValue> | undefined, fallback: WatermarkValue): WatermarkValue {
  if (!raw || typeof raw !== 'object') return fallback
  return {
    type: raw.type === 'image' ? 'image' : 'text',
    text: typeof raw.text === 'string' ? raw.text.slice(0, 40) : fallback.text,
    image: typeof raw.image === 'string' && raw.image.startsWith('data:image/') ? raw.image : '',
    opacity: clamp(raw.opacity, 0, 100, fallback.opacity),
    x: clamp(raw.x, 0, 100, fallback.x),
    y: clamp(raw.y, 0, 100, fallback.y),
    rotation: clamp(raw.rotation, -180, 180, fallback.rotation),
    scale: clamp(raw.scale, 0.25, 4, fallback.scale),
  }
}

/** Migrate a legacy draft watermark (plain text + separate opacity). */
export function migrateWatermark(raw: unknown, legacyOpacity: unknown, fallback: WatermarkValue): WatermarkValue {
  if (typeof raw === 'string') return { ...fallback, type: 'text', text: raw.slice(0, 40), opacity: clamp(legacyOpacity, 0, 100, fallback.opacity) }
  return normalizeWatermark(raw as Partial<WatermarkValue> | undefined, fallback)
}

export const hasWatermark = (value: WatermarkValue) =>
  value.type === 'image' ? Boolean(value.image) : Boolean(value.text.trim())

export const clearedWatermark = (value: WatermarkValue): WatermarkValue => ({ ...value, text: '', image: '' })

const escapeXml = (value: string) =>
  value.replace(/[<>&'"]/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[char]!)

/** SVG markup for the watermark centred at x/y % of a width×height region. */
export function watermarkSvgMarkup(
  value: WatermarkValue, width: number, height: number, color: string,
  options: { offsetX?: number; offsetY?: number; textRatio?: number; imageRatio?: number; imageHeightRatio?: number } = {},
) {
  if (!hasWatermark(value)) return ''
  const cx = (options.offsetX || 0) + value.x / 100 * width
  const cy = (options.offsetY || 0) + value.y / 100 * height
  const transform = `translate(${cx} ${cy}) rotate(${value.rotation}) scale(${value.scale})`
  if (value.type === 'image') {
    const w = width * (options.imageRatio ?? 0.34)
    const h = height * (options.imageHeightRatio ?? options.imageRatio ?? 0.34)
    return `<g opacity="${value.opacity / 100}" transform="${transform}"><image x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" href="${escapeXml(value.image)}" preserveAspectRatio="xMidYMid meet"/></g>`
  }
  const fontSize = width * (options.textRatio ?? 0.105)
  return `<g opacity="${value.opacity / 100}" transform="${transform}"><text text-anchor="middle" dominant-baseline="middle" font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="800" letter-spacing="${fontSize * 0.08}" fill="${escapeXml(color)}">${escapeXml(value.text.trim().slice(0, 40))}</text></g>`
}

/** Draw the watermark onto a canvas region (exports; no handles/guides). */
export async function drawWatermarkCanvas(
  ctx: CanvasRenderingContext2D, width: number, height: number, value: WatermarkValue, color: string,
  options: { offsetX?: number; offsetY?: number; textRatio?: number; imageRatio?: number; imageHeightRatio?: number; clip?: boolean } = {},
) {
  if (!hasWatermark(value)) return
  const offsetX = options.offsetX || 0
  const offsetY = options.offsetY || 0
  ctx.save()
  if (options.clip) { ctx.beginPath(); ctx.rect(offsetX, offsetY, width, height); ctx.clip() }
  ctx.globalAlpha = Math.min(1, Math.max(0, value.opacity / 100))
  ctx.translate(offsetX + value.x / 100 * width, offsetY + value.y / 100 * height)
  ctx.rotate(value.rotation * Math.PI / 180)
  ctx.scale(value.scale, value.scale)
  if (value.type === 'image') {
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = value.image
      })
      const boxW = width * (options.imageRatio ?? 0.34)
      const boxH = height * (options.imageHeightRatio ?? options.imageRatio ?? 0.34)
      const fit = Math.min(boxW / image.width, boxH / image.height)
      ctx.drawImage(image, -image.width * fit / 2, -image.height * fit / 2, image.width * fit, image.height * fit)
    } catch { /* an unreadable watermark image is skipped, never blocks export */ }
  } else {
    let fontSize = width * (options.textRatio ?? 0.105)
    ctx.font = `800 ${fontSize}px Arial, sans-serif`
    const measured = ctx.measureText(value.text.trim()).width
    if (measured > width * 0.92) {
      fontSize = fontSize * width * 0.92 / measured
      ctx.font = `800 ${fontSize}px Arial, sans-serif`
    }
    ctx.fillStyle = color
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(value.text.trim().slice(0, 40), 0, 0)
  }
  ctx.restore()
}

export function WatermarkOverlay({ value, onChange, onDelete, interactive = true, ghost = false, size = 'large', color }: {
  value: WatermarkValue
  onChange: (value: WatermarkValue) => void
  onDelete?: () => void
  interactive?: boolean
  /** Canvas/SVG previews already paint the watermark; the overlay is then
   *  only the drag/resize/rotate/delete hit-area, so it is not doubled. */
  ghost?: boolean
  size?: 'large' | 'medium' | 'small'
  color?: string
}) {
  if (!hasWatermark(value)) return null
  const content = value.type === 'image'
    ? <img className={`wm-overlay-image wm-overlay-${size}`} src={value.image} alt="" draggable={false} style={{ opacity: value.opacity / 100, visibility: ghost ? 'hidden' : undefined }} />
    : <span className={`wm-overlay-text wm-overlay-${size}`} style={{ opacity: value.opacity / 100, color, visibility: ghost ? 'hidden' : undefined }}>{value.text.trim()}</span>
  if (!interactive) {
    return <div className="wm-overlay-static" aria-hidden="true" style={{ left: `${value.x}%`, top: `${value.y}%`, transform: `translate(-50%, -50%) rotate(${value.rotation}deg) scale(${value.scale})` }}>{content}</div>
  }
  return <WatermarkPositioner
    x={value.x} y={value.y} rotation={value.rotation}
    scale={{ x: value.scale, y: value.scale }}
    onMove={(x, y) => onChange({ ...value, x, y })}
    onRotate={rotation => onChange({ ...value, rotation })}
    onScale={next => onChange({ ...value, scale: clamp(Math.abs(next.x - value.scale) > 0.001 ? next.x : next.y, 0.25, 4, value.scale) })}
    onDelete={onDelete}
    label="watermark" className="wm-positioner"
  >{content}</WatermarkPositioner>
}

export function WatermarkControls({ value, onChange, note, placeholder = 'e.g. DRAFT' }: {
  value: WatermarkValue
  onChange: (value: WatermarkValue) => void
  note?: string
  placeholder?: string
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const active = hasWatermark(value)
  const loadImage = (file: File) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setError('Choose a PNG, JPG or WebP watermark image.'); return }
    if (file.size > 5 * 1024 * 1024) { setError('That image is over 5 MB. Choose a smaller one.'); return }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') { setError(''); onChange({ ...value, type: 'image', image: reader.result }) }
    }
    reader.onerror = () => setError('The watermark image could not be read. Try another image.')
    reader.readAsDataURL(file)
  }
  return <div className="wm-controls">
    <div className="wm-controls-head"><span>Watermark</span>
      <div className="wm-type-toggle" role="group" aria-label="Watermark type">
        <button type="button" aria-pressed={value.type === 'text'} className={value.type === 'text' ? 'is-active' : ''} onClick={() => onChange({ ...value, type: 'text' })}><Type size={14} /> Text</button>
        <button type="button" aria-pressed={value.type === 'image'} className={value.type === 'image' ? 'is-active' : ''} onClick={() => onChange({ ...value, type: 'image' })}><ImagePlus size={14} /> Image</button>
      </div>
    </div>
    {value.type === 'text'
      ? <label className="wm-field"><span>Watermark text (optional)</span>
          <input value={value.text} maxLength={40} placeholder={placeholder} onChange={event => onChange({ ...value, text: event.target.value })} />
        </label>
      : <div className="wm-field"><span>Watermark image (optional)</span>
          <input ref={fileRef} className="wm-file-input" type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload a watermark image" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) loadImage(file); event.currentTarget.value = '' }} />
          <div className="wm-upload-row">
            {value.image && <img src={value.image} alt="" />}
            <button type="button" className="wm-button" onClick={() => fileRef.current?.click()}><ImagePlus size={15} /> {value.image ? 'Replace image' : 'Upload image'}</button>
            {value.image && <button type="button" className="wm-icon-button" aria-label="Remove watermark image" onClick={() => onChange({ ...value, image: '' })}><X size={15} /></button>}
          </div>
        </div>}
    <label className="wm-field"><span>Opacity · {Math.round(value.opacity)}%</span>
      <input type="range" min="0" max="100" value={value.opacity} disabled={!active} onChange={event => onChange({ ...value, opacity: Number(event.target.value) })} /></label>
    <label className="wm-field"><span>Size · {Math.round(value.scale * 100)}%</span>
      <input type="range" min="25" max="300" value={Math.round(value.scale * 100)} disabled={!active} onChange={event => onChange({ ...value, scale: Number(event.target.value) / 100 })} /></label>
    <label className="wm-field"><span>Rotation · {Math.round(value.rotation)}°</span>
      <input type="range" min="-180" max="180" value={Math.round(value.rotation)} disabled={!active} onChange={event => onChange({ ...value, rotation: Number(event.target.value) })} /></label>
    {active && <button type="button" className="wm-delete" onClick={() => onChange(clearedWatermark(value))}><Trash2 size={15} /> Delete watermark</button>}
    <p className="wm-help">{note || 'Tap the watermark on the live preview to drag, resize, rotate or delete it. It is included in downloads, without the editing handles.'}</p>
    {error && <p className="wm-error" role="alert">{error}</p>}
  </div>
}
