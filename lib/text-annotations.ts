/**
 * Text annotations shared by the Image/PDF studio tools (owner
 * 2026-12-27): add text with full font controls — family, colour, size,
 * bold/italic/underline, alignment, opacity, outline, background —
 * placed directly on the preview, drag/resize/rotate like shapes.
 * Centre x/y and width/height are % of the frame; font size is % of
 * frame width (cqw in preview, px = size% × width in exports), so the
 * preview, Full Preview and baked download always agree.
 */
export type TextAnnotation = {
  id: string
  text: string
  x: number
  y: number
  w: number
  h: number
  rotation: number
  fontFamily: string
  /** Font size as % of frame width. */
  size: number
  color: string
  bold: boolean
  italic: boolean
  underline: boolean
  align: 'left' | 'center' | 'right'
  opacity: number
  /** Outline (stroke) colour, 'none' = no outline. */
  outline: string
  outlineWidth: number
  /** Background colour behind the text, 'none' = transparent. */
  background: string
  letterSpacing: number
  lineHeight: number
}

export const MAX_TEXTS = 24

export const TEXT_FONTS: { label: string; value: string }[] = [
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Helvetica', value: 'Helvetica, Arial, sans-serif' },
  { label: 'Verdana', value: 'Verdana, Geneva, sans-serif' },
  { label: 'Trebuchet', value: '"Trebuchet MS", Verdana, sans-serif' },
  { label: 'Georgia', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Times', value: '"Times New Roman", Times, serif' },
  { label: 'Courier', value: '"Courier New", Courier, monospace' },
  { label: 'Impact', value: 'Impact, "Arial Black", sans-serif' },
  { label: 'Comic Sans', value: '"Comic Sans MS", "Comic Sans", cursive' },
  { label: 'Urdu / Nastaliq', value: '"Noto Nastaliq Urdu", "Urdu Typesetting", serif' },
]

let textCounter = 0
export function createTextAnnotation(text = 'Your text'): TextAnnotation {
  textCounter += 1
  return {
    id: `text-${Date.now().toString(36)}-${textCounter}`,
    text,
    x: 50, y: 50, w: 80, h: 22, rotation: 0,
    fontFamily: TEXT_FONTS[0].value,
    size: 8,
    color: '#17202b',
    bold: true, italic: false, underline: false,
    align: 'center',
    opacity: 100,
    outline: 'none', outlineWidth: 2,
    background: 'none',
    letterSpacing: 0,
    lineHeight: 1.2,
  }
}

const clamp = (value: number, min: number, max: number, fallback: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

/** Wrap text to a pixel width using the current ctx font. */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean)
    if (!words.length) { lines.push(''); continue }
    let line = words[0]
    for (const word of words.slice(1)) {
      const trial = `${line} ${word}`
      if (ctx.measureText(trial).width <= maxWidth || line === '') line = trial
      else { lines.push(line); line = word }
    }
    lines.push(line)
  }
  return lines
}

/** Draw every text annotation onto a canvas (exports; no handles). */
export function drawTextsCanvas(
  ctx: CanvasRenderingContext2D,
  texts: TextAnnotation[] | undefined,
  width: number,
  height: number,
) {
  if (!texts?.length || width <= 0 || height <= 0) return
  for (const item of texts.slice(0, MAX_TEXTS)) {
    if (!item.text.trim()) continue
    const boxW = clamp(item.w, 4, 200, 70) / 100 * width
    const boxH = clamp(item.h, 3, 200, 16) / 100 * height
    const fontPx = clamp(item.size, 1, 40, 7) / 100 * width
    ctx.save()
    ctx.globalAlpha = clamp(item.opacity, 0, 100, 100) / 100
    ctx.translate(clamp(item.x, -50, 150, 50) / 100 * width, clamp(item.y, -50, 150, 50) / 100 * height)
    ctx.rotate(clamp(item.rotation, -180, 180, 0) * Math.PI / 180)
    if (item.background !== 'none') {
      ctx.fillStyle = item.background
      const pad = fontPx * 0.25
      ctx.beginPath()
      ctx.roundRect(-boxW / 2 - pad, -boxH / 2 - pad / 2, boxW + pad * 2, boxH + pad, fontPx * 0.18)
      ctx.fill()
    }
    ctx.font = `${item.italic ? 'italic ' : ''}${item.bold ? '800' : '400'} ${fontPx}px ${item.fontFamily}`
    try { (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${clamp(item.letterSpacing, -2, 20, 0) / 100 * width}px` } catch { /* older canvas */ }
    ctx.textAlign = item.align
    ctx.textBaseline = 'middle'
    const lines = wrapLines(ctx, item.text, boxW)
    const linePx = fontPx * clamp(item.lineHeight, 0.8, 2.5, 1.2)
    const startY = -((lines.length - 1) * linePx) / 2
    const textX = item.align === 'left' ? -boxW / 2 : item.align === 'right' ? boxW / 2 : 0
    lines.forEach((line, index) => {
      const y = startY + index * linePx
      if (item.outline !== 'none' && item.outlineWidth > 0) {
        ctx.strokeStyle = item.outline
        ctx.lineWidth = clamp(item.outlineWidth, 0, 20, 2) * width / 1000
        ctx.lineJoin = 'round'
        ctx.strokeText(line, textX, y)
      }
      ctx.fillStyle = item.color
      ctx.fillText(line, textX, y)
      if (item.underline && line) {
        const w = ctx.measureText(line).width
        const x0 = item.align === 'left' ? textX : item.align === 'right' ? textX - w : textX - w / 2
        ctx.fillRect(x0, y + fontPx * 0.42, w, Math.max(1, fontPx * 0.06))
      }
    })
    ctx.restore()
  }
}
