'use client'

import { useState } from 'react'
import { Shapes, Stamp, Type } from 'lucide-react'
import { WatermarkControls, WatermarkOverlay, defaultWatermark, hasWatermark, type WatermarkValue } from '@/components/watermark'
import { ShapePackControls, ShapePackOverlay, type ShapeAnnotation } from '@/components/shape-pack'
import { TextPackControls, TextPackOverlay, type TextAnnotation } from '@/components/text-pack'
import { drawShapesCanvas } from '@/lib/shape-annotations'
import { drawTextsCanvas } from '@/lib/text-annotations'

/**
 * Watermark / Shapes / Text overlay pack for the video tools (owner
 * 2026-12-27): same models and controls as the image tools, live DOM
 * overlay over source/result/compare/full preview, baked into every
 * exported frame. Adding or editing after processing re-encodes only
 * the overlay pass over the finished result — never a re-trim or
 * re-upscale, and never a manual reprocess step for the user.
 */
export type VideoOverlayState = {
  watermark: WatermarkValue
  shapes: ShapeAnnotation[]
  texts: TextAnnotation[]
}

export function useVideoOverlay() {
  const [watermark, setWatermark] = useState<WatermarkValue>(() => defaultWatermark({ opacity: 35 }))
  const [shapes, setShapes] = useState<ShapeAnnotation[]>([])
  const [selectedShape, setSelectedShape] = useState<string | null>(null)
  const [texts, setTexts] = useState<TextAnnotation[]>([])
  const [selectedText, setSelectedText] = useState<string | null>(null)
  const state: VideoOverlayState = { watermark, shapes, texts }
  const active = hasWatermark(watermark) || shapes.length > 0 || texts.length > 0
  const key = JSON.stringify({ w: { ...watermark, image: watermark.image ? `image:${watermark.image.length}` : '' }, shapes, texts })
  return {
    state, active, key,
    watermark, setWatermark,
    shapes, selectedShape,
    changeShapes: (next: ShapeAnnotation[], selected: string | null) => { setShapes(next); setSelectedShape(selected) },
    texts, selectedText,
    changeTexts: (next: TextAnnotation[], selected: string | null) => { setTexts(next); setSelectedText(selected) },
    reset: () => { setShapes([]); setSelectedShape(null); setTexts([]); setSelectedText(null) },
  }
}

export type VideoOverlay = ReturnType<typeof useVideoOverlay>

export const VIDEO_OVERLAY_PANELS = [
  { id: 'watermark', label: 'Watermark', icon: <Stamp size={18} /> },
  { id: 'shapes', label: 'Shapes', icon: <Shapes size={18} /> },
  { id: 'text', label: 'Text', icon: <Type size={18} /> },
]

/** Live overlay layer; handles interactive on source / its own panel. */
export function VideoOverlayLayer({ overlay, panel, showingResult, clipPercent }: {
  overlay: VideoOverlay
  panel: string
  showingResult: boolean
  /** Compare split: overlay clipped to the result side. */
  clipPercent?: number
}) {
  const editing = (panelId: string) => !showingResult || panel === panelId
  const layer = <>
    {hasWatermark(overlay.watermark) && <WatermarkOverlay value={overlay.watermark} onChange={overlay.setWatermark} onDelete={() => overlay.setWatermark({ ...overlay.watermark, text: '', image: '' })} color="#ffffff" interactive={editing('watermark')} />}
    {overlay.shapes.length > 0 && <ShapePackOverlay shapes={overlay.shapes} selectedId={overlay.selectedShape} onChange={overlay.changeShapes} interactive={editing('shapes')} />}
    {overlay.texts.length > 0 && <TextPackOverlay texts={overlay.texts} selectedId={overlay.selectedText} onChange={overlay.changeTexts} interactive={editing('text')} />}
  </>
  if (clipPercent === undefined) return layer
  return <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 0 0 ${clipPercent}%)`, pointerEvents: 'none' }}>{layer}</div>
}

export function VideoOverlayPanelContent({ overlay, panel, frameAspect }: {
  overlay: VideoOverlay
  panel: string
  frameAspect: number
}) {
  if (panel === 'watermark') return <>
    <h3>Watermark</h3>
    <WatermarkControls value={overlay.watermark} onChange={overlay.setWatermark} placeholder="e.g. © Your brand" note="Optional text or image watermark drawn onto every frame. Adding or changing it after processing updates the preview, full preview and download automatically — the video is not re-trimmed or re-enhanced. Drag it on the preview to position it." />
  </>
  if (panel === 'shapes') return <>
    <h3>Shapes</h3>
    <ShapePackControls shapes={overlay.shapes} selectedId={overlay.selectedShape} onChange={overlay.changeShapes} frameAspect={frameAspect} note="Shapes are drawn onto every frame exactly as previewed. Adding or changing them after processing updates the download automatically. Handles and guides never export." />
  </>
  if (panel === 'text') return <>
    <h3>Text</h3>
    <TextPackControls texts={overlay.texts} selectedId={overlay.selectedText} onChange={overlay.changeTexts} note="Text is drawn onto every frame — font, colour, size, bold/italic and rotation. Adding or editing it after processing updates the preview, full preview and download automatically." />
  </>
  return null
}

/** Prepare a synchronous per-frame bake (watermark image preloaded once). */
export async function prepareVideoOverlayBake(state: VideoOverlayState) {
  let watermarkImage: HTMLImageElement | null = null
  if (hasWatermark(state.watermark) && state.watermark.type === 'image' && state.watermark.image) {
    watermarkImage = await new Promise<HTMLImageElement | null>(resolve => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = state.watermark.image
    })
  }
  return (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    const value = state.watermark
    if (hasWatermark(value)) {
      const placements = [{ x: value.x, y: value.y, rotation: value.rotation, scale: value.scale }, ...(value.copies || [])]
      for (const placement of placements) {
        ctx.save()
        ctx.globalAlpha = Math.min(1, Math.max(0, value.opacity / 100))
        ctx.translate(placement.x / 100 * width, placement.y / 100 * height)
        ctx.rotate(placement.rotation * Math.PI / 180)
        ctx.scale(placement.scale, placement.scale)
        if (value.type === 'image') {
          if (watermarkImage) {
            const boxW = width * 0.34
            const boxH = height * 0.34
            const fit = Math.min(boxW / watermarkImage.width, boxH / watermarkImage.height)
            ctx.drawImage(watermarkImage, -watermarkImage.width * fit / 2, -watermarkImage.height * fit / 2, watermarkImage.width * fit, watermarkImage.height * fit)
          }
        } else {
          let fontSize = width * 0.105
          ctx.font = `800 ${fontSize}px Arial, sans-serif`
          const measured = ctx.measureText(value.text.trim()).width
          if (measured > width * 0.92) {
            fontSize = fontSize * width * 0.92 / measured
            ctx.font = `800 ${fontSize}px Arial, sans-serif`
          }
          ctx.fillStyle = '#ffffff'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(value.text.trim().slice(0, 40), 0, 0)
        }
        ctx.restore()
      }
    }
    drawShapesCanvas(ctx, state.shapes, width, height)
    drawTextsCanvas(ctx, state.texts, width, height)
  }
}

/**
 * Overlay-only re-encode: takes the CLEAN processed video (trimmed or
 * enhanced, no overlay baked) and produces the download with the
 * current watermark/shapes/text baked into every frame. Runs
 * automatically when the overlay changes after processing.
 */
export async function encodeVideoOverlay(
  cleanBlob: Blob,
  format: 'mp4' | 'webm',
  state: VideoOverlayState,
  onProgress?: (percent: number) => void,
  registerCancel?: (cancel: () => Promise<void>) => void,
): Promise<Blob> {
  const bake = await prepareVideoOverlayBake(state)
  const { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, Quality, WebMOutputFormat } = await import('mediabunny')
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(cleanBlob) })
  try {
    const audioTrack = await input.getPrimaryAudioTrack()
    const target = new BufferTarget()
    const output = new Output({ format: format === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(), target })
    const conversion = await Conversion.init({
      input,
      output,
      tracks: 'primary',
      copy: false,
      tags: {},
      video: {
        codec: format === 'mp4' ? 'avc' : 'vp8',
        quality: new Quality('high'),
        process: (sample: import('mediabunny').VideoSample) => {
          const canvas = new OffscreenCanvas(sample.displayWidth, sample.displayHeight)
          const ctx = canvas.getContext('2d')
          if (!ctx) throw new Error('Your browser could not draw the overlay onto this video.')
          sample.draw(ctx, 0, 0)
          bake(ctx as unknown as CanvasRenderingContext2D, canvas.width, canvas.height)
          return canvas
        },
      },
      ...(audioTrack
        ? { audio: { codec: format === 'mp4' ? 'aac' as const : 'opus' as const, quality: new Quality('high') } }
        : { audio: { discard: true } }),
    })
    if (!conversion.isValid) throw new Error('This browser could not add the overlay to the processed video. The clean result is still available.')
    registerCancel?.(() => conversion.cancel())
    conversion.onProgress = value => onProgress?.(Math.min(99, Math.floor(value * 100)))
    await conversion.execute()
    if (!target.buffer) throw new Error('The overlay export produced no video file. Please try again.')
    return new Blob([target.buffer], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' })
  } finally {
    input.dispose()
  }
}
