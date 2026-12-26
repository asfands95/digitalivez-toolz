'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Clipboard, Download, ImagePlus, LoaderCircle, Minus, Plus, RotateCcw, Shapes, ShieldCheck, SlidersHorizontal, Sparkles, Stamp, Type, Upload, X } from 'lucide-react'
import { ChipGroup, FullPreviewButton, FullPreviewFrame, ImageFullPreview, ImageStudioShell, StudioFrame } from '@/components/image-studio-shell'
import { useProgressAutoScroll } from '@/components/progress-auto-scroll'
import { WatermarkControls, WatermarkOverlay, defaultWatermark, drawWatermarkCanvas, hasWatermark, type WatermarkValue } from '@/components/watermark'
import { backendLabel, cancelUpscale, createUpscalerWorker, deviceHints, estimateSeconds, formatEstimate, hasWebGpuApi, probeWebGpu, runUpscale, warmUpscaler, type UpscaleBackend, type UpscaleMode, type WebGpuProbe } from '@/components/upscaler-worker-client'
import { ShapePackControls, ShapePackOverlay, type ShapeAnnotation } from '@/components/shape-pack'
import { TextPackControls, TextPackOverlay, type TextAnnotation } from '@/components/text-pack'
import { drawTextsCanvas } from '@/lib/text-annotations'
import { drawShapesCanvas } from '@/lib/shape-annotations'

type ImageInfo = { width: number; height: number }
type OutputFormat = 'image/png' | 'image/jpeg' | 'image/webp'

const MAX_FILE_SIZE = 25 * 1024 * 1024
const MAX_INPUT_PIXELS = 6_000_000
const MAX_OUTPUT_PIXELS = 24_000_000
// Mobile caps: iOS Safari limits one canvas to ~16.7MP on older devices and
// per-tab memory is far below desktop; exceeding it yields blank output or a
// tab reload instead of an error. Low-memory phones get a tighter budget.
function pixelCaps(mode: UpscaleMode = 'ai') {
  const device = deviceHints()
  // Fast Enhance holds far fewer buffers than tiled AI inference, so its
  // input cap is higher; output caps stay bounded by canvas/encode memory
  // (iOS Safari ~16.7MP per canvas on older devices).
  if (device.lowMemory) return mode === 'fast' ? { input: 4_000_000, output: 12_000_000, mobile: true } : { input: 3_000_000, output: 12_000_000, mobile: true }
  if (device.mobile) return mode === 'fast' ? { input: 6_000_000, output: 16_000_000, mobile: true } : { input: 4_000_000, output: 16_000_000, mobile: true }
  return mode === 'fast' ? { input: 8_000_000, output: 32_000_000, mobile: false } : { input: MAX_INPUT_PIXELS, output: MAX_OUTPUT_PIXELS, mobile: false }
}
const OUTPUT_FORMATS: { value: OutputFormat; label: string; extension: string }[] = [
  { value: 'image/png', label: 'PNG', extension: 'png' },
  { value: 'image/jpeg', label: 'JPG', extension: 'jpg' },
  { value: 'image/webp', label: 'WebP', extension: 'webp' },
]

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function readableFormat(file: File) {
  return file.type.replace('image/', '').toUpperCase() || file.name.split('.').pop()?.toUpperCase() || 'Image'
}

function isSupportedImage(file: File) {
  return /\.(jpe?g|png|webp|avif)$/i.test(file.name) || ['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)
}

export function ImageUpscalerWorkspace() {
  const inputRef = useRef<HTMLInputElement>(null)
  const workerRef = useRef<Worker | null>(null)
  const sourceUrlRef = useRef('')
  const resultUrlRef = useRef('')
  const jobIdRef = useRef<string | null>(null)
  const rawResultRef = useRef<ImageBitmap | null>(null)
  const encodedKeyRef = useRef('')
  const [panel, setPanel] = useState('upload')
  const [focusRequest, setFocusRequest] = useState<{ panelId: string; nonce: number; expand?: boolean } | undefined>()
  const focusPanel = (panelId: string, expand?: boolean) => { setPanel(panelId); setFocusRequest({ panelId, nonce: Date.now(), expand }) }
  const [watermark, setWatermark] = useState<WatermarkValue>(() => defaultWatermark({ opacity: 35 }))
  const [shapes, setShapes] = useState<ShapeAnnotation[]>([])
  const [selectedShape, setSelectedShape] = useState<string | null>(null)
  const [texts, setTexts] = useState<TextAnnotation[]>([])
  const [selectedText, setSelectedText] = useState<string | null>(null)
  const [cleanUrl, setCleanUrl] = useState('')
  const cleanUrlRef = useRef('')
  const [copied, setCopied] = useState(false)
  const [fullPreviewOpen, setFullPreviewOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [sourceUrl, setSourceUrl] = useState('')
  const [info, setInfo] = useState<ImageInfo | null>(null)
  const [factor, setFactor] = useState<2 | 4>(2)
  const [format, setFormat] = useState<OutputFormat>('image/png')
  const [quality, setQuality] = useState(0.92)
  const [resultUrl, setResultUrl] = useState('')
  const [resultBytes, setResultBytes] = useState(0)
  const [resultInfo, setResultInfo] = useState<ImageInfo | null>(null)
  // Factor/mode the current result was actually produced with. Changing
  // either afterwards must re-offer Start Enhance, not download the old
  // result under the new factor's filename.
  const [resultFactor, setResultFactor] = useState<2 | 4 | null>(null)
  const [resultMode, setResultMode] = useState<UpscaleMode | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [backend, setBackend] = useState<UpscaleBackend | null>(null)
  const [backendThreads, setBackendThreads] = useState(0)
  const [mode, setMode] = useState<UpscaleMode>('fast')
  const [gpuProbe, setGpuProbe] = useState<WebGpuProbe | null>(null)
  const modeChosenRef = useRef(false)
  const [compare, setCompare] = useState(50)
  // Compare by default after enhancing (this and background remover are
  // the intentional compare tools); the Result chip shows the enhanced
  // image only, and Edit again returns to the source/settings.
  const [previewChoice, setPreviewChoice] = useState<'source' | 'result' | 'compare'>('source')
  const [resultEncoding, setResultEncoding] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [processing, setProcessing] = useState(false)
  const [status, setStatus] = useState('Choose an image to begin. Your file stays on this device.')
  const [modelProgress, setModelProgress] = useState<{ loaded: number; total: number | null } | null>(null)
  const [tileProgress, setTileProgress] = useState<{ completed: number; total: number } | null>(null)
  const [error, setError] = useState('')

  // Default mode: AI Quality only where WebGPU is likely (desktop with the
  // API present, confirmed by an adapter probe); Fast Enhance on phones and
  // no-WebGPU browsers, where AI would crawl on the CPU. The user can switch.
  useEffect(() => {
    if (!deviceHints().mobile && hasWebGpuApi()) setMode('ai')
    let alive = true
    void probeWebGpu().then(probe => {
      if (!alive) return
      setGpuProbe(probe)
      if (!probe.available && !modeChosenRef.current) setMode('fast')
    })
    return () => { alive = false }
  }, [])

  useEffect(() => () => {
    rawResultRef.current?.close()
    workerRef.current?.terminate()
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current)
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
  }, [])

  const clearResult = () => {
    rawResultRef.current?.close()
    rawResultRef.current = null
    encodedKeyRef.current = ''
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    resultUrlRef.current = ''
    setResultUrl('')
    setResultBytes(0)
    setResultInfo(null)
    setResultFactor(null)
    setResultMode(null)
    setPreviewChoice('source')
    setResultEncoding(false)
    setBackend(null)
    setBackendThreads(0)
    setElapsed(0)
  }

  const loadImage = async (nextFile: File) => {
    setError('')
    clearResult()
    if (!isSupportedImage(nextFile)) {
      setError('Choose a JPG, PNG, WebP, or AVIF image supported by this browser.')
      focusPanel('upload')
      return
    }
    if (nextFile.size > MAX_FILE_SIZE) {
      setError('This file is larger than the 25 MB upload limit. Choose a smaller image.')
      focusPanel('upload')
      return
    }

    try {
      const decoded = await createImageBitmap(nextFile, { imageOrientation: 'from-image' })
      const dimensions = { width: decoded.width, height: decoded.height }
      decoded.close()
      const caps = pixelCaps('fast')
      if (dimensions.width * dimensions.height > caps.input) {
        setError(`This image has more than ${caps.input / 1_000_000} megapixels${caps.mobile ? ' for safe processing on this phone' : ''}. Reduce its dimensions${caps.mobile ? ', or use a desktop browser for larger images' : ''}.`)
        focusPanel('upload')
        return
      }
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current)
      const nextUrl = URL.createObjectURL(nextFile)
      sourceUrlRef.current = nextUrl
      setSourceUrl(nextUrl)
      setFile(nextFile)
      setInfo(dimensions)
      setFactor(2)
      setCompare(50)
      setZoom(1)
      setStatus('Image ready. Step 2: check the selected mode, then tap Start Enhance below.')
      focusPanel('enhance')
      // Preload the model/runtime now so Enhance starts inference immediately,
      // unless the user asked the browser to save data (metered mobile).
      const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      if (mode === 'ai' && !connection?.saveData) {
        workerRef.current ??= createUpscalerWorker()
        warmUpscaler(workerRef.current)
      }
    } catch {
      setError('This image could not be decoded. It may be damaged or use a format this browser does not support.')
      focusPanel('upload')
    }
  }

  const clearImage = () => {
    if (jobIdRef.current) cancelUpscale(workerRef.current, jobIdRef.current)
    jobIdRef.current = null
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current)
    sourceUrlRef.current = ''
    setSourceUrl('')
    setFile(null)
    setInfo(null)
    setProcessing(false)
    setModelProgress(null)
    setTileProgress(null)
    setError('')
    setStatus('Choose an image to begin. Your file stays on this device.')
    setShapes([]); setSelectedShape(null)
    clearResult()
  }

  const supportedFactor = (value: 2 | 4, forMode: UpscaleMode = mode) => Boolean(info && info.width * info.height * value * value <= pixelCaps(forMode).output)
  const chooseMode = (next: UpscaleMode) => {
    modeChosenRef.current = true
    setMode(next)
    setError('')
    if (!supportedFactor(factor, next)) setFactor(2)
    if (next === 'ai' && file) {
      const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      if (!connection?.saveData) {
        workerRef.current ??= createUpscalerWorker()
        warmUpscaler(workerRef.current)
      }
    }
  }
  const estimate = info ? estimateSeconds({
    mode,
    inputPixels: info.width * info.height,
    outputPixels: info.width * info.height * factor * factor,
    backend,
    webGpuAvailable: gpuProbe?.available ?? hasWebGpuApi(),
    shaderF16: gpuProbe?.shaderF16,
    mobile: deviceHints().mobile,
  }) : null

  // Encode the enhanced bitmap with the chosen format/quality/watermark.
  // Keeping the raw bitmap lets format, quality and watermark changes
  // re-encode instantly without re-running the AI model.
  const encodeResult = async (bitmap: ImageBitmap, nextFormat: OutputFormat, nextQuality: number, nextWatermark: WatermarkValue, nextShapes: ShapeAnnotation[] = shapes, nextTexts: TextAnnotation[] = texts) => {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The browser could not prepare the enhanced image for download.')
    if (nextFormat === 'image/jpeg') { context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height) }
    context.drawImage(bitmap, 0, 0)
    const encodeCanvas = () => new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(result => result ? resolve(result) : reject(new Error('The browser could not encode the selected output format.')), nextFormat, nextFormat === 'image/png' ? undefined : nextQuality)
    })
    // Clean enhanced image for preview/full/compare; the live overlay
    // layer renders on top, so edits show instantly with no ghosting.
    const cleanBlob = await encodeCanvas()
    if (hasWatermark(nextWatermark)) await drawWatermarkCanvas(context, canvas.width, canvas.height, nextWatermark, '#ffffff')
    drawShapesCanvas(context, nextShapes, canvas.width, canvas.height)
    drawTextsCanvas(context, nextTexts, canvas.width, canvas.height)
    const blob = await encodeCanvas()
    canvas.width = 0
    canvas.height = 0
    if (blob.type !== nextFormat) throw new Error(`${OUTPUT_FORMATS.find(item => item.value === nextFormat)?.label || 'That'} export is not supported by this browser. Select PNG or another available format.`)
    return { blob, cleanBlob }
  }

  const applyEncodedResult = (encoded: { blob: Blob; cleanBlob: Blob }, width: number, height: number) => {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    if (cleanUrlRef.current) URL.revokeObjectURL(cleanUrlRef.current)
    const nextUrl = URL.createObjectURL(encoded.blob)
    const nextCleanUrl = URL.createObjectURL(encoded.cleanBlob)
    resultUrlRef.current = nextUrl
    cleanUrlRef.current = nextCleanUrl
    setResultUrl(nextUrl)
    setCleanUrl(nextCleanUrl)
    setResultBytes(encoded.blob.size)
    setResultInfo({ width, height })
  }

  useEffect(() => {
    const bitmap = rawResultRef.current
    if (!bitmap || processing) return
    const key = `${format}|${quality}|${JSON.stringify({ ...watermark, image: watermark.image ? `image:${watermark.image.length}` : '' })}|${JSON.stringify(shapes)}|${JSON.stringify(texts)}`
    if (key === encodedKeyRef.current) { setResultEncoding(false); return }
    // Format/quality/watermark/shapes re-encode live; until the new
    // encode lands the old download is withdrawn, not silently stale.
    setResultEncoding(true)
    const timer = window.setTimeout(() => {
      void encodeResult(bitmap, format, quality, watermark, shapes, texts)
        .then(encoded => { encodedKeyRef.current = key; applyEncodedResult(encoded, bitmap.width, bitmap.height); setResultEncoding(false) })
        .catch(cause => { setResultEncoding(false); setError(cause instanceof Error ? cause.message : 'The browser could not encode the selected output format.') })
    }, 350)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format, quality, watermark, shapes, texts, resultUrl, processing])

  const startUpscaling = async () => {
    if (!file || !info || processing) return
    if (info.width * info.height > pixelCaps(mode).input) {
      setError(`This image exceeds the ${pixelCaps(mode).input / 1_000_000}-megapixel input limit for ${mode === 'ai' ? 'AI Quality' : 'Fast Enhance'} on this device.${mode === 'ai' ? ' Fast Enhance accepts larger images.' : ''}`)
      focusPanel('enhance')
      return
    }
    if (!supportedFactor(factor)) {
      setError(`The ${factor}× output would exceed the ${pixelCaps(mode).output / 1_000_000}-megapixel safety limit for this device. Choose 2× or a smaller source image.`)
      focusPanel('enhance')
      return
    }

    setError('')
    clearResult()
    setProcessing(true)
    setStatus(mode === 'ai' ? 'Preparing the image for local AI processing…' : 'Preparing Fast Enhance…')
    setModelProgress(null)
    setTileProgress(null)
    const started = performance.now()
    const id = crypto.randomUUID()
    jobIdRef.current = id
    let bitmap: ImageBitmap | null = null

    try {
      // Fast Enhance uploads the bitmap to a GL texture and premultiplies in
      // the shader, so it needs straight alpha; AI reads pixels via canvas.
      bitmap = await createImageBitmap(file, mode === 'fast'
        ? { imageOrientation: 'from-image', premultiplyAlpha: 'none' }
        : { imageOrientation: 'from-image' })
      workerRef.current ??= createUpscalerWorker()
      const enhanced = await runUpscale(workerRef.current, id, bitmap, factor, progress => {
        if (progress.type === 'status') setStatus(progress.message)
        if (progress.type === 'model-progress') {
          setModelProgress({ loaded: progress.loaded, total: progress.total })
          setStatus('Downloading the AI model. It is cached by your browser for later visits.')
        }
        if (progress.type === 'progress') {
          setTileProgress({ completed: progress.completed, total: progress.total })
          // Rough ETA from average tile time so phone users (slower path)
          // know whether to wait; first tile includes model warm-up, so
          // only show it from the second tile on.
          const elapsedSec = (performance.now() - started) / 1000
          const eta = progress.completed >= 2 && progress.completed < progress.total
            ? ` · about ${Math.max(1, Math.round((elapsedSec / progress.completed) * (progress.total - progress.completed)))} sec left`
            : ''
          setStatus(mode === 'ai' ? `Enhancing image tiles ${progress.completed} of ${progress.total}…${eta} Keep this tab open.` : `Fast Enhance pass ${progress.completed} of ${progress.total}…`)
        }
        if (progress.type === 'backend') { setBackend(progress.backend); setBackendThreads(progress.threads) }
      }, { mode })
      bitmap = null
      setStatus('Preparing your selected download format…')
      rawResultRef.current?.close()
      rawResultRef.current = enhanced.image
      const encoded = await encodeResult(enhanced.image, format, quality, watermark, shapes, texts)
      encodedKeyRef.current = `${format}|${quality}|${JSON.stringify({ ...watermark, image: watermark.image ? `image:${watermark.image.length}` : '' })}|${JSON.stringify(shapes)}`
      applyEncodedResult(blob, enhanced.width, enhanced.height)
      setResultFactor(factor)
      setResultMode(mode)
      setBackend(enhanced.backend)
      setBackendThreads(enhanced.threads)
      setElapsed((performance.now() - started) / 1000)
      setStatus(`${mode === 'ai' ? 'AI enhancement' : 'Fast Enhance'} complete. Drag the handle to compare, or tap Result for the enhanced image only — the ${factor}× image is ready to download.`)
      focusPanel('export', false)
      setPreviewChoice('compare')
      setCompare(50)
    } catch (cause) {
      bitmap?.close()
      const message = cause instanceof Error ? cause.message : 'The image could not be enhanced on this device.'
      if (message.includes('cancelled')) setStatus('Processing cancelled. Your original image is unchanged.')
      else {
        setError(message)
        setStatus('Image enhancement could not be completed.')
        focusPanel('export')
      }
    } finally {
      jobIdRef.current = null
      setProcessing(false)
    }
  }

  const cancelProcessing = () => {
    cancelUpscale(workerRef.current, jobIdRef.current)
    setStatus('Stopping local image processing…')
  }

  const downloadResult = () => {
    if (!resultUrl || !file || resultEncoding || resultFactor !== factor || resultMode !== mode) return
    const extension = OUTPUT_FORMATS.find(item => item.value === format)?.extension ?? 'png'
    const anchor = document.createElement('a')
    anchor.href = resultUrl
    anchor.download = `${file.name.replace(/\.[^.]+$/, '') || 'image'}-upscaled-${resultFactor ?? factor}x.${extension}`
    anchor.click()
  }

  const copyResult = async () => {
    if (!resultUrl || resultEncoding || resultFactor !== factor || resultMode !== mode) return
    try {
      const blob = await (await fetch(resultUrl)).blob()
      const png = blob.type === 'image/png' ? blob : await createImageBitmap(blob).then(async bitmap => {
        const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0); bitmap.close()
        return new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('copy failed')), 'image/png'))
      })
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      setCopied(true); window.setTimeout(() => setCopied(false), 1500)
    } catch { setError('Clipboard copy was unavailable in this browser. Download the enhanced image instead.') }
  }

  const progressRef = useProgressAutoScroll(processing)
  const resultPercent = modelProgress?.total ? Math.min(100, (modelProgress.loaded / modelProgress.total) * 100) : null
  const factorCanRun = supportedFactor(factor)
  const resultStale = Boolean(resultUrl) && (resultFactor !== factor || resultMode !== mode)

  const panels = [
    { id: 'upload', label: '1 Upload', icon: <Upload size={18} /> },
    { id: 'enhance', label: '2 Enhance', icon: <SlidersHorizontal size={18} /> },
    { id: 'export', label: '3 Download', icon: <Download size={18} /> },
    { id: 'watermark', label: 'Watermark', icon: <Stamp size={18} /> },
    { id: 'shapes', label: 'Shapes', icon: <Shapes size={18} /> },
    { id: 'text', label: 'Text', icon: <Type size={18} /> },
  ]
  const showingResult = Boolean(resultUrl) && !resultStale && previewChoice !== 'source'
  const comparing = showingResult && previewChoice === 'compare'
  const editAgain = () => { setPreviewChoice('source'); focusPanel('enhance') }
  // Editing handles only while actually editing (source view, or the
  // Watermark/Shapes panel over the baked result) — never on the clean
  // compare/result preview shown after enhancing.
  const overlayEditing = (panelId: string) => !showingResult || panel === panelId
  const watermarkOverlay = hasWatermark(watermark) && <WatermarkOverlay value={watermark} onChange={setWatermark} onDelete={() => setWatermark({ ...watermark, text: '', image: '' })} color="#ffffff" interactive={overlayEditing('watermark')} />
  const changeShapes = (next: ShapeAnnotation[], selected: string | null) => { setShapes(next); setSelectedShape(selected) }
  const shapesOverlay = shapes.length > 0 && <ShapePackOverlay shapes={shapes} selectedId={selectedShape} onChange={changeShapes} interactive={overlayEditing('shapes')} />
  const changeTexts = (next: TextAnnotation[], selected: string | null) => { setTexts(next); setSelectedText(selected) }
  const textOverlay = texts.length > 0 && <TextPackOverlay texts={texts} selectedId={selectedText} onChange={changeTexts} interactive={overlayEditing('text')} />
  const selectedShapeItem = shapes.find(shape => shape.id === selectedShape)
  const centerGuides = { x: (hasWatermark(watermark) && Math.abs(watermark.x - 50) < 2) || Boolean(selectedShapeItem && Math.abs(selectedShapeItem.x - 50) < 2), y: (hasWatermark(watermark) && Math.abs(watermark.y - 50) < 2) || Boolean(selectedShapeItem && Math.abs(selectedShapeItem.y - 50) < 2) }
  const preview = !file || !info
    ? <div className="img-frame-wrap"><div className="img-frame img-frame-empty" style={{ '--img-ar': 1.333, aspectRatio: '4 / 3' } as React.CSSProperties}><ImagePlus size={30} /><strong>Choose an image to begin</strong><span>AI Quality (Real-ESRGAN) or Fast Enhance runs in this browser. Your image is never uploaded, and the preview always shows the complete image unstretched.</span></div></div>
    : showingResult && resultInfo
      ? <><StudioFrame width={resultInfo.width} height={resultInfo.height} guides={centerGuides}>
          <div className="img-compare" style={{ '--split': `${compare}%`, transform: `scale(${zoom})` } as React.CSSProperties}>
            <img src={cleanUrl || resultUrl} alt={`AI-enhanced ${resultFactor ?? factor}× image`} draggable={false} />
            {comparing && <>
              <div className="img-compare-before" aria-hidden="true"><img src={sourceUrl} alt="" draggable={false} /></div>
              <span className="img-compare-label is-before">Original</span><span className="img-compare-label is-after">Enhanced</span>
              <div className="img-compare-divider" aria-hidden="true"><span className="img-compare-handle">‹ ›</span></div>
              <input className="img-compare-slider" type="range" min="3" max="97" step="0.1" value={compare} onChange={event => setCompare(Number(event.target.value))} aria-label="Drag to compare original and enhanced image" />
            </>}
          </div>
          {comparing
            ? <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 0 0 ${compare}%)`, pointerEvents: 'none' }}>{watermarkOverlay}{shapesOverlay}{textOverlay}</div>
            : <>{watermarkOverlay}{shapesOverlay}{textOverlay}</>}
        </StudioFrame><p className="img-stage-caption">{comparing ? `${info.width.toLocaleString()} × {info.height.toLocaleString()} → ${resultInfo.width.toLocaleString()} × ${resultInfo.height.toLocaleString()} px · drag the handle in the middle to compare` : `Enhanced ${resultInfo.width.toLocaleString()} × ${resultInfo.height.toLocaleString()} px · ${resultFactor ?? factor}× · ${formatBytes(resultBytes)}${resultEncoding ? ' · updating download…' : ''}`}</p></>
      : <><StudioFrame width={info.width} height={info.height} guides={centerGuides}>
          <img src={sourceUrl} alt={`Original image: ${file.name}`} draggable={false} />
          {watermarkOverlay}
          {shapesOverlay}
          {textOverlay}
        </StudioFrame><p className="img-stage-caption">{file.name} · {info.width.toLocaleString()} × {info.height.toLocaleString()} px · {readableFormat(file)} · {formatBytes(file.size)} · expected {factor}× output {(info.width * factor).toLocaleString()} × {(info.height * factor).toLocaleString()} px</p></>
  const progressBlock = processing && <div ref={progressRef} data-progress-anchor="true" className="upscale-progress" role="status" aria-live="polite"><div className="upscale-progress-heading"><LoaderCircle size={17} className="upscale-spinner" aria-hidden="true" /><span>{status}</span></div>
    {modelProgress && <div className="upscale-progress-track"><progress max="100" value={resultPercent ?? undefined} aria-label="AI model download progress" /><small>{modelProgress.total ? `${formatBytes(modelProgress.loaded)} / ${formatBytes(modelProgress.total)}` : `${formatBytes(modelProgress.loaded)} downloaded`}</small></div>}
    {tileProgress && <div className="upscale-progress-track"><progress max={tileProgress.total} value={tileProgress.completed} aria-label="Image enhancement progress" /><small>{tileProgress.completed} of {tileProgress.total} tiles</small></div>}
    <button type="button" className="img-secondary" onClick={cancelProcessing}>Cancel</button>
  </div>
  return <>
    <ImageStudioShell
      slug="image-upscaler"
      title="AI Image Upscaler"
      subtitle="AI Quality or Fast Enhance · local, never uploaded"
      icon={<Sparkles size={18} />}
      panels={panels}
      activePanel={panel}
      onPanelChange={setPanel}
      progressActive={processing}
      progressPanelId="export"
      focusRequest={focusRequest}
      hideStepNav
      panelFooter={file ? <>
        {processing
          ? <button type="button" className="img-primary" disabled><LoaderCircle size={16} className="upscale-spinner" /> Enhancing… watch progress above</button>
          : resultUrl && !resultStale && resultEncoding
            ? <button type="button" className="img-primary" disabled>Updating download…</button>
            : resultUrl && !resultStale
            ? <button type="button" className="img-primary" onClick={downloadResult}><Download size={16} /> Step 3 · Download enhanced image</button>
            : <button type="button" className="img-primary" onClick={() => void startUpscaling()} disabled={!factorCanRun}><Sparkles size={16} /> Start Enhance {factor}× · {mode === 'ai' ? 'AI Quality' : 'Fast Enhance'}</button>}
        <small>{processing ? 'Keep this tab open. You can cancel in the progress box.' : resultStale ? `Mode or factor changed since the ${resultFactor}× result. Tap Start Enhance to make the new one.` : resultEncoding ? 'Format, quality, watermark, shapes or text changed — the download is being updated.' : resultUrl ? 'Done. Download is ready — no need to enhance again.' : 'Tapping a mode only selects it. Nothing starts until you tap Start Enhance.'}</small>
      </> : undefined}
      headerAction={resultUrl && !resultStale && !resultEncoding
        ? <button type="button" className="img-gold-primary" onClick={() => focusPanel('export')}><Download size={15} /> Download</button>
        : <button type="button" className="img-gold-primary" onClick={() => focusPanel(file ? 'enhance' : 'upload')}><Sparkles size={15} /> {file ? 'Enhance options' : 'Upload image'}</button>}
      stageLabel={comparing ? 'Compare preview' : showingResult ? 'Result preview' : 'Live preview'}
      stageActions={<>
        {resultUrl && !resultStale && <div className="img-chip-row" role="group" aria-label="Preview choice">
          <button type="button" className={`img-chip${previewChoice === 'result' ? ' is-active' : ''}`} aria-pressed={previewChoice === 'result'} onClick={() => setPreviewChoice('result')}>Result</button>
          <button type="button" className={`img-chip${previewChoice === 'compare' ? ' is-active' : ''}`} aria-pressed={previewChoice === 'compare'} onClick={() => { setPreviewChoice('compare'); setCompare(50) }}>Compare</button>
          <button type="button" className={`img-chip${previewChoice === 'source' ? ' is-active' : ''}`} aria-pressed={previewChoice === 'source'} onClick={editAgain}>Edit again</button>
        </div>}
        {comparing && <button type="button" className="img-full-preview-trigger" onClick={() => { setCompare(50); setZoom(1) }} aria-label="Reset comparison"><RotateCcw size={14} /> Reset compare</button>}
        {(resultUrl || sourceUrl) && <FullPreviewButton onClick={() => setFullPreviewOpen(true)} />}
      </>}
      preview={preview}
      stageUpload={{ accept: 'image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif', label: file ? 'Drop to replace image' : 'Drop an image to upscale', empty: !file, onFiles: files => { const dropped = files[0]; if (dropped && !processing) void loadImage(dropped) } }}
    >
      {error && <p className="upscale-error" role="alert">{error}</p>}
      {panel === 'upload' && <>
        <h3>Upload</h3>
        <div className="upscale-dropzone">
          <input ref={inputRef} className="upscale-file-input" type="file" accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif" onChange={event => { const selected = event.target.files?.[0]; if (selected) void loadImage(selected); event.currentTarget.value = '' }} aria-label="Choose an image to upscale" />
          <span className="upscale-upload-icon"><ImagePlus size={28} aria-hidden="true" /></span>
          <h3>Drop an image here</h3>
          <p>JPG, PNG, WebP, or AVIF · up to 25 MB</p>
          <button type="button" className="img-primary" onClick={() => inputRef.current?.click()}>Browse images</button>
          <small>Decoded and enhanced locally. Fast Enhance needs no download; AI Quality loads a 2.4–4.9 MB model once, only when used.</small>
        </div>
        {file && info && <dl className="img-stats"><div><dt>{file.name}</dt><dd>{info.width.toLocaleString()} × {info.height.toLocaleString()} px · {readableFormat(file)} · {formatBytes(file.size)}</dd></div></dl>}
        {file && <div className="img-action-row"><button type="button" className="img-primary" onClick={() => focusPanel('enhance')}>Step 2 · Enhance options</button><button type="button" className="img-secondary" onClick={clearImage} disabled={processing}><X size={15} /> Remove image</button></div>}
        <p className="img-note"><ShieldCheck size={14} aria-hidden="true" /> On-device processing. Safety caps on this device for {mode === 'ai' ? 'AI Quality' : 'Fast Enhance'}: input up to {pixelCaps(mode).input / 1_000_000} megapixels, output up to {pixelCaps(mode).output / 1_000_000} megapixels{pixelCaps(mode).mobile ? ' (mobile limit)' : ''}.</p>
      </>}
      {panel === 'enhance' && <>
        <h3>Step 2 · Choose how to enhance</h3>
        <ol className="enhance-steps" aria-label="Enhance steps"><li className="is-done"><b>1</b> Uploaded</li><li className="is-current"><b>2</b> Choose mode</li><li><b>3</b> Download</li></ol>
        <p className="img-note"><strong>Recommended mode is already selected for this device.</strong> Tap a card only if you want to change it — tapping does not start anything. Then tap the big Start Enhance button pinned below.</p>
        {!file && <p className="img-note">Choose an image in the Upload panel first.</p>}
        <div className="enhance-mode-cards" role="radiogroup" aria-label="Enhancement mode">
          {([
            { value: 'fast' as UpscaleMode, label: 'Fast Enhance', detail: 'Best for phones and quick results · seconds · no download. Sharpens real detail.' },
            { value: 'ai' as UpscaleMode, label: 'AI Quality', detail: gpuProbe && !gpuProbe.available ? 'Best detail, but slow on this browser (no WebGPU) · may take minutes.' : 'Best detail · Real-ESRGAN AI · slower, model downloads once.' },
          ]).map(option => <button key={option.value} type="button" role="radio" aria-checked={mode === option.value} disabled={processing} className={`enhance-mode-card${mode === option.value ? ' is-active' : ''}`} onClick={() => chooseMode(option.value)}><span className="enhance-mode-radio" aria-hidden="true" /><span><strong>{option.label}</strong><small>{option.detail}</small></span>{mode === option.value && <span className="enhance-selected-tag">Selected</span>}</button>)}
        </div>
        <p className="img-note">{mode === 'ai'
          ? gpuProbe && !gpuProbe.available
            ? 'No WebGPU on this browser, so AI Quality runs on the CPU and can take minutes. Fast Enhance is recommended here.'
            : 'AI Quality reconstructs detail with the Real-ESRGAN model on your GPU. The model downloads once (2.4–4.9 MB) and is cached.'
          : 'Fast Enhance uses high-quality Lanczos resampling plus adaptive sharpening — no AI model, no download, and it works well on phones. It cannot invent detail the way AI Quality can.'}</p>
        <div className="img-field"><span>Upscaling factor</span><div className="img-chip-row" role="group" aria-label="Upscaling factor">
          {([2, 4] as const).map(value => <button key={value} type="button" className={`img-chip${factor === value ? ' is-active' : ''}`} aria-pressed={factor === value} disabled={!supportedFactor(value) || processing} onClick={() => setFactor(value)}>{value}×<small>{mode === 'ai' ? (value === 4 ? 'Native model output' : 'Model output, downsampled') : (value === 4 ? 'Two 2× shader steps' : 'Single shader step')}</small></button>)}
        </div><small>Output safety limit: {pixelCaps(mode).output / 1_000_000} megapixels on this device. Large originals may only support 2×.{resultUrl ? ' Changing the mode or factor needs a new Enhance run; format, quality, watermark, shapes and text update the download instantly.' : ''}</small></div>
        <ChipGroup label="Download format" value={format} onChange={value => setFormat(value as OutputFormat)} options={OUTPUT_FORMATS.map(item => ({ value: item.value, label: item.label }))} disabled={processing} />
        {format !== 'image/png' && <label className="file-field"><span>Output compression quality · {Math.round(quality * 100)}%</span><input type="range" min="60" max="100" value={Math.round(quality * 100)} onChange={event => setQuality(Number(event.target.value) / 100)} disabled={processing} /></label>}
        <p className="img-note">{mode === 'ai' ? 'The model has one fixed enhancement configuration; the quality slider is file encoding only, not a cosmetic AI quality selector.' : 'Fast Enhance parameters are fixed for consistent results; the quality slider is file encoding only.'} PNG keeps transparency; JPG flattens it onto white.</p>
        {info && <dl className="img-stats"><div><dt>Expected size</dt><dd>{(info.width * factor).toLocaleString()} × {(info.height * factor).toLocaleString()} px</dd></div>{estimate && <div><dt>Estimated time</dt><dd>{formatEstimate(estimate)} on this device{mode === 'ai' && gpuProbe && !gpuProbe.available ? ' (CPU mode)' : ''}</dd></div>}</dl>}
        {progressBlock}
      </>}
      {panel === 'watermark' && <>
        <h3>Watermark</h3>
        <WatermarkControls value={watermark} onChange={setWatermark} placeholder="e.g. © Your brand" note="Optional text or image watermark, drawn onto the enhanced image before encoding. Changing it updates the download without re-running the AI model. Drag it on the preview to position it." />
      </>}
      {panel === 'shapes' && <>
        <h3>Shapes</h3>
        <ShapePackControls shapes={shapes} selectedId={selectedShape} onChange={changeShapes} frameAspect={info ? info.width / Math.max(1, info.height) : 1} note="Shapes are drawn onto the enhanced image before encoding. Changing them updates the download without re-running the AI model. Handles and centre guides never export." />
      </>}
      {panel === 'text' && <>
        <h3>Text</h3>
        <TextPackControls texts={texts} selectedId={selectedText} onChange={changeTexts} note="Text is drawn onto the enhanced image before encoding — font, colour, size, bold/italic and rotation. Changing it updates preview, full preview and download without re-running the AI model." />
      </>}
      {panel === 'export' && <>
        <h3>Step 3 · Download</h3>
        <ol className="enhance-steps" aria-label="Enhance steps"><li className="is-done"><b>1</b> Uploaded</li><li className={resultUrl ? 'is-done' : 'is-current'}><b>2</b> Enhance</li><li className={resultUrl ? 'is-current' : ''}><b>3</b> Download</li></ol>
        {progressBlock}
        {!processing && <p className="img-note" aria-live="polite">{status}</p>}
        {resultUrl && resultInfo && info && file && <>
          <dl className="img-stats">
            <div><dt>Original</dt><dd>{info.width.toLocaleString()} × {info.height.toLocaleString()} px · {formatBytes(file.size)}</dd></div>
            <div><dt>Enhanced</dt><dd>{resultInfo.width.toLocaleString()} × {resultInfo.height.toLocaleString()} px · {resultFactor ?? factor}× · {formatBytes(resultBytes)}</dd></div>
            <div><dt>Processing</dt><dd>{elapsed.toFixed(1)} sec · {backendLabel(backend, backendThreads)}</dd></div>
          </dl>
          <div className="img-field"><span>Preview zoom</span><div className="img-chip-row" role="group" aria-label="Preview zoom">
            <button type="button" className="img-chip" onClick={() => setZoom(value => Math.max(1, value - 0.25))} disabled={zoom <= 1} aria-label="Zoom out"><Minus size={14} /></button>
            <span className="img-chip" aria-live="polite">{Math.round(zoom * 100)}%</span>
            <button type="button" className="img-chip" onClick={() => setZoom(value => Math.min(2, value + 0.25))} disabled={zoom >= 2} aria-label="Zoom in"><Plus size={14} /></button>
          </div><small>Use the Full preview button for a larger view with background selector and zoom.</small></div>
          <div className="img-action-row">
            <button type="button" className="img-primary" disabled={resultStale || resultEncoding} onClick={downloadResult}><Download size={16} aria-hidden="true" /> {resultEncoding ? 'Updating…' : 'Download enhanced image'}</button>
            <button type="button" className="img-secondary" disabled={resultStale || resultEncoding} onClick={() => void copyResult()}>{copied ? <Check size={16} aria-hidden="true" /> : <Clipboard size={16} aria-hidden="true" />} {copied ? 'Copied' : 'Copy image'}</button>
            {!resultStale && (showingResult
              ? <button type="button" className="img-secondary" onClick={editAgain}>Edit again</button>
              : <button type="button" className="img-secondary" onClick={() => setPreviewChoice('result')}>View result</button>)}
            <button type="button" className="img-secondary" onClick={clearImage}><Check size={16} aria-hidden="true" /> Process another image</button>
          </div>
        </>}
        {resultStale && !processing && <p className="img-note">Mode or factor changed since this result was made. Tap <strong>Start Enhance</strong> pinned below to produce the new {factor}× image before downloading.</p>}
        {!resultUrl && !processing && <p className="img-note">Not enhanced yet. Tap <strong>Start Enhance</strong> pinned below, or go to Step 2 to change mode.</p>}
      </>}
    </ImageStudioShell>
    {fullPreviewOpen && (resultUrl || sourceUrl) && <ImageFullPreview title="AI Image Upscaler — full preview" caption={showingResult && resultInfo ? `Enhanced ${resultInfo.width.toLocaleString()} × ${resultInfo.height.toLocaleString()} px at its true proportions.` : 'Source image with watermark at its true proportions.'} onClose={() => setFullPreviewOpen(false)}>
      <FullPreviewFrame width={showingResult && resultInfo ? resultInfo.width : info?.width || 4} height={showingResult && resultInfo ? resultInfo.height : info?.height || 3}>
        <img src={showingResult ? cleanUrl || resultUrl : sourceUrl} alt="AI upscaler full preview" />
        {hasWatermark(watermark) && <WatermarkOverlay value={watermark} onChange={setWatermark} interactive={false} color="#ffffff" />}
        {shapes.length > 0 && <ShapePackOverlay shapes={shapes} interactive={false} />}
        {texts.length > 0 && <TextPackOverlay texts={texts} interactive={false} />}
      </FullPreviewFrame>
    </ImageFullPreview>}
  </>
}
