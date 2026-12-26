'use client'

import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Camera, Check, Download, FileVideo2, LoaderCircle, Redo2, ShieldCheck, SlidersHorizontal, Sparkles, Undo2, Upload, Volume2, X } from 'lucide-react'
import { ChipGroup, FullPreviewButton, FullPreviewFrame, ImageFullPreview, ImageStudioShell, StudioFrame } from '@/components/image-studio-shell'
import { useProgressAutoScroll } from '@/components/progress-auto-scroll'
import { useStudioHistory } from '@/components/studio-history'
import type { Conversion, Input, Output } from 'mediabunny'
import { VIDEO_OVERLAY_PANELS, VideoOverlayLayer, VideoOverlayPanelContent, encodeVideoOverlay, useVideoOverlay } from '@/components/video-overlay'
import { backendLabel, cancelUpscale, createUpscalerWorker, deviceHints, estimateSeconds, formatEstimate, hasWebGpuApi, probeWebGpu, runUpscale, type UpscaleBackend, type UpscaleMode, type WebGpuProbe } from '@/components/upscaler-worker-client'

type OutputFormat = 'mp4' | 'webm'
type QualityLevel = 'medium' | 'high' | 'very-high'
type AudioMode = 'keep' | 'remove'
type VideoMetadata = { duration: number; width: number; height: number; hasAudio: boolean; mimeType: string; codec: string; frameRate: number | null }
type FileHandle = { createWritable(): Promise<FileSystemWritableFileStream>; getFile(): Promise<File> }
type SaveWindow = Window & { showSaveFilePicker?: (options?: { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileHandle> }

const MODEL_NAME = 'Real-ESRGAN x4v3'
const MAX_FILE_SIZE = 250 * 1024 * 1024
// Fast Enhance (shader, no model) is the mobile-viable path: up to 60s of
// 1080p60, output capped at 1440p on phones / 4K on desktop. AI Quality is
// per-frame Real-ESRGAN: desktop WebGPU with the previous conservative caps,
// and on phones only tiny clips (<=360p, <=5s, 2x) with WebGPU. AI on the
// CPU (WASM) is disabled for video — it would take minutes per frame.
const FAST_MAX_DURATION = 60
const AI_MAX_DURATION = 12
const AI_MOBILE_MAX_DURATION = 5
const MAX_INPUT_PIXELS = 1920 * 1080
const AI_MOBILE_MAX_INPUT_PIXELS = 640 * 360
const MAX_FPS = 60
const FAST_MAX_FRAMES = 3600
const AI_MAX_FRAMES = 300
const MAX_BUFFER_BYTES = 120 * 1024 * 1024
const FAST_FACTORS = [1.33, 1.5, 2, 4] as const
const AI_FACTORS = [2, 4] as const

function outputCaps(mode: UpscaleMode, mobile: boolean) {
  if (mode === 'fast') return mobile ? { pixels: 2560 * 1440, maxDimension: 2560 } : { pixels: 3840 * 2160, maxDimension: 3840 }
  return mobile ? { pixels: 1280 * 720, maxDimension: 1280 } : { pixels: 16_000_000, maxDimension: 7680 }
}
function even(value: number) { return Math.max(2, Math.round(value / 2) * 2) }
function factorLabel(value: number) { return `${Number.isInteger(value) ? value : value.toFixed(2).replace(/0$/, '')}×` }

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const remainder = Math.floor(seconds % 60)
  return `${minutes}:${String(remainder).padStart(2, '0')}`
}

function isMobileOrTablet() {
  return deviceHints().mobile
}

export function VideoUpscalerWorkspace() {
  const inputRef = useRef<HTMLInputElement>(null)
  const workerRef = useRef<Worker | null>(null)
  const conversionRef = useRef<Conversion | null>(null)
  const sourceUrlRef = useRef('')
  const resultUrlRef = useRef('')
  const currentJobRef = useRef<string | null>(null)
  const processedFramesRef = useRef(0)
  const cancelRef = useRef(false)
  const [mobile, setMobile] = useState(false)
  const [mode, setMode] = useState<UpscaleMode>('fast')
  const [gpuProbe, setGpuProbe] = useState<WebGpuProbe | null>(null)
  const [backend, setBackend] = useState<UpscaleBackend | null>(null)
  const [backendThreads, setBackendThreads] = useState(0)
  const modeChosenRef = useRef(false)
  const [file, setFile] = useState<File | null>(null)
  const [sourceUrl, setSourceUrl] = useState('')
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null)
  const [factor, setFactor] = useState<number>(2)
  const [format, setFormat] = useState<OutputFormat>('mp4')
  const [formats, setFormats] = useState<OutputFormat[]>([])
  const [error, setError] = useState('')
  const [status, setStatus] = useState('Choose a supported video to begin. Processing stays on this device.')
  const [engineStatus, setEngineStatus] = useState('Fast Enhance needs no download. The AI model loads only for AI Quality.')
  const [modelProgress, setModelProgress] = useState<{ loaded: number; total: number | null } | null>(null)
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [processedFrames, setProcessedFrames] = useState(0)
  const [resultUrl, setResultUrl] = useState('')
  const [resultName, setResultName] = useState('')
  const [resultBytes, setResultBytes] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [directSaved, setDirectSaved] = useState(false)
  const [panel, setPanel] = useState('upload')
  const [focusRequest, setFocusRequest] = useState<{ panelId: string; nonce: number; expand?: boolean } | undefined>()
  const focusPanel = (panelId: string, expand?: boolean) => { setPanel(panelId); setFocusRequest({ panelId, nonce: Date.now(), expand }) }
  const [quality, setQuality] = useState<QualityLevel>('high')
  const [audioMode, setAudioMode] = useState<AudioMode>('keep')
  const [volume, setVolume] = useState(100)
  // Compare by default after enhancing; the Result chip shows the
  // enhanced video only, and Edit again returns to source/settings.
  const [previewChoice, setPreviewChoice] = useState<'source' | 'result' | 'compare'>('source')
  const [compare, setCompare] = useState(50)
  const compareSourceRef = useRef<HTMLVideoElement>(null)
  const [fullPreviewOpen, setFullPreviewOpen] = useState(false)
  const [snapshotUrl, setSnapshotUrl] = useState('')
  const overlay = useVideoOverlay()
  const [cleanResultUrl, setCleanResultUrl] = useState('')
  const cleanResultUrlRef = useRef('')
  const cleanResultBlobRef = useRef<Blob | null>(null)
  const [overlayEncoding, setOverlayEncoding] = useState(false)
  const overlayKeyRef = useRef('')
  const overlayRunRef = useRef(0)
  const stageVideoRef = useRef<HTMLVideoElement>(null)
  const snapshotUrlRef = useRef('')
  const loadRunRef = useRef(0)

  useEffect(() => {
    const isMobile = isMobileOrTablet()
    setMobile(isMobile)
    // Default: Fast Enhance on phones (AI per frame is not viable there) and
    // wherever WebGPU is missing; AI Quality on desktop WebGPU. Switchable.
    if (!isMobile && hasWebGpuApi()) setMode('ai')
    let alive = true
    void probeWebGpu().then(probe => {
      if (!alive) return
      setGpuProbe(probe)
      if (!probe.available && !modeChosenRef.current) setMode('fast')
    })
    return () => { alive = false }
  }, [])

  useEffect(() => () => {
    void conversionRef.current?.cancel()
    workerRef.current?.terminate()
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current)
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    if (snapshotUrlRef.current) URL.revokeObjectURL(snapshotUrlRef.current)
  }, [])

  const outputDims = (value: number = factor) => metadata ? { width: even(metadata.width * value), height: even(metadata.height * value) } : null
  const estimatedFrames = metadata?.frameRate ? Math.ceil(metadata.duration * metadata.frameRate) : null
  // Why a mode cannot run this clip, or null when it can. Fast Enhance is
  // available everywhere within the load caps; AI Quality is gated by
  // WebGPU and, on phones, by tiny-clip limits.
  const modeBlockReason = (forMode: UpscaleMode): string | null => {
    if (forMode === 'fast' || !metadata) return null
    if (gpuProbe && !gpuProbe.available) return 'AI Quality video needs WebGPU, which this browser does not provide. The CPU path would take minutes per frame, so it is disabled for video — use Fast Enhance instead.'
    if (mobile) {
      if (metadata.width * metadata.height > AI_MOBILE_MAX_INPUT_PIXELS) return 'AI Quality on a phone is limited to 360p clips. Use Fast Enhance for this video, or AI Quality on a desktop with WebGPU.'
      if (metadata.duration > AI_MOBILE_MAX_DURATION) return `AI Quality on a phone is limited to ${AI_MOBILE_MAX_DURATION}-second clips. Use Fast Enhance for this video.`
    } else {
      if (metadata.duration > AI_MAX_DURATION) return `AI Quality is limited to ${AI_MAX_DURATION}-second clips. Use Fast Enhance for longer videos.`
      if (estimatedFrames && estimatedFrames > AI_MAX_FRAMES) return `AI Quality is limited to about ${AI_MAX_FRAMES} frames. Use Fast Enhance, or a shorter/lower-frame-rate clip.`
    }
    return null
  }
  const supportedFactor = (value: number, forMode: UpscaleMode = mode) => {
    if (!metadata || modeBlockReason(forMode)) return false
    if (forMode === 'ai' && mobile && value !== 2) return false
    const dims = { width: even(metadata.width * value), height: even(metadata.height * value) }
    const caps = outputCaps(forMode, mobile)
    return dims.width * dims.height <= caps.pixels && Math.max(dims.width, dims.height) <= caps.maxDimension
  }
  const defaultFactor = (forMode: UpscaleMode, details: VideoMetadata, isMobile: boolean) => {
    const options = forMode === 'ai' ? [2, 1.5, 1.33] : [2, 1.5, 1.33]
    const caps = outputCaps(forMode, isMobile)
    for (const value of options) {
      if (forMode === 'ai' && value !== 2) continue
      const width = even(details.width * value)
      const height = even(details.height * value)
      if (width * height <= caps.pixels && Math.max(width, height) <= caps.maxDimension) return value
    }
    return forMode === 'ai' ? 2 : 1.33
  }
  const chooseMode = (next: UpscaleMode) => {
    modeChosenRef.current = true
    setMode(next)
    setError('')
    releaseResult()
    if (metadata && !supportedFactor(factor, next)) setFactor(defaultFactor(next, metadata, mobile))
    if (next === 'ai' && factor < 2) setFactor(2)
  }
  const estimate = metadata ? estimateSeconds({
    mode,
    inputPixels: metadata.width * metadata.height,
    outputPixels: (outputDims()?.width ?? metadata.width) * (outputDims()?.height ?? metadata.height),
    frames: estimatedFrames ?? Math.ceil(metadata.duration * 30),
    backend,
    webGpuAvailable: gpuProbe?.available ?? hasWebGpuApi(),
    shaderF16: gpuProbe?.shaderF16,
    mobile,
  }) : null

  // Keep the selected scale valid when mode/device/clip changes under it
  // (e.g. WebGPU probe resolving to unavailable flips AI -> Fast).
  useEffect(() => {
    if (!metadata || processing) return
    if (!supportedFactor(factor)) {
      const next = defaultFactor(mode, metadata, mobile)
      if (next !== factor) setFactor(next)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, metadata, mobile])

  // Re-probe encoders whenever the actual output dimensions change.
  useEffect(() => {
    if (!metadata) return
    let alive = true
    const dims = outputDims(factor)
    if (!dims) return
    void (async () => {
      try {
        const { canEncodeAudio, canEncodeVideo, Quality } = await import('mediabunny')
        const options = { width: dims.width, height: dims.height, frameRate: metadata.frameRate ?? undefined, quality: new Quality(quality) }
        const [mp4Video, mp4Audio, webmVideo, webmAudio] = await Promise.all([
          canEncodeVideo('avc', options),
          metadata.hasAudio ? canEncodeAudio('aac') : Promise.resolve(true),
          canEncodeVideo('vp8', options),
          metadata.hasAudio ? canEncodeAudio('opus') : Promise.resolve(true),
        ])
        if (!alive) return
        const available: OutputFormat[] = []
        if (mp4Video && (mp4Audio || audioMode === 'remove')) available.push('mp4')
        if (webmVideo && (webmAudio || audioMode === 'remove')) available.push('webm')
        setFormats(available)
        setFormat(current => available.includes(current) ? current : (available[0] ?? current))
      } catch { /* start-of-processing probe remains authoritative */ }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [factor, mode, metadata, quality, audioMode])

  const history = useStudioHistory(
    { factor, format, quality, audioMode, volume, mode },
    snapshot => {
      setFactor(snapshot.factor as number)
      if (snapshot.mode) { modeChosenRef.current = true; setMode(snapshot.mode as UpscaleMode) }
      setFormat(snapshot.format as OutputFormat)
      setQuality(snapshot.quality as QualityLevel)
      setAudioMode(snapshot.audioMode as AudioMode)
      setVolume(snapshot.volume)
      releaseResult()
    },
  )

  const releaseResult = () => {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    resultUrlRef.current = ''
    if (cleanResultUrlRef.current) URL.revokeObjectURL(cleanResultUrlRef.current)
    cleanResultUrlRef.current = ''
    cleanResultBlobRef.current = null
    overlayKeyRef.current = ''
    setCleanResultUrl('')
    setResultUrl('')
    setResultName('')
    setResultBytes(0)
    setElapsed(0)
    setDirectSaved(false)
    setPreviewChoice('source')
  }

  const loadVideo = async (nextFile: File) => {
    if (processing) return
    const runId = ++loadRunRef.current
    if (snapshotUrlRef.current) URL.revokeObjectURL(snapshotUrlRef.current)
    snapshotUrlRef.current = ''
    setSnapshotUrl('')
    setError('')
    releaseResult()
    if (nextFile.size > MAX_FILE_SIZE) {
      setError('This video is larger than the 250 MB safety limit. Choose a smaller file.')
      return
    }
    if (!/\.(mp4|mov|webm|m4v|mkv)$/i.test(nextFile.name) && !nextFile.type.startsWith('video/')) {
      setError('Choose a supported MP4, WebM, or compatible MOV video.')
      return
    }

    setStatus('Checking local video decoding and output encoders…')
    let input: Input | null = null
    try {
      const { ALL_FORMATS, BlobSource, Input: MediaInput, canEncodeAudio, canEncodeVideo } = await import('mediabunny')
      input = new MediaInput({ formats: ALL_FORMATS, source: new BlobSource(nextFile) })
      if (!(await input.canRead())) throw new Error('This file container is not supported. Try an MP4 or WebM file.')
      const videoTrack = await input.getPrimaryVideoTrack()
      if (!videoTrack) throw new Error('No video track was found in this file.')
      if (!(await videoTrack.canDecode())) throw new Error('This browser cannot decode the video codec in this file. Try a compatible H.264 MP4 or VP8/VP9 WebM.')
      const durationValue = await input.getDurationFromMetadata([videoTrack])
      const duration = durationValue && durationValue > 0 ? durationValue : await input.computeDuration([videoTrack])
      const [width, height, mimeType, codec, audioTrack] = await Promise.all([
        videoTrack.getDisplayWidth(),
        videoTrack.getDisplayHeight(),
        input.getMimeType(),
        videoTrack.getCodecParameterString(),
        input.getPrimaryAudioTrack(),
      ])
      let frameRate: number | null = null
      try {
        const metrics = await videoTrack.computeFrameRateMetrics({ targetPacketCount: 24 })
        if (metrics.bestGuessFrameRate > 0 && Number.isFinite(metrics.bestGuessFrameRate)) frameRate = metrics.bestGuessFrameRate
      } catch {
        frameRate = null
      }
      if (duration > FAST_MAX_DURATION) throw new Error(`Videos are limited to ${FAST_MAX_DURATION} seconds to keep browser memory use bounded. Trim the source first and try again.`)
      if (width * height > MAX_INPUT_PIXELS) throw new Error('This video exceeds the 1080p input-resolution safety limit.')
      if (frameRate && frameRate > MAX_FPS) throw new Error(`Videos above ${MAX_FPS} frames per second exceed the current frame-processing limit.`)
      if (frameRate && duration * frameRate > FAST_MAX_FRAMES) throw new Error(`This video is estimated to contain more than ${FAST_MAX_FRAMES} frames. Choose a shorter clip or a lower frame-rate source.`)

      const details = { duration, width, height, hasAudio: Boolean(audioTrack), mimeType, codec: codec || 'Unknown', frameRate }
      const isMobile = isMobileOrTablet()
      // A clip AI Quality cannot take (too long/large) loaded under the
      // desktop AI default switches to Fast Enhance instead of failing the
      // encoder probe at AI output dimensions. An explicit AI choice is kept
      // and explained by the mode block reason instead.
      const aiBlocked = mode === 'ai' && (isMobile
        ? width * height > AI_MOBILE_MAX_INPUT_PIXELS || duration > AI_MOBILE_MAX_DURATION
        : duration > AI_MAX_DURATION || (frameRate !== null && duration * frameRate > AI_MAX_FRAMES))
      const effectiveMode: UpscaleMode = aiBlocked && !modeChosenRef.current ? 'fast' : mode
      if (effectiveMode !== mode) setMode(effectiveMode)
      const initialFactor = defaultFactor(effectiveMode, details, isMobile)
      // Probe encoders at the actual output dimensions: a browser that can
      // encode 720p may still refuse 1440p/4K, and that must surface before
      // processing, not after minutes of frame work.
      const probeWidth = even(width * initialFactor)
      const probeHeight = even(height * initialFactor)
      const probeOptions = { width: probeWidth, height: probeHeight, frameRate: frameRate ?? undefined }
      const [mp4Video, mp4Audio, webmVideo, webmAudio] = await Promise.all([
        canEncodeVideo('avc', probeOptions),
        audioTrack ? canEncodeAudio('aac') : Promise.resolve(true),
        canEncodeVideo('vp8', probeOptions),
        audioTrack ? canEncodeAudio('opus') : Promise.resolve(true),
      ])
      const available: OutputFormat[] = []
      if (mp4Video && (mp4Audio || audioMode === 'remove')) available.push('mp4')
      if (webmVideo && (webmAudio || audioMode === 'remove')) available.push('webm')
      // No audio encoder here is not a dead end: offer the silent export
      // (Remove audio) instead of refusing the whole video.
      const silentOnly = !available.length && Boolean(audioTrack) && (mp4Video || webmVideo)
      if (silentOnly) {
        if (mp4Video) available.push('mp4')
        if (webmVideo) available.push('webm')
        setAudioMode('remove')
      }
      if (!available.length) throw new Error(`This browser cannot encode ${probeWidth} × ${probeHeight} output — this device's encoder may cap below that size. Try a smaller source clip or current Chrome or Edge.`)
      if (runId !== loadRunRef.current) return

      setMetadata(details)
      setFormats(available)
      setFormat(available.includes('mp4') ? 'mp4' : 'webm')
      setFactor(initialFactor)
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current)
      const url = URL.createObjectURL(nextFile)
      sourceUrlRef.current = url
      setSourceUrl(url)
      setFile(nextFile)
      setProcessedFrames(0)
      processedFramesRef.current = 0
      history.reset({ factor: initialFactor, format: available.includes('mp4') ? 'mp4' : 'webm', quality, audioMode, volume, mode: effectiveMode })
      setPreviewChoice('source')
      focusPanel('enhance')
      setStatus(silentOnly
        ? 'Video ready. This browser cannot encode the audio track, so the enhanced clip will be silent (Remove audio is selected in the Audio panel).'
        : effectiveMode === 'ai' ? 'Video ready. AI Quality enhances every frame on your GPU.' : 'Video ready. Fast Enhance upscales and sharpens every frame in seconds.')
    } catch (cause) {
      if (runId !== loadRunRef.current) return
      const message = cause instanceof Error ? cause.message : 'This video could not be prepared for local processing.'
      setError(message)
      setStatus('Video compatibility checks did not pass.')
    } finally {
      input?.dispose()
    }
  }

  const clearVideo = async () => {
    loadRunRef.current += 1
    cancelRef.current = true
    if (currentJobRef.current) cancelUpscale(workerRef.current, currentJobRef.current)
    await conversionRef.current?.cancel().catch(() => undefined)
    conversionRef.current = null
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current)
    sourceUrlRef.current = ''
    setSourceUrl('')
    setFile(null)
    setMetadata(null)
    setFormats([])
    setProcessing(false)
    setProgress(0)
    setProcessedFrames(0)
    processedFramesRef.current = 0
    setModelProgress(null)
    setError('')
    setEngineStatus('Fast Enhance needs no download. The AI model loads only for AI Quality.')
    setBackend(null)
    setStatus('Choose a supported video to begin. Processing stays on this device.')
    setPreviewChoice('source')
    setPanel('upload')
    history.reset({ factor: 2, format, quality, audioMode, volume, mode })
    releaseResult()
  }

  const saveSnapshot = () => {
    const player = stageVideoRef.current
    if (!player || !metadata) return
    const canvas = document.createElement('canvas')
    canvas.width = player.videoWidth || metadata.width
    canvas.height = player.videoHeight || metadata.height
    const context = canvas.getContext('2d')
    if (!context || !canvas.width || !canvas.height) { setError('This frame could not be captured. Play or seek the video first, then try again.'); return }
    try { context.drawImage(player, 0, 0, canvas.width, canvas.height) } catch { setError('This frame could not be captured in this browser.'); return }
    canvas.toBlob(blob => {
      if (!blob) { setError('The frame snapshot could not be created.'); return }
      if (snapshotUrlRef.current) URL.revokeObjectURL(snapshotUrlRef.current)
      const url = URL.createObjectURL(blob)
      snapshotUrlRef.current = url
      setSnapshotUrl(url)
      setStatus('Frame captured as a PNG — download it from the Enhance panel.')
    }, 'image/png')
  }

  const startProcessing = async () => {
    if (!file || !metadata || processing) return
    const blockReason = modeBlockReason(mode)
    if (blockReason) { setError(blockReason); return }
    if (!supportedFactor(factor)) {
      setError(`The ${factorLabel(factor)} output exceeds the ${mode === 'fast' ? (mobile ? '1440p phone' : '4K') : 'AI Quality'} output limit for this video. Choose a smaller scale${mode === 'ai' ? ' or Fast Enhance' : ''}.`)
      return
    }
    setError('')
    releaseResult()
    setProcessing(true)
    setPanel('export')
    setProgress(0)
    setProcessedFrames(0)
    processedFramesRef.current = 0
    setModelProgress(null)
    setEngineStatus(mode === 'ai' ? 'Preparing the local AI model…' : 'Preparing Fast Enhance…')
    setStatus('Preparing the source video and checking export compatibility…')
    const started = performance.now()
    const jobId = crypto.randomUUID()
    currentJobRef.current = jobId
    cancelRef.current = false

    const saveWindow = window as SaveWindow
    const dims = mode === 'ai' ? { width: metadata.width * factor, height: metadata.height * factor } : outputDims(factor) ?? { width: metadata.width, height: metadata.height }
    // Estimate encoded size from output pixels/frame-rate/duration rather
    // than source file size (a highly compressed source can still produce a
    // large export, and vice versa).
    const bitsPerPixel = quality === 'very-high' ? 0.16 : quality === 'high' ? 0.11 : 0.07
    const predictedSize = (dims.width * dims.height * (metadata.frameRate ?? 30) * metadata.duration * bitsPerPixel) / 8
    const directToDisk = predictedSize > MAX_BUFFER_BYTES && typeof saveWindow.showSaveFilePicker === 'function'
    if (predictedSize > MAX_BUFFER_BYTES && !directToDisk) {
      setError(`This export is estimated at about ${formatBytes(predictedSize)}, too much to hold in browser memory here. Try a shorter clip, a smaller scale, or Medium encoding quality${mobile ? '' : ', or desktop Chrome/Edge with direct-to-disk saving'}.`)
      setStatus('Export was stopped before processing to protect browser memory.')
      setProcessing(false)
      currentJobRef.current = null
      return
    }

    let writable: FileSystemWritableFileStream | null = null
    let input: Input | null = null
    let conversion: Conversion | null = null
    let output: Output | null = null

    try {
      const { canEncodeVideo, canEncodeAudio, Quality: ProbeQuality } = await import('mediabunny')
      const canEncode = await canEncodeVideo(format === 'mp4' ? 'avc' : 'vp8', {
        width: dims.width,
        height: dims.height,
        frameRate: metadata.frameRate ?? undefined,
        quality: new ProbeQuality(quality),
      })
      const canEncodeSound = !metadata.hasAudio || audioMode === 'remove' || await canEncodeAudio(format === 'mp4' ? 'aac' : 'opus')
      if (!canEncode || !canEncodeSound) throw new Error(`This browser cannot encode ${dims.width} × ${dims.height} ${format.toUpperCase()}${metadata.hasAudio && audioMode === 'keep' ? ' with the detected audio' : ''}. Choose a smaller scale or the other output format.`)
      const extension = format === 'mp4' ? 'mp4' : 'webm'
      const outputName = `digitalivez-upscaled-video-${factorLabel(factor).replace('×', 'x')}.${extension}`
      let target: import('mediabunny').BufferTarget | import('mediabunny').StreamTarget
      let handle: FileHandle | null = null
      if (directToDisk && saveWindow.showSaveFilePicker) {
        handle = await saveWindow.showSaveFilePicker({
          suggestedName: outputName,
          types: [{ description: `${format.toUpperCase()} video`, accept: { [format === 'mp4' ? 'video/mp4' : 'video/webm']: [`.${extension}`] } }],
        })
        writable = await handle.createWritable()
        const { StreamTarget } = await import('mediabunny')
        target = new StreamTarget(writable as unknown as WritableStream<import('mediabunny').StreamTargetChunk>, { chunked: true })
      } else {
        const { BufferTarget } = await import('mediabunny')
        target = new BufferTarget()
      }

      const { ALL_FORMATS, AudioSample, BlobSource, BufferTarget, Conversion: MediaConversion, Input: MediaInput, Mp4OutputFormat, Output: MediaOutput, Quality, WebMOutputFormat } = await import('mediabunny')
      input = new MediaInput({ formats: ALL_FORMATS, source: new BlobSource(file) })
      if (!(await input.canRead())) throw new Error('The selected video could not be read. Choose another supported file.')
      const videoTrack = await input.getPrimaryVideoTrack()
      const audioTrack = metadata.hasAudio ? await input.getPrimaryAudioTrack() : null
      if (!videoTrack || !(await videoTrack.canDecode())) throw new Error('The source video codec is no longer available for decoding in this browser.')
      workerRef.current ??= createUpscalerWorker()
      const modelWorker = workerRef.current
      let lastFrameTimestamp = Number.NEGATIVE_INFINITY
      let queue = Promise.resolve<void>(undefined)
      const processFrame = (sample: import('mediabunny').VideoSample) => {
        const work = queue.then(async () => {
          if (cancelRef.current) throw new Error('Processing cancelled.')
          const frameLimit = mode === 'ai' ? AI_MAX_FRAMES : FAST_MAX_FRAMES
          if (processedFramesRef.current >= frameLimit) throw new Error(`The video exceeded the ${frameLimit}-frame safety limit for ${mode === 'ai' ? 'AI Quality' : 'Fast Enhance'}. Use a shorter clip${mode === 'ai' ? ' or Fast Enhance' : ''}.`)
          if (!Number.isFinite(sample.timestamp) || sample.timestamp < lastFrameTimestamp) throw new Error(`Frame ${processedFramesRef.current + 1} had an invalid or out-of-order timestamp. Export was stopped rather than silently changing video timing.`)
          lastFrameTimestamp = sample.timestamp
          if (!Number.isSafeInteger(sample.displayWidth) || !Number.isSafeInteger(sample.displayHeight) || sample.displayWidth < 1 || sample.displayHeight < 1) throw new Error(`Frame ${processedFramesRef.current + 1} has invalid dimensions; export was stopped.`)
          const frameCanvas = new OffscreenCanvas(sample.displayWidth, sample.displayHeight)
          const frameContext = frameCanvas.getContext('2d')
          if (!frameContext) throw new Error('This browser could not prepare a video frame for enhancement.')
          sample.draw(frameContext, 0, 0)
          const frame = frameCanvas.transferToImageBitmap()
          const frameId = `${jobId}-${processedFramesRef.current + 1}`
          const enhanced = await runUpscale(modelWorker, frameId, frame, factor, message => {
            if (message.type === 'status') setEngineStatus(message.message)
            if (message.type === 'backend') { setBackend(message.backend); setBackendThreads(message.threads) }
            if (message.type === 'model-progress') {
              setModelProgress({ loaded: message.loaded, total: message.total })
              setEngineStatus('Downloading the AI model. Your video frames remain on this device.')
            }
          }, {
            mode,
            lightweight: true,
            requireGpu: mode === 'ai',
            ...(mode === 'fast' ? { targetWidth: dims.width, targetHeight: dims.height } : {}),
          })
          if (cancelRef.current) {
            enhanced.image.close()
            throw new Error('Processing cancelled.')
          }
          const expectedWidth = mode === 'fast' ? dims.width : sample.displayWidth * factor
          const expectedHeight = mode === 'fast' ? dims.height : sample.displayHeight * factor
          if (enhanced.width !== expectedWidth || enhanced.height !== expectedHeight || enhanced.image.width !== expectedWidth || enhanced.image.height !== expectedHeight) {
            enhanced.image.close()
            throw new Error(`Frame ${processedFramesRef.current + 1} did not produce the expected ${expectedWidth} × ${expectedHeight} output. The export was stopped rather than including an incomplete frame.`)
          }
          processedFramesRef.current++
          if (processedFramesRef.current % 2 === 0 || processedFramesRef.current === 1) {
            setProcessedFrames(processedFramesRef.current)
            if (estimatedFrames && processedFramesRef.current > 2 && processedFramesRef.current < estimatedFrames) {
              const elapsedSec = (performance.now() - started) / 1000
              const etaSec = Math.max(1, Math.round((elapsedSec / processedFramesRef.current) * (estimatedFrames - processedFramesRef.current)))
              setStatus(`Enhancing and encoding… frame ${processedFramesRef.current} of about ${estimatedFrames} · about ${etaSec < 90 ? `${etaSec} sec` : `${Math.round(etaSec / 60)} min`} left. Keep this tab open.`)
            }
          }
          return enhanced.image
        })
        queue = work.then(() => undefined, () => undefined)
        return work
      }
      const outputFormat = format === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat()
      output = new MediaOutput({ format: outputFormat, target })
      conversion = await MediaConversion.init({
        input,
        output,
        tracks: 'primary',
        copy: false,
        video: {
          codec: format === 'mp4' ? 'avc' : 'vp8',
          quality: new Quality(quality),
          processedWidth: dims.width,
          processedHeight: dims.height,
          maximumPacketCount: 1,
          process: processFrame,
        },
        ...(audioTrack
          ? audioMode === 'remove'
            ? { audio: { discard: true } }
            : {
                audio: {
                  codec: format === 'mp4' ? 'aac' as const : 'opus' as const,
                  quality: new Quality(quality),
                  ...(volume !== 100
                    ? {
                        process: (sample: import('mediabunny').AudioSample) => {
                          const channels = sample.numberOfChannels
                          const frames = sample.numberOfFrames
                          const data = new Float32Array(frames * channels)
                          for (let channel = 0; channel < channels; channel += 1) {
                            sample.copyTo(data.subarray(channel * frames, (channel + 1) * frames), { planeIndex: channel, format: 'f32-planar' })
                          }
                          const gain = volume / 100
                          for (let index = 0; index < data.length; index += 1) data[index] = Math.max(-1, Math.min(1, data[index] * gain))
                          return new AudioSample({ data, format: 'f32-planar', numberOfChannels: channels, sampleRate: sample.sampleRate, timestamp: sample.timestamp })
                        },
                      }
                    : {}),
                },
              }
          : {}),
      })
      conversionRef.current = conversion
      if (!conversion.isValid) throw new Error('The selected output format cannot encode all required tracks.')
      const expectedAudio = audioMode === 'keep' ? audioTrack : null
      const discardedRequiredTrack = conversion.discardedTracks.some(({ track, reason }) => track === videoTrack || (expectedAudio && track === expectedAudio && reason !== 'discarded_by_user'))
      if (!conversion.utilizedTracks.includes(videoTrack) || (expectedAudio && !conversion.utilizedTracks.includes(expectedAudio)) || discardedRequiredTrack) {
        throw new Error('The browser could not keep the video and detected audio tracks in the selected output. Choose another format or a smaller scale.')
      }
      if (cancelRef.current) throw new Error('Processing cancelled.')
      conversion.onProgress = value => {
        const percent = Math.max(0, Math.min(99, Math.floor(value * 100)))
        setProgress(percent)
      }
      setStatus(mode === 'ai'
        ? `Processing about ${estimatedFrames ?? '—'} frames with ${MODEL_NAME} on your GPU. Keep this tab open.`
        : `Fast Enhance: about ${estimatedFrames ?? '—'} frames, estimated ${estimate ? formatEstimate(estimate) : 'a short time'}. Keep this tab open.`)
      await conversion.execute()
      if (cancelRef.current) throw new Error('Processing cancelled.')
      if (processedFramesRef.current < 1) throw new Error('The conversion produced no successfully enhanced frames. No export was created.')
      setProgress(100)
      setProcessedFrames(processedFramesRef.current)

      let result: File
      if (handle) {
        result = await handle.getFile()
        setDirectSaved(true)
      } else {
        const buffer = (target as InstanceType<typeof BufferTarget>).buffer
        if (!buffer) throw new Error('The conversion finished but no video file was produced.')
        if (buffer.byteLength > MAX_BUFFER_BYTES) throw new Error('The output exceeded the browser memory limit. Try a shorter clip, a smaller scale, or Medium encoding quality.')
        result = new File([buffer], outputName, { type: format === 'mp4' ? 'video/mp4' : 'video/webm' })
      }
      cleanResultBlobRef.current = handle ? null : result
      if (cleanResultUrlRef.current) URL.revokeObjectURL(cleanResultUrlRef.current)
      const cleanUrl = URL.createObjectURL(result)
      cleanResultUrlRef.current = cleanUrl
      setCleanResultUrl(cleanUrl)
      overlayKeyRef.current = ''
      const nextUrl = URL.createObjectURL(result)
      resultUrlRef.current = nextUrl
      setResultUrl(nextUrl)
      setResultName(outputName)
      setResultBytes(result.size)
      setElapsed((performance.now() - started) / 1000)
      setPreviewChoice('compare'); setCompare(50); focusPanel('export', false)
      setStatus(`Video enhancement complete. ${processedFramesRef.current} frames were processed with ${mode === 'ai' ? 'AI Quality' : 'Fast Enhance'} — drag the handle to compare, or tap Result for the enhanced video only. The file is ready.`)
    } catch (cause) {
      await writable?.abort().catch(() => undefined)
      if (cause instanceof DOMException && cause.name === 'AbortError' && !cancelRef.current) {
        setStatus('Save dialog cancelled. No video was processed.')
      } else if (cancelRef.current || (cause instanceof Error && cause.message.toLowerCase().includes('cancel'))) {
        setStatus('Processing cancelled. The original video is unchanged.')
      } else {
        const message = cause instanceof Error ? cause.message : 'The video could not be enhanced on this device.'
        setError(message)
        setStatus('Video upscaling could not be completed.')
      }
    } finally {
      conversionRef.current = null
      input?.dispose()
        output = null
      setProcessing(false)
      currentJobRef.current = null
      cancelRef.current = false
    }
  }

  const cancelProcessing = async () => {
    cancelRef.current = true
    if (currentJobRef.current) cancelUpscale(workerRef.current, `${currentJobRef.current}-${processedFramesRef.current + 1}`)
    setStatus('Stopping frame enhancement and video encoding…')
    await conversionRef.current?.cancel().catch(() => undefined)
  }

  useEffect(() => {
    const cleanBlob = cleanResultBlobRef.current
    if (!cleanBlob || processing || directSaved) return
    if (!overlay.active) {
      if (overlayKeyRef.current !== '') {
        overlayKeyRef.current = ''
        if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
        const url = URL.createObjectURL(cleanBlob)
        resultUrlRef.current = url
        setResultUrl(url)
        setResultBytes(cleanBlob.size)
      }
      return
    }
    if (overlayKeyRef.current === overlay.key) return
    const run = ++overlayRunRef.current
    setOverlayEncoding(true)
    const timer = window.setTimeout(() => {
      void encodeVideoOverlay(cleanBlob, format, overlay.state, percent => { if (overlayRunRef.current === run) setStatus(`Adding watermark/shapes/text to your enhanced video… ${percent}%`) })
        .then(blob => {
          if (overlayRunRef.current !== run) return
          overlayKeyRef.current = overlay.key
          if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
          const url = URL.createObjectURL(blob)
          resultUrlRef.current = url
          setResultUrl(url)
          setResultBytes(blob.size)
          setOverlayEncoding(false)
          setStatus('Enhanced video with watermark/shapes/text is ready to download — no re-enhancing needed.')
        })
        .catch(cause => {
          if (overlayRunRef.current !== run) return
          setOverlayEncoding(false)
          setError(cause instanceof Error ? cause.message : 'The overlay could not be added to the video.')
        })
    }, 600)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlay.key, overlay.active, cleanResultUrl, processing, directSaved, format])

  const downloadResult = () => {
    if (!resultUrl || directSaved || overlayEncoding) return
    const anchor = document.createElement('a')
    anchor.href = resultUrl
    anchor.download = resultName
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
  }

  const progressValue = modelProgress?.total ? Math.min(100, (modelProgress.loaded / modelProgress.total) * 100) : null
  const showingResult = previewChoice !== 'source' && Boolean(resultUrl)
  const comparing = previewChoice === 'compare' && Boolean(resultUrl)
  const editAgain = () => { setPreviewChoice('source'); focusPanel('enhance') }
  const syncCompareSource = (main: HTMLVideoElement) => {
    const source = compareSourceRef.current
    if (!source) return
    if (Math.abs(source.currentTime - main.currentTime) > 0.35) source.currentTime = main.currentTime
    if (main.paused) { if (!source.paused) source.pause() }
    else if (source.paused) void source.play().catch(() => {})
  }
  const progressRef = useProgressAutoScroll(processing)
  const canProcess = Boolean(file && metadata && !processing && supportedFactor(factor) && formats.includes(format))
  const panels = [
    { id: 'upload', label: '1 Upload', icon: <Upload size={18} /> },
    { id: 'enhance', label: '2 Enhance', icon: <SlidersHorizontal size={18} /> },
    { id: 'export', label: '3 Download', icon: <Download size={18} /> },
    { id: 'audio', label: 'Audio', icon: <Volume2 size={18} /> },
    ...VIDEO_OVERLAY_PANELS,
  ]

  const dropzone = <div className="vid-dropzone">
    <input ref={inputRef} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.mov,.webm,.m4v,.mkv" onChange={event => { const selected = event.target.files?.[0]; if (selected) void loadVideo(selected); event.currentTarget.value = '' }} aria-label="Choose a video to upscale" />
    <span className="vid-drop-icon"><FileVideo2 size={28} aria-hidden="true" /></span>
    <strong>{file ? 'Replace video' : 'Drop a video here'}</strong>
    <span>MP4, WebM, or compatible MOV · up to 250 MB</span>
    <button type="button" className="img-primary" onClick={() => inputRef.current?.click()}>Browse video</button>
    <small>Fast Enhance: up to 60 seconds, 1080p, 60 fps — works on phones, no download. AI Quality: desktop WebGPU (tiny clips on phones), model loads only when used.</small>
  </div>

  const preview = file && sourceUrl
    ? <>
        <StudioFrame width={metadata ? (showingResult ? (outputDims()?.width ?? metadata.width) : metadata.width) : 16} height={metadata ? (showingResult ? (outputDims()?.height ?? metadata.height) : metadata.height) : 9} className="vid-frame">
          {comparing
            ? <div className="vid-compare" style={{ '--split': `${compare}%` } as CSSProperties}>
                <video ref={stageVideoRef} src={cleanResultUrl || resultUrl} controls playsInline preload="auto" aria-label="Enhanced video preview — drag the middle handle to compare with the original" onPlay={event => syncCompareSource(event.currentTarget)} onPause={event => syncCompareSource(event.currentTarget)} onSeeked={event => syncCompareSource(event.currentTarget)} onTimeUpdate={event => syncCompareSource(event.currentTarget)} />
                <video ref={compareSourceRef} className="vid-compare-before" src={sourceUrl} muted playsInline preload="auto" aria-hidden="true" tabIndex={-1} />
                <span className="img-compare-label is-before">Original</span><span className="img-compare-label is-after">Enhanced</span>
                <div className="img-compare-divider" aria-hidden="true"><span className="img-compare-handle">‹ ›</span></div>
                <input className="vid-compare-slider" type="range" min="3" max="97" step="0.1" value={compare} onChange={event => setCompare(Number(event.target.value))} aria-label="Drag to compare original and enhanced video" />
              </div>
            : <video key={showingResult ? 'result' : 'source'} ref={stageVideoRef} src={showingResult ? cleanResultUrl || resultUrl : sourceUrl} controls playsInline preload="metadata" aria-label={showingResult ? 'Enhanced video preview' : 'Original video preview'} />}
          <VideoOverlayLayer overlay={overlay} panel={panel} showingResult={showingResult} clipPercent={comparing ? compare : undefined} />
        </StudioFrame>
        <p className="img-stage-caption">{showingResult && !comparing ? `${resultName}${outputDims() ? ` · ${outputDims()!.width.toLocaleString()} × ${outputDims()!.height.toLocaleString()} px enhanced` : ''}${metadata ? ` · ${formatTime(metadata.duration)}` : ''} · ${formatBytes(resultBytes)}` : `${file.name}${metadata ? ` · ${metadata.width.toLocaleString()} × ${metadata.height.toLocaleString()} px${comparing && outputDims() ? ` → ${outputDims()!.width.toLocaleString()} × ${outputDims()!.height.toLocaleString()} px enhanced` : ''} · ${formatTime(metadata.duration)} · ${formatBytes(file.size)}${comparing ? ' · drag the handle in the middle to compare' : ''}` : ''}`}</p>
      </>
    : <div className="img-frame-wrap"><div className="img-frame img-frame-empty" style={{ '--img-ar': 1.777, aspectRatio: '16 / 9' } as CSSProperties}><Sparkles size={30} /><strong>Choose a video to begin</strong><span>Fast Enhance works on phones and desktops in seconds; AI Quality reconstructs detail frame by frame on a WebGPU desktop. Your video is never uploaded.</span></div></div>

  const uploadPanel = <>
    <h3>Upload</h3>
    {dropzone}
    {file && metadata && <dl className="img-stats">
      <div><dt>File</dt><dd>{file.name}</dd></div>
      <div><dt>Dimensions</dt><dd>{metadata.width.toLocaleString()} × {metadata.height.toLocaleString()} px</dd></div>
      <div><dt>Duration</dt><dd>{formatTime(metadata.duration)}{metadata.frameRate ? ` · ${metadata.frameRate.toFixed(1)} fps · ~${Math.ceil(metadata.duration * metadata.frameRate)} frames` : ''}</dd></div>
      <div><dt>Size</dt><dd>{formatBytes(file.size)}</dd></div>
      <div><dt>Audio</dt><dd>{metadata.hasAudio ? 'Audio track detected' : 'No audio track'}</dd></div>
      <div><dt>Codec</dt><dd>{metadata.codec}</dd></div>
    </dl>}
    {file && <div className="img-action-row"><button type="button" className="img-secondary" onClick={() => void clearVideo()} disabled={processing}><X size={15} /> Remove video</button>{metadata && <button type="button" className="img-primary" onClick={() => focusPanel('enhance')}>Step 2 · Enhance options</button>}</div>}
    <p className="img-note"><ShieldCheck size={14} /> On-device processing: your video is never uploaded. Fast Enhance needs no download; only the AI model and runtime download, once, for AI Quality.</p>
    <p className="vid-status" role="status" aria-live="polite">{status}</p>
    {error && <p className="vid-error" role="alert">{error}</p>}
  </>

  const enhancePanel = <>
    <h3>Step 2 · Choose how to enhance</h3>
    <ol className="enhance-steps" aria-label="Enhance steps"><li className="is-done"><b>1</b> Uploaded</li><li className="is-current"><b>2</b> Choose mode</li><li><b>3</b> Download</li></ol>
    <p className="img-note"><strong>Recommended mode is already selected for this device and clip.</strong> Tap a card only to change it — tapping does not start anything. Then tap Start Enhance pinned below.</p>
    {!metadata
      ? <p className="img-note">Choose a supported video in Upload first — mode, scale, quality and frame snapshot options appear here.</p>
      : <>
        <div className="enhance-mode-cards" role="radiogroup" aria-label="Enhancement mode">
          {([
            { value: 'fast' as UpscaleMode, label: 'Fast Enhance', detail: mobile ? 'Recommended on phones · seconds · no download.' : 'Quick · seconds · no download. Sharpens real detail.' },
            { value: 'ai' as UpscaleMode, label: 'AI Quality', detail: gpuProbe && !gpuProbe.available ? 'Needs WebGPU here — not available in this browser.' : mobile ? 'Best detail · tiny clips only on phones · slow.' : 'Best detail · Real-ESRGAN per frame · slower.' },
          ]).map(option => <button key={option.value} type="button" role="radio" aria-checked={mode === option.value} disabled={processing} className={`enhance-mode-card${mode === option.value ? ' is-active' : ''}`} onClick={() => chooseMode(option.value)}><span className="enhance-mode-radio" aria-hidden="true" /><span><strong>{option.label}</strong><small>{option.detail}</small></span>{mode === option.value && <span className="enhance-selected-tag">Selected</span>}</button>)}
        </div>
        {modeBlockReason(mode)
          ? <p className="vid-warning" role="alert">{modeBlockReason(mode)}</p>
          : <p className="img-note">{mode === 'fast'
              ? `Fast Enhance uses Lanczos resampling plus adaptive sharpening on every frame — no AI model, no download, consistent parameters so nothing flickers. Output is capped at ${mobile ? '1440p on this phone' : '4K'}; it sharpens real detail but cannot invent detail like AI.`
              : mobile
                ? 'Warning: AI Quality on a phone is limited to 360p, 5-second clips at 2× and still runs frame by frame on the GPU — expect it to be slow and warm the device. Fast Enhance is recommended.'
                : 'AI Quality sends every frame through Real-ESRGAN on your GPU. It reconstructs detail but takes far longer than Fast Enhance; the model downloads once (2.4–4.9 MB) and is cached.'}</p>}
        <ChipGroup label="Upscaling factor" value={String(factor)} onChange={value => { setFactor(Number(value)); releaseResult() }} options={(mode === 'ai' ? AI_FACTORS : FAST_FACTORS).map(value => ({ value: String(value), label: factorLabel(value), detail: supportedFactor(value) ? `${even(metadata.width * value).toLocaleString()} × ${even(metadata.height * value).toLocaleString()} px` : 'Over limit', disabled: !supportedFactor(value) || processing }))} />
        <p className="img-note">{mode === 'ai' ? "4× is the model's native output; 2× is derived from it by high-quality downsampling." : 'Smaller scales keep phone exports within the 1440p cap (for example 1080p → 1440p at 1.33×).'} The frame rate is never artificially increased.</p>
        <ChipGroup label="Encoding quality" value={quality} onChange={value => { setQuality(value as QualityLevel); releaseResult() }} options={[{ value: 'medium', label: 'Medium', detail: 'Smaller file' }, { value: 'high', label: 'High', detail: 'Recommended' }, { value: 'very-high', label: 'Very high', detail: 'Largest file' }]} />
        <dl className="img-stats">
          <div><dt>Original</dt><dd>{metadata.width.toLocaleString()} × {metadata.height.toLocaleString()} px · {formatTime(metadata.duration)}{estimatedFrames ? ` · ~${estimatedFrames} frames` : ''}</dd></div>
          <div><dt>Enhanced</dt><dd>{outputDims() ? `${outputDims()!.width.toLocaleString()} × ${outputDims()!.height.toLocaleString()} px` : ''} · {factorLabel(factor)}</dd></div>
          <div><dt>Mode</dt><dd>{mode === 'ai' ? `${MODEL_NAME} · local GPU` : 'Fast Enhance · local shader'}</dd></div>
          {estimate && !modeBlockReason(mode) && <div><dt>Estimated time</dt><dd>{formatEstimate(estimate)} on this device</dd></div>}
        </dl>
        <div className="img-action-row">
          <button type="button" className="img-secondary" onClick={saveSnapshot}><Camera size={15} /> Save frame PNG</button>
        </div>
        {snapshotUrl && <><img className="vid-snapshot-thumb" src={snapshotUrl} alt="Captured video frame" /><div className="img-action-row"><a className="img-secondary" href={snapshotUrl} download="digitalivez-video-frame.png"><Download size={15} /> Download frame</a></div></>}
      </>}
    <p className="vid-status" role="status" aria-live="polite">{status}</p>
    {error && <p className="vid-error" role="alert">{error}</p>}
  </>

  const audioPanel = <>
    <h3>Audio</h3>
    {!metadata
      ? <p className="img-note">Choose a video in Upload first — audio preservation options appear here.</p>
      : !metadata.hasAudio
        ? <p className="img-note">This video has no audio track, so the enhanced clip will be silent. Nothing to adjust here.</p>
        : <>
          <ChipGroup label="Audio in enhanced clip" value={audioMode} onChange={value => { setAudioMode(value as AudioMode); releaseResult() }} options={[{ value: 'keep', label: 'Keep audio', detail: 'Re-encoded in sync' }, { value: 'remove', label: 'Remove audio', detail: 'Silent clip' }]} />
          {audioMode === 'keep' && <label className="file-field"><span>Volume · {volume}%</span><input type="range" min="0" max="200" step="5" value={volume} aria-label="Export volume percent" onChange={event => { setVolume(Number(event.target.value)); releaseResult() }} /><small>100% preserves the original level. The audio track is re-encoded and kept synchronized with the enhanced frames; unsupported codec combinations are rejected before export rather than silently dropping audio.</small></label>}
          {audioMode === 'remove' && <p className="img-note">The enhanced clip will have no audio track.</p>}
        </>}
    <p className="vid-status" role="status" aria-live="polite">{status}</p>
    {error && <p className="vid-error" role="alert">{error}</p>}
  </>

  const exportPanel = <>
    <h3>Step 3 · Download</h3>
    <ol className="enhance-steps" aria-label="Enhance steps"><li className="is-done"><b>1</b> Uploaded</li><li className={resultUrl ? 'is-done' : 'is-current'}><b>2</b> Enhance</li><li className={resultUrl ? 'is-current' : ''}><b>3</b> Download</li></ol>
    {!metadata
      ? <p className="img-note">Choose a video in Upload and set the scale in Enhance — export and progress appear here.</p>
      : <>
        <ChipGroup label="Output format" value={format} onChange={value => { setFormat(value as OutputFormat); releaseResult() }} options={(['mp4', 'webm'] as const).map(value => ({ value, label: value.toUpperCase(), detail: formats.includes(value) ? (value === 'mp4' ? 'H.264 · AAC audio' : 'VP8 · Opus audio') : 'Not supported here', disabled: !formats.includes(value) || processing }))} />
        <dl className="img-stats">
          <div><dt>Output</dt><dd>{outputDims() ? `${outputDims()!.width.toLocaleString()} × ${outputDims()!.height.toLocaleString()} px` : ''} · {factorLabel(factor)} · {mode === 'ai' ? 'AI Quality' : 'Fast Enhance'}</dd></div>
          {estimate && !modeBlockReason(mode) && <div><dt>Estimated time</dt><dd>{formatEstimate(estimate)}{estimatedFrames ? ` · ~${estimatedFrames} frames` : ''}</dd></div>}
          <div><dt>Audio</dt><dd>{!metadata.hasAudio ? 'None in source' : audioMode === 'remove' ? 'Removed' : `Kept · volume ${volume}%`}</dd></div>
          <div><dt>Quality</dt><dd>{quality === 'very-high' ? 'Very high' : quality[0].toUpperCase() + quality.slice(1)}</dd></div>
        </dl>
        {modeBlockReason(mode) && <p className="vid-warning" role="alert">{modeBlockReason(mode)}</p>}
        {!resultUrl && !processing && <p className="img-note">Not enhanced yet. Tap <strong>Start Enhance</strong> pinned below.</p>}
      </>}
    {processing && <div ref={progressRef} data-progress-anchor="true" className="vid-progress" role="status" aria-live="polite">
      <div className="vid-progress-heading"><span><LoaderCircle size={16} className="vid-spin" /> {status}</span><span>{progress}%</span></div>
      <p className="img-note">{engineStatus}</p>
      {modelProgress && <><div className="vid-progress-track" role="progressbar" aria-label="AI model download progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressValue ?? undefined}><span style={{ width: `${progressValue ?? 0}%` }} /></div><p className="img-note">Model: {modelProgress.total ? `${formatBytes(modelProgress.loaded)} / ${formatBytes(modelProgress.total)}` : `${formatBytes(modelProgress.loaded)} downloaded`}</p></>}
      <div className="vid-progress-track" role="progressbar" aria-label="Video processing progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div>
      <p className="img-note">{processedFrames} frames processed{estimatedFrames ? ` of about ${estimatedFrames}` : ''}{backend ? ` · ${backendLabel(backend, backendThreads)}` : ''}. Keep this tab open{mode === 'ai' ? ' — AI Quality can take minutes' : ''}.</p>
      <div className="img-action-row"><button type="button" className="img-secondary" onClick={() => void cancelProcessing()}>Cancel processing</button></div>
    </div>}
    {resultUrl && metadata && <>
      <div className="vid-success" role="status"><Check size={18} /><span><strong>Enhancement complete!</strong><br />{resultName} · {formatBytes(resultBytes)} · {processedFrames} frames in {elapsed.toFixed(1)} sec{directSaved ? ' · saved to the selected location' : ''}</span></div>
      <dl className="img-stats">
        <div><dt>Original</dt><dd>{metadata.width.toLocaleString()} × {metadata.height.toLocaleString()} px · {file ? formatBytes(file.size) : ''}</dd></div>
        <div><dt>Enhanced</dt><dd>{outputDims() ? `${outputDims()!.width.toLocaleString()} × ${outputDims()!.height.toLocaleString()} px` : ''} · {formatBytes(resultBytes)}{backend ? ` · ${backendLabel(backend, backendThreads)}` : ''}</dd></div>
        <div><dt>Audio</dt><dd>{metadata.hasAudio ? (audioMode === 'remove' ? 'Removed' : 'Track retained') : 'No source audio track'}</dd></div>
      </dl>
      <div className="img-action-row">
        {!directSaved && <button type="button" className="img-primary" onClick={downloadResult}><Download size={16} /> Download enhanced video</button>}
        {showingResult ? <button type="button" className="img-secondary" onClick={editAgain}>Edit again</button> : <button type="button" className="img-secondary" onClick={() => setPreviewChoice('result')}>View result</button>}
        <button type="button" className="img-secondary" onClick={() => void clearVideo()}><Check size={16} /> Process another video</button>
      </div>
    </>}
    <p className="vid-status" role="status" aria-live="polite">{status}</p>
    {error && <p className="vid-error" role="alert">{error}</p>}
  </>

  return <>
    <ImageStudioShell
      slug="video-upscaler"
      studioKind="video"
      title="Video Upscaler"
      subtitle="Fast Enhance on any device · AI Quality on WebGPU · never uploaded"
      icon={<Sparkles size={18} />}
      panels={panels}
      activePanel={panel}
      onPanelChange={setPanel}
      progressActive={processing}
      progressPanelId="export"
      focusRequest={focusRequest}
      hideStepNav
      panelFooter={file && metadata ? <>
        {processing
          ? <button type="button" className="img-primary" disabled><LoaderCircle size={16} className="vid-spin" /> Enhancing… {progress}%</button>
          : resultUrl && !directSaved
            ? <button type="button" className="img-primary" onClick={downloadResult}><Download size={16} /> Step 3 · Download enhanced video</button>
            : <button type="button" className="img-primary" disabled={!canProcess} onClick={() => void startProcessing()}><Sparkles size={16} /> Start Enhance {factorLabel(factor)} · {mode === 'ai' ? 'AI Quality' : 'Fast Enhance'}</button>}
        <small>{processing ? 'Keep this tab open. Progress and Cancel are above.' : resultUrl ? 'Done. Download is ready.' : modeBlockReason(mode) ? 'Selected mode cannot run this clip — choose Fast Enhance in Step 2.' : 'Tapping a mode only selects it. Nothing starts until Start Enhance.'}</small>
      </> : undefined}
      headerAction={<>
        <button type="button" className="img-undo-btn" aria-label="Undo" title="Undo" disabled={!history.canUndo} onClick={history.undo}><Undo2 size={16} /></button>
        <button type="button" className="img-undo-btn" aria-label="Redo" title="Redo" disabled={!history.canRedo} onClick={history.redo}><Redo2 size={16} /></button>
        <button type="button" className="img-gold-primary" onClick={() => focusPanel(resultUrl ? 'export' : file ? 'enhance' : 'upload')}><Sparkles size={15} /> {resultUrl ? 'Download' : file ? 'Enhance options' : 'Upload video'}</button>
      </>}
      stageLabel={comparing ? 'Compare preview' : showingResult ? 'Result preview' : 'Original preview'}
      stageActions={<>
        {resultUrl && <div className="img-chip-row" role="group" aria-label="Preview choice">
          <button type="button" className={`img-chip${previewChoice === 'result' ? ' is-active' : ''}`} aria-pressed={previewChoice === 'result'} onClick={() => setPreviewChoice('result')}>Result</button>
          <button type="button" className={`img-chip${previewChoice === 'compare' ? ' is-active' : ''}`} aria-pressed={previewChoice === 'compare'} onClick={() => { setPreviewChoice('compare'); setCompare(50) }}>Compare</button>
          <button type="button" className={`img-chip${previewChoice === 'source' ? ' is-active' : ''}`} aria-pressed={previewChoice === 'source'} onClick={editAgain}>Edit again</button>
        </div>}
        {(sourceUrl || resultUrl) && <FullPreviewButton onClick={() => setFullPreviewOpen(true)} />}
      </>}
      preview={preview}
      stageUpload={{ accept: 'video/mp4,video/webm,video/quicktime,.mp4,.mov,.webm,.m4v,.mkv', label: file ? 'Drop to replace video' : 'Drop a video to upscale', empty: !file, onFiles: files => { const dropped = files[0]; if (dropped && !processing) void loadVideo(dropped) } }}
    >
      {panel === 'upload' ? uploadPanel : panel === 'enhance' ? enhancePanel : panel === 'audio' ? audioPanel : panel === 'watermark' || panel === 'shapes' || panel === 'text' ? <VideoOverlayPanelContent overlay={overlay} panel={panel} frameAspect={metadata ? metadata.width / Math.max(1, metadata.height) : 16 / 9} /> : exportPanel}
    </ImageStudioShell>
    {fullPreviewOpen && (showingResult ? resultUrl : sourceUrl) && <ImageFullPreview title="Video Upscaler — full preview" caption={showingResult ? 'Enhanced video at its true proportions.' : 'Original video at its true proportions.'} onClose={() => setFullPreviewOpen(false)}>
      <FullPreviewFrame width={metadata ? (showingResult ? (outputDims()?.width ?? metadata.width) : metadata.width) : 16} height={metadata ? (showingResult ? (outputDims()?.height ?? metadata.height) : metadata.height) : 9} className="vid-full-frame">
        <video src={showingResult ? cleanResultUrl || resultUrl : sourceUrl} controls playsInline preload="metadata" aria-label="Video full preview" />
        <VideoOverlayLayer overlay={overlay} panel="export" showingResult />
      </FullPreviewFrame>
    </ImageFullPreview>}
  </>
}
