'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { Check, Clipboard, Download, FileArchive, FileText, ImagePlus, Redo2, RotateCcw, RotateCw, Shapes, SlidersHorizontal, Stamp, Type, Undo2, Upload, X } from 'lucide-react'
import type { Tool } from '@/lib/tools'
import { socialImagePresets } from '@/lib/image-presets'
import { BrandedFilePicker, formatFileSize } from '@/components/branded-file-picker'
import { WatermarkPositioner } from '@/components/watermark-positioner'
import { WatermarkControls, WatermarkOverlay, defaultWatermark, hasWatermark, type WatermarkValue } from '@/components/watermark'
import { ChipGroup, FullPreviewButton, FullPreviewFrame, ImageFullPreview, ImageStudioShell, StudioFrame } from '@/components/image-studio-shell'
import { ShapePackControls, ShapePackOverlay, type ShapeAnnotation } from '@/components/shape-pack'
import { TextPackControls, TextPackOverlay, type TextAnnotation } from '@/components/text-pack'
import { runBgRemoval, type BgRemovalMode } from '@/components/bg-remover-worker-client'
import { useProgressAutoScroll } from '@/components/progress-auto-scroll'
import { addPdfPageNumbers, applyShapesToPdf, applyStudioWatermarkToPdf, applyTextsToPdf, canEncode, compressPdf, countPdfPages, imageDimensions, imagesToPdf, inspectPdf, makeFavicons, renderPdfPagePreview, mergePdfs, pdfToJpg, processImage, rotatePdf, sniffImageType, splitPdf, zipOutputs, type ImageOperationOptions, type LocalOutput, type PdfPagePreview, type ProgressUpdate } from '@/lib/browser-file-processing'

const PDF_ACCEPT = '.pdf,application/pdf'
const IMAGE_ACCEPT = '.jpg,.jpeg,.png,.webp,.avif,image/jpeg,image/png,image/webp,image/avif'
const PAGE_TOOLS = new Set(['split-pdf', 'pdf-to-jpg', 'rotate-pdf', 'add-page-numbers', 'pdf-watermark'])
const MULTI_TOOLS = new Set(['merge-pdf', 'jpg-to-pdf', 'image-compressor', 'image-converter', 'background-remover'])
const PDF_STUDIO_SLUGS = new Set(['merge-pdf', 'split-pdf', 'compress-pdf', 'jpg-to-pdf', 'pdf-to-jpg', 'rotate-pdf', 'add-page-numbers', 'pdf-watermark'])
const IMAGE_STUDIO_SLUGS = new Set(['background-remover', 'favicon-generator', 'image-compressor', 'image-converter', 'image-cropper', 'image-resizer', 'image-to-base64', 'social-media-resizer'])
const FAVICON_SIZE_OPTIONS = [16, 32, 48, 64, 128, 180, 192, 512]
const FORMAT_NAMES: Record<string, string> = { original: 'Keep original', jpeg: 'JPG', png: 'PNG', webp: 'WebP', avif: 'AVIF' }
const MIME_TYPES: Record<string, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif' }
const fileKey = (file: File) => `${file.name}-${file.size}-${file.lastModified}`
const numberRange = (text: string, max: number) => {
  const values = new Set<number>()
  for (const part of text.split(',')) {
    const range = part.trim().match(/^(\d+)\s*-\s*(\d+)$/)
    if (range) {
      const start = Math.max(1, Math.min(Number(range[1]), Number(range[2])))
      const end = Math.min(max, Math.max(Number(range[1]), Number(range[2])))
      for (let value = start; value <= end; value += 1) values.add(value)
    } else if (/^\d+$/.test(part.trim())) {
      const page = Number(part.trim())
      if (page >= 1 && page <= max) values.add(page)
    }
  }
  return [...values].sort((a, b) => a - b)
}

function useObjectUrl(blob?: Blob) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) { setUrl(''); return }
    const objectUrl = URL.createObjectURL(blob)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [blob])
  return url
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function OutputCard({ output }: { output: LocalOutput }) {
  const url = useObjectUrl(output.blob)
  const [text, setText] = useState('')
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null)
  useEffect(() => { if (output.kind === 'text') void output.blob.text().then(setText) }, [output])
  return <article className="file-output-card">
    <div className="file-output-heading"><div><strong>{output.name}</strong><span>{formatFileSize(output.blob.size)}</span></div><a className="secondary-button" href={url || undefined} download={output.name} aria-disabled={!url}><Download size={16}/> Download</a></div>
    {output.kind === 'pdf' && url && <iframe className="pdf-result-frame" src={url} title={`Preview of ${output.name}`}/>}
    {output.kind === 'image' && url && <figure className="image-output-figure"><img className="image-result-preview" src={url} alt={`Processed result: ${output.name}`} onLoad={event => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}/>{dimensions && <figcaption>{dimensions.width} × {dimensions.height} px · {formatFileSize(output.blob.size)}</figcaption>}</figure>}
    {output.kind === 'text' && <pre className="base64-result">{text}</pre>}
  </article>
}

function PageGrid({ pages, selected, onToggle, rotations, onRotate, showSelection = true }: { pages: PdfPagePreview[]; selected: number[]; onToggle: (page: number) => void; rotations?: Record<number, number>; onRotate?: (page: number, direction: number) => void; showSelection?: boolean }) {
  return <div className="pdf-page-grid" aria-label="PDF pages">{pages.map(item => <article className={`pdf-page-card${selected.includes(item.page) ? ' pdf-page-selected' : ''}`} key={item.page}>
    {showSelection ? <label className="pdf-page-choice"><input type="checkbox" checked={selected.includes(item.page)} onChange={() => onToggle(item.page)} aria-label={`Select page ${item.page}`}/><span>Page {item.page}</span></label> : <span className="pdf-page-choice">Page {item.page}</span>}
    <div className="pdf-thumb-frame"><img src={item.src} alt={`Thumbnail of page ${item.page}`} style={{ transform: `rotate(${rotations?.[item.page] || 0}deg)` }}/></div>
    {onRotate && <div className="page-rotate-actions"><button type="button" aria-label={`Rotate page ${item.page} left`} onClick={() => onRotate(item.page, -90)}><RotateCcw size={15}/></button><button type="button" aria-label={`Rotate page ${item.page} right`} onClick={() => onRotate(item.page, 90)}><RotateCw size={15}/></button></div>}
  </article>)}</div>
}

function ResultPanel({ outputs, busy, onZip, zipBusy }: { outputs: LocalOutput[]; busy: boolean; onZip: () => void; zipBusy: boolean }) {
  if (!outputs.length && !busy) return null
  return <section className="file-result-section" aria-live="polite"><div className="file-result-header"><div><span className="eyebrow">PROCESSED LOCALLY</span><h3>Preview your result</h3><p>Review the generated output before downloading.</p></div>{outputs.length > 1 && <button type="button" className="secondary-button" disabled={zipBusy} onClick={onZip}><FileArchive size={16}/>{zipBusy ? 'Preparing ZIP…' : 'Download all as ZIP'}</button>}</div>{busy && <div className="file-skeleton" aria-hidden="true"><span/><span/><span/></div>}{outputs.map(output => <OutputCard key={output.name} output={output}/>)}</section>
}


function StudioOutputCard({ output, disabled = false }: { output: LocalOutput; disabled?: boolean }) {
  const url = useObjectUrl(output.blob)
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null)
  return <article className="img-output-card">
    {output.kind === 'image' && url && !output.name.endsWith('.ico') ? <img src={url} alt="" onLoad={event => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} /> : <span className="pdf-output-icon" aria-hidden="true"><FileText size={22} /></span>}
    <div><strong>{output.name}</strong><span>{dimensions ? `${dimensions.width} × ${dimensions.height} px · ` : ''}{formatFileSize(output.blob.size)}{output.compressionStatus ? ` · ${output.compressionStatus}` : ''}</span></div>
    <a className="img-secondary" href={disabled ? undefined : url || undefined} download={output.name} aria-disabled={!url || disabled}><Download size={15} /> {disabled ? 'Updating…' : 'Download'}</a>
  </article>
}

function FaviconCell({ output }: { output: LocalOutput }) {
  const url = useObjectUrl(output.blob)
  const size = Number(output.name.match(/\d+/)?.[0] || 0)
  const display = output.name.endsWith('.ico') ? 32 : Math.min(64, Math.max(16, size))
  return <div className="img-favicon-cell">
    {url && <img src={url} alt={`${output.name} preview`} width={display} height={display} />}
    <span>{output.name.endsWith('.ico') ? 'ICO · 16–64' : `${size} × ${size}`}</span>
    <span>{formatFileSize(output.blob.size)}</span>
  </div>
}


export type FocalFrame = { x: number; y: number; zoom: number }
const clampFocal = (v: number) => Math.max(0, Math.min(100, v))
/** On-screen focal adjustment (owner 2026-12-27): drag the image itself
 *  up/down/left/right to bring the desired part into the frame, pinch or
 *  use the +/− buttons to zoom, arrows/+/- on keyboard. Sits under the
 *  watermark/shape overlays so their handles keep working. */
function FocalLayer({ frame, onChange, label }: { frame: FocalFrame; onChange: (next: FocalFrame) => void; label: string }) {
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)
  const last = useRef<{ x: number; y: number } | null>(null)
  const frameRef = useRef(frame); frameRef.current = frame
  const apply = (next: FocalFrame) => onChange({ x: clampFocal(next.x), y: clampFocal(next.y), zoom: Math.max(1, Math.min(4, next.zoom)) })
  return <div
    className="img-focal-layer" role="slider" tabIndex={0}
    aria-label={`${label}. Drag to move the image, pinch or press plus and minus to zoom, arrow keys to nudge.`}
    aria-valuetext={`Focus ${Math.round(frame.x)} percent across, ${Math.round(frame.y)} percent down, zoom ${frame.zoom.toFixed(2)} times`}
    onKeyDown={event => {
      const step = event.shiftKey ? 10 : 2
      if (event.key === 'ArrowLeft') { apply({ ...frame, x: frame.x - step }); event.preventDefault() }
      else if (event.key === 'ArrowRight') { apply({ ...frame, x: frame.x + step }); event.preventDefault() }
      else if (event.key === 'ArrowUp') { apply({ ...frame, y: frame.y - step }); event.preventDefault() }
      else if (event.key === 'ArrowDown') { apply({ ...frame, y: frame.y + step }); event.preventDefault() }
      else if (event.key === '+' || event.key === '=') { apply({ ...frame, zoom: frame.zoom * 1.2 }); event.preventDefault() }
      else if (event.key === '-') { apply({ ...frame, zoom: frame.zoom / 1.2 }); event.preventDefault() }
    }}
    onPointerDown={event => {
      if ((event.target as HTMLElement).closest('button')) return
      ;(event.currentTarget as HTMLDivElement).setPointerCapture(event.pointerId)
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      last.current = { x: event.clientX, y: event.clientY }
      if (pointers.current.size === 2) {
        const [a, b] = [...pointers.current.values()]
        pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: frameRef.current.zoom }
      }
      event.preventDefault()
    }}
    onPointerMove={event => {
      if (!pointers.current.has(event.pointerId)) return
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      const rect = (event.currentTarget as HTMLDivElement).getBoundingClientRect()
      if (pointers.current.size === 2 && pinch.current) {
        const [a, b] = [...pointers.current.values()]
        apply({ ...frameRef.current, zoom: pinch.current.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.distance) })
        return
      }
      if (!last.current) return
      const dx = (event.clientX - last.current.x) / Math.max(1, rect.width) * 100
      const dy = (event.clientY - last.current.y) / Math.max(1, rect.height) * 100
      last.current = { x: event.clientX, y: event.clientY }
      // Dragging the image right reveals its left side: focal point moves left.
      apply({ ...frameRef.current, x: frameRef.current.x - dx * 1.6 / frameRef.current.zoom, y: frameRef.current.y - dy * 1.6 / frameRef.current.zoom })
    }}
    onPointerUp={event => { pointers.current.delete(event.pointerId); if (pointers.current.size < 2) pinch.current = null; last.current = null }}
    onPointerCancel={event => { pointers.current.delete(event.pointerId); pinch.current = null; last.current = null }}
    onWheel={event => { if (event.ctrlKey || event.metaKey) { apply({ ...frame, zoom: frame.zoom * (event.deltaY < 0 ? 1.1 : 0.9) }); event.preventDefault() } }}
  >
    <span className="img-focal-hint" aria-hidden="true">Drag image to position · pinch to zoom</span>
    <span className="img-focal-controls">
      <button type="button" aria-label="Zoom out" onClick={() => apply({ ...frame, zoom: frame.zoom / 1.25 })}>−</button>
      <span aria-hidden="true">{Math.round(frame.zoom * 100)}%</span>
      <button type="button" aria-label="Zoom in" onClick={() => apply({ ...frame, zoom: frame.zoom * 1.25 })}>+</button>
      <button type="button" aria-label="Reset position and zoom" onClick={() => apply({ x: 50, y: 50, zoom: 1 })}>Reset</button>
    </span>
  </div>
}

export function BrowserFileWorkspace({ tool }: { tool: Tool }) {
  const slug = tool.route.split('/').filter(Boolean).at(-1) || ''
  const isPdf = tool.category === 'PDF Tools' && slug !== 'jpg-to-pdf'
  const isMulti = MULTI_TOOLS.has(slug)
  const accept = slug === 'jpg-to-pdf' ? '.jpg,.jpeg,.png,image/jpeg,image/png' : isPdf ? PDF_ACCEPT : IMAGE_ACCEPT
  const uploadLabel = slug === 'merge-pdf' ? 'Choose PDF Files' : slug === 'jpg-to-pdf' ? 'Choose Images' : isPdf ? 'Choose PDF File' : 'Choose Image'
  const uploadHelper = slug === 'merge-pdf' ? 'PDF files · up to 100 MB each' : slug === 'jpg-to-pdf' ? 'JPG, JPEG, or PNG · up to 100 MB each' : isPdf ? 'PDF files · up to 100 MB' : 'JPG, PNG, WebP, or AVIF where supported · up to 100 MB'
  const [files, setFiles] = useState<File[]>([])
  const [watermarkFile, setWatermarkFile] = useState<File[]>([])
  const [pageCount, setPageCount] = useState(0)
  const [thumbnails, setThumbnails] = useState<PdfPagePreview[]>([])
  const [selectedPages, setSelectedPages] = useState<number[]>([])
  const [pageRange, setPageRange] = useState('')
  const [rotations, setRotations] = useState<Record<number, number>>({})
  const [dimensions, setDimensions] = useState<Record<string, { width: number; height: number; pages?: number }>>({})
  const [outputs, setOutputs] = useState<LocalOutput[]>([])
  // Clean core result (no watermark/shapes baked in). The downloadable
  // `outputs` are this plus the live overlay layer, re-baked automatically
  // whenever the overlay changes — adding/moving a watermark or shape
  // after processing never needs a re-run (owner 2026-12-27).
  const [cleanOutputs, setCleanOutputs] = useState<LocalOutput[]>([])
  const [decorating, setDecorating] = useState(false)
  const decorateRunRef = useRef(0)
  // Settings changed after a result was produced: the download on offer
  // no longer matches the settings on screen, so the sticky footer must
  // offer to re-run instead of silently downloading the stale file.
  const [outputsStale, setOutputsStale] = useState(false)
  const processedSettings = useRef<Record<string, unknown> | null>(null)
  const [busy, setBusy] = useState(false)
  // True only for an actual process() run (not file reading), so the
  // shell opens the Export progress panel when processing starts.
  const [progressRun, setProgressRun] = useState(false)
  const progressRef = useProgressAutoScroll(progressRun)
  const updateRunRef = useRef(0)
  const outputSettingsKeyRef = useRef('')
  const [progress, setProgress] = useState<number | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [zipBusy, setZipBusy] = useState(false)
  const [quality, setQuality] = useState(0.78)
  const [compression, setCompression] = useState<'low' | 'medium' | 'high'>('medium')
  const [formats, setFormats] = useState<string[]>(['jpeg', 'png', 'webp'])
  const [outputFormat, setOutputFormat] = useState(slug === 'background-remover' ? 'png' : 'webp')
  const [pageSize, setPageSize] = useState<'a4' | 'letter' | 'fit'>('a4')
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait')
  const [margin, setMargin] = useState(10)
  const [scaling, setScaling] = useState<'fit' | 'fill'>('fit')
  const [resolution, setResolution] = useState(2)
  const [pageNumberStart, setPageNumberStart] = useState(1)
  const [numberPosition, setNumberPosition] = useState<'top' | 'bottom'>('bottom')
  const [numberAlign, setNumberAlign] = useState<'left' | 'center' | 'right'>('center')
  const [numberSize, setNumberSize] = useState(12)
  const [numberColor, setNumberColor] = useState('#25364a')
  const [watermarkType, setWatermarkType] = useState<'text' | 'image'>('text')
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL')
  const [watermarkX, setWatermarkX] = useState(50)
  const [watermarkY, setWatermarkY] = useState(50)
  const [watermarkSize, setWatermarkSize] = useState(36)
  const [watermarkColor, setWatermarkColor] = useState('#667085')
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.2)
  const [watermarkRotation, setWatermarkRotation] = useState(-35)
  const [watermarkPosition, setWatermarkPosition] = useState<'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'>('center')
  const [rangeInput, setRangeInput] = useState('100')
  const [compressionTargetMode, setCompressionTargetMode] = useState<'percentage' | 'kilobytes'>('percentage')
  const [compressionReduction, setCompressionReduction] = useState('30')
  const [compressionTargetKb, setCompressionTargetKb] = useState('500')
  const [compressionMaxQuality, setCompressionMaxQuality] = useState(0.95)
  const [resizeWidth, setResizeWidth] = useState(1200)
  const [resizeHeight, setResizeHeight] = useState(800)
  const [keepRatio, setKeepRatio] = useState(true)
  const [resizeMode, setResizeMode] = useState<'dimensions' | 'percentage'>('dimensions')
  const [backgroundMode, setBackgroundMode] = useState<BgRemovalMode | 'solid'>('people')
  const bgAbortRef = useRef<AbortController | null>(null)
  const [backgroundTolerance, setBackgroundTolerance] = useState(45)
  const [backgroundEdge, setBackgroundEdge] = useState(18)
  const [backgroundReplacement, setBackgroundReplacement] = useState('transparent')
  const [backgroundColor, setBackgroundColor] = useState('#ffffff')
  const [jpegBackground, setJpegBackground] = useState('#ffffff')
  const [base64Mode, setBase64Mode] = useState<'encode' | 'decode'>('encode')
  const [base64Input, setBase64Input] = useState('')
  const [copied, setCopied] = useState(false)
  const [faviconTags, setFaviconTags] = useState('')
  const [socialPreset, setSocialPreset] = useState(socialImagePresets[0].id)
  const [socialFit, setSocialFit] = useState<'fit' | 'fill'>('fill')
  const [socialX, setSocialX] = useState(50)
  const [socialY, setSocialY] = useState(50)
  const [cropAspect, setCropAspect] = useState('free')
  const [cropSelected, setCropSelected] = useState(true)
  const [studioPanel, setStudioPanel] = useState('upload')
  const [focusRequest, setFocusRequest] = useState<{ panelId: string; nonce: number; expand?: boolean } | undefined>()
  const focusPanel = (panelId: string, expand?: boolean) => { setStudioPanel(panelId); setFocusRequest({ panelId, nonce: Date.now(), expand }) }
  const [studioWatermark, setStudioWatermark] = useState<WatermarkValue>(() => slug === 'pdf-watermark' ? defaultWatermark({ text: 'CONFIDENTIAL', opacity: 20 }) : defaultWatermark({ opacity: 35 }))
  const [previewPage, setPreviewPage] = useState(1)
  const [sharpPreview, setSharpPreview] = useState<{ key: string; src: string } | null>(null)
  const sharpPreviewCache = useRef(new Map<string, string>())
  const [fullPreviewOpen, setFullPreviewOpen] = useState(false)
  const [previewChoice, setPreviewChoice] = useState<'source' | 'result' | 'compare'>('source')
  const [faviconSizes, setFaviconSizes] = useState<number[]>(FAVICON_SIZE_OPTIONS)
  const [socialBackground, setSocialBackground] = useState('#ffffff')
  const [socialPlatform, setSocialPlatform] = useState(socialImagePresets[0].platform)
  const [base64OutputText, setBase64OutputText] = useState('')
  const [decodedMeta, setDecodedMeta] = useState<{ width: number; height: number } | null>(null)
  const [crop, setCrop] = useState({ x: 0.08, y: 0.08, width: 0.84, height: 0.84 })
  const [shapes, setShapes] = useState<ShapeAnnotation[]>([])
  const [selectedShape, setSelectedShape] = useState<string | null>(null)
  const [texts, setTexts] = useState<TextAnnotation[]>([])
  const [selectedText, setSelectedText] = useState<string | null>(null)
  const [splitMode, setSplitMode] = useState<'separate' | 'combined'>('separate')
  const [pdfImageFormat, setPdfImageFormat] = useState<'jpeg' | 'png'>('jpeg')
  const [numberFormat, setNumberFormat] = useState<'plain' | 'page' | 'of'>('plain')
  const [numberOpacity, setNumberOpacity] = useState(1)
  const [compressGray, setCompressGray] = useState(false)
  const [jpgBackground, setJpgBackground] = useState('#ffffff')
  const [adjust, setAdjust] = useState({ brightness: 100, contrast: 100, saturation: 100, grayscale: 0, blur: 0 })
  const [faviconBackground, setFaviconBackground] = useState('transparent')
  const [faviconPadding, setFaviconPadding] = useState(0)
  const [faviconMask, setFaviconMask] = useState<'none' | 'circle' | 'rounded'>('none')
  const [base64Wrap, setBase64Wrap] = useState(false)
  const [frame, setFrame] = useState<FocalFrame>({ x: 50, y: 50, zoom: 1 })
  const [resizeFit, setResizeFit] = useState<'fill' | 'stretch'>('fill')
  const [compare, setCompare] = useState(50)

  // Undo/redo for every studio tool (owner 2026-12-26): snapshot all
  // user-editable settings/selection (never files, outputs or status),
  // coalescing rapid changes (sliders, drags, typing) over ~600ms.
  const settingsSnapshot = { selectedPages, pageRange, rotations, quality, compression, formats, outputFormat, pageSize, orientation, margin, scaling, resolution, pageNumberStart, numberPosition, numberAlign, numberSize, numberColor, numberFormat, numberOpacity, watermarkType, watermarkText, watermarkX, watermarkY, watermarkSize, watermarkColor, watermarkOpacity, watermarkRotation, watermarkPosition, rangeInput, compressionTargetMode, compressionReduction, compressionTargetKb, compressionMaxQuality, resizeWidth, resizeHeight, keepRatio, resizeMode, backgroundMode, backgroundTolerance, backgroundEdge, backgroundReplacement, backgroundColor, jpegBackground, base64Mode, base64Input, base64Wrap, socialPreset, socialPlatform, socialFit, socialX, socialY, socialBackground, cropAspect, crop, studioWatermark, shapes, selectedShape, texts, selectedText, faviconSizes, faviconBackground, faviconPadding, faviconMask, splitMode, pdfImageFormat, compressGray, jpgBackground, adjust, frame, resizeFit }
  type SettingsSnapshot = typeof settingsSnapshot
  const [undoPast, setUndoPast] = useState<SettingsSnapshot[]>([])
  const [undoFuture, setUndoFuture] = useState<SettingsSnapshot[]>([])
  const [settingsPending, setSettingsPending] = useState(false)
  const committedSettings = useRef(settingsSnapshot)
  const pendingRestore = useRef<SettingsSnapshot | null>(null)
  const settingsTimer = useRef<number | null>(null)
  useEffect(() => {
    // Mount, a restore, or changing back to the committed settings:
    // nothing new to record.
    if ((Object.keys(committedSettings.current) as (keyof SettingsSnapshot)[]).every(key => Object.is(committedSettings.current[key], settingsSnapshot[key]))) { settingsTimer.current = null; setSettingsPending(false); return }
    const target = pendingRestore.current
    if (target && (Object.keys(target) as (keyof SettingsSnapshot)[]).every(key => Object.is(target[key], settingsSnapshot[key]))) {
      pendingRestore.current = null
      committedSettings.current = settingsSnapshot
      return
    }
    setSettingsPending(true)
    const timer = window.setTimeout(() => {
      const previous = committedSettings.current
      committedSettings.current = settingsSnapshot
      settingsTimer.current = null
      setSettingsPending(false)
      setUndoPast(items => [...items.slice(-49), previous])
      setUndoFuture([])
    }, 600)
    settingsTimer.current = timer
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPages, pageRange, rotations, quality, compression, formats, outputFormat, pageSize, orientation, margin, scaling, resolution, pageNumberStart, numberPosition, numberAlign, numberSize, numberColor, numberFormat, numberOpacity, watermarkType, watermarkText, watermarkX, watermarkY, watermarkSize, watermarkColor, watermarkOpacity, watermarkRotation, watermarkPosition, rangeInput, compressionTargetMode, compressionReduction, compressionTargetKb, compressionMaxQuality, resizeWidth, resizeHeight, keepRatio, resizeMode, backgroundMode, backgroundTolerance, backgroundEdge, backgroundReplacement, backgroundColor, jpegBackground, base64Mode, base64Input, base64Wrap, socialPreset, socialPlatform, socialFit, socialX, socialY, socialBackground, cropAspect, crop, studioWatermark, shapes, selectedShape, texts, selectedText, faviconSizes, faviconBackground, faviconPadding, faviconMask, splitMode, pdfImageFormat, compressGray, jpgBackground, adjust, frame, resizeFit])
  const restoreSettings = (snapshot: SettingsSnapshot) => {
    if (settingsTimer.current) window.clearTimeout(settingsTimer.current)
    settingsTimer.current = null
    setSettingsPending(false)
    pendingRestore.current = snapshot
    committedSettings.current = snapshot
    // Backstop: if the restore changed nothing, the effect above may not
    // run; never let a stale restore swallow the next genuine change.
    window.setTimeout(() => { if (pendingRestore.current === snapshot) pendingRestore.current = null }, 1000)
    setSelectedPages(snapshot.selectedPages)
    setPageRange(snapshot.pageRange)
    setRotations(snapshot.rotations)
    setQuality(snapshot.quality)
    setCompression(snapshot.compression)
    setFormats(snapshot.formats)
    setOutputFormat(snapshot.outputFormat)
    setPageSize(snapshot.pageSize)
    setOrientation(snapshot.orientation)
    setMargin(snapshot.margin)
    setScaling(snapshot.scaling)
    setResolution(snapshot.resolution)
    setPageNumberStart(snapshot.pageNumberStart)
    setNumberPosition(snapshot.numberPosition)
    setNumberAlign(snapshot.numberAlign)
    setNumberSize(snapshot.numberSize)
    setNumberColor(snapshot.numberColor)
    setNumberFormat(snapshot.numberFormat)
    setNumberOpacity(snapshot.numberOpacity)
    setWatermarkType(snapshot.watermarkType)
    setWatermarkText(snapshot.watermarkText)
    setWatermarkX(snapshot.watermarkX)
    setWatermarkY(snapshot.watermarkY)
    setWatermarkSize(snapshot.watermarkSize)
    setWatermarkColor(snapshot.watermarkColor)
    setWatermarkOpacity(snapshot.watermarkOpacity)
    setWatermarkRotation(snapshot.watermarkRotation)
    setWatermarkPosition(snapshot.watermarkPosition)
    setRangeInput(snapshot.rangeInput)
    setCompressionTargetMode(snapshot.compressionTargetMode)
    setCompressionReduction(snapshot.compressionReduction)
    setCompressionTargetKb(snapshot.compressionTargetKb)
    setCompressionMaxQuality(snapshot.compressionMaxQuality)
    setResizeWidth(snapshot.resizeWidth)
    setResizeHeight(snapshot.resizeHeight)
    setKeepRatio(snapshot.keepRatio)
    setResizeMode(snapshot.resizeMode)
    setBackgroundMode(snapshot.backgroundMode)
    setBackgroundTolerance(snapshot.backgroundTolerance)
    setBackgroundEdge(snapshot.backgroundEdge)
    setBackgroundReplacement(snapshot.backgroundReplacement)
    setBackgroundColor(snapshot.backgroundColor)
    setJpegBackground(snapshot.jpegBackground)
    setBase64Mode(snapshot.base64Mode)
    setBase64Input(snapshot.base64Input)
    setBase64Wrap(snapshot.base64Wrap)
    setSocialPreset(snapshot.socialPreset)
    setSocialPlatform(snapshot.socialPlatform)
    setSocialFit(snapshot.socialFit)
    setSocialX(snapshot.socialX)
    setSocialY(snapshot.socialY)
    setSocialBackground(snapshot.socialBackground)
    setCropAspect(snapshot.cropAspect)
    setCrop(snapshot.crop)
    setStudioWatermark(snapshot.studioWatermark)
    setShapes(snapshot.shapes)
    setSelectedShape(snapshot.selectedShape)
    setTexts(snapshot.texts)
    setSelectedText(snapshot.selectedText)
    setFaviconSizes(snapshot.faviconSizes)
    setFaviconBackground(snapshot.faviconBackground)
    setFaviconPadding(snapshot.faviconPadding)
    setFaviconMask(snapshot.faviconMask)
    setSplitMode(snapshot.splitMode)
    setPdfImageFormat(snapshot.pdfImageFormat)
    setCompressGray(snapshot.compressGray)
    setJpgBackground(snapshot.jpgBackground)
    setAdjust(snapshot.adjust)
    setFrame(snapshot.frame)
    setResizeFit(snapshot.resizeFit)
  }
  const undoSettings = () => {
    // Undo/redo is an editing action: leave any result-only preview and
    // show the source/selection again (cropper requirement). If the
    // restore lands back on the processed settings, View result returns.
    setPreviewChoice('source')
    if (settingsTimer.current) {
      // A change is still coalescing: undo it straight back to the last
      // committed settings, keeping the current state redoable.
      window.clearTimeout(settingsTimer.current)
      settingsTimer.current = null
      setUndoFuture(items => [settingsSnapshot, ...items].slice(0, 50))
      restoreSettings(committedSettings.current)
      return
    }
    const target = undoPast.at(-1)
    if (!target) return
    setUndoPast(items => items.slice(0, -1))
    setUndoFuture(items => [settingsSnapshot, ...items].slice(0, 50))
    restoreSettings(target)
  }
  const redoSettings = () => {
    setPreviewChoice('source')
    if (settingsTimer.current) return
    const target = undoFuture[0]
    if (!target) return
    setUndoFuture(items => items.slice(1))
    setUndoPast(items => [...items.slice(-49), settingsSnapshot])
    restoreSettings(target)
  }
  const undoRedoButtons = <>
    <button type="button" className="img-undo-btn" aria-label="Undo" title="Undo" disabled={!undoPast.length && !settingsPending} onClick={undoSettings}><Undo2 size={16} /></button>
    <button type="button" className="img-undo-btn" aria-label="Redo" title="Redo" disabled={!undoFuture.length || settingsPending} onClick={redoSettings}><Redo2 size={16} /></button>
  </>
  useEffect(() => {
    if (!outputs.length || !processedSettings.current) return
    const processed = processedSettings.current
    const changed = (Object.keys(processed) as (keyof SettingsSnapshot)[]).some(key => key !== 'selectedShape' && key !== 'studioWatermark' && key !== 'shapes' && key !== 'texts' && key !== 'selectedText' && !Object.is(processed[key], settingsSnapshot[key]))
    if (changed && !outputsStale) {
      setOutputsStale(true)
      setStatus('Settings changed — tap the big button below to update the result before downloading. The processed result stays as your base.')
    } else if (!changed && outputsStale) {
      // Undone/redone back to the exact processed settings: the result
      // matches again, so its download is valid once more. Stay on the
      // editing preview; View result is offered in the stage toolbar.
      setOutputsStale(false)
      setStatus('Settings match the result again. View result or download it in Step 3.')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsSnapshot, outputs.length])
  const cropGesture = useRef<{ pointerId: number; mode: 'move' | 'resize'; handle?: string; startX: number; startY: number; initial: typeof crop; fresh?: boolean; moved?: boolean } | null>(null)
  const cropStage = useRef<HTMLDivElement>(null)
  const cropWindowHandlers = useRef<{ move: (event: PointerEvent) => void; end: (event: PointerEvent) => void } | null>(null)
  const cropFrame = useRef<number | null>(null)
  const pendingCrop = useRef<typeof crop | null>(null)
  useEffect(() => () => {
    const handlers = cropWindowHandlers.current
    if (!handlers) return
    window.removeEventListener('pointermove', handlers.move)
    window.removeEventListener('pointerup', handlers.end)
    window.removeEventListener('pointercancel', handlers.end)
  }, [])
  useEffect(() => {
    if (slug !== 'image-cropper') return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setCropSelected(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [slug])
  const sourceUrl = useObjectUrl(files[0])
  // Render the previewed PDF page sharp immediately on upload / page change,
  // instead of stretching the small grid thumbnail across the stage (blur).
  useEffect(() => {
    if (!isPdf || !files[0] || thumbnails.length === 0) { setSharpPreview(null); return }
    const page = Math.min(Math.max(1, previewPage), thumbnails.length)
    const key = `${fileKey(files[0])}#${page}`
    const cached = sharpPreviewCache.current.get(key)
    if (cached) { setSharpPreview({ key, src: cached }); return }
    let active = true
    renderPdfPagePreview(files[0], page)
      .then(src => { sharpPreviewCache.current.set(key, src); if (active) setSharpPreview({ key, src }) })
      .catch(() => { /* thumbnail fallback stays */ })
    return () => { active = false }
  }, [isPdf, files, previewPage, thumbnails.length])
  const watermarkImageUrl = useObjectUrl(watermarkFile[0])
  const firstImageOutput = cleanOutputs.find(output => output.kind === 'image') || outputs.find(output => output.kind === 'image')
  const resultUrl = useObjectUrl(firstImageOutput?.blob)
  const firstOutputUrl = useObjectUrl(outputs[0]?.blob)
  const largestFavicon = outputs.filter(output => output.name.endsWith('.png')).at(-1)
  const largestFaviconUrl = useObjectUrl(largestFavicon?.blob)
  const imageMeta = files[0] ? dimensions[fileKey(files[0])] : undefined
  const activePreset = socialImagePresets.find(preset => preset.id === socialPreset) || socialImagePresets[0]
  const percentageValue = Math.max(1, Math.min(500, Number(rangeInput) || 100))
  const selectedCount = selectedPages.length
  const pageSelection = useMemo(() => selectedPages, [selectedPages])
  const progressUpdate: ProgressUpdate = useCallback((nextStatus, current, total) => {
    setStatus(nextStatus)
    setProgress(total > 0 ? Math.round(Math.max(0, Math.min(1, current / total)) * 100) : null)
  }, [])

  // A result is only valid for the exact files/order/settings that made
  // it. Changing any of them afterwards must not leave a stale download
  // behind the "Download result" button (watermark/shapes already warned;
  // compression level, page size, split mode etc. silently did not).
  const pdfSettingsKey = PDF_STUDIO_SLUGS.has(slug) ? JSON.stringify({
    files: files.map(fileKey), selectedPages, rotations, compression, compressGray,
    pageSize, orientation, margin, scaling, jpgBackground, resolution, quality,
    pdfImageFormat, pageNumberStart, numberPosition, numberAlign, numberSize,
    numberColor, numberFormat, numberOpacity, splitMode, frame,
  }) : ''
  useEffect(() => {
    if (!outputs.length || !outputSettingsKeyRef.current || outputSettingsKeyRef.current === pdfSettingsKey) return
    outputSettingsKeyRef.current = ''
    processedSettings.current = null
    setOutputsStale(false)
    setOutputs([])
    setPreviewChoice('source')
    setStatus('Settings changed — run the tool again to update the download.')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfSettingsKey])

  const resetOutput = () => { outputSettingsKeyRef.current = ''; processedSettings.current = null; setOutputsStale(false); setOutputs([]); setCleanOutputs([]); setError(''); setFaviconTags('') }
  const changeShapes = (next: ShapeAnnotation[], selected: string | null) => {
    setShapes(next); setSelectedShape(selected)
    // Selection-only calls pass the same array: not an edit, so the
    // result/download stay valid and the preview does not flip.
    if (outputs.length && next !== shapes) setStatus('Shapes updated on the result — preview, full preview and download include them automatically.')
  }
  const changeTexts = (next: TextAnnotation[], selected: string | null) => {
    setTexts(next); setSelectedText(selected)
    if (outputs.length && next !== texts) setStatus('Text updated on the result — preview, full preview and download include it automatically.')
  }
  const shapeGuides = (() => {
    const shape = shapes.find(item => item.id === selectedShape)
    return shape ? { x: Math.abs(shape.x - 50) < 2, y: Math.abs(shape.y - 50) < 2 } : undefined
  })()
  // --- Live overlay layer -------------------------------------------------
  // The core process produces a CLEAN result; watermark + shapes are a
  // live layer on top of it. Preview/full preview render the layer over
  // the clean result instantly, and the downloadable outputs are re-baked
  // automatically (debounced) whenever the layer changes. Adding or
  // moving a watermark/shape after processing therefore never needs
  // Crop/Convert/etc. to be tapped again (owner 2026-12-27).
  const overlayActive = hasWatermark(studioWatermark) || shapes.length > 0 || texts.length > 0
  const decoratedKeyRef = useRef('')
  const overlayKey = JSON.stringify({ w: { ...studioWatermark, image: studioWatermark.image ? `image:${studioWatermark.image.length}` : '' }, shapes, texts })
  const bakeOverlayOnImage = async (output: LocalOutput, index: number): Promise<LocalOutput> => {
    if (!overlayActive || output.kind !== 'image') return output
    const format = output.blob.type === 'image/jpeg' ? 'jpeg' : output.blob.type === 'image/webp' ? 'webp' : output.blob.type === 'image/avif' ? 'avif' : 'png'
    const original = files[index]
    const baked = await processImage(new File([output.blob], output.name, { type: output.blob.type || 'image/png' }), {
      mode: slug === 'image-compressor' ? 'compress' : 'convert',
      output: format,
      quality: slug === 'image-compressor' ? compressionMaxQuality : quality,
      targetBytes: slug === 'image-compressor' && original ? Math.min(compressionTargetMode === 'percentage' ? original.size * (1 - Number(compressionReduction) / 100) : Number(compressionTargetKb) * 1024, original.size) : undefined,
      watermark: hasWatermark(studioWatermark) ? studioWatermark : undefined,
      shapes,
      texts,
      background: '#ffffff',
    })
    return { ...output, blob: baked.blob, compressionStatus: baked.compressionStatus ?? output.compressionStatus }
  }
  const decorateOutputs = async (clean: LocalOutput[]): Promise<{ outputs: LocalOutput[]; base64Text?: string }> => {
    if (!clean.length) return { outputs: clean }
    if (slug === 'favicon-generator') {
      if (!overlayActive || !files[0]) return { outputs: clean }
      return { outputs: await makeFavicons(files[0], () => {}, { offsetX: frame.x, offsetY: frame.y, zoom: frame.zoom, watermark: hasWatermark(studioWatermark) ? studioWatermark : undefined, sizes: faviconSizes, shapes, texts, background: faviconBackground, padding: faviconPadding, mask: faviconMask }) }
    }
    if (slug === 'image-to-base64' && base64Mode === 'encode') {
      if (!overlayActive || !files[0]) return { outputs: clean }
      const baked = await processImage(files[0], { mode: 'convert', output: 'png', quality: 1, watermark: hasWatermark(studioWatermark) ? studioWatermark : undefined, shapes, texts })
      const data = new Uint8Array(await baked.blob.arrayBuffer())
      let binary = ''
      for (let index = 0; index < data.length; index += 0x8000) binary += String.fromCharCode(...data.subarray(index, index + 0x8000))
      const base64 = btoa(binary)
      const text = `data:image/png;base64,${base64Wrap ? base64.replace(/(.{76})/g, '$1\n') : base64}`
      return { outputs: [{ name: 'image-base64.txt', blob: new Blob([text], { type: 'text/plain' }), kind: 'text' }], base64Text: text }
    }
    if (!overlayActive) return { outputs: clean }
    const decorated: LocalOutput[] = []
    for (let index = 0; index < clean.length; index += 1) {
      let output = clean[index]
      if (output.kind === 'pdf') {
        const pageScoped = slug === 'pdf-watermark' || slug === 'add-page-numbers'
        if (hasWatermark(studioWatermark)) output = await applyStudioWatermarkToPdf(output, studioWatermark, slug === 'pdf-watermark' ? selectedPages : undefined)
        if (shapes.length) output = await applyShapesToPdf(output, shapes, pageScoped ? selectedPages : undefined)
        if (texts.length) output = await applyTextsToPdf(output, texts, pageScoped ? selectedPages : undefined)
      } else if (output.kind === 'image') {
        output = await bakeOverlayOnImage(output, index)
      }
      decorated.push(output)
    }
    return { outputs: decorated }
  }
  useEffect(() => {
    if (!cleanOutputs.length || busy) return
    const key = `${cleanOutputs.map(output => `${output.name}:${output.blob.size}`).join('|')}#${overlayKey}`
    if (key === decoratedKeyRef.current) return
    const runId = ++decorateRunRef.current
    setDecorating(true)
    const timer = window.setTimeout(() => {
      void decorateOutputs(cleanOutputs)
        .then(result => {
          if (runId !== decorateRunRef.current) return
          decoratedKeyRef.current = key
          setOutputs(result.outputs)
          if (result.base64Text !== undefined) setBase64OutputText(result.base64Text)
          setDecorating(false)
          if (overlayActive) setStatus('Watermark/shapes/text are on the result — preview, full preview and download include them. No need to run the tool again.')
        })
        .catch(() => { if (runId === decorateRunRef.current) setDecorating(false) })
    }, 200)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanOutputs, overlayKey, busy])

  const adjustmentsActive = adjust.brightness !== 100 || adjust.contrast !== 100 || adjust.saturation !== 100 || adjust.grayscale !== 0 || adjust.blur !== 0
  const adjustFilter = `brightness(${adjust.brightness}%) contrast(${adjust.contrast}%) saturate(${adjust.saturation}%) grayscale(${adjust.grayscale}%) blur(${adjust.blur}px)`

  async function updateFiles(nextFiles: File[]) {
    const next = isMulti ? nextFiles : nextFiles.slice(0, 1)
    if (next.some(file => file.size === 0)) { setError('That file is empty (0 bytes). Choose a file with content.'); focusPanel('upload'); return }
    const runId = ++updateRunRef.current
    setFiles(next)
    resetOutput()
    setThumbnails([])
    setPageCount(0)
    setSelectedPages([])
    setRotations({})
    setPreviewPage(1)
    setPreviewChoice('source')
    if (slug === 'image-cropper') setCrop({ x: 0.1, y: 0.1, width: 0.8, height: 0.8 })
    setFrame({ x: 50, y: 50, zoom: 1 }); setSocialX(50); setSocialY(50); setCompare(50)
    if (!next.length) { setStatus(''); setProgress(null); return }
    setBusy(true)
    setError('')
    setStatus('Reading file details')
    setProgress(null)
    try {
      const nextDimensions: Record<string, { width: number; height: number; pages?: number }> = {}
      if (isPdf) {
        if (slug === 'merge-pdf') {
          for (let index = 0; index < next.length; index += 1) {
            setStatus('Counting PDF pages')
            setProgress(next.length > 1 ? Math.round(index / next.length * 100) : null)
            nextDimensions[fileKey(next[index])] = { width: 0, height: 0, pages: await countPdfPages(next[index]) }
          }
          const inspect = await inspectPdf(next[0], progressUpdate)
          setPageCount(inspect.pageCount)
          setThumbnails(inspect.thumbnails)
          if (next.length > 1) setProgress(100)
        } else {
          const inspect = await inspectPdf(next[0], progressUpdate)
          setPageCount(inspect.pageCount)
          setThumbnails(inspect.thumbnails)
          setSelectedPages(Array.from({ length: inspect.pageCount }, (_, index) => index + 1))
          setPageRange(`1-${inspect.pageCount}`)
          nextDimensions[fileKey(next[0])] = { width: 0, height: 0, pages: inspect.pageCount }
        }
      } else {
        for (let index = 0; index < next.length; index += 1) {
          setStatus('Reading image dimensions')
          setProgress(next.length > 1 ? Math.round(index / next.length * 100) : null)
          const size = await imageDimensions(next[index])
          nextDimensions[fileKey(next[index])] = size
          if (index === 0 && slug === 'image-resizer') {
            setResizeWidth(size.width)
            setResizeHeight(size.height)
          }
        }
        const results = await Promise.all(['image/jpeg', 'image/png', 'image/webp', 'image/avif'].map(async type => [type.slice(6), await canEncode(type)] as const))
        const supportedFormats = results.filter(([, supported]) => supported).map(([format]) => format)
        setFormats(supportedFormats)
        if (outputFormat !== 'original' && !supportedFormats.includes(outputFormat) && supportedFormats[0]) setOutputFormat(supportedFormats[0])
      }
      if (runId !== updateRunRef.current) return
      setDimensions(current => ({ ...current, ...nextDimensions }))
      // Step 2 auto-opens (mobile window too). Base64 has no settings
      // panel, so open its Task window — otherwise the sticky Encode
      // button stays hidden inside the closed mobile panel.
      focusPanel(slug === 'image-to-base64' ? 'upload' : 'settings', ['image-cropper','image-resizer','social-media-resizer','favicon-generator','jpg-to-pdf'].includes(slug) ? false : undefined)
      setStatus('File ready. Check the settings, then tap the big button pinned below.')
      setProgress(null)
    } catch (cause) {
      if (runId !== updateRunRef.current) return
      setError(cause instanceof Error ? (/password|encrypted/i.test(cause.message) ? 'This PDF is password-protected. Remove the password first, then try again.' : cause.message) : 'The file could not be read. Try another file.')
      // The error lives inside the panel; on mobile that window may be
      // closed (preview upload), so open it or the user sees nothing.
      focusPanel('upload')
      setStatus('')
      setProgress(null)
    } finally {
      if (runId === updateRunRef.current) setBusy(false)
    }
  }

  function addFiles(incoming: File[]) { void updateFiles(isMulti ? [...files, ...incoming] : incoming) }
  // Preview click/drop upload (owner 2026-12-27): same validation the
  // BrandedFilePicker applies (accept list + 100 MB cap) and the same
  // load path, so stage files behave exactly like panel files — multi
  // tools append, single tools replace.
  function stageUploadFiles(incoming: File[]) {
    const allowed = accept.split(',').map(value => value.trim().toLowerCase()).filter(Boolean)
    const accepted: File[] = []
    let validation = ''
    for (const file of incoming) {
      const extension = `.${file.name.split('.').pop()?.toLowerCase() || ''}`
      const valid = allowed.some(type => type.startsWith('.') ? extension === type : type.endsWith('/*') ? file.type.startsWith(type.slice(0, -1)) : file.type === type)
      if (!valid) { validation = `${file.name}: choose a supported file format.`; continue }
      if (file.size > 100 * 1024 * 1024) { validation = `${file.name}: files must be no larger than ${formatFileSize(100 * 1024 * 1024)}.`; continue }
      accepted.push(file)
    }
    if (!accepted.length) { if (validation) { setError(validation); focusPanel('upload') } return }
    addFiles(isMulti ? accepted : accepted.slice(0, 1))
    setPreviewChoice('source')
    if (validation) { setError(validation); focusPanel('upload') }
  }
  const stageUpload = { accept, multiple: isMulti, label: uploadLabel, empty: files.length === 0, onFiles: stageUploadFiles }
  function removeFile(index: number) { void updateFiles(files.filter((_, fileIndex) => fileIndex !== index)) }
  function moveFile(from: number, to: number) {
    const next = [...files]
    const [moved] = next.splice(from, 1)
    if (!moved) return
    next.splice(to, 0, moved)
    setFiles(next)
    resetOutput()
    // The stage preview shows the first merge file; re-read it when the
    // order change puts a different file first (it previously kept
    // showing the old first file under the new first file's name).
    if (slug === 'merge-pdf' && next[0] && next[0] !== files[0]) {
      const runId = ++updateRunRef.current
      setPreviewPage(1)
      void inspectPdf(next[0]).then(inspect => {
        if (runId !== updateRunRef.current) return
        setPageCount(inspect.pageCount)
        setThumbnails(inspect.thumbnails)
      }).catch(() => { /* keep previous thumbnails; merge itself re-reads every file */ })
    }
  }

  function togglePage(page: number) {
    setSelectedPages(current => current.includes(page) ? current.filter(item => item !== page) : [...current, page].sort((a, b) => a - b))
    if (outputs.length) resetOutput()
  }

  function rotatePage(page: number, direction: number) {
    setRotations(current => ({ ...current, [page]: ((current[page] || 0) + direction + 360) % 360 }))
    setPreviewPage(page)
    if (outputs.length) resetOutput()
  }

  function setMeasuredProgress(nextStatus: string, current: number, total: number) { progressUpdate(nextStatus, current, total) }

  async function process() {
    if (busy) return
    setError('')
    setOutputs([])
    setCleanOutputs([])
    decoratedKeyRef.current = ''
    setOutputsStale(false)
    setBusy(true)
    setProgressRun(true)
    setProgress(null)
    setStatus('Preparing preview')
    try {
      let generated: LocalOutput[] = []
      if (slug === 'merge-pdf') {
        if (files.length < 2) throw new Error('Choose at least two PDF files to merge.')
        generated = [await mergePdfs(files, setMeasuredProgress)]
      } else if (slug === 'split-pdf') {
        const pages = selectedPages
        if (!pages.length) throw new Error('Select at least one page or enter a valid page range.')
        generated = await splitPdf(files[0], pages, setMeasuredProgress, splitMode)
      } else if (slug === 'compress-pdf') {
        const result = await compressPdf(files[0], compression, setMeasuredProgress, compressGray)
        generated = [result.output]
        const percent = result.originalSize ? Math.max(0, Math.round((1 - result.output.blob.size / result.originalSize) * 100)) : 0
        setStatus(result.output.blob.size < result.originalSize ? percent < 5 ? `Only a small reduction (${percent}%). This PDF may already be optimized, or its text and vector content may not compress much.` : `Compressed ${formatFileSize(result.originalSize - result.output.blob.size)} (${percent}% smaller).` : 'The generated PDF is not smaller; this source may already be optimized.')
      } else if (slug === 'jpg-to-pdf') {
        generated = [await imagesToPdf(files, { pageSize, orientation, margin, scaling, background: jpgBackground, offsetX: frame.x, offsetY: frame.y, zoom: frame.zoom }, setMeasuredProgress)]
      } else if (slug === 'pdf-to-jpg') {
        if (!selectedPages.length) throw new Error('Select at least one page to convert.')
        generated = await pdfToJpg(files[0], selectedPages, Number(resolution), quality, setMeasuredProgress, undefined, { format: pdfImageFormat })
      } else if (slug === 'rotate-pdf') {
        if (!Object.values(rotations).some(value => value !== 0)) throw new Error('Rotate one or more pages before previewing the result.')
        generated = [await rotatePdf(files[0], rotations, setMeasuredProgress)]
      } else if (slug === 'add-page-numbers') {
        if (!selectedPages.length) throw new Error('Select at least one page to number.')
        generated = [await addPdfPageNumbers(files[0], { start: pageNumberStart, pages: selectedPages, position: numberPosition, align: numberAlign, size: numberSize, color: numberColor, format: numberFormat, opacity: numberOpacity }, setMeasuredProgress)]
      } else if (slug === 'pdf-watermark') {
        if (!hasWatermark(studioWatermark)) throw new Error('Add watermark text or an image in the Watermark panel.')
        if (!selectedPages.length) throw new Error('Select at least one page to watermark.')
        // Clean base = the original PDF; the watermark layer is baked
        // onto it automatically and re-baked live when it changes.
        setMeasuredProgress('Applying watermark', 0, selectedPages.length)
        generated = [{ name: 'watermarked-document.pdf', blob: files[0], kind: 'pdf' }]
        setMeasuredProgress('Applying watermark', selectedPages.length, selectedPages.length)
      } else if (slug === 'image-to-base64') {
        if (base64Mode === 'encode') {
          if (!files[0]) throw new Error('Choose an image to encode.')
          setStatus('Encoding image bytes')
          const sourceBlob: Blob = files[0]
          const data = new Uint8Array(await sourceBlob.arrayBuffer())
          let binary = ''
          const chunkSize = 0x8000
          for (let index = 0; index < data.length; index += chunkSize) binary += String.fromCharCode(...data.subarray(index, index + chunkSize))
          const base64 = btoa(binary)
          const mime = sourceBlob.type || files[0].type || 'application/octet-stream'
          const dataUrl = `data:${mime};base64,${base64Wrap ? base64.replace(/(.{76})/g, '$1\n') : base64}`
          setBase64OutputText(dataUrl)
          generated = [{ name: 'image-base64.txt', blob: new Blob([dataUrl], { type: 'text/plain' }), kind: 'text' }]
        } else {
          if (base64Input.length > 140 * 1024 * 1024) throw new Error('Base64 input is too large to decode safely in this browser.')
          const match = base64Input.trim().match(/^(?:data:(image\/(?:png|jpeg|webp|avif));base64,)?([A-Za-z0-9+/=\s]+)$/)
          if (!match) throw new Error('Enter a valid Base64 string or image data URL.')
          let binary: string
          try { binary = atob(match[2].replace(/\s/g, '')) } catch { throw new Error('The Base64 input is not valid.') }
          const bytes = Uint8Array.from(binary, character => character.charCodeAt(0))
          // Sniff the real format from magic bytes: raw Base64 without a
          // data-URL prefix was previously always labelled PNG.
          const sniffed = sniffImageType(bytes) || match[1] || 'image/png'
          const blob = new Blob([bytes], { type: sniffed })
          const bitmap = await createImageBitmap(blob).catch(() => null)
          if (!bitmap) throw new Error('The decoded data is not a supported image.')
          setDecodedMeta({ width: bitmap.width, height: bitmap.height })
          bitmap.close()
          generated = [{ name: `decoded-image.${sniffed.split('/')[1] === 'jpeg' ? 'jpg' : sniffed.split('/')[1]}`, blob, kind: 'image' }]
          setBase64OutputText('')
        }
      } else if (slug === 'favicon-generator') {
        generated = await makeFavicons(files[0], setMeasuredProgress, { offsetX: frame.x, offsetY: frame.y, zoom: frame.zoom, sizes: faviconSizes, background: faviconBackground, padding: faviconPadding, mask: faviconMask })
        setFaviconTags([...generated.filter(item => item.name.endsWith('.png')).map(item => `<link rel="icon" type="image/png" sizes="${item.name.match(/\d+/)?.[0]}x${item.name.match(/\d+/)?.[0]}" href="/${item.name}">`), '<link rel="icon" type="image/x-icon" href="/favicon.ico">'].join('\n'))
      } else {
        const mode: ImageOperationOptions['mode'] = slug === 'image-compressor' ? 'compress' : slug === 'image-resizer' ? 'resize' : slug === 'image-converter' ? 'convert' : slug === 'image-cropper' ? 'crop' : slug === 'background-remover' ? 'remove-background' : 'social'
        const imageOutputs: LocalOutput[] = []
        const items = slug === 'image-compressor' || slug === 'image-converter' || slug === 'background-remover' ? files : files.slice(0, 1)
        for (let index = 0; index < items.length; index += 1) {
          setMeasuredProgress(items.length > 1 ? `Processing image ${index + 1} of ${items.length}` : mode === 'compress' ? 'Compressing image' : mode === 'resize' ? 'Resizing image' : mode === 'crop' ? 'Cropping image' : mode === 'remove-background' ? backgroundMode === 'solid' ? 'Removing solid background colour' : 'AI is removing the background' : mode === 'social' ? 'Preparing social media image' : 'Converting image', 0, 0)
          const item = items[index]
          const selectedFormat = slug === 'background-remover' ? (outputFormat === 'webp' ? 'webp' : 'png') : outputFormat === 'original' ? (item.type.split('/')[1] === 'jpeg' ? 'jpeg' : item.type.split('/')[1] || 'png') : outputFormat
          if (selectedFormat !== 'jpeg' && selectedFormat !== 'png' && selectedFormat !== 'webp' && selectedFormat !== 'avif') throw new Error('Choose a supported image format.')
          if (formats.length && !formats.includes(selectedFormat)) throw new Error(`${FORMAT_NAMES[selectedFormat] || selectedFormat} is not supported by this browser.`)
          const original = dimensions[fileKey(item)] || await imageDimensions(item)
          const width = resizeMode === 'percentage' ? Math.max(1, Math.round(original.width * percentageValue / 100)) : resizeWidth
          const height = resizeMode === 'percentage' ? Math.max(1, Math.round(original.height * percentageValue / 100)) : resizeHeight
          const selectedCrop = crop
          const cropRect = { x: Math.round(selectedCrop.x * original.width), y: Math.round(selectedCrop.y * original.height), width: Math.max(1, Math.round(selectedCrop.width * original.width)), height: Math.max(1, Math.round(selectedCrop.height * original.height)) }
          const social = activePreset
          // AI background removal: the worker returns an alpha mask at
          // model resolution; processImage composites it at the original
          // resolution with feather, replacement colour, watermark and
          // shapes. Images run sequentially so only one model inference
          // (and one full-size canvas) is in flight at a time.
          let alphaMask: ImageOperationOptions['alphaMask']
          if (slug === 'background-remover' && backgroundMode !== 'solid') {
            const controller = new AbortController()
            bgAbortRef.current = controller
            setStudioPanel('export')
            try {
              const bitmap = await createImageBitmap(item, { imageOrientation: 'from-image' }).catch(() => { throw new Error('This image format could not be decoded by your browser.') })
              const mask = await runBgRemoval(backgroundMode, bitmap, progress => {
                const prefix = items.length > 1 ? `Image ${index + 1} of ${items.length} · ` : ''
                if (progress.type === 'model-progress') {
                  const loadedMb = (progress.loaded / 1048576).toFixed(1)
                  const totalMb = progress.total ? (progress.total / 1048576).toFixed(0) : null
                  setStatus(`${prefix}Downloading the ${backgroundMode === 'hd' ? 'BiRefNet HD' : 'MODNet people'} model · ${loadedMb}${totalMb ? ` of ${totalMb}` : ''} MB (one time, then cached)`)
                  setProgress(progress.total ? Math.round(progress.loaded / progress.total * 100) : null)
                } else {
                  setStatus(`${prefix}${progress.message}`)
                  setProgress(null)
                }
              }, controller.signal)
              alphaMask = mask
              setStatus(items.length > 1 ? `Image ${index + 1} of ${items.length} · Compositing the cut-out…` : 'Compositing the cut-out…')
              setProgress(null)
            } catch (cause) {
              const message = cause instanceof Error ? cause.message : 'The AI background remover failed.'
              throw new Error(message === 'Processing cancelled.' ? message : `${message} You can retry, try the other AI mode, or switch to Solid color mode.`)
            } finally {
              if (bgAbortRef.current === controller) bgAbortRef.current = null
            }
          }
          const output = await processImage(item, {
            mode,
            output: selectedFormat,
            quality: slug === 'image-compressor' ? compressionMaxQuality : quality,
            targetBytes: slug === 'image-compressor' && files[0] ? Math.min(
              compressionTargetMode === 'percentage'
                ? item.size * (1 - Number(compressionReduction) / 100)
                : Number(compressionTargetKb) * 1024,
              item.size,
            ) : undefined,
            onProgress: slug === 'image-compressor' ? setMeasuredProgress : undefined,
            width: slug === 'social-media-resizer' ? social.width : width,
            height: slug === 'social-media-resizer' ? social.height : height,
            crop: cropRect,
            background: slug === 'background-remover' ? backgroundReplacement === 'custom' ? backgroundColor : backgroundReplacement : slug === 'social-media-resizer' ? socialBackground : jpegBackground,
            // Clean core result; watermark/shapes layer on top live.
            watermark: undefined,
            shapes: [],
            texts: [],
            adjustments: adjustmentsActive ? adjust : undefined,
            tolerance: backgroundTolerance,
            edge: backgroundEdge,
            alphaMask,
            fitMode: slug === 'image-resizer' ? (resizeFit === 'fill' ? 'fill' : undefined) : socialFit,
            offsetX: frame.x,
            offsetY: frame.y,
            zoom: frame.zoom,
          })
          imageOutputs.push(output)
        }
        generated = imageOutputs
      }
      const seenNames = new Map<string, number>()
      generated = generated.map(output => {
        const count = (seenNames.get(output.name) || 0) + 1
        seenNames.set(output.name, count)
        if (count === 1) return output
        const dot = output.name.lastIndexOf('.')
        return { ...output, name: dot > 0 ? `${output.name.slice(0, dot)}-${count}${output.name.slice(dot)}` : `${output.name}-${count}` }
      })
      outputSettingsKeyRef.current = pdfSettingsKey
      processedSettings.current = { ...settingsSnapshot }
      setCleanOutputs(generated)
      const decorated = await decorateOutputs(generated)
      decoratedKeyRef.current = `${generated.map(output => `${output.name}:${output.blob.size}`).join('|')}#${overlayKey}`
      setOutputs(decorated.outputs)
      if (decorated.base64Text !== undefined) setBase64OutputText(decorated.base64Text)
      setOutputsStale(false)
      setPreviewChoice(slug === 'background-remover' ? 'compare' : 'result')
      setCompare(50)
      if (IMAGE_STUDIO_SLUGS.has(slug) || PDF_STUDIO_SLUGS.has(slug)) setStudioPanel('export')
      setProgress(100)
      if (slug !== 'compress-pdf') setStatus('Preview is ready. Check the result before downloading.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The file could not be processed. Check the file and try again.')
      setStatus('')
      setProgress(null)
      if (IMAGE_STUDIO_SLUGS.has(slug) || PDF_STUDIO_SLUGS.has(slug)) focusPanel('export')
    } finally {
      setBusy(false)
      setProgressRun(false)
    }
  }

  async function downloadZip() {
    if (zipBusy || !outputs.length) return
    setZipBusy(true)
    try { downloadBlob(await zipOutputs(outputs), `${slug}-outputs.zip`) }
    catch { setError('The ZIP could not be prepared. Download the output files individually instead.') }
    finally { setZipBusy(false) }
  }

  function applyRange() {
    const pages = numberRange(pageRange, pageCount)
    setSelectedPages(pages)
    if (!pages.length) setError('Enter a valid page number or range, such as 1-3, 5.')
    else setError('')
  }

  function updateCropSelection(next: typeof crop) {
    // Coalesce pointermove bursts to one render per animation frame:
    // this workspace is large, and setState per raw pointer event made
    // crop/shape/watermark drags lag behind the finger on phones.
    pendingCrop.current = next
    if (cropFrame.current !== null) return
    cropFrame.current = window.requestAnimationFrame(() => {
      cropFrame.current = null
      const pending = pendingCrop.current
      pendingCrop.current = null
      if (pending) setCrop(pending)
    })
    if (outputs.length) { setOutputs([]); setCleanOutputs([]); setPreviewChoice('source'); setStatus('') }
  }
  function flushCropSelection() {
    if (cropFrame.current !== null) { window.cancelAnimationFrame(cropFrame.current); cropFrame.current = null }
    if (pendingCrop.current) { setCrop(pendingCrop.current); pendingCrop.current = null }
  }

  function beginCropGesture(event: ReactPointerEvent<HTMLDivElement>) {
    // Shapes/watermark have their own gestures (they stopPropagation,
    // but guard anyway so a crop drag never starts under them).
    if ((event.target as HTMLElement).closest('[data-shape-pack], .watermark-positioner')) return
    if (!cropStage.current) return
    const rect = cropStage.current.getBoundingClientRect()
    const startX = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    const startY = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
    const target = event.target as HTMLElement
    const explicitHandle = target.closest<HTMLElement>('[data-crop-handle]')?.dataset.cropHandle
    const selection = target.closest<HTMLElement>('[data-crop-selection]')
    setCropSelected(true)
    if (!selection && !explicitHandle) {
      // Dragging outside the selection starts a fresh selection there;
      // a plain click outside deselects (handles hide) via the frame handler.
      const fresh = { x: startX, y: startY, width: 0.001, height: 0.001 }
      cropWindowHandlers.current?.move && window.removeEventListener('pointermove', cropWindowHandlers.current.move)
      cropWindowHandlers.current?.end && window.removeEventListener('pointerup', cropWindowHandlers.current.end)
      cropWindowHandlers.current?.end && window.removeEventListener('pointercancel', cropWindowHandlers.current.end)
      cropGesture.current = { pointerId: event.pointerId, mode: 'resize', handle: 'se', startX, startY, initial: fresh, fresh: true }
      const move = (pointerEvent: PointerEvent) => moveCropGesture(pointerEvent)
      const end = (pointerEvent: PointerEvent) => endCropGesture(pointerEvent)
      cropWindowHandlers.current = { move, end }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
      event.preventDefault()
      return
    }

    const left = crop.x
    const top = crop.y
    const right = crop.x + crop.width
    const bottom = crop.y + crop.height
    const edgeToleranceX = Math.max(10 / rect.width, 0.012)
    const edgeToleranceY = Math.max(10 / rect.height, 0.012)
    const nearLeft = Math.abs(startX - left) <= edgeToleranceX
    const nearRight = Math.abs(startX - right) <= edgeToleranceX
    const nearTop = Math.abs(startY - top) <= edgeToleranceY
    const nearBottom = Math.abs(startY - bottom) <= edgeToleranceY
    const edgeHandle = `${nearTop ? 'n' : nearBottom ? 's' : ''}${nearLeft ? 'w' : nearRight ? 'e' : ''}`
    const handle = explicitHandle || edgeHandle || undefined

    cropWindowHandlers.current?.move && window.removeEventListener('pointermove', cropWindowHandlers.current.move)
    cropWindowHandlers.current?.end && window.removeEventListener('pointerup', cropWindowHandlers.current.end)
    cropWindowHandlers.current?.end && window.removeEventListener('pointercancel', cropWindowHandlers.current.end)
    cropGesture.current = { pointerId: event.pointerId, mode: handle ? 'resize' : 'move', handle, startX, startY, initial: pendingCrop.current || crop }
    const move = (pointerEvent: PointerEvent) => moveCropGesture(pointerEvent)
    const end = (pointerEvent: PointerEvent) => endCropGesture(pointerEvent)
    cropWindowHandlers.current = { move, end }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    event.preventDefault()
  }

  function moveCropGesture(event: Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>) {
    const gesture = cropGesture.current
    const stage = cropStage.current
    if (!gesture || !stage || gesture.pointerId !== event.pointerId) return
    const rect = stage.getBoundingClientRect()
    const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
    const dx = px - gesture.startX
    const dy = py - gesture.startY
    if (gesture.fresh && Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return
    gesture.moved = true
    const minW = Math.min(0.025, 24 / rect.width)
    const minH = Math.min(0.025, 24 / rect.height)
    let next = { ...gesture.initial }
    if (gesture.mode === 'move') {
      next.x = Math.max(0, Math.min(1 - next.width, gesture.initial.x + dx))
      next.y = Math.max(0, Math.min(1 - next.height, gesture.initial.y + dy))
    } else {
      const handle = gesture.handle || ''
      let left = gesture.initial.x
      let top = gesture.initial.y
      let right = left + gesture.initial.width
      let bottom = top + gesture.initial.height
      if (handle.includes('w')) left = Math.min(right - minW, Math.max(0, left + dx))
      if (handle.includes('e')) right = Math.max(left + minW, Math.min(1, right + dx))
      if (handle.includes('n')) top = Math.min(bottom - minH, Math.max(0, top + dy))
      if (handle.includes('s')) bottom = Math.max(top + minH, Math.min(1, bottom + dy))
      if (cropAspect !== 'free' && imageMeta) {
        const [ratioW, ratioH] = cropAspect.split(':').map(Number); const ratio = (ratioW / ratioH) * imageMeta.height / imageMeta.width
        let width = right - left
        let height = bottom - top
        if (handle === 'n' || handle === 's') {
          width = Math.min(ratio, height * ratio)
          height = width / ratio
          height = Math.min(height, handle === 'n' ? gesture.initial.y + gesture.initial.height : 1 - gesture.initial.y)
          width = height * ratio
          const center = gesture.initial.x + gesture.initial.width / 2
          left = Math.max(0, Math.min(1 - width, center - width / 2))
          right = left + width
          top = handle === 'n' ? gesture.initial.y + gesture.initial.height - height : gesture.initial.y
          bottom = top + height
        } else if (handle === 'e' || handle === 'w') {
          const anchor = handle === 'w' ? gesture.initial.x + gesture.initial.width : gesture.initial.x
          width = Math.min(width, ratio, handle === 'w' ? anchor : 1 - anchor)
          height = width / ratio
          const center = gesture.initial.y + gesture.initial.height / 2
          top = Math.max(0, Math.min(1 - height, center - height / 2))
          bottom = top + height
          left = handle === 'w' ? anchor - width : anchor
          right = left + width
        } else {
          if (Math.abs(dx) >= Math.abs(dy)) height = width / ratio
          else width = height * ratio
          const anchorX = handle.includes('w') ? gesture.initial.x + gesture.initial.width : gesture.initial.x
          const anchorY = handle.includes('n') ? gesture.initial.y + gesture.initial.height : gesture.initial.y
          width = Math.min(width, handle.includes('w') ? anchorX : 1 - anchorX)
          height = width / ratio
          if (height > (handle.includes('n') ? anchorY : 1 - anchorY)) { height = handle.includes('n') ? anchorY : 1 - anchorY; width = height * ratio }
          left = handle.includes('w') ? anchorX - width : anchorX
          right = left + width
          top = handle.includes('n') ? anchorY - height : anchorY
          bottom = top + height
        }
      }
      next = { x: left, y: top, width: right - left, height: bottom - top }
    }
    updateCropSelection(next)
  }

  function endCropGesture(event: Pick<PointerEvent, 'pointerId'>) {
    if (cropGesture.current?.pointerId !== event.pointerId) return
    flushCropSelection()
    // A plain click outside the selection deselects it (handles hide);
    // dragging outside instead drew a fresh selection.
    if (cropGesture.current.fresh && !cropGesture.current.moved) setCropSelected(false)
    cropGesture.current = null
    const handlers = cropWindowHandlers.current
    if (handlers) {
      window.removeEventListener('pointermove', handlers.move)
      window.removeEventListener('pointerup', handlers.end)
      window.removeEventListener('pointercancel', handlers.end)
      cropWindowHandlers.current = null
    }
  }

  function resetCropSelection() {
    updateCropSelection({ x: 0.1, y: 0.1, width: 0.8, height: 0.8 })
  }

  function changeCropAspect(value: string) {
    setCropAspect(value)
    if (value === 'free' || !imageMeta) return
    const [ratioW, ratioH] = value.split(':').map(Number); const pixelRatio = ratioW / ratioH
    const normalizedRatio = pixelRatio * imageMeta.height / imageMeta.width
    let width = crop.width
    let height = width / normalizedRatio
    if (height > 1) { height = 1; width = height * normalizedRatio } if (width > 1) { width = 1; height = width / normalizedRatio }
    const x = Math.max(0, Math.min(1 - width, crop.x + crop.width / 2 - width / 2))
    const y = Math.max(0, Math.min(1 - height, crop.y + crop.height / 2 - height / 2))
    updateCropSelection({ x, y, width, height })
  }

  const sourceFormats = slug === 'jpg-to-pdf' ? 'JPG, JPEG, PNG' : isPdf ? 'PDF' : 'JPG, PNG, WebP, AVIF where supported'
  const pageTool = PAGE_TOOLS.has(slug)
  const selectedMeta = files.map(file => ({ file, detail: dimensions[fileKey(file)] }))
  const compressionStats = outputs.map((output, index) => {
    const original = files[index]
    const saved = original ? Math.max(0, original.size - output.blob.size) : 0
    const reduction = original?.size ? Math.max(0, (saved / original.size) * 100) : 0
    const size = original ? dimensions[fileKey(original)] : undefined
    const format = output.blob.type === 'image/jpeg' ? 'JPG' : output.blob.type === 'image/webp' ? 'WebP' : output.blob.type === 'image/png' ? 'PNG' : output.blob.type
    return { output, original, saved, reduction, size, format, retained: output.blob === original, compressionStatus: output.compressionStatus }
  })
  const validCompressionTarget = compressionTargetMode === 'percentage'
    ? Number.isFinite(Number(compressionReduction)) && Number(compressionReduction) >= 1 && Number(compressionReduction) <= 95
    : Number.isFinite(Number(compressionTargetKb)) && Number(compressionTargetKb) >= 1 && Number(compressionTargetKb) <= 1000000
  const canProcess = !busy && (slug === 'image-compressor' && !validCompressionTarget ? false : slug === 'image-to-base64' ? base64Mode === 'decode' ? Boolean(base64Input.trim()) : files.length > 0 : slug === 'merge-pdf' ? files.length >= 2 : slug === 'rotate-pdf' ? files.length > 0 && Object.values(rotations).some(value => value !== 0) : PAGE_TOOLS.has(slug) ? files.length > 0 && selectedPages.length > 0 && (slug !== 'pdf-watermark' || hasWatermark(studioWatermark)) : files.length > 0)

  if (PDF_STUDIO_SLUGS.has(slug)) {
    const settingsLabel = slug === 'merge-pdf' ? 'Order' : slug === 'split-pdf' ? 'Pages' : slug === 'compress-pdf' ? 'Compress' : slug === 'jpg-to-pdf' ? 'Page' : slug === 'pdf-to-jpg' ? 'Convert' : slug === 'rotate-pdf' ? 'Rotate' : slug === 'add-page-numbers' ? 'Numbers' : 'Pages'
    const processLabel = slug === 'merge-pdf' ? 'Merge PDFs' : slug === 'split-pdf' ? 'Split PDF' : slug === 'compress-pdf' ? 'Compress PDF' : slug === 'jpg-to-pdf' ? 'Create PDF' : slug === 'pdf-to-jpg' ? (pdfImageFormat === 'png' ? 'Convert to PNG' : 'Convert to JPG') : slug === 'rotate-pdf' ? 'Rotate PDF' : slug === 'add-page-numbers' ? 'Add numbers' : 'Apply watermark'
    const panels = [
      { id: 'upload', label: '1 Upload', icon: <Upload size={18} /> },
      { id: 'settings', label: `2 ${settingsLabel}`, icon: <SlidersHorizontal size={18} /> },
      { id: 'export', label: '3 Download', icon: <Download size={18} /> },
      { id: 'watermark', label: 'Watermark', icon: <Stamp size={18} /> },
      { id: 'shapes', label: 'Shapes', icon: <Shapes size={18} /> },
      { id: 'text', label: 'Text', icon: <Type size={18} /> },
    ]
    const thumb = thumbnails[Math.min(Math.max(1, previewPage), Math.max(1, thumbnails.length)) - 1]
    const changeWatermark = (next: WatermarkValue) => { setStudioWatermark(next); if (outputs.length) setStatus('Watermark updated on the result — preview, full preview and download include it automatically.') }
    const watermarkOverlay = hasWatermark(studioWatermark) && <WatermarkOverlay value={studioWatermark} onChange={changeWatermark} onDelete={() => setStudioWatermark({ ...studioWatermark, text: '', image: '', copies: undefined })} color="#667085" allowCopy />
    const shapesOverlay = shapes.length > 0 && (slug !== 'pdf-watermark' && slug !== 'add-page-numbers' || !thumb || selectedPages.includes(thumb.page)) && <ShapePackOverlay shapes={shapes} selectedId={selectedShape} onChange={changeShapes} />
    const textOverlay = texts.length > 0 && (slug !== 'pdf-watermark' && slug !== 'add-page-numbers' || !thumb || selectedPages.includes(thumb.page)) && <TextPackOverlay texts={texts} selectedId={selectedText} onChange={changeTexts} />
    const overlayPanelOpen = studioPanel === 'watermark' || studioPanel === 'shapes' || studioPanel === 'text'
    const centerGuides = hasWatermark(studioWatermark) ? { x: Math.abs(studioWatermark.x - 50) < 2, y: Math.abs(studioWatermark.y - 50) < 2 } : undefined
    const thumbSrc = thumb && sharpPreview && files[0] && sharpPreview.key === `${fileKey(files[0])}#${thumb.page}` ? sharpPreview.src : thumb?.src
    const pageIncluded = !pageTool || !thumb || selectedPages.includes(thumb.page)
    const rotation = slug === 'rotate-pdf' && thumb ? (rotations[thumb.page] || 0) : 0
    const swapped = rotation === 90 || rotation === 270
    const totalMergePages = files.reduce((sum, file) => sum + (dimensions[fileKey(file)]?.pages || 0), 0)
    const showingResult = previewChoice === 'result' && outputs.length > 0 && Boolean(firstOutputUrl)
    // Result-only after processing; Edit again is the way back to the
    // source page/selection, View result returns without re-processing
    // while settings are unchanged. No Original/Result compare here.
    const editAgain = () => { setPreviewChoice('source'); focusPanel('settings') }
    const pageSizeDims = pageSize === 'a4' ? [595.28, 841.89] : pageSize === 'letter' ? [612, 792] : [imageMeta?.width || 4, imageMeta?.height || 3]
    const sheetWidth = pageSize !== 'fit' && orientation === 'landscape' ? pageSizeDims[1] : pageSizeDims[0]
    const sheetHeight = pageSize !== 'fit' && orientation === 'landscape' ? pageSizeDims[0] : pageSizeDims[1]
    const frameWidth = slug === 'jpg-to-pdf' ? sheetWidth : thumb ? (swapped ? thumb.height : thumb.width) : 595
    const frameHeight = slug === 'jpg-to-pdf' ? sheetHeight : thumb ? (swapped ? thumb.width : thumb.height) : 842
    const numberForPage = thumb && selectedPages.includes(thumb.page) ? pageNumberStart + selectedPages.filter(page => page < thumb.page).length : null
    const emptyPreview = <div className="img-frame-wrap"><div className="img-frame img-frame-empty" style={{ '--img-ar': 0.707, aspectRatio: '595 / 842' } as CSSProperties}><FileText size={30} /><strong>{slug === 'jpg-to-pdf' ? 'Choose images to begin' : slug === 'merge-pdf' ? 'Choose PDF files to begin' : 'Choose a PDF to begin'}</strong><span>Your page preview appears here complete at its true proportions. Files stay on this device.</span></div></div>
    const preview = showingResult && !overlayPanelOpen
      ? <><StudioFrame width={frameWidth} height={frameHeight}>
          {outputs[0].kind === 'pdf'
            ? <iframe className="pdf-studio-result-frame" src={`${firstOutputUrl}#toolbar=0&navpanes=0`} title={`Preview of ${outputs[0].name}`} />
            : <img src={firstOutputUrl} alt={`Processed result: ${outputs[0].name}`} draggable={false} />}
        </StudioFrame><p className="img-stage-caption">{outputs[0].name} · {formatFileSize(outputs[0].blob.size)}{outputs.length > 1 ? ` · +${outputs.length - 1} more in Export` : ''}</p></>
      : slug === 'jpg-to-pdf' && sourceUrl
        ? <><StudioFrame width={frameWidth} height={frameHeight} guides={{ x: centerGuides?.x || shapeGuides?.x, y: centerGuides?.y || shapeGuides?.y }}>
            <div className="pdf-page-sheet" style={{ padding: pageSize === 'fit' ? 0 : `${Math.min(19, margin / (sheetWidth * 25.4 / 72) * 100)}%`, background: jpgBackground }}>
              <img src={sourceUrl} alt="First image on its PDF page" draggable={false} style={{ objectFit: scaling === 'fill' || frame.zoom > 1 ? 'cover' : 'contain', objectPosition: `${frame.x}% ${frame.y}%`, transform: `scale(${frame.zoom})`, transformOrigin: `${frame.x}% ${frame.y}%` }} />
            </div>
            {pageSize !== 'fit' && <FocalLayer frame={frame} onChange={setFrame} label="Position image on PDF page" />}
            {watermarkOverlay}
            {shapesOverlay}
            {textOverlay}
          </StudioFrame><p className="img-stage-caption">{files[0]?.name}{files.length > 1 ? ` · page 1 of ${files.length}` : ''} · {pageSize === 'fit' ? 'Page fits image' : `${pageSize.toUpperCase()} ${orientation}`} · {scaling === 'fill' ? 'Fill page' : 'Fit inside page'}</p></>
        : thumb
          ? <><StudioFrame width={frameWidth} height={frameHeight} guides={{ x: centerGuides?.x || shapeGuides?.x, y: centerGuides?.y || shapeGuides?.y }} className={pageIncluded ? '' : 'pdf-frame-excluded'}>
              <img src={thumbSrc} alt={`PDF page ${thumb.page} preview`} draggable={false} style={rotation ? { transform: `rotate(${rotation}deg)`, objectFit: 'contain' } : undefined} />
              {slug === 'add-page-numbers' && numberForPage !== null && <span className="pdf-number-overlay" style={{ [numberPosition === 'top' ? 'top' : 'bottom']: '4.5%', left: numberAlign === 'left' ? '5%' : numberAlign === 'right' ? undefined : '50%', right: numberAlign === 'right' ? '5%' : undefined, transform: numberAlign === 'center' ? 'translateX(-50%)' : undefined, fontSize: thumb ? `${numberSize / Math.max(1, thumb.width) * 100}cqw` : `${numberSize}px`, color: numberColor, opacity: numberOpacity } as CSSProperties}>{numberFormat === 'page' ? `Page ${numberForPage}` : numberFormat === 'of' ? `${numberForPage} of ${pageNumberStart + selectedPages.length - 1}` : numberForPage}</span>}
              {!pageIncluded && <span className="pdf-excluded-badge">Not included</span>}
              {watermarkOverlay}
              {shapesOverlay}
              {textOverlay}
            </StudioFrame><p className="img-stage-caption">{files[0]?.name} · Page {thumb.page} of {pageCount || thumbnails.length}{slug === 'merge-pdf' && totalMergePages ? ` · ${files.length} files · ${totalMergePages} pages total` : ''}{slug === 'rotate-pdf' && rotation ? ` · rotated ${rotation}°` : ''}{pageTool ? ` · ${selectedCount} selected` : ''}</p></>
          : emptyPreview
    const pagePicker = pageTool && thumbnails.length > 0 && <>
      <div className="img-action-row">
        <button type="button" className="img-secondary" onClick={() => { setSelectedPages(Array.from({ length: pageCount }, (_, index) => index + 1)); resetOutput() }}>Select all</button>
        <button type="button" className="img-secondary" onClick={() => { setSelectedPages([]); resetOutput() }}>Clear</button>
        <span className="img-note">{selectedCount} of {pageCount} pages selected</span>
      </div>
      <PageGrid pages={thumbnails} selected={pageSelection} onToggle={page => { togglePage(page); setPreviewPage(page) }} rotations={slug === 'rotate-pdf' ? rotations : undefined} onRotate={slug === 'rotate-pdf' ? rotatePage : undefined} showSelection={slug !== 'rotate-pdf'} />
    </>
    const uploadPanel = <>
      <h3>Upload</h3>
      <BrandedFilePicker files={files} onAdd={incoming => { addFiles(incoming); setPreviewChoice('source') }} onRemove={removeFile} onMove={isMulti && files.length > 1 ? moveFile : undefined} multiple={isMulti} accept={accept} label={uploadLabel} helper={uploadHelper} error={error && !files.length ? error : undefined} />
      {selectedMeta.length > 0 && <dl className="img-stats">{selectedMeta.map(({ file, detail }) => <div key={fileKey(file)}><dt>{file.name}</dt><dd>{detail?.pages ? `${detail.pages} pages · ` : detail?.width ? `${detail.width} × ${detail.height} px · ` : ''}{formatFileSize(file.size)}</dd></div>)}</dl>}
      {slug === 'merge-pdf' && <p className="img-note">Add at least two PDFs. Use the ↑ ↓ controls beside each file to set the merge order; the preview shows the first file.</p>}
      {slug === 'jpg-to-pdf' && <p className="img-note">Each image becomes one PDF page, in the order shown. Use ↑ ↓ to reorder.</p>}
      <p className="img-note">Your files are processed directly in your browser and are not uploaded to Digitalivez servers. Up to 100 MB per file; very large documents depend on device memory.</p>
      <div className="img-action-row"><button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{busy ? 'Processing…' : processLabel}</button><button type="button" className="img-secondary" onClick={() => setStudioPanel('settings')}>{settingsLabel} settings</button></div>
    </>
    const settingsPanel = <>
      <h3>{settingsLabel} settings</h3>
      {slug === 'merge-pdf' && <>
        <dl className="img-stats"><div><dt>Files</dt><dd>{files.length}</dd></div><div><dt>Total pages</dt><dd>{totalMergePages || '—'}</dd></div></dl>
        <p className="img-note">Files merge in the order listed in Upload. Page sizes, rotation and selectable text are preserved.</p>
      </>}
      {slug === 'split-pdf' && <>
        <ChipGroup label="Split result" value={splitMode} onChange={value => setSplitMode(value as typeof splitMode)} options={[{ value: 'separate', label: 'One PDF per page' }, { value: 'combined', label: 'Extract as one PDF' }]} />
        <label className="file-field"><span>Page range</span><div className="file-inline-control"><input value={pageRange} onChange={event => setPageRange(event.target.value)} placeholder="1-3, 5" aria-label="Page range to extract" /><button type="button" className="img-secondary" onClick={applyRange}>Use range</button></div><small>Enter pages like 1-3, 5 — reversed ranges and duplicates are tidied automatically. Or tap pages below. “One PDF per page” downloads each selected page separately; “Extract as one PDF” combines them in page order.</small></label>
        {pagePicker}
      </>}
      {slug === 'compress-pdf' && <>
        <ChipGroup label="Compression level" value={compression} onChange={value => setCompression(value as typeof compression)} options={[{ value: 'low', label: 'Low', detail: 'Higher quality' }, { value: 'medium', label: 'Medium', detail: 'Balanced' }, { value: 'high', label: 'High', detail: 'Smaller file' }]} />
        <ChipGroup label="Colour" value={compressGray ? 'gray' : 'color'} onChange={value => setCompressGray(value === 'gray')} options={[{ value: 'color', label: 'Keep colour' }, { value: 'gray', label: 'Black & white', detail: 'Often smaller' }]} />
        <p className="img-note">This method renders each page as a JPEG image, so text will no longer be selectable or searchable. Scanned, image-heavy PDFs shrink most; already optimized files may not get smaller. The actual before-and-after size is shown in Export.</p>
        {files[0] && <dl className="img-stats"><div><dt>Original</dt><dd>{formatFileSize(files[0].size)} · {pageCount} pages</dd></div></dl>}
      </>}
      {slug === 'jpg-to-pdf' && <>
        <ChipGroup label="Page size" value={pageSize} onChange={value => setPageSize(value as typeof pageSize)} options={[{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter' }, { value: 'fit', label: 'Fit image', detail: 'No margins' }]} />
        {pageSize !== 'fit' && <ChipGroup label="Orientation" value={orientation} onChange={value => setOrientation(value as typeof orientation)} options={[{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }]} />}
        <ChipGroup label="Image scaling" value={scaling} onChange={value => setScaling(value as typeof scaling)} options={[{ value: 'fit', label: 'Fit inside page' }, { value: 'fill', label: 'Fill page', detail: 'May crop' }]} />
        {pageSize !== 'fit' && <label className="file-field"><span>Margins · {margin} mm</span><input type="range" min="0" max="40" step="1" value={margin} onChange={event => setMargin(Number(event.target.value))} /></label>}
        <p className="img-note">Drag the image on the preview to position it on the page; pinch or use +/− to zoom. The same position applies to every page.</p>
        <label className="file-field"><span>Page background colour</span><input type="color" value={jpgBackground} onChange={event => setJpgBackground(event.target.value)} /></label>
      </>}
      {slug === 'pdf-to-jpg' && <>
        <ChipGroup label="Image format" value={pdfImageFormat} onChange={value => setPdfImageFormat(value as typeof pdfImageFormat)} options={[{ value: 'jpeg', label: 'JPG', detail: 'Smaller' }, { value: 'png', label: 'PNG', detail: 'Lossless' }]} />
        <ChipGroup label="Output resolution" value={String(resolution)} onChange={value => setResolution(Number(value))} options={[{ value: '1', label: '72 DPI', detail: 'Small' }, { value: '2', label: '144 DPI', detail: 'Balanced' }, { value: '3', label: '216 DPI', detail: 'Sharp' }]} />
        <label className="file-field"><span>JPG quality · {Math.round(quality * 100)}%</span><input type="range" min="0.45" max="1" step="0.05" value={quality} onChange={event => setQuality(Number(event.target.value))} />{pdfImageFormat === 'png' && <small>PNG is lossless, so quality does not apply.</small>}</label>
        {pagePicker}
      </>}
      {slug === 'rotate-pdf' && <>
        <div className="img-action-row">
          <button type="button" className="img-secondary" disabled={!pageCount} onClick={() => { setRotations(Object.fromEntries(Array.from({ length: pageCount }, (_, index) => [index + 1, ((rotations[index + 1] || 0) + 270) % 360]))); resetOutput() }}><RotateCcw size={15} /> Rotate all left</button>
          <button type="button" className="img-secondary" disabled={!pageCount} onClick={() => { setRotations(Object.fromEntries(Array.from({ length: pageCount }, (_, index) => [index + 1, ((rotations[index + 1] || 0) + 90) % 360]))); resetOutput() }}><RotateCw size={15} /> Rotate all right</button>
          <button type="button" className="img-secondary" disabled={!pageCount} onClick={() => { setRotations(Object.fromEntries(Array.from({ length: pageCount }, (_, index) => [index + 1, ((rotations[index + 1] || 0) + 180) % 360]))); resetOutput() }}>Flip all 180°</button>
          <button type="button" className="img-secondary" disabled={!Object.values(rotations).some(value => value !== 0)} onClick={() => { setRotations({}); resetOutput() }}>Reset</button>
        </div>
        <p className="img-note">Or rotate single pages with the arrows under each thumbnail. Content stays vector-based and selectable.</p>
        {thumbnails.length > 0 && <PageGrid pages={thumbnails} selected={pageSelection} onToggle={page => setPreviewPage(page)} rotations={rotations} onRotate={rotatePage} showSelection={false} />}
      </>}
      {slug === 'add-page-numbers' && <>
        <ChipGroup label="Placement" value={numberPosition} onChange={value => setNumberPosition(value as typeof numberPosition)} options={[{ value: 'bottom', label: 'Bottom' }, { value: 'top', label: 'Top' }]} />
        <ChipGroup label="Alignment" value={numberAlign} onChange={value => setNumberAlign(value as typeof numberAlign)} options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} />
        <ChipGroup label="Number format" value={numberFormat} onChange={value => setNumberFormat(value as typeof numberFormat)} options={[{ value: 'plain', label: '1, 2, 3' }, { value: 'page', label: 'Page 1' }, { value: 'of', label: '1 of 10' }]} />
        <div className="file-settings-grid">
          <label className="file-field"><span>Starting number</span><input type="number" min="0" max="999999" value={pageNumberStart} onChange={event => setPageNumberStart(Math.max(0, Math.min(999999, Math.floor(Number(event.target.value) || 0))))} /></label>
          <label className="file-field"><span>Font size · {numberSize} pt</span><input type="range" min="6" max="48" step="1" value={numberSize} onChange={event => setNumberSize(Number(event.target.value))} /></label>
          <label className="file-field"><span>Text colour</span><input type="color" value={numberColor} onChange={event => setNumberColor(event.target.value)} /></label>
          <label className="file-field"><span>Number opacity · {Math.round(numberOpacity * 100)}%</span><input type="range" min="0.1" max="1" step="0.05" value={numberOpacity} onChange={event => setNumberOpacity(Number(event.target.value))} /></label>
        </div>
        <p className="img-note">Numbers count only the selected pages, in order — skip a cover page by deselecting it. The preview shows the number for the page on stage.</p>
        {pagePicker}
      </>}
      {slug === 'pdf-watermark' && <>
        <p className="img-note">Design the watermark in the Watermark panel — it drops straight into the middle of the page, ready to drag, resize, rotate, copy or delete on the preview. Choose which pages receive it here.</p>
        {pagePicker}
      </>}
      {!files.length && <p className="img-note">Choose {slug === 'jpg-to-pdf' ? 'images' : 'a PDF'} in Upload first — settings apply to the live preview straight away.</p>}
      <div className="img-action-row"><button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{busy ? 'Processing…' : processLabel}</button></div>
    </>
    const watermarkPanel = <>
      <h3>Watermark</h3>
      <div className="img-chip-row" role="group" aria-label="Watermark position presets">
        <button type="button" className="img-chip" disabled={!hasWatermark(studioWatermark)} onClick={() => changeWatermark({ ...studioWatermark, x: 50, y: 50, rotation: 0 })}>Straight centre</button>
        <button type="button" className="img-chip" disabled={!hasWatermark(studioWatermark)} onClick={() => changeWatermark({ ...studioWatermark, x: 50, y: 50, rotation: -35 })}>Diagonal</button>
        <button type="button" className="img-chip" disabled={!hasWatermark(studioWatermark)} onClick={() => changeWatermark({ ...studioWatermark, x: 50, y: 12, rotation: 0 })}>Top centre</button>
        <button type="button" className="img-chip" disabled={!hasWatermark(studioWatermark)} onClick={() => changeWatermark({ ...studioWatermark, x: 50, y: 88, rotation: 0 })}>Bottom centre</button>
      </div>
      <WatermarkControls value={studioWatermark} onChange={changeWatermark} placeholder="e.g. CONFIDENTIAL" note={slug === 'pdf-watermark' ? 'Text or image watermark for the selected pages. It drops straight into the middle, selected with its handles — drag it anywhere, resize with the 8 handles, rotate, copy or delete. Centre guides appear while it is centred and never appear in the download.' : slug === 'pdf-to-jpg' ? 'Optional. The watermark is drawn onto every converted JPG, exactly where you place it on the preview — handles and guides never export.' : 'Optional text or image watermark, drawn onto every page of the downloaded PDF exactly where you place it — handles and guides never export.'} />
      <div className="img-action-row"><button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{busy ? 'Processing…' : processLabel}</button></div>
    </>
    const shapesPanel = <>
      <h3>Shapes</h3>
      <ShapePackControls shapes={shapes} selectedId={selectedShape} onChange={changeShapes} frameAspect={frameWidth / Math.max(1, frameHeight)} note={slug === 'pdf-to-jpg' ? 'Shapes are drawn onto every converted page image exactly as previewed — handles and centre guides never export.' : slug === 'add-page-numbers' || slug === 'pdf-watermark' ? 'Shapes are baked onto the selected pages of the downloaded PDF exactly as previewed — handles and centre guides never export.' : slug === 'split-pdf' ? 'Shapes are baked onto every extracted page exactly as previewed — handles and centre guides never export.' : 'Shapes are baked onto every page of the downloaded PDF exactly as previewed — handles and centre guides never export.'} />
      <div className="img-action-row"><button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{busy ? 'Processing…' : processLabel}</button></div>
    </>
    const textPanel = <>
      <h3>Text</h3>
      <TextPackControls texts={texts} selectedId={selectedText} onChange={changeTexts} note="Text is drawn onto the downloaded PDF exactly as previewed — font, colour, size, bold/italic and rotation included. Adding or editing text after processing updates the result automatically." />
    </>
    const exportPanel = <>
      <h3>Export</h3>
      {busy && <div ref={progressRef} data-progress-anchor="true" className="processing-status" role="status" aria-live="polite"><div className="processing-label"><span>{status || 'Processing locally'}</span>{progress !== null && <strong>{progress}%</strong>}</div>{progress !== null ? <progress max={100} value={progress} aria-label={`${status}: ${progress}%`} /> : <span className="processing-indeterminate" aria-hidden="true" />}</div>}
      {error && <p className="file-error" role="alert">{error}</p>}
      {status && !busy && <p className="processing-complete" role="status"><Check size={16} />{status}</p>}
      <div className="img-action-row">
        <button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{busy ? 'Processing…' : processLabel}</button>
        {files.length > 0 && <button type="button" className="img-secondary" disabled={busy} onClick={() => { void updateFiles([]); setPageRange(''); setOutputs([]); setStatus(''); setError(''); setShapes([]); setSelectedShape(null); setTexts([]); setSelectedText(null); setCleanOutputs([]); setPreviewChoice('source'); setStudioPanel('upload') }}><X size={15} /> Reset</button>}
        {outputs.length > 1 && !outputsStale && <button type="button" className="img-secondary" disabled={zipBusy || decorating} onClick={() => void downloadZip()}><FileArchive size={15} />{zipBusy ? 'Preparing ZIP…' : 'Download all as ZIP'}</button>}
        {outputs.length > 0 && !outputsStale && <button type="button" className="img-secondary" disabled={busy} onClick={editAgain}>Edit again</button>}
      </div>
      {slug === 'compress-pdf' && outputs.length > 0 && !outputsStale && files[0] && <dl className="img-stats"><div><dt>Original</dt><dd>{formatFileSize(files[0].size)}</dd></div><div><dt>Compressed</dt><dd>{formatFileSize(outputs[0].blob.size)}</dd></div><div><dt>Change</dt><dd>{outputs[0].blob.size < files[0].size ? `${formatFileSize(files[0].size - outputs[0].blob.size)} smaller` : 'No size reduction'}</dd></div></dl>}
      {outputs.length > 0 && !outputsStale && <div className="img-output-list">{outputs.map(output => <StudioOutputCard key={output.name} output={output} disabled={decorating} />)}</div>}
      {outputsStale && !busy && <p className="img-note">Settings changed since this result was made, so its download is withdrawn. Tap {processLabel} again to update it.</p>}
      {outputs.length === 0 && !busy && <p className="img-note">{canProcess ? `Run ${processLabel.toLowerCase()} to preview the actual output here before downloading. Nothing is uploaded.` : slug === 'merge-pdf' ? 'Choose at least two PDF files in Upload to merge.' : slug === 'rotate-pdf' ? 'Rotate at least one page in Rotate settings first.' : pageTool && files.length ? 'Select at least one page in settings first.' : 'Choose a file in Upload to begin. Nothing is uploaded.'}</p>}
    </>
    return <>
      <ImageStudioShell
        slug={slug}
        studioKind="pdf"
        title={tool.name}
        subtitle="Private, in-browser processing · files stay on this device"
        icon={<FileText size={18} />}
        panels={panels}
        activePanel={studioPanel}
        onPanelChange={panelId => { setStudioPanel(panelId); if ((panelId === 'watermark' || panelId === 'shapes' || panelId === 'text') && outputs.length > 0 && previewChoice === 'compare') setPreviewChoice('result') }}
        progressActive={progressRun}
        progressPanelId="export"
        focusRequest={focusRequest}
        hideStepNav
        panelFooter={(files.length > 0 || (slug === 'image-to-base64' && base64Input.trim())) ? <>
          {busy
            ? <button type="button" className="img-primary" disabled>Processing… watch progress above</button>
            : decorating
              ? <button type="button" className="img-primary" disabled>Updating download with watermark/shapes/text…</button>
            : outputs.length > 0 && !outputsStale
              ? <button type="button" className="img-primary" onClick={() => focusPanel('export')}><Download size={16} /> Step 3 · Download result</button>
              : <button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{outputsStale ? `${processLabel} again` : processLabel}</button>}
          <small>{busy ? 'Keep this tab open.' : outputsStale ? 'Settings changed since the last result. Re-run so the download matches.' : outputs.length > 0 ? 'Result ready in Step 3.' : slug === 'merge-pdf' && files.length < 2 ? 'Add one more PDF in Upload to merge.' : slug === 'rotate-pdf' && !Object.values(rotations).some(value => value !== 0) ? 'Rotate at least one page in Rotate settings first.' : pageTool && files.length > 0 && selectedPages.length === 0 ? 'Select at least one page in settings first.' : slug === 'pdf-watermark' && !hasWatermark(studioWatermark) ? 'Add watermark text or an image in the Watermark panel first.' : 'Settings are preselected. Change only what you need, then tap this button.'}</small>
        </> : undefined}
        headerAction={<>{undoRedoButtons}<button type="button" className="img-gold-primary" onClick={() => focusPanel(outputs.length > 0 && !outputsStale ? 'export' : files.length > 0 && slug !== 'image-to-base64' ? 'settings' : 'upload')}><Download size={15} /> {outputs.length > 0 && !outputsStale ? 'Download' : files.length > 0 ? 'Options' : 'Upload'}</button></>}
        stageLabel={showingResult ? 'Result preview' : 'Live preview'}
        stageActions={<>
          {thumbnails.length > 1 && !showingResult && <div className="img-chip-row" role="group" aria-label="Preview page">
            <button type="button" className="img-chip" disabled={previewPage <= 1} onClick={() => setPreviewPage(page => Math.max(1, page - 1))} aria-label="Previous page">‹</button>
            <span className="pdf-stage-page-label">Page {Math.min(previewPage, thumbnails.length)}/{thumbnails.length}</span>
            <button type="button" className="img-chip" disabled={previewPage >= thumbnails.length} onClick={() => setPreviewPage(page => Math.min(thumbnails.length, page + 1))} aria-label="Next page">›</button>
          </div>}
          {outputs.length > 0 && !outputsStale && (showingResult
            ? <button type="button" className="img-chip" onClick={editAgain}>Edit again</button>
            : <button type="button" className="img-chip" onClick={() => setPreviewChoice('result')}>View result</button>)}
          {(thumb || sourceUrl || firstOutputUrl) && <FullPreviewButton onClick={() => setFullPreviewOpen(true)} />}
        </>}
        preview={preview}
        stageUpload={stageUpload}
      >
        {studioPanel === 'upload' ? uploadPanel : studioPanel === 'settings' ? settingsPanel : studioPanel === 'watermark' ? watermarkPanel : studioPanel === 'shapes' ? shapesPanel : studioPanel === 'text' ? textPanel : exportPanel}
      </ImageStudioShell>
      {fullPreviewOpen && (showingResult ? firstOutputUrl : thumbSrc || sourceUrl) && <ImageFullPreview title={`${tool.name} — full preview`} caption={showingResult ? 'Processed result with watermark, complete and unstretched.' : thumb ? `Page ${thumb.page} with watermark, complete and unstretched.` : 'First page with watermark, complete and unstretched.'} onClose={() => setFullPreviewOpen(false)}>
        {showingResult && outputs[0]?.kind === 'pdf'
          ? <iframe className="pdf-full-frame" src={`${firstOutputUrl}#toolbar=0&navpanes=0`} title={`${tool.name} full preview`} />
          : <FullPreviewFrame width={frameWidth} height={frameHeight} className="img-full-frame-pdf">
              {slug === 'jpg-to-pdf' && !showingResult
                ? <div className="pdf-page-sheet" style={{ padding: pageSize === 'fit' ? 0 : `${Math.min(19, margin / (sheetWidth * 25.4 / 72) * 100)}%`, background: jpgBackground }}><img src={sourceUrl} alt={`${tool.name} full preview`} style={{ objectFit: scaling === 'fill' || frame.zoom > 1 ? 'cover' : 'contain', objectPosition: `${frame.x}% ${frame.y}%`, transform: `scale(${frame.zoom})`, transformOrigin: `${frame.x}% ${frame.y}%` }} /></div>
                : <img src={showingResult ? firstOutputUrl : thumbSrc || sourceUrl} alt={`${tool.name} full preview`} style={rotation && !showingResult ? { transform: `rotate(${rotation}deg)` } : undefined} />}
              {slug === 'add-page-numbers' && !showingResult && numberForPage !== null && <span className="pdf-number-overlay" style={{ [numberPosition === 'top' ? 'top' : 'bottom']: '4.5%', left: numberAlign === 'left' ? '5%' : numberAlign === 'right' ? undefined : '50%', right: numberAlign === 'right' ? '5%' : undefined, transform: numberAlign === 'center' ? 'translateX(-50%)' : undefined, fontSize: thumb ? `${numberSize / Math.max(1, thumb.width) * 100}cqw` : `${numberSize}px`, color: numberColor, opacity: numberOpacity } as CSSProperties}>{numberFormat === 'page' ? `Page ${numberForPage}` : numberFormat === 'of' ? `${numberForPage} of ${pageNumberStart + selectedPages.length - 1}` : numberForPage}</span>}
              {!showingResult && hasWatermark(studioWatermark) && (slug !== 'pdf-watermark' || !thumb || selectedPages.includes(thumb.page)) && <WatermarkOverlay value={studioWatermark} onChange={changeWatermark} interactive={false} color="#667085" />}
              {!showingResult && shapes.length > 0 && (slug !== 'pdf-watermark' && slug !== 'add-page-numbers' || !thumb || selectedPages.includes(thumb.page)) && <ShapePackOverlay shapes={shapes} interactive={false} />}
              {!showingResult && texts.length > 0 && (slug !== 'pdf-watermark' && slug !== 'add-page-numbers' || !thumb || selectedPages.includes(thumb.page)) && <TextPackOverlay texts={texts} interactive={false} />}
            </FullPreviewFrame>}
      </ImageFullPreview>}
    </>
  }

  if (IMAGE_STUDIO_SLUGS.has(slug)) {
    const settingsLabel = slug === 'image-compressor' ? 'Compress' : slug === 'image-resizer' ? 'Resize' : slug === 'image-converter' ? 'Convert' : slug === 'image-cropper' ? 'Crop' : slug === 'favicon-generator' ? 'Icons' : slug === 'social-media-resizer' ? 'Presets' : slug === 'background-remover' ? 'Remove' : 'Task'
    const processLabel = slug === 'image-compressor' ? 'Compress image' : slug === 'image-resizer' ? 'Resize image' : slug === 'image-converter' ? 'Convert image' : slug === 'social-media-resizer' ? 'Create social image' : slug === 'image-cropper' ? 'Crop image' : slug === 'favicon-generator' ? 'Generate icons' : slug === 'background-remover' ? 'Remove background' : slug === 'image-to-base64' ? (base64Mode === 'encode' ? 'Encode image' : 'Decode image') : 'Preview result'
    const panels = [
      { id: 'upload', label: slug === 'image-to-base64' ? 'Task' : '1 Upload', icon: <Upload size={18} /> },
      ...(slug === 'image-to-base64' ? [] : [{ id: 'settings', label: `2 ${settingsLabel}`, icon: <SlidersHorizontal size={18} /> }]),
      { id: 'export', label: '3 Download', icon: <Download size={18} /> },
      { id: 'watermark', label: 'Watermark', icon: <Stamp size={18} /> },
      { id: 'shapes', label: 'Shapes', icon: <Shapes size={18} /> },
      { id: 'text', label: 'Text', icon: <Type size={18} /> },
    ]
    const formatOptions = (includeOriginal: boolean, only?: string[]) => [
      ...(includeOriginal ? [{ value: 'original', label: 'Keep original' }] : []),
      ...formats.filter(format => !only || only.includes(format)).map(format => ({ value: format, label: FORMAT_NAMES[format] })),
    ]
    const changeWatermark = (next: WatermarkValue) => { setStudioWatermark(next); if (outputs.length) setStatus('Watermark updated on the result — preview, full preview and download include it automatically.') }
    const overlayEditing = (panelId: string) => previewChoice !== 'result' && previewChoice !== 'compare' || studioPanel === panelId
    const watermarkOverlay = hasWatermark(studioWatermark) && <WatermarkOverlay value={studioWatermark} onChange={changeWatermark} onDelete={() => setStudioWatermark({ ...studioWatermark, text: '', image: '' })} color="#ffffff" interactive={overlayEditing('watermark')} />
    const shapesOverlay = shapes.length > 0 && <ShapePackOverlay shapes={shapes} selectedId={selectedShape} onChange={changeShapes} interactive={overlayEditing('shapes')} />
    const textOverlay = texts.length > 0 && <TextPackOverlay texts={texts} selectedId={selectedText} onChange={changeTexts} interactive={overlayEditing('text')} />
    const centerGuides = hasWatermark(studioWatermark) ? { x: Math.abs(studioWatermark.x - 50) < 2, y: Math.abs(studioWatermark.y - 50) < 2 } : undefined
    const fullShapes = slug === 'image-cropper' && previewChoice !== 'result' ? shapes.map(shape => ({ ...shape, x: (crop.x + shape.x / 100 * crop.width) * 100, y: (crop.y + shape.y / 100 * crop.height) * 100, w: shape.w * crop.width, h: shape.h * crop.height })) : shapes
    const fullTexts = slug === 'image-cropper' && previewChoice !== 'result' ? texts.map(item => ({ ...item, x: (crop.x + item.x / 100 * crop.width) * 100, y: (crop.y + item.y / 100 * crop.height) * 100, w: item.w * crop.width, h: item.h * crop.height, size: item.size * crop.width })) : texts
    const fullWatermark = slug === 'image-cropper' && previewChoice !== 'result' ? { ...studioWatermark, x: (crop.x + studioWatermark.x / 100 * crop.width) * 100, y: (crop.y + studioWatermark.y / 100 * crop.height) * 100, scale: studioWatermark.scale * crop.width, copies: studioWatermark.copies?.map(copy => ({ ...copy, x: (crop.x + copy.x / 100 * crop.width) * 100, y: (crop.y + copy.y / 100 * crop.height) * 100, scale: copy.scale * crop.width })) } : studioWatermark
    // After processing the stage shows ONLY the processed result for
    // every image tool — cropper included (no full original with the
    // selection around it). Favicon shows its generated-size grid and
    // Base64 encode its text; both are result-only too. Background
    // remover keeps an intentional Original/Result compare; the rest
    // get Edit again / View result instead of a compare toggle.
    const showingCompare = slug === 'background-remover' && previewChoice === 'compare' && Boolean(resultUrl) && Boolean(sourceUrl)
    const showingResult = (previewChoice === 'result' || showingCompare) && Boolean(resultUrl) && slug !== 'favicon-generator'
    const showingFaviconResult = slug === 'favicon-generator' && previewChoice === 'result' && outputs.length > 0
    const showingTextResult = slug === 'image-to-base64' && base64Mode === 'encode' && previewChoice === 'result' && outputs.length > 0 && studioPanel !== 'watermark' && studioPanel !== 'shapes' && studioPanel !== 'text'
    const showingAnyResult = showingResult || showingFaviconResult || showingTextResult
    const framingTool = slug === 'social-media-resizer' || slug === 'favicon-generator' || (slug === 'image-resizer' && resizeFit === 'fill')
    const changeFrame = (next: FocalFrame) => { setFrame(next); setSocialX(Math.round(next.x)); setSocialY(Math.round(next.y)) }
    const editAgain = () => { setPreviewChoice('source'); focusPanel(slug === 'image-to-base64' ? 'upload' : 'settings', ['image-cropper','image-resizer','social-media-resizer','favicon-generator','jpg-to-pdf'].includes(slug) ? false : undefined) }
    const stageImageUrl = showingResult ? resultUrl : sourceUrl
    const targetWidth = slug === 'social-media-resizer' ? activePreset.width : resizeMode === 'percentage' && imageMeta ? Math.max(1, Math.round(imageMeta.width * percentageValue / 100)) : resizeWidth
    const targetHeight = slug === 'social-media-resizer' ? activePreset.height : resizeMode === 'percentage' && imageMeta ? Math.max(1, Math.round(imageMeta.height * percentageValue / 100)) : resizeHeight
    const cropResultWidth = imageMeta ? Math.max(1, Math.round(crop.width * imageMeta.width)) : 4
    const cropResultHeight = imageMeta ? Math.max(1, Math.round(crop.height * imageMeta.height)) : 3
    const frameWidth = slug === 'favicon-generator' ? 512 : slug === 'image-cropper' && showingResult ? cropResultWidth : slug === 'social-media-resizer' || slug === 'image-resizer' ? targetWidth : slug === 'image-to-base64' && base64Mode === 'decode' ? decodedMeta?.width || 4 : imageMeta?.width || 4
    const frameHeight = slug === 'favicon-generator' ? 512 : slug === 'image-cropper' && showingResult ? cropResultHeight : slug === 'social-media-resizer' || slug === 'image-resizer' ? targetHeight : slug === 'image-to-base64' && base64Mode === 'decode' ? decodedMeta?.height || 3 : imageMeta?.height || 3
    const resultDims = slug === 'image-cropper' ? `${cropResultWidth} × ${cropResultHeight} px` : slug === 'social-media-resizer' ? `${activePreset.width} × ${activePreset.height} px` : slug === 'image-resizer' ? `${targetWidth} × ${targetHeight} px` : slug === 'image-to-base64' && base64Mode === 'decode' && decodedMeta ? `${decodedMeta.width} × ${decodedMeta.height} px` : imageMeta ? `${imageMeta.width} × ${imageMeta.height} px` : ''
    const fullPreviewUrl = showingTextResult ? '' : slug === 'favicon-generator' ? (previewChoice === 'result' ? largestFaviconUrl || sourceUrl : sourceUrl) : showingResult ? resultUrl : slug === 'image-to-base64' && base64Mode === 'decode' ? resultUrl : sourceUrl
    const emptyPreview = <div className="img-frame-wrap"><div className="img-frame img-frame-empty" style={{ '--img-ar': 1.333, aspectRatio: '4 / 3' } as CSSProperties}><ImagePlus size={30} /><strong>{slug === 'image-to-base64' && base64Mode === 'decode' ? 'Paste Base64 to preview' : 'Choose an image to begin'}</strong><span>{slug === 'image-to-base64' && base64Mode === 'decode' ? 'The decoded image preview appears here, complete and unstretched.' : 'Your image preview appears here complete at its true proportions. Files stay on this device.'}</span></div></div>
    const preview = showingFaviconResult
      ? <><div className="img-favicon-grid" aria-label="Generated favicon sizes">{outputs.map(output => <FaviconCell key={output.name} output={output} />)}</div><p className="img-stage-caption">Generated sizes at actual pixels (large sizes scaled to fit) · ICO contains 16–64 px</p></>
      : showingTextResult
        ? <><div className="img-base64-text" aria-label="Base64 result preview" style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>{base64OutputText.slice(0, 4000)}{base64OutputText.length > 4000 ? '…' : ''}</div><p className="img-stage-caption">{outputs[0].name} · {formatFileSize(outputs[0].blob.size)} · copy or download it in Step 3 · Edit again returns to the image</p></>
      : showingCompare
        ? <><StudioFrame width={imageMeta?.width || 4} height={imageMeta?.height || 3}>
            <div className="img-compare" style={{ '--split': `${compare}%` } as CSSProperties}>
              <img src={resultUrl} alt="Background removed result" draggable={false} />
              <div className="img-compare-before" aria-hidden="true"><img src={sourceUrl} alt="" draggable={false} /></div>
              <span className="img-compare-label is-before">Original</span><span className="img-compare-label is-after">Result</span>
              <div className="img-compare-divider" aria-hidden="true"><span className="img-compare-handle">‹ ›</span></div>
              <input className="img-compare-slider" type="range" min="3" max="97" step="0.1" value={compare} onChange={event => setCompare(Number(event.target.value))} aria-label="Drag to compare original and background-removed image" />
            </div>
            <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 0 0 ${compare}%)`, pointerEvents: 'none' }}>{watermarkOverlay}{shapesOverlay}{textOverlay}</div>
          </StudioFrame><p className="img-stage-caption">Drag the handle in the middle to compare · Result shows the cut-out only</p></>
      : slug === 'image-cropper' && sourceUrl && !showingResult
        ? <><StudioFrame width={imageMeta?.width || 4} height={imageMeta?.height || 3} frameRef={cropStage} onPointerDown={beginCropGesture} guides={{ x: centerGuides?.x || shapeGuides?.x || Math.abs(crop.x + crop.width / 2 - 0.5) < 0.02, y: centerGuides?.y || shapeGuides?.y || Math.abs(crop.y + crop.height / 2 - 0.5) < 0.02 }}>
            <img src={sourceUrl} alt="Image being cropped" draggable={false} style={adjustmentsActive ? { filter: adjustFilter } : undefined} />
            <div data-crop-selection="true" className={`img-crop-selection${cropSelected ? '' : ' is-deselected'}`} style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.width * 100}%`, height: `${crop.height * 100}%` }}>
              {['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(handle => <button key={handle} type="button" data-crop-handle={handle} className={`crop-handle crop-handle-${handle}`} aria-label={`Resize crop ${handle}`} />)}
              {watermarkOverlay}
              {shapesOverlay}
              {textOverlay}
            </div>
          </StudioFrame><p className="img-stage-caption">Drag inside to move · drag a handle to resize · drag outside for a new selection · Esc or click outside hides handles{imageMeta ? ` · Selection ${Math.round(crop.width * imageMeta.width)} × ${Math.round(crop.height * imageMeta.height)} px` : ''}</p></>
        : stageImageUrl || (slug === 'image-to-base64' && base64Mode === 'decode' && resultUrl)
          ? <><StudioFrame width={frameWidth} height={frameHeight} guides={{ x: centerGuides?.x || shapeGuides?.x, y: centerGuides?.y || shapeGuides?.y }} className={slug === 'image-resizer' && !showingResult && resizeFit === 'stretch' ? 'img-frame-fill' : ''}>
              <img src={slug === 'image-to-base64' && base64Mode === 'decode' ? resultUrl : stageImageUrl} alt={showingResult ? 'Processed result preview' : 'Source image preview'} draggable={false} style={{ ...(framingTool && !showingResult ? { objectFit: (slug === 'favicon-generator' && frame.zoom === 1 ? 'contain' : slug === 'social-media-resizer' && socialFit === 'fit' && frame.zoom === 1 ? 'contain' : 'cover') as 'cover' | 'contain', objectPosition: `${frame.x}% ${frame.y}%`, transform: `scale(${frame.zoom})`, transformOrigin: `${frame.x}% ${frame.y}%`, background: slug === 'social-media-resizer' ? socialBackground : undefined } : {}), ...(adjustmentsActive && !showingResult && slug !== 'favicon-generator' && slug !== 'image-to-base64' ? { filter: adjustFilter } : {}), ...(slug === 'favicon-generator' && !showingResult ? { background: faviconBackground === 'transparent' ? undefined : faviconBackground, borderRadius: faviconMask === 'circle' ? '50%' : faviconMask === 'rounded' ? '22%' : undefined, padding: `${faviconPadding}%`, boxSizing: 'border-box' as const } : {}) }} />
              {!showingResult && framingTool && sourceUrl && <FocalLayer frame={frame} onChange={changeFrame} label={slug === 'favicon-generator' ? 'Position image inside icon' : 'Position image inside output frame'} />}
              {watermarkOverlay}
              {shapesOverlay}
              {textOverlay}
            </StudioFrame><p className="img-stage-caption">{showingResult && outputs[0] ? `${outputs[0].name}${resultDims ? ` · ${resultDims}` : ''} · ${formatFileSize(outputs[0].blob.size)}${outputs.length > 1 ? ` · +${outputs.length - 1} more in Export` : ''}` : files[0] ? `${files[0].name} · ${imageMeta ? `${imageMeta.width} × ${imageMeta.height} px · ` : ''}${formatFileSize(files[0].size)}` : decodedMeta ? `Decoded image · ${decodedMeta.width} × ${decodedMeta.height} px` : ''}{!showingResult && files.length > 1 ? ` · +${files.length - 1} more` : ''}{!showingResult && slug === 'social-media-resizer' ? ` · Output ${activePreset.width} × ${activePreset.height} px` : !showingResult && slug === 'image-resizer' ? ` · Output ${targetWidth} × ${targetHeight} px` : ''}{!showingResult && framingTool && sourceUrl ? ' · drag image to position, pinch to zoom' : ''}</p></>
          : emptyPreview
    const uploadPanel = <>
      <h3>{slug === 'image-to-base64' ? 'Choose a task' : 'Upload'}</h3>
      {slug === 'image-to-base64' && <ChipGroup label="Task" value={base64Mode} onChange={value => { setBase64Mode(value as typeof base64Mode); setOutputs([]); setCleanOutputs([]); setPreviewChoice('source') }} options={[{ value: 'encode', label: 'Image to Base64' }, { value: 'decode', label: 'Decode Base64' }]} />}
      {!(slug === 'image-to-base64' && base64Mode === 'decode') && <BrandedFilePicker files={files} onAdd={incoming => { addFiles(incoming); setPreviewChoice('source') }} onRemove={removeFile} onMove={isMulti && files.length > 1 ? moveFile : undefined} multiple={isMulti} accept={accept} label={uploadLabel} helper={uploadHelper} error={error && !files.length ? error : undefined} />}
      {slug === 'image-to-base64' && base64Mode === 'decode' && <label className="file-field"><span>Paste an image data URL or Base64 string</span><textarea rows={6} value={base64Input} onChange={event => { setBase64Input(event.target.value); setError(''); if (outputs.length) { resetOutput(); setDecodedMeta(null); setPreviewChoice('source') } }} placeholder="data:image/png;base64,…" spellCheck={false} /><small>Supported: PNG, JPG, WebP, and AVIF where this browser can decode it. Raw Base64 without a prefix is detected from the image bytes.</small></label>}
      {selectedMeta.length > 0 && <dl className="img-stats">{selectedMeta.map(({ file, detail }) => <div key={fileKey(file)}><dt>{file.name}</dt><dd>{detail?.width ? `${detail.width} × ${detail.height} px · ` : ''}{formatFileSize(file.size)}</dd></div>)}</dl>}
      {slug === 'image-to-base64' && base64Mode === 'encode' && <ChipGroup label="Line wrapping" value={base64Wrap ? 'wrap' : 'single'} onChange={value => setBase64Wrap(value === 'wrap')} options={[{ value: 'single', label: 'Single line', detail: 'For HTML/CSS' }, { value: 'wrap', label: 'Wrap at 76 chars', detail: 'For email/MIME' }]} />}
      {slug === 'image-to-base64' && base64Mode === 'encode' && files[0] && <p className="img-note">Base64 output is approximately 33% larger than the source image{hasWatermark(studioWatermark) || shapes.length ? '; with a watermark or shapes the image is first re-encoded as PNG' : ''}.</p>}
      <p className="img-note">Your files are processed directly in your browser and are not uploaded to Digitalivez servers. Up to 100 MB per file; very large pixel dimensions depend on device memory.</p>
      <div className="img-action-row"><button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{busy ? 'Processing…' : processLabel}</button>{slug !== 'image-to-base64' && <button type="button" className="img-secondary" onClick={() => setStudioPanel('settings')}>Settings</button>}</div>
    </>
    const adjustControls = <>
      <h3>Adjust</h3>
      {([['brightness', 'Brightness', 40, 160], ['contrast', 'Contrast', 40, 160], ['saturation', 'Saturation', 0, 200], ['grayscale', 'Black & white', 0, 100], ['blur', 'Blur (px)', 0, 12]] as const).map(([key, label, min, max]) => (
        <label className="file-field" key={key}><span>{label} · {adjust[key]}{key === 'blur' ? 'px' : '%'}</span><input type="range" min={min} max={max} step="1" value={adjust[key]} aria-label={label} onChange={event => setAdjust(current => ({ ...current, [key]: Number(event.target.value) }))} /></label>
      ))}
      <div className="img-action-row"><button type="button" className="img-secondary" disabled={!adjustmentsActive} onClick={() => setAdjust({ brightness: 100, contrast: 100, saturation: 100, grayscale: 0, blur: 0 })}>Reset adjustments</button></div>
      <p className="img-note">Adjustments preview live and are baked into the download.</p>
    </>
    const settingsPanel = <>
      <h3>{settingsLabel} settings</h3>
      {slug === 'image-compressor' && <>
        <ChipGroup label="Output format" value={outputFormat === 'original' ? 'webp' : outputFormat} onChange={setOutputFormat} options={formatOptions(false, ['jpeg', 'webp'])} />
        <ChipGroup label="Compression target" value={compressionTargetMode} onChange={value => setCompressionTargetMode(value as typeof compressionTargetMode)} options={[{ value: 'percentage', label: 'Reduce by %' }, { value: 'kilobytes', label: 'Target KB' }]} />
        {compressionTargetMode === 'percentage'
          ? <><label className="file-field"><span>Desired size reduction (%)</span><input type="number" min="1" max="95" step="1" value={compressionReduction} onChange={event => setCompressionReduction(event.target.value)} aria-invalid={!validCompressionTarget} /><small>1% to 95% of each original file.</small></label>
            <div className="img-chip-row" role="group" aria-label="Quick reductions">{[30, 50, 70, 90].map(value => <button key={value} type="button" className={`img-chip${compressionReduction === String(value) ? ' is-active' : ''}`} onClick={() => setCompressionReduction(String(value))}>−{value}%</button>)}</div></>
          : <><label className="file-field"><span>Target output size (KB)</span><input type="number" min="1" max="1000000" step="1" value={compressionTargetKb} onChange={event => setCompressionTargetKb(event.target.value)} aria-invalid={!validCompressionTarget} /><small>The closest result at or below this target is chosen when possible.</small></label>
            <div className="img-chip-row" role="group" aria-label="Quick target sizes">{[20, 50, 100, 200, 500].map(value => <button key={value} type="button" className={`img-chip${compressionTargetKb === String(value) ? ' is-active' : ''}`} onClick={() => setCompressionTargetKb(String(value))}>{value} KB</button>)}</div></>}
        <label className="file-field"><span>Maximum encoding quality · {Math.round(compressionMaxQuality * 100)}%</span><input type="range" min="0.4" max="1" step="0.05" value={compressionMaxQuality} onChange={event => setCompressionMaxQuality(Number(event.target.value))} /><small>Quality is reduced only as much as needed to approach the target, without resizing.</small></label>
        {outputFormat === 'jpeg' && <label className="file-field"><span>JPG background for transparent areas</span><input type="color" value={jpegBackground} onChange={event => setJpegBackground(event.target.value)} /></label>}
        <p className="img-note">PNG output is not offered here because browser re-encoding can increase file size and no lossless PNG optimizer is available; choose WebP to preserve transparency.</p>
      </>}
      {slug === 'image-resizer' && <>
        <div className="img-field"><span>Quick sizes</span><div className="img-chip-row" role="group" aria-label="Quick sizes">
          <button type="button" className="img-chip" onClick={() => { setResizeMode('dimensions'); setResizeWidth(600); setResizeHeight(600); setKeepRatio(false) }}>Passport<small>600 × 600</small></button>
          <button type="button" className="img-chip" onClick={() => { setResizeMode('dimensions'); setResizeWidth(300); setResizeHeight(300); setKeepRatio(false) }}>1 × 1<small>300 × 300</small></button>
          <button type="button" className="img-chip" onClick={() => { if (imageMeta) { setResizeMode('dimensions'); setResizeWidth(1080); setResizeHeight(Math.max(1, Math.round(1080 / imageMeta.width * imageMeta.height))) } }}>1080 wide</button>
          <button type="button" className="img-chip" onClick={() => { setResizeMode('dimensions'); setResizeWidth(1200); setResizeHeight(630); setKeepRatio(false) }}>1200 × 630</button>
          <button type="button" className="img-chip" onClick={() => { if (imageMeta) { setResizeMode('dimensions'); setResizeWidth(imageMeta.width); setResizeHeight(imageMeta.height) } }}>Original</button>
        </div><small>Passport photo dimensions vary by country. Check your application requirements before printing.</small></div>
        <ChipGroup label="Resize mode" value={resizeMode} onChange={value => setResizeMode(value as typeof resizeMode)} options={[{ value: 'dimensions', label: 'Dimensions' }, { value: 'percentage', label: 'Percentage' }]} />
        {resizeMode === 'percentage'
          ? <><label className="file-field"><span>Scale · {percentageValue}%</span><input type="range" min="10" max="300" step="5" value={Math.min(300, percentageValue)} onChange={event => setRangeInput(event.target.value)} /></label>
            <div className="img-chip-row" role="group" aria-label="Quick scales">{[25, 50, 75, 100, 150, 200].map(value => <button key={value} type="button" className={`img-chip${percentageValue === value ? ' is-active' : ''}`} onClick={() => setRangeInput(String(value))}>{value}%</button>)}</div></>
          : <><div className="file-settings-grid">
              <label className="file-field"><span>Width (px)</span><input type="number" min="1" max="12000" value={resizeWidth} onChange={event => { const width = Math.max(1, Math.min(12000, Number(event.target.value) || 1)); setResizeWidth(width); if (keepRatio && imageMeta) setResizeHeight(Math.max(1, Math.min(12000, Math.round(width / imageMeta.width * imageMeta.height)))) }} /></label>
              <label className="file-field"><span>Height (px)</span><input type="number" min="1" max="12000" value={resizeHeight} onChange={event => { const height = Math.max(1, Math.min(12000, Number(event.target.value) || 1)); setResizeHeight(height); if (keepRatio && imageMeta) setResizeWidth(Math.max(1, Math.min(12000, Math.round(height / imageMeta.height * imageMeta.width)))) }} /></label>
            </div>
            <ChipGroup label="Aspect ratio" value={keepRatio ? 'keep' : 'free'} onChange={value => setKeepRatio(value === 'keep')} options={[{ value: 'keep', label: 'Keep ratio' }, { value: 'free', label: 'Exact size' }]} />
            <ChipGroup label="When proportions differ" value={resizeFit} onChange={value => setResizeFit(value as typeof resizeFit)} options={[{ value: 'fill', label: 'Fill frame', detail: 'Crop, no stretch' }, { value: 'stretch', label: 'Stretch', detail: 'Exact, may distort' }]} />
            {resizeFit === 'fill'
              ? <p className="img-note">Drag the image on the preview up, down, left or right to bring the important part into the frame; pinch or use +/− to zoom.</p>
              : <p className="img-note">Stretch forces the exact size and can distort faces and shapes. Fill frame crops instead and keeps proportions true.</p>}</>}
        <ChipGroup label="Output format" value={outputFormat} onChange={setOutputFormat} options={formatOptions(true)} />
        <label className="file-field"><span>Encoding quality · {Math.round(quality * 100)}%</span><input type="range" min="0.3" max="1" step="0.05" value={quality} onChange={event => setQuality(Number(event.target.value))} /></label>
        <dl className="img-stats"><div><dt>Original</dt><dd>{imageMeta ? `${imageMeta.width} × ${imageMeta.height} px` : '—'}</dd></div><div><dt>Output</dt><dd>{targetWidth} × {targetHeight} px</dd></div></dl>
      </>}
      {slug === 'image-converter' && <>
        <ChipGroup label="Convert to" value={outputFormat === 'original' ? 'webp' : outputFormat} onChange={setOutputFormat} options={formatOptions(false)} />
        <label className="file-field"><span>Quality · {Math.round(quality * 100)}%</span><input type="range" min="0.3" max="1" step="0.05" value={quality} onChange={event => setQuality(Number(event.target.value))} /><small>Applies to JPG, WebP and AVIF. PNG is lossless and ignores quality.</small></label>
        {outputFormat === 'jpeg' && <label className="file-field"><span>JPG background for transparent areas</span><input type="color" value={jpegBackground} onChange={event => setJpegBackground(event.target.value)} /></label>}
        <p className="img-note">JPEG does not support transparency; transparent areas are flattened onto the background colour. Choose PNG or WebP to preserve transparency. Multiple images convert together and download as a ZIP.</p>
      </>}
      {slug === 'image-cropper' && <>
        <ChipGroup label="Aspect ratio" value={cropAspect} onChange={changeCropAspect} options={[{ value: 'free', label: 'Freeform' }, { value: '1:1', label: '1:1', detail: 'Square' }, { value: '4:5', label: '4:5' }, { value: '3:2', label: '3:2' }, { value: '4:3', label: '4:3' }, { value: '16:9', label: '16:9' }, { value: '9:16', label: '9:16' }]} />
        <ChipGroup label="Output format" value={outputFormat} onChange={setOutputFormat} options={formatOptions(true)} />
        <label className="file-field"><span>Encoding quality · {Math.round(quality * 100)}%</span><input type="range" min="0.3" max="1" step="0.05" value={quality} onChange={event => setQuality(Number(event.target.value))} /></label>
        <div className="img-action-row" role="group" aria-label="Move and zoom crop selection">
          <button type="button" className="img-secondary" aria-label="Move selection left" onClick={() => updateCropSelection({ ...crop, x: Math.max(0, crop.x - 0.02) })}>←</button>
          <button type="button" className="img-secondary" aria-label="Move selection right" onClick={() => updateCropSelection({ ...crop, x: Math.min(1 - crop.width, crop.x + 0.02) })}>→</button>
          <button type="button" className="img-secondary" aria-label="Move selection up" onClick={() => updateCropSelection({ ...crop, y: Math.max(0, crop.y - 0.02) })}>↑</button>
          <button type="button" className="img-secondary" aria-label="Move selection down" onClick={() => updateCropSelection({ ...crop, y: Math.min(1 - crop.height, crop.y + 0.02) })}>↓</button>
          <button type="button" className="img-secondary" aria-label="Zoom crop in" onClick={() => { const w = Math.max(0.05, crop.width / 1.2); const h = Math.max(0.05, crop.height / 1.2); updateCropSelection({ x: Math.max(0, Math.min(1 - w, crop.x + (crop.width - w) / 2)), y: Math.max(0, Math.min(1 - h, crop.y + (crop.height - h) / 2)), width: w, height: h }) }}>Zoom +</button>
          <button type="button" className="img-secondary" aria-label="Zoom crop out" onClick={() => { const w = Math.min(1, crop.width * 1.2); const h = Math.min(1, crop.height * 1.2); updateCropSelection({ x: Math.max(0, Math.min(1 - w, crop.x - (w - crop.width) / 2)), y: Math.max(0, Math.min(1 - h, crop.y - (h - crop.height) / 2)), width: w, height: h }) }}>Zoom −</button>
        </div>
        <div className="img-action-row"><button type="button" className="img-secondary" onClick={resetCropSelection}>Reset selection</button><button type="button" className="img-secondary" onClick={() => { setCrop({ x: 0, y: 0, width: 1, height: 1 }); setCropSelected(true) }}>Select all</button></div>
        <dl className="img-stats"><div><dt>Original</dt><dd>{imageMeta ? `${imageMeta.width} × ${imageMeta.height} px` : '—'}</dd></div><div><dt>Selection</dt><dd>{imageMeta ? `${Math.round(crop.width * imageMeta.width)} × ${Math.round(crop.height * imageMeta.height)} px` : '—'}</dd></div></dl>
        <p className="img-note">Centre guides appear when the selection (or watermark) is centred. Handles hide when you click outside the selection or press Esc; click the selection to show them again.</p>
      </>}
      {slug === 'favicon-generator' && <>
        <div className="img-field"><span>PNG sizes to generate</span><div className="img-chip-row" role="group" aria-label="Favicon sizes">
          {FAVICON_SIZE_OPTIONS.map(size => <button key={size} type="button" className={`img-chip${faviconSizes.includes(size) ? ' is-active' : ''}`} aria-pressed={faviconSizes.includes(size)} onClick={() => setFaviconSizes(current => current.includes(size) ? (current.length > 1 ? current.filter(item => item !== size) : current) : [...current, size].sort((a, b) => a - b))}>{size}px</button>)}
        </div><small>180px is the Apple touch icon; 192px and 512px suit Android/PWA. The ICO bundle always contains 16, 32, 48 and 64px.</small></div>
        <div className="img-action-row"><button type="button" className="img-secondary" onClick={() => setFaviconSizes(FAVICON_SIZE_OPTIONS)}>All sizes</button><button type="button" className="img-secondary" onClick={() => setFaviconSizes([16, 32, 48, 180, 512])}>Standard set</button></div>
        <ChipGroup label="Icon shape" value={faviconMask} onChange={value => setFaviconMask(value as typeof faviconMask)} options={[{ value: 'none', label: 'Square' }, { value: 'rounded', label: 'Rounded' }, { value: 'circle', label: 'Circle' }]} />
        <label className="file-field"><span>Padding · {faviconPadding}%</span><input type="range" min="0" max="40" step="2" value={faviconPadding} onChange={event => setFaviconPadding(Number(event.target.value))} /></label>
        <div className="img-field"><span>Background</span><div className="img-chip-row" role="group" aria-label="Favicon background">
          <button type="button" className={`img-chip${faviconBackground === 'transparent' ? ' is-active' : ''}`} aria-pressed={faviconBackground === 'transparent'} onClick={() => setFaviconBackground('transparent')}>Transparent</button>
          {['#ffffff', '#142338', '#087e64', '#d8b66e'].map(color => <button key={color} type="button" className={`img-chip${faviconBackground === color ? ' is-active' : ''}`} aria-pressed={faviconBackground === color} aria-label={`Background ${color}`} onClick={() => setFaviconBackground(color)}><span style={{ display: 'inline-block', width: 14, height: 14, borderRadius: 999, background: color, border: '1px solid rgba(0,0,0,.2)', verticalAlign: -2 }} /></button>)}
          <label className="img-chip" style={{ cursor: 'pointer' }}>Custom <input type="color" aria-label="Custom favicon background" value={faviconBackground === 'transparent' ? '#ffffff' : faviconBackground} onChange={event => setFaviconBackground(event.target.value)} style={{ width: 22, height: 18, padding: 0, border: 'none', background: 'none', verticalAlign: -4 }} /></label>
        </div><small>Circle/rounded masks clip the icon corners; padding keeps the logo clear of the edges at small sizes.</small></div>
        <p className="img-note">Drag the image on the preview to position it inside the square; pinch or use +/− to zoom. Your logo is fitted inside each square without stretching. Keep important details centred because small icons have limited space. A square source of at least 512 × 512 px gives the sharpest result.</p>
      </>}
      {slug === 'social-media-resizer' && <>
        <ChipGroup label="Platform" value={socialPlatform} onChange={platform => { setSocialPlatform(platform); const first = socialImagePresets.find(item => item.platform === platform); if (first) setSocialPreset(first.id) }} options={Array.from(new Set(socialImagePresets.map(item => item.platform))).map(platform => ({ value: platform, label: platform }))} />
        <div className="img-field"><span>Preset</span><div className="img-preset-grid" role="group" aria-label="Social media presets">
          {socialImagePresets.filter(item => item.platform === socialPlatform).map(item => <button key={item.id} type="button" className={`img-preset-card${item.id === socialPreset ? ' is-active' : ''}`} aria-pressed={item.id === socialPreset} onClick={() => setSocialPreset(item.id)}><span className="img-preset-shape" style={{ aspectRatio: `${item.width} / ${item.height}`, width: item.width >= item.height ? 44 : Math.max(16, Math.round(44 * item.width / item.height)) }} />{item.name}<small>{item.width} × {item.height}</small></button>)}
        </div></div>
        <ChipGroup label="Image fit" value={socialFit} onChange={value => setSocialFit(value as typeof socialFit)} options={[{ value: 'fill', label: 'Fill & crop' }, { value: 'fit', label: 'Fit + background' }]} />
        {socialFit === 'fill'
          ? <><label className="file-field"><span>Horizontal crop position · {socialX}%</span><input type="range" min="0" max="100" value={socialX} onChange={event => changeFrame({ ...frame, x: Number(event.target.value) })} /></label>
            <label className="file-field"><span>Vertical crop position · {socialY}%</span><input type="range" min="0" max="100" value={socialY} onChange={event => changeFrame({ ...frame, y: Number(event.target.value) })} /></label></>
          : <label className="file-field"><span>Background colour</span><input type="color" value={socialBackground} onChange={event => setSocialBackground(event.target.value)} /></label>}
        <label className="file-field"><span>Zoom · {Math.round(frame.zoom * 100)}%</span><input type="range" min="1" max="4" step="0.05" value={frame.zoom} aria-label="Zoom" onChange={event => changeFrame({ ...frame, zoom: Number(event.target.value) })} /><small>Or drag the image on the preview to position it and pinch to zoom.</small></label>
        <ChipGroup label="Output format" value={outputFormat} onChange={setOutputFormat} options={formatOptions(true)} />
        <label className="file-field"><span>Encoding quality · {Math.round(quality * 100)}%</span><input type="range" min="0.3" max="1" step="0.05" value={quality} onChange={event => setQuality(Number(event.target.value))} /></label>
        <dl className="img-stats"><div><dt>Preset</dt><dd>{activePreset.platform} · {activePreset.name}</dd></div><div><dt>Output</dt><dd>{activePreset.width} × {activePreset.height} px</dd></div></dl>
      </>}
      {slug === 'background-remover' && <>
        <ChipGroup label="Removal mode" value={backgroundMode} onChange={value => setBackgroundMode(value as typeof backgroundMode)} options={[
          { value: 'people', label: 'AI People', detail: 'Fast · 13 MB model' },
          { value: 'hd', label: 'AI HD', detail: 'Products & objects · 98 MB model' },
          { value: 'solid', label: 'Solid color', detail: 'No download' },
        ]} />
        <p className="img-note">{backgroundMode === 'people'
          ? 'Best for portraits and people, including hair detail. The 13 MB AI model downloads once, then runs privately in your browser — your photo is never uploaded. For products or objects, use AI HD.'
          : backgroundMode === 'hd'
            ? 'Best for products, objects and general scenes. The 98 MB AI model downloads once (then cached) and runs privately in your browser — your photo is never uploaded. It uses WebGPU when available; on CPU it can take a while.'
            : 'Colour-based removal for flat, evenly lit backgrounds (logos, plain walls). No model download; busy scenes will not separate cleanly — use an AI mode for photos.'}</p>
        {backgroundMode === 'solid' && <label className="file-field"><span>Background tolerance · {backgroundTolerance}</span><input type="range" min="0" max="160" step="1" value={backgroundTolerance} aria-label="Background tolerance" onChange={event => setBackgroundTolerance(Number(event.target.value))} /><small>Raise it if background colour remains; lower it if parts of the subject disappear.</small></label>}
        <label className="file-field"><span>{backgroundMode === 'solid' ? 'Edge softness' : 'Edge feather'} · {backgroundEdge}</span><input type="range" min="1" max="80" step="1" value={backgroundEdge} aria-label={backgroundMode === 'solid' ? 'Edge softness' : 'Edge feather'} onChange={event => setBackgroundEdge(Number(event.target.value))} /><small>{backgroundMode === 'solid' ? 'Feathers the cut-out boundary so it blends naturally on a new background.' : 'Softens the AI cut-out boundary. The default keeps hair detail; raise it only if edges look too crisp.'}</small></label>
        <div className="img-field"><span>Background output</span><div className="img-chip-row" role="group" aria-label="Background output">
          <button type="button" className={`img-chip${backgroundReplacement === 'transparent' ? ' is-active' : ''}`} aria-pressed={backgroundReplacement === 'transparent'} onClick={() => setBackgroundReplacement('transparent')}>Transparent</button>
          {[['#ffffff', 'White'], ['#000000', 'Black'], ['#087e64', 'Green']].map(([color, label]) => <button key={color} type="button" className={`img-chip${backgroundReplacement === color ? ' is-active' : ''}`} aria-pressed={backgroundReplacement === color} onClick={() => setBackgroundReplacement(color)}><span style={{ display: 'inline-block', width: 14, height: 14, borderRadius: 999, background: color, border: '1px solid rgba(0,0,0,.2)', verticalAlign: -2 }} /> {label}</button>)}
          <label className={`img-chip${backgroundReplacement === 'custom' ? ' is-active' : ''}`} style={{ cursor: 'pointer' }}>Custom <input type="color" aria-label="Custom replacement background colour" value={backgroundColor} onChange={event => { setBackgroundColor(event.target.value); setBackgroundReplacement('custom') }} style={{ width: 22, height: 18, padding: 0, border: 'none', background: 'none', verticalAlign: -4 }} /></label>
        </div><small>Transparent keeps the cut-out on a checkerboard preview; a colour replaces the background in the download.</small></div>
        <ChipGroup label="Output format" value={outputFormat === 'webp' ? 'webp' : 'png'} onChange={setOutputFormat} options={[{ value: 'png', label: 'PNG', detail: 'Lossless transparency' }, { value: 'webp', label: 'WebP', detail: formats.includes('webp') ? 'Smaller file' : 'Not supported here', disabled: !formats.includes('webp') }]} />
        {outputFormat === 'webp' && <label className="file-field"><span>WebP quality · {Math.round(quality * 100)}%</span><input type="range" min="0.3" max="1" step="0.05" value={quality} onChange={event => setQuality(Number(event.target.value))} /></label>}
        <p className="img-note">Multiple images are processed one by one. Compare Original and Result before downloading. AI models: MODNet (Apache License 2.0) for people and BiRefNet (MIT License) for HD, running locally via ONNX Runtime Web.</p>
      </>}
      {slug !== 'favicon-generator' && adjustControls}
      <div className="img-action-row"><button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{busy ? 'Processing…' : processLabel}</button></div>
    </>
    const watermarkPanel = <>
      <h3>Watermark</h3>
      <WatermarkControls value={studioWatermark} onChange={changeWatermark} placeholder="e.g. © Your brand" note={slug === 'image-cropper' && outputs.length > 0 ? 'The cropped result is your base — add or move the watermark on it, and it appears in the preview, full preview and download automatically. Edit again returns to the selection on the original.' : slug === 'favicon-generator' ? 'Optional. The watermark is drawn on the square icon before resizing — at 16px it may be unreadable, so check the smallest sizes. Drag it on the preview to position it.' : slug === 'image-to-base64' ? 'Optional. Encoding re-encodes the image as PNG with the watermark included; decoding applies it to the downloaded image. Drag it on the preview to position it.' : 'Optional text or image watermark, included in the downloaded file without editing handles. Drag it on the preview to move, resize or rotate it; centre guides appear when it is centred.'} />
      <div className="img-action-row"><button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{busy ? 'Processing…' : processLabel}</button></div>
    </>
    const shapesPanel = <>
      <h3>Shapes</h3>
      <ShapePackControls shapes={shapes} selectedId={selectedShape} onChange={changeShapes} frameAspect={slug === 'image-cropper' && imageMeta ? (crop.width * imageMeta.width) / Math.max(1, crop.height * imageMeta.height) : frameWidth / Math.max(1, frameHeight)} note={slug === 'image-cropper' && outputs.length > 0 ? 'The cropped result is your base — add or move shapes on it, and they appear in the preview, full preview and download automatically. Edit again returns to the selection on the original.' : slug === 'image-cropper' ? 'Shapes sit inside the crop selection and are baked into the cropped download exactly as previewed — handles and centre guides never export.' : slug === 'favicon-generator' ? 'Shapes are drawn on the square icon before resizing — check the smallest sizes, where fine shapes may disappear. Handles never export.' : slug === 'image-to-base64' ? 'Shapes are baked into the image before encoding (or onto the decoded download) exactly as previewed — handles never export.' : 'Shapes are baked into the downloaded image exactly as previewed — handles and centre guides never export.'} />
      <div className="img-action-row"><button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{busy ? 'Processing…' : processLabel}</button></div>
    </>
    const textPanel = <>
      <h3>Text</h3>
      <TextPackControls texts={texts} selectedId={selectedText} onChange={changeTexts} note="Text is included in the preview, full preview and download exactly as placed — font, colour, size, bold/italic and rotation. Adding or editing text after processing updates the result automatically, no need to run the tool again." />
    </>
    const exportPanel = <>
      <h3>Export</h3>
      {busy && <div ref={progressRef} data-progress-anchor="true" className="processing-status" role="status" aria-live="polite"><div className="processing-label"><span>{status || 'Processing locally'}</span>{progress !== null && <strong>{progress}%</strong>}</div>{progress !== null ? <progress max={100} value={progress} aria-label={`${status}: ${progress}%`} /> : <span className="processing-indeterminate" aria-hidden="true" />}</div>}
      {busy && slug === 'background-remover' && backgroundMode !== 'solid' && <div className="img-action-row"><button type="button" className="img-secondary" onClick={() => bgAbortRef.current?.abort()}>Cancel AI processing</button></div>}
      {error && <p className="file-error" role="alert">{error}</p>}
      {status && !busy && <p className="processing-complete" role="status"><Check size={16} />{status}</p>}
      <div className="img-action-row">
        <button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{busy ? 'Processing…' : processLabel}</button>
        {(files.length > 0 || base64Input) && <button type="button" className="img-secondary" disabled={busy} onClick={() => { void updateFiles([]); setBase64Input(''); setBase64OutputText(''); setDecodedMeta(null); setOutputs([]); setStatus(''); setError(''); setShapes([]); setSelectedShape(null); setTexts([]); setSelectedText(null); setCleanOutputs([]); setPreviewChoice('source'); setStudioPanel('upload') }}><X size={15} /> Reset</button>}
        {outputs.length > 1 && !outputsStale && <button type="button" className="img-secondary" disabled={zipBusy || decorating} onClick={() => void downloadZip()}><FileArchive size={15} />{zipBusy ? 'Preparing ZIP…' : 'Download all as ZIP'}</button>}
        {outputs.length > 0 && !outputsStale && <button type="button" className="img-secondary" disabled={busy} onClick={editAgain}>Edit again</button>}
      </div>
      {slug === 'image-compressor' && !outputsStale && compressionStats.length > 0 && <dl className="img-stats">{compressionStats.map(({ output, original, saved, reduction, size, format, compressionStatus }) => <div key={output.name}><dt>{original?.name || output.name}</dt><dd>{formatFileSize(original?.size || 0)} → {formatFileSize(output.blob.size)}{saved > 0 ? ` · saved ${formatFileSize(saved)} (${reduction.toFixed(1)}%)` : ''} · {format}{size ? ` · ${size.width} × ${size.height}` : ''}{compressionStatus ? ` · ${compressionStatus}` : ''}</dd></div>)}</dl>}
      {slug === 'image-to-base64' && base64Mode === 'encode' && outputs.length > 0 && !outputsStale && <>
        <dl className="img-stats"><div><dt>Image</dt><dd>{files[0] ? formatFileSize(files[0].size) : '—'}</dd></div><div><dt>Base64 text</dt><dd>{formatFileSize(outputs[0].blob.size)}</dd></div></dl>
        <div className="img-action-row"><button type="button" className="img-secondary" onClick={async () => { try { await navigator.clipboard.writeText(base64OutputText); setCopied(true); window.setTimeout(() => setCopied(false), 1500) } catch { setError('Clipboard access was unavailable. Select and copy the text preview instead.') } }}>{copied ? <Check size={15} /> : <Clipboard size={15} />} {copied ? 'Copied' : 'Copy data URL'}</button><button type="button" className="img-secondary" onClick={async () => { try { await navigator.clipboard.writeText(base64OutputText.replace(/^data:[^,]+,/, '')); setCopied(true); window.setTimeout(() => setCopied(false), 1500) } catch { setError('Clipboard access was unavailable. Select and copy the text preview instead.') } }}><Clipboard size={15} /> Copy raw Base64</button></div>
        <div className="img-base64-text" aria-label="Base64 output preview">{base64OutputText.slice(0, 4000)}{base64OutputText.length > 4000 ? '…' : ''}</div>
      </>}
      {outputs.length > 0 && !outputsStale && <div className="img-output-list">{outputs.map(output => <StudioOutputCard key={output.name} output={output} disabled={decorating} />)}</div>}
      {slug === 'favicon-generator' && faviconTags && !outputsStale && <div className="file-field favicon-tags"><span>HTML favicon tags</span><textarea rows={6} readOnly value={faviconTags} /><button type="button" className="img-secondary" onClick={async () => { try { await navigator.clipboard.writeText(faviconTags); setCopied(true); window.setTimeout(() => setCopied(false), 1500) } catch { setError('Clipboard access was unavailable. Select and copy the tags instead.') } }}><Clipboard size={15} /> {copied ? 'Copied' : 'Copy tags'}</button></div>}
      {outputsStale && !busy && <p className="img-note">Settings changed since this result was made, so its download is withdrawn. Tap {processLabel} again to update it.</p>}
      {outputs.length === 0 && !busy && <p className="img-note">Run {processLabel.toLowerCase()} to preview the actual output here before downloading. Nothing is uploaded.</p>}
    </>
    return <>
      <ImageStudioShell
        slug={slug}
        title={tool.name}
        subtitle="Private, in-browser processing · files stay on this device"
        icon={<ImagePlus size={18} />}
        panels={panels}
        activePanel={studioPanel}
        onPanelChange={setStudioPanel}
        progressActive={progressRun}
        progressPanelId="export"
        focusRequest={focusRequest}
        hideStepNav
        panelFooter={(files.length > 0 || (slug === 'image-to-base64' && base64Input.trim())) ? <>
          {busy
            ? <button type="button" className="img-primary" disabled>Processing… watch progress above</button>
            : decorating
              ? <button type="button" className="img-primary" disabled>Updating download with watermark/shapes/text…</button>
            : outputs.length > 0 && !outputsStale
              ? <button type="button" className="img-primary" onClick={() => focusPanel('export')}><Download size={16} /> Step 3 · Download result</button>
              : <button type="button" className="img-primary" onClick={() => void process()} disabled={!canProcess}>{outputsStale ? `${processLabel} again` : processLabel}</button>}
          <small>{busy ? 'Keep this tab open.' : outputsStale ? 'Settings changed since the last result. Re-run so the download matches.' : outputs.length > 0 ? 'Result ready in Step 3.' : 'Settings are preselected. Change only what you need, then tap this button.'}</small>
        </> : undefined}
        headerAction={<>{undoRedoButtons}<button type="button" className="img-gold-primary" onClick={() => focusPanel(outputs.length > 0 && !outputsStale ? 'export' : files.length > 0 && slug !== 'image-to-base64' ? 'settings' : 'upload')}><Download size={15} /> {outputs.length > 0 && !outputsStale ? 'Download' : files.length > 0 ? 'Options' : 'Upload'}</button></>}
        stageLabel={showingCompare ? 'Compare preview' : showingAnyResult ? 'Result preview' : slug === 'image-cropper' ? 'Crop preview' : 'Live preview'}
        stageActions={<>
          {outputs.length > 0 && !outputsStale && (slug === 'background-remover'
            ? <div className="img-chip-row" role="group" aria-label="Compare original and result">
                <button type="button" className={`img-chip${previewChoice === 'compare' ? ' is-active' : ''}`} aria-pressed={previewChoice === 'compare'} onClick={() => { setPreviewChoice('compare'); setCompare(50) }}>Compare</button>
                <button type="button" className={`img-chip${previewChoice === 'result' ? ' is-active' : ''}`} aria-pressed={previewChoice === 'result'} onClick={() => setPreviewChoice('result')}>Result</button>
                <button type="button" className={`img-chip${previewChoice === 'source' ? ' is-active' : ''}`} aria-pressed={previewChoice === 'source'} onClick={() => setPreviewChoice('source')}>Original</button>
              </div>
            : showingAnyResult
              ? <button type="button" className="img-chip" onClick={editAgain}>Edit again</button>
              : <button type="button" className="img-chip" onClick={() => setPreviewChoice('result')}>View result</button>)}
          {fullPreviewUrl && <FullPreviewButton onClick={() => setFullPreviewOpen(true)} />}
        </>}
        preview={preview}
        stageUpload={slug === 'image-to-base64' && base64Mode === 'decode' ? undefined : stageUpload}
      >
        {studioPanel === 'upload' ? uploadPanel : studioPanel === 'settings' ? settingsPanel : studioPanel === 'watermark' ? watermarkPanel : studioPanel === 'shapes' ? shapesPanel : studioPanel === 'text' ? textPanel : exportPanel}
      </ImageStudioShell>
      {fullPreviewOpen && fullPreviewUrl && <ImageFullPreview title={`${tool.name} — full preview`} caption={showingFaviconResult ? `Largest generated icon (${largestFavicon?.name || 'source'}) at its true proportions.` : showingResult || (slug === 'image-to-base64' && base64Mode === 'decode' && previewChoice === 'result') ? 'Processed result at its true proportions.' : 'Source image with watermark at its true proportions.'} onClose={() => setFullPreviewOpen(false)}>
        <FullPreviewFrame width={frameWidth} height={frameHeight} className={slug === 'image-resizer' && !showingResult && resizeFit === 'stretch' ? 'img-full-frame-fill' : ''}>
          <img src={fullPreviewUrl} alt={`${tool.name} full preview`} style={framingTool && !showingResult ? { objectFit: slug === 'favicon-generator' && frame.zoom === 1 ? 'contain' : slug === 'social-media-resizer' && socialFit === 'fit' && frame.zoom === 1 ? 'contain' : 'cover', objectPosition: `${frame.x}% ${frame.y}%`, transform: `scale(${frame.zoom})`, transformOrigin: `${frame.x}% ${frame.y}%`, background: slug === 'social-media-resizer' && socialFit === 'fit' ? socialBackground : undefined } : undefined} />
          {!showingFaviconResult && hasWatermark(studioWatermark) && <WatermarkOverlay value={fullWatermark} onChange={changeWatermark} interactive={false} color="#ffffff" />}
          {!showingFaviconResult && shapes.length > 0 && <ShapePackOverlay shapes={fullShapes} interactive={false} />}
          {!showingFaviconResult && texts.length > 0 && <TextPackOverlay texts={fullTexts} interactive={false} />}
        </FullPreviewFrame>
      </ImageFullPreview>}
    </>
  }

  return <div className="file-tool-box">
    <div className="file-tool-heading"><div><span className="eyebrow">PRIVATE, IN-BROWSER PROCESSING</span><h2>Choose files and set options</h2><p>Your files stay on this device. Nothing is uploaded.</p></div></div>
    {slug === 'image-to-base64' && <fieldset className="file-mode-options"><legend>Choose a task</legend><label><input type="radio" name="base64Mode" checked={base64Mode === 'encode'} onChange={() => setBase64Mode('encode')}/> Image to Base64</label><label><input type="radio" name="base64Mode" checked={base64Mode === 'decode'} onChange={() => setBase64Mode('decode')}/> Decode Base64 image</label></fieldset>}
    {!(slug === 'image-to-base64' && base64Mode === 'decode') && <BrandedFilePicker files={files} onAdd={addFiles} onRemove={removeFile} onMove={isMulti && files.length > 1 ? moveFile : undefined} multiple={isMulti} accept={accept} label={uploadLabel} helper={uploadHelper} error={error && !files.length ? error : undefined}/>}
    {slug === 'image-to-base64' && base64Mode === 'decode' && <label className="file-field"><span>Paste an image data URL or Base64 string</span><textarea rows={5} value={base64Input} onChange={event => { setBase64Input(event.target.value); setError('') }} placeholder="data:image/png;base64,…" spellCheck={false}/><small>Supported image data URLs: PNG, JPG, WebP, and AVIF where supported.</small></label>}

    {selectedMeta.length > 0 && <div className="file-meta-grid">{selectedMeta.map(({ file, detail }) => <div className="file-meta-card" key={fileKey(file)}><span>{file.name}</span><strong>{formatFileSize(file.size)}</strong><small>{detail?.pages ? `${detail.pages} pages` : detail?.width ? `${detail.width} × ${detail.height} px` : isPdf ? 'Reading page count…' : 'Reading dimensions…'}</small></div>)}</div>}

    {isPdf && slug === 'merge-pdf' && <div className="file-settings-grid"><p className="file-hint full-span">Use the up and down controls beside each file to set the merge order. Page counts appear after each PDF is read.</p></div>}
    {isPdf && slug === 'split-pdf' && pageCount > 0 && <div className="file-settings-grid"><label className="file-field full-span"><span>Page range</span><div className="file-inline-control"><input value={pageRange} onChange={event => setPageRange(event.target.value)} placeholder="1-3, 5" aria-label="Page range to extract"/><button type="button" className="secondary-button" onClick={applyRange}>Use range</button></div><small>Enter pages like 1-3, 5. Or select pages in the preview below.</small></label><div className="file-action-row full-span"><button type="button" className="secondary-button" onClick={() => setSelectedPages(Array.from({ length: pageCount }, (_, index) => index + 1))}>Select all pages</button><button type="button" className="secondary-button" onClick={() => setSelectedPages([])}>Clear selection</button><span>{selectedCount} of {pageCount} pages selected</span></div></div>}
    {isPdf && slug === 'compress-pdf' && <div className="file-settings-grid"><label className="file-field"><span>Compression level</span><select value={compression} onChange={event => setCompression(event.target.value as typeof compression)}><option value="low">Low compression — higher quality</option><option value="medium">Medium compression — balanced</option><option value="high">High compression — smaller file</option></select></label><p className="file-hint">This browser-based method rasterizes page content to JPEG images. Text will no longer be selectable or searchable. Scanned documents may shrink more than already optimized PDFs.</p></div>}
    {slug === 'jpg-to-pdf' && <div className="file-settings-grid"><label className="file-field"><span>Page size</span><select value={pageSize} onChange={event => setPageSize(event.target.value as typeof pageSize)}><option value="a4">A4</option><option value="letter">Letter</option><option value="fit">Fit to image</option></select></label><label className="file-field"><span>Orientation</span><select value={orientation} onChange={event => setOrientation(event.target.value as typeof orientation)}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label><label className="file-field"><span>Margins (mm)</span><input type="number" min="0" max="40" value={margin} onChange={event => setMargin(Math.max(0, Math.min(40, Number(event.target.value) || 0)))}/></label><label className="file-field"><span>Image scaling</span><select value={scaling} onChange={event => setScaling(event.target.value as typeof scaling)}><option value="fit">Fit inside page</option><option value="fill">Fill page</option></select></label></div>}
    {isPdf && slug === 'pdf-to-jpg' && <div className="file-settings-grid"><label className="file-field"><span>Output resolution</span><select value={resolution} onChange={event => setResolution(Number(event.target.value))}><option value={1}>72 DPI</option><option value={2}>144 DPI</option><option value={3}>216 DPI</option></select></label><label className="file-field"><span>JPG quality · {Math.round(quality * 100)}%</span><input type="range" min="0.45" max="1" step="0.05" value={quality} onChange={event => setQuality(Number(event.target.value))}/></label><div className="file-action-row full-span"><span>{selectedCount} of {pageCount} pages selected</span><button type="button" className="secondary-button" onClick={() => setSelectedPages(Array.from({ length: pageCount }, (_, index) => index + 1))}>Select all</button><button type="button" className="secondary-button" onClick={() => setSelectedPages([])}>Clear</button></div></div>}
    {isPdf && slug === 'rotate-pdf' && <div className="file-settings-grid"><div className="file-action-row full-span"><button type="button" className="secondary-button" onClick={() => setRotations(Object.fromEntries(Array.from({ length: pageCount }, (_, index) => [index + 1, ((rotations[index + 1] || 0) + 270) % 360])))}><RotateCcw size={15}/> Rotate all left</button><button type="button" className="secondary-button" onClick={() => setRotations(Object.fromEntries(Array.from({ length: pageCount }, (_, index) => [index + 1, ((rotations[index + 1] || 0) + 90) % 360])))}><RotateCw size={15}/> Rotate all right</button></div></div>}
    {isPdf && slug === 'add-page-numbers' && <div className="file-settings-grid"><label className="file-field"><span>Starting number</span><input type="number" min="1" value={pageNumberStart} onChange={event => setPageNumberStart(Math.max(1, Number(event.target.value) || 1))}/></label><label className="file-field"><span>Font size</span><input type="number" min="6" max="48" value={numberSize} onChange={event => setNumberSize(Math.max(6, Math.min(48, Number(event.target.value) || 12)))}/></label><label className="file-field"><span>Placement</span><select value={numberPosition} onChange={event => setNumberPosition(event.target.value as typeof numberPosition)}><option value="top">Top</option><option value="bottom">Bottom</option></select></label><label className="file-field"><span>Alignment</span><select value={numberAlign} onChange={event => setNumberAlign(event.target.value as typeof numberAlign)}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label><label className="file-field"><span>Text color</span><input type="color" value={numberColor} onChange={event => setNumberColor(event.target.value)}/></label><div className="file-action-row"><span>{selectedCount} of {pageCount} pages selected</span><button type="button" className="secondary-button" onClick={() => setSelectedPages(Array.from({ length: pageCount }, (_, index) => index + 1))}>Number all pages</button></div></div>}
    {isPdf && slug === 'pdf-watermark' && <><fieldset className="file-mode-options"><legend>Watermark type</legend><label><input type="radio" name="watermarkType" checked={watermarkType === 'text'} onChange={() => setWatermarkType('text')}/> Text watermark</label><label><input type="radio" name="watermarkType" checked={watermarkType === 'image'} onChange={() => setWatermarkType('image')}/> Image watermark</label></fieldset>{watermarkType === 'image' && <BrandedFilePicker files={watermarkFile} onAdd={setWatermarkFile} onRemove={() => setWatermarkFile([])} accept=".jpg,.jpeg,.png,image/jpeg,image/png" label="Choose Watermark Image" helper="JPG or PNG · up to 12 MB" maxBytes={12 * 1024 * 1024}/>}<div className="file-settings-grid">{watermarkType === 'text' && <label className="file-field"><span>Watermark text</span><input value={watermarkText} onChange={event => setWatermarkText(event.target.value)} placeholder="CONFIDENTIAL"/></label>}{watermarkType === 'text' && <label className="file-field"><span>Font size</span><input type="number" min="8" max="120" value={watermarkSize} onChange={event => setWatermarkSize(Math.max(8, Math.min(120, Number(event.target.value) || 36)))}/></label>}{watermarkType === 'text' && <label className="file-field"><span>Text color</span><input type="color" value={watermarkColor} onChange={event => setWatermarkColor(event.target.value)}/></label>}<label className="file-field"><span>Opacity · {Math.round(watermarkOpacity * 100)}%</span><input type="range" min="0.05" max="1" step="0.05" value={watermarkOpacity} onChange={event => setWatermarkOpacity(Number(event.target.value))}/></label><label className="file-field"><span>Rotation</span><input type="number" min="-180" max="180" value={watermarkRotation} onChange={event => setWatermarkRotation(Math.max(-180, Math.min(180, Number(event.target.value) || 0)))}/></label><label className="file-field"><span>Position preset</span><select value={watermarkPosition} onChange={event => { const value = event.target.value as typeof watermarkPosition; setWatermarkPosition(value); const points = { center: [50, 50], 'top-left': [20, 20], 'top-right': [80, 20], 'bottom-left': [20, 80], 'bottom-right': [80, 80] } as const; setWatermarkX(points[value][0]); setWatermarkY(points[value][1]) }}><option value="center">Center</option><option value="top-left">Top left</option><option value="top-right">Top right</option><option value="bottom-left">Bottom left</option><option value="bottom-right">Bottom right</option></select></label><label className="file-field"><span>Horizontal position · {watermarkX}%</span><input type="range" min="0" max="100" value={watermarkX} onChange={event => setWatermarkX(Number(event.target.value))}/></label><label className="file-field"><span>Vertical position · {watermarkY}%</span><input type="range" min="0" max="100" value={watermarkY} onChange={event => setWatermarkY(Number(event.target.value))}/></label><div className="file-action-row full-span"><span>{selectedCount} of {pageCount} pages selected</span><button type="button" className="secondary-button" onClick={() => setSelectedPages(Array.from({ length: pageCount }, (_, index) => index + 1))}>Apply to all pages</button></div></div>{thumbnails.length > 0 && <div className="file-settings-grid full-span"><p className="file-hint full-span">Preview the first selected page. Drag the watermark to move it, use the circular handle to rotate, or focus it and use arrow keys for precise placement.</p><div className="pdf-watermark-preview"><img src={(thumbnails.find(page => page.page === (selectedPages[0] || 1)) || thumbnails[0]).src} alt={`Preview of PDF page ${selectedPages[0] || 1}`}/>{(watermarkType === 'text' ? Boolean(watermarkText.trim()) : Boolean(watermarkImageUrl)) && <WatermarkPositioner x={watermarkX} y={watermarkY} rotation={watermarkRotation} onMove={(x, y) => { setWatermarkX(x); setWatermarkY(y); setWatermarkPosition('center') }} onRotate={setWatermarkRotation} label="PDF watermark">{watermarkType === 'image' ? <img src={watermarkImageUrl} alt="" draggable={false} style={{ opacity: watermarkOpacity }}/> : <span style={{ color: watermarkColor, opacity: watermarkOpacity, fontSize: `${Math.min(watermarkSize, 48)}px` }}>{watermarkText}</span>}</WatermarkPositioner>}</div></div>}{watermarkType === 'image' && <div className="optional-watermark-upload"><p className="file-hint">Choose one image watermark. It will be used instead of text.</p><BrandedFilePicker files={watermarkFile} onAdd={setWatermarkFile} onRemove={() => setWatermarkFile([])} accept=".png,.jpg,.jpeg,image/png,image/jpeg" label="Choose Watermark Image" helper="PNG or JPG · applied only when Image watermark is selected" maxBytes={20 * 1024 * 1024}/></div>}</>}

    {!isPdf && slug === 'image-compressor' && <div className="file-settings-grid"><label className="file-field"><span>Output format</span><select value={outputFormat} onChange={event => setOutputFormat(event.target.value)}>{formats.filter(format => ['jpeg','webp'].includes(format)).map(format => <option value={format} key={format}>{FORMAT_NAMES[format]}</option>)}</select></label><div className="compression-target-mode full-span" role="group" aria-label="Compression target mode"><button type="button" className={compressionTargetMode === 'percentage' ? 'is-active' : ''} aria-pressed={compressionTargetMode === 'percentage'} onClick={() => setCompressionTargetMode('percentage')}>Reduce by percentage</button><button type="button" className={compressionTargetMode === 'kilobytes' ? 'is-active' : ''} aria-pressed={compressionTargetMode === 'kilobytes'} onClick={() => setCompressionTargetMode('kilobytes')}>Target file size</button></div>{compressionTargetMode === 'percentage' ? <label className="file-field"><span>Desired size reduction (%)</span><input type="number" min="1" max="95" step="1" value={compressionReduction} onChange={event => setCompressionReduction(event.target.value)} aria-invalid={!validCompressionTarget}/><small>Choose a reduction from 1% to 95% of each original file.</small></label> : <label className="file-field"><span>Target output size (KB)</span><input type="number" min="1" max="1000000" step="1" value={compressionTargetKb} onChange={event => setCompressionTargetKb(event.target.value)} aria-invalid={!validCompressionTarget}/><small>We&apos;ll choose the closest browser-encoded result at or below this target when possible.</small></label>}<label className="file-field"><span>Maximum encoding quality · {Math.round(compressionMaxQuality * 100)}%</span><input type="range" min="0.4" max="1" step="0.05" value={compressionMaxQuality} onChange={event => setCompressionMaxQuality(Number(event.target.value))}/><small>Quality is reduced only as much as needed to approach the selected target.</small></label>{outputFormat === 'jpeg' && <label className="file-field"><span>JPG background for transparent areas</span><input type="color" value={jpegBackground} onChange={event => setJpegBackground(event.target.value)}/></label>}<p className="file-hint full-span">JPG and WebP use iterative quality adjustment to approach your target without resizing. PNG output is not offered here because browser re-encoding can increase file size and no lossless PNG optimizer is available; choose WebP to preserve transparency.</p></div>}
    {!isPdf && slug === 'image-resizer' && <div className="file-settings-grid"><div className="file-field full-span"><span>Quick sizes</span><div className="file-action-row"><button type="button" className="secondary-button" onClick={() => { setResizeMode('dimensions'); setResizeWidth(600); setResizeHeight(600); setKeepRatio(false) }}>Passport size · 600 × 600 px</button><button type="button" className="secondary-button" onClick={() => { setResizeMode('dimensions'); setResizeWidth(300); setResizeHeight(300); setKeepRatio(false) }}>1 × 1 · 300 × 300 px</button></div><small>Passport photo dimensions vary by country. Check your application requirements before printing.</small></div><label className="file-field"><span>Resize mode</span><select value={resizeMode} onChange={event => setResizeMode(event.target.value as typeof resizeMode)}><option value="dimensions">Custom dimensions</option><option value="percentage">Percentage</option></select></label>{resizeMode === 'percentage' ? <label className="file-field"><span>Scale · {percentageValue}%</span><input type="range" min="10" max="300" step="5" value={percentageValue} onChange={event => setRangeInput(event.target.value)}/></label> : <><label className="file-field"><span>Width (px)</span><input type="number" min="1" max="12000" value={resizeWidth} onChange={event => { const width = Math.max(1, Math.min(12000, Number(event.target.value) || 1)); setResizeWidth(width); if (keepRatio && imageMeta) setResizeHeight(Math.round(width / imageMeta.width * imageMeta.height)) }}/></label><label className="file-field"><span>Height (px)</span><input type="number" min="1" max="12000" value={resizeHeight} onChange={event => { const height = Math.max(1, Math.min(12000, Number(event.target.value) || 1)); setResizeHeight(height); if (keepRatio && imageMeta) setResizeWidth(Math.round(height / imageMeta.height * imageMeta.width)) }}/></label><label className="file-field check-field"><input type="checkbox" checked={keepRatio} onChange={event => setKeepRatio(event.target.checked)}/> Maintain aspect ratio</label></>}<label className="file-field"><span>Output format</span><select value={outputFormat} onChange={event => setOutputFormat(event.target.value)}><option value="original">Keep original</option>{formats.map(format => <option value={format} key={format}>{FORMAT_NAMES[format]}</option>)}</select></label><div className="file-action-row full-span"><span>Original: {imageMeta ? `${imageMeta.width} × ${imageMeta.height} px` : '—'}</span><button type="button" className="secondary-button" onClick={() => { if (imageMeta) { setResizeWidth(1080); setResizeHeight(Math.round(1080 / imageMeta.width * imageMeta.height)) } }}>1080 px wide</button><button type="button" className="secondary-button" onClick={() => { setResizeWidth(1200); setResizeHeight(630) }}>1200 × 630</button></div></div>}
    {!isPdf && slug === 'image-converter' && <div className="file-settings-grid"><label className="file-field"><span>Convert to</span><select value={outputFormat} onChange={event => setOutputFormat(event.target.value)}>{formats.map(format => <option value={format} key={format}>{FORMAT_NAMES[format]}</option>)}</select></label><label className="file-field"><span>Quality · {Math.round(quality * 100)}%</span><input type="range" min="0.3" max="1" step="0.05" value={quality} onChange={event => setQuality(Number(event.target.value))}/></label><p className="file-hint full-span">JPEG does not support transparency; transparent areas are flattened onto white. Choose PNG or WebP to preserve transparency.</p></div>}
    {!isPdf && slug === 'image-cropper' && <><div className="file-settings-grid"><label className="file-field"><span>Aspect ratio</span><select value={cropAspect} onChange={event => changeCropAspect(event.target.value)}><option value="free">Freeform</option><option value="1:1">Square · 1:1</option><option value="4:3">4:3</option><option value="16:9">16:9</option><option value="3:2">3:2</option></select></label><label className="file-field"><span>Output format</span><select value={outputFormat} onChange={event => setOutputFormat(event.target.value)}><option value="original">Keep original</option>{formats.map(format => <option value={format} key={format}>{FORMAT_NAMES[format]}</option>)}</select></label><button type="button" className="secondary-button" onClick={resetCropSelection}>Reset Selection</button><span className="file-hint">Original: {imageMeta ? `${imageMeta.width} × ${imageMeta.height} px` : '—'} · Selection: {imageMeta ? `${Math.round(crop.width * imageMeta.width)} × ${Math.round(crop.height * imageMeta.height)} px` : '—'}</span></div>{sourceUrl && <div className="crop-instructions"><span>Drag inside the selection to move it; drag a handle to resize.</span><div ref={cropStage} className="crop-stage" onPointerDown={beginCropGesture}><img src={sourceUrl} alt="Image being cropped" draggable={false}/><div data-crop-selection="true" className="crop-selection" style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.width * 100}%`, height: `${crop.height * 100}%` }}>{['nw','n','ne','e','se','s','sw','w'].map(handle => <button key={handle} type="button" data-crop-handle={handle} className={`crop-handle crop-handle-${handle}`} aria-label={`Resize crop ${handle}`} />)}</div></div></div>}</>}
    {!isPdf && slug === 'background-remover' && <div className="file-settings-grid"><label className="file-field"><span>Background tolerance · {backgroundTolerance}</span><input type="range" min="0" max="160" value={backgroundTolerance} onChange={event => setBackgroundTolerance(Number(event.target.value))}/></label><label className="file-field"><span>Edge softness · {backgroundEdge}</span><input type="range" min="1" max="80" value={backgroundEdge} onChange={event => setBackgroundEdge(Number(event.target.value))}/></label><label className="file-field"><span>Background output</span><select value={backgroundReplacement} onChange={event => setBackgroundReplacement(event.target.value)}><option value="transparent">Transparent PNG</option><option value="#ffffff">White</option><option value="#000000">Black</option><option value="#087e64">Digitalivez green</option><option value="custom">Choose a color…</option></select></label>{backgroundReplacement==='custom'&&<label className="file-field"><span>Custom replacement color</span><input type="color" value={backgroundColor} onChange={event=>setBackgroundColor(event.target.value)}/></label>}<p className="file-hint">Solid color mode estimates the background from the four corners and works best on simple, evenly lit backgrounds. Use the AI People or AI HD mode in the studio for photos.</p></div>}
    {!isPdf && slug === 'favicon-generator' && <div className="file-settings-grid"><p className="file-hint full-span">PNG sizes: 16, 32, 48, 64, 128, 180, 192, and 512 px, plus an ICO bundle with 16–64 px images.</p></div>}
    {!isPdf && slug === 'social-media-resizer' && <div className="file-settings-grid"><label className="file-field full-span"><span>Platform preset</span><select value={socialPreset} onChange={event => setSocialPreset(event.target.value)}>{Array.from(new Set(socialImagePresets.map(item => item.platform))).map(platform => <optgroup key={platform} label={platform}>{socialImagePresets.filter(item => item.platform === platform).map(item => <option key={item.id} value={item.id}>{item.name} · {item.width} × {item.height}</option>)}</optgroup>)}</select></label><label className="file-field"><span>Image fit</span><select value={socialFit} onChange={event => setSocialFit(event.target.value as typeof socialFit)}><option value="fill">Fill and crop</option><option value="fit">Fit with background</option></select></label><label className="file-field"><span>Output format</span><select value={outputFormat} onChange={event => setOutputFormat(event.target.value)}><option value="original">Keep original</option>{formats.map(format => <option value={format} key={format}>{FORMAT_NAMES[format]}</option>)}</select></label>{socialFit === 'fill' && <><label className="file-field"><span>Horizontal crop position · {socialX}%</span><input type="range" min="0" max="100" value={socialX} onChange={event => setSocialX(Number(event.target.value))}/></label><label className="file-field"><span>Vertical crop position · {socialY}%</span><input type="range" min="0" max="100" value={socialY} onChange={event => setSocialY(Number(event.target.value))}/></label></>}<p className="file-hint full-span">Output dimensions: {activePreset.width} × {activePreset.height} px.</p></div>}
    {!isPdf && ['image-resizer', 'image-cropper', 'social-media-resizer'].includes(slug) && <div className="file-settings-grid"><label className="file-field"><span>Encoding quality · {Math.round(quality * 100)}%</span><input type="range" min="0.3" max="1" step="0.05" value={quality} onChange={event => setQuality(Number(event.target.value))}/></label></div>}

    {pageTool && busy && files.length > 0 && thumbnails.length === 0 && <section className="page-selection-section"><div className="file-section-heading"><div><h3>Preparing page thumbnails</h3><p>PDF pages are being read and rendered locally.</p></div></div><div className="file-skeleton" aria-hidden="true"><span/><span/><span/></div></section>}
    {pageTool && thumbnails.length > 0 && <section className="page-selection-section"><div className="file-section-heading"><div><h3>Page preview</h3><p>Select pages to include in the operation. Click page arrows to rotate pages.</p></div><span>{selectedCount}/{pageCount}</span></div><PageGrid pages={thumbnails} selected={pageSelection} onToggle={togglePage} rotations={slug === 'rotate-pdf' ? rotations : undefined} onRotate={slug === 'rotate-pdf' ? rotatePage : undefined} showSelection={slug !== 'rotate-pdf'}/></section>}

    {isPdf && slug === 'split-pdf' && <div className="file-action-row"><button type="button" className="secondary-button" onClick={() => setSelectedPages(Array.from({ length: pageCount }, (_, index) => index + 1))}>Split every page</button></div>}
    {slug === 'image-to-base64' && base64Mode === 'encode' && files[0] && <p className="file-hint">File size: {formatFileSize(files[0].size)}. Base64 output is approximately 33% larger than the source.</p>}

    {busy && <div ref={progressRef} data-progress-anchor="true" className="processing-status" role="status" aria-live="polite"><div className="processing-label"><span>{status || 'Processing locally'}</span>{progress !== null && <strong>{progress}%</strong>}</div>{progress !== null ? <progress max={100} value={progress} aria-label={`${status}: ${progress}%`}/> : <span className="processing-indeterminate" aria-hidden="true"/>}</div>}
    {error && (files.length > 0 || slug === 'image-to-base64') && <p className="file-error" role="alert">{error}</p>}
    {status && !busy && <p className="processing-complete" role="status"><Check size={16}/>{status}</p>}
    <div className="file-tool-actions"><button type="button" className="primary-button" onClick={() => void process()} disabled={!canProcess}>{busy ? 'Processing…' : slug === 'image-compressor' ? 'Compress image' : slug === 'image-cropper' ? 'Crop image' : 'Preview result'}</button>{(files.length > 0 || base64Input) && <button type="button" className="secondary-button" onClick={() => { void updateFiles([]); setWatermarkFile([]); setBase64Input(''); setBase64OutputText(''); setDecodedMeta(null); setPageRange(''); setOutputs([]); setStatus(''); setError('') }} disabled={busy}><X size={15}/> Reset</button>}</div>

    {slug === 'compress-pdf' && outputs.length > 0 && !outputsStale && files[0] && <div className="file-size-comparison"><span>Original<strong>{formatFileSize(files[0].size)}</strong></span><span>Compressed<strong>{formatFileSize(outputs[0].blob.size)}</strong></span><span>Change<strong>{outputs[0].blob.size < files[0].size ? `${formatFileSize(files[0].size - outputs[0].blob.size)} smaller` : 'No size reduction'}</strong></span></div>}
    {slug === 'image-to-base64' && base64Mode === 'encode' && outputs.length > 0 && !outputsStale && files[0] && <div className="file-size-comparison"><span>Image<strong>{formatFileSize(files[0].size)}</strong></span><span>Base64 text<strong>{formatFileSize(outputs[0].blob.size)}</strong></span></div>}
    {slug === 'image-to-base64' && base64Mode === 'encode' && outputs.length > 0 && !outputsStale && <button type="button" className="secondary-button" onClick={async () => { try { await navigator.clipboard.writeText(base64OutputText || base64Input); setCopied(true); window.setTimeout(() => setCopied(false), 1500) } catch { setError('Clipboard access was unavailable. Select and copy the text preview instead.') } }}>{copied ? <Check size={15}/> : <Clipboard size={15}/>} {copied ? 'Copied' : 'Copy Base64'}</button>}
    {slug === 'image-compressor' && !outputsStale && compressionStats.length > 0 && <div className="file-size-comparison">{compressionStats.map(({ output, original, saved, reduction, size, format, retained, compressionStatus }) => <span key={output.name}>{original?.name || output.name}<strong>Original: {formatFileSize(original?.size || 0)} · Output: {formatFileSize(output.blob.size)} · {saved > 0 ? `Saved ${formatFileSize(saved)} (${reduction.toFixed(1)}%)` : 'No size reduction'} · {format} · {size ? `${size.width} × ${size.height} px` : 'dimensions unavailable'} · {compressionStatus || (retained ? 'Original file retained.' : 'Compression completed.')}</strong></span>)}</div>}
    <ResultPanel outputs={outputsStale ? [] : outputs} busy={busy} onZip={() => void downloadZip()} zipBusy={zipBusy}/>
    {slug === 'favicon-generator' && faviconTags && !outputsStale && <div className="file-field favicon-tags"><span>HTML favicon tags</span><textarea rows={5} readOnly value={faviconTags}/><button type="button" className="secondary-button" onClick={() => void navigator.clipboard.writeText(faviconTags)}><Clipboard size={15}/> Copy tags</button></div>}
    <aside className="local-processing-note"><strong>Your files are processed directly in your browser. They are not uploaded to Digitalivez servers.</strong><span>Most browsers allow local processing up to 100 MB per file. Processing time and memory use depend on device capabilities and document size.</span></aside>
  </div>
}
