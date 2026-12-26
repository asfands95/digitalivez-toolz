// AI background remover worker (module worker, mirrors upscaler-worker.js).
//
// Two pinned, permissively licensed models run fully on-device via
// ONNX Runtime Web; the photo itself is never uploaded. Only the model
// file is downloaded (once, then HTTP-cached) from Hugging Face.
//
//  - people: MODNet (Apache-2.0), fp16, ~13 MB. Portrait matting — best
//    hair/edge detail for people. WASM only (small + fast on CPU, and its
//    dynamic input shape is unreliable on the WebGPU EP).
//  - hd: BiRefNet_lite-512 (MIT), fp16, ~98 MB. General salient-object
//    segmentation — cleanest for products/objects. WebGPU first, WASM
//    fallback (CPU inference is slow, tens of seconds).
//
// The worker returns a single-channel alpha mask at model resolution
// (transferable Uint8Array); the main thread composites it onto the
// original-resolution image so output pixels stay full quality.

const VERSION = '1.31.1'
const RUNTIME_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${VERSION}/dist/`

const MODELS = {
  people: {
    label: 'MODNet people model',
    url: 'https://huggingface.co/Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model_fp16.onnx',
    preferGpu: false,
    // MODNet preprocessing: short side 512, both sides a multiple of 32,
    // RGB normalised to [-1, 1]. Output is alpha directly in [0, 1].
    inputSize(width, height) {
      const scale = 512 / Math.min(width, height)
      let w = Math.max(32, Math.round((width * scale) / 32) * 32)
      let h = Math.max(32, Math.round((height * scale) / 32) * 32)
      // Safety cap for extreme panoramas (e.g. 10000x400 would otherwise
      // ask for a 12800x512 tensor). Keeps the aspect ratio, sides stay
      // multiples of 32, and the short side only drops below 512 for
      // aspect ratios beyond 4:1.
      const MAX_LONG_SIDE = 2048
      if (Math.max(w, h) > MAX_LONG_SIDE) {
        const cap = MAX_LONG_SIDE / Math.max(w, h)
        w = Math.max(32, Math.round((w * cap) / 32) * 32)
        h = Math.max(32, Math.round((h * cap) / 32) * 32)
      }
      return { width: w, height: h }
    },
    normalize(r, g, b, out, plane, pixel) {
      out[pixel] = (r / 255 - 0.5) / 0.5
      out[plane + pixel] = (g / 255 - 0.5) / 0.5
      out[plane * 2 + pixel] = (b / 255 - 0.5) / 0.5
    },
    // Output is already a matte in [0, 1]; just clamp.
    toAlpha(value) {
      return value > 0 ? (value < 1 ? value : 1) : 0
    },
  },
  hd: {
    label: 'BiRefNet HD model',
    url: 'https://huggingface.co/shozebDev/birefnet-lite-512-onnx/resolve/a1ef059c89d8982b4b5f801915024d8e2d55ea87/onnx/model_fp16.onnx',
    preferGpu: true,
    // BiRefNet preprocessing: squash to 512x512 (the mask is stretched
    // back to the original aspect on composite), ImageNet mean/std.
    // Output is logits; alpha = sigmoid(logit).
    inputSize() {
      return { width: 512, height: 512 }
    },
    normalize(r, g, b, out, plane, pixel) {
      out[pixel] = (r / 255 - 0.485) / 0.229
      out[plane + pixel] = (g / 255 - 0.456) / 0.224
      out[plane * 2 + pixel] = (b / 255 - 0.406) / 0.225
    },
    toAlpha(value) {
      return 1 / (1 + Math.exp(-value))
    },
  },
}

const cancelledJobs = new Set()
// Per-mode state: { session, runtime, backend, modelBytes, initializing }
const engines = { people: null, hd: null }
const runtimes = { wasm: null, webgpu: null }
// Jobs run one at a time: two concurrent session.run calls on the same
// session (or a cancel racing the next job) would interleave badly.
let queue = Promise.resolve()

function send(message, transfer = []) {
  self.postMessage(message, transfer)
}

function cancelled(id) {
  return cancelledJobs.has(id)
}

async function downloadModel(mode, id) {
  const model = MODELS[mode]
  if (id) send({ type: 'status', id, message: `Downloading the ${model.label} (one time, then cached)…` })
  let response
  try {
    response = await fetch(model.url, { cache: 'force-cache', mode: 'cors' })
  } catch {
    throw new Error(`The ${model.label} could not be downloaded. Check your connection and try again.`)
  }
  if (!response.ok || !response.body) throw new Error(`The ${model.label} could not be downloaded (HTTP ${response.status}). Check your connection and try again.`)
  const total = Number(response.headers.get('content-length')) || null
  const reader = response.body.getReader()
  const chunks = []
  let loaded = 0
  while (true) {
    if (id && cancelled(id)) {
      await reader.cancel().catch(() => {})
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
}

async function getRuntime(kind) {
  if (runtimes[kind]) return runtimes[kind]
  const url = `${RUNTIME_BASE}${kind === 'webgpu' ? 'ort.webgpu.min.mjs' : 'ort.min.mjs'}`
  const ort = await import(url)
  ort.env.wasm.wasmPaths = RUNTIME_BASE
  // Multi-threaded WASM needs cross-origin isolation (COOP/COEP headers on
  // the background-remover page). Without it SharedArrayBuffer is
  // unavailable: stay at 1 thread.
  ort.env.wasm.numThreads = self.crossOriginIsolated
    ? Math.min(4, self.navigator.hardwareConcurrency || 2)
    : 1
  runtimes[kind] = ort
  return ort
}

const SESSION_OPTIONS = { graphOptimizationLevel: 'all', enableCpuMemArena: true, enableMemPattern: true }

async function createSession(mode, id) {
  const model = MODELS[mode]
  const engine = engines[mode]
  const preferGpu = model.preferGpu && 'gpu' in self.navigator
  // Download the model and the runtime in parallel instead of sequentially.
  const runtimePromise = getRuntime(preferGpu ? 'webgpu' : 'wasm').catch(() => null)
  engine.modelBytes ??= await downloadModel(mode, id)
  if (id && cancelled(id)) throw new Error('Processing cancelled.')
  if (id) send({ type: 'status', id, message: 'Starting the local AI engine…' })
  if (preferGpu) {
    try {
      engine.runtime = (await runtimePromise) ?? (await getRuntime('webgpu'))
      engine.session = await engine.runtime.InferenceSession.create(engine.modelBytes, { ...SESSION_OPTIONS, executionProviders: ['webgpu'] })
      engine.backend = 'webgpu'
      return
    } catch {
      engine.session = null
      engine.runtime = null
      if (id) send({ type: 'status', id, message: 'WebGPU could not start this model. Continuing with the WebAssembly CPU fallback (slower)…' })
    }
  }
  engine.runtime = (!preferGpu && (await runtimePromise)) || (await getRuntime('wasm'))
  engine.session = await engine.runtime.InferenceSession.create(engine.modelBytes, { ...SESSION_OPTIONS, executionProviders: ['wasm'] })
  engine.backend = 'wasm'
  // The WASM session holds its own copy of the graph; the raw bytes are
  // only needed again if a WebGPU session has to fall back mid-run.
  if (engine.backend === 'wasm') engine.modelBytes = null
}

async function initialize(mode, id) {
  engines[mode] ??= { session: null, runtime: null, backend: 'wasm', modelBytes: null, initializing: null }
  const engine = engines[mode]
  if (engine.session) return engine
  // Warm-up and a real job may race; share one initialization.
  engine.initializing ??= createSession(mode, id)
  try {
    await engine.initializing
  } catch (error) {
    engine.initializing = null
    engine.session = null
    throw error
  }
  engine.initializing = null
  if (id) send({ type: 'status', id, message: engine.backend === 'webgpu' ? 'AI model ready · WebGPU acceleration' : 'AI model ready · WebAssembly CPU mode' })
  return engine
}

async function switchToWasm(mode, id) {
  const engine = engines[mode]
  if (engine.backend === 'wasm' || !engine.modelBytes) throw new Error('This device could not run the AI model. Try the AI People mode, the Solid color mode, or a supported desktop browser.')
  await engine.session?.release().catch(() => {})
  engine.runtime = await getRuntime('wasm')
  engine.session = await engine.runtime.InferenceSession.create(engine.modelBytes, { ...SESSION_OPTIONS, executionProviders: ['wasm'] })
  engine.backend = 'wasm'
  engine.modelBytes = null
  send({ type: 'status', id, message: 'WebGPU failed during processing. Continuing with the WebAssembly CPU fallback (slower)…' })
}

function preprocess(mode, image) {
  const model = MODELS[mode]
  const { width, height } = model.inputSize(image.width, image.height)
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('The browser could not prepare the image for AI processing.')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, width, height)
  const pixels = context.getImageData(0, 0, width, height).data
  const plane = width * height
  const input = new Float32Array(plane * 3)
  for (let pixel = 0, source = 0; pixel < plane; pixel++, source += 4) {
    model.normalize(pixels[source], pixels[source + 1], pixels[source + 2], input, plane, pixel)
  }
  return { input, width, height }
}

async function infer(mode, input, width, height, id) {
  const engine = engines[mode]
  const execute = async () => {
    const { session, runtime } = engine
    if (!session || !runtime) throw new Error('The AI model did not initialize.')
    const inputName = session.inputNames[0]
    const outputName = session.outputNames[0]
    if (!inputName || !outputName) throw new Error('The AI model has an unsupported input or output layout.')
    const tensor = new runtime.Tensor('float32', input, [1, 3, height, width])
    const outputs = await session.run({ [inputName]: tensor }, [outputName])
    const output = outputs[outputName]
    // Accept [1,1,H,W], [1,H,W] or [H,W]; anything else is a broken model.
    const dims = output?.dims || []
    const outHeight = dims[dims.length - 2]
    const outWidth = dims[dims.length - 1]
    if (!output?.data || outWidth !== width || outHeight !== height || output.data.length < width * height) {
      throw new Error('The loaded model returned an unexpected mask size.')
    }
    return output.data
  }
  try {
    return await execute()
  } catch (error) {
    if (engine.backend !== 'webgpu' || cancelled(id)) throw error
    await switchToWasm(mode, id)
    return execute()
  }
}

async function removeBackground({ id, image, mode }) {
  try {
    if (!MODELS[mode]) throw new Error('Unknown background removal mode.')
    const engine = await initialize(mode, id)
    if (cancelled(id)) throw new Error('Processing cancelled.')
    send({ type: 'status', id, message: engine.backend === 'webgpu' ? 'AI is finding the subject (WebGPU)…' : mode === 'hd' ? 'AI is finding the subject on CPU — HD mode can take a while…' : 'AI is finding the subject…' })
    const { input, width, height } = preprocess(mode, image)
    const data = await infer(mode, input, width, height, id)
    if (cancelled(id)) throw new Error('Processing cancelled.')
    const alpha = new Uint8Array(width * height)
    const toAlpha = MODELS[mode].toAlpha
    let opaque = 0
    for (let pixel = 0; pixel < alpha.length; pixel++) {
      const value = toAlpha(data[pixel])
      // NaN from a broken run becomes 0 here; the opaque count below
      // catches a wholly invalid mask instead of silently erasing all.
      alpha[pixel] = value > 0 ? Math.round(value * 255) : 0
      if (alpha[pixel] > 127) opaque++
    }
    if (opaque === 0) throw new Error('The AI could not find a subject in this image. Try the other AI mode, or Solid color for flat backgrounds.')
    // First successful HD run proves WebGPU works; free the 98 MB of raw
    // model bytes kept only for a possible mid-run fallback.
    if (engine.backend === 'webgpu') engine.modelBytes = null
    send({ type: 'result', id, alpha, width, height, backend: engine.backend, mode }, [alpha.buffer])
  } catch (error) {
    const raw = error instanceof Error ? error.message : 'The AI model could not process this image.'
    const message = /memory|allocation|out of|RangeError/i.test(raw) && !cancelled(id)
      ? 'This device ran out of memory running the AI model. Try AI People mode, a smaller image, or Solid color mode.'
      : raw
    send({ type: 'error', id, message, cancelled: cancelled(id) })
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
    // Preload model + runtime while the user picks options; failures
    // surface again (with a real job id) when processing actually starts.
    if (MODELS[message.mode]) void initialize(message.mode, null).catch(() => {})
    return
  }
  queue = queue.then(() => removeBackground(message))
}
