'use client'

type WorkerProgress =
  | { type: 'status'; message: string }
  | { type: 'model-progress'; loaded: number; total: number | null }
  | { type: 'progress'; completed: number; total: number }

type WorkerResponse =
  | ({ type: 'result'; image: ImageBitmap; width: number; height: number; backend: 'webgpu' | 'wasm' } & { id: string })
  | ({ type: 'error'; message: string; cancelled?: boolean } & { id: string })
  | (WorkerProgress & { id: string })

export type UpscaleResult = { image: ImageBitmap; width: number; height: number; backend: 'webgpu' | 'wasm' }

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

export function createUpscalerWorker() {
  return new Worker('/upscaler-worker.js?v=5', { type: 'module', name: 'digitalivez-local-upscaler' })
}

export function runUpscale(
  worker: Worker,
  id: string,
  image: ImageBitmap,
  factor: 2 | 4,
  onProgress: (progress: WorkerProgress) => void,
) {
  return new Promise<UpscaleResult>((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', handleMessage)
      worker.removeEventListener('error', handleError)
    }
    const handleMessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data
      if (message.id !== id) return
      if (message.type === 'status' || message.type === 'model-progress' || message.type === 'progress') {
        onProgress(message)
        return
      }
      cleanup()
      if (message.type === 'result') resolve({ image: message.image, width: message.width, height: message.height, backend: message.backend })
      else reject(new Error(message.cancelled ? 'Processing cancelled.' : message.message))
    }
    const handleError = (event: ErrorEvent) => {
      cleanup()
      reject(new Error(event.message || 'The local AI worker stopped unexpectedly.'))
    }
    worker.addEventListener('message', handleMessage)
    worker.addEventListener('error', handleError, { once: true })
    worker.postMessage({ type: 'upscale', id, image, factor, device: deviceHints() }, [image])
  })
}

export function warmUpscaler(worker: Worker) {
  worker.postMessage({ type: 'warmup' })
}

export function cancelUpscale(worker: Worker | null, id: string | null) {
  if (worker && id) worker.postMessage({ type: 'cancel', id })
}
