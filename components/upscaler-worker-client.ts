'use client'

export type UpscaleMode = 'ai' | 'fast'
export type UpscaleBackend = 'webgpu-fp16' | 'webgpu' | 'wasm' | 'webgl2' | 'canvas2d'

type WorkerProgress =
  | { type: 'status'; message: string }
  | { type: 'backend'; backend: UpscaleBackend; threads: number }
  | { type: 'model-progress'; loaded: number; total: number | null }
  | { type: 'progress'; completed: number; total: number }

type WorkerResponse =
  | ({ type: 'result'; image: ImageBitmap; width: number; height: number; backend: UpscaleBackend; threads: number; mode: UpscaleMode } & { id: string })
  | ({ type: 'error'; message: string; cancelled?: boolean } & { id: string })
  | (WorkerProgress & { id: string })

export type UpscaleResult = { image: ImageBitmap; width: number; height: number; backend: UpscaleBackend; threads: number; mode: UpscaleMode }
export type { WorkerProgress }

export type DeviceHints = { mobile: boolean; lowMemory: boolean; deviceMemoryGB: number | null }

// Phones have far less per-tab memory than desktops and iOS Safari caps a
// single canvas near 16.7MP on older devices. Detect conservatively so the
// worker can use smaller tiles and the UI can apply safer size caps.
export function deviceHints(): DeviceHints {
  if (typeof navigator === 'undefined') return { mobile: false, lowMemory: false, deviceMemoryGB: null }
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } }
  const deviceMemoryGB = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null
  const mobile = nav.userAgentData?.mobile === true
    || /Android|iPhone|iPad|iPod/i.test(nav.userAgent)
    || (nav.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 820)
  const lowMemory = (deviceMemoryGB !== null && deviceMemoryGB <= 4) || (mobile && (nav.hardwareConcurrency || 8) <= 4)
  return { mobile, lowMemory, deviceMemoryGB }
}

export function backendLabel(backend: UpscaleBackend | null, threads = 0): string {
  switch (backend) {
    case 'webgpu-fp16': return 'WebGPU · FP16 model'
    case 'webgpu': return 'WebGPU accelerated'
    case 'wasm': return `WebAssembly CPU${threads > 0 ? ` · ${threads} thread${threads === 1 ? '' : 's'}` : ''}`
    case 'webgl2': return 'Fast Enhance · WebGL2 shader'
    case 'canvas2d': return 'Fast Enhance · Canvas'
    default: return 'Local processing'
  }
}

export type WebGpuProbe = { available: boolean; shaderF16: boolean }
let webGpuProbe: Promise<WebGpuProbe> | null = null

// Honest capability probe for default-mode and AI-video gating. Presence of
// navigator.gpu alone does not mean a usable adapter exists.
export function probeWebGpu(): Promise<WebGpuProbe> {
  webGpuProbe ??= (async () => {
    try {
      const gpu = (navigator as Navigator & { gpu?: { requestAdapter(options?: { powerPreference?: string }): Promise<{ features?: { has(name: string): boolean }; isFallbackAdapter?: boolean } | null> } }).gpu
      if (!gpu) return { available: false, shaderF16: false }
      const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
      if (!adapter || adapter.isFallbackAdapter) return { available: false, shaderF16: false }
      return { available: true, shaderF16: adapter.features?.has('shader-f16') === true }
    } catch {
      return { available: false, shaderF16: false }
    }
  })()
  return webGpuProbe
}

export function hasWebGpuApi(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator
}

// Rough pre-start estimate, returned as a [low, high] seconds range. Based
// on measured model throughput (512px tile: ~0.75s WebGPU FP16 on an M4,
// ~16s WASM) scaled by input megapixels, plus encode time for video.
// Deliberately a range: real speed depends on the device's GPU/CPU.
export function estimateSeconds(options: {
  mode: UpscaleMode
  inputPixels: number
  outputPixels: number
  frames?: number
  backend?: UpscaleBackend | null
  webGpuAvailable?: boolean
  shaderF16?: boolean
  mobile?: boolean
}): [number, number] {
  const frames = Math.max(1, options.frames ?? 1)
  const inputMp = options.inputPixels / 1_000_000
  const outputMp = options.outputPixels / 1_000_000
  let perFrame: number
  if (options.mode === 'fast') {
    // Shader resample + sharpen is a few ms per output megapixel; video
    // time is dominated by decode/encode, roughly 25ms per output MP-frame
    // on desktop, about double on a phone.
    perFrame = frames > 1
      ? 0.012 + outputMp * (options.mobile ? 0.05 : 0.025)
      : 0.15 + outputMp * 0.12
  } else {
    const backend = options.backend ?? (options.webGpuAvailable ? (options.shaderF16 ? 'webgpu-fp16' : 'webgpu') : 'wasm')
    const secondsPerInputMp = backend === 'webgpu-fp16' ? 3 : backend === 'webgpu' ? 5 : 60
    perFrame = 0.4 + inputMp * secondsPerInputMp + (frames > 1 ? outputMp * 0.025 : outputMp * 0.05)
  }
  const total = perFrame * frames
  return [Math.max(1, Math.round(total * 0.6)), Math.max(2, Math.round(total * 1.8))]
}

export function formatEstimate([low, high]: [number, number]): string {
  const format = (seconds: number) => seconds < 90 ? `${seconds} sec` : `${Math.round(seconds / 60)} min`
  return low === high ? `about ${format(low)}` : `about ${format(low)}–${format(high)}`
}

export function createUpscalerWorker() {
  return new Worker('/upscaler-worker.js?v=6', { type: 'module', name: 'digitalivez-local-upscaler' })
}

export type RunUpscaleOptions = {
  mode?: UpscaleMode
  /** Video frames: skip audit arrays, alpha scan and per-tile progress. */
  lightweight?: boolean
  /** AI video: refuse the WASM fallback instead of crawling per frame. */
  requireGpu?: boolean
  /** Fast Enhance exact output size (e.g. even dimensions for encoders). */
  targetWidth?: number
  targetHeight?: number
}

export function runUpscale(
  worker: Worker,
  id: string,
  image: ImageBitmap,
  factor: number,
  onProgress: (progress: WorkerProgress) => void,
  options: RunUpscaleOptions = {},
) {
  return new Promise<UpscaleResult>((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', handleMessage)
      worker.removeEventListener('error', handleError)
    }
    const handleMessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data
      if (message.id !== id) return
      if (message.type === 'status' || message.type === 'backend' || message.type === 'model-progress' || message.type === 'progress') {
        onProgress(message)
        return
      }
      cleanup()
      if (message.type === 'result') resolve({ image: message.image, width: message.width, height: message.height, backend: message.backend, threads: message.threads ?? 0, mode: message.mode ?? options.mode ?? 'ai' })
      else reject(new Error(message.cancelled ? 'Processing cancelled.' : message.message))
    }
    const handleError = (event: ErrorEvent) => {
      cleanup()
      reject(new Error(event.message || 'The local upscaler worker stopped unexpectedly.'))
    }
    worker.addEventListener('message', handleMessage)
    worker.addEventListener('error', handleError, { once: true })
    const mode = options.mode ?? 'ai'
    worker.postMessage({
      type: mode === 'fast' ? 'enhance' : 'upscale',
      id,
      image,
      factor,
      device: deviceHints(),
      lightweight: options.lightweight === true,
      requireGpu: options.requireGpu === true,
      targetWidth: options.targetWidth,
      targetHeight: options.targetHeight,
    }, [image])
  })
}

export function warmUpscaler(worker: Worker) {
  worker.postMessage({ type: 'warmup' })
}

export function cancelUpscale(worker: Worker | null, id: string | null) {
  if (worker && id) worker.postMessage({ type: 'cancel', id })
}
