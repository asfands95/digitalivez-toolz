'use client'

import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Camera, Check, Download, FileVideo2, LoaderCircle, MonitorX, Redo2, ShieldCheck, SlidersHorizontal, Sparkles, Undo2, Upload, Volume2, X } from 'lucide-react'
import { ChipGroup, FullPreviewButton, FullPreviewFrame, ImageFullPreview, ImageStudioShell, StudioFrame } from '@/components/image-studio-shell'
import { useStudioHistory } from '@/components/studio-history'
import type { Conversion, Input, Output } from 'mediabunny'
import { cancelUpscale, createUpscalerWorker, runUpscale } from '@/components/upscaler-worker-client'

type OutputFormat = 'mp4' | 'webm'
type QualityLevel = 'medium' | 'high' | 'very-high'
type AudioMode = 'keep' | 'remove'
type VideoMetadata = { duration: number; width: number; height: number; hasAudio: boolean; mimeType: string; codec: string; frameRate: number | null }
type FileHandle = { createWritable(): Promise<FileSystemWritableFileStream>; getFile(): Promise<File> }
type SaveWindow = Window & { showSaveFilePicker?: (options?: { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileHandle> }

const MODEL_NAME = 'Real-ESRGAN x4v3'
const MAX_FILE_SIZE = 100 * 1024 * 1024
const MAX_DURATION = 12
const MAX_INPUT_PIXELS = 1920 * 1080
const MAX_OUTPUT_PIXELS = 16_000_000
const MAX_FRAMES = 300
const MAX_BUFFER_BYTES = 120 * 1024 * 1024

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const remainder = Math.floor(seconds % 60)
  return `${minutes}:${String(remainder).padStart(2, '0')}`
}

function isMobileOrTablet() {
  const userAgent = navigator.userAgent
  const touchMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
  return /Android|iPhone|iPad|iPod|Mobile|Tablet|Silk|Kindle/i.test(userAgent) || touchMac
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
  const [device, setDevice] = useState<'checking' | 'desktop' | 'unsupported'>('checking')
  const [file, setFile] = useState<File | null>(null)
  const [sourceUrl, setSourceUrl] = useState('')
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null)
  const [factor, setFactor] = useState<2 | 4>(2)
  const [format, setFormat] = useState<OutputFormat>('mp4')
  const [formats, setFormats] = useState<OutputFormat[]>([])
  const [error, setError] = useState('')
  const [status, setStatus] = useState('Choose a supported video to begin. Processing stays on this device.')
  const [engineStatus, setEngineStatus] = useState('The AI model loads only when processing starts.')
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
  const [quality, setQuality] = useState<QualityLevel>('high')
  const [audioMode, setAudioMode] = useState<AudioMode>('keep')
  const [volume, setVolume] = useState(100)
  const [previewChoice, setPreviewChoice] = useState<'source' | 'result'>('source')
  const [fullPreviewOpen, setFullPreviewOpen] = useState(false)
  const [snapshotUrl, setSnapshotUrl] = useState('')
  const stageVideoRef = useRef<HTMLVideoElement>(null)
  const snapshotUrlRef = useRef('')

  useEffect(() => {
    setDevice(isMobileOrTablet() ? 'unsupported' : 'desktop')
  }, [])

  useEffect(() => () => {
    void conversionRef.current?.cancel()
    workerRef.current?.terminate()
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current)
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    if (snapshotUrlRef.current) URL.revokeObjectURL(snapshotUrlRef.current)
  }, [])

  const supportedFactor = (value: 2 | 4) => Boolean(metadata && metadata.width * metadata.height * value * value <= MAX_OUTPUT_PIXELS)

  const history = useStudioHistory(
    { factor, format, quality, audioMode, volume },
    snapshot => {
      setFactor(snapshot.factor as 2 | 4)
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
    setResultUrl('')
    setResultName('')
    setResultBytes(0)
    setElapsed(0)
    setDirectSaved(false)
  }

  const loadVideo = async (nextFile: File) => {
    if (device !== 'desktop') return
    setError('')
    releaseResult()
    if (nextFile.size > MAX_FILE_SIZE) {
      setError('This video is larger than the 100 MB safety limit. Choose a smaller file.')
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
      if (duration > MAX_DURATION) throw new Error(`Videos are limited to ${MAX_DURATION} seconds to keep browser memory use bounded. Trim the source first and try again.`)
      if (width * height > MAX_INPUT_PIXELS) throw new Error('This video exceeds the 1080p input-resolution safety limit.')
      if (frameRate && frameRate > 30) throw new Error('Videos above 30 frames per second exceed the current frame-processing limit.')
      if (frameRate && duration * frameRate > MAX_FRAMES) throw new Error(`This video is estimated to contain more than ${MAX_FRAMES} frames. Choose a shorter clip or a lower frame-rate source.`)

      const [mp4Video, mp4Audio, webmVideo, webmAudio] = await Promise.all([
        canEncodeVideo('avc'),
        audioTrack ? canEncodeAudio('aac') : Promise.resolve(true),
        canEncodeVideo('vp8'),
        audioTrack ? canEncodeAudio('opus') : Promise.resolve(true),
      ])
      const available: OutputFormat[] = []
      if (mp4Video && mp4Audio) available.push('mp4')
      if (webmVideo && webmAudio) available.push('webm')
      if (!available.length) throw new Error('This browser cannot encode a supported output while preserving the detected audio track. Try current desktop Chrome or Edge.')

      const details = { duration, width, height, hasAudio: Boolean(audioTrack), mimeType, codec: codec || 'Unknown', frameRate }
      setMetadata(details)
      setFormats(available)
      setFormat(available.includes('mp4') ? 'mp4' : 'webm')
      setFactor(2)
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current)
      const url = URL.createObjectURL(nextFile)
      sourceUrlRef.current = url
      setSourceUrl(url)
      setFile(nextFile)
      setProcessedFrames(0)
      processedFramesRef.current = 0
      history.reset({ factor: 2, format: available.includes('mp4') ? 'mp4' : 'webm', quality, audioMode, volume })
      setPreviewChoice('source')
      setPanel('enhance')
      setStatus('Video ready. Choose a supported enlargement factor and process the clip.')
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'This video could not be prepared for local processing.'
      setError(message)
      setStatus('Video compatibility checks did not pass.')
    } finally {
      input?.dispose()
    }
  }

  const clearVideo = async () => {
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
    setEngineStatus('The AI model loads only when processing starts.')
    setStatus('Choose a supported video to begin. Processing stays on this device.')
    setPreviewChoice('source')
    setPanel('upload')
    history.reset({ factor: 2, format, quality, audioMode, volume })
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
    if (!file || !metadata || processing || !supportedFactor(factor)) return
    setError('')
    releaseResult()
    setProcessing(true)
    setPanel('export')
    setProgress(0)
    setProcessedFrames(0)
    processedFramesRef.current = 0
    setModelProgress(null)
    setEngineStatus('Preparing the local AI model…')
    setStatus('Preparing the source video and checking export compatibility…')
    const started = performance.now()
    const jobId = crypto.randomUUID()
    currentJobRef.current = jobId
    cancelRef.current = false

    const saveWindow = window as SaveWindow
    const predictedSize = file.size * factor * factor
    const directToDisk = predictedSize > MAX_BUFFER_BYTES && typeof saveWindow.showSaveFilePicker === 'function'
    if (predictedSize > MAX_BUFFER_BYTES && !directToDisk) {
      setError('This export is likely to use too much browser memory. Try a smaller source or a current desktop Chrome/Edge browser with direct-to-disk saving.')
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
      const extension = format === 'mp4' ? 'mp4' : 'webm'
      const outputName = `digitalivez-upscaled-video-${factor}x.${extension}`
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
          if (processedFramesRef.current >= MAX_FRAMES) throw new Error(`The video exceeded the ${MAX_FRAMES}-frame safety limit. Use a shorter clip.`)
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
            if (message.type === 'model-progress') {
              setModelProgress({ loaded: message.loaded, total: message.total })
              setEngineStatus('Downloading the AI model. Your video frames remain on this device.')
            }
          })
          if (cancelRef.current) {
            enhanced.image.close()
            throw new Error('Processing cancelled.')
          }
          const expectedWidth = sample.displayWidth * factor
          const expectedHeight = sample.displayHeight * factor
          if (enhanced.width !== expectedWidth || enhanced.height !== expectedHeight || enhanced.image.width !== expectedWidth || enhanced.image.height !== expectedHeight) {
            enhanced.image.close()
            throw new Error(`Frame ${processedFramesRef.current + 1} did not produce the expected ${expectedWidth} × ${expectedHeight} output. The export was stopped rather than including an incomplete frame.`)
          }
          processedFramesRef.current++
          if (processedFramesRef.current % 2 === 0 || processedFramesRef.current === 1) setProcessedFrames(processedFramesRef.current)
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
          processedWidth: metadata.width * factor,
          processedHeight: metadata.height * factor,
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
        throw new Error('The browser could not keep the video and detected audio tracks in the selected output. Choose another format or desktop browser.')
      }
      if (cancelRef.current) throw new Error('Processing cancelled.')
      conversion.onProgress = value => {
        const percent = Math.max(0, Math.min(99, Math.floor(value * 100)))
        setProgress(percent)
        setStatus(`Enhancing and encoding video frames… ${percent}%`)
      }
      setStatus(`Processing with ${MODEL_NAME}. This can take several minutes on some computers.`)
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
        if (buffer.byteLength > MAX_BUFFER_BYTES) throw new Error('The output exceeded the browser memory limit. Use direct-to-disk saving in desktop Chrome or Edge.')
        result = new File([buffer], outputName, { type: format === 'mp4' ? 'video/mp4' : 'video/webm' })
      }
      const nextUrl = URL.createObjectURL(result)
      resultUrlRef.current = nextUrl
      setResultUrl(nextUrl)
      setResultName(outputName)
      setResultBytes(result.size)
      setElapsed((performance.now() - started) / 1000)
      setPreviewChoice('result')
      setStatus(`Video enhancement complete. ${processedFramesRef.current} frames were processed and the file is ready.`)
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') {
        setStatus('Save dialog cancelled. No video was processed.')
      } else if (cancelRef.current || (cause instanceof Error && cause.message.toLowerCase().includes('cancel'))) {
        setStatus('Processing cancelled. The original video is unchanged.')
      } else {
        const message = cause instanceof Error ? cause.message : 'The video could not be enhanced on this device.'
        setError(message)
        setStatus('Video upscaling could not be completed.')
        await writable?.abort().catch(() => undefined)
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

  const downloadResult = () => {
    if (!resultUrl || directSaved) return
    const anchor = document.createElement('a')
    anchor.href = resultUrl
    anchor.download = resultName
    anchor.click()
  }

  const progressValue = modelProgress?.total ? Math.min(100, (modelProgress.loaded / modelProgress.total) * 100) : null
  const showingResult = previewChoice === 'result' && Boolean(resultUrl)
  const canProcess = Boolean(device === 'desktop' && file && metadata && !processing && supportedFactor(factor))
  const panels = [
    { id: 'upload', label: 'Upload', icon: <Upload size={18} /> },
    { id: 'enhance', label: 'Enhance', icon: <SlidersHorizontal size={18} /> },
    { id: 'audio', label: 'Audio', icon: <Volume2 size={18} /> },
    { id: 'export', label: 'Export', icon: <Download size={18} /> },
  ]

  const dropzone = <div className="vid-dropzone" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const dropped = event.dataTransfer.files[0]; if (dropped) void loadVideo(dropped) }}>
    <input ref={inputRef} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.mov,.webm,.m4v,.mkv" onChange={event => { const selected = event.target.files?.[0]; if (selected) void loadVideo(selected); event.currentTarget.value = '' }} aria-label="Choose a video to upscale" />
    <span className="vid-drop-icon"><FileVideo2 size={28} aria-hidden="true" /></span>
    <strong>{file ? 'Replace video' : 'Drop a video here'}</strong>
    <span>MP4, WebM, or compatible MOV · up to 100 MB</span>
    <button type="button" className="img-primary" onClick={() => inputRef.current?.click()}>Browse video</button>
    <small>Limits: 12 seconds, 1080p input, 30 fps, and 300 frames. The AI model (about 5 MB) loads only when processing starts.</small>
  </div>

  const preview = device === 'checking'
    ? <div className="img-frame-wrap"><div className="img-frame img-frame-empty" style={{ '--img-ar': 1.777, aspectRatio: '16 / 9' } as CSSProperties}><LoaderCircle size={30} className="vid-spin" /><strong>Checking device support…</strong></div></div>
    : device === 'unsupported'
      ? <div className="img-frame-wrap"><div className="img-frame img-frame-empty" style={{ '--img-ar': 1.777, aspectRatio: '16 / 9' } as CSSProperties}><MonitorX size={30} /><strong>PC only — open this page on a desktop or laptop</strong><span>The Digitalivez Video Upscaler enhances every frame with AI in your browser and does not support mobile phones or tablets. Your video is never uploaded.</span></div></div>
      : file && sourceUrl
        ? <>
            <StudioFrame width={metadata ? metadata.width * (showingResult ? factor : 1) : 16} height={metadata ? metadata.height * (showingResult ? factor : 1) : 9} className="vid-frame">
              <video key={showingResult ? 'result' : 'source'} ref={stageVideoRef} src={showingResult ? resultUrl : sourceUrl} controls playsInline preload="metadata" aria-label={showingResult ? 'Enhanced video preview' : 'Original video preview'} />
            </StudioFrame>
            <p className="img-stage-caption">{file.name}{metadata ? ` · ${metadata.width.toLocaleString()} × ${metadata.height.toLocaleString()} px${showingResult ? ` → ${(metadata.width * factor).toLocaleString()} × ${(metadata.height * factor).toLocaleString()} px enhanced` : ''} · ${formatTime(metadata.duration)} · ${formatBytes(file.size)}` : ''}</p>
          </>
        : <div className="img-frame-wrap"><div className="img-frame img-frame-empty" style={{ '--img-ar': 1.777, aspectRatio: '16 / 9' } as CSSProperties}><Sparkles size={30} /><strong>Choose a video to begin</strong><span>Real-ESRGAN enhances each decoded frame on this computer. Preview, progress and the result appear here complete at true proportions.</span></div></div>

  const uploadPanel = <>
    <h3>Upload</h3>
    {device === 'unsupported'
      ? <><p className="vid-warning">PC ONLY — The Digitalivez Video Upscaler is a browser-based video processing tool designed for desktop and laptop computers. It currently does not support mobile phones or tablets. Please open this page on a PC to upscale your videos.</p><p className="img-note">Current desktop Chrome or Edge is recommended, especially with WebGPU. Nothing is uploaded: frames are enhanced locally.</p></>
      : <>
        {dropzone}
        {file && metadata && <dl className="img-stats">
          <div><dt>File</dt><dd>{file.name}</dd></div>
          <div><dt>Dimensions</dt><dd>{metadata.width.toLocaleString()} × {metadata.height.toLocaleString()} px</dd></div>
          <div><dt>Duration</dt><dd>{formatTime(metadata.duration)}{metadata.frameRate ? ` · ${metadata.frameRate.toFixed(1)} fps · ~${Math.ceil(metadata.duration * metadata.frameRate)} frames` : ''}</dd></div>
          <div><dt>Size</dt><dd>{formatBytes(file.size)}</dd></div>
          <div><dt>Audio</dt><dd>{metadata.hasAudio ? 'Audio track detected' : 'No audio track'}</dd></div>
          <div><dt>Codec</dt><dd>{metadata.codec}</dd></div>
        </dl>}
        {file && <div className="img-action-row"><button type="button" className="img-secondary" onClick={() => void clearVideo()} disabled={processing}><X size={15} /> Remove video</button>{metadata && <button type="button" className="img-primary" onClick={() => setPanel('enhance')}>Enhance settings</button>}</div>}
        <p className="img-note"><ShieldCheck size={14} /> On-device processing: your video is never uploaded. Only the AI model and runtime download, once, when processing starts.</p>
      </>}
    <p className="vid-status" role="status" aria-live="polite">{status}</p>
    {error && <p className="vid-error" role="alert">{error}</p>}
  </>

  const enhancePanel = <>
    <h3>Enhance</h3>
    {!metadata
      ? <p className="img-note">Choose a supported video in Upload first — scale, quality and frame snapshot options appear here.</p>
      : <>
        <ChipGroup label="Upscaling factor" value={String(factor)} onChange={value => { setFactor(Number(value) as 2 | 4); releaseResult() }} options={([2, 4] as const).map(value => ({ value: String(value), label: `${value}×`, detail: supportedFactor(value) ? `${(metadata.width * value).toLocaleString()} × ${(metadata.height * value).toLocaleString()} px` : 'Over 16 MP limit', disabled: !supportedFactor(value) || processing }))} />
        <p className="img-note">4× is the model&apos;s native output; 2× is derived from it by high-quality downsampling. Maximum output is 16 megapixels per frame and the frame rate is never artificially increased.</p>
        <ChipGroup label="Encoding quality" value={quality} onChange={value => { setQuality(value as QualityLevel); releaseResult() }} options={[{ value: 'medium', label: 'Medium', detail: 'Smaller file' }, { value: 'high', label: 'High', detail: 'Recommended' }, { value: 'very-high', label: 'Very high', detail: 'Largest file' }]} />
        <dl className="img-stats">
          <div><dt>Original</dt><dd>{metadata.width.toLocaleString()} × {metadata.height.toLocaleString()} px</dd></div>
          <div><dt>Enhanced</dt><dd>{(metadata.width * factor).toLocaleString()} × {(metadata.height * factor).toLocaleString()} px · {factor}×</dd></div>
          <div><dt>Model</dt><dd>{MODEL_NAME} · local</dd></div>
        </dl>
        <div className="img-action-row">
          <button type="button" className="img-primary" disabled={!canProcess} onClick={() => void startProcessing()}><Sparkles size={16} /> {processing ? 'Processing…' : `Upscale video ${factor}×`}</button>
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
    <h3>Export</h3>
    {!metadata
      ? <p className="img-note">Choose a video in Upload and set the scale in Enhance — export and progress appear here.</p>
      : <>
        <ChipGroup label="Output format" value={format} onChange={value => { setFormat(value as OutputFormat); releaseResult() }} options={(['mp4', 'webm'] as const).map(value => ({ value, label: value.toUpperCase(), detail: formats.includes(value) ? (value === 'mp4' ? 'H.264 · AAC audio' : 'VP8 · Opus audio') : 'Not supported here', disabled: !formats.includes(value) || processing }))} />
        <dl className="img-stats">
          <div><dt>Output</dt><dd>{(metadata.width * factor).toLocaleString()} × {(metadata.height * factor).toLocaleString()} px · {factor}×</dd></div>
          <div><dt>Audio</dt><dd>{!metadata.hasAudio ? 'None in source' : audioMode === 'remove' ? 'Removed' : `Kept · volume ${volume}%`}</dd></div>
          <div><dt>Quality</dt><dd>{quality === 'very-high' ? 'Very high' : quality[0].toUpperCase() + quality.slice(1)}</dd></div>
        </dl>
        <div className="img-action-row"><button type="button" className="img-primary" disabled={!canProcess} onClick={() => void startProcessing()}><Sparkles size={16} /> {processing ? 'Processing…' : `Upscale video ${factor}×`}</button></div>
      </>}
    {processing && <div className="vid-progress" role="status" aria-live="polite">
      <div className="vid-progress-heading"><span><LoaderCircle size={16} className="vid-spin" /> {status}</span><span>{progress}%</span></div>
      <p className="img-note">{engineStatus}</p>
      {modelProgress && <><div className="vid-progress-track" role="progressbar" aria-label="AI model download progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressValue ?? undefined}><span style={{ width: `${progressValue ?? 0}%` }} /></div><p className="img-note">Model: {modelProgress.total ? `${formatBytes(modelProgress.loaded)} / ${formatBytes(modelProgress.total)}` : `${formatBytes(modelProgress.loaded)} downloaded`}</p></>}
      <div className="vid-progress-track" role="progressbar" aria-label="Video processing progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div>
      <p className="img-note">{processedFrames} frames processed{metadata?.frameRate ? ` · estimated ${Math.ceil(metadata.duration * metadata.frameRate)} total frames` : ''}. This can take several minutes on some computers — keep this tab open.</p>
      <div className="img-action-row"><button type="button" className="img-secondary" onClick={() => void cancelProcessing()}>Cancel processing</button></div>
    </div>}
    {resultUrl && metadata && <>
      <div className="vid-success" role="status"><Check size={18} /><span><strong>Enhancement complete!</strong><br />{resultName} · {formatBytes(resultBytes)} · {processedFrames} frames in {elapsed.toFixed(1)} sec{directSaved ? ' · saved to the selected location' : ''}</span></div>
      <dl className="img-stats">
        <div><dt>Original</dt><dd>{metadata.width.toLocaleString()} × {metadata.height.toLocaleString()} px · {file ? formatBytes(file.size) : ''}</dd></div>
        <div><dt>Enhanced</dt><dd>{(metadata.width * factor).toLocaleString()} × {(metadata.height * factor).toLocaleString()} px · {formatBytes(resultBytes)}</dd></div>
        <div><dt>Audio</dt><dd>{metadata.hasAudio ? (audioMode === 'remove' ? 'Removed' : 'Track retained') : 'No source audio track'}</dd></div>
      </dl>
      <div className="img-action-row">
        {!directSaved && <button type="button" className="img-primary" onClick={downloadResult}><Download size={16} /> Download enhanced video</button>}
        <button type="button" className="img-secondary" onClick={() => setPreviewChoice(showingResult ? 'source' : 'result')}>{showingResult ? 'View original' : 'View enhanced'}</button>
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
      title="AI Video Upscaler"
      subtitle="PC only · local Real-ESRGAN enhancement · never uploaded"
      icon={<Sparkles size={18} />}
      panels={panels}
      activePanel={panel}
      onPanelChange={setPanel}
      headerAction={<>
        <button type="button" className="img-undo-btn" aria-label="Undo" title="Undo" disabled={!history.canUndo} onClick={history.undo}><Undo2 size={16} /></button>
        <button type="button" className="img-undo-btn" aria-label="Redo" title="Redo" disabled={!history.canRedo} onClick={history.redo}><Redo2 size={16} /></button>
        <button type="button" className="img-gold-primary" disabled={!canProcess} onClick={() => void startProcessing()}><Sparkles size={15} /> {processing ? 'Processing…' : `Upscale ${factor}×`}</button>
      </>}
      stageLabel={showingResult ? 'Enhanced preview' : 'Original preview'}
      stageActions={<>
        {resultUrl && <div className="img-chip-row" role="group" aria-label="Preview choice">
          <button type="button" className={`img-chip${previewChoice === 'source' ? ' is-active' : ''}`} aria-pressed={previewChoice === 'source'} onClick={() => setPreviewChoice('source')}>Original</button>
          <button type="button" className={`img-chip${previewChoice === 'result' ? ' is-active' : ''}`} aria-pressed={previewChoice === 'result'} onClick={() => setPreviewChoice('result')}>Enhanced</button>
        </div>}
        {(sourceUrl || resultUrl) && <FullPreviewButton onClick={() => setFullPreviewOpen(true)} />}
      </>}
      preview={preview}
    >
      {panel === 'upload' ? uploadPanel : panel === 'enhance' ? enhancePanel : panel === 'audio' ? audioPanel : exportPanel}
    </ImageStudioShell>
    {fullPreviewOpen && (showingResult ? resultUrl : sourceUrl) && <ImageFullPreview title="AI Video Upscaler — full preview" caption={showingResult ? 'Enhanced video at its true proportions.' : 'Original video at its true proportions.'} onClose={() => setFullPreviewOpen(false)}>
      <FullPreviewFrame width={metadata ? metadata.width * (showingResult ? factor : 1) : 16} height={metadata ? metadata.height * (showingResult ? factor : 1) : 9} className="vid-full-frame">
        <video src={showingResult ? resultUrl : sourceUrl} controls playsInline preload="metadata" aria-label="Video full preview" />
      </FullPreviewFrame>
    </ImageFullPreview>}
  </>
}
