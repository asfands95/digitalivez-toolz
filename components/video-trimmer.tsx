'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Conversion, Input, Output } from 'mediabunny'
import { Camera, Check, Download, FileVideo2, Film, Pause, Play, Redo2, Repeat, RotateCcw, Scissors, ShieldCheck, Undo2, Upload, Volume2, X } from 'lucide-react'
import { ChipGroup, FullPreviewButton, FullPreviewFrame, ImageFullPreview, ImageStudioShell, StudioFrame } from '@/components/image-studio-shell'
import { useProgressAutoScroll } from '@/components/progress-auto-scroll'
import { useStudioHistory } from '@/components/studio-history'
import { VIDEO_OVERLAY_PANELS, VideoOverlayLayer, VideoOverlayPanelContent, encodeVideoOverlay, useVideoOverlay } from '@/components/video-overlay'

type OutputFormat = 'mp4' | 'webm'
type QualityLevel = 'medium' | 'high' | 'very-high'
type AudioMode = 'keep' | 'remove'
type VideoMetadata = {
  duration: number
  width: number
  height: number
  hasAudio: boolean
  mimeType: string
  codec: string
  frameRate: number | null
}
type Encoders = { mp4Video: boolean; mp4Audio: boolean; webmVideo: boolean; webmAudio: boolean }
type ExportFileHandle = {
  createWritable(): Promise<FileSystemWritableFileStream>
  getFile(): Promise<File>
}
type SaveFileWindow = Window & {
  showSaveFilePicker?: (options?: { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<ExportFileHandle>
}

const MEMORY_EXPORT_LIMIT = 350 * 1024 * 1024

function timestamp(seconds: number) {
  const safe = Math.round(Math.max(0, seconds) * 1000) / 1000
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const wholeSeconds = Math.floor(safe % 60)
  const milliseconds = Math.floor((safe % 1) * 1000)
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(wholeSeconds).padStart(2, '0')}.${String(milliseconds).padStart(3, '0')}`
}

function parseTimestamp(value: string) {
  const text = value.trim()
  // Beginners type 1:30 or 90.5, not only HH:MM:SS.mmm — accept all three.
  const plain = text.match(/^(\d+(?:\.\d{1,3})?)$/)
  if (plain) return Number(plain[1])
  const match = text.match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/)
  if (!match) return null
  const [, hours = '0', minutes, seconds, milliseconds = '0'] = match
  const mins = Number(minutes)
  const secs = Number(seconds)
  if (secs > 59 || (match[1] !== undefined && mins > 59)) return null
  return Number(hours) * 3600 + mins * 60 + secs + Number(milliseconds.padEnd(3, '0')) / 1000
}

function prettyDuration(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const remainder = whole % 60
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${minutes}:${String(remainder).padStart(2, '0')}`
}

function prettyBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function safeBaseName(name: string) {
  return name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'video'
}

export function VideoTrimmer() {
  const [panel, setPanel] = useState('upload')
  const [focusRequest, setFocusRequest] = useState<{ panelId: string; nonce: number } | undefined>()
  const focusPanel = (panelId: string) => { setPanel(panelId); setFocusRequest({ panelId, nonce: Date.now() }) }
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null)
  const [startText, setStartText] = useState('00:00:00.000')
  const [endText, setEndText] = useState('00:00:00.000')
  const [start, setStart] = useState(0)
  const [end, setEnd] = useState(0)
  const [format, setFormat] = useState<OutputFormat>('mp4')
  const [encoders, setEncoders] = useState<Encoders | null>(null)
  const [quality, setQuality] = useState<QualityLevel>('high')
  const [audioMode, setAudioMode] = useState<AudioMode>('keep')
  const [volume, setVolume] = useState(100)
  const [loop, setLoop] = useState(false)
  const [playhead, setPlayhead] = useState(0)
  const [status, setStatus] = useState('Choose a video to begin. Your file stays on this device.')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [resultUrl, setResultUrl] = useState('')
  const [resultName, setResultName] = useState('')
  const [resultSize, setResultSize] = useState(0)
  const [directSaved, setDirectSaved] = useState(false)
  const [previewChoice, setPreviewChoice] = useState<'source' | 'result'>('source')
  const [previewingSelection, setPreviewingSelection] = useState(false)
  const [fullPreviewOpen, setFullPreviewOpen] = useState(false)
  const [snapshotUrl, setSnapshotUrl] = useState('')
  const overlay = useVideoOverlay()
  const [cleanResultUrl, setCleanResultUrl] = useState('')
  const cleanResultUrlRef = useRef('')
  const cleanResultBlobRef = useRef<Blob | null>(null)
  const [overlayEncoding, setOverlayEncoding] = useState(false)
  const overlayKeyRef = useRef('')
  const overlayRunRef = useRef(0)
  const videoRef = useRef<HTMLVideoElement>(null)
  const inputRef = useRef<Input | null>(null)
  const conversionRef = useRef<Conversion | null>(null)
  const cancelRequestedRef = useRef(false)
  const outputRef = useRef<Output | null>(null)
  const previewUrlRef = useRef('')
  const resultUrlRef = useRef('')
  const snapshotUrlRef = useRef('')
  const loadRunRef = useRef(0)

  useEffect(() => () => {
    void conversionRef.current?.cancel()
    inputRef.current?.dispose()
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    if (snapshotUrlRef.current) URL.revokeObjectURL(snapshotUrlRef.current)
  }, [])

  // Preview player follows the export audio choice, so what you hear is
  // what the trimmed clip will contain (volume above 100% can only be
  // baked in, the player itself caps at 100%).
  useEffect(() => {
    const player = videoRef.current
    if (!player) return
    player.muted = audioMode === 'remove'
    player.volume = Math.min(1, volume / 100)
  }, [audioMode, volume, previewUrl, previewChoice])

  const history = useStudioHistory(
    { start, end, format, quality, audioMode, volume, loop },
    snapshot => {
      setStart(snapshot.start); setEnd(snapshot.end)
      setStartText(timestamp(snapshot.start)); setEndText(timestamp(snapshot.end))
      setFormat(snapshot.format as OutputFormat)
      setQuality(snapshot.quality as QualityLevel)
      setAudioMode(snapshot.audioMode as AudioMode)
      setVolume(snapshot.volume); setLoop(snapshot.loop)
      setPreviewingSelection(false)
      revokeResult()
    },
  )

  const parsedStart = parseTimestamp(startText)
  const parsedEnd = parseTimestamp(endText)
  const selectionValid = Boolean(metadata && parsedStart !== null && parsedEnd !== null && parsedStart >= 0 && parsedEnd <= metadata.duration && parsedStart < parsedEnd)
  const selectedDuration = selectionValid ? (parsedEnd as number) - (parsedStart as number) : 0
  const estimatedOutputBytes = file && metadata ? file.size * Math.min(1, selectedDuration / metadata.duration) * 1.35 : 0
  const useFrameStep = metadata?.frameRate ? 1 / metadata.frameRate : 0.1
  const selectionStyle = useMemo(() => {
    if (!metadata?.duration) return undefined
    return { '--start-percent': `${(start / metadata.duration) * 100}%`, '--end-percent': `${(end / metadata.duration) * 100}%` } as CSSProperties
  }, [metadata?.duration, start, end])

  // A format is offered when the video encoder exists and either the audio
  // encoder exists, there is no audio, or the user removes the audio.
  const availableFormats: OutputFormat[] = encoders ? ([
    ...(encoders.mp4Video && (!metadata?.hasAudio || encoders.mp4Audio || audioMode === 'remove') ? ['mp4' as const] : []),
    ...(encoders.webmVideo && (!metadata?.hasAudio || encoders.webmAudio || audioMode === 'remove') ? ['webm' as const] : []),
  ]) : []
  const audioEncoderMissing = Boolean(metadata?.hasAudio && audioMode === 'keep' && encoders && !availableFormats.length)

  function revokeResult() {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    resultUrlRef.current = ''
    if (cleanResultUrlRef.current) URL.revokeObjectURL(cleanResultUrlRef.current)
    cleanResultUrlRef.current = ''
    cleanResultBlobRef.current = null
    overlayKeyRef.current = ''
    setCleanResultUrl('')
    setResultUrl('')
    setResultName('')
    setResultSize(0)
    setDirectSaved(false)
    setPreviewChoice('source')
  }

  const updateSelection = (nextStart: number, nextEnd: number) => {
    setStart(nextStart)
    setEnd(nextEnd)
    setStartText(timestamp(nextStart))
    setEndText(timestamp(nextEnd))
    setPreviewingSelection(false)
    revokeResult()
  }

  const loadVideo = async (nextFile: File) => {
    if (exporting) { setError('Wait for the current export to finish, or cancel it, before choosing another video.'); return }
    const runId = ++loadRunRef.current
    if (snapshotUrlRef.current) URL.revokeObjectURL(snapshotUrlRef.current)
    snapshotUrlRef.current = ''
    setSnapshotUrl('')
    inputRef.current?.dispose()
    inputRef.current = null
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    previewUrlRef.current = ''
    revokeResult()
    setFile(nextFile)
    setMetadata(null)
    setEncoders(null)
    setError('')
    setLoading(true)
    setStatus('Reading video tracks and checking browser support…')
    const objectUrl = URL.createObjectURL(nextFile)
    previewUrlRef.current = objectUrl
    setPreviewUrl(objectUrl)

    try {
      const { ALL_FORMATS, BlobSource, Input, canEncodeAudio, canEncodeVideo } = await import('mediabunny')
      const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(nextFile) })
      inputRef.current = input
      if (!(await input.canRead())) throw new Error('This file container is not supported by the browser video tools.')
      const videoTrack = await input.getPrimaryVideoTrack()
      if (!videoTrack) throw new Error('No video track was found in this file.')
      const durationFromMetadata = await input.getDurationFromMetadata([videoTrack])
      const duration = durationFromMetadata && Number.isFinite(durationFromMetadata) && durationFromMetadata > 0
        ? durationFromMetadata
        : await input.computeDuration([videoTrack])
      if (!Number.isFinite(duration) || duration <= 0) throw new Error('A valid video duration could not be read.')
      const audioTrack = await input.getPrimaryAudioTrack()
      const [mimeType, codec, width, height, canDecode] = await Promise.all([
        input.getMimeType(),
        videoTrack.getCodecParameterString(),
        videoTrack.getDisplayWidth(),
        videoTrack.getDisplayHeight(),
        videoTrack.canDecode(),
      ])
      if (!canDecode) throw new Error('This video codec cannot be decoded by this browser, so it cannot be trimmed here.')
      let frameRate: number | null = null
      try {
        const metrics = await videoTrack.computeFrameRateMetrics({ targetPacketCount: 24 })
        if (metrics.bestGuessFrameRate > 0 && Number.isFinite(metrics.bestGuessFrameRate)) frameRate = metrics.bestGuessFrameRate
      } catch {
        frameRate = null
      }
      const audioIsPresent = Boolean(audioTrack)
      const [mp4Video, mp4Audio, webmVideo, webmAudio] = await Promise.all([
        canEncodeVideo('avc'),
        audioIsPresent ? canEncodeAudio('aac') : Promise.resolve(true),
        canEncodeVideo('vp8'),
        audioIsPresent ? canEncodeAudio('opus') : Promise.resolve(true),
      ])
      if (!mp4Video && !webmVideo) throw new Error('This browser cannot encode this video as MP4 or WebM.')
      if (runId !== loadRunRef.current) return
      const detected: VideoMetadata = { duration, width, height, hasAudio: audioIsPresent, mimeType, codec: codec || 'Unknown', frameRate }
      setMetadata(detected)
      setEncoders({ mp4Video, mp4Audio, webmVideo, webmAudio })
      setFormat(mp4Video ? 'mp4' : 'webm')
      setStart(0)
      setEnd(duration)
      setStartText(timestamp(0))
      setEndText(timestamp(duration))
      setPlayhead(0)
      history.reset({ start: 0, end: duration, format: mp4Video ? 'mp4' : 'webm', quality, audioMode, volume, loop })
      focusPanel('trim')
      setStatus('Video ready. Adjust the range, preview your clip, and export when you are satisfied.')
    } catch (cause) {
      if (runId !== loadRunRef.current) return
      const message = cause instanceof Error ? cause.message : 'This video could not be read. Try another file or a different browser.'
      setError(message)
      setStatus('The file could not be prepared for trimming.')
      inputRef.current?.dispose()
      inputRef.current = null
    } finally {
      if (runId === loadRunRef.current) setLoading(false)
    }
  }

  const clearVideo = async () => {
    loadRunRef.current += 1
    if (conversionRef.current) await conversionRef.current.cancel().catch(() => undefined)
    conversionRef.current = null
    outputRef.current = null
    inputRef.current?.dispose()
    inputRef.current = null
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    previewUrlRef.current = ''
    setPreviewUrl('')
    setFile(null)
    setMetadata(null)
    setEncoders(null)
    setStart(0)
    setEnd(0)
    setStartText(timestamp(0))
    setEndText(timestamp(0))
    setError('')
    setLoading(false)
    setExporting(false)
    setProgress(0)
    setPreviewingSelection(false)
    setPanel('upload')
    history.reset({ start: 0, end: 0, format, quality, audioMode, volume, loop })
    setStatus('Video cleared. Choose another file whenever you are ready.')
    revokeResult()
  }

  const previewSelection = async () => {
    if (!selectionValid || !videoRef.current) return
    const player = videoRef.current
    if (previewingSelection) {
      player.pause()
      setPreviewingSelection(false)
      return
    }
    player.currentTime = parsedStart as number
    setPreviewingSelection(true)
    try {
      await player.play()
    } catch {
      setPreviewingSelection(false)
      setError('Playback could not start. Use the video controls or choose another file.')
    }
  }

  const onTimeUpdate = () => {
    const player = videoRef.current
    if (!player) return
    setPlayhead(player.currentTime)
    if (previewingSelection && player.currentTime >= (parsedEnd ?? Infinity)) {
      if (loop) {
        player.currentTime = parsedStart ?? 0
        void player.play().catch(() => setPreviewingSelection(false))
      } else {
        player.pause()
        player.currentTime = parsedStart ?? 0
        setPreviewingSelection(false)
      }
    }
  }

  const seekTimerRef = useRef<number | null>(null)
  const seekPreviewToSelectionPoint = (seconds: number) => {
    const player = videoRef.current
    if (!player) return
    player.pause()
    setPreviewingSelection(false)
    // Throttle decoder seeks while scrubbing the timeline thumbs.
    if (seekTimerRef.current !== null) window.clearTimeout(seekTimerRef.current)
    seekTimerRef.current = window.setTimeout(() => {
      seekTimerRef.current = null
      const target = Math.max(0, Math.min(seconds, metadata?.duration ?? seconds))
      if (Math.abs(player.currentTime - target) > 0.04) player.currentTime = target
    }, 90)
  }

  const saveSnapshot = () => {
    const player = videoRef.current
    if (!player || !metadata) return
    const canvas = document.createElement('canvas')
    canvas.width = player.videoWidth || metadata.width
    canvas.height = player.videoHeight || metadata.height
    const context = canvas.getContext('2d')
    if (!context || !canvas.width || !canvas.height) { setError('This frame could not be captured. Play or seek the video first, then try again.'); return }
    try {
      context.drawImage(player, 0, 0, canvas.width, canvas.height)
    } catch {
      setError('This frame could not be captured in this browser.')
      return
    }
    canvas.toBlob(blob => {
      if (!blob) { setError('The frame snapshot could not be created.'); return }
      if (snapshotUrlRef.current) URL.revokeObjectURL(snapshotUrlRef.current)
      const url = URL.createObjectURL(blob)
      snapshotUrlRef.current = url
      setSnapshotUrl(url)
      setStatus(`Frame at ${timestamp(player.currentTime)} captured as a PNG — download it from the Trim panel.`)
    }, 'image/png')
  }

  const exportVideo = async () => {
    if (!file || !metadata || !selectionValid || exporting || !availableFormats.includes(format)) return
    const saveWindow = window as SaveFileWindow
    const saveDirectly = estimatedOutputBytes > MEMORY_EXPORT_LIMIT && typeof saveWindow.showSaveFilePicker === 'function'
    if (estimatedOutputBytes > MEMORY_EXPORT_LIMIT && !saveDirectly) {
      setError('This export may use too much browser memory. Shorten the selected clip or try a desktop browser with direct-to-disk saving.')
      return
    }

    setError('')
    revokeResult()
    setProgress(0)
    cancelRequestedRef.current = false
    setExporting(true)
    setPanel('export')
    setStatus('Preparing the video encoder…')
    let writable: FileSystemWritableFileStream | null = null
    let directFileHandle: ExportFileHandle | null = null
    try {
      const extension = format === 'mp4' ? 'mp4' : 'webm'
      const outputName = `${safeBaseName(file.name)}-trimmed.${extension}`
      let target
      if (saveDirectly && saveWindow.showSaveFilePicker) {
        const handle = await saveWindow.showSaveFilePicker({
          suggestedName: outputName,
          types: [{ description: `${format.toUpperCase()} video`, accept: { [format === 'mp4' ? 'video/mp4' : 'video/webm']: [`.${extension}`] } }],
        })
        directFileHandle = handle
        writable = await handle.createWritable()
        const { StreamTarget } = await import('mediabunny')
        target = new StreamTarget(writable as unknown as WritableStream<import('mediabunny').StreamTargetChunk>)
      } else {
        const { BufferTarget } = await import('mediabunny')
        target = new BufferTarget()
      }
      const { AudioSample, Conversion, Mp4OutputFormat, Output, Quality, WebMOutputFormat } = await import('mediabunny')
      const output = new Output({ format: format === 'mp4' ? new Mp4OutputFormat() : new WebMOutputFormat(), target })
      outputRef.current = output
      const gain = volume / 100
      const conversion = await Conversion.init({
        input: inputRef.current!,
        output,
        tracks: 'primary',
        trim: { start: parsedStart as number, end: parsedEnd as number },
        copy: false,
        tags: {},
        video: { codec: format === 'mp4' ? 'avc' : 'vp8', quality: new Quality(quality) },
        ...(metadata.hasAudio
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
                          for (let index = 0; index < data.length; index += 1) {
                            data[index] = Math.max(-1, Math.min(1, data[index] * gain))
                          }
                          return new AudioSample({ data, format: 'f32-planar', numberOfChannels: channels, sampleRate: sample.sampleRate, timestamp: sample.timestamp })
                        },
                      }
                    : {}),
                },
              }
          : {}),
      })
      conversionRef.current = conversion
      if (!conversion.isValid) throw new Error('This video has tracks that cannot be encoded by the selected output format. Choose another supported format or video.')
      const primaryVideo = await inputRef.current!.getPrimaryVideoTrack()
      const expectedAudio = metadata.hasAudio && audioMode === 'keep' ? await inputRef.current!.getPrimaryAudioTrack() : null
      const requiredTrackWasDiscarded = conversion.discardedTracks.some(({ track, reason }) => track === primaryVideo || (track === expectedAudio && reason !== 'discarded_by_user'))
      if (!conversion.utilizedTracks.includes(primaryVideo!) || (expectedAudio && !conversion.utilizedTracks.includes(expectedAudio)) || requiredTrackWasDiscarded) {
        const codecFailure = conversion.discardedTracks.some(({ reason }) => reason === 'no_encodable_target_codec')
        throw new Error(codecFailure
          ? 'A compatible encoder for the required video or audio track is unavailable in this browser.'
          : 'The browser could not prepare all expected video and audio tracks for export.')
      }
      if (cancelRequestedRef.current) {
        await conversion.cancel()
        throw new DOMException('Export cancelled.', 'AbortError')
      }
      conversion.onProgress = value => {
        setProgress(Math.min(99, Math.floor(value * 100)))
        setStatus(`Encoding your selected clip… ${Math.min(99, Math.floor(value * 100))}%`)
      }
      setStatus('Encoding your selected clip…')
      await conversion.execute()
      setProgress(100)
      if (saveDirectly && directFileHandle) {
        const savedFile = await directFileHandle.getFile()
        const url = URL.createObjectURL(savedFile)
        resultUrlRef.current = url
        setResultUrl(url)
        setDirectSaved(true)
        setResultName(outputName)
        setResultSize(savedFile.size)
        setPreviewChoice('result')
        setStatus('Your trimmed video has been saved to the selected location.')
      } else {
        const buffer = (target as import('mediabunny').BufferTarget).buffer
        if (!buffer) throw new Error('The export finished but no video file was produced. Please try again.')
        const cleanBlob = new Blob([buffer], { type: format === 'mp4' ? 'video/mp4' : 'video/webm' })
        cleanResultBlobRef.current = cleanBlob
        if (cleanResultUrlRef.current) URL.revokeObjectURL(cleanResultUrlRef.current)
        const cleanUrl = URL.createObjectURL(cleanBlob)
        cleanResultUrlRef.current = cleanUrl
        setCleanResultUrl(cleanUrl)
        overlayKeyRef.current = ''
        const url = URL.createObjectURL(cleanBlob)
        resultUrlRef.current = url
        setResultUrl(url)
        setResultName(outputName)
        setResultSize(buffer.byteLength)
        setPreviewChoice('result')
        setStatus(overlay.active ? 'Trimmed — adding your watermark/shapes/text to the download automatically…' : 'Your trimmed video is ready to download.')
      }
    } catch (cause) {
      await writable?.abort().catch(() => undefined)
      if (cancelRequestedRef.current || (cause instanceof Error && cause.name === 'ConversionCanceledError')) {
        setStatus('Export cancelled. Your original video is unchanged.')
      } else if (cause instanceof DOMException && cause.name === 'AbortError') {
        setStatus('Save cancelled. Your original video is unchanged.')
      } else {
        const message = cause instanceof Error ? cause.message : 'The video could not be exported. Check browser support and try again.'
        setError(message)
        setStatus('Export could not be completed.')
      }
    } finally {
      conversionRef.current = null
      outputRef.current = null
      setExporting(false)
    }
  }

  // Watermark/shapes/text after trimming: overlay-only re-encode from
  // the clean trimmed clip, automatically. Preview/full show the live
  // overlay over the clean clip instantly; download waits for the bake.
  useEffect(() => {
    const cleanBlob = cleanResultBlobRef.current
    if (!cleanBlob || exporting || directSaved) return
    if (!overlay.active) {
      if (overlayKeyRef.current !== '') {
        overlayKeyRef.current = ''
        if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
        const url = URL.createObjectURL(cleanBlob)
        resultUrlRef.current = url
        setResultUrl(url)
        setResultSize(cleanBlob.size)
      }
      return
    }
    if (overlayKeyRef.current === overlay.key) return
    const run = ++overlayRunRef.current
    setOverlayEncoding(true)
    const timer = window.setTimeout(() => {
      void encodeVideoOverlay(cleanBlob, format, overlay.state, percent => { if (overlayRunRef.current === run) setStatus(`Adding watermark/shapes/text to your clip… ${percent}%`) })
        .then(blob => {
          if (overlayRunRef.current !== run) return
          overlayKeyRef.current = overlay.key
          if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
          const url = URL.createObjectURL(blob)
          resultUrlRef.current = url
          setResultUrl(url)
          setResultSize(blob.size)
          setOverlayEncoding(false)
          setStatus('Your trimmed video with watermark/shapes/text is ready to download.')
        })
        .catch(cause => {
          if (overlayRunRef.current !== run) return
          setOverlayEncoding(false)
          setError(cause instanceof Error ? cause.message : 'The overlay could not be added to the video.')
        })
    }, 600)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlay.key, overlay.active, cleanResultUrl, exporting, directSaved, format])

  const cancelExport = async () => {
    cancelRequestedRef.current = true
    setStatus('Stopping the video conversion…')
    await conversionRef.current?.cancel().catch(() => undefined)
  }

  const downloadResult = () => {
    if (!resultUrl || directSaved || overlayEncoding) return
    const anchor = document.createElement('a')
    anchor.href = resultUrl
    anchor.download = resultName
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
  }

  // Preview click/drop upload (owner 2026-12-27): same accept list as
  // the Upload dropzone, but an unsupported drop is rejected here so it
  // cannot destroy the current video before loadVideo validates it.
  const stageUploadFiles = (incoming: File[]) => {
    const nextFile = incoming[0]
    if (!nextFile) return
    const extension = `.${nextFile.name.split('.').pop()?.toLowerCase() || ''}`
    if (!nextFile.type.startsWith('video/') && !['.mp4', '.mov', '.webm', '.m4v', '.mkv'].includes(extension)) {
      setError(`${nextFile.name}: choose a supported video format (MP4, MOV, WebM, M4V or MKV).`)
      return
    }
    void loadVideo(nextFile)
  }

  const progressRef = useProgressAutoScroll(exporting)
  const canExport = Boolean(selectionValid && !exporting && availableFormats.includes(format))
  const showingResult = previewChoice === 'result' && Boolean(resultUrl)
  const editAgain = () => { setPreviewChoice('source'); focusPanel('trim') }
  const panels = [
    { id: 'upload', label: '1 Upload', icon: <Upload size={18} /> },
    { id: 'trim', label: '2 Trim', icon: <Scissors size={18} /> },
    { id: 'export', label: '3 Download', icon: <Download size={18} /> },
    { id: 'audio', label: 'Audio', icon: <Volume2 size={18} /> },
    ...VIDEO_OVERLAY_PANELS,
  ]

  const dropzone = <label className="vid-dropzone" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const droppedFile = event.dataTransfer.files[0]; if (droppedFile) void loadVideo(droppedFile) }}>
    <input type="file" accept="video/*,.mp4,.mov,.webm,.m4v,.mkv" onChange={event => { const selected = event.target.files?.[0]; if (selected) void loadVideo(selected); event.currentTarget.value = '' }} />
    <span className="vid-drop-icon"><FileVideo2 size={26} aria-hidden="true" /></span>
    <strong>{loading ? 'Reading your video…' : file ? 'Replace video' : 'Upload your video'}</strong>
    <span>Drag and drop your video here, or browse files from your device.</span>
    <span className="img-primary">Browse video</span>
    <small>MP4, MOV, WebM, M4V and MKV containers when supported by your browser and codecs. No upload, no registration.</small>
  </label>

  const preview = file && previewUrl
    ? <>
        <StudioFrame width={metadata?.width || 16} height={metadata?.height || 9} className="vid-frame">
          <video
            key={showingResult ? 'result' : 'source'}
            ref={showingResult ? undefined : videoRef}
            src={showingResult ? cleanResultUrl || resultUrl : previewUrl}
            controls
            playsInline
            preload="metadata"
            controlsList="nodownload"
            onTimeUpdate={showingResult ? undefined : onTimeUpdate}
            onEnded={() => setPreviewingSelection(false)}
            onError={() => { if (!showingResult) setError('This browser cannot preview this video container or codec. The file may still be readable for trimming if its codec is supported.') }}
            aria-label={showingResult ? 'Trimmed clip preview' : 'Video preview'}
          />
          <VideoOverlayLayer overlay={overlay} panel={panel} showingResult={showingResult} />
        </StudioFrame>
        {metadata && !showingResult && <div className="vid-stage-timeline">
          <div className="vid-timeline-heading"><strong>Clip to keep · {prettyDuration(selectedDuration)}</strong><span>{timestamp(start)} – {timestamp(end)}</span></div>
          <div className="video-timeline" style={selectionStyle}>
            <div className="video-timeline-track" aria-hidden="true"><span className="video-timeline-selected" /></div>
            <input aria-label="Set clip start time" type="range" min="0" max={metadata.duration} step={useFrameStep} value={start} onChange={event => { const value = Math.min(Number(event.target.value), end - useFrameStep); if (value >= 0) { updateSelection(value, end); seekPreviewToSelectionPoint(value) } }} />
            <input aria-label="Set clip end time" type="range" min="0" max={metadata.duration} step={useFrameStep} value={end} onChange={event => { const value = Math.max(Number(event.target.value), start + useFrameStep); if (value <= metadata.duration) { updateSelection(start, value); seekPreviewToSelectionPoint(value) } }} />
          </div>
          <div className="video-timeline-scale"><span>0:00</span><span>Playhead {timestamp(playhead)}</span><span>{prettyDuration(metadata.duration)}</span></div>
        </div>}
        <p className="img-stage-caption">{showingResult ? `${resultName}${metadata ? ` · ${metadata.width} × ${metadata.height}` : ''} · ${prettyDuration(selectedDuration)}${resultSize ? ` · ${prettyBytes(resultSize)}` : ''} · trimmed result` : `${file.name}${metadata ? ` · ${metadata.width} × ${metadata.height} · ${prettyDuration(metadata.duration)} · ${prettyBytes(file.size)}` : ''}`}</p>
      </>
    : <div className="img-frame-wrap"><div className="img-frame img-frame-empty" style={{ '--img-ar': 1.777, aspectRatio: '16 / 9' } as CSSProperties}><Film size={30} /><strong>Choose a video to begin</strong><span>Your video preview and trim timeline appear here complete at its true proportions. Processing stays on this device.</span></div></div>

  const uploadPanel = <>
    <h3>Upload</h3>
    {dropzone}
    {file && <dl className="img-stats">
      <div><dt>File</dt><dd>{file.name}</dd></div>
      <div><dt>Size</dt><dd>{prettyBytes(file.size)}</dd></div>
      {metadata && <><div><dt>Dimensions</dt><dd>{metadata.width} × {metadata.height} px</dd></div>
      <div><dt>Duration</dt><dd>{prettyDuration(metadata.duration)}{metadata.frameRate ? ` · ${metadata.frameRate.toFixed(1)} fps` : ''}</dd></div>
      <div><dt>Audio</dt><dd>{metadata.hasAudio ? 'Audio track detected' : 'No audio track'}</dd></div>
      <div><dt>Codec</dt><dd>{metadata.codec}</dd></div></>}
    </dl>}
    {file && <div className="img-action-row"><button type="button" className="img-secondary" onClick={() => void clearVideo()} disabled={exporting}><RotateCcw size={15} /> Clear video</button>{metadata && <button type="button" className="img-primary" onClick={() => focusPanel('trim')}>Trim settings</button>}</div>}
    <p className="img-note"><ShieldCheck size={14} /> Browser-based and private: your original file never leaves this device, and there is no forced watermark or registration.</p>
    <p className="vid-status" role="status" aria-live="polite">{status}</p>
    {error && <p className="vid-error" role="alert">{error}</p>}
  </>

  const trimPanel = <>
    <h3>Trim</h3>
    {!metadata
      ? <p className="img-note">Choose a video in Upload first — the timeline, exact times and loop preview appear here.</p>
      : <>
        <div className="vid-time-grid">
          <label className="file-field"><span>Start time</span><input type="text" inputMode="decimal" aria-label="Start time, hours minutes seconds and milliseconds" value={startText} onChange={event => { const value = event.target.value; setStartText(value); revokeResult(); const seconds = parseTimestamp(value); if (seconds !== null && seconds >= 0 && seconds < end) { setStart(seconds); setPreviewingSelection(false) } }} onBlur={() => { const seconds = parseTimestamp(startText); if (seconds !== null && seconds <= end) setStartText(timestamp(seconds)) }} /></label>
          <label className="file-field"><span>End time</span><input type="text" inputMode="decimal" aria-label="End time, hours minutes seconds and milliseconds" value={endText} onChange={event => { const value = event.target.value; setEndText(value); revokeResult(); const seconds = parseTimestamp(value); if (seconds !== null && seconds > start && seconds <= metadata.duration) { setEnd(seconds); setPreviewingSelection(false) } }} onBlur={() => { const seconds = parseTimestamp(endText); if (seconds !== null && seconds >= start) setEndText(timestamp(seconds)) }} /></label>
        </div>
        <p className="img-note">Exact times accept HH:MM:SS.mmm, MM:SS, or plain seconds (for example 1:30 or 90.5). Drag the timeline handles under the preview to see that frame, or set a boundary from the playhead:</p>
        <div className="img-action-row">
          <button type="button" className="img-secondary" disabled={playhead >= end} onClick={() => updateSelection(Math.max(0, playhead), end)}>Set start to playhead</button>
          <button type="button" className="img-secondary" disabled={playhead <= start} onClick={() => updateSelection(start, Math.min(metadata.duration, playhead))}>Set end to playhead</button>
          <button type="button" className="img-secondary" onClick={() => updateSelection(0, metadata.duration)}>Reset range</button>
        </div>
        <dl className="img-stats">
          <div><dt>Original</dt><dd>{prettyDuration(metadata.duration)}</dd></div>
          <div><dt>Selected clip</dt><dd>{selectionValid ? `${timestamp(parsedStart ?? 0)} – ${timestamp(parsedEnd ?? 0)}` : 'Check times'}</dd></div>
          <div><dt>Clip length</dt><dd>{selectionValid ? prettyDuration(selectedDuration) : '—'}</dd></div>
        </dl>
        {!selectionValid && <p className="vid-error" role="alert">Enter a start at or after 00:00:00.000 and an end after the start, no later than {timestamp(metadata.duration)}.</p>}
        <ChipGroup label="Selection preview" value={loop ? 'loop' : 'once'} onChange={value => setLoop(value === 'loop')} options={[{ value: 'once', label: 'Play once' }, { value: 'loop', label: 'Loop clip', detail: 'Repeat selection' }]} />
        <div className="img-action-row">
          <button type="button" className="img-primary" disabled={!selectionValid || exporting} onClick={() => void previewSelection()}>{previewingSelection ? <Pause size={16} /> : loop ? <Repeat size={16} /> : <Play size={16} />}{previewingSelection ? 'Stop preview' : 'Preview selected clip'}</button>
          <button type="button" className="img-secondary" onClick={saveSnapshot}><Camera size={15} /> Save frame PNG</button>
        </div>
        {snapshotUrl && <><img className="vid-snapshot-thumb" src={snapshotUrl} alt="Captured video frame" /><div className="img-action-row"><a className="img-secondary" href={snapshotUrl} download={`${safeBaseName(file?.name || 'video')}-frame.png`}><Download size={15} /> Download frame</a></div></>}
      </>}
    <p className="vid-status" role="status" aria-live="polite">{status}</p>
    {error && <p className="vid-error" role="alert">{error}</p>}
  </>

  const audioPanel = <>
    <h3>Audio</h3>
    {!metadata
      ? <p className="img-note">Choose a video in Upload first — audio options appear here when the file has an audio track.</p>
      : !metadata.hasAudio
        ? <p className="img-note">This video has no audio track, so the trimmed clip will be silent. Nothing to adjust here.</p>
        : <>
          <ChipGroup label="Audio in trimmed clip" value={audioMode} onChange={value => { setAudioMode(value as AudioMode); revokeResult() }} options={[{ value: 'keep', label: 'Keep audio' }, { value: 'remove', label: 'Remove audio', detail: 'Silent clip' }]} />
          {audioMode === 'keep' && <label className="file-field"><span>Volume · {volume}%</span><input type="range" min="0" max="200" step="5" value={volume} aria-label="Export volume percent" onChange={event => { setVolume(Number(event.target.value)); revokeResult() }} /><small>100% keeps the original level. Above 100% boosts quiet audio (loud parts are capped to avoid clipping). The preview player follows this setting up to 100%.</small></label>}
          {audioMode === 'remove' && <p className="img-note">The exported clip will have no audio track. The preview is muted so you hear exactly what will be exported.</p>}
          {audioEncoderMissing && <p className="vid-warning">This browser cannot encode this video&apos;s audio for MP4 or WebM. Choose “Remove audio” to export a silent clip, or try another browser.</p>}
        </>}
    <p className="vid-status" role="status" aria-live="polite">{status}</p>
    {error && <p className="vid-error" role="alert">{error}</p>}
  </>

  const exportPanel = <>
    <h3>Export</h3>
    {!metadata
      ? <p className="img-note">Choose a video in Upload and set the range in Trim — export options appear here.</p>
      : <>
        <ChipGroup label="Export format" value={format} onChange={value => { setFormat(value as OutputFormat); revokeResult() }} options={(['mp4', 'webm'] as const).map(value => ({ value, label: value === 'mp4' ? 'MP4 · H.264' : 'WebM · VP8', disabled: !availableFormats.includes(value), detail: availableFormats.includes(value) ? (metadata.hasAudio && audioMode === 'keep' ? (value === 'mp4' ? 'AAC audio' : 'Opus audio') : 'No audio') : 'Not supported here' }))} />
        {!availableFormats.includes(format) && <p className="vid-warning">{format.toUpperCase()} export is not available in this browser{metadata.hasAudio && audioMode === 'keep' ? ' with audio kept — remove the audio in the Audio panel or pick the other format' : ''}.</p>}
        <ChipGroup label="Encoding quality" value={quality} onChange={value => { setQuality(value as QualityLevel); revokeResult() }} options={[{ value: 'medium', label: 'Medium', detail: 'Smaller file' }, { value: 'high', label: 'High', detail: 'Recommended' }, { value: 'very-high', label: 'Very high', detail: 'Largest file' }]} />
        <dl className="img-stats">
          <div><dt>Clip</dt><dd>{selectionValid ? `${prettyDuration(selectedDuration)} · ${metadata.width} × ${metadata.height}` : 'Check times'}</dd></div>
          <div><dt>Audio</dt><dd>{!metadata.hasAudio ? 'None in source' : audioMode === 'remove' ? 'Removed' : `Kept · volume ${volume}%`}</dd></div>
        </dl>
        {file && file.size > MEMORY_EXPORT_LIMIT && typeof (window as SaveFileWindow).showSaveFilePicker !== 'function' && <p className="vid-warning">This large source may require substantial memory. Shorten the selected section before exporting, or use a browser with direct-to-disk saving.</p>}
        <div className="img-action-row"><button type="button" className="img-primary" disabled={!canExport} onClick={() => void exportVideo()}>{exporting ? 'Processing…' : 'Trim video'}</button></div>
      </>}
    {loading && <div className="vid-progress" role="progressbar" aria-label="Reading video metadata"><div className="vid-progress-track"><span className="vid-progress-indeterminate" /></div></div>}
    {exporting && <div ref={progressRef} data-progress-anchor="true" className="vid-progress"><div className="vid-progress-heading"><span>Processing your video</span><span>{progress}%</span></div><div className="vid-progress-track" role="progressbar" aria-label="Video export progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div><p className="img-note">Creating a {prettyDuration(selectedDuration)} clip with the selected boundaries, on this device.</p><div className="img-action-row"><button type="button" className="img-secondary" onClick={() => void cancelExport()}><X size={15} /> Cancel export</button></div></div>}
    {(resultUrl || directSaved) && <div className="vid-success" role="status"><Check size={18} /><span><strong>Your video is ready!</strong><br />{resultName} · {prettyDuration(selectedDuration)}{resultSize ? ` · ${prettyBytes(resultSize)}` : ''}</span></div>}
    {resultUrl && <div className="img-action-row">{!directSaved && <button type="button" className="img-primary" onClick={downloadResult} disabled={overlayEncoding}><Download size={16} /> {overlayEncoding ? 'Updating download…' : 'Download video'}</button>}{showingResult ? <button type="button" className="img-secondary" onClick={editAgain}>Edit again</button> : <button type="button" className="img-secondary" onClick={() => setPreviewChoice('result')}>View trimmed clip</button>}</div>}
    {directSaved && <p className="img-note">Saved to your selected location.</p>}
    <p className="vid-status" role="status" aria-live="polite">{status}</p>
    {error && <p className="vid-error" role="alert">{error}</p>}
    <p className="img-note">Precise trimming uses browser video encoders and re-encodes the selected section at the original dimensions. Codec support varies by device; your source video is never uploaded.</p>
  </>

  return <>
    <ImageStudioShell
      slug="video-trimmer"
      studioKind="video"
      title="Video Trimmer"
      subtitle="Private, in-browser trimming · files stay on this device"
      icon={<Film size={18} />}
      panels={panels}
      activePanel={panel}
      onPanelChange={setPanel}
      progressActive={exporting}
      progressPanelId="export"
      focusRequest={focusRequest}
      hideStepNav
      panelFooter={file && metadata ? <>
        {exporting
          ? <button type="button" className="img-primary" disabled>Trimming… watch progress above</button>
          : resultUrl
            ? <button type="button" className="img-primary" onClick={() => focusPanel('export')}><Download size={16} /> Step 3 · Download trimmed video</button>
            : <button type="button" className="img-primary" disabled={!canExport} onClick={() => void exportVideo()}><Scissors size={16} /> Start Trim</button>}
        <small>{exporting ? 'Keep this tab open.' : resultUrl ? 'Trimmed clip ready.' : 'Set start/end in Step 2, then tap Start Trim.'}</small>
      </> : undefined}
      headerAction={<>
        <button type="button" className="img-undo-btn" aria-label="Undo" title="Undo" disabled={!history.canUndo} onClick={history.undo}><Undo2 size={16} /></button>
        <button type="button" className="img-undo-btn" aria-label="Redo" title="Redo" disabled={!history.canRedo} onClick={history.redo}><Redo2 size={16} /></button>
        <button type="button" className="img-gold-primary" onClick={() => focusPanel(resultUrl ? 'export' : file ? 'trim' : 'upload')}><Scissors size={15} /> {resultUrl ? 'Download' : file ? 'Trim options' : 'Upload video'}</button>
      </>}
      stageLabel={showingResult ? 'Trimmed clip' : 'Live preview'}
      stageActions={<>
        {resultUrl && (showingResult
          ? <button type="button" className="img-chip" onClick={editAgain}>Edit again</button>
          : <button type="button" className="img-chip" onClick={() => setPreviewChoice('result')}>View trimmed clip</button>)}
        {(previewUrl || resultUrl) && <FullPreviewButton onClick={() => setFullPreviewOpen(true)} />}
      </>}
      preview={preview}
      stageUpload={{ accept: 'video/*,.mp4,.mov,.webm,.m4v,.mkv', label: 'Upload your video', empty: !file, onFiles: stageUploadFiles }}
    >
      {panel === 'upload' ? uploadPanel : panel === 'trim' ? trimPanel : panel === 'audio' ? audioPanel : panel === 'watermark' || panel === 'shapes' || panel === 'text' ? <VideoOverlayPanelContent overlay={overlay} panel={panel} frameAspect={metadata ? metadata.width / Math.max(1, metadata.height) : 16 / 9} /> : exportPanel}
    </ImageStudioShell>
    {fullPreviewOpen && (showingResult ? resultUrl : previewUrl) && <ImageFullPreview title="Video Trimmer — full preview" caption={showingResult ? 'Trimmed clip at its true proportions.' : 'Original video at its true proportions.'} onClose={() => setFullPreviewOpen(false)}>
      <FullPreviewFrame width={metadata?.width || 16} height={metadata?.height || 9} className="vid-full-frame">
        <video src={showingResult ? cleanResultUrl || resultUrl : previewUrl} controls playsInline preload="metadata" aria-label="Video full preview" />
        <VideoOverlayLayer overlay={overlay} panel="export" showingResult />
      </FullPreviewFrame>
    </ImageFullPreview>}
  </>
}
