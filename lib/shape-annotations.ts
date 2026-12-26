import { drawShapeCanvas, type ShapeKind } from '@/components/design-studios/shape-elements'

/**
 * Shape annotations shared by the PDF and Image studio tools.
 *
 * One model everywhere (same 11 shapes as the card makers / Letterhead):
 * centre x/y and width/height as % of the preview frame (which always
 * matches the exported page/image proportions), rotation in degrees,
 * fill/outline colours ('none' = transparent), outline weight in px per
 * 1000px of frame width, and opacity %. The editor overlay, Full Preview
 * and every baked export (canvas image, PDF page, favicon, Base64) draw
 * this same model, so handles/guides never appear in a download.
 */
export type ShapeAnnotation = {
  id: string
  kind: ShapeKind
  x: number
  y: number
  w: number
  h: number
  rotation: number
  fill: string
  stroke: string
  weight: number
  opacity: number
}

export const MAX_SHAPES = 24

let shapeCounter = 0

/** A new shape dropped in the centre, sized square for the frame aspect. */
export function createShapeAnnotation(kind: ShapeKind, frameAspect = 1): ShapeAnnotation {
  shapeCounter += 1
  const w = kind === 'line' ? 42 : 28
  const squareH = Math.min(64, Math.max(6, w * Math.max(0.2, Math.min(5, frameAspect || 1))))
  return {
    id: `shape-${Date.now().toString(36)}-${shapeCounter}`,
    kind,
    x: 50,
    y: 50,
    w,
    h: kind === 'line' ? Math.max(6, squareH * 0.28) : squareH,
    rotation: 0,
    fill: kind === 'line' ? 'none' : '#d8b66e',
    stroke: '#17202b',
    weight: 5,
    opacity: 100,
  }
}

const clamp = (value: number, min: number, max: number, fallback: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

/** Draw every shape onto a canvas of width×height (exports; no handles). */
export function drawShapesCanvas(
  ctx: CanvasRenderingContext2D,
  shapes: ShapeAnnotation[] | undefined,
  width: number,
  height: number,
) {
  if (!shapes?.length || width <= 0 || height <= 0) return
  for (const shape of shapes.slice(0, MAX_SHAPES)) {
    const w = clamp(shape.w, 1, 200, 28) / 100 * width
    const h = clamp(shape.h, 1, 200, 28) / 100 * height
    ctx.save()
    ctx.globalAlpha = clamp(shape.opacity, 0, 100, 100) / 100
    ctx.translate(clamp(shape.x, -50, 150, 50) / 100 * width, clamp(shape.y, -50, 150, 50) / 100 * height)
    ctx.rotate(clamp(shape.rotation, -180, 180, 0) * Math.PI / 180)
    drawShapeCanvas(ctx, shape.kind, w, h, shape.fill, shape.stroke, clamp(shape.weight, 0, 40, 5) * width / 1000)
    ctx.restore()
  }
}
