'use client'

// Client for public/bg-remover-worker.js. One shared worker (and therefore
// one loaded model session per mode) is reused across images and runs;
// cancelling terminates it, because a running ONNX inference cannot be
// interrupted — the next run recreates the worker and reloads the model
// from the browser HTTP cache.

export type BgRemovalMode = 'people' | 'hd'

export type BgMask = { alpha: Uint8Array; width: number; height: number; backend: 'webgpu' | 'wasm'; mode: BgRemovalMode }

type WorkerProgress =
  | { type: 'status'; message: string }
  | { type: 'model-progress'; loaded: number; total: number | null }

type WorkerResponse =
  | ({ type: 'result'; alpha: Uint8Array; width: number; height: number; backend: 'webgpu' | 'wasm'; mode: BgRemovalMode } & { id: string })
  | ({ type: 'error'; message: string; cancelled?: boolean } & { id: string })
  | (WorkerProgress & { id: string })

let worker: Worker | null = null
let jobCounter = 0

function getWorker() {
  worker ??= new Worker('/bg-remover-worker.js?v=1', { type: 'module', name: 'digitalivez-local-bg-remover' })
  return worker
}

export function warmBgRemover(mode: BgRemovalMode) {
  getWorker().postMessage({ type: 'warmup', mode })
}

export function runBgRemoval(
  mode: BgRemovalMode,
  image: ImageBitmap,
  onProgress: (progress: WorkerProgress) => void,
  signal?: AbortSignal,
) {
  const active = getWorker()
  const id = `bg-${++jobCounter}`
  return new Promise<BgMask>((resolve, reject) => {
    const cleanup = () => {
      active.removeEventListener('message', handleMessage)
      active.removeEventListener('error', handleError)
      signal?.removeEventListener('abort', handleAbort)
    }
    const handleMessage = (event: MessageEvent<WorkerResponse>) => {
      const message = event.data
      if (message.id !== id) return
      if (message.type === 'status' || message.type === 'model-progress') {
        onProgress(message)
        return
      }
      cleanup()
      if (message.type === 'result') resolve({ alpha: message.alpha, width: message.width, height: message.height, backend: message.backend, mode: message.mode })
      else reject(new Error(message.cancelled ? 'Processing cancelled.' : message.message))
    }
    const handleError = (event: ErrorEvent) => {
      cleanup()
      if (worker === active) worker = null
      reject(new Error(event.message || 'The local AI worker stopped unexpectedly. Try again, or use Solid color mode.'))
    }
    const handleAbort = () => {
      cleanup()
      // Ask politely first (covers the download phase), then terminate so
      // a long CPU inference actually stops instead of blocking the queue.
      active.postMessage({ type: 'cancel', id })
      active.terminate()
      if (worker === active) worker = null
      reject(new Error('Processing cancelled.'))
    }
    if (signal?.aborted) {
      image.close()
      reject(new Error('Processing cancelled.'))
      return
    }
    active.addEventListener('message', handleMessage)
    active.addEventListener('error', handleError)
    signal?.addEventListener('abort', handleAbort)
    active.postMessage({ type: 'remove-background', id, image, mode }, [image])
  })
}
