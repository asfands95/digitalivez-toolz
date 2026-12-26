// Digitalivez local upscaler worker.
//
// Two engines, one protocol ({type:'upscale'|'enhance', id, image, factor} ->
// progress/status/result/error, result image transferred as ImageBitmap):
//
//  - 'upscale' = AI Quality: Real-ESRGAN general-x4v3 via ONNX Runtime Web.
//    Backend chain, each candidate tried at most once per worker lifetime:
//      WebGPU + shader-f16 -> FP16 model (2.4 MB, float32 IO)
//      WebGPU              -> FP32 model (4.9 MB)
//      WASM (multi-thread when cross-origin isolated) -> FP32 model
//    Model bytes are cached per variant, so a fallback never re-downloads a
//    variant that already arrived, and a variant that failed to run is never
//    retried (important for per-frame video jobs).
//  - 'enhance' = Fast Enhance: no model download. WebGL2 separable
//    Lanczos-2 resampling (16 taps, premultiplied alpha) in <=2x steps plus
//    a fixed adaptive unsharp/contrast/saturation pass; Canvas2D stepwise
//    scaling + CPU unsharp when WebGL2 is unavailable in the worker.
//    Parameters are fixed (no per-frame adaptation) so video cannot flicker.
//
// Alpha: the AI model is RGB-only. If the source actually has transparency
// (cheap alpha scan, skipped for lightweight/video jobs which are opaque),
// the upscaled RGB is masked by the source alpha scaled to output size
// (destination-in). Opaque sources skip that composite entirely. Note the
// source canvas stores premultiplied pixels, so fully transparent pixels
// contribute black RGB to the model input; the mask restores transparency
// but cannot recover colour that was never stored.
const VERSION = '1.31.1'
const MODEL_FP32_URL = 'https://huggingface.co/Heliosoph/realesrgan-onnx/resolve/488e5dda07333179f229a6205d92135eea4c25e9/realesr-general-x4v3.onnx'
const MODEL_FP16_URL = 'https://huggingface.co/vlad-grig/realesr-general-x4v3-onnx/resolve/0e95d93e454cf6b5de9bdf5a1c9e7ec340d38231/onnx/model_fp16.onnx'
const RUNTIME_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${VERSION}/dist/`
// Larger tiles = far less duplicated overlap work and fewer inference calls.
// 1024x1024: 128px tiles process 1.49x the pixels in 64 calls;
// 384px tiles process 1.13x in 9 calls. Same model, same overlap context.
const TILE_SIZE_GPU = 384
const TILE_SIZE_CPU = 256
// Mobile/low-memory: smaller tiles cut peak activation + output buffers.
const TILE_SIZE_GPU_MOBILE = 256
const TILE_SIZE_CPU_MOBILE = 192
const OVERLAP = 16
const WASM_AI_VIDEO_MESSAGE = 'AI Quality video needs WebGPU on this device; the CPU (WASM) path is far too slow per frame. Use Fast Enhance instead — it runs in seconds and needs no model download.'

const cancelledJobs = new Set()
let session = null
let runtime = null
let backend = null // 'webgpu-fp16' | 'webgpu' | 'wasm'
let wasmThreads = 1
let initializing = null
let gpuProbe = null // Promise<{adapter:boolean, shaderF16:boolean}>
const modelCache = new Map() // variant -> Promise<Uint8Array>
const failedCandidates = new Set() // 'webgpu-fp16' | 'webgpu' | 'wasm'
const runtimeCache = new Map() // 'webgpu' | 'wasm' -> Promise<ort>
let lastStatusBackend = null
// Jobs run one at a time: shared session/canvases/GL state stay race-free
// even if the page posts a second job before the first finishes.
let jobQueue = Promise.resolve()

function send(message, transfer = []) {
  self.postMessage(message, transfer)
}

function cancelled(id) {
  return cancelledJobs.has(id)
}

function backendLabel(value) {
  if (value === 'webgpu-fp16') return 'WebGPU acceleration · FP16 model'
  if (value === 'webgpu') return 'WebGPU acceleration'
  if (value === 'wasm') return `WebAssembly CPU mode · ${wasmThreads} thread${wasmThreads === 1 ? '' : 's'}`
  if (value === 'webgl2') return 'Fast Enhance · WebGL2 shader'
  return 'Fast Enhance · Canvas'
}

function reportBackend(id, value) {
  // Per-frame video jobs would otherwise spam identical status messages.
  if (!id || lastStatusBackend === value) return
  lastStatusBackend = value
  send({ type: 'backend', id, backend: value, threads: value === 'wasm' ? wasmThreads : 0 })
  send({ type: 'status', id, message: value.startsWith('webg') && value !== 'webgl2' ? `AI model ready · ${backendLabel(value)}` : backendLabel(value) })
}

async function probeGpu() {
  gpuProbe ??= (async () => {
    try {
      if (!self.navigator.gpu) return { adapter: false, shaderF16: false }
      const adapter = await self.navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
      // A software fallback adapter (SwiftShader) is usually slower than
      // multi-threaded WASM for this model; treat it as no GPU.
      if (!adapter || adapter.isFallbackAdapter) return { adapter: false, shaderF16: false }
      return { adapter: true, shaderF16: adapter.features?.has('shader-f16') === true }
    } catch {
      return { adapter: false, shaderF16: false }
    }
  })()
  return gpuProbe
}

function downloadModel(variant, id) {
  let cached = modelCache.get(variant)
  if (!cached) {
    cached = (async () => {
      if (id) send({ type: 'status', id, message: `Loading the Real-ESRGAN model (${variant === 'fp16' ? 'FP16, about 2.4 MB' : 'about 4.9 MB'})…` })
      const response = await fetch(variant === 'fp16' ? MODEL_FP16_URL : MODEL_FP32_URL, { cache: 'force-cache', mode: 'cors' })
      if (!response.ok || !response.body) throw new Error('The AI model could not be downloaded. Check your connection and try again.')
      const total = Number(response.headers.get('content-length')) || null
      const reader = response.body.getReader()
      const chunks = []
      let loaded = 0
      while (true) {
        if (id && cancelled(id)) {
          await reader.cancel()
          throw new Error('Processing cancelled.')
        }
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          chunks.push(value)
          loaded += value.byteLength
          if (id) send({ type: 'model-progress', id, loaded, total })
        }
      }
      const bytes = new Uint8Array(loaded)
      let offset = 0
      for (const chunk of chunks) {
        bytes.set(chunk, offset)
        offset += chunk.byteLength
      }
      return bytes
    })()
    modelCache.set(variant, cached)
    // A failed download may be retried by a later job; a successful one is
    // kept for the worker's lifetime so fallbacks never re-download.
    cached.catch(() => { if (modelCache.get(variant) === cached) modelCache.delete(variant) })
  }
  return cached
}

function getRuntime(kind) {
  let cached = runtimeCache.get(kind)
  if (!cached) {
    cached = (async () => {
      const ort = await import(`${RUNTIME_BASE}${kind === 'webgpu' ? 'ort.webgpu.min.mjs' : 'ort.min.mjs'}`)
      ort.env.wasm.wasmPaths = RUNTIME_BASE
      // Multi-threaded WASM needs cross-origin isolation (COOP/COEP headers
      // on the upscaler pages). Without it SharedArrayBuffer is unavailable.
      wasmThreads = self.crossOriginIsolated
        ? Math.min(4, self.navigator.hardwareConcurrency || 2)
        : 1
      ort.env.wasm.numThreads = wasmThreads
      return ort
    })()
    runtimeCache.set(kind, cached)
    cached.catch(() => { if (runtimeCache.get(kind) === cached) runtimeCache.delete(kind) })
  }
  return cached
}

const SESSION_OPTIONS = { graphOptimizationLevel: 'all', enableCpuMemArena: true, enableMemPattern: true }

async function candidateList(requireGpu) {
  const probe = await probeGpu()
  const candidates = []
  if (probe.adapter && probe.shaderF16) candidates.push({ backend: 'webgpu-fp16', variant: 'fp16', runtime: 'webgpu' })
  if (probe.adapter) candidates.push({ backend: 'webgpu', variant: 'fp32', runtime: 'webgpu' })
  if (!requireGpu) candidates.push({ backend: 'wasm', variant: 'fp32', runtime: 'wasm' })
  return candidates.filter(candidate => !failedCandidates.has(candidate.backend))
}

async function createSession(candidate, id) {
  // Model and runtime download in parallel.
  const [bytes, ort] = await Promise.all([downloadModel(candidate.variant, id), getRuntime(candidate.runtime)])
  if (id && cancelled(id)) throw new Error('Processing cancelled.')
  if (id) send({ type: 'status', id, message: 'Starting the local AI engine…' })
  const created = await ort.InferenceSession.create(bytes, { ...SESSION_OPTIONS, executionProviders: [candidate.runtime] })
  runtime = ort
  session = created
  backend = candidate.backend
}

async function initialize(id, requireGpu) {
  if (session) {
    if (requireGpu && backend === 'wasm') throw new Error(WASM_AI_VIDEO_MESSAGE)
    reportBackend(id, backend)
    return
  }
  // Warm-up and a real job may race; share one initialization. A warm-up
  // (requireGpu=false) that lands on WASM is fine for images; a later
  // requireGpu job re-checks the settled backend above.
  initializing ??= (async () => {
    const candidates = await candidateList(requireGpu)
    let lastError = null
    for (const candidate of candidates) {
      try {
        await createSession(candidate, id)
        return
      } catch (error) {
        if (id && cancelled(id)) throw error
        // Download failures are not candidate failures: a network error on
        // the FP16 file should still try FP32, but must not blacklist a
        // backend that never got to run. Session-creation failures do.
        if (!/could not be downloaded/i.test(error?.message || '')) failedCandidates.add(candidate.backend)
        session = null
        runtime = null
        backend = null
        lastError = error
      }
    }
    throw lastError || new Error('This device could not run the AI model. Try Fast Enhance, or a supported desktop browser.')
  })()
  try {
    await initializing
  } catch (error) {
    initializing = null
    throw error
  }
  initializing = null
  if (requireGpu && backend === 'wasm') throw new Error(WASM_AI_VIDEO_MESSAGE)
  reportBackend(id, backend)
}

// Inference failed on the current backend (driver reset, OOM, unsupported
// op): step one rung down the chain. The failed backend is blacklisted so
// later frames go straight to the working one.
async function downgradeBackend(id, requireGpu) {
  if (backend) failedCandidates.add(backend)
  try { await session?.release() } catch { /* already broken */ }
  session = null
  runtime = null
  const previous = backend
  backend = null
  const candidates = await candidateList(requireGpu)
  for (const candidate of candidates) {
    try {
      await createSession(candidate, id)
      lastStatusBackend = null
      if (id) send({ type: 'status', id, message: `${backendLabel(previous)} was unavailable for this model on this device. Continuing with ${backendLabel(backend)}…` })
      reportBackend(id, backend)
      return
    } catch (error) {
      if (id && cancelled(id)) throw error
      if (!/could not be downloaded/i.test(error?.message || '')) failedCandidates.add(candidate.backend)
      session = null
      runtime = null
      backend = null
    }
  }
  throw new Error(requireGpu ? WASM_AI_VIDEO_MESSAGE : 'This device could not run the AI model. Try Fast Enhance, or a smaller image.')
}

async function infer(input, width, height, id, requireGpu) {
  if (!session || !runtime) throw new Error('The AI model did not initialize.')
  const execute = async () => {
    const inputName = session.inputNames[0]
    const outputName = session.outputNames[0]
    if (!inputName || !outputName) throw new Error('The AI model has an unsupported input or output layout.')
    const tensor = new runtime.Tensor('float32', input, [1, 3, height, width])
    const outputs = await session.run({ [inputName]: tensor }, [outputName])
    const output = outputs[outputName]
    const expectedLength = 3 * height * 4 * width * 4
    if (!output || output.dims.length !== 4 || output.dims[1] !== 3 || output.dims[2] !== height * 4 || output.dims[3] !== width * 4 || output.data?.length !== expectedLength) throw new Error('The loaded model returned an unexpected image size.')
    // No separate full finite-scan pass: invalid values are caught during
    // the RGBA conversion loop, which already touches every output value.
    return { data: output.data, width: output.dims[3], height: output.dims[2] }
  }
  try {
    return await execute()
  } catch (error) {
    if (backend === 'wasm' || (id && cancelled(id))) throw error
    await downgradeBackend(id, requireGpu)
    return execute()
  }
}

// Reused canvases across jobs/frames (jobs are serialized, see jobQueue).
const canvasCache = new Map()
function cachedCanvas(key, width, height) {
  let entry = canvasCache.get(key)
  if (!entry) {
    entry = { canvas: new OffscreenCanvas(width, height), context: null }
    canvasCache.set(key, entry)
  }
  if (entry.canvas.width !== width || entry.canvas.height !== height) {
    entry.canvas.width = width
    entry.canvas.height = height
    entry.context = null
  }
  return entry
}

async function upscale({ id, image, factor, device, lightweight = false, requireGpu = false }) {
  try {
    await initialize(id, requireGpu)
    if (cancelled(id)) throw new Error('Processing cancelled.')
    const constrained = Boolean(device?.mobile || device?.lowMemory)
    const tileSize = backend === 'wasm'
      ? (constrained ? TILE_SIZE_CPU_MOBILE : TILE_SIZE_CPU)
      : (constrained ? TILE_SIZE_GPU_MOBILE : TILE_SIZE_GPU)
    const outputWidth = image.width * factor
    const outputHeight = image.height * factor
    const outputEntry = cachedCanvas('ai-output', outputWidth, outputHeight)
    const outputCanvas = outputEntry.canvas
    outputEntry.context ??= outputCanvas.getContext('2d', { alpha: true })
    const outputContext = outputEntry.context
    if (!outputContext) throw new Error('This browser could not allocate the enhanced image preview.')
    outputContext.globalCompositeOperation = 'source-over'
    outputContext.imageSmoothingEnabled = true
    outputContext.imageSmoothingQuality = 'high'

    // Read the source pixels once; tiles slice from this buffer instead of a
    // canvas draw + readback per tile.
    const sourceEntry = cachedCanvas('ai-source', image.width, image.height)
    sourceEntry.context ??= sourceEntry.canvas.getContext('2d', { willReadFrequently: true })
    const sourceContext = sourceEntry.context
    if (!sourceContext) throw new Error('The browser could not prepare the image for AI processing.')
    sourceContext.globalCompositeOperation = 'copy'
    sourceContext.drawImage(image, 0, 0)
    const sourcePixels = sourceContext.getImageData(0, 0, image.width, image.height).data
    const sourceStride = image.width * 4

    // Video frames are opaque; only still images pay for the alpha scan and
    // the destination-in mask composite.
    let hasAlpha = false
    if (!lightweight) {
      for (let index = 3; index < sourcePixels.length; index += 4) {
        if (sourcePixels[index] < 255) { hasAlpha = true; break }
      }
    }

    const columns = Math.ceil(image.width / tileSize)
    const rows = Math.ceil(image.height / tileSize)
    const total = columns * rows
    // Audit arrays are diagnostics for still images; per-frame video jobs
    // (lightweight) skip them and the coverage map entirely.
    const coverageMap = lightweight ? null : new Uint8Array(total)
    const tileAudit = lightweight ? null : []
    let completed = 0

    // Reused across tiles to avoid GC churn on multi-megapixel outputs.
    let input = null
    let rgba = null
    let tileImageData = null
    // 4x output is assembled directly into one ImageData (exact pixels, no
    // per-tile canvas round-trip). 2x keeps the canvas downsample path so
    // the smoothing result is unchanged.
    const direct = factor === 4 ? new ImageData(outputWidth, outputHeight) : null

    for (let y = 0; y < image.height; y += tileSize) {
      for (let x = 0; x < image.width; x += tileSize) {
        if (cancelled(id)) throw new Error('Processing cancelled.')
        const coreWidth = Math.min(tileSize, image.width - x)
        const coreHeight = Math.min(tileSize, image.height - y)
        const cropX = Math.max(0, x - OVERLAP)
        const cropY = Math.max(0, y - OVERLAP)
        const cropRight = Math.min(image.width, x + coreWidth + OVERLAP)
        const cropBottom = Math.min(image.height, y + coreHeight + OVERLAP)
        const cropWidth = cropRight - cropX
        const cropHeight = cropBottom - cropY
        const planeSize = cropWidth * cropHeight
        if (!input || input.length < planeSize * 3) input = new Float32Array(planeSize * 3)
        const tileInput = input.length === planeSize * 3 ? input : input.subarray(0, planeSize * 3)
        const inv255 = 1 / 255
        for (let row = 0; row < cropHeight; row++) {
          let source = (cropY + row) * sourceStride + cropX * 4
          let pixel = row * cropWidth
          const rowEnd = pixel + cropWidth
          while (pixel < rowEnd) {
            tileInput[pixel] = sourcePixels[source] * inv255
            tileInput[planeSize + pixel] = sourcePixels[source + 1] * inv255
            tileInput[planeSize * 2 + pixel] = sourcePixels[source + 2] * inv255
            source += 4
            pixel++
          }
        }
        const output = await infer(tileInput, cropWidth, cropHeight, id, requireGpu)
        if (cancelled(id)) throw new Error('Processing cancelled.')
        const modelWidth = cropWidth * 4
        const modelHeight = cropHeight * 4
        if (output.width !== modelWidth || output.height !== modelHeight) throw new Error(`Tile ${completed + 1} returned unexpected dimensions.`)
        const audit = tileAudit ? {
          tileId: completed,
          input: { x: cropX, y: cropY, width: cropWidth, height: cropHeight },
          expectedModelOutput: { width: modelWidth, height: modelHeight },
          actualModelOutput: { width: output.width, height: output.height },
          destination: { x: x * factor, y: y * factor, width: coreWidth * factor, height: coreHeight * factor },
          status: 'processing',
          covered: false,
        } : null
        if (audit) tileAudit.push(audit)
        const modelPlaneSize = modelWidth * modelHeight
        if (!rgba || rgba.length < modelPlaneSize * 4) rgba = new Uint8ClampedArray(modelPlaneSize * 4)
        const data = output.data
        // Uint8ClampedArray assignment clamps and rounds; range check also
        // rejects NaN/Infinity from a broken model run.
        for (let pixel = 0; pixel < modelPlaneSize; pixel++) {
          const r = data[pixel]
          const g = data[modelPlaneSize + pixel]
          const b = data[modelPlaneSize * 2 + pixel]
          if (!(r >= -1 && r <= 2 && g >= -1 && g <= 2 && b >= -1 && b <= 2)) throw new Error('The AI model returned invalid pixel data. Try again or use a smaller image.')
          const target = pixel * 4
          rgba[target] = r * 255
          rgba[target + 1] = g * 255
          rgba[target + 2] = b * 255
          rgba[target + 3] = 255
        }
        if (direct) {
          const srcX = (x - cropX) * 4
          const srcY = (y - cropY) * 4
          const copyWidth = coreWidth * 4
          const copyHeight = coreHeight * 4
          for (let row = 0; row < copyHeight; row++) {
            const src = ((srcY + row) * modelWidth + srcX) * 4
            const dst = ((y * 4 + row) * outputWidth + x * 4) * 4
            direct.data.set(rgba.subarray(src, src + copyWidth * 4), dst)
          }
        } else {
          const modelEntry = cachedCanvas('ai-model', modelWidth, modelHeight)
          modelEntry.context ??= modelEntry.canvas.getContext('2d', { alpha: false })
          const modelContext = modelEntry.context
          if (!modelContext) throw new Error('The browser could not assemble the enhanced image tile.')
          if (!tileImageData || tileImageData.width !== modelWidth || tileImageData.height !== modelHeight || tileImageData.data.buffer !== rgba.buffer) {
            tileImageData = new ImageData(rgba.subarray(0, modelPlaneSize * 4), modelWidth, modelHeight)
          }
          modelContext.putImageData(tileImageData, 0, 0)
          outputContext.drawImage(modelEntry.canvas, (x - cropX) * 4, (y - cropY) * 4, coreWidth * 4, coreHeight * 4, x * factor, y * factor, coreWidth * factor, coreHeight * factor)
        }
        if (coverageMap) coverageMap[completed] = 1
        if (audit) { audit.status = 'complete'; audit.covered = true }
        completed++
        if (!lightweight) send({ type: 'progress', id, completed, total })
      }
    }

    if (cancelled(id)) throw new Error('Processing cancelled.')
    if (tileAudit) {
      const coveredTiles = coverageMap.reduce((count, covered) => count + covered, 0)
      const auditIsComplete = tileAudit.length === total && tileAudit.every(tile => tile.status === 'complete' && tile.covered && tile.destination.x >= 0 && tile.destination.y >= 0 && tile.destination.x + tile.destination.width <= outputWidth && tile.destination.y + tile.destination.height <= outputHeight)
      if (completed !== total || coveredTiles !== total || !auditIsComplete) throw new Error('The enhanced image is incomplete because one or more tiles did not cover their output region.')
    } else if (completed !== total) {
      throw new Error('The enhanced frame is incomplete because one or more tiles did not finish.')
    }
    if (direct) outputContext.putImageData(direct, 0, 0)
    if (hasAlpha) {
      // Restore transparency: mask the opaque AI RGB by the source alpha
      // scaled to output size. Skipped for opaque sources (the common case,
      // and every video frame).
      outputContext.globalCompositeOperation = 'destination-in'
      outputContext.drawImage(image, 0, 0, outputWidth, outputHeight)
      outputContext.globalCompositeOperation = 'source-over'
    }
    const result = outputCanvas.transferToImageBitmap()
    const message = { type: 'result', id, image: result, width: outputWidth, height: outputHeight, backend, threads: backend === 'wasm' ? wasmThreads : 0, mode: 'ai', integrity: { expectedTiles: total, completedTiles: completed, coveredTiles: completed } }
    if (tileAudit) message.tileAudit = tileAudit
    send(message, [result])
  } catch (error) {
    sendError(id, error, 'The AI model could not process this image.')
  } finally {
    cancelledJobs.delete(id)
    image.close()
  }
}

function sendError(id, error, fallback) {
  const raw = error instanceof Error ? error.message : fallback
  const message = /memory|allocation|out of|RangeError|canvas/i.test(raw) && !cancelled(id) && !/Fast Enhance|WebGPU/.test(raw)
    ? 'This device ran out of memory for an image this size. Try 2× instead of 4×, Fast Enhance, or a smaller source.'
    : raw
  send({ type: 'error', id, message, cancelled: cancelled(id) })
}

// ---------------------------------------------------------------------------
// Fast Enhance
// ---------------------------------------------------------------------------

// Fixed enhancement parameters (never adapted per frame: no video flicker).
const ENHANCE = { sharpen: 0.55, contrast: 0.06, saturation: 1.06 }

const GL_VERTEX = `#version 300 es
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`

// Separable Lanczos-2 as a 4x4 tap product kernel. Each pass scales by at
// most 2x, so the 2-source-pixel support is the correct kernel footprint.
// Samples are premultiplied before weighting so transparent pixels cannot
// bleed their (undefined) RGB into visible edges.
const GL_LANCZOS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uSrcSize;
uniform vec2 uDstSize;
uniform float uPremultiplyOut;
uniform float uFlipY;
in vec2 vUv;
out vec4 fragColor;
float lanczos2(float x) {
  if (abs(x) >= 2.0) return 0.0;
  if (abs(x) < 1e-5) return 1.0;
  float px = 3.141592653589793 * x;
  return (sin(px) / px) * (sin(px * 0.5) / (px * 0.5));
}
void main() {
  // Uploaded ImageBitmap textures have row 0 at the image top, while FBO
  // intermediates written by this shader have row 0 at the image bottom.
  // Flip explicitly instead of relying on UNPACK_FLIP_Y_WEBGL, which
  // browsers ignore for ImageBitmap sources.
  vec2 uv = vec2(vUv.x, uFlipY > 0.5 ? 1.0 - vUv.y : vUv.y);
  vec2 srcPos = uv * uSrcSize - 0.5;
  vec2 base = floor(srcPos);
  vec2 frac = srcPos - base;
  vec4 sum = vec4(0.0);
  float weightSum = 0.0;
  for (int j = -1; j <= 2; j++) {
    float wy = lanczos2(frac.y - float(j));
    int sy = clamp(int(base.y) + j, 0, int(uSrcSize.y) - 1);
    for (int i = -1; i <= 2; i++) {
      float w = lanczos2(frac.x - float(i)) * wy;
      int sx = clamp(int(base.x) + i, 0, int(uSrcSize.x) - 1);
      vec4 c = texelFetch(uSrc, ivec2(sx, sy), 0);
      c.rgb *= c.a;
      sum += c * w;
      weightSum += w;
    }
  }
  vec4 result = sum / weightSum;
  result.a = clamp(result.a, 0.0, 1.0);
  if (uPremultiplyOut < 0.5) {
    result.rgb = result.a > 0.001 ? clamp(result.rgb / result.a, 0.0, 1.0) : vec3(0.0);
  } else {
    result.rgb = clamp(result.rgb, 0.0, result.a);
  }
  fragColor = result;
}`

// Adaptive unsharp mask + mild contrast/saturation, in premultiplied space.
// Amount fades out in flat areas (no noise amplification) and on very hard
// edges (no halos); it is strongest on mid-strength detail.
const GL_ENHANCE = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uSrcSize;
uniform float uSharpen;
uniform float uContrast;
uniform float uSaturation;
uniform float uPremultiplyOut;
in vec2 vUv;
out vec4 fragColor;
vec4 fetchPremultiplied(ivec2 p) {
  vec4 c = texelFetch(uSrc, clamp(p, ivec2(0), ivec2(uSrcSize) - 1), 0);
  c.rgb *= c.a;
  return c;
}
void main() {
  ivec2 p = ivec2(vUv * uSrcSize);
  vec4 center = fetchPremultiplied(p);
  vec4 blur = (fetchPremultiplied(p + ivec2(2, 0)) + fetchPremultiplied(p - ivec2(2, 0))
             + fetchPremultiplied(p + ivec2(0, 2)) + fetchPremultiplied(p - ivec2(0, 2))) * 0.25;
  vec3 detail = center.rgb - blur.rgb;
  float strength = length(detail);
  float amount = uSharpen * smoothstep(0.004, 0.03, strength) * (1.0 - smoothstep(0.22, 0.55, strength));
  vec3 rgb = center.rgb + detail * amount;
  float alpha = clamp(center.a, 0.0, 1.0);
  vec3 straight = alpha > 0.001 ? rgb / alpha : vec3(0.0);
  straight = clamp((straight - 0.5) * (1.0 + uContrast) + 0.5, 0.0, 1.0);
  float luma = dot(straight, vec3(0.2126, 0.7152, 0.0722));
  straight = clamp(mix(vec3(luma), straight, uSaturation), 0.0, 1.0);
  fragColor = uPremultiplyOut > 0.5 ? vec4(straight * alpha, alpha) : vec4(straight, alpha);
}`

let glState = null
let glUnavailable = false

function compileProgram(gl, fragmentSource) {
  const compile = (type, source) => {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || 'shader compile failed')
    return shader
  }
  const program = gl.createProgram()
  gl.attachShader(program, compile(gl.VERTEX_SHADER, GL_VERTEX))
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'program link failed')
  const uniforms = {}
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS)
  for (let index = 0; index < count; index++) {
    const info = gl.getActiveUniform(program, index)
    if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name)
  }
  return { program, uniforms }
}

function getGlState(width, height) {
  if (glUnavailable) return null
  try {
    if (!glState) {
      const canvas = new OffscreenCanvas(width, height)
      const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true })
      if (!gl) { glUnavailable = true; return null }
      const buffer = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
      gl.enableVertexAttribArray(0)
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
      gl.disable(gl.BLEND)
      gl.disable(gl.DEPTH_TEST)
      const makeTexture = () => {
        const texture = gl.createTexture()
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        return texture
      }
      glState = {
        canvas,
        gl,
        lanczos: compileProgram(gl, GL_LANCZOS),
        enhance: compileProgram(gl, GL_ENHANCE),
        srcTexture: makeTexture(),
        midTextures: [makeTexture(), makeTexture()],
        texSizes: new Map(),
        framebuffer: gl.createFramebuffer(),
        maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      }
    }
    if (width > glState.maxTexture || height > glState.maxTexture) return null
    if (glState.canvas.width !== width || glState.canvas.height !== height) {
      glState.canvas.width = width
      glState.canvas.height = height
    }
    return glState
  } catch {
    glUnavailable = true
    glState = null
    return null
  }
}

function glPass(state, pass, srcTexture, srcWidth, srcHeight, dstWidth, dstHeight, dstTexture, premultiplyOut, flipY = false) {
  const { gl } = state
  gl.bindFramebuffer(gl.FRAMEBUFFER, dstTexture ? state.framebuffer : null)
  if (dstTexture) {
    gl.bindTexture(gl.TEXTURE_2D, dstTexture)
    // Reallocate only on size change: video frames reuse the same textures.
    const size = state.texSizes.get(dstTexture)
    if (!size || size[0] !== dstWidth || size[1] !== dstHeight) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, dstWidth, dstHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      state.texSizes.set(dstTexture, [dstWidth, dstHeight])
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, dstTexture, 0)
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer incomplete')
  }
  gl.viewport(0, 0, dstWidth, dstHeight)
  gl.useProgram(pass.program)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, srcTexture)
  gl.uniform1i(pass.uniforms.uSrc, 0)
  gl.uniform2f(pass.uniforms.uSrcSize, srcWidth, srcHeight)
  if (pass.uniforms.uDstSize) gl.uniform2f(pass.uniforms.uDstSize, dstWidth, dstHeight)
  if (pass.uniforms.uPremultiplyOut) gl.uniform1f(pass.uniforms.uPremultiplyOut, premultiplyOut ? 1 : 0)
  if (pass.uniforms.uFlipY) gl.uniform1f(pass.uniforms.uFlipY, flipY ? 1 : 0)
  if (pass.uniforms.uSharpen) {
    gl.uniform1f(pass.uniforms.uSharpen, ENHANCE.sharpen)
    gl.uniform1f(pass.uniforms.uContrast, ENHANCE.contrast)
    gl.uniform1f(pass.uniforms.uSaturation, ENHANCE.saturation)
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3)
}

// Step sizes for a scale factor: each Lanczos pass at most 2x (4x = 2x+2x,
// which rings less than one 4x pass and keeps the kernel footprint right).
function enhanceSteps(srcWidth, srcHeight, dstWidth, dstHeight) {
  const steps = []
  let width = srcWidth
  let height = srcHeight
  while (dstWidth / width > 2 || dstHeight / height > 2) {
    width = Math.min(dstWidth, width * 2)
    height = Math.min(dstHeight, height * 2)
    steps.push({ width, height })
  }
  steps.push({ width: dstWidth, height: dstHeight })
  return steps
}

function enhanceWebGl(image, dstWidth, dstHeight, id, lightweight) {
  const state = getGlState(dstWidth, dstHeight)
  if (!state) return null
  const { gl } = state
  const steps = enhanceSteps(image.width, image.height, dstWidth, dstHeight)
  const totalPasses = steps.length + 1 // lanczos steps + final enhance pass
  let completed = 0
  const report = () => { completed++; if (!lightweight) send({ type: 'progress', id, completed, total: totalPasses }) }

  gl.bindTexture(gl.TEXTURE_2D, state.srcTexture)
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
  const srcSize = state.texSizes.get(state.srcTexture)
  if (srcSize && srcSize[0] === image.width && srcSize[1] === image.height) {
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image)
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image)
    state.texSizes.set(state.srcTexture, [image.width, image.height])
  }

  let srcTexture = state.srcTexture
  let srcWidth = image.width
  let srcHeight = image.height
  // Lanczos steps ping-pong between the two intermediate textures (a pass
  // may never read and write the same texture); the enhance pass then
  // writes the visible canvas (premultiplied).
  for (let index = 0; index < steps.length; index++) {
    if (cancelled(id)) throw new Error('Processing cancelled.')
    const step = steps[index]
    const dstTexture = state.midTextures[index % 2]
    glPass(state, state.lanczos, srcTexture, srcWidth, srcHeight, step.width, step.height, dstTexture, false, index === 0)
    srcTexture = dstTexture
    srcWidth = step.width
    srcHeight = step.height
    report()
  }
  if (cancelled(id)) throw new Error('Processing cancelled.')
  glPass(state, state.enhance, srcTexture, srcWidth, srcHeight, dstWidth, dstHeight, null, true)
  report()
  // Copy synchronously into a 2D canvas: transferToImageBitmap is only
  // defined for 2D contexts, and the drawing buffer is valid until the
  // current task yields.
  const copyEntry = cachedCanvas('enhance-output', dstWidth, dstHeight)
  copyEntry.context ??= copyEntry.canvas.getContext('2d', { alpha: true })
  if (!copyEntry.context) throw new Error('This browser could not allocate the enhanced image.')
  copyEntry.context.globalCompositeOperation = 'copy'
  copyEntry.context.drawImage(state.canvas, 0, 0)
  return copyEntry.canvas.transferToImageBitmap()
}

async function enhanceCanvas(image, dstWidth, dstHeight, id, lightweight) {
  const steps = enhanceSteps(image.width, image.height, dstWidth, dstHeight)
  const totalPasses = steps.length + 1
  let completed = 0
  const report = () => { completed++; if (!lightweight) send({ type: 'progress', id, completed, total: totalPasses }) }
  let source = image
  for (const step of steps) {
    if (cancelled(id)) throw new Error('Processing cancelled.')
    const entry = cachedCanvas(completed % 2 === 0 ? 'enhance-a' : 'enhance-b', step.width, step.height)
    entry.context ??= entry.canvas.getContext('2d', { alpha: true, willReadFrequently: true })
    if (!entry.context) throw new Error('This browser could not allocate the enhanced image.')
    entry.context.globalCompositeOperation = 'copy'
    entry.context.imageSmoothingEnabled = true
    entry.context.imageSmoothingQuality = 'high'
    entry.context.drawImage(source, 0, 0, step.width, step.height)
    source = entry.canvas
    report()
    // Yield so a cancel message can land between steps.
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  // CPU adaptive unsharp + contrast/saturation on the final-size pixels, in
  // row bands so progress and cancellation stay responsive on big images.
  const entry = cachedCanvas(completed % 2 === 0 ? 'enhance-a' : 'enhance-b', dstWidth, dstHeight)
  // `source` is one of the two cached canvases; if it is the same entry we
  // would overwrite our own input, so work in place on its ImageData.
  entry.context ??= entry.canvas.getContext('2d', { alpha: true, willReadFrequently: true })
  const context = entry.context
  if (!context) throw new Error('This browser could not allocate the enhanced image.')
  if (source !== entry.canvas) {
    context.globalCompositeOperation = 'copy'
    context.drawImage(source, 0, 0)
  }
  const imageData = context.getImageData(0, 0, dstWidth, dstHeight)
  const data = imageData.data
  const stride = dstWidth * 4
  const bandRows = Math.max(16, Math.floor(2_000_000 / Math.max(1, dstWidth)))
  const smoothstep = (edge0, edge1, value) => {
    const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)))
    return t * t * (3 - 2 * t)
  }
  // Snapshot rows are read from `data` while writing in place; neighbours at
  // distance 2 would already be sharpened. Keep a rolling copy of the two
  // rows above/below is complex, so sharpen from a copy when the image is
  // small enough, else accept the slight asymmetry (still stable, fixed).
  const copy = data.length <= 64 * 1024 * 1024 ? new Uint8ClampedArray(data) : data
  for (let y = 0; y < dstHeight; y += bandRows) {
    if (cancelled(id)) throw new Error('Processing cancelled.')
    const yEnd = Math.min(dstHeight, y + bandRows)
    for (let row = y; row < yEnd; row++) {
      const up = Math.max(0, row - 2) * stride
      const down = Math.min(dstHeight - 1, row + 2) * stride
      const mid = row * stride
      for (let col = 0; col < dstWidth; col++) {
        const index = mid + col * 4
        const alpha = copy[index + 3]
        if (alpha === 0) continue
        const left = mid + Math.max(0, col - 2) * 4
        const right = mid + Math.min(dstWidth - 1, col + 2) * 4
        const upIndex = up + col * 4
        const downIndex = down + col * 4
        // Premultiplied detail so transparent neighbours do not fringe.
        const a = alpha / 255
        const la = copy[left + 3] * 0.0009803921568627451
        const ra = copy[right + 3] * 0.0009803921568627451
        const ua = copy[upIndex + 3] * 0.0009803921568627451
        const da = copy[downIndex + 3] * 0.0009803921568627451
        const detailR = copy[index] * a - (copy[left] * la + copy[right] * ra + copy[upIndex] * ua + copy[downIndex] * da)
        const detailG = copy[index + 1] * a - (copy[left + 1] * la + copy[right + 1] * ra + copy[upIndex + 1] * ua + copy[downIndex + 1] * da)
        const detailB = copy[index + 2] * a - (copy[left + 2] * la + copy[right + 2] * ra + copy[upIndex + 2] * ua + copy[downIndex + 2] * da)
        const strength = Math.sqrt(detailR * detailR + detailG * detailG + detailB * detailB) / 255
        const amount = ENHANCE.sharpen * smoothstep(0.004, 0.03, strength) * (1 - smoothstep(0.22, 0.55, strength))
        let r = (copy[index] * a + detailR * amount) / a
        let g = (copy[index + 1] * a + detailG * amount) / a
        let b = (copy[index + 2] * a + detailB * amount) / a
        r = ((r / 255 - 0.5) * (1 + ENHANCE.contrast) + 0.5) * 255
        g = ((g / 255 - 0.5) * (1 + ENHANCE.contrast) + 0.5) * 255
        b = ((b / 255 - 0.5) * (1 + ENHANCE.contrast) + 0.5) * 255
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
        data[index] = luma + (r - luma) * ENHANCE.saturation
        data[index + 1] = luma + (g - luma) * ENHANCE.saturation
        data[index + 2] = luma + (b - luma) * ENHANCE.saturation
        data[index + 3] = alpha
      }
    }
    if (!lightweight) send({ type: 'progress', id, completed: steps.length, total: totalPasses })
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  context.putImageData(imageData, 0, 0)
  report()
  return entry.canvas.transferToImageBitmap()
}

async function enhance({ id, image, factor, targetWidth, targetHeight, lightweight = false }) {
  try {
    if (cancelled(id)) throw new Error('Processing cancelled.')
    const dstWidth = Math.max(1, Math.round(targetWidth || image.width * factor))
    const dstHeight = Math.max(1, Math.round(targetHeight || image.height * factor))
    let result = null
    let usedBackend = 'webgl2'
    try {
      result = enhanceWebGl(image, dstWidth, dstHeight, id, lightweight)
    } catch (error) {
      if (cancelled(id)) throw error
      // GL context lost / driver quirk: fall back once, never retry GL for
      // later frames.
      glUnavailable = true
      glState = null
      result = null
    }
    if (!result) {
      usedBackend = 'canvas2d'
      result = await enhanceCanvas(image, dstWidth, dstHeight, id, lightweight)
    }
    if (cancelled(id)) {
      result.close()
      throw new Error('Processing cancelled.')
    }
    reportBackend(id, usedBackend)
    send({ type: 'result', id, image: result, width: dstWidth, height: dstHeight, backend: usedBackend, threads: 0, mode: 'fast' }, [result])
  } catch (error) {
    sendError(id, error, 'Fast Enhance could not process this image.')
  } finally {
    cancelledJobs.delete(id)
    image.close()
  }
}

self.onmessage = event => {
  const message = event.data
  if (message.type === 'cancel') {
    cancelledJobs.add(message.id)
    return
  }
  if (message.type === 'warmup') {
    // Preload model + runtime while the user picks options; failures surface
    // again (with a real job id) when processing actually starts.
    void initialize(null, false).catch(() => { initializing = null })
    return
  }
  const job = message.type === 'enhance' ? () => enhance(message) : () => upscale(message)
  jobQueue = jobQueue.then(job, job)
}
