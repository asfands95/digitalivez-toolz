'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Clipboard, Download, ImagePlus, LoaderCircle, Minus, Plus, RotateCcw, Shapes, ShieldCheck, SlidersHorizontal, Sparkles, Stamp, Upload, X } from 'lucide-react'
import { ChipGroup, FullPreviewButton, FullPreviewFrame, ImageFullPreview, ImageStudioShell, StudioFrame } from '@/components/image-studio-shell'
import { WatermarkControls, WatermarkOverlay, defaultWatermark, drawWatermarkCanvas, hasWatermark, type WatermarkValue } from '@/components/watermark'
import { cancelUpscale, createUpscalerWorker, deviceHints, runUpscale, warmUpscaler } from '@/components/upscaler-worker-client'
import { ShapePackControls, ShapePackOverlay, type ShapeAnnotation } from '@/components/shape-pack'
import { drawShapesCanvas } from '@/lib/shape-annotations'

type ImageInfo = { width: number; height: number }
type OutputFormat = 'image/png' | 'image/jpeg' | 'image/webp'

const MAX_FILE_SIZE = 25 * 1024 * 1024
const MAX_INPUT_PIXELS = 6_000_000
const MAX_OUTPUT_PIXELS = 24_000_000
// Mobile caps: iOS Safari limits one canvas to ~16.7MP on older devices and
// per-tab memory is far below desktop; exceeding it yields blank output or a
// tab reload instead of an error. Low-memory phones get a tighter budget.
function pixelCaps() {
  const device = deviceHints()
  if (device.lowMemory) return { input: 3_000_000, output: 12_000_000, mobile: true }
  if (device.mobile) return { input: 4_000_000, output: 16_000_000, mobile: true }
  return { input: MAX_INPUT_PIXELS, output: MAX_OUTPUT_PIXELS, mobile: false }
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
  const [watermark, setWatermark] = useState<WatermarkValue>(() => defaultWatermark({ opacity: 35 }))
  const [shapes, setShapes] = useState<ShapeAnnotation[]>([])
  const [selectedShape, setSelectedShape] = useState<string | null>(null)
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
  const [elapsed, setElapsed] = useState(0)
  const [backend, setBackend] = useState<'webgpu' | 'wasm' | null>(null)
  const [compare, setCompare] = useState(50)
  const [zoom, setZoom] = useState(1)
  const [processing, setProcessing] = useState(false)
  const [status, setStatus] = useState('Choose an image to begin. Your file stays on this device.')
  const [modelProgress, setModelProgress] = useState<{ loaded: number; total: number | null } | null>(null)
  const [tileProgress, setTileProgress] = useState<{ completed: number; total: number } | null>(null)
  const [error, setError] = useState('')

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
    setBackend(null)
    setElapsed(0)
  }

  const loadImage = async (nextFile: File) => {
    setError('')
    clearResult()
    if (!isSupportedImage(nextFile)) {
      setError('Choose a JPG, PNG, WebP, or AVIF image supported by this browser.')
      return
    }
    if (nextFile.size > MAX_FILE_SIZE) {
      setError('This file is larger than the 25 MB upload limit. Choose a smaller image.')
      return
    }

    try {
      const decoded = await createImageBitmap(nextFile, { imageOrientation: 'from-image' })
      const dimensions = { width: decoded.width, height: decoded.height }
      decoded.close()
      const caps = pixelCaps()
      if (dimensions.width * dimensions.height > caps.input) {
        setError(`This image has more than ${caps.input / 1_000_000} megapixels${caps.mobile ? ' for safe processing on this phone' : ''}. Reduce its dimensions${caps.mobile ? ', or use a desktop browser for larger images' : ''}.`)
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
      setStatus('Image ready. Select an enlargement factor and start AI processing.')
      // Preload the model/runtime now so Enhance starts inference immediately,
      // unless the user asked the browser to save data (metered mobile).
      const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      if (!connection?.saveData) {
        workerRef.current ??= createUpscalerWorker()
        warmUpscaler(workerRef.current)
      }
    } catch {
      setError('This image could not be decoded. It may be damaged or use a format this browser does not support.')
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

  const supportedFactor = (value: 2 | 4) => Boolean(info && info.width * info.height * value * value <= pixelCaps().output)

  // Encode the enhanced bitmap with the chosen format/quality/watermark.
  // Keeping the raw bitmap lets format, quality and watermark changes
  // re-encode instantly without re-running the AI model.
  const encodeResult = async (bitmap: ImageBitmap, nextFormat: OutputFormat, nextQuality: number, nextWatermark: WatermarkValue, nextShapes: ShapeAnnotation[] = shapes) => {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The browser could not prepare the enhanced image for download.')
    if (nextFormat === 'image/jpeg') { context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height) }
    context.drawImage(bitmap, 0, 0)
    if (hasWatermark(nextWatermark)) await drawWatermarkCanvas(context, canvas.width, canvas.height, nextWatermark, '#ffffff')
    drawShapesCanvas(context, nextShapes, canvas.width, canvas.height)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(result => result ? resolve(result) : reject(new Error('The browser could not encode the selected output format.')), nextFormat, nextFormat === 'image/png' ? undefined : nextQuality)
    })
    canvas.width = 0
    canvas.height = 0
    if (blob.type !== nextFormat) throw new Error(`${OUTPUT_FORMATS.find(item => item.value === nextFormat)?.label || 'That'} export is not supported by this browser. Select PNG or another available format.`)
    return blob
  }

  const applyEncodedResult = (blob: Blob, width: number, height: number) => {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    const nextUrl = URL.createObjectURL(blob)
    resultUrlRef.current = nextUrl
    setResultUrl(nextUrl)
    setResultBytes(blob.size)
    setResultInfo({ width, height })
  }

  useEffect(() => {
    const bitmap = rawResultRef.current
    if (!bitmap || processing) return
    const key = `${format}|${quality}|${JSON.stringify(watermark)}|${JSON.stringify(shapes)}`
    if (key === encodedKeyRef.current) return
    const timer = window.setTimeout(() => {
      void encodeResult(bitmap, format, quality, watermark, shapes)
        .then(blob => { encodedKeyRef.current = key; applyEncodedResult(blob, bitmap.width, bitmap.height) })
        .catch(cause => setError(cause instanceof Error ? cause.message : 'The browser could not encode the selected output format.'))
    }, 350)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [format, quality, watermark, shapes, resultUrl, processing])

  const startUpscaling = async () => {
    if (!file || !info || processing) return
    if (!supportedFactor(factor)) {
      setError(`The ${factor}× output would exceed the ${pixelCaps().output / 1_000_000}-megapixel safety limit for this device. Choose 2× or a smaller source image.`)
      return
    }

    setError('')
    clearResult()
    setProcessing(true)
    setStatus('Preparing the image for local AI processing…')
    setModelProgress(null)
    setTileProgress(null)
    const started = performance.now()
    const id = crypto.randomUUID()
    jobIdRef.current = id
    let bitmap: ImageBitmap | null = null

    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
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
          setStatus(`Enhancing image tiles ${progress.completed} of ${progress.total}…${eta} Keep this tab open.`)
        }
      })
      bitmap = null
      setStatus('Preparing your selected download format…')
      rawResultRef.current?.close()
      rawResultRef.current = enhanced.image
      const blob = await encodeResult(enhanced.image, format, quality, watermark, shapes)
      encodedKeyRef.current = `${format}|${quality}|${JSON.stringify(watermark)}|${JSON.stringify(shapes)}`
      applyEncodedResult(blob, enhanced.width, enhanced.height)
      setBackend(enhanced.backend)
      setElapsed((performance.now() - started) / 1000)
      setStatus(`AI enhancement complete. The ${factor}× image is ready to download.`)
      setPanel('export')
      setCompare(50)
    } catch (cause) {
      bitmap?.close()
      const message = cause instanceof Error ? cause.message : 'The image could not be enhanced on this device.'
      if (message.includes('cancelled')) setStatus('Processing cancelled. Your original image is unchanged.')
      else {
        setError(message)
        setStatus('AI image enhancement could not be completed.')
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
    if (!resultUrl || !file) return
    const extension = OUTPUT_FORMATS.find(item => item.value === format)?.extension ?? 'png'
    const anchor = document.createElement('a')
    anchor.href = resultUrl
    anchor.download = `${file.name.replace(/\.[^.]+$/, '') || 'image'}-upscaled-${factor}x.${extension}`
    anchor.click()
  }

  const copyResult = async () => {
    if (!resultUrl) return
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

  const resultPercent = modelProgress?.total ? Math.min(100, (modelProgress.loaded / modelProgress.total) * 100) : null
  const factorCanRun = supportedFactor(factor)

  const panels = [
    { id: 'upload', label: 'Upload', icon: <Upload size={18} /> },
    { id: 'enhance', label: 'Enhance', icon: <SlidersHorizontal size={18} /> },
    { id: 'watermark', label: 'Watermark', icon: <Stamp size={18} /> },
    { id: 'shapes', label: 'Shapes', icon: <Shapes size={18} /> },
    { id: 'export', label: 'Export', icon: <Download size={18} /> },
  ]
  const watermarkOverlay = hasWatermark(watermark) && <WatermarkOverlay value={watermark} onChange={setWatermark} onDelete={() => setWatermark({ ...watermark, text: '', image: '' })} color="#ffffff" ghost={Boolean(resultUrl)} />
  const changeShapes = (next: ShapeAnnotation[], selected: string | null) => { setShapes(next); setSelectedShape(selected) }
  const shapesOverlay = shapes.length > 0 && <ShapePackOverlay shapes={shapes} selectedId={selectedShape} onChange={changeShapes} ghost={Boolean(resultUrl)} />
  const selectedShapeItem = shapes.find(shape => shape.id === selectedShape)
  const centerGuides = { x: (hasWatermark(watermark) && Math.abs(watermark.x - 50) < 2) || Boolean(selectedShapeItem && Math.abs(selectedShapeItem.x - 50) < 2), y: (hasWatermark(watermark) && Math.abs(watermark.y - 50) < 2) || Boolean(selectedShapeItem && Math.abs(selectedShapeItem.y - 50) < 2) }
  const preview = !file || !info
    ? <div className="img-frame-wrap"><div className="img-frame img-frame-empty" style={{ '--img-ar': 1.333, aspectRatio: '4 / 3' } as React.CSSProperties}><ImagePlus size={30} /><strong>Choose an image to begin</strong><span>Real-ESRGAN x4v3 runs in this browser. Your image is never uploaded, and the preview always shows the complete image unstretched.</span></div></div>
    : resultUrl && resultInfo
      ? <><StudioFrame width={resultInfo.width} height={resultInfo.height} guides={centerGuides}>
          <div className="img-compare" style={{ '--split': `${compare}%`, transform: `scale(${zoom})` } as React.CSSProperties}>
            <img src={resultUrl} alt={`AI-enhanced ${factor}× image`} draggable={false} />
            <div className="img-compare-before" aria-hidden="true"><img src={sourceUrl} alt="" draggable={false} /></div>
            <span className="img-compare-label is-before">Original</span><span className="img-compare-label is-after">Enhanced</span>
            <div className="img-compare-divider" aria-hidden="true" />
            <input className="img-compare-slider" type="range" min="0" max="100" value={compare} onChange={event => setCompare(Number(event.target.value))} aria-label="Compare original and enhanced image" />
          </div>
          {watermarkOverlay}
          {shapesOverlay}
        </StudioFrame><p className="img-stage-caption">{info.width.toLocaleString()} × {info.height.toLocaleString()} → {resultInfo.width.toLocaleString()} × {resultInfo.height.toLocaleString()} px · {factor}× · {formatBytes(resultBytes)} · drag the slider to compare</p></>
      : <><StudioFrame width={info.width} height={info.height} guides={centerGuides}>
          <img src={sourceUrl} alt={`Original image: ${file.name}`} draggable={false} />
          {watermarkOverlay}
          {shapesOverlay}
        </StudioFrame><p className="img-stage-caption">{file.name} · {info.width.toLocaleString()} × {info.height.toLocaleString()} px · {readableFormat(file)} · {formatBytes(file.size)} · expected {factor}× output {(info.width * factor).toLocaleString()} × {(info.height * factor).toLocaleString()} px</p></>
  const progressBlock = processing && <div className="upscale-progress" role="status" aria-live="polite"><div className="upscale-progress-heading"><LoaderCircle size={17} className="upscale-spinner" aria-hidden="true" /><span>{status}</span></div>
    {modelProgress && <div className="upscale-progress-track"><progress max="100" value={resultPercent ?? undefined} aria-label="AI model download progress" /><small>{modelProgress.total ? `${formatBytes(modelProgress.loaded)} / ${formatBytes(modelProgress.total)}` : `${formatBytes(modelProgress.loaded)} downloaded`}</small></div>}
    {tileProgress && <div className="upscale-progress-track"><progress max={tileProgress.total} value={tileProgress.completed} aria-label="Image enhancement progress" /><small>{tileProgress.completed} of {tileProgress.total} tiles</small></div>}
    <button type="button" className="img-secondary" onClick={cancelProcessing}>Cancel</button>
  </div>
  return <>
    <ImageStudioShell
      slug="image-upscaler"
      title="AI Image Upscaler"
      subtitle="Local AI enhancement · Real-ESRGAN in your browser"
      icon={<Sparkles size={18} />}
      panels={panels}
      activePanel={panel}
      onPanelChange={setPanel}
      headerAction={resultUrl
        ? <button type="button" className="img-gold-primary" onClick={downloadResult}><Download size={15} /> Download</button>
        : <button type="button" className="img-gold-primary" onClick={() => void startUpscaling()} disabled={!file || processing || !factorCanRun}><Sparkles size={15} /> {processing ? 'Enhancing…' : `Enhance ${factor}×`}</button>}
      stageLabel={resultUrl ? 'Compare preview' : 'Live preview'}
      stageActions={<>
        {resultUrl && <button type="button" className="img-full-preview-trigger" onClick={() => { setCompare(50); setZoom(1) }} aria-label="Reset comparison"><RotateCcw size={14} /> Reset compare</button>}
        {(resultUrl || sourceUrl) && <FullPreviewButton onClick={() => setFullPreviewOpen(true)} />}
      </>}
      preview={preview}
    >
      {error && <p className="upscale-error" role="alert">{error}</p>}
      {panel === 'upload' && <>
        <h3>Upload</h3>
        <div className="upscale-dropzone" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const dropped = event.dataTransfer.files[0]; if (dropped) void loadImage(dropped) }}>
          <input ref={inputRef} className="upscale-file-input" type="file" accept="image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif" onChange={event => { const selected = event.target.files?.[0]; if (selected) void loadImage(selected); event.currentTarget.value = '' }} aria-label="Choose an image to upscale" />
          <span className="upscale-upload-icon"><ImagePlus size={28} aria-hidden="true" /></span>
          <h3>Drop an image here</h3>
          <p>JPG, PNG, WebP, or AVIF · up to 25 MB</p>
          <button type="button" className="img-primary" onClick={() => inputRef.current?.click()}>Browse images</button>
          <small>Decoded and enhanced locally. Model download: about 5 MB, loaded only when you process an image.</small>
        </div>
        {file && info && <dl className="img-stats"><div><dt>{file.name}</dt><dd>{info.width.toLocaleString()} × {info.height.toLocaleString()} px · {readableFormat(file)} · {formatBytes(file.size)}</dd></div></dl>}
        {file && <div className="img-action-row"><button type="button" className="img-primary" onClick={() => setPanel('enhance')}>Enhance settings</button><button type="button" className="img-secondary" onClick={clearImage} disabled={processing}><X size={15} /> Remove image</button></div>}
        <p className="img-note"><ShieldCheck size={14} aria-hidden="true" /> On-device processing. Safety caps on this device: input up to {pixelCaps().input / 1_000_000} megapixels, output up to {pixelCaps().output / 1_000_000} megapixels{pixelCaps().mobile ? ' (mobile limit)' : ''}.</p>
      </>}
      {panel === 'enhance' && <>
        <h3>Enhance settings</h3>
        {!file && <p className="img-note">Choose an image in the Upload panel first.</p>}
        <div className="img-field"><span>Upscaling factor</span><div className="img-chip-row" role="group" aria-label="Upscaling factor">
          {([2, 4] as const).map(value => <button key={value} type="button" className={`img-chip${factor === value ? ' is-active' : ''}`} aria-pressed={factor === value} disabled={!supportedFactor(value) || processing} onClick={() => setFactor(value)}>{value}×<small>{value === 4 ? 'Native model output' : 'Model output, downsampled'}</small></button>)}
        </div><small>Output safety limit: {pixelCaps().output / 1_000_000} megapixels on this device. Large originals may only support 2×.{resultUrl ? ' Changing the factor needs a new Enhance run; format, quality and watermark update the download instantly.' : ''}</small></div>
        <ChipGroup label="Download format" value={format} onChange={value => setFormat(value as OutputFormat)} options={OUTPUT_FORMATS.map(item => ({ value: item.value, label: item.label }))} disabled={processing} />
        {format !== 'image/png' && <label className="file-field"><span>Output compression quality · {Math.round(quality * 100)}%</span><input type="range" min="60" max="100" value={Math.round(quality * 100)} onChange={event => setQuality(Number(event.target.value) / 100)} disabled={processing} /></label>}
        <p className="img-note">The model has one fixed enhancement configuration; the quality slider is file encoding only, not a cosmetic AI quality selector. PNG keeps transparency; JPG flattens it onto white.</p>
        {info && <dl className="img-stats"><div><dt>Expected size</dt><dd>{(info.width * factor).toLocaleString()} × {(info.height * factor).toLocaleString()} px</dd></div></dl>}
        {progressBlock}
        <div className="img-action-row"><button type="button" className="img-primary" onClick={() => void startUpscaling()} disabled={!file || processing || !factorCanRun}><Sparkles size={16} aria-hidden="true" /> Enhance {factor}×</button></div>
      </>}
      {panel === 'watermark' && <>
        <h3>Watermark</h3>
        <WatermarkControls value={watermark} onChange={setWatermark} placeholder="e.g. © Your brand" note="Optional text or image watermark, drawn onto the enhanced image before encoding. Changing it updates the download without re-running the AI model. Drag it on the preview to position it." />
      </>}
      {panel === 'shapes' && <>
        <h3>Shapes</h3>
        <ShapePackControls shapes={shapes} selectedId={selectedShape} onChange={changeShapes} frameAspect={info ? info.width / Math.max(1, info.height) : 1} note="Shapes are drawn onto the enhanced image before encoding. Changing them updates the download without re-running the AI model. Handles and centre guides never export." />
      </>}
      {panel === 'export' && <>
        <h3>Export</h3>
        {progressBlock}
        {!processing && <p className="img-note" aria-live="polite">{status}</p>}
        {resultUrl && resultInfo && info && file && <>
          <dl className="img-stats">
            <div><dt>Original</dt><dd>{info.width.toLocaleString()} × {info.height.toLocaleString()} px · {formatBytes(file.size)}</dd></div>
            <div><dt>Enhanced</dt><dd>{resultInfo.width.toLocaleString()} × {resultInfo.height.toLocaleString()} px · {factor}× · {formatBytes(resultBytes)}</dd></div>
            <div><dt>Processing</dt><dd>{elapsed.toFixed(1)} sec · {backend === 'webgpu' ? 'WebGPU accelerated' : 'WebAssembly CPU'}</dd></div>
          </dl>
          <div className="img-field"><span>Compare zoom</span><div className="img-chip-row" role="group" aria-label="Compare zoom">
            <button type="button" className="img-chip" onClick={() => setZoom(value => Math.max(1, value - 0.25))} disabled={zoom <= 1} aria-label="Zoom out"><Minus size={14} /></button>
            <span className="img-chip" aria-live="polite">{Math.round(zoom * 100)}%</span>
            <button type="button" className="img-chip" onClick={() => setZoom(value => Math.min(2, value + 0.25))} disabled={zoom >= 2} aria-label="Zoom in"><Plus size={14} /></button>
          </div><small>Use the Full preview button for a larger view with background selector and zoom.</small></div>
          <div className="img-action-row">
            <button type="button" className="img-primary" onClick={downloadResult}><Download size={16} aria-hidden="true" /> Download enhanced image</button>
            <button type="button" className="img-secondary" onClick={() => void copyResult()}>{copied ? <Check size={16} aria-hidden="true" /> : <Clipboard size={16} aria-hidden="true" />} {copied ? 'Copied' : 'Copy image'}</button>
            <button type="button" className="img-secondary" onClick={clearImage}><Check size={16} aria-hidden="true" /> Process another image</button>
          </div>
        </>}
        {!resultUrl && !processing && <div className="img-action-row"><button type="button" className="img-primary" onClick={() => void startUpscaling()} disabled={!file || !factorCanRun}><Sparkles size={16} aria-hidden="true" /> Enhance {factor}×</button></div>}
      </>}
    </ImageStudioShell>
    {fullPreviewOpen && (resultUrl || sourceUrl) && <ImageFullPreview title="AI Image Upscaler — full preview" caption={resultUrl && resultInfo ? `Enhanced ${resultInfo.width.toLocaleString()} × ${resultInfo.height.toLocaleString()} px with watermark at its true proportions.` : 'Source image with watermark at its true proportions.'} onClose={() => setFullPreviewOpen(false)}>
      <FullPreviewFrame width={resultUrl && resultInfo ? resultInfo.width : info?.width || 4} height={resultUrl && resultInfo ? resultInfo.height : info?.height || 3}>
        <img src={resultUrl || sourceUrl} alt="AI upscaler full preview" />
        {!resultUrl && hasWatermark(watermark) && <WatermarkOverlay value={watermark} onChange={setWatermark} interactive={false} color="#ffffff" />}
        {!resultUrl && shapes.length > 0 && <ShapePackOverlay shapes={shapes} interactive={false} />}
      </FullPreviewFrame>
    </ImageFullPreview>}
  </>
}
